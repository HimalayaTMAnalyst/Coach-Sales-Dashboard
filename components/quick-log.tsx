'use client';

import { useState } from 'react';
import { Camera, Check, LoaderCircle, MapPin } from 'lucide-react';
import { Sheet, useRuntime } from './runtime';
import { OutletPicker, type OutletOpt } from './outlet-picker';
import { ACTIVITY_TYPES, type ActivityType } from '@/lib/types.ts';

export interface QuickLogData {
  canLog: boolean;
  canAdhoc: boolean;
  canCoach: boolean;
  todos: { id: string; title: string; dueDate: string; type: ActivityType; assignee?: string }[];
  outlets: OutletOpt[];
  regions: { id: string; name: string }[];
  defaultRegion?: string;
  distributors: { id: string; name: string }[];
  visitChecklist: string[];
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

export function QuickLogSheet({ data, onClose, presetId, presetOutletId, initial }: {
  data: QuickLogData;
  onClose: () => void;
  /** Logs this to-do (the "Log" button of a to-do); otherwise a new activity is written. */
  presetId?: string;
  /** Opens with this outlet pre-selected (from the outlet page). */
  presetOutletId?: string;
  initial?: { note?: string };
}) {
  const { run } = useRuntime();
  const todo = presetId ? data.todos.find((t) => t.id === presetId) : undefined;
  const [type, setType] = useState<ActivityType>('outlet_visit');
  const [target, setTarget] = useState(presetOutletId ?? '');
  const [storeName, setStoreName] = useState('');
  const [note, setNote] = useState(initial?.note ?? '');
  const [photo, setPhoto] = useState<string>();
  const [geo, setGeo] = useState<{ lat: number; lng: number }>();
  const [busy, setBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const isDist = type === 'distributor_followup';
  const isProspect = type === 'new_outlet';
  const ready = presetId ? true : isProspect ? storeName.trim().length > 1 : Boolean(target);

  async function submit() {
    setBusy(true);
    const payload: Record<string, unknown> = { note, photo, geo };
    if (presetId) payload.activityId = presetId;
    else {
      payload.type = type;
      if (isProspect) payload.storeName = storeName.trim();
      else payload[isDist ? 'distributorId' : 'outletId'] = target;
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
    {presetId
      ? <div className="field"><span>To-do</span><p style={{ margin: 0, fontWeight: 650 }}>{todo?.title ?? 'To-do'}</p></div>
      : !data.canAdhoc ? <p className="panel-note">Hanya BRM / Trade Marketing yang dapat mencatat aktivitas.</p>
      : <>
        <div className="field"><span>1 · Tipe aktivitas</span>
          <div className="chips">{(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((k) => (
            <button key={k} type="button" className="chip soft" aria-pressed={type === k} onClick={() => { setType(k); setTarget(''); }}>{ACTIVITY_TYPES[k]}</button>
          ))}</div>
        </div>
        {isDist
          ? <label className="field"><span>2 · Distributor</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Pilih…</option>
              {data.distributors.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          : isProspect
            ? <label className="field"><span>2 · Nama toko</span>
              <input value={storeName} maxLength={120} onChange={(e) => setStoreName(e.target.value)} placeholder="mis. Toko Sehat Jaya, Jl. Merdeka 12" autoFocus />
            </label>
            : <div className="field"><span>2 · Outlet{data.regions.length === 1 ? ` · ${data.regions[0].name}` : ''}</span>
              <OutletPicker outlets={data.outlets} regions={data.regions} value={target} onChange={setTarget} defaultRegion={data.defaultRegion} />
            </div>}
      </>}

    <label className="field"><span>{presetId ? 'Catatan singkat' : '3 · Catatan singkat'}</span>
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
      <button className="btn primary block" disabled={!ready || busy || (!presetId && !data.canAdhoc)} onClick={submit}>
        {busy ? <LoaderCircle className="spin" /> : null}Simpan log
      </button>
    </div>
  </Sheet>;
}

/** "Log aktivitas" for one outlet (outlet page): opens the quick log with the outlet pre-selected. */
export function LogOutletButton({ data, outletId }: { data: QuickLogData; outletId: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="btn primary" onClick={() => setOpen(true)}><Check />Log aktivitas</button>
    {open && <QuickLogSheet data={data} presetOutletId={outletId} onClose={() => setOpen(false)} />}
  </>;
}
