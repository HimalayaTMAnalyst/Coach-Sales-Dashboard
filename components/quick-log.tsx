'use client';

import { useMemo, useState } from 'react';
import { Camera, Check, LoaderCircle, MapPin } from 'lucide-react';
import { Sheet, useRuntime } from './runtime';
import { OutletPicker, type OutletOpt } from './outlet-picker';
import { ACTIVITY_RESULTS, ACTIVITY_TYPES, type ActivityType } from '@/lib/types.ts';

/** Activities done at an outlet (a visit): they record the visit checklist and a result. */
const VISIT_TYPES: ActivityType[] = ['outlet_visit', 'new_outlet', 'activation', 'display'];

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
  initial?: { result?: string; note?: string; checks?: string[] };
}) {
  const { run } = useRuntime();
  const todo = presetId ? data.todos.find((t) => t.id === presetId) : undefined;
  const [type, setType] = useState<ActivityType>('outlet_visit');
  const [target, setTarget] = useState(presetOutletId ?? '');
  const [storeName, setStoreName] = useState('');
  const [prRegion, setPrRegion] = useState(data.defaultRegion ?? data.regions[0]?.id ?? '');
  const [prChannel, setPrChannel] = useState('');
  const [note, setNote] = useState(initial?.note ?? '');
  const [result, setResult] = useState(initial?.result ?? '');
  const [checks, setChecks] = useState<string[]>(initial?.checks ?? []);
  const [photo, setPhoto] = useState<string>();
  const [geo, setGeo] = useState<{ lat: number; lng: number }>();
  const [busy, setBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const isDist = type === 'distributor_followup';
  const isProspect = type === 'new_outlet';
  // Channels of the chosen region (Sales Dashboard names; plain GT / MT only when the region has nothing else).
  const prChannels = useMemo(() => {
    const count = new Map<string, number>();
    for (const o of data.outlets) if (o.regionId === prRegion) count.set(o.channel, (count.get(o.channel) ?? 0) + 1);
    const named = [...count.keys()].filter((c) => c !== 'GT' && c !== 'MT');
    return [...count.entries()].filter(([c]) => !named.length || named.includes(c)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
  }, [data.outlets, prRegion]);
  const isVisit = VISIT_TYPES.includes(todo?.type ?? type);
  const toggleCheck = (c: string) => setChecks(checks.includes(c) ? checks.filter((x) => x !== c) : [...checks, c]);
  // A visit needs a result or at least one checklist item.
  const ready = (!isVisit || Boolean(result) || checks.length > 0) && (presetId ? true : isProspect ? storeName.trim().length > 1 && Boolean(prRegion) && Boolean(prChannel) : Boolean(target));

  async function submit() {
    setBusy(true);
    const payload: Record<string, unknown> = { note, photo, geo, ...(isVisit ? { result, checks } : {}) };
    if (presetId) payload.activityId = presetId;
    else {
      payload.type = type;
      if (isProspect) Object.assign(payload, { storeName: storeName.trim(), regionId: prRegion, channel: prChannel });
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
            ? <>
              <div className="field"><span>2 · Region{data.regions.length === 1 ? ` · ${data.regions[0].name}` : ''}</span>
                {data.regions.length > 1 && <div className="chips region-tabs" role="radiogroup" aria-label="Region toko">
                  {data.regions.map((r) => <button key={r.id} type="button" role="radio" className="chip soft" aria-checked={prRegion === r.id} aria-pressed={prRegion === r.id} onClick={() => { setPrRegion(r.id); setPrChannel(''); }}>{r.name}</button>)}
                </div>}
                <span className="picker-label" style={{ display: 'block', marginTop: 4 }}>Channel</span>
                <div className="chips region-tabs" role="radiogroup" aria-label="Channel toko">
                  {prChannels.map((c) => <button key={c} type="button" role="radio" className="chip soft" aria-checked={prChannel === c} aria-pressed={prChannel === c} onClick={() => setPrChannel(c)}>{c}</button>)}
                </div>
              </div>
              <label className="field"><span>3 · Nama toko</span>
                <input value={storeName} maxLength={120} onChange={(e) => setStoreName(e.target.value)} placeholder="mis. Toko Sehat Jaya, Jl. Merdeka 12" />
              </label>
            </>
            : <div className="field"><span>2 · Outlet{data.regions.length === 1 ? ` · ${data.regions[0].name}` : ''}</span>
              <OutletPicker outlets={data.outlets} regions={data.regions} value={target} onChange={setTarget} defaultRegion={data.defaultRegion} />
            </div>}
      </>}

    {isVisit && data.visitChecklist.length > 0 && <div className="field"><span>Ceklis kunjungan</span>
      <div className="chips" role="group" aria-label="Ceklis kunjungan">{data.visitChecklist.map((c) => (
        <button key={c} type="button" className="chip soft check-chip" role="checkbox" aria-checked={checks.includes(c)} aria-pressed={checks.includes(c)} onClick={() => toggleCheck(c)}>
          <span className="box">{checks.includes(c) && <Check size={12} strokeWidth={3} />}</span>{c}
        </button>
      ))}</div>
    </div>}
    {isVisit && <div className="field"><span>{presetId ? 'Hasil' : `${isProspect ? 4 : 3} · Hasil`}{checks.length ? ' (opsional)' : ''}</span>
      <div className="chips">{ACTIVITY_RESULTS.map((r) => (
        <button key={r} type="button" className="chip soft" aria-pressed={result === r} onClick={() => setResult(result === r ? '' : r)}>{r}</button>
      ))}</div>
    </div>}
    <label className="field"><span>{presetId ? 'Catatan singkat' : `${3 + (isVisit ? 1 : 0) + (isProspect ? 1 : 0)} · Catatan singkat`}</span>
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
