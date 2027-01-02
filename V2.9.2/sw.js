/* =====================================================================
 * PWA Service Worker for D-Day 일정관리 (PWA Icon & Maskable Support)
 * ===================================================================== */
const APP_VERSION = '2.9.2';
const CACHE_NAME = 'todo-pwa-v2.9.2';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './miryang_bi.png',
  './favicon.ico',
  './apple-touch-icon.png',
  './icon-32.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192x192.png',
  './icon-maskable-512x512.png',
  './games/game_kit.js',
  './games/lan_client.js',
  './games/neoguri.html',
  './games/bubble.html',
  './games/strikers.html',
  './games/pacman.html',
  './games/breakout.html',
  './games/fortress.html',
  './games/gostop.html',
  './games/brawl.html',
  './games/prince.html',
  './games/shooter.html',
  './games/tetris.html',
  './games/omok.html',
  './games/minesweeper.html',
  './games/sudoku.html',
  './games/freecell.html',
  './games/2048.html',
  './lib/icons/icon_bulletin.png',
  `./lib/icons/icon_bulletin.png?v=${APP_VERSION}`,
  './lib/icons/icon_notes.png',
  `./lib/icons/icon_notes.png?v=${APP_VERSION}`,
  './lib/icons/icon_pdf.png',
  `./lib/icons/icon_pdf.png?v=${APP_VERSION}`,
  './lib/icons/icon_utility.png',
  `./lib/icons/icon_utility.png?v=${APP_VERSION}`,
  './lib/fonts/code-fonts.css',
  `./lib/fonts/code-fonts.css?v=${APP_VERSION}`,
  './lib/fonts/jetbrains-mono/JetBrainsMono-Regular.woff2',
  './lib/fonts/jetbrains-mono/JetBrainsMono-Medium.woff2',
  './lib/fonts/jetbrains-mono/JetBrainsMono-SemiBold.woff2',
  './lib/fonts/jetbrains-mono/JetBrainsMono-Bold.woff2',
  './lib/fonts/d2coding/D2Coding-Regular.woff2',
  './lib/fonts/d2coding/D2Coding-Bold.woff2',
  './lib/little-note-editor.css',
  `./lib/little-note-editor.css?v=${APP_VERSION}`,
  './lib/little-note-editor.js',
  `./lib/little-note-editor.js?v=${APP_VERSION}`,
  './lib/quill/quill.snow.css',
  './lib/quill/quill.js',
  './lib/highlight/atom-one-dark.min.css',
  './lib/highlight/highlight.min.js',
  './lib/highlight/highlight-extra-langs.min.js',
  `./lib/highlight/highlight-extra-langs.min.js?v=${APP_VERSION}`,
  './lib/fontawesome/css/all.min.css',
  './lib/fontawesome/webfonts/fa-brands-400.ttf',
  './lib/fontawesome/webfonts/fa-brands-400.woff2',
  './lib/fontawesome/webfonts/fa-regular-400.ttf',
  './lib/fontawesome/webfonts/fa-regular-400.woff2',
  './lib/fontawesome/webfonts/fa-solid-900.ttf',
  './lib/fontawesome/webfonts/fa-solid-900.woff2',
  './lib/fontawesome/webfonts/fa-v4compatibility.ttf',
  './lib/fontawesome/webfonts/fa-v4compatibility.woff2',
  './games/assets/cards/back.png',
  ...['S', 'H', 'D', 'C'].flatMap((s) => Array.from({ length: 13 }, (_, i) => `./games/assets/cards/${s}${i + 1}.png`)),
  ...Array.from({ length: 12 }, (_, m) => String(m + 1).padStart(2, '0')).flatMap((mm) => [1, 2, 3, 4].map((s) => `./games/assets/hwatu/m${mm}-0${s}.svg`)),
  ...[
    'go1', 'go2', 'go3', 'go4', 'go5', 'op_go',
    'stop', 'rev_stop', 'win_me', 'win_op', 'bankrupt_me', 'bankrupt_op', 'nagari',
    'jjeok', 'ppeok_me', 'ppeok_op', 'ddadak', 'ssak', 'bomb', 'shake', 'ppeok_eat', 'chongtong',
    'godori', 'bigodori', 'samkwang', 'bisamkwang', 'sakwang', 'okwang',
    'hongdan', 'cheongdan', 'chodan', 'meongtta'
  ].map((k) => `./games/assets/voice/${k}.mp3`)
];

// 서비스워커 메시지 수신 (새 버전 배포 시 즉시 활성화 트리거)
self.addEventListener('message', (event) => {
  if (event.data && (event.data.type === 'SKIP_WAITING' || event.data === 'skipWaiting')) {
    self.skipWaiting();
  }
});

// 1. 서비스워커 설치 (핵심 에셋 캐싱)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        ASSETS_TO_CACHE.map((url) => cache.add(url))
      );
    })
  );
  self.skipWaiting();
});

// 2. 구버전 캐시 정리 및 즉시 활성화
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

// 3. 네트워크 요청 처리
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Firebase Firestore, Google Auth 및 외부 CDN, 비 GET 요청은 캐싱하지 않고 네트워크로 직접 전달
  if (
    req.method !== 'GET' ||
    req.url.includes('firestore.googleapis.com') ||
    req.url.includes('identitytoolkit.googleapis.com') ||
    req.url.includes('securetoken.googleapis.com') ||
    req.url.includes('apis.data.go.kr') ||
    req.url.includes('gstatic.com/firebasejs')
  ) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      if (cachedResponse) {
        // 캐시 히트 시에도 백그라운드에서 최신 버전 페치하여 캐시 갱신 (Stale-While-Revalidate)
        event.waitUntil(
          fetch(req).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
              const resClone = networkResponse.clone();
              return caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
            }
          }).catch(() => {})
        );
        return cachedResponse;
      }
      return fetch(req).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse;
        }
        const resClone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
        return networkResponse;
      }).catch(() => {
        // 오프라인 폴백: 탐색 요청(HTML)일 경우 루트 index.html, 기타 에셋은 쿼리스트링 무시 매칭 반환
        if (req.mode === 'navigate') {
          return caches.match('./index.html').then((r) => r || caches.match('./'));
        }
        return caches.match(req, { ignoreSearch: true });
      });
    })
  );
});
