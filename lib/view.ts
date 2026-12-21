// View-model helpers shared by server pages (keeps pages declarative).
import type { Activity, Database, User } from './types.ts';
import { ACTIVITY_TYPES } from './types.ts';
import { can, scopeUserIds } from './permissions.ts';
import { diffDays, fmtShort } from './dates.ts';
import type { TodoItem } from '@/components/todo-list';

export function userName(db: Database, id: string | null | undefined) {
  return db.users.find((u) => u.id === id)?.name ?? '—';
}

export function dueLabel(due: string, todayStr: string) {
  const d = diffDays(todayStr, due);
  if (d === 0) return 'hari ini';
  if (d === 1) return 'besok';
  if (d === -1) return 'kemarin';
  return fmtShort(due);
}

export function toTodo(db: Database, viewer: User, a: Activity, todayStr: string): TodoItem {
  const team = scopeUserIds(db, viewer);
  return {
    id: a.id,
    title: a.title,
    type: a.type,
    typeLabel: ACTIVITY_TYPES[a.type],
    dueDate: a.dueDate,
    dueLabel: dueLabel(a.dueDate, todayStr),
    status: a.status,
    assignee: userName(db, a.assigneeId),
    result: a.result,
    note: a.note,
    photo: a.photo,
    canLog: a.status === 'planned' && (a.assigneeId === viewer.id || (can.createActivity(viewer) && team.has(a.assigneeId))),
    canDelete: a.creatorId === viewer.id,
    late: a.status === 'planned' && a.dueDate < todayStr,
  };
}

/** Session status derived from the checklist (PRD: both Y = aligned, differ = perlu klarifikasi). */
export function sessionState(s: { checklist: { coach: boolean; coached: boolean | null }[]; feedbackAt?: string; closedAt?: string }) {
  if (s.closedAt) return 'closed' as const;
  if (!s.feedbackAt) return 'waiting' as const;
  return s.checklist.every((c) => c.coach && c.coached) ? ('aligned' as const) : ('clarify' as const);
}
