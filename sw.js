/* Offline copy: the newest page when there is a connection, the saved one when there is not (or when it is too slow).
   Touches only its own cache: other apps on the same address keep theirs. */
const C='brief-11',HOME=new URL('./',self.location).href;
const saved=()=>caches.open(C).then(c=>c.match(HOME));
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.add(new Request(HOME,{cache:'reload'}))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>/^brief-\d+$/.test(x)&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=e.request.url.split(/[?#]/)[0];
  if(e.request.mode!=='navigate'||(u!==HOME&&u!==HOME+'index.html'))return;
  const net=fetch(e.request).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(HOME,k)).catch(()=>{}))}return r});
  e.waitUntil(net.catch(()=>{}));
  const late=new Promise(ok=>setTimeout(ok,6000)).then(saved).then(r=>r||net);
  e.respondWith(Promise.race([net,late]).catch(()=>saved()).then(r=>r||Response.error()))});
