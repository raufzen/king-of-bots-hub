/* KING OF BOTS - offline cache. Network first, so visitors always get the newest files when online. API calls are never cached. */
const V = 'kob-v2';
const CORE = ['/', '/pair', '/commands', '/docs', '/support', '/assets/site.css', '/assets/site.js', '/assets/pair.js', '/assets/enhance.css', '/assets/enhance.js', '/assets/enhance2.css', '/assets/enhance2.js', '/assets/enhance3.css', '/assets/enhance3.js', '/assets/commands-data.js', '/site-config.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/sw.js') return;
  e.respondWith(
    fetch(r).then(res => {
      if (res && res.ok && res.type === 'basic') { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || (r.mode === 'navigate' ? caches.match('/') : undefined) || Response.error()))
  );
});
