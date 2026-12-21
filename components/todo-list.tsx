'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, Store, Truck, Sparkles, LayoutGrid, UserPlus, MoreHorizontal, Trash2 } from 'lucide-react';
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
  result?: string;
  note?: string;
  photo?: string;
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

export function TodoList({ items, showAssignee, empty }: { items: TodoItem[]; showAssignee?: boolean; empty?: string }) {
  const [open, setOpen] = useState<TodoItem | null>(null);
  const { run } = useRuntime();
  if (!items.length) return <p className="empty">{empty ?? 'Tidak ada to-do.'}</p>;
  return <>
    <div className="list">
      {items.map((t) => {
        const Icon = ICON[t.type] ?? Store;
        return <div key={t.id} id={t.id} className={`list-item ${t.status === 'done' ? 'done' : ''}`}>
          <span className={`lead-icon ${t.status === 'done' ? 'grey' : t.late ? 'red' : ''}`}><Icon size={17} /></span>
          <div>
            <div className="title">{t.title}</div>
            <div className="sub">
              {t.typeLabel} · {t.dueLabel}{showAssignee ? ` · ${t.assignee}` : ''}
              {t.status === 'done' && t.result ? ` · ✓ ${t.result}` : ''}
              {t.status === 'done' && t.note ? ` — “${t.note}”` : ''}
              {t.late && t.status !== 'done' ? ' · terlewat' : ''}
            </div>
            {t.photo && <img className="photo-thumb" src={t.photo} alt="Foto aktivitas" style={{ marginTop: 6 }} />}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {t.status === 'done'
              ? <CheckCircle2 size={20} color="#1f8a5b" aria-label="Selesai" />
              : t.canLog
                ? <button className="btn sm primary" onClick={() => setOpen(t)}>Log</button>
                : <Circle size={20} color="#b5c2bb" aria-label="Belum" />}
            {t.canDelete && t.status !== 'done' && <button className="btn sm" aria-label="Hapus to-do" onClick={() => { if (confirm('Hapus to-do ini?')) void run('activity.delete', { id: t.id }, { success: 'To-do dihapus' }); }}><Trash2 /></button>}
          </div>
        </div>;
      })}
    </div>
    {open && <QuickLogSheet
      presetId={open.id}
      onClose={() => setOpen(null)}
      data={{ canLog: true, canAdhoc: false, canCoach: false, todos: [{ id: open.id, title: open.title, dueDate: open.dueDate, type: open.type }], outlets: [], distributors: [] }}
    />}
  </>;
}
