const CACHE='brunacci-shell-v12';
const CORE=['./','./index.html','./app.js','./domain.js','./connection.js','./calendar-bridge.gs','./addresses.js','./github-store.js','./google-calendar.js','./style.css','./manifest.webmanifest','./config.json','./assets/icon-192.png','./assets/icon-512.png','./assets/logo.png','./assets/leaflet.js','./assets/leaflet.css','./assets/images/marker-icon.png','./assets/images/marker-icon-2x.png','./assets/images/marker-shadow.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(CORE.slice(0,6));await Promise.allSettled(CORE.slice(6).map(u=>c.add(u)));}));});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data==='ACTIVATE')self.skipWaiting();});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),scope=new URL(self.registration.scope);
 if(u.pathname.endsWith('/backup-connection.json')){e.respondWith(new Response('Not found',{status:404}));return;}
 if(e.request.method!=='GET'||u.origin!==scope.origin||u.pathname.includes('/api/')||u.pathname.includes('/invite/')||u.pathname.includes('/calendar/')||u.pathname.includes('/calendars/'))return;
 if(u.pathname.endsWith('/config.json')){e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match(e.request)));return;}
 if(e.request.mode==='navigate'){e.respondWith(caches.match(new URL('index.html',scope).href).then(cached=>cached||fetch(e.request)));return;}
 e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;})));
});
