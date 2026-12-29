'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Check, Store, Truck, Sparkles, LayoutGrid, UserPlus, MoreHorizontal, Trash2, ClipboardCheck } from 'lucide-react';
import { QuickLogSheet } from './quick-log';
import { useRuntime } from './runtime';
import type { ActivityType } from '@/lib/types.ts';

export interface TodoItem {
  id: string;
  title: string;
  type: ActivityType;
  typeLabel: string;
  dueDate: string;
  dueLabel: string;
  status: 'planned' | 'done';
  assignee: string;
  outletId?: string;
  outletName?: string;
  result?: string;
  note?: string;
  photo?: string;
  checks?: string[];
  checkTotal?: number;
  canLog: boolean;
  canDelete?: boolean;
  late?: boolean;
}

const ICON: Record<ActivityType, typeof Store> = {
  distributor_followup: Truck,
  outlet_visit: Store,
  new_outlet: UserPlus,
  activation: Sparkles,
  display: LayoutGrid,
  other: MoreHorizontal,
};

/** To-do list with a one-tap checkmark (done / undo) and an optional detailed log with the visit checklist. */
export function TodoList({ items, showAssignee, empty, visitChecklist = [] }: { items: TodoItem[]; showAssignee?: boolean; empty?: string; visitChecklist?: string[] }) {
  const [open, setOpen] = useState<TodoItem | null>(null);
  const { run } = useRuntime();
  if (!items.length) return <p className="empty">{empty ?? 'Tidak ada to-do.'}</p>;
  return <>
    <div className="list">
      {items.map((t) => {
        const Icon = ICON[t.type] ?? Store;
        const done = t.status === 'done';
        return <div key={t.id} id={t.id} className={`list-item todo ${done ? 'done' : ''}`}>
          {t.canLog
            ? <button type="button" className={`tick ${done ? 'on' : ''} ${t.late && !done ? 'late' : ''}`} role="checkbox" aria-checked={done}
                aria-label={done ? `Batalkan selesai: ${t.title}` : `Tandai selesai: ${t.title}`}
                onClick={() => void run('activity.check', { id: t.id, done: !done }, { success: done ? 'Dibatalkan' : 'Selesai ✓' })}>
                {done ? <Check size={16} strokeWidth={3} /> : <Icon size={15} />}
              </button>
            : <span className={`lead-icon ${done ? 'grey' : t.late ? 'red' : ''}`}><Icon size={17} /></span>}
          <div>
            <div className="title">{t.title}</div>
            <div className="sub">
              {t.typeLabel} · {t.dueLabel}{showAssignee ? ` · ${t.assignee}` : ''}
              {t.outletId && <> · <Link href={`/activity/outlet/${t.outletId}`}>{t.outletName ?? 'outlet'}</Link></>}
              {done && t.result ? ` · ✓ ${t.result}` : ''}
              {done && t.note ? ` — “${t.note}”` : ''}
              {t.late && !done ? ' · terlewat' : ''}
            </div>
            {done && t.checks && t.checks.length > 0 && <div className="check-tags" aria-label="Ceklis kunjungan">
              {t.checks.map((c) => <span key={c}><Check size={11} strokeWidth={3} />{c}</span>)}
              {t.checkTotal ? <small>{t.checks.length}/{t.checkTotal}</small> : null}
            </div>}
            {t.photo && <img className="photo-thumb" src={t.photo} alt="Foto aktivitas" style={{ marginTop: 6 }} />}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {t.canLog && <button className="btn sm" onClick={() => setOpen(t)} aria-label={`Log detail: ${t.title}`}><ClipboardCheck />{done ? 'Detail' : 'Log'}</button>}
            {t.canDelete && !done && <button className="btn sm" aria-label="Hapus to-do" onClick={() => { if (confirm('Hapus to-do ini?')) void run('activity.delete', { id: t.id }, { success: 'To-do dihapus' }); }}><Trash2 /></button>}
          </div>
        </div>;
      })}
    </div>
    {open && <QuickLogSheet
      presetId={open.id}
      onClose={() => setOpen(null)}
      data={{ canLog: true, canAdhoc: false, canCoach: false, todos: [{ id: open.id, title: open.title, dueDate: open.dueDate, type: open.type }], outlets: [], regions: [], distributors: [], visitChecklist }}
      initial={{ result: open.result === 'Selesai' || open.result === 'Tercatat' ? '' : open.result, note: open.note, checks: open.checks }}
    />}
  </>;
}
