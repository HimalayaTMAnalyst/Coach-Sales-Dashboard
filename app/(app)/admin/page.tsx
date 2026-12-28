import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth.ts';
import { loadDb, loadDma } from '@/lib/store.ts';
import { dmaAuth } from '@/lib/dma.ts';
import { can } from '@/lib/permissions.ts';
import { daysInPeriod, fmtPeriod, periodOf } from '@/lib/dates.ts';
import { fmtIdr, isWorkingDay, workingDays } from '@/lib/kpi.ts';
import { userName } from '@/lib/view.ts';
import { Panel } from '@/components/ui';
import { CalendarEditor, ChecklistTemplate, DmaControls, FocusSkus, JobControls, SettingsForm, TopOutlets, UploadBox } from './admin-client';

export default async function AdminPage() {
  const user = await requireUser();
  if (!can.admin(user)) redirect('/');
  const db = await loadDb();
  const period = periodOf(db.dataAsOf);
  const dma = await loadDma();
  const regionTargetMonths = [...(db.regionTargets ?? []).reduce((m, t) => m.set(t.period, (m.get(t.period) ?? 0) + Math.max(0, t.value)), new Map<string, number>())].sort((a, b) => a[0].localeCompare(b[0]));
  const dmaConn = await dmaAuth();
  const days = daysInPeriod(period).map((d) => ({ date: d, working: isWorkingDay(d, db.calendar), holiday: db.calendar.holidays.includes(d) }));
  return <div className="page">
    <div className="hero-row"><div><p className="section-kicker">Admin · Trade Marketing</p><h2>Master data, target & threshold</h2>
      <p className="lede">{db.master === 'dma'
        ? <>Sumber data aktif: <b>DMA (Himalaya Sales Dashboard)</b> — region, area (branch), outlet (customer) dan SKU asli; actual sales tersinkron otomatis. Yang masih dummy<sup className="dummy-mark">*</sup>: nama salesman & pembagian outlet{db.dummy?.targets !== false ? ', target' : ''}{db.dummy?.focusSkus !== false ? ', focus SKU' : ''}{db.dummy?.operational !== false ? ', aktivitas & coaching contoh' : ''}.</>
        : <>Mode demo: data sales di-upload harian via CSV (export Excel/DMS) atau sinkron DMA di bawah.</>}</p></div></div>

    <div className="grid-2 even" style={{ marginTop: 0 }}>
      {db.master === 'dma'
        ? <Panel title="Data sales" sub={`DMA s/d ${db.dataAsOf}`}>
          <div className="list">
            {[
              ['Area (branch / channel MT)', db.areas.length],
              ['Outlet (customer DMA terbesar per area)', db.outlets.filter((o) => o.id.startsWith('O-')).length],
              ['SKU (terlaris 3 bulan)', db.skus.length],
              ['Salesman (dummy*)', db.users.filter((u) => u.role === 'salesman').length],
            ].map(([l, v]) => <div key={String(l)} className="list-item" style={{ gridTemplateColumns: '1fr auto' }}><span>{l}</span><b>{Number(v).toLocaleString('en-US')}</b></div>)}
          </div>
          {(dma.master?.unmapped.net ?? 0) !== 0 && <div className="error-box">Rp {Math.round(dma.master!.unmapped.net).toLocaleString('en-US')} dari area baru belum masuk master ({dma.master!.unmapped.areas.slice(0, 4).join(', ')}). Tekan “Reset & bangun ulang data” untuk memasukkannya.</div>}
          <p className="panel-note">Customer di luar daftar outlet tetap dihitung di total area/region/nasional. Upload sales CSV dinonaktifkan selama sumbernya DMA.</p>
        </Panel>
        : <Panel title="Upload data sales harian" sub={`Data saat ini s/d ${db.dataAsOf} · ${db.sales.length.toLocaleString('en-US')} baris`}>
          <UploadBox kind="sales" columns="date, outlet_code, sku_code, qty, value" />
        </Panel>}
      <Panel title={<>Upload target{db.dummy?.targets !== false && <sup className="dummy-mark" title="Target saat ini masih dummy">*</sup>}</>} sub={`Target ${fmtPeriod(period)}: ${fmtIdr(db.targets.filter((t) => t.period === period).reduce((s, t) => s + t.value, 0))}${db.dummy?.targets !== false ? ' · masih dummy — upload sheet target untuk menghapus tanda *' : regionTargetMonths.length ? ' · dari sheet target' : ' · dari upload'}`}>
        <UploadBox kind="region-targets" columns="" note="Sheet target FY (.xlsx atau CSV): baris bulan (tanggal), lalu satu baris per region DMA (SUMATERA, CENTRAL JAVA, …) dan channel MT (HABA, MMKA, MTKA). Total diabaikan. Target region dibagi ke area menurut penjualan DMA 3 bulan, lalu rata ke salesman." />
        {regionTargetMonths.length > 0 && <p className="panel-note">Target sheet tersimpan: {regionTargetMonths.map(([p, v]) => `${fmtPeriod(p)} ${fmtIdr(v)}`).join(' · ')}</p>}
        <details style={{ marginTop: 10 }}><summary className="panel-note" style={{ cursor: 'pointer' }}>Atau upload target per salesman (CSV)</summary>
          <UploadBox kind="targets" columns="period (YYYY-MM), salesman_username, value" />
        </details>
      </Panel>
    </div>

    <Panel className="mt" id="dma" title="Koneksi DMA (Microsoft Fabric)" sub="Secondary sales yang sama dengan Himalaya Sales Dashboard (CPD OTC)">
      <DmaControls conn={{ missing: dmaConn.missing, mode: dmaConn.mode, servicePrincipal: dmaConn.servicePrincipal, dashboardHost: dmaConn.dashboardHost, auth: dmaConn.auth }} status={{ lastAttempt: dma.lastAttempt, ok: dma.ok, error: dma.error, maxDate: dma.snapshot?.maxDate, syncedAt: dma.snapshot?.syncedAt, rows: (dma.snapshot?.daily.length ?? 0) + (dma.snapshot?.monthly.length ?? 0) }} />
    </Panel>

    <div className="grid-2 even">
      <Panel title="Threshold & alert" sub="Status area dan trigger reminder"><SettingsForm settings={db.settings} /></Panel>
      <Panel title="Indicator checklist coaching" sub="Template default untuk sesi baru"><ChecklistTemplate items={db.settings.checklistTemplate} /></Panel>
    </div>

    <div className="grid-2 even">
      <Panel title="Ceklis kunjungan outlet" sub="Dipakai BRM saat log aktivitas Go-to-Market">
        <ChecklistTemplate items={db.settings.visitChecklist} action="admin.visitChecklist" label="Satu item per baris" note="Aktivitas yang sudah dilog tetap menyimpan ceklis lamanya." />
      </Panel>
      <Panel title="Akun" sub="1 Trade Marketing + 1 BRM per region · salesman tidak login">
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Username</th><th>Nama</th><th>Region</th><th className="num">Salesman</th></tr></thead>
          <tbody>{db.users.filter((u) => u.role !== 'salesman').map((u) => <tr key={u.id}>
            <td><code>{u.username}</code></td><td>{u.name}<br /><small style={{ color: 'var(--muted)' }}>{u.role === 'tm' ? 'Trade Marketing' : 'BRM'}</small></td>
            <td>{db.regions.find((r) => r.id === u.regionId)?.name ?? 'Semua region'}</td>
            <td className="num">{db.users.filter((x) => x.role === 'salesman' && (u.role === 'tm' || x.managerId === u.id)).length}</td>
          </tr>)}</tbody>
        </table></div>
      </Panel>
    </div>

    <div className="grid-2 even">
      <Panel title="Working calendar" sub={`${fmtPeriod(period)} · ${workingDays(period, db.calendar).length} hari kerja efektif`}>
        <CalendarEditor days={days} workSaturday={db.calendar.workSaturday} />
      </Panel>
      <Panel title="Focus SKU" sub="Dipakai untuk alert RA-02"><FocusSkus skus={db.skus.map((s) => ({ id: s.id, name: s.name, code: s.code, isFocus: s.isFocus }))} /></Panel>
    </div>

    <Panel className="mt" title="TOP outlet" sub="Dipakai untuk alert RA-01 dan breakdown TOP vs lainnya">
      <TopOutlets outlets={db.outlets.filter((o) => o.status === 'existing').map((o) => ({ id: o.id, code: o.code, name: o.name, area: db.areas.find((a) => a.id === o.areaId)?.name ?? '', salesman: userName(db, o.salesmanId), isTop: o.isTop }))} />
    </Panel>

    <div className="grid-2">
      <Panel title="Audit trail" sub="50 perubahan terakhir">
        <div className="timeline">{[...db.audit].reverse().slice(0, 50).map((a) => (
          <div key={a.id}><time>{new Date(a.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}</time><span><b>{userName(db, a.userId)}</b> · {a.entity} {a.action} <small style={{ color: 'var(--muted)' }}>{a.entityId}</small>{a.detail ? ` — ${a.detail}` : ''}</span></div>
        ))}</div>
      </Panel>
      <Panel title="Job & data" sub={`Alert terakhir dihitung: ${db.lastAlertRun ?? '—'}`}><JobControls /></Panel>
    </div>
  </div>;
}
