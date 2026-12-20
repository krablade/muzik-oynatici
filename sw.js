/* VexPlayer — çevrimdışı service worker
 * Uygulama kabuğunu (html, manifest, ikon) önbelleğe alır.
 * Şarkılar IndexedDB'de durur; onlara dokunmaz.
 * Sürümü değiştirince eski önbellek kendiliğinden temizlenir.
 */
const VERSION = 'v2';
const CACHE = 'muzik-' + VERSION;

const APP_SHELL = [
  './',
  './mp3-oynatici.html',
  './manifest.json',
  './icon.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Tek bir dosya bile eksikse install tümden çökmesin.
    await Promise.all(APP_SHELL.map(u =>
      c.add(new Request(u, { cache: 'reload' })).catch(() => {})
    ));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => {
      if (k.startsWith('muzik-') && k !== CACHE) return caches.delete(k);
    }));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.enable(); } catch (_) {}
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const SHELL_RE = /\.(?:html|json|png|jpe?g|svg|webmanifest)$/i;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Sayfa gezinmesi: önce ağ, olmazsa önbellekten html.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const pre = await e.preloadResponse;
        const net = pre || await fetch(req);
        const c = await caches.open(CACHE);
        c.put('./mp3-oynatici.html', net.clone());
        return net;
      } catch (_) {
        const c = await caches.open(CACHE);
        return (await c.match(req)) ||
               (await c.match('./mp3-oynatici.html')) ||
               (await c.match('./')) ||
               new Response('Çevrimdışı ve önbellekte kopya yok.', {
                 status: 503,
                 headers: { 'Content-Type': 'text/plain; charset=utf-8' },
               });
      }
    })());
    return;
  }

  // Kabuk dosyaları: önce önbellek, sonra ağ.
  if (SHELL_RE.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) {
        fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); }).catch(() => {});
        return hit;
      }
      try {
        const net = await fetch(req);
        if (net && net.ok) c.put(req, net.clone());
        return net;
      } catch (_) {
        return new Response('', { status: 504 });
      }
    })());
  }
  // Diğer istekler (varsa) tarayıcının normal davranışına bırakılır.
});
