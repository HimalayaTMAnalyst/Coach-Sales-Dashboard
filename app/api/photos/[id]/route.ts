import { currentUser } from '@/lib/auth.ts';
import { loadPhoto } from '@/lib/store.ts';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response('Unauthorized', { status: 401 });
  const { id } = await params;
  const dataUrl = /^[\w-]{1,64}$/.test(id) ? await loadPhoto(id) : null;
  const m = dataUrl?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(m[2], 'base64'), {
    headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
}
