const CACHE_NAME = 'monthly-reads-shell-v1';
const scope = new URL(self.registration.scope);
const entry = new URL('index.html', scope);
const localAsset = /^(?:styles\.css|manifest\.webmanifest|js\/[\w-]+\.js|assets\/[\w-]+\.(?:jpg|png|ico))(?:\?v=[\w-]+)?$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch(entry, { cache: 'no-store' });
    if (!response.ok || response.redirected) throw new Error('Monthly Reads page unavailable');
    const html = await response.clone().text();
    const assets = [...new Set(
      Array.from(html.matchAll(/(?:href|src|data-template-src|data-decoder-src)="([^"]+)"/g), ([, path]) => path)
        .filter((path) => localAsset.test(path))
    )];
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(assets.map((path) => new Request(new URL(path, scope), { cache: 'reload' })));
    await cache.put(entry, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('monthly-reads-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin
    || !url.pathname.startsWith(scope.pathname)) return;

  const path = url.pathname.slice(scope.pathname.length);
  const navigation = request.mode === 'navigate' && (path === '' || path === 'index.html');
  const asset = localAsset.test(path + url.search);
  if (!navigation && !asset) return;
  // Version probes must never report a cached page as the current release.
  if (!navigation && url.searchParams.has('nocache')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const key = navigation ? entry : request;
    let response;
    try {
      response = await fetch(request, { cache: 'no-store' });
      if (response.ok && !response.redirected) {
        await cache.put(key, response.clone()).catch(() => {});
        return response;
      }
      if (response.status < 500) return response;
    } catch {
      // Use the last successful response when offline.
    }
    return (await cache.match(key)) || response || Response.error();
  })());
});
