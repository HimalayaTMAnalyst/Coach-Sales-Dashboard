import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can } from '@/lib/permissions.ts';
import { daysInPeriod, fmtPeriod, periodOf } from '@/lib/dates.ts';
import { isWorkingDay, workingDays } from '@/lib/kpi.ts';
import { userName } from '@/lib/view.ts';
import { Panel } from '@/components/ui';
import { CalendarEditor, ChecklistTemplate, FocusSkus, JobControls, SettingsForm, TopOutlets, UploadBox } from './admin-client';

export default async function AdminPage() {
  const user = await requireUser();
  if (!can.admin(user)) redirect('/');
  const db = await loadDb();
  const period = periodOf(db.dataAsOf);
  const days = daysInPeriod(period).map((d) => ({ date: d, working: isWorkingDay(d, db.calendar), holiday: db.calendar.holidays.includes(d) }));
  return <div className="page">
    <div className="hero-row"><div><p className="section-kicker">Admin · Sales Ops / Trade Marketing</p><h2>Master data, target & threshold</h2>
      <p className="lede">MVP: data sales di-upload harian via CSV (export Excel/DMS). Upload ulang tanggal yang sama akan menggantikan datanya.</p></div></div>

    <div className="grid-2 even" style={{ marginTop: 0 }}>
      <Panel title="Upload data sales harian" sub={`Data saat ini s/d ${db.dataAsOf} · ${db.sales.length.toLocaleString('id-ID')} baris`}>
        <UploadBox kind="sales" columns="date, outlet_code, sku_code, qty, value" />
      </Panel>
      <Panel title="Upload target" sub={`Target ${fmtPeriod(period)}: ${db.targets.filter((t) => t.period === period).length} salesman`}>
        <UploadBox kind="targets" columns="period (YYYY-MM), salesman_username, value" />
      </Panel>
    </div>

    <div className="grid-2 even">
      <Panel title="Threshold & alert" sub="Status area dan trigger reminder"><SettingsForm settings={db.settings} /></Panel>
      <Panel title="Indicator checklist coaching" sub="Template default untuk sesi baru"><ChecklistTemplate items={db.settings.checklistTemplate} /></Panel>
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
