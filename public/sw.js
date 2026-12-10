// 최소한의 서비스 워커: 앱 화면을 캐시해 두어 홈 화면에서 빠르게 열리게 한다.
// AI 요청(openrouter.ai 등 다른 주소)은 건드리지 않는다.
const CACHE = 'solo-chat-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // 네트워크 우선, 실패하면 캐시 (새 버전이 배포되면 바로 반영되도록)
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./'))),
  );
});
