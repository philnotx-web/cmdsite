// stole.cc's service worker: the site installs as an app and still opens without a connection.
//
// It always asks the network first, so what's live is what's shown: the copy it keeps of each page
// and file is only for when there's no connection at all. Only this site's own files are kept;
// covers, previews, Lanyard and the helper's socket go straight through. A new version of this file
// takes over at once and drops what older versions kept.

const CACHE = 'stole-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
        for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    const url = new URL(req.url);
    // only this site's files, plain GETs (no ranges: audio streams itself)
    if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
    if (req.destination === 'audio' || req.destination === 'video') return;
    e.respondWith((async () => {
        try {
            const res = await fetch(req);
            if (res.ok && res.type === 'basic') {
                const copy = res.clone();
                caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
        } catch (err) {
            const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
            if (hit) return hit;
            if (req.mode === 'navigate') {
                const home = await caches.match('/');
                if (home) return home;
            }
            throw err;
        }
    })());
});
