// View-model helpers shared by server pages (keeps pages declarative).
import type { Activity, Database, User } from './types.ts';
import { ACTIVITY_TYPES } from './types.ts';
import { actsFor, can, scopeUserIds } from './permissions.ts';
import { diffDays, fmtShort } from './dates.ts';
import type { TodoItem } from '@/components/todo-list';
import type { OutletOpt } from '@/components/outlet-picker';
import type { QuickLogData } from '@/components/quick-log';
import { addDays } from './dates.ts';
import { scopeRegionIds, scopeSalesmen } from './permissions.ts';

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
  const outlet = a.outletId ? db.outlets.find((o) => o.id === a.outletId) : undefined;
  return {
    id: a.id,
    title: a.title,
    type: a.type,
    typeLabel: ACTIVITY_TYPES[a.type],
    dueDate: a.dueDate,
    dueLabel: dueLabel(a.dueDate, todayStr),
    status: a.status,
    assignee: userName(db, a.assigneeId),
    outletId: outlet?.id,
    outletName: outlet?.name,
    result: a.result,
    note: a.note,
    photo: a.photo,
    checks: a.checks,
    checkTotal: db.settings.visitChecklist.length,
    // BRM / TM tick and log the to-dos of the salesmen in their scope.
    canLog: can.quickLog(viewer) && (actsFor(db, viewer, a.assigneeId) || a.creatorId === viewer.id || team.has(a.assigneeId)),
    canDelete: a.creatorId === viewer.id || viewer.role === 'tm',
    late: a.status === 'planned' && a.dueDate < todayStr,
  };
}

/** Session status derived from the checklist (PRD: both Y = aligned, differ = perlu klarifikasi). */
export function sessionState(s: { checklist: { coach: boolean; coached: boolean | null }[]; feedbackAt?: string; closedAt?: string }) {
  if (s.closedAt) return 'closed' as const;
  if (!s.feedbackAt) return 'waiting' as const;
  return s.checklist.every((c) => c.coach && c.coached) ? ('aligned' as const) : ('clarify' as const);
}

/** Region the page is filtered to: TM may pick one (or all = null); a BRM is always its own region. */
export function regionFilter(db: Database, viewer: User, requested: unknown): string | null {
  if (viewer.role !== 'tm') return viewer.regionId;
  return typeof requested === 'string' && db.regions.some((r) => r.id === requested) ? requested : null;
}

/** Outlets in scope as picker buttons (optionally one region only). */
export function outletOptions(db: Database, viewer: User, regionId: string | null = null): OutletOpt[] {
  const salesmen = scopeSalesmen(db, viewer);
  const owner = new Map(db.users.map((u) => [u.id, u]));
  return db.outlets
    .filter((o) => salesmen.has(o.salesmanId) && (!regionId || owner.get(o.salesmanId)?.regionId === regionId))
    .map((o) => ({ id: o.id, name: o.name, isTop: o.isTop, prospect: o.status === 'prospek', channel: o.dmaChannel ?? o.channel, regionId: owner.get(o.salesmanId)?.regionId ?? '', salesmanId: o.salesmanId, salesman: owner.get(o.salesmanId)?.name ?? '' }));
}

export function regionOptions(db: Database, viewer: User) {
  const ids = scopeRegionIds(db, viewer);
  return db.regions.filter((r) => ids.has(r.id)).map((r) => ({ id: r.id, name: r.name }));
}

/** Data for the floating quick log: open to-dos of the team, outlet buttons by region, visit checklist. */
export function buildQuickLog(db: Database, viewer: User, todayStr: string): QuickLogData {
  const team = scopeUserIds(db, viewer);
  const salesmen = scopeSalesmen(db, viewer);
  const first = (id: string) => db.users.find((u) => u.id === id)?.name.split(' ')[0];
  const manager = can.createActivity(viewer);
  return {
    canLog: can.quickLog(viewer),
    canAdhoc: manager,
    canCoach: can.createCoaching(viewer),
    todos: db.activities
      .filter((a) => a.status === 'planned' && a.dueDate <= addDays(todayStr, 1) && a.dueDate >= addDays(todayStr, -7) && (a.assigneeId === viewer.id || (manager && team.has(a.assigneeId))))
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .slice(0, 60)
      .map((a) => ({ id: a.id, title: a.title, dueDate: a.dueDate, type: a.type, assignee: a.assigneeId === viewer.id ? undefined : first(a.assigneeId) })),
    outlets: manager ? outletOptions(db, viewer) : [],
    regions: regionOptions(db, viewer),
    defaultRegion: viewer.regionId ?? undefined,
    distributors: manager ? db.distributors.filter((x) => db.outlets.some((o) => o.distributorId === x.id && salesmen.has(o.salesmanId))).map((x) => ({ id: x.id, name: x.name })) : [],
    visitChecklist: db.settings.visitChecklist,
  };
}

/**
 * Which numbers are still placeholders (shown with *). In DMA mode actual sales, outlets and SKUs are real; salesmen
 * (names + outlet split), targets and everything derived from targets stay dummy until real files replace them.
 */
export function dummyFlags(db: Database) {
  const dma = db.master === 'dma';
  const d = db.dummy ?? { salesmen: true, targets: true, focusSkus: true, operational: true };
  return {
    dma,
    actual: !dma,
    outlets: !dma,
    salesmen: d.salesmen,
    targets: d.targets || !dma,
    focus: d.focusSkus,
    operational: d.operational,
  };
}
