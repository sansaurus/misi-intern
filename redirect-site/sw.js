// Replaces the old Misi Intern service worker on the old address: deletes its offline
// copy and stops controlling the page, so installed apps reach the new address.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const list = await self.clients.matchAll({ type: 'window' });
    list.forEach((c) => c.navigate(c.url).catch(() => {}));
  })());
});
