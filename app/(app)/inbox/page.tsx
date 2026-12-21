import Link from 'next/link';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { today } from '@/lib/dates.ts';
import { Panel } from '@/components/ui';
import { InboxList, QuietHours, type InboxItem } from './inbox-client';

type SP = Promise<Record<string, string | string[] | undefined>>;
const TYPE_LABEL: Record<string, string> = {
  'RA-01': 'TOP outlet', 'RA-02': 'Focus SKU', 'RA-03': 'Due date', 'RA-04': 'Overdue', 'RA-05': 'Early warning', 'RA-06': 'Coaching', 'RA-07': 'Weekly digest',
};

export default async function InboxPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const db = await loadDb();
  const sp = await searchParams;
  const t = today();
  const filter = sp.f === 'all' ? 'all' : sp.f === 'snoozed' ? 'snoozed' : 'unread';
  const mine = db.notifications.filter((n) => n.userId === user.id);
  const isSnoozed = (n: (typeof mine)[number]) => Boolean(n.snoozedUntil && n.snoozedUntil > t);
  const list = mine
    .filter((n) => (filter === 'all' ? true : filter === 'snoozed' ? isSnoozed(n) : !n.readAt && !isSnoozed(n)))
    // PRD: urut berdasarkan due date (items without due date after, newest first)
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.createdAt.localeCompare(a.createdAt));
  const items: InboxItem[] = list.map((n) => ({ id: n.id, type: n.type, typeLabel: TYPE_LABEL[n.type] ?? n.type, title: n.title, body: n.body, href: n.href, dueDate: n.dueDate, unread: !n.readAt, createdAt: n.createdAt, snoozedUntil: isSnoozed(n) ? n.snoozedUntil : undefined }));
  const count = (f: string) => mine.filter((n) => (f === 'unread' ? !n.readAt && !isSnoozed(n) : f === 'snoozed' ? isSnoozed(n) : true)).length;
  return <div className="page">
    <div className="hero-row"><div><p className="section-kicker">Reminder & alerts</p><h2>Inbox</h2></div></div>
    <nav className="tabs">
      {[['unread', 'Belum dibaca'], ['snoozed', 'Ditunda'], ['all', 'Semua']].map(([k, l]) => <Link key={k} href={`/inbox?f=${k}`} className={filter === k ? 'active' : ''}>{l}<span className="count">{count(k)}</span></Link>)}
    </nav>
    <div className="grid-2" style={{ marginTop: 0 }}>
      <Panel><InboxList items={items} today={t} showReadAll={filter === 'unread' && items.length > 0} /></Panel>
      <div id="settings"><Panel title="Notifikasi" sub="Push notification (PWA) & jam tenang">
        <QuietHours start={user.prefs?.quietStart ?? '20:00'} end={user.prefs?.quietEnd ?? '07:00'} />
        <p className="panel-note">Alert dihitung otomatis setiap hari kerja: TOP outlet belum order (mulai tgl {db.settings.topOutletAlertDay}), focus SKU, H-2/H-1 due date, overdue + eskalasi setelah {db.settings.escalationDays} hari, early warning setelah hari kerja ke-{db.settings.earlyWarningWorkday}, feedback coaching, dan weekly digest Senin pagi.</p>
      </Panel></div>
    </div>
  </div>;
}
