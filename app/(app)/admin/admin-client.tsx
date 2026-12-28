'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, LoaderCircle, Play, RotateCcw, Star, Upload } from 'lucide-react';
import { useRuntime } from '@/components/runtime';
import type { Settings } from '@/lib/types.ts';

export function UploadBox({ kind, columns }: { kind: 'sales' | 'targets'; columns: string }) {
  const router = useRouter();
  const { toast } = useRuntime();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ imported: number; replaced: number; errors: string[] } | null>(null);
  async function upload(file: File) {
    setBusy(true);
    const form = new FormData();
    form.set('kind', kind);
    form.set('file', file);
    const res = await fetch('/api/admin/upload', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({ imported: 0, replaced: 0, errors: ['Respons tidak valid'] }));
    setResult(data);
    setBusy(false);
    if (data.imported) { toast(`${data.imported} baris diimport`); router.refresh(); }
  }
  return <div>
    <p className="panel-note" style={{ marginTop: 0 }}>Kolom: <code>{columns}</code>. CSV dengan koma atau titik koma; angka format 1.000.000 didukung.</p>
    <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
      <label className="btn primary">{busy ? <LoaderCircle className="spin" /> : <Upload />}Pilih file CSV
        <input type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
      </label>
      <a className="btn" href={`/api/export?template=${kind}`}><Download />Template</a>
    </div>
    {result && <div className={result.imported ? 'panel-note' : 'error-box'}>
      {result.imported ? `✓ ${result.imported} baris diimport${result.replaced ? `, ${result.replaced} baris lama diganti` : ''}.` : 'Tidak ada baris yang diimport.'}
      {result.errors.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>}
  </div>;
}

const FIELDS: [keyof Settings, string, string][] = [
  ['onTrackPct', 'On track jika projected ≥ (%)', ''],
  ['atRiskPct', 'At risk jika projected ≥ (%)', 'di bawahnya Off track'],
  ['statusFromWorkday', 'Status tampil mulai hari kerja ke-', ''],
  ['earlyWarningWorkday', 'Early warning (RA-05) mulai hari kerja ke-', ''],
  ['topOutletAlertDay', 'TOP outlet belum order (RA-01) mulai tanggal', ''],
  ['escalationDays', 'Eskalasi overdue ke atasan setelah (hari)', ''],
  ['feedbackReminderDays', 'Reminder feedback coaching setelah (hari)', ''],
];

export function SettingsForm({ settings }: { settings: Settings }) {
  const { run } = useRuntime();
  const [f, setF] = useState(Object.fromEntries(FIELDS.map(([k]) => [k, String(settings[k])])));
  const [busy, setBusy] = useState(false);
  return <div>
    <div className="form-row">{FIELDS.map(([k, l, hint]) => <label key={k} className="field"><span>{l}</span><input inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />{hint && <small>{hint}</small>}</label>)}</div>
    <div className="form-actions"><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await run('admin.settings', Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v)])), { success: 'Threshold disimpan' }); setBusy(false); }}>Simpan</button></div>
  </div>;
}

export function ChecklistTemplate({ items, action = 'admin.checklist', label = 'Satu indicator per baris', note = 'Sesi yang sudah dibuat tetap memakai checklist lamanya.' }: { items: string[]; action?: 'admin.checklist' | 'admin.visitChecklist'; label?: string; note?: string }) {
  const { run } = useRuntime();
  const [text, setText] = useState(items.join('\n'));
  return <div>
    <label className="field"><span>{label}</span><textarea value={text} rows={6} onChange={(e) => setText(e.target.value)} /></label>
    <p className="panel-note">{note}</p>
    <div className="form-actions"><button className="btn primary" disabled={text === items.join('\n')} onClick={() => run(action, { items: text.split('\n') }, { success: 'Template disimpan' })}>Simpan</button></div>
  </div>;
}

export function FocusSkus({ skus }: { skus: { id: string; name: string; code: string; isFocus: boolean }[] }) {
  const { run } = useRuntime();
  return <div className="list">{skus.map((s) => <div key={s.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
    <div><div className="title" style={{ fontSize: 13 }}>{s.name}</div><div className="sub">{s.code}</div></div>
    <button className={`chip ${s.isFocus ? 'active' : ''}`} aria-pressed={s.isFocus} onClick={() => run('admin.toggleFocus', { id: s.id })}>{s.isFocus ? '★ Focus' : 'Set focus'}</button>
  </div>)}</div>;
}

export function TopOutlets({ outlets }: { outlets: { id: string; code: string; name: string; area: string; salesman: string; isTop: boolean }[] }) {
  const { run } = useRuntime();
  const [q, setQ] = useState('');
  const [onlyTop, setOnlyTop] = useState(true);
  const list = useMemo(() => outlets.filter((o) => (!onlyTop || o.isTop) && `${o.name} ${o.code} ${o.area} ${o.salesman}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60), [outlets, q, onlyTop]);
  return <div>
    <div className="toolbar">
      <input className="input" style={{ maxWidth: 320 }} placeholder="Cari outlet, kode, area, salesman" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips"><button className={`chip soft ${onlyTop ? 'active' : ''}`} onClick={() => setOnlyTop(true)}>TOP saja ({outlets.filter((o) => o.isTop).length})</button><button className={`chip soft ${!onlyTop ? 'active' : ''}`} onClick={() => setOnlyTop(false)}>Semua ({outlets.length})</button></div>
    </div>
    <div className="table-wrap"><table className="data">
      <thead><tr><th>Outlet</th><th>Area</th><th>Salesman</th><th></th></tr></thead>
      <tbody>{list.map((o) => <tr key={o.id}><td>{o.name}<br /><small style={{ color: 'var(--muted)' }}>{o.code}</small></td><td>{o.area}</td><td>{o.salesman}</td>
        <td className="num"><button className={`chip ${o.isTop ? 'active' : ''}`} onClick={() => run('admin.toggleTop', { id: o.id })}><Star size={13} />{o.isTop ? 'TOP' : 'Set TOP'}</button></td></tr>)}</tbody>
    </table></div>
  </div>;
}

export function CalendarEditor({ days, workSaturday }: { days: { date: string; working: boolean; holiday: boolean }[]; workSaturday: boolean }) {
  const { run } = useRuntime();
  const first = new Date(`${days[0].date}T00:00:00`).getDay();
  const offset = first === 0 ? 6 : first - 1;
  return <div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, fontSize: 12 }}>
      {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => <b key={d} style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 11 }}>{d}</b>)}
      {Array.from({ length: offset }, (_, i) => <span key={`x${i}`} />)}
      {days.map((d) => <button key={d.date} title={d.holiday ? 'Libur (klik untuk jadikan hari kerja)' : 'Klik untuk jadikan libur'}
        onClick={() => run('admin.calendar', { date: d.date })}
        style={{ minHeight: 38, borderRadius: 8, border: '1px solid var(--line)', background: d.holiday ? 'var(--red-soft)' : d.working ? '#fff' : '#f1f3f1', color: d.holiday ? 'var(--red)' : d.working ? 'var(--ink)' : '#a3ada8', fontWeight: 650 }}>
        {Number(d.date.slice(8))}
      </button>)}
    </div>
    <div className="form-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
      <small style={{ color: 'var(--muted)' }}>Merah = libur nasional/cuti bersama · abu = non-kerja</small>
      <button className={`chip ${workSaturday ? 'active' : ''}`} aria-pressed={workSaturday} onClick={() => run('admin.workSaturday', { value: !workSaturday }, { success: 'Kalender diperbarui' })}>Sabtu hari kerja</button>
    </div>
  </div>;
}

export function JobControls() {
  const router = useRouter();
  const { toast } = useRuntime();
  const [busy, setBusy] = useState('');
  async function call(url: string, label: string) {
    setBusy(url);
    const res = await fetch(url, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setBusy('');
    toast(res.ok ? `${label}${typeof data.created === 'number' ? `: ${data.created} alert baru` : ''}` : data.error ?? 'Gagal', !res.ok);
    router.refresh();
  }
  return <div style={{ display: 'grid', gap: 10 }}>
    <p className="panel-note" style={{ marginTop: 0 }}>Produksi: jalankan <code>POST /api/jobs/run</code> via cron setiap hari kerja 06.00 WIB dengan header <code>x-cron-secret</code>.</p>
    <button className="btn" disabled={Boolean(busy)} onClick={() => call('/api/jobs/run', 'Alert dihitung ulang')}>{busy === '/api/jobs/run' ? <LoaderCircle className="spin" /> : <Play />}Jalankan alert job sekarang</button>
    <button className="btn danger" disabled={Boolean(busy)} onClick={() => confirm('Reset semua data ke demo awal? Semua input akan hilang.') && call('/api/admin/reset', 'Data demo di-reset')}><RotateCcw />Reset data demo</button>
  </div>;
}

/** DMA (Fabric) connection status + manual sync. Only key names are shown, never values. */
export function DmaControls({ missing, status }: { missing: string[]; status: { lastAttempt?: string; ok?: boolean; error?: string; maxDate?: string | null; syncedAt?: string; rows?: number } }) {
  const router = useRouter();
  const { toast } = useRuntime();
  const [busy, setBusy] = useState(false);
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '—');
  async function sync() {
    setBusy(true);
    const res = await fetch('/api/dma/sync', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    toast(res.ok ? `DMA tersinkron s/d ${data.maxDate ?? '—'}` : data.error ?? 'Sync gagal', !res.ok);
    router.refresh();
  }
  return <div style={{ display: 'grid', gap: 10 }}>
    {missing.length > 0
      ? <div className="error-box" style={{ marginTop: 0 }}>Belum terhubung. Isi environment variable: {missing.map((k) => <code key={k} style={{ marginRight: 6 }}>{k}</code>)}</div>
      : <p className="panel-note" style={{ marginTop: 0 }}><span className="status on_track">✓ Kredensial terisi</span></p>}
    <div className="list">
      <div className="list-item" style={{ gridTemplateColumns: '1fr auto' }}><span>Data DMA s/d</span><b>{status.maxDate ?? '—'}</b></div>
      <div className="list-item" style={{ gridTemplateColumns: '1fr auto' }}><span>Sync terakhir berhasil</span><b>{when(status.syncedAt)}</b></div>
      <div className="list-item" style={{ gridTemplateColumns: '1fr auto' }}><span>Percobaan terakhir</span><b>{when(status.lastAttempt)} {status.lastAttempt ? (status.ok ? '✓' : '✗') : ''}</b></div>
      <div className="list-item" style={{ gridTemplateColumns: '1fr auto' }}><span>Baris agregat</span><b>{status.rows ?? 0}</b></div>
    </div>
    {status.error && <div className="error-box" style={{ marginTop: 0 }}>{status.error}</div>}
    <button className="btn primary" disabled={busy || missing.length > 0} onClick={sync}>{busy ? <LoaderCircle className="spin" /> : <Play />}Sync DMA sekarang</button>
    <p className="panel-note">Otomatis setiap hari 06.00 WIB (bersama alert job).</p>
  </div>;
}
