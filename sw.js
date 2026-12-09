// Offline support: the app's own files are served network-first, falling back to cache.
// API calls (Drive, MusicBrainz, Discogs, Gemini) are never cached here.
const CACHE = 'aart-__VERSION__';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/db.js', 'js/drive.js', 'js/library.js',
  'js/lookup.js', 'js/gemini.js', 'js/scanner.js', 'js/flow3d.js', 'js/icons.js', 'js/stats.js', 'js/share.js', 'fonts/archivo-latin.woff2', 'fonts/archivo-latin-ext.woff2', 'js/settings.js', 'js/config.js', 'js/version.js', 'manifest.webmanifest', 'icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // revalidate so files from different versions never mix
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
