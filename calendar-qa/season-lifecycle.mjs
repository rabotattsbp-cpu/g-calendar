import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
const source=await readFile(new URL('../seasonal/season-runtime.mjs',import.meta.url),'utf8');
let passed=0;
function check(name,condition,detail){assert.ok(condition,name+' '+JSON.stringify(detail??''));passed++;console.log('PASS',name)}
for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
 const browser=await engine.launch();
 try{for(const width of [320,360,393,430,680]){
  const label=name+' '+width,ctx=await browser.newContext({viewport:{width,height:852},deviceScaleFactor:3,reducedMotion:'no-preference'});const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.setContent('<style>body{margin:0}#wrap{position:relative;width:100%;height:230px}canvas{position:absolute;inset:0;width:100%;height:230px;pointer-events:none}button{position:relative;z-index:1}#spacer{height:1500px}</style><div id="wrap"><canvas id="c" aria-hidden="true"></canvas><button id="control" onclick="window.clicked=true">Test</button></div><div id="spacer"></div>');
  await p.addScriptTag({type:'module',content:source+`
   window.c=document.getElementById('c');window.events={create:0,frost:0,draw:0,release:0,dt:0,errors:[]};
   window.renderer={create(v,prev){events.create++;return {v}},frost(ctx,v,s){events.frost++;ctx.fillRect(0,0,1,1)},draw(ctx,{dt,view,scene,frost,static:still}){events.draw++;events.dt=Math.max(events.dt,dt);ctx.drawImage(frost,0,0,view.width,view.height);for(let i=0;i<60;i++)ctx.fillRect((i*7)%view.width,i*3,1,1)},release(s){events.release++}};
   window.mountSeason=mountSeason;window.WINTER03=WINTER03;window.handle=mountSeason(c,renderer,{onError:e=>events.errors.push(String(e))});
  `});
  const stats=()=>p.evaluate(()=>window.handle.stats());
  await p.waitForFunction(()=>window.handle?.stats().frames>=5);
  let s=await stats();check(label+' DPR and height',s.width===width*2&&s.height===460,s);check(label+' first frost texture',s.frostBuilds===1,s);check(label+' bounded backing stores',s.rgbaBytes===width*2*460*8,s);
  await p.locator('#control').click();check(label+' control passes through',await p.evaluate(()=>window.clicked===true));
  check(label+' duplicate mount',await p.evaluate(()=>mountSeason(c,renderer)===handle));
  await p.evaluate(()=>{for(let i=0;i<40;i++)window.dispatchEvent(new Event('resize'))});await p.waitForTimeout(300);check(label+' unchanged resize', (await stats()).frostBuilds===1);
  await p.evaluate(()=>{for(let i=0;i<30;i++){document.getElementById('wrap').style.width=(200+i)+'px';window.dispatchEvent(new Event('resize'))}});await p.waitForTimeout(350);s=await stats();check(label+' resize storm',s.frostBuilds===2&&s.width===458,s);
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));s=await stats();await p.waitForTimeout(180);let t=await stats();check(label+' pagehide paused',t.frames===s.frames&&!t.pendingFrame&&!t.pendingResize,t);
  await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await p.waitForFunction(n=>handle.stats().frames>n,s.frames);check(label+' pageshow cache',(await stats()).frostBuilds===2);
  await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(200);s=await stats();await p.waitForTimeout(200);check(label+' reduced motion static',!s.pendingFrame&&(await stats()).frames===s.frames,s);
  await p.evaluate(()=>{document.getElementById('wrap').style.width='210px';window.dispatchEvent(new Event('resize'))});await p.waitForTimeout(350);t=await stats();check(label+' reduced resize one render',t.frostBuilds===3&&t.frames===s.frames+1,t);
  await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForFunction(n=>handle.stats().frames>n,s.frames+2);
  await p.evaluate(()=>window.scrollTo(0,1000));await p.waitForFunction(()=>!handle.stats().active&&!handle.stats().pendingFrame);s=await stats();await p.waitForTimeout(180);check(label+' real offscreen pause',(await stats()).frames===s.frames);
  await p.evaluate(()=>window.scrollTo(0,0));await p.waitForFunction(n=>handle.stats().frames>n,s.frames);check(label+' return reuses cache',(await stats()).frostBuilds===3);
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))});s=await stats();await p.waitForTimeout(180);t=await stats();check(label+' synthetic visibility pause',t.frames===s.frames&&!t.pendingFrame,t);
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await p.waitForFunction(n=>handle.stats().frames>n,s.frames);
  check(label+' bounded dt',await p.evaluate(()=>events.dt<=.05));
  await p.evaluate(()=>{handle.destroy();handle.destroy()});s=await stats();await p.waitForTimeout(180);check(label+' cleanup',s.disposed&&s.rgbaBytes===0&&!s.pendingFrame&&!s.pendingResize&&await p.evaluate(()=>c.width===0&&c.height===0&&events.release===events.create),s);
  check(label+' no script errors',errors.length===0&&await p.evaluate(()=>events.errors.length===0),errors);
  await p.evaluate(()=>{window.handle=mountSeason(c,renderer)});await p.waitForFunction(()=>handle.stats().frames>1);check(label+' remount',(await stats()).frostBuilds===1);await p.evaluate(()=>handle.destroy());await ctx.close();
 }}finally{await browser.close()}
}
console.log('Synthetic renderer lifecycle checks passed:',passed);
