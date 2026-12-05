'use strict';
// Network first for application files. Offline cache never touches localStorage.
const CACHE = 'english-trainer-v21.3';
const SCOPE = new URL(self.registration.scope);
const SHELL = ['./','./index.html','./style.css','./app.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./cards.json','./drills.json','./lexicon.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(path => new Request(new URL(path,SCOPE),{cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('english-trainer-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  if(e.data === 'GET_VERSION' && e.ports[0]) e.ports[0].postMessage(CACHE);
});
self.addEventListener('fetch', e => {
  const req=e.request, url=new URL(req.url);
  if(req.method!=='GET' || url.origin!==SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const path=url.pathname.slice(SCOPE.pathname.length);
  if(!SHELL.some(p=>p.slice(2)===path)) return;
  const key=new URL(path,SCOPE).href;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try {
      const res=await fetch(req,{cache:'no-cache'});
      if(res.ok){try{await cache.put(key,res.clone());}catch(_){} return res;}
      return (await cache.match(key)) || res;
    } catch(err) {
      const saved=await cache.match(key);
      if(saved)return saved;
      if(req.mode==='navigate') {
        const home=await cache.match(new URL('index.html',SCOPE).href);
        if(home)return home;
      }
      return new Response('Offline — no cached resource',{status:503});
    }
  })());
});
