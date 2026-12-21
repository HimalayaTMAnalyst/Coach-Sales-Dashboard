import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { today } from '@/lib/dates.ts';

// Polled by the client shell for the Inbox badge and local (PWA) notifications.
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ unread: 0, items: [] }, { status: 401 });
  const t = today();
  const items = (await loadDb()).notifications
    .filter((n) => n.userId === user.id && !n.readAt && (!n.snoozedUntil || n.snoozedUntil <= t))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ unread: items.length, items: items.slice(0, 5).map(({ id, title, body, href }) => ({ id, title, body, href })), quiet: user.prefs });
}
