/* LENS AI — Watchtower Service Worker for Background Web Push Notifications */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'LENS AI · Watchtower',
    body: 'Un événement technique vient d’être détecté.',
    url: '/',
    assetId: '',
    tag: 'lens-watchtower',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/assets/aistudio/file_000000005f648211950f8ba992aaa1ec_0a1a5f1e.png',
      badge: '/assets/aistudio/file_000000005f648211950f8ba992aaa1ec_0a1a5f1e.png',
      tag: payload.tag || 'lens-watchtower',
      renotify: true,
      data: {
        url: payload.url || '/',
        assetId: payload.assetId || '',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
