// Actual-sales facts behind every KPI. DMA mode: the facts doc written by the sync (attached to the db object by the
// store). Demo / CSV-upload mode: derived from db.sales + db.history on first use. Pure (no I/O).
import type { Database, Facts } from './types.ts';
import { periodOf, shiftPeriod } from './dates.ts';

const attached = new WeakMap<Database, Facts>();

/** Called by the store after loading a DMA-mode db (and after cloning it). */
export function attachFacts(db: Database, facts: Facts) {
  attached.set(db, facts);
  return db;
}

/** Demo-mode facts are recomputed per call (cheap; the db may be mutated in place, e.g. by a CSV import). */
export function factsOf(db: Database): Facts {
  return attached.get(db) ?? (db.master === 'dma' ? emptyFacts(db) : factsFromDb(db));
}

export function emptyFacts(db: Database): Facts {
  return { source: db.master === 'dma' ? 'dma' : 'demo', asOf: db.dataAsOf, period: periodOf(db.dataAsOf), daily: {}, outlets: {}, sku: {}, hist: {}, unmapped: { net: 0, areas: [] } };
}

/** Demo / upload mode: the same facts computed from the stored sales lines. */
export function factsFromDb(db: Database): Facts {
  const facts = emptyFacts(db);
  facts.source = 'demo';
  const owner = new Map(db.outlets.map((o) => [o.id, o.salesmanId]));
  const days = new Map<string, Set<string>>();
  const skus = new Map<string, Set<string>>();
  for (const s of db.sales) {
    if (s.date > db.dataAsOf) continue;
    const sm = owner.get(s.outletId);
    if (!sm) continue;
    const o = (facts.outlets[s.outletId] ??= { mtd: 0, last: null, days: 0, skus: [] });
    if (!o.last || s.date > o.last) o.last = s.date;
    if (!s.date.startsWith(facts.period)) continue;
    const d = (facts.daily[sm] ??= {});
    d[s.date] = (d[s.date] ?? 0) + s.value;
    const k = (facts.sku[sm] ??= {});
    k[s.skuId] = (k[s.skuId] ?? 0) + s.value;
    o.mtd += s.value;
    (days.get(s.outletId) ?? days.set(s.outletId, new Set()).get(s.outletId)!).add(s.date);
    (skus.get(s.outletId) ?? skus.set(s.outletId, new Set()).get(s.outletId)!).add(s.skuId);
  }
  for (const [id, set] of days) facts.outlets[id].days = set.size;
  for (const [id, set] of skus) facts.outlets[id].skus = [...set];
  const lm = shiftPeriod(facts.period, -1);
  const ly = shiftPeriod(facts.period, -12);
  for (const h of db.history) {
    if (h.period !== lm && h.period !== ly) continue;
    const x = (facts.hist[h.salesmanId] ??= { lm: 0, ly: 0 });
    if (h.period === lm) x.lm += h.value;
    else x.ly += h.value;
  }
  return facts;
}

/** Net per date for a set of salesmen (current month, up to asOf). */
export function dailyFor(facts: Facts, salesmen: Set<string>, asOf: string) {
  const byDay = new Map<string, number>();
  for (const s of salesmen) {
    const d = facts.daily[s];
    if (!d) continue;
    for (const date in d) if (date <= asOf) byDay.set(date, (byDay.get(date) ?? 0) + d[date]);
  }
  return byDay;
}

export function actualFor(facts: Facts, salesmen: Set<string>, asOf: string) {
  let total = 0;
  for (const v of dailyFor(facts, salesmen, asOf).values()) total += v;
  return total;
}
