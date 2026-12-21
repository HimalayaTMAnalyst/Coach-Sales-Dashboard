'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Bell, BellRing, CalendarClock, Check, Clock, MessagesSquare, Newspaper, Star } from 'lucide-react';
import { useRuntime } from '@/components/runtime';

export interface InboxItem { id: string; type: string; typeLabel: string; title: string; body: string; href: string; dueDate?: string; unread: boolean; createdAt: string; snoozedUntil?: string }

const ICON: Record<string, typeof Bell> = { 'RA-01': Star, 'RA-02': Star, 'RA-03': CalendarClock, 'RA-04': AlertTriangle, 'RA-05': AlertTriangle, 'RA-06': MessagesSquare, 'RA-07': Newspaper };
const TONE: Record<string, string> = { 'RA-04': 'red', 'RA-05': 'red', 'RA-01': 'amber', 'RA-02': 'amber', 'RA-03': 'amber' };

function plusDays(base: string, n: number) {
  const d = new Date(`${base}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function InboxList({ items, today, showReadAll }: { items: InboxItem[]; today: string; showReadAll: boolean }) {
  const { run } = useRuntime();
  const router = useRouter();
  if (!items.length) return <p className="empty">Inbox kosong.</p>;
  return <>
    {showReadAll && <div className="form-actions" style={{ marginTop: 0, marginBottom: 8 }}><button className="btn sm" onClick={() => run('notification.readAll', {}, { success: 'Semua ditandai dibaca' })}><Check />Tandai semua dibaca</button></div>}
    <div className="list">{items.map((n) => {
      const Icon = ICON[n.type] ?? Bell;
      return <div key={n.id} className={`list-item ${n.unread ? 'unread' : ''}`}>
        <span className={`lead-icon ${TONE[n.type] ?? ''}`}><Icon size={16} /></span>
        <button style={{ all: 'unset', cursor: 'pointer', minWidth: 0 }} onClick={async () => { if (n.unread) void run('notification.read', { id: n.id }, { refresh: false }); router.push(n.href); }}>
          <div className="title">{n.title}</div>
          <div className="sub">{n.typeLabel}{n.dueDate ? ` · due ${n.dueDate.slice(5)}` : ''}{n.snoozedUntil ? ` · ditunda s/d ${n.snoozedUntil.slice(5)}` : ''} — {n.body}</div>
        </button>
        <div style={{ display: 'flex', gap: 6 }}>
          {n.unread && <button className="btn sm" aria-label="Tandai dibaca" onClick={() => run('notification.read', { id: n.id })}><Check /></button>}
          {!n.snoozedUntil && <button className="btn sm" aria-label="Snooze 1 hari" title="Snooze 1 hari" onClick={() => run('notification.snooze', { id: n.id, until: plusDays(today, 1) }, { success: 'Ditunda sampai besok' })}><Clock /></button>}
        </div>
      </div>;
    })}</div>
  </>;
}

export function QuietHours({ start, end }: { start: string; end: string }) {
  const { run, toast } = useRuntime();
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  // Read permission after mount: the server can't know it, so reading during render breaks hydration.
  const [perm, setPerm] = useState<string>('unsupported');
  useEffect(() => setPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission), []);
  return <div>
    <div className="form-row">
      <label className="field"><span>Jam tenang mulai</span><input type="time" value={s} onChange={(x) => setS(x.target.value)} /></label>
      <label className="field"><span>Sampai</span><input type="time" value={e} onChange={(x) => setE(x.target.value)} /></label>
    </div>
    <div className="form-actions">
      {perm !== 'granted' && perm !== 'unsupported' && <button className="btn" onClick={async () => { const p = await Notification.requestPermission(); setPerm(p); toast(p === 'granted' ? 'Notifikasi aktif di perangkat ini' : 'Izin notifikasi ditolak', p !== 'granted'); }}><BellRing />Aktifkan notifikasi</button>}
      {perm === 'granted' && <span className="status done"><BellRing />Notifikasi aktif</span>}
      <button className="btn primary" disabled={s === start && e === end} onClick={() => run('prefs.update', { quietStart: s, quietEnd: e }, { success: 'Jam tenang disimpan' })}>Simpan</button>
    </div>
  </div>;
}
