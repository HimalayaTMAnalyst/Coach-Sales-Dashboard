// Where a DMA row lands in our structure — the same rule as the Himalaya Sales Dashboard's DMA summary
// (app/lib/dma-summary.ts summaryPlacement): modern-trade key-account channels form the "MT" section, which is our
// Pusat (Key Account) region with one area per channel; every other row belongs to its DMA region, area = branch.
// Pure, shared by the sync (facts), the catalog (master data) and the DMA panel.
import type { Channel } from './types.ts';

/** Region code of the Pusat (Key Account) BRM; DMA has no such region, it is the MT section. */
export const KEY_ACCOUNT_REGION = 'PUSAT';

export const MT_AREAS: Record<string, string> = {
  MMKA: 'MMKA (Alfamart · Indomaret)',
  HABA: 'HABA (Guardian · Watsons)',
  MTKA: 'MTKA (Alfamidi · Superindo)',
};

export interface Placement { regionCode: string; areaKey: string; areaName: string; channel: Channel }

const clean = (v: string | undefined | null) => String(v ?? '').trim();

export function placement(region: string, channel: string, branch: string): Placement {
  const ch = clean(channel).toUpperCase();
  if (MT_AREAS[ch]) return { regionCode: KEY_ACCOUNT_REGION, areaKey: `MT|${ch}`, areaName: MT_AREAS[ch], channel: 'MT' };
  const regionCode = clean(region).toUpperCase() || 'UNMAPPED';
  const b = clean(branch).toUpperCase() || 'UNMAPPED';
  return { regionCode, areaKey: `${regionCode}|${b}`, areaName: titleCase(b), channel: 'GT' };
}

export function titleCase(value: string) {
  return value.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bPt\b/g, 'PT').replace(/\bCv\b/g, 'CV');
}

/** FNV-1a 32-bit, hex — stable ids from DMA names (no customer / product codes since Nov 2026). */
export function hash(value: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const areaId = (areaKey: string) => `A-${hash(areaKey)}`;
export const outletId = (areaKey: string, customer: string) => `O-${hash(`${areaKey}|${clean(customer).toUpperCase()}`)}`;
export const skuId = (product: string) => `S-${hash(clean(product).toUpperCase())}`;
export const OTHER_SKU = 'S-OTHER';
