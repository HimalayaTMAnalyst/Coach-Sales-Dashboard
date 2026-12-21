// Service worker: app-shell caching for weak 3G/4G and offline viewing.
// Pages: network-first (fresh data), fall back to last cached copy. Static assets: cache-first.
const CACHE = 'himalaya-coach-v1';
const SHELL = ['/', '/sales', '/activity', '/coaching', '/inbox', '/himalaya-logo.png', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/static/') || /\.(png|svg|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    })));
    return;
  }
  if (req.mode === 'navigate' || req.headers.get('RSC')) {
    event.respondWith(fetch(req).then((res) => {
      if (res.ok && req.mode === 'navigate') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('/'))));
  }
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.href) || '/inbox';
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((wins) => {
    const win = wins.find((w) => 'focus' in w);
    if (win) { win.navigate(href); return win.focus(); }
    return self.clients.openWindow(href);
  }));
});
