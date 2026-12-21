'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { useRuntime } from '@/components/runtime';

type Opt = { id: string; name: string };
const TYPES = [['field', 'Field coaching'], ['review', 'Review performance'], ['1on1', '1-on-1']] as const;

export function NewSessionForm({ people, template, defaults }: { people: Opt[]; template: string[]; defaults: { coachedId: string; topic: string; date: string; due: string } }) {
  const router = useRouter();
  const { run } = useRuntime();
  const [coachedId, setCoached] = useState(defaults.coachedId);
  const [date, setDate] = useState(defaults.date);
  const [type, setType] = useState<string>('field');
  const [topic, setTopic] = useState(defaults.topic);
  const [checklist, setChecklist] = useState(template.map(() => ({ coach: true, text: '' })));
  const [actions, setActions] = useState([{ description: '', picId: defaults.coachedId, dueDate: defaults.due, successMeasure: '' }]);
  const [busy, setBusy] = useState(false);

  const setItem = (i: number, patch: Partial<(typeof checklist)[number]>) => setChecklist(checklist.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const setAction = (i: number, patch: Partial<(typeof actions)[number]>) => setActions(actions.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const ready = coachedId && topic.trim() && date;

  async function save() {
    setBusy(true);
    const r = await run('coaching.create', { coachedId, date, type, topic, checklist, actions: actions.filter((a) => a.description.trim()) }, { success: 'Sesi dibuat — coached mendapat notifikasi', refresh: false });
    setBusy(false);
    if (r.ok) router.push(`/coaching/${(r.result as { id: string }).id}`);
  }

  if (!people.length) return <div className="panel"><p className="empty">Tidak ada subordinate untuk di-coach.</p></div>;

  return <div className="grid-2" style={{ marginTop: 0 }}>
    <section className="panel">
      <div className="panel-head"><div><h3>Sesi</h3><p>Siapa, kapan, dan concern apa</p></div></div>
      <label className="field"><span>Coached</span>
        <select value={coachedId} onChange={(e) => { setCoached(e.target.value); setActions(actions.map((a) => ({ ...a, picId: e.target.value }))); }}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>
      <div className="form-row">
        <label className="field"><span>Tanggal</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>Tipe</span><select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <label className="field"><span>Topik / concern</span><input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="mis. TOP outlet belum order focus SKU" /></label>

      <div className="panel-head" style={{ marginTop: 26 }}><div><h3>Indicator checklist</h3><p>Coach (Y/N): sudah dibahas & didefinisikan dalam sesi</p></div></div>
      <div className="checklist">{template.map((indicator, i) => <div key={indicator} className="check-item">
        <div className="head"><strong>{indicator}</strong>
          <div className="yn" role="group" aria-label={`Coach ${indicator}`}>
            <button type="button" className={`y ${checklist[i].coach ? 'on' : ''}`} onClick={() => setItem(i, { coach: true })}>Y</button>
            <button type="button" className={`n ${!checklist[i].coach ? 'on' : ''}`} onClick={() => setItem(i, { coach: false })}>N</button>
          </div>
        </div>
        <textarea className="input" style={{ minHeight: 56, padding: 10 }} value={checklist[i].text} maxLength={500} onChange={(e) => setItem(i, { text: e.target.value })} placeholder="Isian singkat" />
      </div>)}</div>
    </section>

    <section className="panel" style={{ alignSelf: 'start' }}>
      <div className="panel-head"><div><h3>Action plan</h3><p>Deskripsi, PIC, due date, ukuran sukses</p></div></div>
      {actions.map((a, i) => <div key={i} className="check-item" style={{ marginBottom: 10 }}>
        <div className="head"><strong>#{i + 1}</strong>{actions.length > 1 && <button className="btn sm" onClick={() => setActions(actions.filter((_, j) => j !== i))} aria-label="Hapus"><Trash2 /></button>}</div>
        <label className="field"><span>Deskripsi</span><input value={a.description} onChange={(e) => setAction(i, { description: e.target.value })} placeholder="mis. Kunjungi ulang 3 TOP outlet" /></label>
        <div className="form-row">
          <label className="field"><span>PIC</span><select value={a.picId} onChange={(e) => setAction(i, { picId: e.target.value })}>{people.map((p) => <option key={p.id} value={p.id}>{p.name.split(' · ')[0]}</option>)}</select></label>
          <label className="field"><span>Due date</span><input type="date" value={a.dueDate} onChange={(e) => setAction(i, { dueDate: e.target.value })} /></label>
        </div>
        <label className="field"><span>Success measure</span><input value={a.successMeasure} onChange={(e) => setAction(i, { successMeasure: e.target.value })} placeholder="mis. 3 outlet order" /></label>
      </div>)}
      <button className="btn" onClick={() => setActions([...actions, { description: '', picId: coachedId, dueDate: defaults.due, successMeasure: '' }])}><Plus />Tambah action</button>
      <div className="form-actions"><button className="btn primary block" disabled={!ready || busy} onClick={save}>{busy && <LoaderCircle className="spin" />}Simpan & kirim ke coached</button></div>
    </section>
  </div>;
}
