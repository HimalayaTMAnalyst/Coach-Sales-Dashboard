import { NextResponse } from 'next/server';
import { loadDb } from '@/lib/store.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = await loadDb();
    return NextResponse.json({ ok: true, dataAsOf: db.dataAsOf });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error) }, { status: 503 });
  }
}
