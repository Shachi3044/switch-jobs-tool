// 通信できるときは最新版を、できないときは保存済みの版を返す。
const PREFIX = 'mensetsu-'; // 同じ github.io 上の別アプリのキャッシュは触らない
const CACHE = `${PREFIX}v1`;
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'vendor/anthropic.js',
  'js/app.js', 'js/dom.js', 'js/logic.js', 'js/store.js', 'js/questions.js', 'js/ai.js', 'js/ai-prompts.js', 'js/ai-dialog.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  // API など外部への通信には関与せず、保存もしない
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
