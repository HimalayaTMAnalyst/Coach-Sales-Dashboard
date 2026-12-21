// Read-side aggregations for Modul 1 (Sales tracking) and Modul 5 (Management dashboard).
import type { Channel, Database, Sale, User } from './types.ts';
import { computeKpi, elapsedWorkingDays, workingDays, type Kpi } from './kpi.ts';
import { addDays, periodOf, shiftPeriod, weekStart } from './dates.ts';
import { scopeSalesmen } from './permissions.ts';

export function currentPeriod(db: Database) {
  return periodOf(db.dataAsOf);
}

export function salesmenWhere(db: Database, pred: (u: User) => boolean, channel?: Channel | null): Set<string> {
  return new Set(db.users.filter((u) => u.role === 'salesman' && pred(u) && (!channel || u.channel === channel)).map((u) => u.id));
}

function outletOwner(db: Database) {
  const map = new Map<string, string>();
  db.outlets.forEach((o) => map.set(o.id, o.salesmanId));
  return map;
}

export function salesFor(db: Database, salesmen: Set<string>, period = currentPeriod(db)): Sale[] {
  const owner = outletOwner(db);
  return db.sales.filter((s) => s.date.startsWith(period) && s.date <= db.dataAsOf && salesmen.has(owner.get(s.outletId) ?? ''));
}

export function kpiFor(db: Database, salesmen: Set<string>): Kpi {
  const period = currentPeriod(db);
  const T = db.targets.filter((t) => t.period === period && salesmen.has(t.salesmanId)).reduce((a, t) => a + t.value, 0);
  const A = salesFor(db, salesmen).reduce((a, s) => a + s.value, 0);
  const d = elapsedWorkingDays(period, db.dataAsOf, db.calendar);
  const D = workingDays(period, db.calendar).length;
  return computeKpi(T, A, d, D, db.settings);
}

/** ST-02 — cumulative actual vs pro-rata target per working day. */
export function trendFor(db: Database, salesmen: Set<string>) {
  const period = currentPeriod(db);
  const days = workingDays(period, db.calendar);
  const T = db.targets.filter((t) => t.period === period && salesmen.has(t.salesmanId)).reduce((a, t) => a + t.value, 0);
  const byDay = new Map<string, number>();
  salesFor(db, salesmen).forEach((s) => byDay.set(s.date, (byDay.get(s.date) ?? 0) + s.value));
  let cum = 0;
  return days.map((day, i) => {
    // sales booked on non-working days roll into the next working day
    const prev = days[i - 1] ?? '';
    const hasData = day <= db.dataAsOf;
    if (hasData) byDay.forEach((v, d) => { if (d > prev && d <= day) cum += v; });
    return { day, label: String(Number(day.slice(8))), actual: hasData ? cum : null, target: (T * (i + 1)) / days.length };
  });
}

export type Level = 'national' | 'region' | 'area' | 'supervisor' | 'salesman';
export interface Row { id: string; name: string; level: Level; kpi: Kpi; sub?: string; href?: string }

/** ST-03 — children of a node, restricted to the viewer's scope. */
export function drillRows(db: Database, viewer: User, level: Level, id: string | null, channel: Channel | null, by: 'salesman' | 'distributor' = 'salesman'): { rows: Row[]; childLevel: Level | 'distributor' | 'outlet' } {
  const scope = scopeSalesmen(db, viewer);
  const inScope = (pred: (u: User) => boolean) => new Set([...salesmenWhere(db, pred, channel)].filter((s) => scope.has(s)));
  const rows: Row[] = [];
  if (level === 'national') {
    for (const r of db.regions) {
      const set = inScope((u) => u.regionId === r.id);
      if (set.size) rows.push({ id: r.id, name: r.name, level: 'region', kpi: kpiFor(db, set) });
    }
    return { rows, childLevel: 'region' };
  }
  if (level === 'region') {
    for (const a of db.areas.filter((a) => a.regionId === id)) {
      const set = inScope((u) => u.areaId === a.id);
      if (set.size) rows.push({ id: a.id, name: a.name, level: 'area', kpi: kpiFor(db, set), sub: db.regions.find((r) => r.id === a.regionId)?.name });
    }
    return { rows, childLevel: 'area' };
  }
  if (level === 'area' && by === 'distributor') {
    const period = currentPeriod(db);
    const d = elapsedWorkingDays(period, db.dataAsOf, db.calendar);
    const D = workingDays(period, db.calendar).length;
    const set = inScope((u) => u.areaId === id);
    for (const dist of db.distributors.filter((x) => x.areaId === id)) {
      const outletIds = new Set(db.outlets.filter((o) => o.distributorId === dist.id && set.has(o.salesmanId)).map((o) => o.id));
      const A = db.sales.filter((s) => s.date.startsWith(period) && s.date <= db.dataAsOf && outletIds.has(s.outletId)).reduce((a, s) => a + s.value, 0);
      // distributor target = share of salesman targets weighted by outlets served
      const T = db.targets.filter((t) => t.period === period && set.has(t.salesmanId)).reduce((acc, t) => {
        const mine = db.outlets.filter((o) => o.salesmanId === t.salesmanId && o.status === 'existing');
        return acc + (t.value * mine.filter((o) => o.distributorId === dist.id).length) / Math.max(mine.length, 1);
      }, 0);
      rows.push({ id: dist.id, name: dist.name, level: 'salesman', sub: dist.code, kpi: computeKpi(T, A, d, D, db.settings) });
    }
    return { rows, childLevel: 'distributor' };
  }
  if (level === 'area') {
    for (const spv of db.users.filter((u) => u.role === 'supervisor' && u.areaId === id)) {
      const set = inScope((u) => u.managerId === spv.id);
      if (set.size) rows.push({ id: spv.id, name: `Tim ${spv.name}`, level: 'supervisor', sub: `Supervisor · ${spv.channel}`, kpi: kpiFor(db, set) });
    }
    return { rows, childLevel: 'supervisor' };
  }
  if (level === 'supervisor') {
    for (const s of db.users.filter((u) => u.role === 'salesman' && u.managerId === id && scope.has(u.id) && (!channel || u.channel === channel))) {
      rows.push({ id: s.id, name: s.name, level: 'salesman', sub: `Salesman · ${s.channel}`, kpi: kpiFor(db, new Set([s.id])) });
    }
    return { rows, childLevel: 'salesman' };
  }
  return { rows, childLevel: 'outlet' };
}

/** Salesmen set represented by a drill node. */
export function nodeSalesmen(db: Database, viewer: User, level: Level, id: string | null, channel: Channel | null): Set<string> {
  const scope = scopeSalesmen(db, viewer);
  const pred: (u: User) => boolean =
    level === 'region' ? (u) => u.regionId === id
    : level === 'area' ? (u) => u.areaId === id
    : level === 'supervisor' ? (u) => u.managerId === id
    : level === 'salesman' ? (u) => u.id === id
    : () => true;
  return new Set([...salesmenWhere(db, pred, channel)].filter((s) => scope.has(s)));
}

/** ST-05 — breakdown per brand and per outlet group. */
export function breakdowns(db: Database, salesmen: Set<string>) {
  const sales = salesFor(db, salesmen);
  const skuById = new Map(db.skus.map((s) => [s.id, s]));
  const outletById = new Map(db.outlets.map((o) => [o.id, o]));
  const brand = new Map<string, number>();
  const sku = new Map<string, number>();
  let top = 0;
  let other = 0;
  sales.forEach((s) => {
    const k = skuById.get(s.skuId);
    if (k) {
      brand.set(k.brand, (brand.get(k.brand) ?? 0) + s.value);
      sku.set(k.id, (sku.get(k.id) ?? 0) + s.value);
    }
    if (outletById.get(s.outletId)?.isTop) top += s.value;
    else other += s.value;
  });
  const topOutlets = db.outlets.filter((o) => o.isTop && salesmen.has(o.salesmanId));
  const ordered = new Set(sales.map((s) => s.outletId));
  return {
    brands: [...brand.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    skus: [...sku.entries()].map(([id, value]) => ({ id, name: skuById.get(id)!.name, isFocus: skuById.get(id)!.isFocus, value })).sort((a, b) => b.value - a.value),
    top,
    other,
    topOutletCount: topOutlets.length,
    topOutletOrdered: topOutlets.filter((o) => ordered.has(o.id)).length,
  };
}

/** ST-06 — projected vs last month and vs same month last year. */
export function comparisons(db: Database, salesmen: Set<string>) {
  const period = currentPeriod(db);
  const sum = (p: string) => db.history.filter((h) => h.period === p && salesmen.has(h.salesmanId)).reduce((a, h) => a + h.value, 0);
  return { lastMonth: sum(shiftPeriod(period, -1)), lastYear: sum(shiftPeriod(period, -12)) };
}

/** GA-08 — planned vs done activities per salesman per week. */
export function compliance(db: Database, userIds: Set<string>, weeks = 4, todayStr = addDays(db.dataAsOf, 1)) {
  const thisWeek = weekStart(todayStr);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(thisWeek, (i - weeks + 1) * 7));
  return db.users.filter((u) => u.role === 'salesman' && userIds.has(u.id)).map((u) => {
    const cells = starts.map((ws) => {
      const items = db.activities.filter((a) => a.assigneeId === u.id && a.dueDate >= ws && a.dueDate < addDays(ws, 7) && a.dueDate < todayStr);
      const done = items.filter((a) => a.status === 'done').length;
      return { week: ws, planned: items.length, done, pct: items.length ? (done / items.length) * 100 : null };
    });
    const planned = cells.reduce((a, c) => a + c.planned, 0);
    const done = cells.reduce((a, c) => a + c.done, 0);
    return { user: u, cells, planned, done, pct: planned ? (done / planned) * 100 : 0 };
  });
}

export function isOverdue(item: { dueDate: string; status: string }, todayStr: string) {
  return item.status !== 'done' && item.dueDate < todayStr;
}
