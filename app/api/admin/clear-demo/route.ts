import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { audit, mutateDb } from '@/lib/store.ts';

/**
 * Go-live: removes the demo to-dos, action plans, opportunities, prospects, coaching sessions and notifications so BRMs
 * start from an empty log. Master data (regions, areas, outlets, SKUs, salesmen, targets) and settings stay.
 */
export async function POST() {
  const me = await currentUser();
  if (!me || !can.admin(me)) return NextResponse.json({ error: 'Hanya Trade Marketing.' }, { status: 403 });
  const removed = await mutateDb((db) => {
    const n = db.activities.length + db.actionPlans.length + db.opportunities.length + db.sessions.length;
    db.activities = [];
    db.actionPlans = [];
    db.opportunities = [];
    db.sessions = [];
    db.coachingActions = [];
    db.notifications = [];
    db.outlets = db.outlets.filter((o) => o.status !== 'prospek' && !o.id.startsWith('P-'));
    db.dummy = { ...(db.dummy ?? { salesmen: true, targets: true, focusSkus: true, operational: true }), operational: false };
    audit(db, { userId: me.id, entity: 'system', entityId: 'demo', action: 'demo.clear', detail: `${n} data contoh dihapus` });
    return n;
  });
  return NextResponse.json({ ok: true, removed });
}
