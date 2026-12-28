// Pure helpers between the db master and the DMA facts (shared by the sync and the tests).
import type { Database, DmaCatalog } from './types.ts';
import type { FactsMaster } from './dma-dashboard-parse.ts';
import { periodOf } from './dates.ts';
import { hash } from './dma-placement.ts';
import { allocateRegionTargets, hasRegionTargets } from './region-targets.ts';

/** Who sells where, as the facts need it. */
export function factsMaster(db: Database): FactsMaster {
  const salesmenByArea = new Map<string, string[]>();
  for (const u of db.users) {
    if (u.role !== 'salesman' || !u.areaId) continue;
    const list = salesmenByArea.get(u.areaId) ?? [];
    list.push(u.id);
    salesmenByArea.set(u.areaId, list);
  }
  for (const list of salesmenByArea.values()) list.sort();
  return {
    salesmenByArea,
    outletSalesman: new Map(db.outlets.filter((o) => o.id.startsWith('O-')).map((o) => [o.id, o.salesmanId])),
    skuIds: new Set(db.skus.map((k) => k.id)),
  };
}

/** Keeps each master outlet's Sales Dashboard channel current (also fills it in for masters built before it existed). */
export function syncOutletChannels(db: Database, catalog: DmaCatalog) {
  const byId = new Map(catalog.customers.filter((c) => c.channel).map((c) => [`O-${hash(c.key)}`, c.channel!]));
  for (const o of db.outlets) {
    const ch = byId.get(o.id);
    if (ch && o.dmaChannel !== ch) o.dmaChannel = ch;
  }
}

/** Placeholder targets (*) for a period without uploaded targets: the area's 3-month average split over its salesmen. */
export function ensureTargets(db: Database, catalog: DmaCatalog) {
  const period = periodOf(db.dataAsOf);
  // The FY target sheet covers this month: real targets (re-split, the area weights may have moved).
  if (hasRegionTargets(db, period)) {
    allocateRegionTargets(db, catalog);
    db.dummy = { ...(db.dummy ?? { salesmen: true, focusSkus: true, operational: true, targets: false }), targets: false };
    return true;
  }
  if (db.targets.some((t) => t.period === period)) return false;
  const areaAvg = new Map(catalog.areas.map((a) => [`A-${hash(a.key)}`, a.net3m / 3]));
  const salesmen = db.users.filter((u) => u.role === 'salesman' && u.areaId);
  for (const u of salesmen) {
    const team = salesmen.filter((x) => x.areaId === u.areaId).length;
    const jitter = 0.98 + (parseInt(hash(`${u.id}|${period}`).slice(0, 4), 16) / 0xffff) * 0.17;
    const value = Math.max(1e6, Math.round((((areaAvg.get(u.areaId!) ?? 0) / team) * jitter) / 1e6) * 1e6);
    db.targets.push({ period, salesmanId: u.id, value });
  }
  db.dummy = { ...(db.dummy ?? { salesmen: true, focusSkus: true, operational: true, targets: true }), targets: true };
  return true;
}

