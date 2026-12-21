'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { BarChart3, Bell, ClipboardList, Home, LayoutDashboard, MessagesSquare, Plus, Settings2, Zap, NotebookPen } from 'lucide-react';
import { useRuntime } from './runtime';
import { QuickLogSheet, type QuickLogData } from './quick-log';

const MAIN = [
  { href: '/', label: 'Hari ini', short: 'Home', icon: Home },
  { href: '/sales', label: 'Sales tracking', short: 'Sales', icon: BarChart3 },
  { href: '/activity', label: 'Go-to-Market activity', short: 'Activity', icon: ClipboardList },
  { href: '/coaching', label: 'Sales coaching', short: 'Coaching', icon: MessagesSquare },
  { href: '/inbox', label: 'Reminder & alert', short: 'Inbox', icon: Bell },
];

function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path.startsWith(href);
}

export function SidebarNav({ showDashboard, showAdmin }: { showDashboard: boolean; showAdmin: boolean }) {
  const path = usePathname();
  const { unread } = useRuntime();
  return <nav aria-label="Navigasi utama">
    <p className="nav-label">Monitoring</p>
    {MAIN.map(({ href, label, icon: Icon }) => (
      <Link key={href} className={`nav-item ${isActive(path, href) ? 'active' : ''}`} href={href} aria-current={isActive(path, href) ? 'page' : undefined}>
        <Icon size={16} strokeWidth={1.8} /><span>{label}</span>{href === '/inbox' && unread > 0 && <b>{unread}</b>}
      </Link>
    ))}
    {(showDashboard || showAdmin) && <p className="nav-label second">Management</p>}
    {showDashboard && <Link className={`nav-item ${isActive(path, '/dashboard') ? 'active' : ''}`} href="/dashboard"><LayoutDashboard size={16} strokeWidth={1.8} /><span>Management dashboard</span></Link>}
    {showAdmin && <Link className={`nav-item ${isActive(path, '/admin') ? 'active' : ''}`} href="/admin"><Settings2 size={16} strokeWidth={1.8} /><span>Admin & master data</span></Link>}
  </nav>;
}

export function PageTitle() {
  const path = usePathname();
  const title =
    path.startsWith('/dashboard') ? 'Management dashboard'
    : path.startsWith('/admin') ? 'Admin & master data'
    : MAIN.find((m) => m.href !== '/' && path.startsWith(m.href))?.label ?? 'Hari ini';
  return <h1>{title}</h1>;
}

export function BottomNav() {
  const path = usePathname();
  const { unread } = useRuntime();
  return <nav className="bottom-nav" aria-label="Navigasi bawah">
    {MAIN.map(({ href, short, icon: Icon }) => (
      <Link key={href} href={href} className={isActive(path, href) ? 'active' : ''} aria-current={isActive(path, href) ? 'page' : undefined}>
        <Icon size={20} strokeWidth={isActive(path, href) ? 2.2 : 1.8} />
        {short}
        {href === '/inbox' && unread > 0 && <span className="dot-count">{unread > 99 ? '99+' : unread}</span>}
      </Link>
    ))}
  </nav>;
}

export function UnreadBell() {
  const { unread } = useRuntime();
  return <Link className="icon-button" href="/inbox" aria-label={`Inbox, ${unread} belum dibaca`}>
    <Bell size={16} />{unread > 0 && <span className="dot-count">{unread > 99 ? '99+' : unread}</span>}
  </Link>;
}

/** Floating "+" — quick log activity or quick coaching note, 1 tap from every screen. */
export function Fab({ data }: { data: QuickLogData }) {
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  if (!data.canLog && !data.canCoach) return null;
  return <>
    {menu && <div className="fab-menu" role="menu">
      {data.canLog && <button role="menuitem" onClick={() => { setMenu(false); setSheet(true); }}><Zap size={18} />Quick log aktivitas</button>}
      {data.canCoach && <Link role="menuitem" href="/coaching/new" onClick={() => setMenu(false)}><NotebookPen size={18} />Quick coaching note</Link>}
    </div>}
    <button className="fab no-print" aria-label="Tambah cepat" aria-expanded={menu} onClick={() => (data.canCoach ? setMenu((m) => !m) : setSheet(true))}>
      <Plus size={26} style={{ transform: menu ? 'rotate(45deg)' : undefined, transition: 'transform .15s' }} />
    </button>
    {sheet && <QuickLogSheet data={data} onClose={() => setSheet(false)} />}
  </>;
}
