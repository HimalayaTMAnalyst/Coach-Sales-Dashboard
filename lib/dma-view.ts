// Read-side summary of the DMA snapshot for Sales tracking (pure, no I/O).
import type { DmaSnapshot } from './types.ts';

export interface DmaSummary {
  period: string;
  maxDate: string;
  mtd: number;
  /** Previous month up to the same day of month (like-for-like MoM). */
  prevSameDays: number;
  prevMonth: number;
  lastYearMonth: number;
  rows: { key: string; mtd: number; prev: number }[];
  channels: { key: string; mtd: number }[];
}

const shift = (period: string, months: number) => {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** `regionCode` null = national (rows per region), otherwise rows per branch of that region. */
export function dmaSummary(snap: DmaSnapshot | null, regionCode: string | null): DmaSummary | null {
  if (!snap?.maxDate) return null;
  const period = snap.maxDate.slice(0, 7);
  const prev = shift(period, -1);
  const day = snap.maxDate.slice(8);
  const inScope = (region: string) => !regionCode || region === regionCode.toUpperCase();
  const daily = snap.daily.filter((d) => inScope(d.region));
  const cur = daily.filter((d) => d.date.startsWith(period));
  const sum = (xs: { net: number }[]) => xs.reduce((a, x) => a + x.net, 0);
  const group = new Map<string, { mtd: number; prev: number }>();
  for (const d of daily) {
    const key = regionCode ? d.branch : d.region;
    const g = group.get(key) ?? { mtd: 0, prev: 0 };
    if (d.date.startsWith(period)) g.mtd += d.net;
    else if (d.date.startsWith(prev) && d.date.slice(8) <= day) g.prev += d.net;
    group.set(key, g);
  }
  const channels = new Map<string, number>();
  cur.forEach((d) => channels.set(d.channel, (channels.get(d.channel) ?? 0) + d.net));
  const monthly = snap.monthly.filter((m) => inScope(m.region));
  return {
    period,
    maxDate: snap.maxDate,
    mtd: sum(cur),
    prevSameDays: sum(daily.filter((d) => d.date.startsWith(prev) && d.date.slice(8) <= day)),
    prevMonth: sum(monthly.filter((m) => m.period === prev)),
    lastYearMonth: sum(monthly.filter((m) => m.period === shift(period, -12))),
    rows: [...group.entries()].map(([key, v]) => ({ key, ...v })).filter((r) => r.mtd || r.prev).sort((a, b) => b.mtd - a.mtd),
    channels: [...channels.entries()].map(([key, mtd]) => ({ key, mtd })).sort((a, b) => b.mtd - a.mtd),
  };
}
