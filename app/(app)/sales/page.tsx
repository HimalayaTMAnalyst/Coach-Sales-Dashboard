import Link from 'next/link';
import { ChevronRight, Download, Gauge, Printer, Target, TrendingUp, Wallet, CalendarDays, Activity, NotebookPen, Star } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can } from '@/lib/permissions.ts';
import { breakdowns, comparisons, drillRows, kpiFor, nodeSalesmen, salesFor, trendFor, type Level } from '@/lib/analytics.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import { fmtShort, fmtPeriod, periodOf } from '@/lib/dates.ts';
import type { Channel, User, Database } from '@/lib/types.ts';
import { Bar, KpiCard, Panel, StatusBadge } from '@/components/ui';
import { TrendChart } from '@/components/charts';
import { PrintButton } from '@/components/print-button';

type SP = Promise<Record<string, string | string[] | undefined>>;

function rootOf(user: User): { level: Level; id: string | null } {
  switch (user.role) {
    case 'salesman': return { level: 'salesman', id: user.id };
    case 'supervisor': return { level: 'supervisor', id: user.id };
    case 'asm': return { level: 'area', id: user.areaId };
    case 'rsm': return { level: 'region', id: user.regionId };
    default: return { level: 'national', id: null };
  }
}
const ORDER: Level[] = ['national', 'region', 'area', 'supervisor', 'salesman'];

function nodeName(db: Database, level: Level, id: string | null) {
  if (level === 'national') return 'Nasional';
  if (level === 'region') return db.regions.find((r) => r.id === id)?.name ?? '?';
  if (level === 'area') return `Area ${db.areas.find((a) => a.id === id)?.name ?? '?'}`;
  const u = db.users.find((x) => x.id === id);
  return level === 'supervisor' ? `Tim ${u?.name ?? '?'}` : u?.name ?? '?';
}

/** Path from viewer root down to the current node, for breadcrumbs. */
function trail(db: Database, root: { level: Level; id: string | null }, level: Level, id: string | null) {
  const chain: { level: Level; id: string | null }[] = [];
  let cur: { level: Level; id: string | null } | null = { level, id };
  while (cur) {
    chain.unshift(cur);
    if (cur.level === root.level) break;
    const c: { level: Level; id: string | null } = cur;
    if (c.level === 'salesman') cur = { level: 'supervisor', id: db.users.find((u) => u.id === c.id)?.managerId ?? null };
    else if (c.level === 'supervisor') cur = { level: 'area', id: db.users.find((u) => u.id === c.id)?.areaId ?? null };
    else if (c.level === 'area') cur = { level: 'region', id: db.areas.find((a) => a.id === c.id)?.regionId ?? null };
    else if (c.level === 'region') cur = { level: 'national', id: null };
    else cur = null;
  }
  return chain;
}

export default async function SalesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const db = await loadDb();
  const sp = await searchParams;
  const root = rootOf(user);
  let level = (typeof sp.level === 'string' && ORDER.includes(sp.level as Level) ? sp.level : root.level) as Level;
  let id = typeof sp.id === 'string' ? sp.id : root.id;
  if (ORDER.indexOf(level) < ORDER.indexOf(root.level)) ({ level, id } = root); // cannot drill above own scope
  const channel = sp.channel === 'GT' || sp.channel === 'MT' ? (sp.channel as Channel) : null;
  const by = sp.by === 'distributor' ? 'distributor' : 'salesman';

  const salesmen = nodeSalesmen(db, user, level, id, channel);
  const k = kpiFor(db, salesmen);
  const trend = trendFor(db, salesmen);
  const { rows, childLevel } = level === 'salesman' ? { rows: [], childLevel: 'outlet' as const } : drillRows(db, user, level, id, channel, level === 'area' ? by : 'salesman');
  const bd = breakdowns(db, salesmen);
  const cmp = comparisons(db, salesmen);
  const crumbs = trail(db, root, level, id);
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { level, id, channel, by: level === 'area' ? by : null, ...extra };
    Object.entries(merged).forEach(([key, v]) => v && p.set(key, v));
    return `/sales?${p.toString()}`;
  };
  const period = periodOf(db.dataAsOf);
  const maxBrand = Math.max(1, ...bd.brands.map((b) => b.value));
  const maxSku = Math.max(1, ...bd.skus.map((b) => b.value));
  const outOfScope = salesmen.size === 0;

  // Outlet-level view for a single salesman (RA-01/RA-02 drill target).
  const outletRows = level === 'salesman' && !outOfScope ? (() => {
    const sales = salesFor(db, salesmen);
    const focus = db.skus.filter((s) => s.isFocus);
    return db.outlets.filter((o) => o.salesmanId === id && o.status === 'existing').map((o) => {
      const mine = sales.filter((s) => s.outletId === o.id);
      return {
        o,
        value: mine.reduce((a, s) => a + s.value, 0),
        last: mine.map((s) => s.date).sort().at(-1),
        missingFocus: focus.filter((f) => !mine.some((s) => s.skuId === f.id)).map((f) => f.name.split(' ').slice(0, 3).join(' ')),
      };
    }).sort((a, b) => Number(b.o.isTop) - Number(a.o.isTop) || b.value - a.value);
  })() : [];

  return <div className="page">
    <div className="toolbar">
      <nav className="breadcrumb" aria-label="Drill-down">
        {crumbs.map((c, i) => i < crumbs.length - 1
          ? <span key={i} style={{ display: 'contents' }}><Link href={qs({ level: c.level, id: c.id, by: null })}>{nodeName(db, c.level, c.id)}</Link><ChevronRight size={12} /></span>
          : <b key={i} style={{ color: 'var(--ink)' }}>{nodeName(db, c.level, c.id)}</b>)}
      </nav>
      <div className="chips no-print" role="group" aria-label="Filter channel">
        {([null, 'GT', 'MT'] as const).map((c) => <Link key={c ?? 'all'} className={`chip ${channel === c ? 'active' : ''}`} href={qs({ channel: c })}>{c ?? 'Semua channel'}</Link>)}
      </div>
    </div>

    <div className="hero-row">
      <div>
        <p className="section-kicker">Sales daily tracking · {fmtPeriod(period)}</p>
        <h2>{nodeName(db, level, id)}{channel ? ` · ${channel}` : ''}</h2>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} className="no-print">
        <StatusBadge status={k.status} />
        <a className="btn sm" href={`/api/export?level=${level}&id=${id ?? ''}&channel=${channel ?? ''}&by=${by}`}><Download />Excel</a>
        <PrintButton />
        {can.createCoaching(user) && (k.status === 'at_risk' || k.status === 'off_track') && level !== 'national' &&
          <Link className="btn sm primary" href={`/coaching/new?topic=${encodeURIComponent(`${nodeName(db, level, id)} ${k.status === 'off_track' ? 'off track' : 'at risk'}: projected ${fmtPct(k.projectedPct)}`)}${level === 'salesman' || level === 'supervisor' ? `&coached=${id}` : ''}`}><NotebookPen />Buat coaching</Link>}
      </div>
    </div>

    {outOfScope ? <Panel><p className="empty">Data di luar scope Anda.</p></Panel> : <>
      {/* ST-01 KPI cards */}
      <div className="kpi-grid seven">
        <KpiCard lead label="Target bulan" value={fmtIdr(k.target)} icon={<Target size={12} />} note={`${k.total} hari kerja`} />
        <KpiCard label="Actual MTD" value={fmtIdr(k.actual)} icon={<Wallet size={12} />} note={`s/d ${fmtShort(db.dataAsOf)}`} />
        <KpiCard label="Achievement" value={fmtPct(k.achievementPct)} icon={<Activity size={12} />} note={`pro-rata ${fmtPct((k.elapsed / k.total) * 100, 0)}`} />
        <KpiCard label="Gap to target" value={fmtIdr(k.gap)} icon={<CalendarDays size={12} />} note={`${k.total - k.elapsed} hari kerja tersisa`} />
        <KpiCard label="Run rate / hari" value={fmtIdr(k.runRate)} icon={<Gauge size={12} />} note={`${k.elapsed} hari kerja berjalan`} />
        <KpiCard label="Required run rate" value={fmtIdr(k.requiredRunRate)} tone={k.requiredRunRate > k.runRate * 1.1 ? 'amber' : undefined} icon={<Gauge size={12} />} note={k.runRate ? `${fmtPct((k.requiredRunRate / k.runRate) * 100, 0)} dari run rate` : undefined} />
        <KpiCard label="Projected achievement" value={fmtPct(k.projectedPct)} tone={k.status === 'off_track' ? 'red' : k.status === 'at_risk' ? 'amber' : undefined} icon={<TrendingUp size={12} />} note={fmtIdr(k.projected)} />
        <KpiCard label="vs bulan lalu / tahun lalu" value={cmp.lastMonth ? `${k.projected >= cmp.lastMonth ? '+' : '−'}${fmtPct(Math.abs((k.projected / cmp.lastMonth - 1) * 100), 0)}` : '—'} icon={<CalendarDays size={12} />} note={cmp.lastYear ? `YoY ${k.projected >= cmp.lastYear ? '+' : '−'}${fmtPct(Math.abs((k.projected / cmp.lastYear - 1) * 100), 0)} (projected vs actual)` : undefined} />
      </div>

      <div className="grid-2">
        <Panel title="Daily trend MTD" sub="Actual kumulatif vs target pro-rata per hari kerja">
          <TrendChart data={trend} />
        </Panel>
        <Panel title="Breakdown" sub="Per brand & outlet group (ST-05)">
          {bd.brands.map((b) => <div key={b.name} className="hbar-row"><span className="name">{b.name}</span><Bar pct={(b.value / maxBrand) * 100} /><span className="val">{fmtIdr(b.value)}</span></div>)}
          <div style={{ borderTop: '1px solid var(--line)', marginTop: 10, paddingTop: 10 }}>
            <div className="hbar-row"><span className="name">TOP outlet</span><Bar pct={(bd.top / Math.max(bd.top + bd.other, 1)) * 100} /><span className="val">{fmtPct((bd.top / Math.max(bd.top + bd.other, 1)) * 100, 0)}</span></div>
            <div className="hbar-row"><span className="name">Outlet lainnya</span><Bar pct={(bd.other / Math.max(bd.top + bd.other, 1)) * 100} tone="neutral" /><span className="val">{fmtPct((bd.other / Math.max(bd.top + bd.other, 1)) * 100, 0)}</span></div>
            <p className="panel-note">{bd.topOutletOrdered} dari {bd.topOutletCount} TOP outlet sudah order bulan ini.</p>
          </div>
        </Panel>
      </div>

      {/* ST-03 / ST-04 drill-down */}
      {level !== 'salesman' && <section className="mt">
        <div className="toolbar">
          <h3 style={{ fontSize: 21 }}>{childLevel === 'region' ? 'Per region' : childLevel === 'area' ? 'Per area' : childLevel === 'distributor' ? 'Per distributor' : childLevel === 'supervisor' ? 'Per tim supervisor' : 'Per salesman'}</h3>
          {level === 'area' && <div className="chips no-print">
            <Link className={`chip soft ${by === 'salesman' ? 'active' : ''}`} href={qs({ by: 'salesman' })}>Tim / salesman</Link>
            <Link className={`chip soft ${by === 'distributor' ? 'active' : ''}`} href={qs({ by: 'distributor' })}>Distributor</Link>
          </div>}
        </div>
        <div className="drill">
          {rows.map((r) => {
            const inner = <>
              <div className="name"><strong>{r.name}</strong><small>{r.sub ?? `Target ${fmtIdr(r.kpi.target)}`}</small></div>
              <div className="barcell"><Bar pct={r.kpi.achievementPct} tone={r.kpi.status} marker={(r.kpi.elapsed / r.kpi.total) * 100} /></div>
              <div className="metric key"><b>{fmtPct(r.kpi.achievementPct)}</b><small>Ach.</small></div>
              <div className="metric"><b>{fmtPct(r.kpi.projectedPct)}</b><small>Projected</small></div>
              <div className="metric opt"><b>{fmtIdr(r.kpi.gap)}</b><small>Gap</small></div>
              <StatusBadge status={r.kpi.status} />
            </>;
            return childLevel === 'distributor'
              ? <div key={r.id} className="drill-row">{inner}</div>
              : <Link key={r.id} className="drill-row" href={qs({ level: r.level, id: r.id, by: null })}>{inner}</Link>;
          })}
          {!rows.length && <p className="empty">Tidak ada data.</p>}
        </div>
      </section>}

      {level === 'salesman' && <Panel className="mt" title="Outlet" sub="TOP outlet ★ di atas · focus SKU yang belum diambil">
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Outlet</th><th>Channel</th><th className="num">Actual MTD</th><th>Order terakhir</th><th>Focus SKU belum diambil</th></tr></thead>
          <tbody>{outletRows.map(({ o, value, last, missingFocus }) => <tr key={o.id}>
            <td>{o.isTop && <Star size={12} fill="#e69c27" color="#e69c27" style={{ marginRight: 4 }} />}{o.name}<br /><small style={{ color: 'var(--muted)' }}>{o.code}</small></td>
            <td>{o.channel}</td>
            <td className="num">{value ? fmtIdr(value) : <span className="status off_track">Belum order</span>}</td>
            <td>{last ? fmtShort(last) : '—'}</td>
            <td style={{ fontSize: 12, color: missingFocus.length && o.isTop ? 'var(--red)' : 'var(--muted)' }}>{missingFocus.join(', ') || '✓ lengkap'}</td>
          </tr>)}</tbody>
        </table></div>
      </Panel>}

      <Panel className="mt" title="Per SKU" sub="Focus SKU ditandai">
        {bd.skus.map((s) => <div key={s.id} className="hbar-row"><span className="name">{s.isFocus ? '★ ' : ''}{s.name}</span><Bar pct={(s.value / maxSku) * 100} /><span className="val">{fmtIdr(s.value)}</span></div>)}
        <p className="panel-note">Status muncul setelah hari kerja ke-{db.settings.statusFromWorkday}. On track ≥ {db.settings.onTrackPct}%, At risk {db.settings.atRiskPct}–{db.settings.onTrackPct}%, Off track &lt; {db.settings.atRiskPct}% (projected). Projection: run rate linear berbasis hari kerja efektif.</p>
      </Panel>
    </>}
  </div>;
}
