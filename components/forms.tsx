'use client';

import { useState } from 'react';
import { Plus, LoaderCircle, ChevronRight } from 'lucide-react';
import { Sheet, useRuntime } from './runtime';
import { ACTIVITY_TYPES, type ActivityType } from '@/lib/types.ts';

type Opt = { id: string; name: string };

function useSubmit() {
  const { run } = useRuntime();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    submit: async (action: string, payload: Record<string, unknown>, success: string) => {
      setBusy(true);
      const r = await run(action, payload, { success });
      setBusy(false);
      return r.ok;
    },
  };
}

/** GA-02: Supervisor creates weekly/daily to-do for salesman or self. */
export function AddTodoButton({ people, outlets, distributors, defaultDate }: { people: Opt[]; outlets: (Opt & { salesmanId: string })[]; distributors: Opt[]; defaultDate: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ActivityType>('outlet_visit');
  const [assigneeId, setAssignee] = useState(people[0]?.id ?? '');
  const [target, setTarget] = useState('');
  const [dueDate, setDue] = useState(defaultDate);
  const [title, setTitle] = useState('');
  const [repeat, setRepeat] = useState(1);
  const { busy, submit } = useSubmit();
  const isDist = type === 'distributor_followup';
  const outletOpts = outlets.filter((o) => o.salesmanId === assigneeId || !outlets.some((x) => x.salesmanId === assigneeId));

  async function save() {
    let ok = true;
    for (let i = 0; i < repeat && ok; i++) {
      const d = new Date(`${dueDate}T00:00:00`);
      d.setDate(d.getDate() + i * 7);
      const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      ok = await submit('activity.create', { type, assigneeId, dueDate: due, title, [isDist ? 'distributorId' : 'outletId']: target || undefined }, repeat > 1 ? `${repeat} to-do dibuat` : 'To-do dibuat');
    }
    if (ok) { setOpen(false); setTitle(''); setTarget(''); }
  }

  return <>
    <button className="btn primary" onClick={() => setOpen(true)}><Plus />Tambah to-do</button>
    {open && <Sheet title="To-do baru" onClose={() => setOpen(false)}>
      <div className="field"><span>Tipe aktivitas</span>
        <div className="chips">{(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((k) => (
          <button key={k} type="button" className="chip soft" aria-pressed={type === k} onClick={() => { setType(k); setTarget(''); }}>{ACTIVITY_TYPES[k]}</button>
        ))}</div>
      </div>
      <div className="form-row">
        <label className="field"><span>Assign ke</span>
          <select value={assigneeId} onChange={(e) => { setAssignee(e.target.value); setTarget(''); }}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label className="field"><span>Due date</span><input type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
      <label className="field"><span>{isDist ? 'Distributor' : 'Outlet'}</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{type === 'other' ? 'Tidak ada' : 'Pilih…'}</option>
          {(isDist ? distributors : outletOpts).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="field"><span>Judul (opsional)</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Otomatis dari tipe + outlet" /></label>
      <label className="field"><span>Ulangi mingguan</span>
        <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n === 1 ? 'Sekali' : `${n} minggu`}</option>)}</select>
      </label>
      <div className="form-actions"><button className="btn primary block" disabled={busy || !assigneeId || (!target && type !== 'other')} onClick={save}>{busy && <LoaderCircle className="spin" />}Simpan</button></div>
    </Sheet>}
  </>;
}

/** GA-01: monthly action plan per area. */
export function AddPlanButton({ areas, people, defaultDate }: { areas: Opt[]; people: Opt[]; defaultDate: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ areaId: areas[0]?.id ?? '', objective: '', target: '', picId: people[0]?.id ?? '', dueDate: defaultDate });
  const { busy, submit } = useSubmit();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return <>
    <button className="btn primary" onClick={() => setOpen(true)}><Plus />Action plan</button>
    {open && <Sheet title="Monthly action plan" onClose={() => setOpen(false)}>
      <label className="field"><span>Area</span><select value={f.areaId} onChange={set('areaId')}>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label className="field"><span>Objective</span><input value={f.objective} onChange={set('objective')} placeholder="mis. Aktivasi 10 TOP outlet untuk Neem FW" /></label>
      <label className="field"><span>Target terukur</span><input value={f.target} onChange={set('target')} placeholder="mis. 10 outlet order focus SKU" /></label>
      <div className="form-row">
        <label className="field"><span>PIC</span><select value={f.picId} onChange={set('picId')}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field"><span>Due date</span><input type="date" value={f.dueDate} onChange={set('dueDate')} /></label>
      </div>
      <div className="form-actions"><button className="btn primary block" disabled={busy || !f.objective || !f.target} onClick={async () => (await submit('actionPlan.create', f, 'Action plan dibuat')) && setOpen(false)}>{busy && <LoaderCircle className="spin" />}Simpan</button></div>
    </Sheet>}
  </>;
}

/** Progress update for an action plan (area or coaching). Non-owners are capped at 99% server-side. */
export function ProgressControl({ action, id, value, canClose }: { action: 'actionPlan.progress' | 'coachingAction.progress'; id: string; value: number; canClose: boolean }) {
  const [v, setV] = useState(value);
  const { busy, submit } = useSubmit();
  const max = canClose ? 100 : 99;
  return <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
    <div className="progress-line">
      <input type="range" min={0} max={100} step={10} value={v} onChange={(e) => setV(Math.min(Number(e.target.value), max))} aria-label="Progress" />
      <b>{v}%</b>
      <button className="btn sm" disabled={busy || v === value} onClick={() => submit(action, { id, progress: v }, 'Progress disimpan')}>Simpan</button>
    </div>
    <div className="chips">
      {!canClose && <small style={{ color: 'var(--muted)', fontSize: 11 }}>Status Done ditutup oleh coach/pembuat.</small>}
      {canClose && value < 100 && <button className="btn sm" disabled={busy} onClick={() => submit(action, { id, progress: 100 }, 'Ditandai selesai')}>Tandai Done</button>}
    </div>
  </div>;
}

/** GA-05 opportunity log. */
export function AddOpportunityButton({ outlets }: { outlets: Opt[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'activation', outletId: '', description: '', estValue: '' });
  const { busy, submit } = useSubmit();
  return <>
    <button className="btn primary" onClick={() => setOpen(true)}><Plus />Opportunity</button>
    {open && <Sheet title="Opportunity baru" onClose={() => setOpen(false)}>
      <div className="field"><span>Tipe</span><div className="chips">
        {[['activation', 'Potential activation'], ['distribution', 'Distribution expansion'], ['acceleration', 'Sales acceleration']].map(([k, l]) =>
          <button key={k} type="button" className="chip soft" aria-pressed={f.type === k} onClick={() => setF({ ...f, type: k })}>{l}</button>)}
      </div></div>
      <label className="field"><span>Outlet</span><select value={f.outletId} onChange={(e) => setF({ ...f, outletId: e.target.value })}><option value="">Pilih…</option>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label className="field"><span>Deskripsi</span><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="mis. Listing Baby Lotion di outlet existing" /></label>
      <label className="field"><span>Estimasi value (Rp)</span><input inputMode="numeric" value={f.estValue} onChange={(e) => setF({ ...f, estValue: e.target.value.replace(/\D/g, '') })} placeholder="5000000" /></label>
      <div className="form-actions"><button className="btn primary block" disabled={busy || !f.outletId || !f.description} onClick={async () => (await submit('opportunity.create', { ...f, estValue: Number(f.estValue || 0) }, 'Opportunity dicatat')) && setOpen(false)}>Simpan</button></div>
    </Sheet>}
  </>;
}

export function OpportunityStatus({ id, status }: { id: string; status: string }) {
  const { busy, submit } = useSubmit();
  return <div className="chips">
    {(['open', 'won', 'lost'] as const).map((s) => <button key={s} className={`chip soft ${status === s ? 'active' : ''}`} style={{ minHeight: 30 }} disabled={busy} onClick={() => status !== s && submit('opportunity.status', { id, status: s }, 'Status diubah')}>{s === 'open' ? 'Open' : s === 'won' ? 'Won' : 'Lost'}</button>)}
  </div>;
}

const STAGES = ['prospek', 'dikunjungi', 'negosiasi', 'registered'] as const;
export function StageAdvance({ id, stage }: { id: string; stage: string }) {
  const { busy, submit } = useSubmit();
  const next = STAGES[STAGES.indexOf(stage as (typeof STAGES)[number]) + 1];
  if (!next) return null;
  return <button className="btn sm" disabled={busy} onClick={() => submit('outlet.stage', { id, stage: next }, next === 'registered' ? 'Outlet terdaftar 🎉' : `Pindah ke ${next}`)}>{next === 'registered' ? 'Order pertama' : next}<ChevronRight /></button>;
}

export function AddProspectButton({ salesmen }: { salesmen: Opt[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [salesmanId, setS] = useState(salesmen[0]?.id ?? '');
  const { busy, submit } = useSubmit();
  return <>
    <button className="btn primary" onClick={() => setOpen(true)}><Plus />Prospek</button>
    {open && <Sheet title="Prospek outlet baru" onClose={() => setOpen(false)}>
      <label className="field"><span>Nama outlet</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Apotek Sehat Jaya" /></label>
      <label className="field"><span>Salesman</span><select value={salesmanId} onChange={(e) => setS(e.target.value)}>{salesmen.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <div className="form-actions"><button className="btn primary block" disabled={busy || !name} onClick={async () => (await submit('outlet.createProspect', { name, salesmanId }, 'Prospek ditambahkan')) && (setOpen(false), setName(''))}>Simpan</button></div>
    </Sheet>}
  </>;
}
