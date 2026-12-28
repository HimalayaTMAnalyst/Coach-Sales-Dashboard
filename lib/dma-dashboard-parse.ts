// Turns the Himalaya Sales Dashboard's published DMA dataset (GET /api/dma-dataset) into what this app keeps:
//  - snapshotFromDashboard: daily / monthly aggregates for the DMA panel,
//  - catalogFromDashboard:  master data (areas = branches / MT channels, biggest customers = outlets, products = SKUs),
//  - factsFromDashboard:    actual sales per salesman / outlet / SKU that every KPI reads.
// Pure: no I/O, unit-tested. The dataset is already CPD OTC only (the dashboard's Fabric sync filters it).
//
// Row tuple positions (the dashboard's app/lib/dma-data.ts DmaRow):
//   0 period · 1 region · 2 channel · 3 subchannel · 4 category · 5 customer group · 6 customer · 7 product
//   8 net DBP · 9 qty · 12 date (index into dimensions.dates, optional) · 16 branch (index into dimensions.branches)
import type { DmaCatalog, DmaDaily, DmaMonthly, DmaProfile, DmaSnapshot, Facts } from './types.ts';
import { OTHER_SKU, areaId, outletId, placement, skuId, titleCase } from './dma-placement.ts';

export interface DashboardDataset {
  periodEnd?: string;
  dimensions: {
    periods: string[]; regions: string[]; channels: string[]; categories: string[];
    branches?: string[]; dates?: string[]; customers?: string[]; products?: string[]; customerGroups?: string[];
  };
  rows: (number | null | undefined)[][];
}

const trim = (v: string | undefined, fallback: string) => String(v ?? '').trim() || fallback;

export function monthShift(period: string, delta: number) {
  const d = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)) - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Field accessors over the tuple + dimensions (one place for the positions). */
function reader(ds: DashboardDataset) {
  const d = ds.dimensions;
  if (!d || !Array.isArray(ds.rows) || !Array.isArray(d.periods)) throw new Error('Format dataset Sales Dashboard tidak dikenali.');
  const at = (list: string[] | undefined, i: unknown) => (typeof i === 'number' && list ? list[i] : undefined);
  return {
    period: (r: Row) => at(d.periods, r[0]) ?? '',
    date: (r: Row) => at(d.dates, r[12]),
    region: (r: Row) => at(d.regions, r[1]) ?? '',
    channel: (r: Row) => at(d.channels, r[2]) ?? '',
    category: (r: Row) => trim(at(d.categories, r[4]), 'Lainnya'),
    group: (r: Row) => trim(at(d.customerGroups, r[5]), ''),
    customer: (r: Row) => trim(at(d.customers, r[6]), 'Tanpa nama'),
    product: (r: Row) => trim(at(d.products, r[7]), 'Produk lain'),
    branch: (r: Row) => at(d.branches, r[16]) ?? '',
    net: (r: Row) => Number(r[8]) || 0,
    qty: (r: Row) => Number(r[9]) || 0,
  };
}
type Row = (number | null | undefined)[];

/** Latest date with data (dates dimension when present, else the first day of the last period). */
export function latestDate(ds: DashboardDataset): string | null {
  const rd = reader(ds);
  let max: string | null = null;
  for (const row of ds.rows) {
    const date = rd.date(row);
    if (date && (!max || date > max)) max = date;
  }
  if (max) return max;
  const last = [...ds.dimensions.periods].sort().pop();
  return last ? `${last}-01` : null;
}

export function snapshotFromDashboard(ds: DashboardDataset, source: string): DmaSnapshot {
  const rd = reader(ds);
  const maxDate = latestDate(ds);
  if (!maxDate) return { syncedAt: new Date().toISOString(), table: source, maxDate: null, daily: [], monthly: [] };
  const current = maxDate.slice(0, 7);
  const prevMonth = monthShift(current, -1);
  const yearAgo = monthShift(current, -12);

  const daily = new Map<string, DmaDaily>();
  const monthly = new Map<string, DmaMonthly>();
  for (const row of ds.rows) {
    const period = rd.period(row);
    if (!period || period < yearAgo) continue;
    const net = rd.net(row);
    const p = placement(rd.region(row), rd.channel(row), rd.branch(row));
    const channel = trim(rd.channel(row).toUpperCase(), 'OTHERS');
    const region = p.regionCode;

    const mk = `${period}|${region}|${channel}|${rd.category(row)}`;
    const m = monthly.get(mk);
    if (m) m.net += net;
    else monthly.set(mk, { period, region, channel, category: rd.category(row), net });

    if (period < prevMonth) continue;
    const date = rd.date(row);
    if (!date) continue;
    const branch = p.channel === 'MT' ? p.areaName : trim(rd.branch(row), 'UNMAPPED');
    const dk = `${date}|${region}|${branch}|${channel}`;
    const x = daily.get(dk);
    if (x) { x.net += net; x.qty += rd.qty(row); }
    else daily.set(dk, { date, region, branch, channel, net, qty: rd.qty(row) });
  }
  return { syncedAt: new Date().toISOString(), table: source, maxDate, daily: [...daily.values()], monthly: [...monthly.values()], profile: profileOf(ds, current) };
}

/** Customers kept per area as named outlets (the rest still count in every total via the facts). */
export const CUSTOMERS_PER_AREA = 90;
export const PRODUCTS_KEPT = 40;

/** Master data from the last 3 months: areas, biggest customers per area, best-selling products. */
export function catalogFromDashboard(ds: DashboardDataset): DmaCatalog {
  const rd = reader(ds);
  const asOf = latestDate(ds) ?? '';
  const current = asOf.slice(0, 7);
  const window = new Set([current, monthShift(current, -1), monthShift(current, -2)]);
  const areas = new Map<string, DmaCatalog['areas'][number] & { cust: Set<string> }>();
  const customers = new Map<string, DmaCatalog['customers'][number]>();
  const products = new Map<string, DmaCatalog['products'][number]>();
  for (const row of ds.rows) {
    if (!window.has(rd.period(row))) continue;
    const net = rd.net(row);
    const p = placement(rd.region(row), rd.channel(row), rd.branch(row));
    let a = areas.get(p.areaKey);
    if (!a) areas.set(p.areaKey, (a = { key: p.areaKey, regionCode: p.regionCode, name: p.areaName, channel: p.channel, net3m: 0, customers3m: 0, cust: new Set() }));
    a.net3m += net;
    const customer = rd.customer(row);
    a.cust.add(customer);
    const ck = `${p.areaKey}|${customer.toUpperCase()}`;
    const c = customers.get(ck);
    if (c) c.net3m += net;
    else customers.set(ck, { key: ck, name: titleCase(customer), area: p.areaKey, group: rd.group(row), channel: trim(rd.channel(row).toUpperCase(), 'OTHERS'), net3m: net });
    const product = rd.product(row);
    const pk = product.toUpperCase();
    const pr = products.get(pk);
    if (pr) pr.net3m += net;
    else products.set(pk, { key: pk, name: product, category: rd.category(row), net3m: net });
  }
  const byArea = new Map<string, DmaCatalog['customers']>();
  for (const c of customers.values()) {
    if (c.net3m <= 0) continue;
    const list = byArea.get(c.area) ?? [];
    list.push(c);
    byArea.set(c.area, list);
  }
  return {
    asOf,
    syncedAt: new Date().toISOString(),
    areas: [...areas.values()].map(({ cust, ...a }) => ({ ...a, customers3m: cust.size })).sort((x, y) => y.net3m - x.net3m),
    customers: [...byArea.values()].flatMap((list) => list.sort((x, y) => y.net3m - x.net3m).slice(0, CUSTOMERS_PER_AREA)),
    products: [...products.values()].sort((x, y) => y.net3m - x.net3m).slice(0, PRODUCTS_KEPT),
  };
}

/** The parts of the master the facts need: who sells where. */
export interface FactsMaster {
  salesmenByArea: Map<string, string[]>; // areaId → salesman ids (sorted)
  outletSalesman: Map<string, string>;   // outletId → salesman id (master outlets)
  skuIds: Set<string>;
}

/** Stable salesman for a customer that is not in the master outlet list. */
function hashPick(oid: string, salesmen: string[]) {
  return salesmen[parseInt(oid.slice(2), 16) % salesmen.length];
}

export function factsFromDashboard(ds: DashboardDataset, master: FactsMaster): Facts {
  const rd = reader(ds);
  const asOf = latestDate(ds) ?? '';
  const period = asOf.slice(0, 7);
  const lastMonth = monthShift(period, -1);
  const lastYear = monthShift(period, -12);
  const facts: Facts = { source: 'dma', asOf, period, syncedAt: new Date().toISOString(), daily: {}, outlets: {}, sku: {}, hist: {}, unmapped: { net: 0, areas: [] } };
  const unmappedAreas = new Set<string>();
  const days = new Map<string, Set<string>>();
  const skus = new Map<string, Set<string>>();

  for (const row of ds.rows) {
    const p = rd.period(row);
    if (!p || p < lastYear) continue;
    const net = rd.net(row);
    const pl = placement(rd.region(row), rd.channel(row), rd.branch(row));
    const team = master.salesmenByArea.get(areaId(pl.areaKey));
    if (!team?.length) {
      if (p === period) { facts.unmapped.net += net; unmappedAreas.add(`${pl.regionCode} · ${pl.areaName}`); }
      continue;
    }
    const oid = outletId(pl.areaKey, rd.customer(row));
    const mapped = master.outletSalesman.get(oid);
    const s = mapped ?? hashPick(oid, team);
    const date = rd.date(row) ?? `${p}-01`;
    if (mapped) {
      const o = (facts.outlets[oid] ??= { mtd: 0, last: null, days: 0, skus: [] });
      if (net > 0 && date <= asOf && (!o.last || date > o.last)) o.last = date;
    }
    if (p === lastMonth || p === lastYear) {
      const h = (facts.hist[s] ??= { lm: 0, ly: 0 });
      if (p === lastMonth) h.lm += net;
      else h.ly += net;
      continue;
    }
    if (p !== period) continue;
    const dayMap = (facts.daily[s] ??= {});
    dayMap[date] = (dayMap[date] ?? 0) + net;
    const sid = master.skuIds.has(skuId(rd.product(row))) ? skuId(rd.product(row)) : OTHER_SKU;
    const sm = (facts.sku[s] ??= {});
    sm[sid] = (sm[sid] ?? 0) + net;
    if (mapped) {
      facts.outlets[oid].mtd += net;
      if (net > 0) {
        (days.get(oid) ?? days.set(oid, new Set()).get(oid)!).add(date);
        (skus.get(oid) ?? skus.set(oid, new Set()).get(oid)!).add(sid);
      }
    }
  }
  for (const [oid, set] of days) facts.outlets[oid].days = set.size;
  for (const [oid, set] of skus) facts.outlets[oid].skus = [...set];
  facts.unmapped.areas = [...unmappedAreas];
  return facts;
}

export function profileOf(ds: DashboardDataset, current: string, bytes = 0): DmaProfile {
  const rd = reader(ds);
  const last3 = new Set([current, monthShift(current, -1), monthShift(current, -2)]);
  const cust = new Set<number>(), custNow = new Set<number>(), cust3 = new Set<number>(), prodNow = new Set<number>();
  const cpd = new Set<string>(), cd = new Set<string>();
  let rowsNow = 0;
  for (const row of ds.rows) {
    const period = rd.period(row);
    const c = row[6] as number;
    cust.add(c);
    if (last3.has(period)) cust3.add(c);
    if (period !== current) continue;
    rowsNow += 1;
    custNow.add(c);
    prodNow.add(row[7] as number);
    cpd.add(`${c}|${row[7]}|${row[12]}`);
    cd.add(`${c}|${row[12]}`);
  }
  const d = ds.dimensions;
  return {
    rows: ds.rows.length, rowsCurrentMonth: rowsNow, customers: cust.size, customersCurrentMonth: custNow.size, customersLast3m: cust3.size,
    products: d.products?.length ?? 0, productsCurrentMonth: prodNow.size, branches: d.branches?.length ?? 0, regions: d.regions,
    periods: [d.periods[0], d.periods[d.periods.length - 1]], custProdDayRowsCurrentMonth: cpd.size, custDayRowsCurrentMonth: cd.size, bytes,
  };
}
