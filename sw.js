/* ==========================================================
   Service Worker：讓網頁可安裝、可離線開啟，並負責版本更新
   比喻：SW 像一位「倉庫管理員」，把整套網頁收進倉庫（快取）。
   每次發佈新版時，只要把 APP_VERSION 加一，管理員就會備好新倉庫，
   再由頁面詢問使用者「要不要換成新版」。
   ========================================================== */
const APP_VERSION = '1.2.3';               // ← 發佈新版時修改這裡
const CACHE = `suno-lyrics-${APP_VERSION}`;
const SHELL = [
  './', './index.html', './manifest.webmanifest', './favicon.ico',
  './icons/favicon-32.png', './icons/apple-touch-icon.png',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './js/subtitle.js', './js/sunomobile.js'
];

/* 安裝：把新版檔案收進新倉庫（略過瀏覽器的 HTTP 快取，確保拿到最新檔） */
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  // 不自動 skipWaiting：等使用者在頁面上按「更新」
});

/* 啟用：清掉舊版倉庫 */
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('suno-lyrics-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* 頁面傳來的指令 */
self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  if (e.data === 'getVersion' && e.ports[0]) e.ports[0].postMessage(APP_VERSION);
});

/* 讀取：只處理本站檔案；先用倉庫裡的版本，沒有才上網抓
   （呼叫 Anthropic API、CDN 的請求一律直接上網，不快取） */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('./index.html'));
    if (hit) return hit;
    try { return await fetch(req); }
    catch { return new Response('目前離線，且這個檔案尚未存到手機裡。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  })());
});
