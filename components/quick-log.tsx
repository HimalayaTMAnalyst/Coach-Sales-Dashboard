'use client';

import { useState } from 'react';
import { Camera, LoaderCircle, MapPin } from 'lucide-react';
import { Sheet, useRuntime } from './runtime';
import { ACTIVITY_RESULTS, ACTIVITY_TYPES, type ActivityType } from '@/lib/types.ts';

export interface QuickLogData {
  canLog: boolean;
  canAdhoc: boolean;
  canCoach: boolean;
  todos: { id: string; title: string; dueDate: string; type: ActivityType; assignee?: string }[];
  outlets: { id: string; name: string }[];
  distributors: { id: string; name: string }[];
}

/** Resize to max 1024px and JPEG-compress before upload (PRD: foto dikompres). */
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    let q = 0.7;
    let out = canvas.toDataURL('image/jpeg', q);
    while (out.length > 300_000 && q > 0.3) out = canvas.toDataURL('image/jpeg', (q -= 0.15));
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function QuickLogSheet({ data, onClose, presetId }: { data: QuickLogData; onClose: () => void; presetId?: string }) {
  const { run } = useRuntime();
  const [mode, setMode] = useState<'todo' | 'adhoc'>(data.todos.length || !data.canAdhoc ? 'todo' : 'adhoc');
  const [activityId, setActivityId] = useState(presetId ?? data.todos[0]?.id ?? '');
  const [type, setType] = useState<ActivityType>('outlet_visit');
  const [target, setTarget] = useState('');
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string>();
  const [geo, setGeo] = useState<{ lat: number; lng: number }>();
  const [busy, setBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const isDist = type === 'distributor_followup';
  const ready = result && (mode === 'todo' ? activityId : target);

  async function submit() {
    setBusy(true);
    const payload: Record<string, unknown> = { result, note, photo, geo };
    if (mode === 'todo') payload.activityId = activityId;
    else {
      payload.type = type;
      payload[isDist ? 'distributorId' : 'outletId'] = target;
    }
    const r = await run('activity.log', payload, { success: 'Aktivitas tercatat ✓' });
    setBusy(false);
    if (r.ok) onClose();
  }

  function locate() {
    if (!navigator.geolocation) return;
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setGeo({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }); setGeoBusy(false); },
      () => setGeoBusy(false),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  return <Sheet title="Quick log aktivitas" onClose={onClose}>
    {data.canAdhoc && <div className="tabs" role="tablist">
      <button role="tab" className={mode === 'todo' ? 'active' : ''} onClick={() => setMode('todo')}>Dari to-do</button>
      <button role="tab" className={mode === 'adhoc' ? 'active' : ''} onClick={() => setMode('adhoc')}>Aktivitas baru</button>
    </div>}

    {mode === 'todo' ? (
      data.todos.length ? <label className="field"><span>1 · To-do</span>
        <select value={activityId} onChange={(e) => setActivityId(e.target.value)}>
          {data.todos.map((t) => <option key={t.id} value={t.id}>{t.dueDate.slice(5)} · {t.title}{t.assignee ? ` (${t.assignee})` : ''}</option>)}
        </select>
      </label> : <p className="panel-note">Tidak ada to-do terbuka yang di-assign ke Anda.</p>
    ) : <>
      <div className="field"><span>1 · Tipe aktivitas</span>
        <div className="chips">{(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((k) => (
          <button key={k} type="button" className="chip soft" aria-pressed={type === k} onClick={() => { setType(k); setTarget(''); }}>{ACTIVITY_TYPES[k]}</button>
        ))}</div>
      </div>
      <label className="field"><span>{isDist ? 'Distributor' : 'Outlet'}</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Pilih…</option>
          {(isDist ? data.distributors : data.outlets).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
    </>}

    <div className="field"><span>2 · Hasil</span>
      <div className="chips">{ACTIVITY_RESULTS.map((r) => (
        <button key={r} type="button" className="chip soft" aria-pressed={result === r} onClick={() => setResult(r)}>{r}</button>
      ))}</div>
    </div>
    <label className="field"><span>3 · Catatan singkat</span>
      <input value={note} maxLength={280} onChange={(e) => setNote(e.target.value)} placeholder="mis. stok Neem FW tinggal 3 pcs" />
    </label>
    <div className="field"><span>Opsional</span>
      <div className="chips">
        <label className="chip" style={{ cursor: 'pointer' }}>
          <Camera size={15} />{photo ? 'Ganti foto' : 'Foto'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await compress(f)); }} />
        </label>
        <button type="button" className="chip" onClick={locate} aria-pressed={Boolean(geo)}>
          {geoBusy ? <LoaderCircle size={15} className="spin" /> : <MapPin size={15} />}{geo ? `${geo.lat}, ${geo.lng}` : 'Check-in lokasi'}
        </button>
      </div>
      {photo && <img src={photo} alt="Foto aktivitas" className="photo-thumb" style={{ marginTop: 8 }} />}
    </div>
    <div className="form-actions">
      <button className="btn primary block" disabled={!ready || busy} onClick={submit}>
        {busy ? <LoaderCircle className="spin" /> : null}Simpan log
      </button>
    </div>
  </Sheet>;
}
