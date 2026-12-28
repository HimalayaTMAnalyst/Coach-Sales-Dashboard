import Link from 'next/link';
import { ChevronLeft, ChevronRight, Search, Star, Target } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { assignableUsers, can, roleLabel, scopeAreaIds, scopeSalesmen, scopeUserIds } from '@/lib/permissions.ts';
import { compliance, isOverdue } from '@/lib/analytics.ts';
import { addDays, dayName, fmtShort, fmtPeriod, periodOf, today, weekStart } from '@/lib/dates.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import { dueLabel, outletOptions, regionFilter, regionOptions, toTodo, userName } from '@/lib/view.ts';
import { dummyFlags } from '@/lib/view.ts';
import type { User } from '@/lib/types.ts';
import { Badge, Dummy, Panel } from '@/components/ui';
import { TodoList } from '@/components/todo-list';
import { AddOpportunityButton, AddPlanButton, AddProspectButton, AddTodoButton, OpportunityStatus, ProgressControl, StageAdvance } from '@/components/forms';

type SP = Promise<Record<string, string | string[] | undefined>>;
const TABS = [
  ['outlet', 'Outlet'],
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
  const tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as string) : typeof sp.focus === 'string' ? 'todo' : 'outlet';
  const isTm = can.allRegions(user);
  const region = regionFilter(db, user, sp.region);
  const inRegion = (u: User | undefined) => !!u && (!region || u.regionId === region);

  // Everything on this page is narrowed to the selected region (TM) or the BRM's own region.
  const team = new Set([...scopeUserIds(db, user)].filter((id) => id === user.id || inRegion(db.users.find((u) => u.id === id))));
  const salesmen = new Set([...scopeSalesmen(db, user)].filter((id) => team.has(id)));
  const isCoach = can.createActivity(user);
  const people = assignableUsers(db, user).filter((u) => team.has(u.id));
  const regions = regionOptions(db, user);
  const outletOpts = outletOptions(db, user, region);
  const href = (k: string, extra: Record<string, string | null> = {}) => {
    const p = new URLSearchParams({ tab: k, ...(region && isTm ? { region } : {}) });
    Object.entries(extra).forEach(([key, v]) => (v ? p.set(key, v) : p.delete(key)));
    return `/activity?${p}`;
  };
  const todoButton = (compact = false) => <AddTodoButton
    compact={compact}
    people={people.map((p) => ({ id: p.id, name: p.id === user.id ? `${p.name} (saya)` : p.name }))}
    outlets={outletOpts}
    regions={regions.filter((r) => !region || r.id === region)}
    defaultRegion={region ?? user.regionId ?? undefined}
    distributors={db.distributors.filter((d) => db.outlets.some((o) => o.distributorId === d.id && salesmen.has(o.salesmanId))).map((d) => ({ id: d.id, name: d.name }))}
    defaultDate={addDays(t, 1)}
  />;

  return <div className="page">
    <div className="hero-row">
      <div><p className="section-kicker">Go-to-Market activity{region ? ` · ${db.regions.find((r) => r.id === region)?.name}` : isTm ? ' · semua region' : ''}</p><h2>Rencana & realisasi lapangan</h2>{dummyFlags(db).operational && <p className="dummy-note"><sup className="dummy-mark">*</sup> To-do, action plan, opportunity & prospek yang ada sekarang masih contoh (demo){dummyFlags(db).dma ? '; outlet & penjualannya sudah dari DMA, pembagian outlet ke salesman masih dummy' : ''}.</p>}</div>
    </div>
    {isTm && <div className="chips region-filter" role="group" aria-label="Filter region">
      <Link className={`chip ${!region ? 'active' : ''}`} href={`/activity?tab=${tab}`}>Semua region</Link>
      {db.regions.map((r) => <Link key={r.id} className={`chip ${region === r.id ? 'active' : ''}`} href={`/activity?tab=${tab}&region=${r.id}`}>{r.name}</Link>)}
    </div>}
    <nav className="tabs">{TABS.map(([k, l]) => <Link key={k} href={href(k)} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined}>{l}</Link>)}</nav>
    {tab === 'outlet' && (isTm && !region ? <RegionOverview /> : <OutletTab />)}
    {tab === 'todo' && <TodoTab />}
    {tab === 'plans' && <PlansTab />}
    {tab === 'opportunity' && <OpportunityTab />}
    {tab === 'pipeline' && <PipelineTab />}
    {tab === 'compliance' && <ComplianceTab />}
  </div>;

  /** TM without a region picked: one card per region, linking into that region's outlets. */
  function RegionOverview() {
    const from = addDays(t, -6); // rolling 7 days, so Monday isn't always empty
    return <div className="region-grid">
      {db.regions.map((r) => {
        const sls = db.users.filter((u) => u.role === 'salesman' && u.regionId === r.id);
        const ids = new Set(sls.map((u) => u.id));
        const outlets = db.outlets.filter((o) => ids.has(o.salesmanId) && o.status === 'existing');
        const week = db.activities.filter((a) => ids.has(a.assigneeId) && a.dueDate >= from && a.dueDate <= t);
        const done = week.filter((a) => a.status === 'done').length;
        const visited = new Set(week.filter((a) => a.status === 'done' && a.outletId).map((a) => a.outletId)).size;
        const brm = db.users.find((u) => u.role === 'brm' && u.regionId === r.id);
        return <Link key={r.id} href={href('outlet', { region: r.id })} className="region-card">
          <p className="eyebrow">{r.code}</p>
          <h3>{r.name}</h3>
          <small>{brm ? roleLabel(brm) : 'BRM'} {brm?.name ?? '—'} · {sls.length} salesman</small>
          <div className="region-stats">
            <span><b>{outlets.length}</b>outlet</span>
            <span><b>{visited}</b>outlet dikunjungi 7 hari</span>
            <span><b>{week.length ? fmtPct((done / week.length) * 100, 0) : '—'}</b>to-do selesai 7 hari</span>
          </div>
        </Link>;
      })}
    </div>;
  }

  /** Outlet buttons of the region, grouped per salesman (only the outlets each salesman owns). */
  function OutletTab() {
    const from = addDays(t, -6);
    const who = typeof sp.who === 'string' && salesmen.has(sp.who) ? sp.who : null;
    const q = typeof sp.q === 'string' ? sp.q.trim().toLowerCase() : '';
    const sls = db.users.filter((u) => salesmen.has(u.id) && (!who || u.id === who)).sort((a, b) => (a.areaId ?? '').localeCompare(b.areaId ?? '') || a.name.localeCompare(b.name));
    const lastDone = new Map<string, string>();
    const openCount = new Map<string, number>();
    const visitedThisWeek = new Set<string>();
    for (const a of db.activities) {
      if (!a.outletId) continue;
      if (a.status === 'done') {
        if ((lastDone.get(a.outletId) ?? '') < a.dueDate) lastDone.set(a.outletId, a.dueDate);
        if (a.dueDate >= from && a.dueDate <= t) visitedThisWeek.add(a.outletId);
      } else openCount.set(a.outletId, (openCount.get(a.outletId) ?? 0) + 1);
    }
    return <>
      <div className="toolbar">
        <form className="search-box" action="/activity" role="search">
          <input type="hidden" name="tab" value="outlet" />
          {isTm && region && <input type="hidden" name="region" value={region} />}
          {who && <input type="hidden" name="who" value={who} />}
          <Search size={14} /><input name="q" defaultValue={q} placeholder="Cari outlet" aria-label="Cari outlet" />
        </form>
        {isCoach && todoButton()}
      </div>
      <div className="chips" style={{ marginBottom: 14 }}>
        <Link className={`chip soft ${!who ? 'active' : ''}`} href={href('outlet', { q: q || null })}>Semua salesman</Link>
        {db.users.filter((u) => salesmen.has(u.id)).map((u) => <Link key={u.id} className={`chip soft ${who === u.id ? 'active' : ''}`} href={href('outlet', { who: u.id, q: q || null })}>{u.name.split(' ')[0]}</Link>)}
      </div>
      {sls.map((s) => {
        const outlets = db.outlets
          .filter((o) => o.salesmanId === s.id && (!q || o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)))
          .sort((a, b) => Number(b.isTop) - Number(a.isTop) || Number(a.status === 'prospek') - Number(b.status === 'prospek') || a.name.localeCompare(b.name));
        if (!outlets.length && q) return null;
        const visited = outlets.filter((o) => visitedThisWeek.has(o.id)).length;
        return <section key={s.id} className="panel salesman-block">
          <div className="panel-head">
            <div><h3>{s.name}<Dummy on={dummyFlags(db).salesmen} why="Salesman & pembagian outletnya masih dummy" /></h3><p>{s.channel} · {db.areas.find((a) => a.id === s.areaId)?.name} · {outlets.length} outlet · {outlets.filter((o) => o.isTop).length} TOP</p></div>
            <span className="status pending">{visited}/{outlets.length} dikunjungi 7 hari terakhir</span>
          </div>
          <div className="outlet-cards">
            {outlets.map((o) => {
              const last = lastDone.get(o.id);
              const open = openCount.get(o.id) ?? 0;
              return <Link key={o.id} href={`/activity/outlet/${o.id}`} className={`outlet-card ${visitedThisWeek.has(o.id) ? 'visited' : ''}`}>
                <strong>{o.isTop && <Star size={11} fill="#e69c27" color="#e69c27" />}{o.name}</strong>
                <small>{o.status === 'prospek' ? (o.stage === 'prospek' ? 'Prospek baru' : `Prospek · ${o.stage}`) : o.type === 'Prospek' ? 'Outlet baru' : o.type} · {o.code}</small>
                <span className="meta">
                  {visitedThisWeek.has(o.id) ? <b className="ok">✓ {fmtShort(last!)}</b> : last ? `Terakhir ${fmtShort(last)}` : 'Belum dikunjungi'}
                  {open > 0 && <em>{open} to-do</em>}
                </span>
              </Link>;
            })}
            {!outlets.length && <p className="empty">Belum ada outlet.</p>}
          </div>
        </section>;
      })}
      {!sls.length && <Panel><p className="empty">Tidak ada salesman di region ini.</p></Panel>}
    </>;
  }

  function TodoTab() {
    const focus = typeof sp.focus === 'string' ? db.activities.find((a) => a.id === sp.focus) : undefined;
    const week = typeof sp.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? weekStart(sp.week) : weekStart(focus?.dueDate ?? t);
    const who = typeof sp.who === 'string' && team.has(sp.who) ? sp.who : null;
    const items = db.activities
      .filter((a) => (who ? a.assigneeId === who : a.assigneeId === user.id || (isCoach && team.has(a.assigneeId))) && a.dueDate >= week && a.dueDate < addDays(week, 7))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.assigneeId.localeCompare(b.assigneeId));
    const days = [...new Set(items.map((a) => a.dueDate))];
    const done = items.filter((a) => a.status === 'done').length;
    const q = (extra: Record<string, string | null>) => href('todo', { week, who, ...extra });
    return <>
      <div className="toolbar">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Link className="icon-button" href={q({ week: addDays(week, -7) })} aria-label="Minggu sebelumnya"><ChevronLeft size={16} /></Link>
          <b style={{ fontSize: 14 }}>{fmtShort(week)} – {fmtShort(addDays(week, 6))}</b>
          <Link className="icon-button" href={q({ week: addDays(week, 7) })} aria-label="Minggu berikutnya"><ChevronRight size={16} /></Link>
          {week !== weekStart(t) && <Link className="link-btn" href={q({ week: weekStart(t) })}>Minggu ini</Link>}
        </div>
        {isCoach && todoButton()}
      </div>
      {isCoach && <div className="chips" style={{ marginBottom: 14 }}>
        <Link className={`chip soft ${!who ? 'active' : ''}`} href={q({ who: null })}>Semua</Link>
        {people.map((p) => <Link key={p.id} className={`chip soft ${who === p.id ? 'active' : ''}`} href={q({ who: p.id })}>{p.id === user.id ? 'Saya' : p.name.split(' ')[0]}</Link>)}
      </div>}
      <Panel title={`${done}/${items.length} selesai`} sub={items.length ? `Compliance minggu ini ${fmtPct((done / items.length) * 100, 0)} · ketuk lingkaran untuk ceklis selesai` : undefined}>
        {days.length ? days.map((d) => <div key={d} className="day-group">
          <h4>{dayName(d)} {fmtShort(d)}{d === t ? ' · hari ini' : ''}</h4>
          <TodoList items={items.filter((a) => a.dueDate === d).map((a) => toTodo(db, user, a, t))} showAssignee={isCoach} visitChecklist={db.settings.visitChecklist} />
        </div>) : <p className="empty">Tidak ada to-do minggu ini.</p>}
      </Panel>
    </>;
  }

  function PlansTab() {
    const areas = new Set([...scopeAreaIds(db, user)].filter((id) => !region || db.areas.find((a) => a.id === id)?.regionId === region));
    const plans = db.actionPlans
      .filter((p) => areas.has(p.areaId) || p.picId === user.id)
      .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.dueDate.localeCompare(b.dueDate));
    const period = periodOf(t);
    return <>
      <div className="toolbar">
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>Monthly action plan per area · {fmtPeriod(period)}</p>
        {isCoach && <AddPlanButton areas={db.areas.filter((a) => areas.has(a.id)).map((a) => ({ id: a.id, name: `${a.name} · ${db.regions.find((r) => r.id === a.regionId)?.name}` }))} people={people.map((p) => ({ id: p.id, name: p.name }))} defaultDate={addDays(t, 7)} />}
      </div>
      <div className="stack" style={{ marginTop: 0 }}>
        {plans.map((p) => {
          const overdue = isOverdue(p, t);
          const pic = db.users.find((u) => u.id === p.picId);
          const mine = p.picId === user.id || p.createdBy === user.id || user.role === 'tm' || (pic?.role === 'salesman' && team.has(pic.id));
          return <section key={p.id} id={p.id} className="panel">
            <div className="panel-head" style={{ marginBottom: 8 }}>
              <div><p className="eyebrow">{db.areas.find((a) => a.id === p.areaId)?.name} · PIC {userName(db, p.picId)}</p><h3 style={{ fontSize: 18 }}>{p.objective}</h3></div>
              <Badge kind={overdue ? 'overdue' : p.status} />
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#3d5249' }}><Target size={13} style={{ verticalAlign: -2 }} /> {p.target} · due {dueLabel(p.dueDate, t)} · dibuat {userName(db, p.createdBy)}</p>
            {mine
              ? <ProgressControl action="actionPlan.progress" id={p.id} value={p.progress} canClose={p.createdBy === user.id || user.role === 'tm'} />
              : <div className="progress-line"><div className="bar-track" style={{ flex: 1 }}><div className={`bar-fill ${overdue ? 'red' : ''}`} style={{ width: `${p.progress}%` }} /></div><b>{p.progress}%</b></div>}
          </section>;
        })}
        {!plans.length && <Panel><p className="empty">Belum ada action plan.</p></Panel>}
      </div>
    </>;
  }

  function OpportunityTab() {
    const opps = db.opportunities.filter((o) => salesmen.has(db.outlets.find((x) => x.id === o.outletId)?.salesmanId ?? '') || (o.ownerId === user.id && !region));
    const label = { activation: 'Potential activation', distribution: 'Distribution expansion', acceleration: 'Sales acceleration' } as const;
    const open = opps.filter((o) => o.status === 'open');
    return <>
      <div className="toolbar">
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{open.length} open · estimasi {fmtIdr(open.reduce((a, o) => a + o.estValue, 0))}</p>
        {isCoach && <AddOpportunityButton outlets={outletOpts.filter((o) => !o.prospect).map((o) => ({ id: o.id, name: `${o.name} · ${o.salesman}` }))} />}
      </div>
      <Panel>
        {opps.length ? <div className="list">{opps.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((o) => (
          <div key={o.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div><div className="title">{o.description}</div><div className="sub">{label[o.type]} · <Link href={`/activity/outlet/${o.outletId}`}>{db.outlets.find((x) => x.id === o.outletId)?.name}</Link> · {fmtIdr(o.estValue)} · {userName(db, o.ownerId)}</div></div>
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
          {items.map((o) => <div key={o.id} className="kanban-card"><Link href={`/activity/outlet/${o.id}`}>{o.name}</Link><small>{userName(db, o.salesmanId)} · {db.areas.find((a) => a.id === o.areaId)?.name}</small>
            {isCoach && <div className="acts"><StageAdvance id={o.id} stage={k} /></div>}
          </div>)}
        </div>;
      })}</div>
    </>;
  }

  function ComplianceTab() {
    const rows = compliance(db, salesmen, 4, t);
    const weeks = rows[0]?.cells.map((c) => c.week) ?? [];
    const heat = (pct: number | null) => (pct === null ? 'none' : pct >= 85 ? 'good' : pct >= 65 ? 'mid' : 'bad');
    return <Panel title="Activity compliance" sub="Rencana vs realisasi per salesman per minggu (to-do yang sudah lewat due date)">
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Salesman</th>{weeks.map((w) => <th key={w} className="num">{fmtShort(w)}</th>)}<th className="num">Total</th></tr></thead>
        <tbody>{rows.sort((a, b) => a.pct - b.pct).map((r) => <tr key={r.user.id}>
          <td><Link href={href('todo', { who: r.user.id })}>{r.user.name}</Link><br /><small style={{ color: 'var(--muted)' }}>{db.areas.find((a) => a.id === r.user.areaId)?.name} · {r.user.channel}</small></td>
          {r.cells.map((c) => <td key={c.week} className="num"><span className={`heat ${heat(c.pct)}`} title={`${c.done}/${c.planned}`}>{c.pct === null ? '—' : `${c.pct.toFixed(0)}%`}</span></td>)}
          <td className="num"><b>{fmtPct(r.pct, 0)}</b><br /><small style={{ color: 'var(--muted)' }}>{r.done}/{r.planned}</small></td>
        </tr>)}</tbody>
      </table></div>
      <p className="panel-note">Hijau ≥ 85% · kuning 65–84% · merah &lt; 65%. Angka selalu tampil di sel.</p>
    </Panel>;
  }
}
