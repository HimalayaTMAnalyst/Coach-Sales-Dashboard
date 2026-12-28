'use client';

import { useState } from 'react';
import { LoaderCircle, Lock, Plus } from 'lucide-react';
import { Sheet, useRuntime } from '@/components/runtime';
import type { ChecklistItem } from '@/lib/types.ts';

function YN({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean) => void; label: string }) {
  return <div className="yn" role="group" aria-label={label}>
    <button type="button" className={`y ${value === true ? 'on' : ''}`} aria-pressed={value === true} onClick={() => onChange(true)}>Y</button>
    <button type="button" className={`n ${value === false ? 'on' : ''}`} aria-pressed={value === false} onClick={() => onChange(false)}>N</button>
  </div>;
}

export function ChecklistEditor({ id, items }: { id: string; items: ChecklistItem[] }) {
  const { run } = useRuntime();
  const [list, setList] = useState(items.map((c) => ({ coach: c.coach, text: c.text })));
  const [busy, setBusy] = useState(false);
  const dirty = list.some((c, i) => c.coach !== items[i].coach || c.text !== items[i].text);
  return <div className="checklist">
    {items.map((c, i) => <div key={c.indicator} className={`check-item ${c.coached !== null && list[i].coach !== c.coached ? 'mismatch' : ''}`}>
      <div className="head"><strong>{c.indicator}</strong>
        <div className="answers">
          <label>Coach <YN value={list[i].coach} label={`Coach ${c.indicator}`} onChange={(v) => setList(list.map((x, j) => (j === i ? { ...x, coach: v } : x)))} /></label>
          <label>Coached <span className={`status ${c.coached === null ? 'pending' : c.coached ? 'done' : 'overdue'}`}>{c.coached === null ? '—' : c.coached ? 'Y' : 'N'}</span></label>
        </div>
      </div>
      <textarea className="input" style={{ minHeight: 52, padding: 10 }} value={list[i].text} maxLength={500} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
    </div>)}
    {dirty && <div className="form-actions"><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await run('coaching.updateChecklist', { id, checklist: list }, { success: 'Checklist disimpan' }); setBusy(false); }}>{busy && <LoaderCircle className="spin" />}Simpan checklist</button></div>}
  </div>;
}

/** SC-04: coached confirms each indicator (Y/N), writes feedback, rates effectiveness (SC-07). Works offline. */
export function FeedbackForm({ id, items, feedback, rating, onBehalf }: { id: string; items: ChecklistItem[]; feedback: string; rating?: number; onBehalf?: string }) {
  const { run } = useRuntime();
  const [answers, setAnswers] = useState<(boolean | null)[]>(items.map((c) => c.coached));
  const [text, setText] = useState(feedback);
  const [stars, setStars] = useState<number | undefined>(rating);
  const [busy, setBusy] = useState(false);
  const ready = answers.every((a) => a !== null) && text.trim();
  return <div>
    <p className="panel-note" style={{ marginTop: 0 }}>{onBehalf ? `Diisi mewakili ${onBehalf}: apakah salesman memahami & menyetujui setiap indicator?` : 'Apakah Anda memahami & menyetujui setiap indicator?'}</p>
    <div className="checklist" style={{ marginTop: 10 }}>{items.map((c, i) => (
      <div key={c.indicator} className={`check-item ${answers[i] !== null && answers[i] !== c.coach ? 'mismatch' : ''}`}>
        <div className="head"><strong>{c.indicator}</strong><YN value={answers[i]} label={`Coached ${c.indicator}`} onChange={(v) => setAnswers(answers.map((a, j) => (j === i ? v : a)))} /></div>
        {c.text && <p>{c.text}</p>}
      </div>
    ))}</div>
    <label className="field"><span>Feedback</span><textarea value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Apa yang Anda tangkap, dan support yang dibutuhkan" /></label>
    <div className="field"><span>Rating effectiveness sesi (opsional)</span>
      <div className="rating">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={stars === n ? 'on' : ''} aria-pressed={stars === n} onClick={() => setStars(n)}>{n}</button>)}</div>
    </div>
    <div className="form-actions"><button className="btn primary block" disabled={!ready || busy} onClick={async () => { setBusy(true); await run('coaching.feedback', { id, coached: answers, feedback: text, rating: stars }, { success: 'Feedback terkirim ke coach' }); setBusy(false); }}>{busy && <LoaderCircle className="spin" />}{feedback ? 'Perbarui feedback' : onBehalf ? 'Simpan jawaban salesman' : 'Kirim feedback'}</button></div>
  </div>;
}

export function AddActionButton({ sessionId, people }: { sessionId: string; people: { id: string; name: string }[] }) {
  const { run } = useRuntime();
  const [open, setOpen] = useState(false);
  const due = new Date(Date.now() + 7 * 864e5);
  const [f, setF] = useState({ description: '', picId: people[0]?.id ?? '', dueDate: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`, successMeasure: '' });
  return <>
    <button className="btn sm" onClick={() => setOpen(true)}><Plus />Action</button>
    {open && <Sheet title="Action plan baru" onClose={() => setOpen(false)}>
      <label className="field"><span>Deskripsi</span><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <div className="form-row">
        <label className="field"><span>PIC</span><select value={f.picId} onChange={(e) => setF({ ...f, picId: e.target.value })}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field"><span>Due date</span><input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
      </div>
      <label className="field"><span>Success measure</span><input value={f.successMeasure} onChange={(e) => setF({ ...f, successMeasure: e.target.value })} /></label>
      <div className="form-actions"><button className="btn primary block" disabled={!f.description} onClick={async () => (await run('coaching.addAction', { sessionId, ...f }, { success: 'Action plan ditambahkan' })).ok && setOpen(false)}>Simpan</button></div>
    </Sheet>}
  </>;
}

export function CloseSessionButton({ id }: { id: string }) {
  const { run } = useRuntime();
  return <button className="btn sm" onClick={() => confirm('Tutup sesi? Checklist & feedback tidak bisa diubah lagi.') && run('coaching.close', { id }, { success: 'Sesi ditutup' })}><Lock />Review & close</button>;
}
