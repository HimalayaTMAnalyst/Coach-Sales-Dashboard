import Link from 'next/link';
import { AlertTriangle, ArrowRight, Bell, CalendarClock, Gauge, Target, TrendingUp } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can, scopeSalesmen, scopeUserIds } from '@/lib/permissions.ts';
import { drillRows, isOverdue, kpiFor, type Level } from '@/lib/analytics.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import { fmtDate, today, addDays } from '@/lib/dates.ts';
import { dueLabel, dummyFlags, toTodo } from '@/lib/view.ts';
import { Badge, Bar, Dummy, DummyNote, KpiCard, Panel, StatusBadge } from '@/components/ui';
import { TodoList } from '@/components/todo-list';

export default async function HomePage() {
  const user = await requireUser();
  const db = await loadDb();
  const t = today();
  const salesmen = scopeSalesmen(db, user);
  const k = kpiFor(db, salesmen);
  const team = scopeUserIds(db, user);
  const hour = (new Date().getUTCHours() + 7) % 24; // WIB, independent of the server's TZ
  const greet = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';

  // To-do hari ini: own to-dos, plus team's for coaches.
  const todos = db.activities
    .filter((a) => (a.assigneeId === user.id || (can.createActivity(user) && team.has(a.assigneeId))) && (a.dueDate === t || (a.status === 'planned' && a.dueDate < t && a.dueDate >= addDays(t, -3))))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.dueDate.localeCompare(b.dueDate))
    .slice(0, 12)
    .map((a) => toTodo(db, user, a, t));

  const alerts = db.notifications
    .filter((n) => n.userId === user.id && !n.readAt && (!n.snoozedUntil || n.snoozedUntil <= t))
    .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9') || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const myPlans = [
    ...db.coachingActions.filter((c) => (c.picId === user.id || (team.has(c.picId) && db.sessions.find((s) => s.id === c.sessionId)?.coachId === user.id)) && c.status !== 'done').map((c) => ({ id: c.id, title: c.description, due: c.dueDate, status: c.status, progress: c.progress, href: `/coaching/${c.sessionId}` })),
    ...db.actionPlans.filter((p) => (p.picId === user.id || p.createdBy === user.id) && p.status !== 'done').map((p) => ({ id: p.id, title: p.objective, due: p.dueDate, status: p.status, progress: p.progress, href: `/activity?tab=plans#${p.id}` })),
  ].sort((a, b) => a.due.localeCompare(b.due)).slice(0, 5);

  // Managers: list the next level down with status.
  // TM: status per region · BRM: status per area of its region.
  const level: Level = user.role === 'tm' ? 'national' : 'region';
  const rows = drillRows(db, user, level, user.role === 'tm' ? null : user.regionId, null).rows;
  const toneOf = (s: string) => (s === 'off_track' ? 'red' : s === 'at_risk' ? 'amber' : undefined);
  const dz = dummyFlags(db);
  const tgt = dz.targets || dz.actual;

  return <div className="page">
    <div className="hero-row">
      <div>
        <p className="section-kicker">{fmtDate(t, true)}</p>
        <h2>{greet}, {user.name.split(' ')[0]}.</h2>
        <p className="lede">{k.status === 'off_track' || k.status === 'at_risk'
          ? `Projected achievement ${fmtPct(k.projectedPct)} — butuh ${fmtIdr(k.requiredRunRate)} per hari kerja untuk menutup gap.`
          : `Run rate saat ini ${fmtIdr(k.runRate)} per hari kerja. Pertahankan ritme kunjungan TOP outlet.`}</p>
      </div>
    </div>

    <Link href="/sales" className="hero-kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
      <div>
        <div className="label">Achievement MTD<Dummy on={tgt} why="Dihitung dari target dummy" /></div>
        <div className="big">{fmtPct(k.achievementPct)}</div>
        <div className="meta">{fmtIdr(k.actual)}{dz.dma ? ' (DMA)' : <Dummy />} dari target {fmtIdr(k.target)}<Dummy on={dz.targets} /></div>
        <div style={{ marginTop: 12, maxWidth: 420 }}><Bar pct={k.achievementPct} tone={k.status} marker={(k.elapsed / k.total) * 100} /></div>
        <div className="meta" style={{ fontSize: 11 }}>Garis = pro-rata hari kerja ({k.elapsed}/{k.total})</div>
      </div>
      <div className="side"><StatusBadge status={k.status} dummy={tgt} /><span className="meta">Projected <b>{fmtPct(k.projectedPct)}</b><Dummy on={tgt} /></span></div>
    </Link>

    <div className="kpi-grid three" style={{ marginTop: 12 }}>
      <KpiCard dummy={tgt} label="Gap to target" value={fmtIdr(Math.max(k.gap, 0))} icon={<Target size={12} />} />
      <KpiCard dummy={tgt} label="Required run rate" value={fmtIdr(k.requiredRunRate)} note={`vs actual ${fmtIdr(k.runRate)}/hari`} icon={<Gauge size={12} />} tone={k.requiredRunRate > k.runRate * 1.1 ? 'amber' : undefined} />
      <KpiCard dummy={tgt} label="Projected" value={fmtPct(k.projectedPct, 0)} note={fmtIdr(k.projected)} icon={<TrendingUp size={12} />} tone={toneOf(k.status)} />
    </div>

    <div className="grid-2">
      <Panel title="To-do hari ini" sub={user.role === 'tm' ? 'Semua region · ketuk lingkaran untuk ceklis' : 'Salesman region Anda · ketuk lingkaran untuk ceklis'} action={<Link className="link-btn" href="/activity">Semua <ArrowRight size={12} /></Link>}>
        <TodoList items={todos} showAssignee={can.createActivity(user)} empty="Tidak ada to-do hari ini." visitChecklist={db.settings.visitChecklist} />
      </Panel>
      <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
        <Panel title="Alert aktif" action={<Link className="link-btn" href="/inbox">Inbox <ArrowRight size={12} /></Link>}>
          {alerts.length ? <div className="list">{alerts.map((n) => (
            <Link key={n.id} href={n.href} className="list-item">
              <span className={`lead-icon ${n.type === 'RA-04' || n.type === 'RA-05' ? 'red' : 'amber'}`}>{n.type === 'RA-05' ? <AlertTriangle size={16} /> : n.type === 'RA-03' || n.type === 'RA-04' ? <CalendarClock size={16} /> : <Bell size={16} />}</span>
              <div><div className="title">{n.title}</div><div className="sub">{n.body}</div></div>
              <ArrowRight size={14} color="#a6b3ad" />
            </Link>
          ))}</div> : <p className="empty">Tidak ada alert. 🎉</p>}
        </Panel>
        <Panel title="Action plan terbuka">
          {myPlans.length ? <div className="list">{myPlans.map((p) => (
            <Link key={p.id} href={p.href} className="list-item">
              <span className={`lead-icon ${isOverdue({ dueDate: p.due, status: p.status }, t) ? 'red' : ''}`}><CalendarClock size={16} /></span>
              <div><div className="title">{p.title}</div><div className="sub">Due {dueLabel(p.due, t)} · {p.progress}%</div></div>
              <Badge kind={isOverdue({ dueDate: p.due, status: p.status }, t) ? 'overdue' : p.status} />
            </Link>
          ))}</div> : <p className="empty">Tidak ada action plan terbuka.</p>}
        </Panel>
      </div>
    </div>

    {rows.length > 0 && <Panel className="mt" title={level === 'national' ? 'Status per region' : 'Status per area'} sub="Projected achievement vs threshold" action={<Link className="link-btn" href="/sales">Drill-down <ArrowRight size={12} /></Link>}>
      <div className="list">{rows.map((r) => (
        <Link key={r.id} className="list-item" href={`/sales?level=${r.level}&id=${r.id}`}>
          <span className="avatar sm">{r.name.slice(0, 2).toUpperCase()}</span>
          <div><div className="title">{r.name}</div><div className="sub">{dz.dma ? `Actual ${fmtIdr(r.kpi.actual)} · ` : ''}Ach {fmtPct(r.kpi.achievementPct)}<Dummy on={tgt} /> · projected {fmtPct(r.kpi.projectedPct)}<Dummy on={tgt} /> · gap {fmtIdr(Math.max(r.kpi.gap, 0))}<Dummy on={tgt} /></div></div>
          <StatusBadge status={r.kpi.status} dummy={tgt} />
        </Link>
      ))}</div>
    </Panel>}
    <DummyNote show={tgt}>{dz.dma ? <>Target masih dummy — achievement, gap, projected & status dihitung darinya. Actual = DMA s/d {db.dataAsOf}.</> : 'Semua angka masih data demo (DMA belum tersinkron).'}</DummyNote>
  </div>;
}
