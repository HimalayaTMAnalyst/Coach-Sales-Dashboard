// Read-side aggregations for Modul 1 (Sales tracking) and Modul 5 (Management dashboard).
// Actuals come from the facts (DMA in production, db.sales in demo / upload mode) — see lib/facts.ts.
import type { Channel, Database, User } from './types.ts';
import { actualFor, dailyFor, factsOf } from './facts.ts';
import { computeKpi, elapsedWorkingDays, workingDays, type Kpi } from './kpi.ts';
import { addDays, periodOf, weekStart } from './dates.ts';
import { scopeSalesmen } from './permissions.ts';

export function currentPeriod(db: Database) {
  return periodOf(db.dataAsOf);
}

export function salesmenWhere(db: Database, pred: (u: User) => boolean, channel?: Channel | null): Set<string> {
  return new Set(db.users.filter((u) => u.role === 'salesman' && pred(u) && (!channel || u.channel === channel)).map((u) => u.id));
}

/** Current-month facts of one outlet (zeros when it has not ordered this month). */
export function outletFacts(db: Database, outletId: string) {
  return factsOf(db).outlets[outletId] ?? { mtd: 0, last: null, days: 0, skus: [] };
}

/** Outlets that ordered this month (net > 0 on at least one day). */
export function orderedOutlets(db: Database): Set<string> {
  const out = factsOf(db).outlets;
  return new Set(Object.keys(out).filter((id) => out[id].days > 0));
}

export function kpiFor(db: Database, salesmen: Set<string>): Kpi {
  const period = currentPeriod(db);
  const T = db.targets.filter((t) => t.period === period && salesmen.has(t.salesmanId)).reduce((a, t) => a + t.value, 0);
  const A = actualFor(factsOf(db), salesmen, db.dataAsOf);
  const d = elapsedWorkingDays(period, db.dataAsOf, db.calendar);
  const D = workingDays(period, db.calendar).length;
  return computeKpi(T, A, d, D, db.settings);
}

/** ST-02 — cumulative actual vs pro-rata target per working day. */
export function trendFor(db: Database, salesmen: Set<string>) {
  const period = currentPeriod(db);
  const days = workingDays(period, db.calendar);
  const T = db.targets.filter((t) => t.period === period && salesmen.has(t.salesmanId)).reduce((a, t) => a + t.value, 0);
  const byDay = dailyFor(factsOf(db), salesmen, db.dataAsOf);
  let cum = 0;
  return days.map((day, i) => {
    // sales booked on non-working days roll into the next working day
    const prev = days[i - 1] ?? '';
    const hasData = day <= db.dataAsOf;
    if (hasData) byDay.forEach((v, d) => { if (d > prev && d <= day) cum += v; });
    return { day, label: String(Number(day.slice(8))), actual: hasData ? cum : null, target: (T * (i + 1)) / days.length };
  });
}

export type Level = 'national' | 'region' | 'area' | 'salesman';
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
    const facts = factsOf(db);
    const dists = db.distributors.filter((x) => x.areaId === id);
    for (const dist of dists) {
      // One distributor per area (DMA branch): the whole area. Several: split by the outlets each one serves.
      const A = dists.length === 1
        ? actualFor(facts, set, db.dataAsOf)
        : db.outlets.filter((o) => o.distributorId === dist.id && set.has(o.salesmanId)).reduce((a, o) => a + (facts.outlets[o.id]?.mtd ?? 0), 0);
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
    for (const s of db.users.filter((u) => u.role === 'salesman' && u.areaId === id && scope.has(u.id) && (!channel || u.channel === channel))) {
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
    : level === 'salesman' ? (u) => u.id === id
    : () => true;
  return new Set([...salesmenWhere(db, pred, channel)].filter((s) => scope.has(s)));
}

/** ST-05 — breakdown per brand (category in DMA mode), per SKU and TOP vs other outlets. */
export function breakdowns(db: Database, salesmen: Set<string>) {
  const facts = factsOf(db);
  const skuById = new Map(db.skus.map((s) => [s.id, s]));
  const brand = new Map<string, number>();
  const sku = new Map<string, number>();
  for (const s of salesmen) {
    const m = facts.sku[s];
    if (!m) continue;
    for (const id in m) {
      const k = skuById.get(id);
      const name = k?.brand ?? 'Produk lainnya';
      brand.set(name, (brand.get(name) ?? 0) + m[id]);
      sku.set(id, (sku.get(id) ?? 0) + m[id]);
    }
  }
  const total = actualFor(facts, salesmen, db.dataAsOf);
  const topOutlets = db.outlets.filter((o) => o.isTop && salesmen.has(o.salesmanId));
  const top = topOutlets.reduce((a, o) => a + (facts.outlets[o.id]?.mtd ?? 0), 0);
  return {
    brands: [...brand.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    skus: [...sku.entries()].map(([id, value]) => ({ id, name: skuById.get(id)?.name ?? 'Produk lainnya', isFocus: !!skuById.get(id)?.isFocus, value })).sort((a, b) => b.value - a.value),
    top,
    other: total - top,
    topOutletCount: topOutlets.length,
    topOutletOrdered: topOutlets.filter((o) => (facts.outlets[o.id]?.days ?? 0) > 0).length,
  };
}

/** ST-06 — projected vs last month and vs same month last year. */
export function comparisons(db: Database, salesmen: Set<string>) {
  const hist = factsOf(db).hist;
  let lastMonth = 0;
  let lastYear = 0;
  for (const s of salesmen) {
    lastMonth += hist[s]?.lm ?? 0;
    lastYear += hist[s]?.ly ?? 0;
  }
  return { lastMonth, lastYear };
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
