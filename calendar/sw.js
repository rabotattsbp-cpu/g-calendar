const CACHE="g-calendar-web-0.6.0+3",PREFIX="g-calendar-web-",FILES=["./","./index.html","./style.css?v=0.6.0+3","./app.mjs?v=0.6.0+3","./core.mjs?v=0.6.0+3","./storage.mjs?v=0.6.0+3","./backup.mjs?v=0.6.0+3","./ui.mjs?v=0.6.0+3","./update.mjs?v=0.6.0+3","./seasonal.mjs?v=0.6.0+3","./manifest.webmanifest","./icon.svg"];
const urls=new Set(FILES.map(p=>new URL(p,self.registration.scope).href));
function validAsset(path,response){if(response.status!==200||response.redirected||response.headers.has("content-range"))return false;const type=response.headers.get("content-type")||"";const name=path.split("?")[0];if(name.endsWith(".mjs"))return /javascript|ecmascript/.test(type);if(name.endsWith(".css"))return type.includes("text/css");if(name.endsWith(".webmanifest"))return /json|manifest/.test(type);if(name.endsWith(".svg"))return type.includes("image/svg+xml");return type.includes("text/html")}
const INSTALL_TIMEOUT=30000;
self.addEventListener("install",e=>e.waitUntil((async()=>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),INSTALL_TIMEOUT);
 try{
  const cache=await caches.open(CACHE);
  for(const path of FILES){
   if(controller.signal.aborted)throw Error("Shell download timed out");
   const request=new Request(new URL(path,self.registration.scope),{cache:"reload",signal:controller.signal});
   const response=await fetch(request);
   if(!validAsset(path,response))throw Error("Invalid shell response: "+path);
   const bytes=await response.clone().arrayBuffer();
   if(bytes.byteLength===0)throw Error("Empty shell response: "+path);
   if(path==="./"||path==="./index.html"){
    const markup=new TextDecoder().decode(bytes);
    if(!markup.includes("Web preview 0.6.0+3")||!markup.includes("app.mjs?v=0.6.0+3"))throw Error("Wrong shell version");
   }
   if(controller.signal.aborted)throw Error("Shell download timed out");
   await cache.put(request,response);
  }
  if(controller.signal.aborted)throw Error("Shell download timed out");
 }catch(error){await caches.delete(CACHE);throw error}
 finally{clearTimeout(timer)}
})()));
self.addEventListener("message",e=>{if(e.data?.type!=="ACTIVATE_UPDATE")return;e.waitUntil((async()=>{const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});const scoped=clients.filter(c=>c.url.startsWith(self.registration.scope));if(scoped.length===1&&scoped[0].id===e.source?.id)await self.skipWaiting();else e.source?.postMessage({type:"UPDATE_DEFERRED"})})())});
self.addEventListener("activate",e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;const u=new URL(e.request.url);if(u.origin!==self.location.origin||!urls.has(u.href))return;e.respondWith((async()=>{const c=await caches.open(CACHE);const cached=await c.match(e.request);return cached||fetch(e.request)})())});
