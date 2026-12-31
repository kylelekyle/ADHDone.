// Only the offline reader is cached. No planner page, API request or export
// is handled as an offline asset. Change this version with the reader files.
const prefix='adhdone-offline-';
const version=prefix+'1';
// A separate URL keeps the live app's import of /offline.mjs network-only.
const reader=['/offline.html','/offline.css','/offline.mjs?viewer'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    await cache.addAll(reader.map(path=>new Request(path,{cache:'no-store',credentials:'omit'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
async function loadReader(path){
  const response=await (await caches.open(version)).match(path);
  if(!response)throw new Error('No offline reader stored.');
  return response;
}
async function navigate(request){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),7000);
  try{
    const response=await fetch(request,{signal:controller.signal});
    if(response.status<500)return response;
  }catch{
    // A phone away from the home network may still report that it is online.
  }finally{clearTimeout(timer)}
  return loadReader('/offline.html');
}
self.addEventListener('fetch',event=>{
  const {request}=event;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  if(request.mode==='navigate'&&url.pathname==='/'){
    event.respondWith(navigate(request));
  }else if(reader.includes(url.pathname+url.search)){
    event.respondWith(loadReader(url.pathname+url.search).catch(()=>fetch(request)));
  }
});
