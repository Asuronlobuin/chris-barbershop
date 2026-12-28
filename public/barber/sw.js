const CACHE='chris-barber-v6';
const CORE=['/barber/','/barber/manifest.webmanifest','/barber/app.js','/assets/style.css','/assets/chris-barber-icon.png?v=1','/assets/barber-hero.jpg'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).pathname.startsWith('/api/'))return;
 event.respondWith((async()=>{try{const response=await fetch(event.request);if(response.ok){const cache=await caches.open(CACHE);await cache.put(event.request,response.clone());}return response;}catch(error){return (await caches.match(event.request))||(await caches.match('/barber/'));}})());
});