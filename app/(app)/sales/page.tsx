import Link from 'next/link';
import { ChevronRight, Download, Gauge, Printer, Target, TrendingUp, Wallet, CalendarDays, Activity, NotebookPen, Star } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb, loadDma } from '@/lib/store.ts';
import { dmaSummary } from '@/lib/dma-view.ts';
import { can } from '@/lib/permissions.ts';
import { breakdowns, comparisons, drillRows, kpiFor, nodeSalesmen, outletFacts, trendFor, type Level } from '@/lib/analytics.ts';
import { fmtIdr, fmtPct } from '@/lib/kpi.ts';
import { fmtShort, fmtPeriod, periodOf } from '@/lib/dates.ts';
import type { Channel, User, Database } from '@/lib/types.ts';
import { Bar, Dummy, DummyNote, KpiCard, Panel, StatusBadge } from '@/components/ui';
import { dummyFlags } from '@/lib/view.ts';
import { TrendChart } from '@/components/charts';
import { PrintButton } from '@/components/print-button';

type SP = Promise<Record<string, string | string[] | undefined>>;

/** Sales tracking is region-based: TM starts national, each BRM at its own region. */
function rootOf(user: User): { level: Level; id: string | null } {
  return user.role === 'tm' ? { level: 'national', id: null } : { level: 'region', id: user.regionId };
}
const ORDER: Level[] = ['national', 'region', 'area', 'salesman'];

function nodeName(db: Database, level: Level, id: string | null) {
  if (level === 'national') return 'Nasional';
  if (level === 'region') return db.regions.find((r) => r.id === id)?.name ?? '?';
  if (level === 'area') return `Area ${db.areas.find((a) => a.id === id)?.name ?? '?'}`;
  return db.users.find((x) => x.id === id)?.name ?? '?';
}

/** Path from viewer root down to the current node, for breadcrumbs. */
function trail(db: Database, root: { level: Level; id: string | null }, level: Level, id: string | null) {
  const chain: { level: Level; id: string | null }[] = [];
  let cur: { level: Level; id: string | null } | null = { level, id };
  while (cur) {
    chain.unshift(cur);
    if (cur.level === root.level) break;
    const c: { level: Level; id: string | null } = cur;
    if (c.level === 'salesman') cur = { level: 'area', id: db.users.find((u) => u.id === c.id)?.areaId ?? null };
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
  // * = placeholder: targets (and what derives from them); below area level also the salesman split of real sales.
  const dz = dummyFlags(db);
  const actDummy = dz.actual || (level === 'salesman' && dz.salesmen);
  const tgtDummy = dz.targets || actDummy;

  // DMA secondary sales (Fabric) for the region in view — national, region or the area's region.
  const dmaStore = level === 'salesman' ? null : await loadDma();
  const dmaRegion = level === 'region' ? db.regions.find((r) => r.id === id) : level === 'area' ? db.regions.find((r) => r.id === db.areas.find((a) => a.id === id)?.regionId) : null;
  const dma = dmaStore ? dmaSummary(dmaStore.snapshot, level === 'national' ? null : dmaRegion?.code ?? '__none__') : null;
  const regionNameByCode = new Map(db.regions.map((r) => [r.code, r.name]));
  const pctChange = (a: number, b: number) => (b ? `${a >= b ? '+' : '−'}${fmtPct(Math.abs((a / b - 1) * 100), 0)}` : '—');
  const maxDma = Math.max(1, ...(dma?.rows.map((r) => r.mtd) ?? [1]));

  // Outlet-level view for a single salesman (RA-01/RA-02 drill target).
  const outletRows = level === 'salesman' && !outOfScope ? (() => {
    const focus = db.skus.filter((s) => s.isFocus);
    return db.outlets.filter((o) => o.salesmanId === id && o.status === 'existing').map((o) => {
      const f = outletFacts(db, o.id);
      return {
        o,
        value: f.mtd,
        last: f.last ?? undefined,
        missingFocus: focus.filter((x) => !f.skus.includes(x.id)).map((x) => x.name.split(' ').slice(0, 3).join(' ')),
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
        <h2>{nodeName(db, level, id)}{level === 'salesman' && <Dummy on={dz.salesmen} why="Salesman & pembagian outletnya masih dummy" />}{channel ? ` · ${channel}` : ''}</h2>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} className="no-print">
        <StatusBadge status={k.status} dummy={tgtDummy} />
        <a className="btn sm" href={`/api/export?level=${level}&id=${id ?? ''}&channel=${channel ?? ''}&by=${by}`}><Download />Excel</a>
        <PrintButton />
        {can.createCoaching(user) && (k.status === 'at_risk' || k.status === 'off_track') && level !== 'national' &&
          <Link className="btn sm primary" href={`/coaching/new?topic=${encodeURIComponent(`${nodeName(db, level, id)} ${k.status === 'off_track' ? 'off track' : 'at risk'}: projected ${fmtPct(k.projectedPct)}`)}${level === 'salesman' ? `&coached=${id}` : level === 'region' && user.role === 'tm' ? `&coached=${db.users.find((u) => u.role === 'brm' && u.regionId === id)?.id ?? ''}` : ''}`}><NotebookPen />Buat coaching</Link>}
      </div>
    </div>

    {outOfScope ? <Panel><p className="empty">Data di luar scope Anda.</p></Panel> : <>
      {/* ST-01 KPI cards */}
      <div className="kpi-grid seven">
        <KpiCard lead dummy={dz.targets} label="Target bulan" value={fmtIdr(k.target)} icon={<Target size={12} />} note={`${k.total} hari kerja`} />
        <KpiCard dummy={actDummy} label={dz.dma ? 'Actual MTD (DMA)' : 'Actual MTD'} value={fmtIdr(k.actual)} icon={<Wallet size={12} />} note={`s/d ${fmtShort(db.dataAsOf)}`} />
        <KpiCard dummy={tgtDummy} label="Achievement" value={fmtPct(k.achievementPct)} icon={<Activity size={12} />} note={`pro-rata ${fmtPct((k.elapsed / k.total) * 100, 0)}`} />
        <KpiCard dummy={tgtDummy} label="Gap to target" value={fmtIdr(k.gap)} icon={<CalendarDays size={12} />} note={`${k.total - k.elapsed} hari kerja tersisa`} />
        <KpiCard dummy={actDummy} label="Run rate / hari" value={fmtIdr(k.runRate)} icon={<Gauge size={12} />} note={`${k.elapsed} hari kerja berjalan`} />
        <KpiCard dummy={tgtDummy} label="Required run rate" value={fmtIdr(k.requiredRunRate)} tone={k.requiredRunRate > k.runRate * 1.1 ? 'amber' : undefined} icon={<Gauge size={12} />} note={k.runRate ? `${fmtPct((k.requiredRunRate / k.runRate) * 100, 0)} dari run rate` : undefined} />
        <KpiCard dummy={tgtDummy} label="Projected achievement" value={fmtPct(k.projectedPct)} tone={k.status === 'off_track' ? 'red' : k.status === 'at_risk' ? 'amber' : undefined} icon={<TrendingUp size={12} />} note={fmtIdr(k.projected)} />
        <KpiCard dummy={actDummy} label="vs bulan lalu / tahun lalu" value={cmp.lastMonth ? `${k.projected >= cmp.lastMonth ? '+' : '−'}${fmtPct(Math.abs((k.projected / cmp.lastMonth - 1) * 100), 0)}` : '—'} icon={<CalendarDays size={12} />} note={cmp.lastYear ? `YoY ${k.projected >= cmp.lastYear ? '+' : '−'}${fmtPct(Math.abs((k.projected / cmp.lastYear - 1) * 100), 0)} (projected vs actual)` : undefined} />
      </div>

      <div className="grid-2">
        <Panel title="Daily trend MTD" sub={<>Actual kumulatif{dz.dma ? ' (DMA)' : ''}<Dummy on={actDummy} /> vs target pro-rata<Dummy on={dz.targets} /> per hari kerja</>}>
          <TrendChart data={trend} targetDummy={dz.targets} />
        </Panel>
        <Panel title="Breakdown" sub={dz.dma ? 'Per kategori DMA & TOP outlet (ST-05)' : 'Per brand & outlet group (ST-05)'}>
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
          <h3 style={{ fontSize: 21 }}>{childLevel === 'region' ? 'Per region' : childLevel === 'area' ? 'Per area' : childLevel === 'distributor' ? 'Per distributor' : 'Per salesman'}</h3>
          {level === 'area' && <div className="chips no-print">
            <Link className={`chip soft ${by === 'salesman' ? 'active' : ''}`} href={qs({ by: 'salesman' })}>Salesman</Link>
            <Link className={`chip soft ${by === 'distributor' ? 'active' : ''}`} href={qs({ by: 'distributor' })}>Distributor</Link>
          </div>}
        </div>
        <div className="drill">
          {rows.map((r) => {
            const inner = <>
              <div className="name"><strong>{r.name}{childLevel === 'salesman' && <Dummy on={dz.salesmen} why="Salesman & pembagian outletnya masih dummy" />}</strong><small>{dz.dma ? <>Actual {fmtIdr(r.kpi.actual)}<Dummy on={dz.actual || (childLevel === 'salesman' && dz.salesmen)} /> · target {fmtIdr(r.kpi.target)}<Dummy on={dz.targets} /></> : r.sub ?? `Target ${fmtIdr(r.kpi.target)}`}</small></div>
              <div className="barcell"><Bar pct={r.kpi.achievementPct} tone={r.kpi.status} marker={(r.kpi.elapsed / r.kpi.total) * 100} /></div>
              <div className="metric key"><b>{fmtPct(r.kpi.achievementPct)}<Dummy on={tgtDummy || (childLevel === 'salesman' && dz.salesmen)} /></b><small>Ach.</small></div>
              <div className="metric"><b>{fmtPct(r.kpi.projectedPct)}<Dummy on={tgtDummy || (childLevel === 'salesman' && dz.salesmen)} /></b><small>Projected</small></div>
              <div className="metric opt"><b>{fmtIdr(r.kpi.gap)}<Dummy on={tgtDummy || (childLevel === 'salesman' && dz.salesmen)} /></b><small>Gap</small></div>
              <StatusBadge status={r.kpi.status} dummy={tgtDummy || (childLevel === 'salesman' && dz.salesmen)} />
            </>;
            return childLevel === 'distributor'
              ? <div key={r.id} className="drill-row">{inner}</div>
              : <Link key={r.id} className="drill-row" href={qs({ level: r.level, id: r.id, by: null })}>{inner}</Link>;
          })}
          {!rows.length && <p className="empty">Tidak ada data.</p>}
        </div>
      </section>}

      {level === 'salesman' && <Panel className="mt" title="Outlet" sub={<>{dz.dma ? 'Customer DMA (penjualan asli) · pembagian ke salesman masih dummy' : 'TOP outlet ★ di atas'}<Dummy on={dz.salesmen} /> · focus SKU<Dummy on={dz.focus} why="Focus SKU contoh — atur di Admin" /> yang belum diambil · klik outlet untuk riwayat aktivitas</>}>
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Outlet</th><th>Channel</th><th className="num">Actual MTD</th><th>Order terakhir</th><th>Focus SKU belum diambil</th></tr></thead>
          <tbody>{outletRows.map(({ o, value, last, missingFocus }) => <tr key={o.id}>
            <td>{o.isTop && <Star size={12} fill="#e69c27" color="#e69c27" style={{ marginRight: 4 }} />}<Link href={`/activity/outlet/${o.id}`}>{o.name}</Link><br /><small style={{ color: 'var(--muted)' }}>{o.code}</small></td>
            <td>{o.channel}</td>
            <td className="num">{value ? fmtIdr(value) : <span className="status off_track">Belum order</span>}</td>
            <td>{last ? fmtShort(last) : '—'}</td>
            <td style={{ fontSize: 12, color: missingFocus.length && o.isTop ? 'var(--red)' : 'var(--muted)' }}>{missingFocus.join(', ') || '✓ lengkap'}</td>
          </tr>)}</tbody>
        </table></div>
      </Panel>}

      {dmaStore && <Panel className="mt" title="DMA secondary sales" sub={dma ? `Sumber ${dmaStore.snapshot?.table.startsWith("Sales Dashboard") ? "Himalaya Sales Dashboard" : "Fabric (sama dengan Himalaya Sales Dashboard)"} · net DBP CPD OTC · data s/d ${fmtShort(dma.maxDate)}${dmaStore.snapshot ? ` · sync ${new Date(dmaStore.snapshot.syncedAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}` : ''}` : 'Belum ada data DMA'}>
        {dma ? <>
          <div className="kpi-grid" style={{ marginTop: 0 }}>
            <KpiCard lead label={`Net DBP MTD ${fmtPeriod(dma.period)}`} value={fmtIdr(dma.mtd)} icon={<Wallet size={12} />} />
            <KpiCard label="vs bulan lalu (hari yang sama)" value={pctChange(dma.mtd, dma.prevSameDays)} note={fmtIdr(dma.prevSameDays)} icon={<TrendingUp size={12} />} tone={dma.prevSameDays && dma.mtd < dma.prevSameDays ? 'amber' : undefined} />
            <KpiCard label="Bulan lalu (penuh)" value={fmtIdr(dma.prevMonth)} icon={<CalendarDays size={12} />} />
            <KpiCard label="Bulan sama tahun lalu" value={fmtIdr(dma.lastYearMonth)} icon={<CalendarDays size={12} />} />
          </div>
          <h4 className="sub-head">{level === 'national' ? 'Per region' : `Per branch · ${dmaRegion?.name ?? ''}`}</h4>
          {dma.rows.map((row) => <div key={row.key} className="hbar-row"><span className="name">{level === 'national' ? regionNameByCode.get(row.key) ?? row.key : row.key}</span><Bar pct={(row.mtd / maxDma) * 100} /><span className="val">{fmtIdr(row.mtd)} <small style={{ color: 'var(--muted)' }}>{pctChange(row.mtd, row.prev)}</small></span></div>)}
          {!dma.rows.length && <p className="empty">Tidak ada transaksi DMA untuk region ini.</p>}
          <div className="chips" style={{ marginTop: 12 }}>{dma.channels.map((c) => <span key={c.key} className="chip">{c.key} · {fmtIdr(c.mtd)}</span>)}</div>
          <p className="panel-note">Persentase = MTD vs bulan lalu sampai tanggal yang sama. {dz.dma ? 'Angka actual di atas memakai data DMA yang sama; target masih dummy*.' : 'Angka di atas masih data demo/upload.'}</p>
        </> : <p className="empty">{dmaStore.error ? `Sync DMA gagal: ${dmaStore.error}` : 'Koneksi DMA (Fabric) belum diatur.'}{can.admin(user) ? <> <Link href="/admin#dma">Atur di Admin</Link></> : null}</p>}
      </Panel>}

      <Panel className="mt" title="Per SKU" sub={<>{dz.dma ? `${bd.skus.length - (bd.skus.some((x) => x.id === 'S-OTHER') ? 1 : 0)} SKU terlaris DMA · ` : ''}Focus SKU ★<Dummy on={dz.focus} why="Focus SKU contoh — atur di Admin" /></>}>
        {bd.skus.slice(0, 15).map((s) => <div key={s.id} className="hbar-row"><span className="name">{s.isFocus ? '★ ' : ''}{s.name}</span><Bar pct={(s.value / maxSku) * 100} /><span className="val">{fmtIdr(s.value)}</span></div>)}
        <DummyNote show={tgtDummy || actDummy}>{dz.dma ? <>Data dummy: target, status & achievement (dihitung dari target dummy), nama salesman dan pembagian outlet per salesman. Actual, run rate, outlet, SKU dan perbandingan bulan lalu/tahun lalu = DMA s/d {fmtShort(db.dataAsOf)}.</> : 'Semua angka masih data demo (DMA belum tersinkron).'}</DummyNote>
        <p className="panel-note">Status muncul setelah hari kerja ke-{db.settings.statusFromWorkday}. On track ≥ {db.settings.onTrackPct}%, At risk {db.settings.atRiskPct}–{db.settings.onTrackPct}%, Off track &lt; {db.settings.atRiskPct}% (projected). Projection: run rate linear berbasis hari kerja efektif.</p>
      </Panel>
    </>}
  </div>;
}
