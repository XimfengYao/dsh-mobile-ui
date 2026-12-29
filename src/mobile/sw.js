/* @maplebytes/dsh-mobile-ui shell cache. API responses, artifacts and messages are NEVER cached.
 * Hashed JS/CSS URLs come from finalize-mobile.mjs. Network-first avoids serving
 * yesterday's shell while online; the cache is only an offline fallback. */
const CACHE = 'dshmw-shell-__CACHE_ID__'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/assets/icon.svg', '__MAIN_CSS__', '__MAIN_JS__']
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    // reload bypasses the browser HTTP cache, so a new worker never seeds its
    // fresh cache from an older same-URL response.
    await cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    const previousShell = keys.some((k) => k.startsWith('dshmw-shell-') && k !== CACHE)
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    await self.clients.claim()
    // An already-open PWA from an older shell would otherwise stay on its old
    // JavaScript until manually killed. Reload same-origin windows once when
    // this activation replaced an older shell. API data was never cached.
    if (previousShell) {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      await Promise.all(windows.map((client) => {
        try { return client.navigate(client.url).catch(() => undefined) } catch { return Promise.resolve() }
      }))
    }
  })())
})
async function networkFirst(req, cacheKey) {
  const cache = await caches.open(CACHE)
  try {
    const res = await fetch(req, { cache: 'no-store' })
    if (res.ok) await cache.put(cacheKey || req, res.clone())
    return res
  } catch {
    const cached = await caches.match(cacheKey || req, { cacheName: CACHE })
    return cached || Response.error()
  }
}
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, '/index.html'))
    return
  }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(networkFirst(req))
  }
})
