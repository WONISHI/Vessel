/** Office assets already ship on disk. Do not duplicate them in CacheStorage for each random server port. */
export const LOCAL_OFFICE_SERVICE_WORKER = `
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('document_editor_static_')).map(key => caches.delete(key))))
    .then(() => self.clients.claim())
));
// No fetch handler: local assets use the normal bounded HTTP cache.
`
export function isLocalOfficeServiceWorker(pathname: string) {
  return /^\/office\/[^/]+\/document_editor_service_worker\.js$/.test(pathname)
}
