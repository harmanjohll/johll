// The family portal's service worker. Its one job: show an alert when the portal is
// closed, and open the portal when the alert is tapped. It keeps no copy of anything.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = { title: 'The family portal', body: '' }; }
  const body = [msg.body, msg.why].filter(Boolean).join('\n');
  event.waitUntil(self.registration.showNotification(msg.title || 'The family portal', { body, tag: msg.notice || 'portal', icon: 'app/icons/icon-192.png', badge: 'app/icons/icon-192.png', data: { notice: msg.notice || '' } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) { if ('focus' in c) { await c.focus(); if ('navigate' in c) await c.navigate(`${self.registration.scope}#/home`).catch(() => {}); return; } }
    await self.clients.openWindow(`${self.registration.scope}#/home`);
  })());
});
