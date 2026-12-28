// Turns the Himalaya Sales Dashboard's published DMA dataset (GET /api/dma-dataset) into our small DMA snapshot.
// Pure: no I/O, so it is unit-tested. The dataset is already CPD OTC only (the dashboard's Fabric sync filters it).
//
// Row tuple positions (see the dashboard's app/lib/dma-data.ts DmaRow):
//   0 period · 1 region · 2 channel · 3 subchannel · 4 category · 5 customer group · 8 net DBP · 9 qty
//   12 date (index into dimensions.dates, optional) · 16 branch (index into dimensions.branches, optional)
import type { DmaDaily, DmaMonthly, DmaSnapshot } from './types.ts';

export interface DashboardDataset {
  periodEnd?: string;
  dimensions: { periods: string[]; regions: string[]; channels: string[]; categories: string[]; branches?: string[]; dates?: string[] };
  rows: (number | null | undefined)[][];
}

const up = (v: string | undefined, fallback: string) => String(v ?? '').trim().toUpperCase() || fallback;
const trim = (v: string | undefined, fallback: string) => String(v ?? '').trim() || fallback;

function monthShift(period: string, delta: number) {
  const d = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)) - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function snapshotFromDashboard(ds: DashboardDataset, source: string): DmaSnapshot {
  const d = ds.dimensions;
  if (!d || !Array.isArray(ds.rows) || !Array.isArray(d.periods)) throw new Error('Format dataset Sales Dashboard tidak dikenali.');

  // Latest date with data (dates dimension when present, else the last period).
  let maxDate: string | null = null;
  for (const row of ds.rows) {
    const di = row[12];
    const date = typeof di === 'number' ? d.dates?.[di] : undefined;
    if (date && (!maxDate || date > maxDate)) maxDate = date;
  }
  if (!maxDate) {
    const lastPeriod = [...d.periods].sort().pop();
    maxDate = lastPeriod ? `${lastPeriod}-01` : null;
  }
  if (!maxDate) return { syncedAt: new Date().toISOString(), table: source, maxDate: null, daily: [], monthly: [] };

  const current = maxDate.slice(0, 7);
  const prevMonth = monthShift(current, -1);
  const yearAgo = monthShift(current, -12);

  const daily = new Map<string, DmaDaily>();
  const monthly = new Map<string, DmaMonthly>();
  for (const row of ds.rows) {
    const period = d.periods[row[0] as number];
    if (!period || period < yearAgo) continue;
    const net = Number(row[8]) || 0;
    const qty = Number(row[9]) || 0;
    const region = up(d.regions[row[1] as number], 'UNMAPPED');
    const channel = up(d.channels[row[2] as number], 'OTHERS');

    const category = trim(d.categories[row[4] as number], 'Lainnya');
    const mk = `${period}|${region}|${channel}|${category}`;
    const m = monthly.get(mk);
    if (m) m.net += net;
    else monthly.set(mk, { period, region, channel, category, net });

    if (period < prevMonth) continue;
    const di = row[12];
    const date = typeof di === 'number' ? d.dates?.[di] : undefined;
    if (!date) continue;
    const bi = row[16];
    const branch = trim(typeof bi === 'number' ? d.branches?.[bi] : undefined, 'UNMAPPED');
    const dk = `${date}|${region}|${branch}|${channel}`;
    const x = daily.get(dk);
    if (x) { x.net += net; x.qty += qty; }
    else daily.set(dk, { date, region, branch, channel, net, qty });
  }
  return { syncedAt: new Date().toISOString(), table: source, maxDate, daily: [...daily.values()], monthly: [...monthly.values()] };
}
