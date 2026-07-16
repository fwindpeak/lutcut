const CACHE_NAME = 'lutcut-v1';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './ffmpeg-core.js',
  './ffmpeg-core.wasm',
  './SLog3SGamut3.CineToLC-709TypeA.cube',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching static assets...');
      return cache.addAll(PRECACHE_ASSETS);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              console.log('[SW] Deleting old cache:', cacheName);
              return caches.delete(cacheName);
            }
          })
        );
      })
    ])
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Only handle GET requests and same-origin files
  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(handleFetch(request));
});

async function handleFetch(request) {
  const url = new URL(request.url);
  
  // Detect if it is a pre-cached static asset or compiled bundle asset (starts with ./assets/ or /assets/)
  const isStaticAsset = PRECACHE_ASSETS.some(asset => {
    const assetUrl = new URL(asset, self.location.href);
    return assetUrl.pathname === url.pathname;
  }) || url.pathname.includes('/assets/');

  let response;

  if (isStaticAsset) {
    // Cache first strategy for static files to guarantee instant offline loading
    response = await caches.match(request);
    if (!response) {
      try {
        response = await fetch(request);
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      } catch (error) {
        console.error('[SW] Network fetch failed for static asset:', request.url, error);
      }
    }
  } else {
    // Network first with cache fallback for documents/HTML to ensure users see updates when online
    try {
      response = await fetch(request);
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    } catch (error) {
      console.log('[SW] Network fetch failed, falling back to cache:', request.url);
      response = await caches.match(request);
      if (!response && (request.mode === 'navigate' || request.headers.get('accept').includes('text/html'))) {
        response = await caches.match('./index.html') || await caches.match('./');
      }
    }
  }

  // Fallback if network and cache both fail
  if (!response) {
    return fetch(request);
  }

  // Opaque responses (external CDNs) cannot have headers modified
  if (response.status === 0) {
    return response;
  }

  // Inject Cross-Origin Isolation headers dynamically to enable SharedArrayBuffer
  const newHeaders = new Headers(response.headers);
  newHeaders.set('Cross-Origin-Embedder-Policy', 'require-corp');
  newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders
  });
}
