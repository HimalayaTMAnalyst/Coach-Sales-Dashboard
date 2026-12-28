// Monthly targets per DMA region and per MT channel (the "FY Target" sheet), and their split down to salesmen.
// Pure: shared by the upload, the DMA sync and the tests.
import type { Database, DmaCatalog, RegionTarget, Target } from './types.ts';
import type { Cell } from './xlsx-lite.ts';
import { MT_AREAS, hash } from './dma-placement.ts';
import { parseAmount } from './csv.ts';

const MT_KEYS = Object.keys(MT_AREAS); // HABA, MMKA, MTKA → area key MT|<channel>

/** YYYY-MM from an Excel date serial, a Date-like string (2026-01, 2026-01-01, 1/1/2026) or null. */
function periodOfCell(v: Cell): string | null {
  if (typeof v === 'number' && v > 30000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); // M/D/YYYY (Excel CSV export)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}`;
  return null;
}

function num(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(v.trim()) ? Number(v.trim()) : parseAmount(v);
  return Number.isFinite(n) && /\d/.test(v) ? n : null;
}

/** Target key of a row label: a region code (as in db.regions) or `MT|<channel>`; null for totals / other rows. */
function keyOf(label: string, regionCodes: Set<string>): string | null {
  const s = label.trim().toUpperCase().replace(/\s+/g, ' ');
  if (MT_KEYS.includes(s)) return `MT|${s}`;
  return regionCodes.has(s) ? s : null;
}

/**
 * Reads the target sheet: a header row of months (dates), then one row per region / MT channel with a value per
 * month. Totals (TOTAL MT, TOTAL REGION, NATIONAL) are ignored. Values below 1 million are taken as millions
 * (the sheet's first table); the first occurrence of each region × month wins. A long CSV
 * (period, region, value) is read as well.
 */
export function parseTargetSheet(grid: Cell[][], regionCodes: string[]): { targets: RegionTarget[]; errors: string[] } {
  const codes = new Set(regionCodes.map((c) => c.toUpperCase()));
  const out = new Map<string, RegionTarget>();
  const errors: string[] = [];

  const head = grid[0]?.map((c) => String(c ?? '').trim().toLowerCase()) ?? [];
  const [pi, ri, vi] = ['period', 'region', 'value'].map((h) => head.indexOf(h));
  if (pi >= 0 && ri >= 0 && vi >= 0) {
    grid.slice(1).forEach((r, n) => {
      const period = periodOfCell(r[pi]);
      const key = keyOf(String(r[ri] ?? ''), codes);
      const value = num(r[vi]);
      if (!period || !key || value === null) return void errors.push(`Baris ${n + 2}: period / region / value tidak valid`);
      out.set(`${period}|${key}`, { period, key, value });
    });
    return { targets: [...out.values()], errors: errors.slice(0, 20) };
  }

  let months: (string | null)[] = [];
  let block: { key: string; values: (number | null)[] }[] = [];
  const flush = () => {
    const max = Math.max(0, ...block.flatMap((b) => b.values.map((v) => Math.abs(v ?? 0))));
    const scale = max > 0 && max < 1e6 ? 1e6 : 1;
    for (const b of block) b.values.forEach((v, c) => {
      const period = months[c];
      if (!period || v === null) return;
      const id = `${period}|${b.key}`;
      if (!out.has(id)) out.set(id, { period, key: b.key, value: Math.round(v * scale) });
    });
    block = [];
  };
  for (const row of grid) {
    const periods = row.map(periodOfCell);
    if (periods.filter(Boolean).length >= 3) { flush(); months = periods; continue; }
    if (!months.length) continue;
    const label = row.map((c) => (typeof c === 'string' ? keyOf(c, codes) : null)).find(Boolean);
    if (label) block.push({ key: label, values: row.map((c, i) => (months[i] ? num(c) : null)) });
  }
  flush();
  if (!out.size) errors.push('Tidak ada target region / channel MT yang terbaca. Pastikan ada baris bulan (tanggal) dan baris region (mis. CENTRAL JAVA) atau channel MT (HABA, MMKA, MTKA).');
  return { targets: [...out.values()].sort((a, b) => a.period.localeCompare(b.period) || a.key.localeCompare(b.key)), errors };
}

/** Stores the region / channel targets (replacing the same period × key) and re-splits every period they cover. */
export function mergeRegionTargets(db: Database, incoming: RegionTarget[], catalog: DmaCatalog | null) {
  const map = new Map((db.regionTargets ?? []).map((t) => [`${t.period}|${t.key}`, t]));
  let replaced = 0;
  for (const t of incoming) {
    if (map.has(`${t.period}|${t.key}`)) replaced++;
    map.set(`${t.period}|${t.key}`, t);
  }
  db.regionTargets = [...map.values()].sort((a, b) => a.period.localeCompare(b.period) || a.key.localeCompare(b.key));
  allocateRegionTargets(db, catalog);
  return replaced;
}

/**
 * Salesman targets from the region / channel targets, for every period they cover: an MT channel goes to its area's
 * salesmen; a region is split over its branches by their 3-month DMA sales (equal when unknown), then equally within
 * a branch's team. Negative sheet values count as 0. Returns the region keys that have no salesman to carry them.
 */
export function allocateRegionTargets(db: Database, catalog: DmaCatalog | null): string[] {
  const list = db.regionTargets ?? [];
  if (!list.length) return [];
  const regionByCode = new Map(db.regions.map((r) => [r.code.toUpperCase(), r.id]));
  const weight = new Map((catalog?.areas ?? []).map((a) => [`A-${hash(a.key)}`, Math.max(0, a.net3m)]));
  const team = new Map<string, string[]>();
  for (const u of db.users) if (u.role === 'salesman' && u.areaId) team.set(u.areaId, [...(team.get(u.areaId) ?? []), u.id]);
  const mtAreaIds = new Set(MT_KEYS.map((k) => `A-${hash(`MT|${k}`)}`));
  const missing = new Set<string>();

  for (const period of new Set(list.map((t) => t.period))) {
    const next: Target[] = [];
    for (const t of list.filter((x) => x.period === period)) {
      const value = Math.max(0, t.value);
      let areas: string[];
      if (t.key.startsWith('MT|')) areas = [`A-${hash(t.key)}`].filter((id) => team.has(id));
      else {
        const regionId = regionByCode.get(t.key);
        areas = db.areas.filter((a) => a.regionId === regionId && !mtAreaIds.has(a.id) && team.has(a.id)).map((a) => a.id);
      }
      if (!areas.length) { if (value > 0) missing.add(t.key); continue; }
      const total = areas.reduce((s, id) => s + (weight.get(id) ?? 0), 0);
      for (const id of areas) {
        const share = total > 0 ? (weight.get(id) ?? 0) / total : 1 / areas.length;
        const sls = team.get(id)!;
        for (const sid of sls) next.push({ period, salesmanId: sid, value: Math.round((value * share) / sls.length) });
      }
    }
    db.targets = [...db.targets.filter((x) => x.period !== period), ...next];
  }
  return [...missing];
}

/** True when the sheet covers the month: its targets are real (no *). */
export const hasRegionTargets = (db: Database, period: string) => (db.regionTargets ?? []).some((t) => t.period === period);
