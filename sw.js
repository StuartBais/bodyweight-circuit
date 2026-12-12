/* Offline cache for the bodyweight circuit timer. Built by tools/build.py; do not edit by hand. */
const CACHE = 'bwc-0ff6bcd08827';
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png", "./fonts/sofia-sans-extra-condensed-latin-700-normal.woff2", "./fonts/sofia-sans-extra-condensed-latin-800-normal.woff2", "./fonts/schibsted-grotesk-latin-400-normal.woff2", "./fonts/schibsted-grotesk-latin-500-normal.woff2", "./fonts/schibsted-grotesk-latin-700-normal.woff2"];
self.addEventListener('install', e => {
  /* cache:'reload' goes past the browser's HTTP cache, so a new version never precaches the old page */
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, {ignoreSearch:true}), page = req.mode === 'navigate';
    if(hit && !page) return hit;   /* fonts and icons are part of the cache name, so they never go stale */
    const fresh = fetch(page ? new Request(req.url, {cache:'no-cache'}) : req).then(res => { if(res && res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if(hit){ e.waitUntil(fresh); return hit; }
    return (await fresh) || new Response('Offline', {status:503, headers:{'Content-Type':'text/plain'}});
  }));
});
