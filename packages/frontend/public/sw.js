// The Expo web app's service worker, retired. Until the Bloom app took inbo.sh, the Expo app registered `/sw.js` (main's
// `utils/registerServiceWorker.ts`): an offline cache of the page and its bundles (`inbox-v3`), served stale-while-revalidate,
// and a Web Push handler that no Oxy service ever sent to. The Bloom app registers no worker (it has no Web Push key), but a
// browser keeps a registered worker until a newer script at the same address replaces it: a 404 here would leave the old one
// serving its cached bundles. So the browser's own update check finds this script, which takes over at once, deletes every
// cache of the origin, unregisters itself and reloads the pages the old worker controlled, from the network.
//
// Nothing registers this file: it only replaces the worker a browser already has. It answers no request (no `fetch` handler).
// If the app gains Web Push (bloom.json `config.vapidPublicKey`), Bloom writes its own `sw.js`, which does the same cleanup;
// delete this file in that change (Bloom refuses a `public/sw.js` beside the key).

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: 'window' });
      await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => null)));
    })(),
  );
});
