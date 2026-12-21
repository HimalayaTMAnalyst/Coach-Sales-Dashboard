'use client';

// Client runtime: command dispatch, offline-first queue (PRD "Offline-first untuk input"),
// toasts, inbox badge polling and local notifications that respect the user's quiet hours.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const OFFLINE_SAFE = new Set(['activity.log', 'coaching.feedback', 'coachingAction.progress', 'notification.read']);
const QUEUE_KEY = 'scm-offline-queue';

interface Queued { clientId: string; action: string; payload: Record<string, unknown>; at: string }
interface Runtime {
  run: (action: string, payload: Record<string, unknown>, opts?: { success?: string; refresh?: boolean }) => Promise<{ ok: boolean; result?: unknown; queued?: boolean; error?: string }>;
  toast: (message: string, error?: boolean) => void;
  online: boolean;
  queued: number;
  unread: number;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<Runtime | null>(null);
export function useRuntime() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('RuntimeProvider missing');
  return ctx;
}

function readQueue(): Queued[] {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]'); } catch { return []; }
}
function writeQueue(q: Queued[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}
function uuid() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}
function inQuiet(prefs?: { quietStart: string; quietEnd: string }) {
  if (!prefs) return false;
  const now = new Date();
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return prefs.quietStart > prefs.quietEnd ? hm >= prefs.quietStart || hm < prefs.quietEnd : hm >= prefs.quietStart && hm < prefs.quietEnd;
}

async function post(action: string, payload: Record<string, unknown>, clientId?: string) {
  const res = await fetch('/api/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload, clientId }) });
  const data = (await res.json().catch(() => ({}))) as { error?: string; result?: unknown };
  return { status: res.status, ...data };
}

export function RuntimeProvider({ children, initialUnread }: { children: React.ReactNode; initialUnread: number }) {
  const router = useRouter();
  const [toastState, setToast] = useState<{ msg: string; error: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [unread, setUnread] = useState(initialUnread);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const syncing = useRef(false);

  const toast = useCallback((msg: string, error = false) => {
    setToast({ msg, error });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const syncNow = useCallback(async () => {
    if (syncing.current) return;
    const q = readQueue();
    if (!q.length || !navigator.onLine) return;
    syncing.current = true;
    const left: Queued[] = [];
    let sent = 0;
    for (const item of q) {
      try {
        const r = await post(item.action, item.payload, item.clientId);
        if (r.status >= 500) left.push(item);
        else sent++; // 2xx or a permanent 4xx: drop from queue
      } catch {
        left.push(item);
      }
    }
    writeQueue(left);
    setQueued(left.length);
    syncing.current = false;
    if (sent) {
      toast(`${sent} input offline berhasil di-sync`);
      router.refresh();
    }
  }, [router, toast]);

  const run = useCallback<Runtime['run']>(async (action, payload, opts) => {
    const clientId = OFFLINE_SAFE.has(action) ? uuid() : undefined;
    const enqueue = () => {
      const q = [...readQueue(), { clientId: clientId!, action, payload, at: new Date().toISOString() }];
      writeQueue(q);
      setQueued(q.length);
      toast('Tidak ada sinyal — tersimpan di HP, akan di-sync otomatis');
      return { ok: true, queued: true };
    };
    if (!navigator.onLine && clientId) return enqueue();
    try {
      const r = await post(action, payload, clientId);
      if (r.status === 401) {
        window.location.assign('/login');
        return { ok: false, error: r.error };
      }
      if (r.status >= 400) {
        toast(r.error ?? 'Gagal menyimpan', true);
        return { ok: false, error: r.error };
      }
      if (opts?.success) toast(opts.success);
      if (opts?.refresh !== false) router.refresh();
      return { ok: true, result: r.result };
    } catch {
      if (clientId) return enqueue();
      toast('Koneksi terputus. Coba lagi saat online.', true);
      return { ok: false, error: 'offline' };
    }
  }, [router, toast]);

  useEffect(() => {
    setOnline(navigator.onLine);
    setQueued(readQueue().length);
    const up = () => { setOnline(true); void syncNow(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    void syncNow();
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [syncNow]);

  // Inbox badge + local notification (PWA). Real web push (VAPID) is a deployment concern.
  useEffect(() => {
    const seenKey = 'scm-notified';
    const poll = async () => {
      if (!navigator.onLine) return;
      try {
        const r = await fetch('/api/notifications', { cache: 'no-store' });
        if (!r.ok) return;
        const data = (await r.json()) as { unread: number; items: { id: string; title: string; body: string; href: string }[]; quiet?: { quietStart: string; quietEnd: string } };
        setUnread(data.unread);
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || inQuiet(data.quiet)) return;
        const seen = new Set<string>(JSON.parse(localStorage.getItem(seenKey) ?? '[]'));
        const fresh = data.items.filter((n) => !seen.has(n.id));
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
        for (const n of fresh.slice(0, 3)) {
          if (reg) await reg.showNotification(n.title, { body: n.body, icon: '/icon-192.png', data: { href: n.href }, tag: n.id });
          else new Notification(n.title, { body: n.body, icon: '/icon-192.png' });
        }
        fresh.forEach((n) => seen.add(n.id));
        localStorage.setItem(seenKey, JSON.stringify([...seen].slice(-300)));
      } catch { /* offline */ }
    };
    void poll();
    const id = setInterval(poll, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => setUnread(initialUnread), [initialUnread]);

  return <Ctx.Provider value={{ run, toast, online, queued, unread, syncNow }}>
    {children}
    {toastState && <div className={`toast ${toastState.error ? 'error' : ''}`} role="status">{toastState.msg}</div>}
  </Ctx.Provider>;
}

export function OfflineBanner() {
  const { online, queued, syncNow } = useRuntime();
  if (online && !queued) return null;
  return <div className="offline-banner" role="status">
    <span>{online ? `${queued} input menunggu sync` : `Offline — input tetap bisa diisi${queued ? ` (${queued} antre)` : ''}`}</span>
    {online && queued > 0 && <button className="link-btn" onClick={() => void syncNow()}>Sync sekarang</button>}
  </div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);
  return <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-head"><h3>{title}</h3><button className="icon-button" onClick={onClose} aria-label="Tutup">✕</button></div>
      {children}
    </div>
  </div>;
}
