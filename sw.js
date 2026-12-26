const prefix='arcline-ski-web-',version=prefix+'1.6.0'
const files=['./','./index.html','./icon.png','./app.webmanifest','./app.mjs','./engine.mjs','./private-sync.mjs','./codecs.mjs','./styles.css','./trails.json','./NOTICES.txt']
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(files.map(path=>new Request(path,{cache:'reload'}))))))
self.addEventListener('message',event=>{if(event.data==='activate')self.skipWaiting()})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim()
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key)
})()))
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(event.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return
 event.respondWith(caches.open(version).then(async cache=>(await cache.match(event.request,{ignoreSearch:true}))||fetch(event.request)))
})
