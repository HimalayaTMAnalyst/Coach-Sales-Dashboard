import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { resetDb } from '@/lib/store.ts';

export async function POST() {
  if ((await currentUser())?.role !== 'admin') return NextResponse.json({ error: 'Hanya Admin.' }, { status: 403 });
  await resetDb();
  return NextResponse.json({ ok: true });
}
