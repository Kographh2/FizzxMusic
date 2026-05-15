const CACHE_NAME = 'komusic-shell-v6';
const SAFE_CACHE = ['/', '/manifest.json', '/logo.svg', '/favicon.ico'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SAFE_CACHE).catch(() => undefined);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== 'GET') return;
  if (event.request.headers.get('range')) return;
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok && ['document', 'style', 'script', 'image', 'font'].includes(event.request.destination || 'document')) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(event.request, response.clone()).catch(() => undefined);
      }
      return response;
    } catch {
      const cached = await caches.match(event.request);
      return cached || caches.match('/') || Response.error();
    }
  })());
});

self.addEventListener('push', event => {
  let data = { title: 'KOMUSIC', body: 'Ada update baru untuk kamu.', url: '/' };
  try { data = event.data ? event.data.json() : data; } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'KOMUSIC', {
    body: data.body || data.message || 'Ada update baru.',
    icon: data.icon || '/logo.svg',
    badge: '/logo.svg',
    tag: data.tag || 'komusic-update',
    renotify: false,
    data: { url: data.url || '/' },
    actions: [{ action: 'open', title: 'Buka KOMUSIC' }]
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil((async () => {
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      if ('focus' in client) {
        client.navigate(targetUrl).catch(() => undefined);
        return client.focus();
      }
    }
    return clients.openWindow(targetUrl);
  })());
});
