import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { mutateDb } from '@/lib/store.ts';
import { runAlerts } from '@/lib/alerts.ts';
import { today } from '@/lib/dates.ts';

// Daily cron (e.g. 06:00 WIB, after the H-1 sales file lands): recompute alerts.
// Authorize with header `x-cron-secret: $CRON_SECRET`, or as a logged-in admin.
// Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET` (schedule in vercel.json).
export async function GET(request: Request) {
  return POST(request);
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const viaCron = !!secret && (request.headers.get('x-cron-secret') === secret || request.headers.get('authorization') === `Bearer ${secret}`);
  if (!viaCron && (await currentUser())?.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const created = await mutateDb((db) => {
    const n = runAlerts(db, today());
    db.lastAlertRun = today();
    return n;
  });
  return NextResponse.json({ ok: true, created });
}
