import Image from 'next/image';
import Link from 'next/link';
import { LogOut, LayoutDashboard, Settings2, User as UserIcon } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can, ROLE_LABEL } from '@/lib/permissions.ts';
import { buildQuickLog } from '@/lib/view.ts';
import { diffDays, fmtDate, periodOf, today } from '@/lib/dates.ts';
import { elapsedWorkingDays, workingDays } from '@/lib/kpi.ts';
import { RuntimeProvider, OfflineBanner } from '@/components/runtime';
import { BottomNav, Fab, PageTitle, SidebarNav, UnreadBell } from '@/components/nav';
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
  const quick = buildQuickLog(db, user, t);
  const region = db.regions.find((r) => r.id === user.regionId);
  const scopeLabel = user.role === 'tm' ? 'Nasional · semua region' : region ? `Region ${region.name}` : '—';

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
            <span><span className="status-dot" />{db.master === 'dma' ? 'Data DMA' : 'Data sales (demo)'} s/d <b>{fmtDate(db.dataAsOf)}</b> (H-{Math.max(diffDays(db.dataAsOf, t), 0)})</span>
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
