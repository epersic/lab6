

const CACHE_VERSION = 'v1';
const CACHE_NAME = `voice-notes-${CACHE_VERSION}`;
const API_CACHE_NAME = `voice-notes-api-${CACHE_VERSION}`;
const SYNC_TAG = 'sync-notes';


const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/app.js',
  '/manifest.json'
];


self.addEventListener('install', event => {
  console.log('[ServiceWorker] Instalacija...');
  
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[ServiceWorker] Cachiranje app shell-a');
        return cache.addAll(ASSETS_TO_CACHE);
      })
      .then(() => self.skipWaiting())
      .catch(err => console.error('[ServiceWorker] Greška instalacije:', err))
  );
});


self.addEventListener('activate', event => {
  console.log('[ServiceWorker] Aktivacija...');
  
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME && cacheName !== API_CACHE_NAME) {
            console.log('[ServiceWorker] Brisanje starog cache-a:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});


self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);


  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then(response => {

          if (response.ok) {
            const clone = response.clone();
            caches.open(API_CACHE_NAME).then(cache => {
              cache.put(request, clone);
            });
          }
          return response;
        })
        .catch(err => {

          console.log('[ServiceWorker] Mreža nije dostupna za', url.pathname, '- koristiš cache');
          return caches.match(request)
            .then(response => {
              if (response) {
                return response;
              }

              return new Response(
                JSON.stringify({ 
                  success: false, 
                  error: 'Offline - cachirana data nije dostupna',
                  offline: true
                }),
                { 
                  status: 503,
                  statusText: 'Service Unavailable',
                  headers: { 'Content-Type': 'application/json' }
                }
              );
            });
        })
    );
    return;
  }


  if (request.method === 'GET') {
    event.respondWith(
      caches.match(request)
        .then(response => {
          if (response) {
            return response;
          }
          
          return fetch(request)
            .then(response => {

              if (!response || response.status !== 200 || request.method !== 'GET') {
                return response;
              }
              
              const clone = response.clone();
              caches.open(CACHE_NAME).then(cache => {
                cache.put(request, clone);
              });
              
              return response;
            });
        })
        .catch(err => {
          console.error('[ServiceWorker] Greška pri dohvacanju:', err);
          return new Response('Offline - stranica nije dostupna', { status: 503 });
        })
    );
    return;
  }


  event.respondWith(fetch(request));
});


self.addEventListener('sync', event => {
  console.log('[ServiceWorker] Sync event:', event.tag);

  if (event.tag === SYNC_TAG) {
    event.waitUntil(
 
      getAndSyncPendingNotes()
        .then(syncedNotes => {

          if (syncedNotes.length > 0) {
            return self.registration.showNotification('Bilješke Sinkronizirane!', {
              body: `Uspješno sinkronizirano ${syncedNotes.length} bilješke`,
              icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect fill="%234CAF50" width="192" height="192"/><text x="96" y="120" font-size="100" fill="white" text-anchor="middle" font-weight="bold">✓</text></svg>',
              badge: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect fill="%234CAF50" width="192" height="192"/><text x="96" y="120" font-size="100" fill="white" text-anchor="middle" font-weight="bold">✓</text></svg>',
              tag: 'sync-notification',
              requireInteraction: false
            });
          }
          return syncedNotes;
        })
        .catch(err => {
          console.error('[ServiceWorker] Greška sync-a:', err);

          return self.registration.showNotification('Sinkronizacija Neuspješna', {
            body: 'Ne mogu sinkronizirati bilješke. Pokušat ću ponovno kada se vratite online.',
            icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect fill="%23f44336" width="192" height="192"/><text x="96" y="120" font-size="100" fill="white" text-anchor="middle" font-weight="bold">!</text></svg>',
            tag: 'sync-error-notification'
          });
        })
    );
  }
});


function getAndSyncPendingNotes() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('VoiceNotesDB', 1);
    
    request.onerror = () => reject(request.error);
    
    request.onsuccess = (event) => {
      const db = event.target.result;
      const transaction = db.transaction(['pendingNotes'], 'readonly');
      const store = transaction.objectStore('pendingNotes');
      const getAllRequest = store.getAll();
      
      getAllRequest.onsuccess = () => {
        const pendingNotes = getAllRequest.result;
        
        if (pendingNotes.length === 0) {
          resolve([]);
          return;
        }
        

        Promise.all(
          pendingNotes.map(note => 
            fetch('/api/notes', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: note.title,
                text: note.text,
                audioData: note.audioData
              })
            })
            .then(response => response.json())
            .then(result => {
              if (result.success) {

                const deleteTransaction = db.transaction(['pendingNotes'], 'readwrite');
                const deleteStore = deleteTransaction.objectStore('pendingNotes');
                deleteStore.delete(note.id);
                return note;
              }
              throw new Error('Sync failed');
            })
          )
        )
        .then(syncedNotes => {
          db.close();
          resolve(syncedNotes);
        })
        .catch(err => {
          db.close();
          reject(err);
        });
      };
    };
  });
}

self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  
  const options = {
    body: data.body || 'Imate novu notifikaciju',
    icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect fill="%234CAF50" width="192" height="192"/><text x="96" y="120" font-size="100" fill="white" text-anchor="middle" font-weight="bold">♪</text></svg>',
    badge: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect fill="%234CAF50" width="192" height="192"/><text x="96" y="120" font-size="100" fill="white" text-anchor="middle" font-weight="bold">♪</text></svg>',
    tag: data.tag || 'notification',
    requireInteraction: data.requireInteraction || false
  };
  
  event.waitUntil(
    self.registration.showNotification(data.title || 'Bilješke Glasom', options)
  );
});


self.addEventListener('notificationclick', event => {
  event.notification.close();
  
  event.waitUntil(
    clients.matchAll({ type: 'window' })
      .then(clientList => {

        for (let client of clientList) {
          if (client.url === '/' && 'focus' in client) {
            return client.focus();
          }
        }

        if (clients.openWindow) {
          return clients.openWindow('/');
        }
      })
  );
});

console.log('[ServiceWorker] Učitan');
