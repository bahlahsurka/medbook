// The version below is replaced at build time (scripts/stamp-pwa-assets.js)
// with a hash of the icons + manifest: when either changes, this file
// changes, the browser installs the new worker, and the old cache is deleted.
const CACHE = 'medbook-__PWA_ASSET_VERSION__';
// Entry images, kept apart so app updates never delete them. Every upload gets
// its own filename, so a saved image never goes stale.
const IMAGE_CACHE = 'medbook-entry-images';
const IMAGE_PATH = '/storage/v1/object/public/entry-images/';
const MAX_IMAGES = 500;
const SHELL = [
  '/',
  '/index.html',
  '/app.html', // the shell for every route except "/" (scripts/prerender-landing.js)
];

// The manifest and app icons always come from the network (normal HTTP
// caching), never from this worker's cache: a cached copy is what kept
// installed apps on the old icon.
const isAppIdentityAsset = (path) =>
  path === '/manifest.json' || /^\/(icon-\d+|apple-touch-icon)\.png$/.test(path);

// Install: cache app shell
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

// Activate: delete old caches
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== IMAGE_CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

async function saveImage(cache, url, res) {
  await cache.put(url, res);
  const keys = await cache.keys(); // oldest first
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_IMAGES)).map(k => cache.delete(k)));
}

async function entryImage(e) {
  try {
    const cache = await caches.open(IMAGE_CACHE);
    const saved = await cache.match(e.request.url);
    if (saved) return saved;
    // With CORS the status is readable (an <img>'s own request hides it), so only a real 200 is kept.
    const res = await fetch(e.request.url, { mode: 'cors', credentials: 'omit' });
    if (res.status === 200) e.waitUntil(saveImage(cache, e.request.url, res.clone()).catch(() => {})); // e.g. storage full
    return res;
  } catch {
    return fetch(e.request); // exactly what would happen without this worker
  }
}

// Fetch: network first, fall back to cache for navigation; cache first for assets
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith(IMAGE_PATH)) {
    e.respondWith(entryImage(e));
    return;
  }
  // Don't intercept any other Supabase call (data, sign-in, private files)
  if (url.hostname.includes('supabase.co')) return;
  if (url.origin === self.location.origin && isAppIdentityAsset(url.pathname)) return;
  // The deployed build's manifest is how the app notices an update (lib/appVersion.js): never from cache.
  if (url.origin === self.location.origin && url.pathname === '/asset-manifest.json') return;

  // For navigation requests (HTML pages) — network first, cache fallback
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
          return res;
        })
        .catch(() => (url.pathname === '/' ? caches.match('/index.html')
          : caches.match('/app.html').then(r => r || caches.match('/index.html'))))
    );
    return;
  }

  // For JS/CSS/images — cache first, network fallback, cache the response
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (!res || res.status !== 200) return res;
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      }).catch(() => cached);
    })
  );
});
