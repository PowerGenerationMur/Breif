/* Offline copy: the newest page when there is a connection, the saved one when there is not (or when it is too slow).
   An unchanged page costs one short question. Fonts and the picture are fetched once and kept. Touches only its own cache. */
const C='brief-da6d6a17',HOME=new URL('./',self.location).href,KEEP=["f/logo-f105320d.png", "f/aa-97d9a21d.woff2", "f/al-92d5d9fd.woff2", "f/va-a0e2b264.woff2", "f/vl-f6aaaf79.woff2"].map(f=>HOME+f);
const saved=()=>caches.open(C).then(c=>c.match(HOME));
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(async c=>{await c.add(new Request(HOME,{cache:'no-cache'}));await Promise.all(KEEP.map(async u=>{const had=await caches.match(u);return had?c.put(u,had):c.add(u)}))}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>/^brief-[0-9a-f]+$/.test(x)&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=e.request.url.split(/[?#]/)[0];
  if(KEEP.includes(u))return e.respondWith(caches.match(u).then(r=>r||fetch(e.request)));
  if(e.request.mode!=='navigate'||(u!==HOME&&u!==HOME+'index.html'))return;
  const net=fetch(e.request).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(HOME,k)).catch(()=>{}))}return r});
  e.waitUntil(net.catch(()=>{}));
  const late=new Promise(ok=>setTimeout(ok,6000)).then(saved).then(r=>r||net);
  e.respondWith(Promise.race([net,late]).catch(()=>saved()).then(r=>r||Response.error()))});
