// Lets the board open without a connection. Pages come from the network first, so an update shows at once.
const CACHE = 'smart-board-1'

self.addEventListener('install', (event) => {
  // The page itself names the files it needs, so they are ready offline after the very first visit.
  event.waitUntil(fetch('./').then((page) => page.text()).then(async (html) => {
    const cache = await caches.open(CACHE)
    await cache.addAll(['./', './icon.svg', './manifest.webmanifest', ...(html.match(/\.\/assets\/[^"']+/g) ?? [])])
  }).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('smart-board-') && name !== CACHE).map((name) => caches.delete(name)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/live')) return
  const keep = (response) => {
    if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy))) }
    return response
  }
  // Built files have their contents in their name and never change.
  if (url.pathname.includes('/assets/')) event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then(keep)))
  else event.respondWith(fetch(request).then(keep).catch(() => caches.match(request).then((hit) => hit ?? caches.match('./'))))
})
