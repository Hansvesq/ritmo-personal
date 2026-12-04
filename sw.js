const scope = self.registration.scope;
const cachePrefix = 'ritmo-shell-' + new URL(scope).pathname + ':';
const cacheName = cachePrefix + 'v1';
const shell = [
  'index.html', 'app.js', 'style.css', 'track.svg', 'plan.js', 'health.js',
  'fitbit.js', 'manifest.webmanifest', 'favicon.svg', 'icon-180.png',
  'icon-192.png', 'icon-512.png'
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    shell.map(url => new Request(url, {cache: 'reload'}))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isStart = request.mode === 'navigate' &&
    (url.pathname === new URL(scope).pathname || url.pathname === new URL(shell[0]).pathname);
  if (!isStart && !shell.includes(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cacheKey = isStart ? shell[0] : url.href;
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected) {
        await cache.put(cacheKey, response.clone());
      }
      return response;
    } catch (error) {
      const saved = await cache.match(cacheKey);
      if (saved) return saved;
      throw error;
    }
  })());
});
