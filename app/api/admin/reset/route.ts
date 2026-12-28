import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { resetDb } from '@/lib/store.ts';

export async function POST() {
  const me = await currentUser();
  if (!me || !can.admin(me)) return NextResponse.json({ error: 'Hanya Trade Marketing.' }, { status: 403 });
  await resetDb();
  return NextResponse.json({ ok: true });
}
