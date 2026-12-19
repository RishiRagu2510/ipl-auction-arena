// Web push for session reminders (P3-03; docs/adr/0039), imported by the app's service worker.
// The server sends { title, body, url }; clicking the notification opens (or focuses) that page.
self.addEventListener('push', (event) => {
  let data = { title: 'Auction Arena', body: 'Your league plays soon.', url: '/home' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // keep the defaults
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: data.url },
      tag: data.url,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/home', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if (w.url === url && 'focus' in w) return w.focus();
      return self.clients.openWindow(url);
    }),
  );
});
