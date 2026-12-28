import { currentUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { drillRows, kpiFor, nodeSalesmen, type Level } from '@/lib/analytics.ts';
import { STATUS_LABEL } from '@/lib/kpi.ts';
import { TEMPLATES, toCsv } from '@/lib/csv.ts';
import type { Channel } from '@/lib/types.ts';

// ST-07: CSV opens directly in Excel. PDF = browser print of the Sales page.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const template = url.searchParams.get('template');
  if (template === 'sales' || template === 'targets') {
    return new Response(toCsv([[...TEMPLATES[template]]]), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="template-${template}.csv"` },
    });
  }
  const user = await currentUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const db = await loadDb();
  const level = (url.searchParams.get('level') ?? 'national') as Level;
  const id = url.searchParams.get('id');
  const ch = url.searchParams.get('channel');
  const channel = ch === 'GT' || ch === 'MT' ? (ch as Channel) : null;
  const by = url.searchParams.get('by') === 'distributor' ? 'distributor' : 'salesman';
  const { rows } = drillRows(db, user, level, id, channel, by);
  const total = kpiFor(db, nodeSalesmen(db, user, level, id, channel));
  // * = placeholder data (same marking as the app); a footnote line explains it.
  const t = db.dummy?.targets !== false || db.master !== 'dma' ? '*' : '';
  const a = db.master !== 'dma' ? '*' : '';
  const header = ['Nama', `Target${t}`, `Actual MTD${db.master === 'dma' ? ' (DMA)' : ''}${a}`, `Achievement %${t}`, `Gap${t}`, `Run rate/hari${a}`, `Required run rate${t}`, `Projected %${t}`, `Status${t}`];
  const line = (name: string, k: typeof total) => [name, Math.round(k.target), Math.round(k.actual), k.achievementPct.toFixed(1), Math.round(k.gap), Math.round(k.runRate), Math.round(k.requiredRunRate), k.projectedPct.toFixed(1), STATUS_LABEL[k.status]];
  const csv = toCsv([[`Data s/d ${db.dataAsOf}`, `Channel ${channel ?? 'Semua'}`], header, ...rows.map((r) => line(r.name, r.kpi)), line('TOTAL', total), [t || a ? '* data dummy / contoh (target & turunannya; nama salesman)' : '']]);
  return new Response(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sales-tracking-${db.dataAsOf}.csv"` },
  });
}
