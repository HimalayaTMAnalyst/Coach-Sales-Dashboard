import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { syncDma } from '@/lib/dma.ts';

export const maxDuration = 60;

/** Admin (Trade Marketing) "Sync DMA sekarang". The daily cron calls the same sync via /api/jobs/run. */
export async function POST() {
  const user = await currentUser();
  if (!user || !can.admin(user)) return NextResponse.json({ error: 'Hanya Trade Marketing.' }, { status: 403 });
  const store = await syncDma();
  return NextResponse.json(
    { ok: !!store.ok, maxDate: store.snapshot?.maxDate ?? null, daily: store.snapshot?.daily.length ?? 0, monthly: store.snapshot?.monthly.length ?? 0, profile: store.snapshot?.profile, error: store.error },
    { status: store.ok ? 200 : 502 },
  );
}
