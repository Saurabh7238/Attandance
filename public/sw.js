const CACHE='register-shell-v3';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/offline','/icon.svg','/icon-192.png','/icon-512.png'])));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))));self.clients.claim()});
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==location.origin)return;
  if(request.mode==='navigate'){
    event.respondWith(fetch(request).catch(async()=>await caches.match('/offline')));
    return;
  }
  if(request.destination==='image'||request.url.endsWith('/icon.svg')){
    event.respondWith(caches.match(request).then(hit=>hit||fetch(request)));
    return;
  }
  if(request.destination==='script'||request.destination==='style'||request.destination==='font'){
    event.respondWith(caches.open(CACHE).then(async cache=>{
      const hit=await cache.match(request);
      const refreshed=fetch(request).then(response=>{
        if(response.ok)cache.put(request,response.clone());
        return response;
      }).catch(()=>hit);
      return hit||refreshed;
    }));
  }
});
