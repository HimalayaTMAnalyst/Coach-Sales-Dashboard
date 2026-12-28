import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { dmaSettings } from '@/lib/dma.ts';
import { disconnectFabric, FabricAuthError, pollDeviceLogin, startDeviceLogin } from '@/lib/fabric-auth.ts';
import { mutateDb, audit } from '@/lib/store.ts';

export const dynamic = 'force-dynamic';

/**
 * Trade Marketing connects the DMA feed with their own Microsoft account (device-code login).
 * body.step: 'start' → user code to type at microsoft.com/devicelogin · 'poll' → pending/connected · 'disconnect'.
 * Responses never contain tokens.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user || !can.admin(user)) return NextResponse.json({ error: 'Hanya Trade Marketing.' }, { status: 403 });
  const { step } = (await request.json().catch(() => ({}))) as { step?: string };
  const tenantId = dmaSettings().tenantId || 'organizations';
  try {
    if (step === 'start') return NextResponse.json(await startDeviceLogin(tenantId, user.id));
    if (step === 'poll') {
      const result = await pollDeviceLogin(tenantId, user.id);
      if (result.status === 'connected') {
        await mutateDb((db) => audit(db, { userId: user.id, action: 'dma.connect', entity: 'fabric', entityId: 'delegated', detail: result.account ?? '' }));
      }
      return NextResponse.json(result);
    }
    if (step === 'disconnect') {
      await disconnectFabric();
      await mutateDb((db) => audit(db, { userId: user.id, action: 'dma.disconnect', entity: 'fabric', entityId: 'delegated', detail: '' }));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'step tidak dikenal' }, { status: 400 });
  } catch (error) {
    const message = error instanceof FabricAuthError ? error.message : 'Login Microsoft gagal.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
