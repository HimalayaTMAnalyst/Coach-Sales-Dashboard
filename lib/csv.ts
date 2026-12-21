// MVP integration: daily Excel/CSV upload by Admin (PRD "Integrasi — Fase MVP").
import type { Database } from './types.ts';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  const delim = (src.split('\n')[0].match(/;/g)?.length ?? 0) > (src.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim()));
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim()));
  return rows;
}

export function toCsv(rows: (string | number)[][]): string {
  return '﻿' + rows.map((r) => r.map((c) => {
    const s = String(c);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
}

/** Accepts 1000000, 1.000.000 (id-ID), 1,000,000 (en-US), 1.000.000,50 and "Rp 1.000". */
export function parseAmount(raw: string): number {
  let v = raw.replace(/[^\d.,-]/g, '');
  const lastDot = v.lastIndexOf('.');
  const lastComma = v.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    v = lastComma > lastDot ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(v)) {
    v = v.replace(/[.,]/g, '');
  } else {
    v = v.replace(',', '.');
  }
  return v ? Number(v) : NaN;
}

export const TEMPLATES = {
  sales: ['date', 'outlet_code', 'sku_code', 'qty', 'value'],
  targets: ['period', 'salesman_username', 'value'],
} as const;

export interface ImportResult { imported: number; replaced: number; errors: string[]; dataAsOf?: string }

/** Sales upload replaces every row for the dates present in the file (idempotent re-upload). */
export function importSales(db: Database, rows: string[][]): ImportResult {
  const [head, ...body] = rows;
  const idx = TEMPLATES.sales.map((h) => head?.map((x) => x.toLowerCase()).indexOf(h) ?? -1);
  if (idx.some((i) => i < 0)) return { imported: 0, replaced: 0, errors: [`Header wajib: ${TEMPLATES.sales.join(', ')}`] };
  const outlet = new Map(db.outlets.map((o) => [o.code.toUpperCase(), o.id]));
  const sku = new Map(db.skus.map((s) => [s.code.toUpperCase(), s.id]));
  const errors: string[] = [];
  const parsed: Database['sales'] = [];
  body.forEach((r, n) => {
    const [d, oc, sc, q, v] = idx.map((i) => r[i] ?? '');
    const line = n + 2;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return void errors.push(`Baris ${line}: tanggal "${d}" harus YYYY-MM-DD`);
    const outletId = outlet.get(oc.toUpperCase());
    const skuId = sku.get(sc.toUpperCase());
    if (!outletId) return void errors.push(`Baris ${line}: outlet "${oc}" tidak dikenal`);
    if (!skuId) return void errors.push(`Baris ${line}: SKU "${sc}" tidak dikenal`);
    const value = parseAmount(v);
    if (!Number.isFinite(value)) return void errors.push(`Baris ${line}: value tidak valid`);
    parsed.push({ date: d, outletId, skuId, qty: Number(q) || 0, value });
  });
  if (errors.length > 20) errors.splice(20, errors.length - 20, '…');
  if (!parsed.length) return { imported: 0, replaced: 0, errors: errors.length ? errors : ['File kosong'] };
  const dates = new Set(parsed.map((s) => s.date));
  const before = db.sales.length;
  db.sales = db.sales.filter((s) => !dates.has(s.date));
  const replaced = before - db.sales.length;
  db.sales.push(...parsed);
  const maxDate = [...dates].sort().at(-1)!;
  if (maxDate > db.dataAsOf) db.dataAsOf = maxDate;
  return { imported: parsed.length, replaced, errors, dataAsOf: db.dataAsOf };
}

export function importTargets(db: Database, rows: string[][]): ImportResult {
  const [head, ...body] = rows;
  const idx = TEMPLATES.targets.map((h) => head?.map((x) => x.toLowerCase()).indexOf(h) ?? -1);
  if (idx.some((i) => i < 0)) return { imported: 0, replaced: 0, errors: [`Header wajib: ${TEMPLATES.targets.join(', ')}`] };
  const users = new Map(db.users.filter((u) => u.role === 'salesman').map((u) => [u.username.toLowerCase(), u.id]));
  const errors: string[] = [];
  let imported = 0;
  let replaced = 0;
  body.forEach((r, n) => {
    const [period, username, v] = idx.map((i) => r[i] ?? '');
    const line = n + 2;
    if (!/^\d{4}-\d{2}$/.test(period)) return void errors.push(`Baris ${line}: period "${period}" harus YYYY-MM`);
    const salesmanId = users.get(username.toLowerCase());
    if (!salesmanId) return void errors.push(`Baris ${line}: salesman "${username}" tidak dikenal`);
    const value = parseAmount(v);
    if (!Number.isFinite(value) || value < 0) return void errors.push(`Baris ${line}: value tidak valid`);
    const existing = db.targets.find((t) => t.period === period && t.salesmanId === salesmanId);
    if (existing) { existing.value = value; replaced++; }
    else db.targets.push({ period, salesmanId, value });
    imported++;
  });
  return { imported, replaced, errors: errors.slice(0, 20) };
}
