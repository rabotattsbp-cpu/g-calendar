import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
const before=resolve(process.argv[2]||'/tmp/g-calendar-before/calendar'),after=resolve(process.argv[3]||'calendar');
await mkdir('qa-evidence',{recursive:true});
let root=before,failAsset=false,failedRequests=0;
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer({key:await readFile('/tmp/g-calendar-key.pem'),cert:await readFile('/tmp/g-calendar-cert.pem')},async(req,res)=>{
 const path=new URL(req.url,'https://localhost').pathname;const name=path==='/'?'index.html':path.slice(1);
 if(!/^[a-zA-Z0-9._-]+$/.test(name)){res.writeHead(404).end();return}
 if(failAsset&&root===after&&name==='core.mjs'){failedRequests++;res.writeHead(503).end();return}
 try{const data=await readFile(resolve(root,name));res.writeHead(200,{'Content-Type':mime[extname(name)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data)}catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='https://localhost:'+server.address().port+'/';
const waitReady=async(p)=>{await p.locator('#grid .day').first().waitFor();await p.waitForFunction(()=>!document.querySelector('#add').disabled);};
async function setDate(p,date='2026-12-09'){await p.locator('#jump').click();await p.locator('#jumpDate').fill(date);await p.locator('#jumpForm .save').click();await p.locator('#dateDialog').waitFor({state:'hidden'});}
async function noOverflow(p){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'document overflow');}
async function filterTextFits(p){
 const measures=await p.evaluate(()=>{
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  return ['search','filter'].map(id=>{
   const el=document.getElementById(id),s=getComputedStyle(el),t=id==='search'?el.placeholder:el.selectedOptions[0].textContent;
   const font=id==='search'?getComputedStyle(el,'::placeholder'):s;
   ctx.font=[font.fontStyle,font.fontWeight,font.fontSize,font.fontFamily].join(' ');
   return {id,text:t,needed:ctx.measureText(t).width,available:el.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)};
  });
 });
 for(const m of measures)assert.ok(m.available>=m.needed+6,JSON.stringify(m));
}
async function capture(p,name){await p.screenshot({path:'qa-evidence/'+name+'.png',fullPage:true});}
async function exercise(engine,name,width){root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{const ctx=await browser.newContext({viewport:{width,height:852},deviceScaleFactor:1,ignoreHTTPSErrors:true,locale:'ru-RU',serviceWorkers:'block'});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p);assert.equal(await p.locator('.version-label').textContent(),'0.4.8');assert.equal(await p.locator('#openData').count(),0);
 for(const [mode,count,label] of [['month',42,'Предыдущий месяц'],['week',7,'Предыдущая неделя'],['day',1,'Предыдущий день'],['year',12,'Предыдущий год']]){await p.locator('[data-mode='+mode+']').click();assert.equal(await p.locator('#grid button').count(),count);assert.equal(await p.locator('#prev').getAttribute('aria-label'),label);await noOverflow(p);await filterTextFits(p);if(mode==='week')assert.match((await p.locator('#month').textContent()).replace(/\s+/gu,' '),/^7–13 дек\. 2026 г\.$/u);if(mode==='year')assert.equal(await p.locator('.mini small').first().evaluate(el=>getComputedStyle(el).textTransform),'none');await capture(p,name+'-'+width+'-'+mode);}
 await p.locator('[data-mode=week]').click();await setDate(p,'2026-12-30');const crossYear=(await p.locator('#month').textContent()).replace(/\s+/gu,' ');assert.match(crossYear,/28 дек\. 2026 г\. — 3 янв\. 2027 г\./u);await noOverflow(p);await capture(p,name+'-'+width+'-week-cross-year');await setDate(p,'2026-04-30');assert.equal((await p.locator('#month').textContent()).replace(/\s+/gu,' '),'27 апр. — 3 мая 2026 г.');await noOverflow(p);await capture(p,name+'-'+width+'-week-cross-month');await setDate(p,'2026-12-09');await p.locator('[data-mode=month]').click();
 for(const id of ['prev','next','add','jump']){const result=await p.locator('#'+id).evaluate(el=>{const s=el.querySelector('svg'),r=s.getBoundingClientRect(),b=el.getBoundingClientRect();return {center:Math.abs(r.y+r.height/2-b.y-b.height/2),height:b.height}});assert.ok(result.center<=1.5,id+' vertical center');assert.ok(result.height>=44,id+' target height');}
 await p.locator('#add').click();await p.locator('#title').fill('QA событие');await p.locator('#allDay').check();await capture(p,name+'-'+width+'-editor');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),1);
 const baseline=await p.locator('.day').evaluateAll(nodes=>{const a=nodes.find(x=>x.dataset.date==='2026-12-09'),b=nodes.find(x=>x.dataset.date==='2026-12-10');const offset=x=>x.querySelector('.day-number').getBoundingClientRect().top-x.getBoundingClientRect().top;return Math.abs(offset(a)-offset(b));});assert.ok(baseline<1,'day labels misaligned');
 await p.locator('.event').first().click();await p.locator('#title').fill('QA изменено');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.match(await p.locator('.event').first().textContent(),/QA изменено/);await p.locator('#search').fill('QA');await noOverflow(p);await filterTextFits(p);await capture(p,name+'-'+width+'-filtered');await p.locator('#clearFilters').click();assert.equal(await p.locator('#search').inputValue(),'');
 await p.locator('#dataPanel summary').click();assert.ok(await p.locator('#dataPanel').evaluate(x=>x.open));await noOverflow(p);assert.equal(await p.locator('#chooseBackup').textContent(),'Выбрать файл');assert.equal(await p.locator('#chooseBackup').isEnabled(),true);assert.equal(await p.locator('#importBackup').isHidden(),true);const chooserPromise=p.waitForEvent('filechooser');await p.locator('#chooseBackup').click();const chooser=await chooserPromise;await chooser.setFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});await p.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Импорт отменён'));assert.equal(await p.locator('.event').count(),1);await capture(p,name+'-'+width+'-backup');
 await p.locator('.event').first().click();p.once('dialog',d=>d.accept());await p.locator('#remove').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),0);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',name,width);
 }finally{await browser.close()}}
try{
 root=before;const b=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU'});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p);await capture(p,'before-0.4.7-month');await p.locator('#add').click();await capture(p,'before-0.4.7-editor');await ctx.close()}finally{await b.close()}
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await exercise(engine,name,w);
 root=before;const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.4.8')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.4.7')&&!k.includes('g-calendar-web-0.4.8')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.4.7');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.4.7');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.4.7');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.4.8',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);await ctx.setOffline(true);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.4.8')&&!k.includes('g-calendar-web-0.4.7')}));console.log('PASS update 0.4.7 -> 0.4.8, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
}finally{await new Promise(r=>server.close(r))}
