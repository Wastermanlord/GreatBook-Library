const CACHE = 'greatbook-v7'
const OFFLINE_PAGE = '/offline.html'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_PAGE)))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request).then((res) => {
        if (res.ok) { const c = res.clone(); caches.open(CACHE).then((cache) => cache.put(request, c)) }
        return res
      }).catch(() => caches.match(request).then((c) => c || caches.match(OFFLINE_PAGE)))
    )
    return
  }

  if (url.pathname.endsWith('.json')) {
    e.respondWith(
      fetch(request).then((res) => {
        if (res.ok) { const c = res.clone(); caches.open(CACHE).then((cache) => cache.put(request, c)) }
        return res
      }).catch(() => caches.match(request).then((c) => c || new Response('{"error":"offline"}', { status: 503, headers: { 'Content-Type': 'application/json' } })))
    )
    return
  }

  e.respondWith(caches.match(request).then((cached) => {
    const network = fetch(request).then((res) => {
      if (res.ok) { const c = res.clone(); caches.open(CACHE).then((cache) => cache.put(request, c)) }
      return res
    })
    return cached || network.catch(() => new Response('', { status: 503 }))
  }))
})
