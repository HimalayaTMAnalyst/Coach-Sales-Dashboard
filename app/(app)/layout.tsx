import Image from 'next/image';
import Link from 'next/link';
import { LogOut, LayoutDashboard, Settings2, User as UserIcon } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can, ROLE_LABEL, scopeSalesmen, scopeUserIds } from '@/lib/permissions.ts';
import { addDays, fmtDate, periodOf, today } from '@/lib/dates.ts';
import { elapsedWorkingDays, workingDays } from '@/lib/kpi.ts';
import { RuntimeProvider, OfflineBanner } from '@/components/runtime';
import { BottomNav, Fab, PageTitle, SidebarNav, UnreadBell } from '@/components/nav';
import type { QuickLogData } from '@/components/quick-log';
import { initials } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const db = await loadDb();
  const t = today();
  const period = periodOf(db.dataAsOf);
  const d = elapsedWorkingDays(period, db.dataAsOf, db.calendar);
  const D = workingDays(period, db.calendar).length;
  const unread = db.notifications.filter((n) => n.userId === user.id && !n.readAt && (!n.snoozedUntil || n.snoozedUntil <= t)).length;
  const team = scopeUserIds(db, user);
  const salesmen = scopeSalesmen(db, user);
  const name = (id: string) => db.users.find((u) => u.id === id)?.name.split(' ')[0];

  const quick: QuickLogData = {
    canLog: can.quickLog(user),
    canAdhoc: can.createActivity(user),
    canCoach: can.createCoaching(user),
    todos: db.activities
      .filter((a) => a.status === 'planned' && a.dueDate <= addDays(t, 1) && a.dueDate >= addDays(t, -7) && (a.assigneeId === user.id || (can.createActivity(user) && team.has(a.assigneeId))))
      .sort((a, b) => (a.assigneeId === user.id ? -1 : 0) - (b.assigneeId === user.id ? -1 : 0) || b.dueDate.localeCompare(a.dueDate))
      .slice(0, 40)
      .map((a) => ({ id: a.id, title: a.title, dueDate: a.dueDate, type: a.type, assignee: a.assigneeId === user.id ? undefined : name(a.assigneeId) })),
    outlets: can.createActivity(user) ? db.outlets.filter((o) => salesmen.has(o.salesmanId)).map((o) => ({ id: o.id, name: `${o.name}${o.isTop ? ' ★' : ''}` })) : [],
    distributors: can.createActivity(user) ? db.distributors.filter((x) => db.outlets.some((o) => o.distributorId === x.id && salesmen.has(o.salesmanId))).map((x) => ({ id: x.id, name: x.name })) : [],
  };

  const scopeLabel =
    user.role === 'salesman' ? 'Data pribadi'
    : user.role === 'supervisor' ? `Tim ${user.channel} · ${db.areas.find((a) => a.id === user.areaId)?.name}`
    : user.role === 'asm' ? `Area ${db.areas.find((a) => a.id === user.areaId)?.name}`
    : user.role === 'rsm' ? db.regions.find((r) => r.id === user.regionId)?.name
    : 'Nasional';

  return (
    <RuntimeProvider initialUnread={unread}>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="brand-lockup">
            <Link href="/" aria-label="Beranda"><Image src="/himalaya-logo.png" alt="Himalaya Wellness" width={152} height={54} priority /></Link>
            <span>Sales Activity & Coaching</span>
          </div>
          <SidebarNav showDashboard={can.viewDashboard(user)} showAdmin={can.admin(user)} />
          <div className="sidebar-status"><span className="status-dot" /><div><strong>{ROLE_LABEL[user.role]}</strong><small>{scopeLabel}</small></div></div>
        </aside>
        <main className="workspace">
          <header className="topbar">
            <Link href="/" aria-label="Beranda" className="mobile-brand-link"><Image className="mobile-brand" src="/himalaya-logo.png" alt="Himalaya" width={92} height={33} /></Link>
            <PageTitle />
            <div className="top-actions">
              <UnreadBell />
              <details className="account-menu">
                <summary className="account-pill" aria-label="Menu akun">
                  <span className="avatar">{initials(user.name)}</span>
                  <span><strong>{user.name}</strong><small>{ROLE_LABEL[user.role]}</small></span>
                </summary>
                <div className="menu">
                  <div className="who"><strong>{user.name}</strong><small>{ROLE_LABEL[user.role]} · {scopeLabel}</small></div>
                  {can.viewDashboard(user) && <Link href="/dashboard"><LayoutDashboard size={16} />Management dashboard</Link>}
                  {can.admin(user) && <Link href="/admin"><Settings2 size={16} />Admin & master data</Link>}
                  <Link href="/inbox#settings"><UserIcon size={16} />Jam tenang notifikasi</Link>
                  <form action="/api/auth/logout" method="post"><button><LogOut size={16} />Keluar</button></form>
                </div>
              </details>
            </div>
          </header>
          <div className="freshness-banner">
            <span><span className="status-dot" />Data sales s/d <b>{fmtDate(db.dataAsOf)}</b> (H-1)</span>
            <span>Hari kerja ke-{d} dari {D}</span>
          </div>
          <OfflineBanner />
          {children}
        </main>
      </div>
      <Fab data={quick} />
      <BottomNav />
    </RuntimeProvider>
  );
}
