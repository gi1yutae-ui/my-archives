/* My Archives 서비스 워커 (2026-12-22): 폰에 앱처럼 설치 + 다시 열 때 빠르게
   - 페이지(HTML): 먼저 인터넷에서 새로 받고, 안 되면 저장해 둔 것(새 버전이 바로 보이게)
   - 스크립트: 페이지처럼 새 것 먼저 / 그림: 저장해 둔 것 먼저, 뒤에서 새로 받아 둠 / 글꼴: 한 번 받으면 계속
   - 사진 보관함(covers) 사진: 주소마다 내용이 안 바뀌어서 한 번 받으면 계속 씀
   - 기록 읽기·쓰기(Supabase), 자동 채우기, 영상(mp4)은 건드리지 않음 */
const V = 'v4';
const PAGES = 'pages-' + V, STATIC = 'static-' + V, COVERS = 'covers-v1', FONTS = 'fonts-v1';
const KEEP = [PAGES, STATIC, COVERS, FONTS];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(PAGES).then(c => c.addAll(['./', 'game-log/', 'movie-log/', 'music-log/']).catch(() => {})));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function networkFirst(req, name = PAGES) {
  const c = await caches.open(name);
  try {
    // 브라우저 HTTP 캐시(GitHub Pages는 10분)를 건너뛰고 서버에 확인해서, Merge한 새 버전이 바로 보이게
    const r = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (r.redirected) return Response.redirect(r.url, 302);   // 주소 끝 / 붙이기 같은 이동은 브라우저가 따라가게
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || Response.error();
  }
}
// 스크립트에 붙어 오는 '10분 동안 그대로 써도 됨'(max-age=600)을 지움. 이게 남으면 브라우저가 탭 안에 기억해 둔 옛 스크립트를
// 새로고침해도 다시 묻지 않고 써서, 새 화면 + 옛 스크립트가 섞임(2026-12-22 번역 버튼이 안 뜬 원인)
async function freshScript(req) {
  const r = await networkFirst(req, STATIC);
  if (!r.ok) return r;
  const h = new Headers(r.headers); h.set('cache-control', 'no-cache');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
async function staleWhileRevalidate(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
  return hit || (await net) || Response.error();
}
async function cacheFirst(req, name, max) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) {
    await c.put(req, r.clone());
    if (max) c.keys().then(ks => { if (ks.length > max) ks.slice(0, ks.length - max).forEach(k => c.delete(k)); });
  }
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    if (req.mode === 'navigate' || req.destination === 'document') return e.respondWith(networkFirst(req));
    if (/\.(mp4|json|sql|ts)$/i.test(u.pathname) || req.headers.has('range')) return;
    if (/\.(js|webmanifest)$/i.test(u.pathname)) return e.respondWith(freshScript(req));   // 페이지와 짝이 맞게 새 것 먼저
    return e.respondWith(staleWhileRevalidate(req, STATIC));
  }
  if (u.pathname.includes('/storage/v1/object/public/covers/')) return e.respondWith(cacheFirst(req, COVERS, 600));
  if (/^(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname)) return e.respondWith(cacheFirst(req, FONTS, 300));
});
