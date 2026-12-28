import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { mutateDb } from '@/lib/store.ts';
import { runAlerts } from '@/lib/alerts.ts';
import { today } from '@/lib/dates.ts';
import { dmaConfigured, syncDma } from '@/lib/dma.ts';

export const maxDuration = 60;

// Daily cron (e.g. 06:00 WIB, after the H-1 sales file lands): recompute alerts.
// Authorize with header `x-cron-secret: $CRON_SECRET`, or as a logged-in admin.
// Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET` (schedule in vercel.json).
export async function GET(request: Request) {
  return POST(request);
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const viaCron = !!secret && (request.headers.get('x-cron-secret') === secret || request.headers.get('authorization') === `Bearer ${secret}`);
  const me = viaCron ? null : await currentUser();
  if (!viaCron && !(me && can.admin(me))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // DMA (Fabric) first, so the day's numbers are fresh; a failure is recorded and doesn't block the alerts.
  const dma = (await dmaConfigured()) ? await syncDma() : null;
  const created = await mutateDb((db) => {
    const n = runAlerts(db, today());
    db.lastAlertRun = today();
    return n;
  });
  return NextResponse.json({ ok: true, created, dma: dma ? { ok: dma.ok, maxDate: dma.snapshot?.maxDate ?? null, error: dma.error } : 'not-configured' });
}
