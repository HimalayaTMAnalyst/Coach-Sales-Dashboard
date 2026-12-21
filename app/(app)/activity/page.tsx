import Link from 'next/link';
import { ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { assignableUsers, can, scopeAreaIds, scopeSalesmen, scopeUserIds } from '@/lib/permissions.ts';
import { compliance, isOverdue } from '@/lib/analytics.ts';
import { addDays, dayName, fmtShort, fmtPeriod, periodOf, today, weekStart } from '@/lib/dates.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import { dueLabel, toTodo, userName } from '@/lib/view.ts';
import { Badge, Panel } from '@/components/ui';
import { TodoList } from '@/components/todo-list';
import { AddOpportunityButton, AddPlanButton, AddProspectButton, AddTodoButton, OpportunityStatus, ProgressControl, StageAdvance } from '@/components/forms';

type SP = Promise<Record<string, string | string[] | undefined>>;
const TABS = [
  ['todo', 'To-do'],
  ['plans', 'Action plan'],
  ['opportunity', 'Opportunity'],
  ['pipeline', 'New outlet'],
  ['compliance', 'Compliance'],
] as const;

export default async function ActivityPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const db = await loadDb();
  const sp = await searchParams;
  const t = today();
  const tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as string) : 'todo';
  const team = scopeUserIds(db, user);
  const salesmen = scopeSalesmen(db, user);
  const isCoach = can.createActivity(user);
  const people = assignableUsers(db, user).filter((u) => u.role !== 'nsm' && u.role !== 'admin');
  const tabHref = (k: string) => `/activity?tab=${k}`;

  return <div className="page">
    <div className="hero-row">
      <div><p className="section-kicker">Go-to-Market activity</p><h2>Rencana & realisasi lapangan</h2></div>
    </div>
    <nav className="tabs">{TABS.map(([k, l]) => <Link key={k} href={tabHref(k)} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined}>{l}</Link>)}</nav>
    {tab === 'todo' && <TodoTab />}
    {tab === 'plans' && <PlansTab />}
    {tab === 'opportunity' && <OpportunityTab />}
    {tab === 'pipeline' && <PipelineTab />}
    {tab === 'compliance' && <ComplianceTab />}
  </div>;

  function TodoTab() {
    const focus = typeof sp.focus === 'string' ? db.activities.find((a) => a.id === sp.focus) : undefined;
    const week = typeof sp.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? weekStart(sp.week) : weekStart(focus?.dueDate ?? t);
    const who = typeof sp.who === 'string' && team.has(sp.who) ? sp.who : null;
    const items = db.activities
      .filter((a) => (who ? a.assigneeId === who : a.assigneeId === user.id || (isCoach && team.has(a.assigneeId))) && a.dueDate >= week && a.dueDate < addDays(week, 7))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.assigneeId.localeCompare(b.assigneeId));
    const days = [...new Set(items.map((a) => a.dueDate))];
    const done = items.filter((a) => a.status === 'done').length;
    const q = (extra: Record<string, string | null>) => {
      const p = new URLSearchParams({ tab: 'todo', week, ...(who ? { who } : {}) });
      Object.entries(extra).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
      return `/activity?${p}`;
    };
    return <>
      <div className="toolbar">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Link className="icon-button" href={q({ week: addDays(week, -7) })} aria-label="Minggu sebelumnya"><ChevronLeft size={16} /></Link>
          <b style={{ fontSize: 14 }}>{fmtShort(week)} – {fmtShort(addDays(week, 6))}</b>
          <Link className="icon-button" href={q({ week: addDays(week, 7) })} aria-label="Minggu berikutnya"><ChevronRight size={16} /></Link>
          {week !== weekStart(t) && <Link className="link-btn" href={q({ week: weekStart(t) })}>Minggu ini</Link>}
        </div>
        {isCoach && <AddTodoButton
          people={people.map((p) => ({ id: p.id, name: p.id === user.id ? `${p.name} (saya)` : p.name }))}
          outlets={db.outlets.filter((o) => salesmen.has(o.salesmanId)).map((o) => ({ id: o.id, name: `${o.name}${o.isTop ? ' ★' : ''}${o.status === 'prospek' ? ' (prospek)' : ''}`, salesmanId: o.salesmanId }))}
          distributors={db.distributors.filter((d) => db.outlets.some((o) => o.distributorId === d.id && salesmen.has(o.salesmanId))).map((d) => ({ id: d.id, name: d.name }))}
          defaultDate={addDays(t, 1)}
        />}
      </div>
      {isCoach && <div className="chips" style={{ marginBottom: 14 }}>
        <Link className={`chip soft ${!who ? 'active' : ''}`} href={q({ who: null })}>Semua</Link>
        {people.map((p) => <Link key={p.id} className={`chip soft ${who === p.id ? 'active' : ''}`} href={q({ who: p.id })}>{p.id === user.id ? 'Saya' : p.name.split(' ')[0]}</Link>)}
      </div>}
      <Panel title={`${done}/${items.length} selesai`} sub={items.length ? `Compliance minggu ini ${fmtPct((done / items.length) * 100, 0)}` : undefined}>
        {days.length ? days.map((d) => <div key={d} className="day-group">
          <h4>{dayName(d)} {fmtShort(d)}{d === t ? ' · hari ini' : ''}</h4>
          <TodoList items={items.filter((a) => a.dueDate === d).map((a) => toTodo(db, user, a, t))} showAssignee={isCoach} />
        </div>) : <p className="empty">Tidak ada to-do minggu ini.</p>}
      </Panel>
    </>;
  }

  function PlansTab() {
    const areas = scopeAreaIds(db, user);
    const plans = db.actionPlans
      .filter((p) => (areas.has(p.areaId) || p.picId === user.id) && (user.role !== 'salesman' || p.picId === user.id))
      .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.dueDate.localeCompare(b.dueDate));
    const period = periodOf(t);
    return <>
      <div className="toolbar">
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>Monthly action plan per area · {fmtPeriod(period)}</p>
        {isCoach && <AddPlanButton areas={db.areas.filter((a) => areas.has(a.id)).map((a) => ({ id: a.id, name: a.name }))} people={people.map((p) => ({ id: p.id, name: p.name }))} defaultDate={addDays(t, 7)} />}
      </div>
      <div className="stack" style={{ marginTop: 0 }}>
        {plans.map((p) => {
          const overdue = isOverdue(p, t);
          return <section key={p.id} id={p.id} className="panel">
            <div className="panel-head" style={{ marginBottom: 8 }}>
              <div><p className="eyebrow">{db.areas.find((a) => a.id === p.areaId)?.name} · PIC {userName(db, p.picId)}</p><h3 style={{ fontSize: 18 }}>{p.objective}</h3></div>
              <Badge kind={overdue ? 'overdue' : p.status} />
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#3d5249' }}><Target size={13} style={{ verticalAlign: -2 }} /> {p.target} · due {dueLabel(p.dueDate, t)} · dibuat {userName(db, p.createdBy)}</p>
            {(p.picId === user.id || p.createdBy === user.id)
              ? <ProgressControl action="actionPlan.progress" id={p.id} value={p.progress} canClose={p.createdBy === user.id} />
              : <div className="progress-line"><div className="bar-track" style={{ flex: 1 }}><div className={`bar-fill ${overdue ? 'red' : ''}`} style={{ width: `${p.progress}%` }} /></div><b>{p.progress}%</b></div>}
          </section>;
        })}
        {!plans.length && <Panel><p className="empty">Belum ada action plan.</p></Panel>}
      </div>
    </>;
  }

  function OpportunityTab() {
    const opps = db.opportunities.filter((o) => team.has(o.ownerId) || salesmen.has(db.outlets.find((x) => x.id === o.outletId)?.salesmanId ?? ''));
    const label = { activation: 'Potential activation', distribution: 'Distribution expansion', acceleration: 'Sales acceleration' } as const;
    const open = opps.filter((o) => o.status === 'open');
    return <>
      <div className="toolbar">
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{open.length} open · estimasi {fmtIdr(open.reduce((a, o) => a + o.estValue, 0))}</p>
        {isCoach && <AddOpportunityButton outlets={db.outlets.filter((o) => salesmen.has(o.salesmanId)).map((o) => ({ id: o.id, name: o.name }))} />}
      </div>
      <Panel>
        {opps.length ? <div className="list">{opps.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((o) => (
          <div key={o.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div><div className="title">{o.description}</div><div className="sub">{label[o.type]} · {db.outlets.find((x) => x.id === o.outletId)?.name} · {fmtIdr(o.estValue)} · {userName(db, o.ownerId)}</div></div>
            {isCoach ? <OpportunityStatus id={o.id} status={o.status} /> : <Badge kind={o.status === 'won' ? 'done' : o.status === 'lost' ? 'closed' : 'in_progress'} label={o.status} />}
          </div>
        ))}</div> : <p className="empty">Belum ada opportunity.</p>}
      </Panel>
    </>;
  }

  function PipelineTab() {
    const prospects = db.outlets.filter((o) => o.stage && salesmen.has(o.salesmanId));
    const cols = [['prospek', 'Prospek'], ['dikunjungi', 'Dikunjungi'], ['negosiasi', 'Negosiasi'], ['registered', 'Order pertama']] as const;
    return <>
      <div className="toolbar">
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>Pipeline new outlet: Prospek → Dikunjungi → Negosiasi → Order pertama (registered)</p>
        {isCoach && <AddProspectButton salesmen={db.users.filter((u) => salesmen.has(u.id)).map((u) => ({ id: u.id, name: u.name }))} />}
      </div>
      <div className="kanban">{cols.map(([k, l]) => {
        const items = prospects.filter((o) => o.stage === k);
        return <div key={k} className="kanban-col"><h4>{l}<span>{items.length}</span></h4>
          {items.map((o) => <div key={o.id} className="kanban-card">{o.name}<small>{userName(db, o.salesmanId)} · {db.areas.find((a) => a.id === o.areaId)?.name}</small>
            {isCoach && <div className="acts"><StageAdvance id={o.id} stage={k} /></div>}
          </div>)}
        </div>;
      })}</div>
    </>;
  }

  function ComplianceTab() {
    const rows = compliance(db, team, 4, t);
    const weeks = rows[0]?.cells.map((c) => c.week) ?? [];
    const heat = (pct: number | null) => (pct === null ? 'none' : pct >= 85 ? 'good' : pct >= 65 ? 'mid' : 'bad');
    return <Panel title="Activity compliance" sub="Rencana vs realisasi per salesman per minggu (to-do yang sudah lewat due date)">
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Salesman</th>{weeks.map((w) => <th key={w} className="num">{fmtShort(w)}</th>)}<th className="num">Total</th></tr></thead>
        <tbody>{rows.sort((a, b) => a.pct - b.pct).map((r) => <tr key={r.user.id}>
          <td><Link href={`/activity?tab=todo&who=${r.user.id}`}>{r.user.name}</Link><br /><small style={{ color: 'var(--muted)' }}>{db.areas.find((a) => a.id === r.user.areaId)?.name} · {r.user.channel}</small></td>
          {r.cells.map((c) => <td key={c.week} className="num"><span className={`heat ${heat(c.pct)}`} title={`${c.done}/${c.planned}`}>{c.pct === null ? '—' : `${c.pct.toFixed(0)}%`}</span></td>)}
          <td className="num"><b>{fmtPct(r.pct, 0)}</b><br /><small style={{ color: 'var(--muted)' }}>{r.done}/{r.planned}</small></td>
        </tr>)}</tbody>
      </table></div>
      <p className="panel-note">Hijau ≥ 85% · kuning 65–84% · merah &lt; 65%. Angka selalu tampil di sel.</p>
    </Panel>;
  }
}
