self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('leaf-push-shown', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('shown');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function claim(id) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('shown', 'readwrite');
      const store = tx.objectStore('shown');
      const get = store.get(id);
      let fresh = false;
      get.onsuccess = () => {
        if (get.result === undefined) { store.put(Date.now(), id); fresh = true; }
      };
      tx.oncomplete = () => resolve(fresh);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data?.json(); } catch { return; }
    if (!data || typeof data.id !== 'string' || typeof data.account !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(data.id) || !/^[a-f0-9-]{36}$/i.test(data.account)) return;
    try {
      const response = await fetch('/push/delivery?id=' + encodeURIComponent(data.id), {
        headers: { 'x-leaf-account': data.account }, credentials: 'same-origin', cache: 'no-store', redirect: 'error'
      });
      if (!response.ok) return;
      const delivery = await response.json();
      if (!delivery.current || !await claim(data.id)) return;
      await self.registration.showNotification('Leaf', {
        body: delivery.type === 'birthday'
          ? 'A birthday is coming up tomorrow. Open Leaf for details.'
          : 'You have a reminder in Leaf.',
        tag: data.id, icon: '/icon-192.png'
      });
    } catch { /* Fail closed if the current account cannot be checked. */ }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) await existing.focus();
    else await self.clients.openWindow('/');
  })());
});
