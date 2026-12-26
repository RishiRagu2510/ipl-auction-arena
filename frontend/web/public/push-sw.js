// Web push for session reminders and "your turn" alerts (P3-03; docs/adr/0039, 0072), imported by the app's service worker.
// The server sends { title, body, url }; clicking the notification opens (or focuses) that page.
self.addEventListener('push', (event) => {
  let data = { title: 'Auction Arena', body: 'Your league plays soon.', url: '/home' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // keep the defaults
  }
  // With that page already in front of the person, it arrives without a sound. It is still shown:
  // a browser may stop push for a site that shows nothing.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const looking = wins.some(
        (w) => w.visibilityState === 'visible' && new URL(w.url).pathname === data.url,
      );
      return self.registration.showNotification(data.title, {
        body: data.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: data.url },
        tag: data.url,
        renotify: !looking,
        silent: looking,
      });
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
