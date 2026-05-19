// Push notification service worker for Pilot Remote
// This runs in the background and handles push events even when the PWA isn't open

self.addEventListener("push", (event) => {
  if (!event.data) return;

  const payload = event.data.json();
  const { title, body, data } = payload;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      tag: data?.threadId ?? "pilot-remote",
      renotify: true,
      data,
      actions: [
        { action: "open", title: "Open" },
        { action: "proceed", title: "Proceed" },
      ],
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const data = event.notification.data;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // Focus existing window if open
      for (const client of clientList) {
        if (client.url.includes(self.location.origin)) {
          client.focus();
          client.postMessage({
            type: "notification-click",
            action: event.action,
            ...data,
          });
          return;
        }
      }
      // Open new window
      return clients.openWindow("/");
    })
  );
});
