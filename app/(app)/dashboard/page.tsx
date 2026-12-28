import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can, ROLE_LABEL, scopeSalesmen, scopeUserIds } from '@/lib/permissions.ts';
import { compliance, isOverdue, kpiFor, orderedOutlets } from '@/lib/analytics.ts';
import { diffDays, fmtPeriod, periodOf, today } from '@/lib/dates.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import type { Database, User } from '@/lib/types.ts';
import { KpiCard, Panel, StatusBadge, Bar, Dummy, DummyNote } from '@/components/ui';
import { dummyFlags } from '@/lib/view.ts';
import { MatrixChart } from '@/components/charts';

interface Unit { id: string; name: string; href: string; salesmen: Set<string>; people: Set<string> }

/** Comparison units: TM compares regions (BRM accounts); a BRM compares the salesmen of its region. */
function unitsFor(db: Database, user: User): { label: string; units: Unit[] } {
  const scope = scopeSalesmen(db, user);
  if (user.role === 'tm') {
    return { label: 'Region', units: db.regions.map((r) => ({
      id: r.id, name: r.name, href: `/sales?level=region&id=${r.id}`,
      salesmen: new Set([...scope].filter((s) => db.users.find((u) => u.id === s)?.regionId === r.id)),
      people: new Set(db.users.filter((u) => u.regionId === r.id).map((u) => u.id)),
    })) };
  }
  return { label: 'Salesman', units: db.users.filter((u) => scope.has(u.id)).map((s) => ({ id: s.id, name: s.name, href: `/sales?level=salesman&id=${s.id}`, salesmen: new Set([s.id]), people: new Set([s.id]) })) };
}

export default async function DashboardPage() {
  const user = await requireUser();
  if (!can.viewDashboard(user)) redirect('/');
  const db = await loadDb();
  const t = today();
  const period = periodOf(db.dataAsOf);
  const { label, units } = unitsFor(db, user);
  const comp = compliance(db, scopeUserIds(db, user), 4, t);
  const monthStart = `${period}-01`;

  const ordered = orderedOutlets(db);
  const rows = units.map((u) => {
    const k = kpiFor(db, u.salesmen);
    const silentTop = db.outlets.filter((o) => o.isTop && u.salesmen.has(o.salesmanId) && !ordered.has(o.id)).length;
    const overduePlans = db.actionPlans.filter((p) => u.people.has(p.picId) && isOverdue(p, t)).length + db.coachingActions.filter((a) => u.people.has(a.picId) && isOverdue(a, t)).length;
    const alerts = silentTop + overduePlans + (k.status === 'at_risk' || k.status === 'off_track' ? 1 : 0);
    const c = comp.filter((r) => u.salesmen.has(r.user.id));
    const planned = c.reduce((a, r) => a + r.planned, 0);
    const done = c.reduce((a, r) => a + r.done, 0);
    const acts = db.activities.filter((a) => u.people.has(a.assigneeId) && a.status === 'done' && a.dueDate >= monthStart && a.dueDate <= t);
    return {
      ...u, k, alerts, silentTop, overduePlans,
      compliance: planned ? (done / planned) * 100 : 0,
      visits: acts.filter((a) => a.type === 'outlet_visit' || a.type === 'new_outlet').length,
      followups: acts.filter((a) => a.type === 'distributor_followup').length,
      registered: db.outlets.filter((o) => o.stage === 'registered' && u.salesmen.has(o.salesmanId)).length,
    };
  });

  // MD-03 coaching effectiveness per coach
  const scopeIds = scopeUserIds(db, user);
  const coaches = db.users.filter((u) => scopeIds.has(u.id) && (u.role === 'brm' || u.role === 'tm'));
  const coachRows = coaches.map((c) => {
    const sessions = db.sessions.filter((s) => s.coachId === c.id && s.date.startsWith(period));
    const acts = db.coachingActions.filter((a) => db.sessions.find((s) => s.id === a.sessionId)?.coachId === c.id);
    const due = acts.filter((a) => a.dueDate < t || a.status === 'done');
    const onTime = due.filter((a) => a.status === 'done' && a.updatedAt.slice(0, 10) <= a.dueDate).length;
    const all = db.sessions.filter((s) => s.coachId === c.id);
    const fbOk = all.filter((s) => s.feedbackAt && diffDays(s.date, s.feedbackAt.slice(0, 10)) <= 2).length;
    const fbDue = all.filter((s) => s.feedbackAt || diffDays(s.date, t) > 2).length;
    const rated = all.filter((s) => s.rating);
    return { c, sessions: sessions.length, onTimePct: due.length ? (onTime / due.length) * 100 : null, overdue: acts.filter((a) => isOverdue(a, t)).length, feedbackPct: fbDue ? (fbOk / fbDue) * 100 : null, rating: rated.length ? rated.reduce((a, s) => a + s.rating!, 0) / rated.length : null };
  }).sort((a, b) => b.sessions - a.sessions);

  // PRD success metrics (targets 3 months after rollout)
  const spvRows = coachRows.filter((r) => r.c.role === 'brm');
  const avgSessions = spvRows.length ? spvRows.reduce((a, r) => a + r.sessions, 0) / spvRows.length : 0;
  const allActs = db.coachingActions.filter((a) => coaches.some((c) => db.sessions.find((s) => s.id === a.sessionId)?.coachId === c.id));
  const dueActs = allActs.filter((a) => a.dueDate < t || a.status === 'done');
  const onTimeAll = dueActs.length ? (dueActs.filter((a) => a.status === 'done' && a.updatedAt.slice(0, 10) <= a.dueDate).length / dueActs.length) * 100 : 0;
  const sess = db.sessions.filter((s) => coaches.some((c) => c.id === s.coachId));
  const fbDueAll = sess.filter((s) => s.feedbackAt || diffDays(s.date, t) > 2);
  const fbAll = fbDueAll.length ? (fbDueAll.filter((s) => s.feedbackAt && diffDays(s.date, s.feedbackAt.slice(0, 10)) <= 2).length / fbDueAll.length) * 100 : 0;
  const tops = db.outlets.filter((o) => o.isTop && scopeSalesmen(db, user).has(o.salesmanId));
  const topOrdered = tops.length ? (tops.filter((o) => ordered.has(o.id)).length / tops.length) * 100 : 0;
  const total = kpiFor(db, scopeSalesmen(db, user));
  const ranked = [...rows].sort((a, b) => b.k.projectedPct - a.k.projectedPct);
  // * = placeholder: targets (+ achievement/projected/status), salesman units (their outlet split), demo activity & coaching.
  const dz = dummyFlags(db);
  const unitDummy = label === 'Salesman' && dz.salesmen;
  const actDummy = dz.actual || unitDummy;
  const tgtDummy = dz.targets || actDummy;
  const heat = (v: number | null, good: number, mid: number) => (v === null ? 'none' : v >= good ? 'good' : v >= mid ? 'mid' : 'bad');

  return <div className="page">
    <div className="hero-row"><div><p className="section-kicker">Management dashboard · {fmtPeriod(period)}</p><h2>Performance & effectiveness per {label.toLowerCase()}</h2></div></div>

    <div className="kpi-grid">
      <KpiCard lead dummy={dz.targets || dz.actual} label="Achievement MTD" value={fmtPct(total.achievementPct)} note={`${fmtIdr(total.actual)} / ${fmtIdr(total.target)}`} />
      <KpiCard dummy={dz.targets || dz.actual} label="Projected" value={fmtPct(total.projectedPct)} tone={total.status === 'off_track' ? 'red' : total.status === 'at_risk' ? 'amber' : undefined} note={`gap ${fmtIdr(total.gap)}`} />
      <KpiCard dummy={tgtDummy} label={`${label} at risk / off track`} value={`${rows.filter((r) => r.k.status === 'at_risk' || r.k.status === 'off_track').length} / ${rows.length}`} tone={rows.some((r) => r.k.status === 'off_track') ? 'red' : undefined} note="berdasarkan projected" />
      <KpiCard label="Alert aktif" value={String(rows.reduce((a, r) => a + r.alerts, 0))} note="TOP outlet, overdue, early warning" />
    </div>

    <Panel className="mt" title={`${label} scorecard`} sub="MD-01 · achievement, projected, status, alert aktif">
      <div className="table-wrap"><table className="data">
        <thead><tr><th>{label}<Dummy on={unitDummy} why="Salesman & pembagian outletnya masih dummy" /></th><th className="num">Target<Dummy on={dz.targets} /></th><th className="num">Actual{dz.dma ? ' (DMA)' : ''}<Dummy on={actDummy} /></th><th>Achievement<Dummy on={tgtDummy} /></th><th className="num">Projected<Dummy on={tgtDummy} /></th><th>Status<Dummy on={tgtDummy} /></th><th className="num">Alert</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>
          <td><Link href={r.href}>{r.name}</Link></td>
          <td className="num">{fmtIdr(r.k.target)}</td><td className="num">{fmtIdr(r.k.actual)}</td>
          <td style={{ minWidth: 140 }}><div className="progress-line"><Bar pct={r.k.achievementPct} tone={r.k.status} marker={(r.k.elapsed / r.k.total) * 100} /><b>{fmtPct(r.k.achievementPct, 0)}</b></div></td>
          <td className="num">{fmtPct(r.k.projectedPct)}</td>
          <td><StatusBadge status={r.k.status} /></td>
          <td className="num" title={`${r.silentTop} TOP outlet belum order · ${r.overduePlans} action plan overdue`}>{r.alerts}</td>
        </tr>)}
        <tr className="total"><td>Total</td><td className="num">{fmtIdr(total.target)}</td><td className="num">{fmtIdr(total.actual)}</td><td>{fmtPct(total.achievementPct)}</td><td className="num">{fmtPct(total.projectedPct)}</td><td><StatusBadge status={total.status} /></td><td className="num">{rows.reduce((a, r) => a + r.alerts, 0)}</td></tr>
        </tbody>
      </table></div>
    </Panel>

    <div className="grid-2 even">
      <Panel title="Activity effectiveness" sub={<>MD-02 · compliance 4 minggu & realisasi MTD<Dummy on={dz.operational} why="Aktivitas contoh (demo) sampai BRM mulai mencatat" /></>}>
        <div className="table-wrap"><table className="data">
          <thead><tr><th>{label}</th><th className="num">Compliance</th><th className="num">Visit</th><th className="num">Follow-up</th><th className="num">Outlet baru</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.name}</td><td className="num"><span className={`heat ${heat(r.compliance, 85, 65)}`}>{r.compliance.toFixed(0)}%</span></td><td className="num">{r.visits}</td><td className="num">{r.followups}</td><td className="num">{r.registered}</td></tr>)}</tbody>
        </table></div>
      </Panel>
      <Panel title="Achievement vs activity" sub={<>MD-04 · aktivitas tinggi tapi hasil rendah ada di kanan-bawah<Dummy on={tgtDummy || dz.operational} /></>}>
        <MatrixChart threshold={db.settings.atRiskPct} data={rows.map((r) => ({ name: r.name.replace(/^Tim /, ''), compliance: r.compliance, achievement: r.k.projectedPct, status: r.k.status }))} />
        <p className="panel-note">Warna = status (dengan label di tabel scorecard). Garis putus: threshold projected {db.settings.atRiskPct}% & compliance 80%.</p>
      </Panel>
    </div>

    <Panel className="mt" title="Coaching effectiveness" sub={<>MD-03 · per coach<Dummy on={dz.operational} why="Sesi coaching contoh (demo) sampai BRM mulai mencatat" /></>}>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Coach</th><th className="num">Sesi bulan ini</th><th className="num">Action plan tepat waktu</th><th className="num">Overdue</th><th className="num">Feedback ≤ 2 hari</th><th className="num">Rating</th></tr></thead>
        <tbody>{coachRows.map((r) => <tr key={r.c.id}>
          <td>{r.c.name}<br /><small style={{ color: 'var(--muted)' }}>{ROLE_LABEL[r.c.role]} · {db.regions.find((x) => x.id === r.c.regionId)?.name ?? 'Nasional'}</small></td>
          <td className="num"><span className={`heat ${heat(r.sessions, 4, 2)}`}>{r.sessions}</span></td>
          <td className="num"><span className={`heat ${heat(r.onTimePct, 70, 50)}`}>{r.onTimePct === null ? '—' : `${r.onTimePct.toFixed(0)}%`}</span></td>
          <td className="num">{r.overdue ? <span className="status overdue">{r.overdue}</span> : 0}</td>
          <td className="num"><span className={`heat ${heat(r.feedbackPct, 80, 60)}`}>{r.feedbackPct === null ? '—' : `${r.feedbackPct.toFixed(0)}%`}</span></td>
          <td className="num">{r.rating ? r.rating.toFixed(1) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </Panel>

    <div className="grid-2 even">
      <Panel title="Ranking" sub={<>MD-05 · berdasarkan projected achievement<Dummy on={tgtDummy} /></>}>
        {ranked.map((r, i) => <div key={r.id} className="hbar-row"><span className="name">{i + 1}. {r.name}</span><Bar pct={Math.min(r.k.projectedPct, 130) / 1.3} tone={r.k.status} marker={db.settings.onTrackPct / 1.3} /><span className="val">{fmtPct(r.k.projectedPct, 0)}</span></div>)}
        <p className="panel-note">Garis = {db.settings.onTrackPct}% (skala 0–130%).</p>
      </Panel>
      <Panel title="Success metrics" sub={<>Target PRD 3 bulan setelah rollout<Dummy on={dz.operational} why="Dihitung dari aktivitas & coaching contoh" /></>}>
        <div className="list">
          {[
            ['Coaching session per BRM / bulan', avgSessions.toFixed(1), '≥ 4 sesi', avgSessions >= 4],
            ['Action plan selesai tepat waktu', fmtPct(onTimeAll, 0), '≥ 70%', onTimeAll >= 70],
            ['Feedback coaching diisi ≤ 2 hari', fmtPct(fbAll, 0), '≥ 80%', fbAll >= 80],
            ['TOP outlet order bulan berjalan', fmtPct(topOrdered, 0), 'naik vs baseline', null],
            [`${label} at risk teridentifikasi < hari kerja ke-10`, `${rows.filter((r) => r.k.status === 'at_risk' || r.k.status === 'off_track').length} ${label.toLowerCase()}`, '100%', null],
          ].map(([l, v, target, ok]) => <div key={String(l)} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}>
            <div><div className="title" style={{ fontSize: 13 }}>{l}</div><div className="sub">Target {target}</div></div>
            <b style={{ fontFamily: 'var(--serif)', fontSize: 20, fontWeight: 500 }}>{v}</b>
            {ok === null ? <span className="status pending">Baseline</span> : ok ? <span className="status on_track">✓ Tercapai</span> : <span className="status at_risk">Belum</span>}
          </div>)}
        </div>
      </Panel>
    </div>
    <DummyNote show={tgtDummy || dz.operational}>{dz.dma ? <>Data dummy: target (dan achievement / projected / status yang dihitung darinya){unitDummy ? ', salesman & pembagian outletnya' : ''}, serta aktivitas & coaching contoh. Actual = DMA s/d {db.dataAsOf}.</> : 'Semua angka masih data demo (DMA belum tersinkron).'}</DummyNote>
  </div>;
}
