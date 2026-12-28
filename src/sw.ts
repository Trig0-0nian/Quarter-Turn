/// <reference lib="webworker" />
/**
 * Offline copy. Files with a hash in their name never change, so they are kept.
 * The page itself is fetched fresh when there is a network, and from the copy
 * when there is not.
 */
const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `quarter-turn-${__BUILD_ID__}`;
const FILES: string[] = __PRECACHE__;

sw.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(['./', ...FILES]))
      .then(() => sw.skipWaiting()),
  );
});
sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('quarter-turn-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});
sw.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== sw.location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          void caches.open(CACHE).then((c) => c.put('./', copy));
          return r;
        })
        .catch(async () => (await caches.match('./')) ?? Response.error()),
    );
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request)));
});
