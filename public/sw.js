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
self.addEventListener('push',event=>{
  let message={title:'Register',body:'Your attendance was updated.',url:'/my-attendance'};
  if(event.data){
    try{message={...message,...event.data.json()}}catch(error){console.error('Could not parse attendance notification.',error)}
  }
  event.waitUntil(self.registration.showNotification(message.title,{
    body:message.body,
    icon:'/icon-192.png',
    badge:'/icon-192.png',
    data:{url:message.url},
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const requestedTarget=new URL(event.notification.data?.url||'/my-attendance',self.location.origin);
  const target=(requestedTarget.origin===self.location.origin?requestedTarget:new URL('/my-attendance',self.location.origin)).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
    for(const client of clients){
      if(new URL(client.url).origin===self.location.origin){
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
