import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { audit, mutateDb, newId, savePhoto } from '@/lib/store.ts';
import { ActionError, handleAction } from '@/lib/actions.ts';

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Sesi berakhir, silakan login ulang.' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { action?: string; payload?: Record<string, unknown>; clientId?: string } | null;
  if (!body?.action) return NextResponse.json({ error: 'Request tidak valid.' }, { status: 400 });
  try {
    const photo = body.payload?.photo;
    if (typeof photo === 'string' && photo.startsWith('data:image/') && photo.length < 400_000) {
      // Keyed by clientId so an offline replay overwrites instead of duplicating.
      const id = (body.clientId ?? newId('PH')).replace(/[^\w-]/g, '').slice(0, 64) || newId('PH');
      body.payload!.photo = await savePhoto(photo, id);
    }
    const result = await mutateDb((db) => {
      // Offline replays carry a clientId — apply each one exactly once.
      if (body.clientId) {
        if (db.processedClientIds.includes(body.clientId)) return { duplicate: true };
        db.processedClientIds.push(body.clientId);
        if (db.processedClientIds.length > 2000) db.processedClientIds.splice(0, 500);
      }
      const now = new Date().toISOString();
      const me = db.users.find((u) => u.id === user.id) ?? user;
      return handleAction(
        { db, user: me, now, newId, audit: (entity, entityId, action, detail) => audit(db, { userId: me.id, entity, entityId, action, detail }) },
        body.action!,
        body.payload ?? {},
      );
    });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    if (error instanceof ActionError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ error: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}
