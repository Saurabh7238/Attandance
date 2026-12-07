const CACHE='rosterly-shell-v1';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/offline','/icon.svg'])));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))));self.clients.claim()});
self.addEventListener('fetch',event=>{const request=event.request;if(request.method!=='GET'||new URL(request.url).origin!==location.origin)return;if(request.mode==='navigate'){event.respondWith(fetch(request).catch(async()=>await caches.match('/offline')));return}if(request.destination==='image'||request.url.endsWith('/icon.svg'))event.respondWith(caches.match(request).then(hit=>hit||fetch(request))) });
