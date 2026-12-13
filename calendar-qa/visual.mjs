import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
const before=resolve(process.argv[2]||'/tmp/g-calendar-before/calendar'),after=resolve(process.argv[3]||'calendar');
await mkdir('qa-evidence',{recursive:true});
let root=before,failAsset=false,failedRequests=0,failName='core.mjs';
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer({key:await readFile('/tmp/g-calendar-key.pem'),cert:await readFile('/tmp/g-calendar-cert.pem')},async(req,res)=>{
 const path=new URL(req.url,'https://localhost').pathname;const name=path==='/'?'index.html':path.slice(1);
 if(!/^[a-zA-Z0-9._-]+$/.test(name)){res.writeHead(404).end();return}
 if(failAsset&&root===after&&name===failName){failedRequests++;res.writeHead(503).end();return}
 try{const data=await readFile(resolve(root,name));res.writeHead(200,{'Content-Type':mime[extname(name)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data)}catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='https://localhost:'+server.address().port+'/';
const waitReady=async(p)=>{await p.locator('#grid .day').first().waitFor();await p.waitForFunction(()=>!document.querySelector('#add').disabled);};
async function chooseWheel(p,key,target){
 const el=p.locator('#jump'+key);const n=Number(await el.getAttribute('aria-valuenow'));const delta=target-n;const step=await el.evaluate(x=>parseFloat(getComputedStyle(x).getPropertyValue('--wheel-row')));assert.equal(step,34);
 if(delta!==0){const box=await el.boundingBox();await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.wheel(0,delta*step)}
 await p.waitForFunction(([key,target])=>Number(document.getElementById('jump'+key).getAttribute('aria-valuenow'))===target,[key,target]);
 await p.waitForFunction(([key,target])=>{const el=document.getElementById('jump'+key);return Math.abs(el.scrollTop-(target-Number(el.getAttribute('aria-valuemin')))*parseFloat(getComputedStyle(el).getPropertyValue('--wheel-row')))<1},[key,target]);
}
async function setDate(p,date='2026-12-09'){await p.locator('#jump').click();if(await p.locator('#jumpYear').count()){const [year,month,day]=date.split('-').map(Number);await chooseWheel(p,'Year',year);await chooseWheel(p,'Month',month);await chooseWheel(p,'Day',day);assert.equal(await p.locator('#jumpDate').inputValue(),date)}else await p.locator('#jumpDate').fill(date);await p.locator('#jumpForm .save').click();await p.locator('#dateDialog').waitFor({state:'hidden'});}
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
async function modeCapsuleState(p){return p.locator('#modes').evaluate(nav=>{const b=nav.getBoundingClientRect(),s=getComputedStyle(nav),p=getComputedStyle(nav,'::before'),active=nav.querySelector('[aria-pressed=true]').getBoundingClientRect(),left=parseFloat(p.left),right=parseFloat(p.right),origin=b.left+parseFloat(s.borderLeftWidth),inside=b.width-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth);return {left,right,width:inside-left-right,expectedLeft:active.left-origin,expectedRight:origin+inside-active.right,expectedWidth:active.width,inside,pressed:nav.querySelectorAll('[aria-pressed=true]').length,duration:p.transitionDuration}})}
async function waitModeCapsule(p){await p.waitForFunction(()=>{const n=document.querySelector('#modes'),b=n.getBoundingClientRect(),s=getComputedStyle(n),a=n.querySelector('[aria-pressed=true]').getBoundingClientRect(),c=getComputedStyle(n,'::before');return Math.abs(b.left+parseFloat(s.borderLeftWidth)+parseFloat(c.left)-a.left)<.5&&Math.abs(b.right-parseFloat(s.borderRightWidth)-parseFloat(c.right)-a.right)<.5&&Math.abs(b.width-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth)-parseFloat(c.left)-parseFloat(c.right)-a.width)<.5});}
async function testLiquidCapsule(p,name,width,reduced=false){
 const select=async m=>{await p.locator('[data-mode='+m+']').click();await waitModeCapsule(p)};
 await select('month');const base=await modeCapsuleState(p);
 assert.ok(Math.abs(base.width-base.expectedWidth)<1.5,JSON.stringify(base));
 for(const [from,to] of [['month','year'],['year','month'],['month','day'],['day','week'],['week','year']]){
  await select(from);
  const frames=await p.evaluate(async target=>{
   const n=document.querySelector('#modes'),b=n.getBoundingClientRect(),s=getComputedStyle(n),inside=b.width-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth),read=()=>{const p=getComputedStyle(n,'::before'),left=parseFloat(p.left),right=parseFloat(p.right);return {left,right,width:inside-left-right}};
   const samples=[read()];n.querySelector('[data-mode='+target+']').click();
   const start=performance.now();while(performance.now()-start<390){await new Promise(requestAnimationFrame);samples.push(read())}return samples
  },to);
  const last=frames.at(-1),first=frames[0],distance=Math.abs(last.left-first.left);
  assert.ok(frames.every(f=>f.width>0&&f.left>=-1&&f.right>=-1),JSON.stringify(frames));
  if(!reduced){assert.ok(frames.some(f=>f.width>base.expectedWidth+5),'capsule must stretch');assert.ok(frames.some(f=>Math.abs(f.left-first.left)>2&&Math.abs(f.left-last.left)>2),'capsule must pass through intermediate positions');assert.ok(distance>10)}
  await waitModeCapsule(p);assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),to);
 }
 // Interruption must retarget one capsule instead of replaying old transitions.
 await p.evaluate(async()=>{const n=document.querySelector('#modes');for(const mode of ['day','year','week','month']){n.querySelector('[data-mode='+mode+']').click();await new Promise(r=>setTimeout(r,45))}});
 await waitModeCapsule(p);const final=await modeCapsuleState(p);assert.equal(final.pressed,1);assert.ok(Math.abs(final.width-final.expectedWidth)<1.5,JSON.stringify(final));assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'month');
 if(reduced)assert.match(final.duration,/^0s/);console.log('PASS liquid capsule',name,width,reduced?'reduced motion':'stretch, reverse, long jump, rapid retarget, aligned final state');
}
async function testImmediateCapsule(p,name,width){
 await p.locator('[data-mode=month]').click();await waitModeCapsule(p);
 const before=await modeCapsuleState(p),target=p.locator('[data-mode=week]'),b=await target.boundingBox();
 await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();
 assert.equal(await p.locator('#modes').getAttribute('data-selected-index'),'1','preview begins before pointerup');
 assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'month','calendar mode commits on release');
 const style=await target.evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,filter:s.filter,shadow:s.boxShadow,tap:s.webkitTapHighlightColor}});
 assert.deepEqual(style,{background:'rgba(0, 0, 0, 0)',filter:'none',shadow:'none',tap:'rgba(0, 0, 0, 0)'});
 await p.waitForFunction(left=>Math.abs(parseFloat(getComputedStyle(document.querySelector('#modes'),'::before').left)-left)>2,before.left,{timeout:1000});
 await capture(p,name+'-'+width+'-'+await p.locator('html').getAttribute('data-theme')+'-capsule-held');
 await p.mouse.up();assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'week');await waitModeCapsule(p);
 const month=p.locator('[data-mode=month]'),m=await month.boundingBox();await p.mouse.move(m.x+m.width/2,m.y+m.height/2);await p.mouse.down();assert.equal(await p.locator('#modes').getAttribute('data-selected-index'),'2');await p.mouse.move(m.x+m.width/2,m.y+m.height+30);await p.mouse.up();await waitModeCapsule(p);assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'week');
 // Synthetic touch cancellation exercises the actual pointer handler; no hardware claim.
 await month.dispatchEvent('pointerdown',{pointerId:72,pointerType:'touch',isPrimary:true,button:0,clientX:m.x+m.width/2,clientY:m.y+m.height/2,bubbles:true});assert.equal(await p.locator('#modes').getAttribute('data-selected-index'),'2');
 await month.dispatchEvent('pointercancel',{pointerId:72,pointerType:'touch',isPrimary:true,bubbles:true});await waitModeCapsule(p);assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'week');
 await month.focus();await p.keyboard.press('Enter');await waitModeCapsule(p);assert.equal(await p.locator('#modes [aria-pressed=true]').getAttribute('data-mode'),'month');
 console.log('PASS immediate capsule',name,width,await p.locator('html').getAttribute('data-theme'));
}
async function testEditorRefinement(p,name,width){
 const row=p.locator('#editor .switch-row'),chips=p.locator('#categoryChoices button');
 const s=await row.evaluate(el=>{const c=getComputedStyle(el);return {bg:c.backgroundImage,border:c.borderTopWidth,padding:parseFloat(c.paddingLeft),height:el.getBoundingClientRect().height}});
 assert.equal(s.bg,'none');assert.equal(s.border,'0px');assert.ok(s.padding>=8&&s.height>=44);
 const geometry=await chips.evaluateAll(els=>{const p=els[0].parentElement.getBoundingClientRect(),ctx=document.createElement('canvas').getContext('2d');return {parent:p.width,left:p.left,right:p.right,items:els.map(el=>{const b=el.getBoundingClientRect(),s=getComputedStyle(el);ctx.font=s.font;return {x:b.x,right:b.right,y:b.y,width:b.width,height:b.height,text:ctx.measureText(el.textContent).width,available:el.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),border:s.borderTopColor,pressed:el.getAttribute('aria-pressed')}})}});
 const items=geometry.items;assert.equal(items.length,5);assert.ok(Math.abs(items[0].x-geometry.left)<1&&Math.abs(items[4].right-geometry.right)<1,JSON.stringify(geometry));
 for(const item of items){assert.ok(item.height>=44&&Math.abs(item.y-items[0].y)<1&&Math.abs(item.width-items[0].width)<1&&item.available>=item.text,JSON.stringify(geometry));if(item.pressed==='false')assert.equal(item.border,'rgba(0, 0, 0, 0)')}
 await chips.nth(1).click();assert.equal(await p.locator('#category').inputValue(),'work');assert.equal(await chips.nth(1).getAttribute('aria-pressed'),'true');assert.notEqual(await chips.nth(1).evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)');assert.equal(await chips.nth(1).evaluate(el=>getComputedStyle(el).borderTopColor),await chips.nth(1).evaluate(el=>getComputedStyle(el).color),'selected outline immediately matches category color');assert.equal(await chips.nth(0).evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)','previous category loses outline immediately');await chips.nth(0).click();assert.equal(await chips.nth(0).evaluate(el=>getComputedStyle(el).borderTopColor),await chips.nth(0).evaluate(el=>getComputedStyle(el).color));assert.equal(await chips.nth(1).evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)');
 const rows=await p.evaluate(()=>Array.from(document.querySelectorAll('#editor .editor-row,#editor .switch-row,#editor .editor-time,#editor .event-options,#editor .editor-note')).map(el=>({switchRow:el.classList.contains('switch-row'),height:el.getBoundingClientRect().height,border:getComputedStyle(el).borderTopWidth,radius:getComputedStyle(el).borderRadius,icon:!!el.querySelector('svg[aria-hidden=true]')})));
 assert.ok(rows.length>=8);for(const row of rows){assert.ok(row.height>=44&&row.icon,JSON.stringify(row));assert.equal(row.border,row.switchRow?'0px':'1px');assert.equal(row.radius,row.switchRow?'0px':'13px')}
 assert.equal(await p.locator('#times .editor-label').count(),0);
 assert.equal(await p.locator('#start').getAttribute('aria-label'),'Начало события');
 assert.equal(await p.locator('#end').getAttribute('aria-label'),'Окончание события');
 const geometryFit=await p.evaluate(()=>{const e=document.querySelector('#editor'),n=document.querySelector('#note').getBoundingClientRect(),b=document.querySelector('#form .save').getBoundingClientRect();return {scroll:e.scrollHeight-e.clientHeight,noteBottom:n.bottom,saveTop:b.top,saveBottom:b.bottom,viewport:innerHeight}});
 assert.ok(geometryFit.noteBottom<=geometryFit.saveTop+1&&geometryFit.saveBottom<=geometryFit.viewport+1,JSON.stringify(geometryFit));
 await noOverflow(p);
 await capture(p,name+'-'+width+'-'+await p.locator('html').getAttribute('data-theme')+'-refined-editor');
 console.log('PASS refined editor',name,width,await p.locator('html').getAttribute('data-theme'));
}
async function testPeriodGestures(p,name,width,reduced=false){
 const panel=p.locator('.panel');
 const fire=(type,target,opts)=>target.dispatchEvent(type,{pointerType:'touch',pointerId:91,isPrimary:true,button:0,bubbles:true,cancelable:true,...opts});
 const selected=()=>p.locator('#grid .day[aria-pressed=true]').getAttribute('data-date');
 const snap=()=>p.waitForFunction(()=>!document.querySelector('#grid').classList.contains('period-dragging')&&document.querySelector('#grid').getAnimations().length===0);
 const swipe=async(dx,dy,finish='pointerup')=>{
  const target=p.locator('#grid [aria-pressed=true]'),b=await target.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
  await fire('pointerdown',target,{clientX:x,clientY:y});await fire('pointermove',panel,{clientX:x+dx,clientY:y+dy});
  if(Math.abs(dx)>=65&&Math.abs(dx)>Math.abs(dy)*1.5){
   await p.waitForFunction(()=>document.querySelector('#grid').classList.contains('period-dragging'));
   const shift=await p.locator('#grid').evaluate(el=>parseFloat(el.style.getPropertyValue('--period-drag')));
   assert.ok(reduced?shift===0:Math.sign(shift)===Math.sign(dx)&&Math.abs(shift)<=30);
  }
  await fire(finish,panel,{clientX:x+dx,clientY:y+dy});
  await snap();
 };
 for(const [mode,forward] of [['day','2026-12-10'],['week','2026-12-16'],['month','2027-01-09'],['year','2027']]){
  await p.locator('[data-mode='+mode+']').click();await setDate(p,'2026-12-09');await waitModeCapsule(p);
  await swipe(-90,4);
  if(mode==='year')assert.equal(await p.locator('#month').textContent(),forward);
  else assert.equal(await selected(),forward);
  await swipe(90,4);
  if(mode==='year')assert.equal(await p.locator('#month').textContent(),'2026');
  else assert.equal(await selected(),'2026-12-09');
 }
 await p.locator('[data-mode=month]').click();await waitModeCapsule(p);await setDate(p,'2026-12-09');
 await swipe(-25,2);assert.equal(await selected(),'2026-12-09');
 await swipe(-12,100);assert.equal(await selected(),'2026-12-09');
 await swipe(-90,4,'pointercancel');assert.equal(await selected(),'2026-12-09');
 const target=p.locator('#grid .day[data-date="2026-12-10"]'),b=await target.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 await fire('pointerdown',target,{clientX:x,clientY:y});await p.waitForTimeout(540);
 await fire('pointerup',panel,{clientX:x,clientY:y});
 await p.locator('#editor').waitFor({state:'visible'});assert.equal(await p.locator('#date').inputValue(),'2026-12-10');assert.equal(await p.locator('#title').inputValue(),'');
 await capture(p,name+'-'+width+'-quick-create');await p.locator('#cancel').click();await p.locator('#editor').waitFor({state:'hidden'});
 assert.equal(await p.locator('.event').count(),0,'long press must not save without confirmation');
 await setDate(p,'1900-01-01');await swipe(90,4);assert.equal(await selected(),'1900-01-01');
 await setDate(p,'9999-12-31');await swipe(-90,4);assert.equal(await selected(),'9999-12-31');
 await setDate(p,'2026-12-09');
 console.log('PASS period gestures',name,width,reduced?'reduced motion':'axis lock, drag feedback, all four modes, cancel, bounds, quick create');
}
async function appearanceRegression(engine,name,width){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{
 const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',colorScheme:'dark'});
 await ctx.addInitScript(()=>{window.hapticCalls=[];Object.defineProperty(navigator,'vibrate',{configurable:true,value:n=>{window.hapticCalls.push(n);return true}})});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p);
 const theme=()=>p.locator('html').getAttribute('data-theme'),choice=p.locator('#themeChoice'),feedback=p.locator('#hapticChoice');
 const settings=async()=>{if(!await p.locator('#appearancePanel').evaluate(el=>el.open))await p.locator('#appearancePanel summary').click()};
 assert.equal(await theme(),'dark');await settings();assert.equal(await feedback.isChecked(),false);
 await p.locator('#next').click();assert.equal(await p.evaluate(()=>hapticCalls.length),0);await p.locator('#prev').click();
 await settings();await choice.selectOption('light');assert.equal(await theme(),'light');await noOverflow(p);
 assert.equal(await p.locator('html').evaluate(el=>getComputedStyle(el).colorScheme),'light');
 assert.equal(await p.locator('meta[name=theme-color]').getAttribute('content'),'#EFF4F9');
 const pearl=await p.evaluate(()=>{const s=getComputedStyle(document.documentElement),read=sel=>getComputedStyle(document.querySelector(sel));return {tokens:['--bg','--panel','--accent','--white'].map(k=>s.getPropertyValue(k).trim().toUpperCase()),body:read('body').color,panel:read('.panel').backgroundImage,primary:read('#add').backgroundImage,capsule:getComputedStyle(document.querySelector('#modes'),'::before').backgroundImage,search:read('#search').backgroundColor,day:read('.day[aria-pressed=true]').backgroundImage}});
 assert.deepEqual(pearl.tokens,['#EFF4F9','#FFFFFF','#A4C9E9','#152D45']);assert.equal(pearl.body,'rgb(21, 45, 69)');assert.equal(pearl.search,'rgb(255, 255, 255)');for(const image of [pearl.panel,pearl.primary,pearl.capsule,pearl.day])assert.match(image,/linear-gradient/);assert.match(pearl.primary,/164, 201, 233/);assert.match(pearl.day,/164, 201, 233/);
 console.log('PASS Arctic Pearl palette',name,width);
 // Theme changes can animate box-shadow; wait for the intended computed style, not an arbitrary delay.
 await p.waitForFunction(()=>['#prev','#next','#modes'].every(sel=>{const shadow=getComputedStyle(document.querySelector(sel),sel==='#modes'?'::before':null).boxShadow;return shadow.includes('117, 139, 162')&&shadow.includes('166, 190, 211')&&shadow.includes('0px -1px 0px')&&shadow.includes(sel==='#modes'?'0px 3px 8px':'0px 4px 9px')}),{},{timeout:3000});
 const navContrast=await p.evaluate(()=>{
  const style=(sel,pseudo)=>getComputedStyle(document.querySelector(sel),pseudo);
  const lum=rgb=>{const c=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2]};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  const rgb=str=>[...str.matchAll(/rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\)/g)].map(m=>m.slice(1).map(Number));
  const lowerEdge=[117,139,162],lightOutline=[166,190,211],outer=[[229,239,247],[242,247,252],[255,255,255]];
  const mode=style('#modes','::before'),prev=style('#prev'),next=style('#next');
  const label=rgb(style('#modes [aria-pressed=true]').color)[0],arrow=rgb(prev.color)[0];
  return {capsule:mode.backgroundImage,prev:prev.backgroundImage,next:next.backgroundImage,shadows:[mode.boxShadow,prev.boxShadow,next.boxShadow],edge:Math.min(...outer.map(c=>ratio(lowerEdge,c))),outline:Math.min(...outer.map(c=>ratio(lightOutline,c))),label:Math.min(...rgb(mode.backgroundImage).map(c=>ratio(label,c))),arrow:Math.min(...rgb(prev.backgroundImage).map(c=>ratio(arrow,c))),targets:['#prev','#next','#modes [aria-pressed=true]'].map(sel=>{const b=document.querySelector(sel).getBoundingClientRect();return [b.width,b.height]})};
 });
 assert.match(navContrast.capsule,/216, 233, 247/);assert.match(navContrast.capsule,/164, 201, 233/);
 assert.equal(navContrast.prev,navContrast.next);assert.match(navContrast.prev,/220, 235, 247/);assert.match(navContrast.prev,/177, 208, 234/);
 for(const shadow of navContrast.shadows){assert.match(shadow,/rgba?\(117, 139, 162(?:, 1)?\) 0px -1px 0px 0px inset/);assert.match(shadow,/rgba?\(166, 190, 211(?:, 1)?\) 0px 0px 0px 1px inset/);assert.match(shadow,/49, 93, 128/);assert.match(shadow,/0px 3px 8px|0px 4px 9px/)}
 assert.ok(navContrast.edge>=3,JSON.stringify(navContrast));assert.ok(navContrast.outline<navContrast.edge&&navContrast.outline>1,JSON.stringify(navContrast));assert.ok(navContrast.label>=4.5,JSON.stringify(navContrast));assert.ok(navContrast.arrow>=3,JSON.stringify(navContrast));
 for(const [w,h] of navContrast.targets)assert.ok(w>=44&&h>=44);
 console.log('PASS light navigation contrast',name,width,JSON.stringify(navContrast));

 await p.locator('#appearancePanel summary').click();await p.evaluate(()=>scrollTo(0,0));await capture(p,name+'-'+width+'-light-month');await testImmediateCapsule(p,name,width);
 for(const m of ['day','week','year','month']){await p.locator('[data-mode='+m+']').click();await waitModeCapsule(p);await noOverflow(p);await filterTextFits(p)}
 await p.locator('#jump').click();const wheel=await p.locator('.date-wheels').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,selected:getComputedStyle(el.querySelector('[data-current=true]')).color,height:el.getBoundingClientRect().height}));assert.deepEqual(wheel,{bg:'rgb(234, 242, 249)',selected:'rgb(21, 45, 69)',height:102});await chooseWheel(p,'Day',10);await capture(p,name+'-'+width+'-light-wheel');await p.locator('#closeJump').click();await p.locator('#dateDialog').waitFor({state:'hidden'});
 await p.locator('#add').click();await testEditorRefinement(p,name,width);await p.locator('#title').fill('Событие в светлой теме');await p.locator('#allDay').check();await capture(p,name+'-'+width+'-light-editor');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),1);
 await settings();await feedback.check();await p.locator('#appearancePanel summary').click();await p.locator('#next').click();assert.deepEqual(await p.evaluate(()=>hapticCalls),[8]);await p.waitForTimeout(100);await p.locator('#prev').click();assert.deepEqual(await p.evaluate(()=>hapticCalls),[8,8]);
 await p.reload();await waitReady(p);assert.equal(await theme(),'light');assert.equal(await p.locator('.event').count(),1);await settings();assert.equal(await feedback.isChecked(),true);
 await choice.selectOption('system');assert.equal(await theme(),'dark');await p.emulateMedia({colorScheme:'light'});await p.waitForFunction(()=>document.documentElement.dataset.theme==='light');assert.equal(await choice.inputValue(),'system');
 const other=await ctx.newPage();await other.emulateMedia({colorScheme:'light'});await other.goto(url);await waitReady(other);assert.equal(await other.locator('html').getAttribute('data-theme'),'light');await settings();await choice.selectOption('dark');await other.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.equal(await theme(),'dark');assert.equal(await p.locator('.event').count(),1);await other.close();
 await feedback.uncheck();await p.locator('#appearancePanel summary').click();await p.locator('#next').click();assert.equal(await p.evaluate(()=>hapticCalls.length),0);await p.locator('#prev').click();
 assert.deepEqual(errors,[]);await ctx.close();
 const fallback=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 await fallback.addInitScript(()=>{Object.defineProperty(navigator,'vibrate',{configurable:true,value:undefined});localStorage.setItem('g-calendar.appearance.v1','{invalid')});
 const f=await fallback.newPage();await f.goto(url);await waitReady(f);assert.equal(await f.locator('html').getAttribute('data-theme'),'dark');await f.locator('#appearancePanel summary').click();assert.equal(await f.locator('#hapticChoice').isDisabled(),true);assert.match(await f.locator('#hapticNote').textContent(),/не предоставляет/);await f.locator('#themeChoice').selectOption('light');assert.equal(await f.locator('html').getAttribute('data-theme'),'light');await fallback.close();
 console.log('PASS appearance',name,width,'dark, light, system, persistence, cross-tab, data, modal, opt-in mocked vibration, unsupported fallback');
 }finally{await browser.close()}
}
async function exercise(engine,name,width){root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{const ctx=await browser.newContext({viewport:{width,height:852},deviceScaleFactor:1,ignoreHTTPSErrors:true,locale:'ru-RU',serviceWorkers:'block'});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p);assert.equal(await p.locator('.version-label').textContent(),'0.6.0+7');assert.equal(await p.locator('#openData').count(),0);
 for(const [mode,count,label] of [['month',42,'Предыдущий месяц'],['week',7,'Предыдущая неделя'],['day',1,'Предыдущий день'],['year',12,'Предыдущий год']]){await p.locator('[data-mode='+mode+']').click();assert.equal(await p.locator('#grid button').count(),count);assert.equal(await p.locator('#prev').getAttribute('aria-label'),label);await noOverflow(p);await filterTextFits(p);if(mode==='week')assert.match((await p.locator('#month').textContent()).replace(/\s+/gu,' '),/^7–13 дек\. 2026 г\.$/u);if(mode==='year')assert.equal(await p.locator('.mini small').first().evaluate(el=>getComputedStyle(el).textTransform),'none');await waitModeCapsule(p);await capture(p,name+'-'+width+'-'+mode);}
 await testLiquidCapsule(p,name,width);
 await testImmediateCapsule(p,name,width);
 await testPeriodGestures(p,name,width);
 await p.locator('[data-mode=week]').click();await setDate(p,'2026-12-30');const crossYear=(await p.locator('#month').textContent()).replace(/\s+/gu,' ');assert.match(crossYear,/28 дек\. 2026 г\. — 3 янв\. 2027 г\./u);await noOverflow(p);await capture(p,name+'-'+width+'-week-cross-year');await setDate(p,'2026-04-30');assert.equal((await p.locator('#month').textContent()).replace(/\s+/gu,' '),'27 апр. — 3 мая 2026 г.');await noOverflow(p);await capture(p,name+'-'+width+'-week-cross-month');await setDate(p,'2026-12-09');await p.locator('[data-mode=month]').click();
 for(const id of ['prev','next','add','jump']){const result=await p.locator('#'+id).evaluate(el=>{const s=el.querySelector('svg'),r=s.getBoundingClientRect(),b=el.getBoundingClientRect();return {center:Math.abs(r.y+r.height/2-b.y-b.height/2),height:b.height}});assert.ok(result.center<=1.5,id+' vertical center');assert.ok(result.height>=44,id+' target height');}
 await p.locator('#add').click();await testEditorRefinement(p,name,width);await p.locator('#title').fill('QA событие');await p.locator('#allDay').check();await capture(p,name+'-'+width+'-editor');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),1);
 const baseline=await p.locator('.day').evaluateAll(nodes=>{const a=nodes.find(x=>x.dataset.date==='2026-12-09'),b=nodes.find(x=>x.dataset.date==='2026-12-10');const offset=x=>x.querySelector('.day-number').getBoundingClientRect().top-x.getBoundingClientRect().top;return Math.abs(offset(a)-offset(b));});assert.ok(baseline<1,'day labels misaligned');
 await p.locator('.event').first().click();await p.locator('#title').fill('QA изменено');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('main').evaluate(x=>x.inert),false,'background unlocked after save');assert.match(await p.locator('.event').first().textContent(),/QA изменено/);await p.locator('#search').fill('QA');assert.equal(await p.locator('#search').inputValue(),'QA');assert.equal(await p.locator('#clearFilters').isVisible(),true);await noOverflow(p);await filterTextFits(p);await capture(p,name+'-'+width+'-filtered');await p.locator('#clearFilters').click();assert.equal(await p.locator('#search').inputValue(),'');
 await p.locator('#dataPanel summary').click();assert.ok(await p.locator('#dataPanel').evaluate(x=>x.open));await noOverflow(p);assert.equal(await p.locator('#chooseBackup').textContent(),'Выбрать файл');assert.equal(await p.locator('#chooseBackup').isEnabled(),true);assert.equal(await p.locator('#importBackup').isHidden(),true);const chooserPromise=p.waitForEvent('filechooser');await p.locator('#chooseBackup').click();const chooser=await chooserPromise;await chooser.setFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});await p.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Импорт отменён'));assert.equal(await p.locator('.event').count(),1);await capture(p,name+'-'+width+'-backup');
 await p.locator('.event').first().click();p.once('dialog',d=>d.accept());await p.locator('#remove').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),0);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',name,width);
 }finally{await browser.close()}}


async function sheetRegression(engine,name,width,reducedMotion='no-preference'){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{
 const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,locale:'ru-RU',serviceWorkers:'block',reducedMotion});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p);

 if(reducedMotion==='reduce'){await testLiquidCapsule(p,name,width,true);await testPeriodGestures(p,name,width,true);}
 await p.locator('#jump').click();
 assert.equal(await p.locator('#closeJump').evaluate(x=>getComputedStyle(x).color),'rgb(139, 202, 255)');
 assert.equal(await p.locator('#closeJump').evaluate(x=>getComputedStyle(x).borderTopWidth),'0px');
 const wheelGeometry=await p.locator('.date-wheel').evaluateAll(nodes=>nodes.map(el=>{const b=el.getBoundingClientRect(),r=el.querySelector('[data-current=true]').getBoundingClientRect();return {height:b.height,center:Math.abs(b.y+b.height/2-r.y-r.height/2),rows:el.querySelectorAll('.wheel-item').length}}));
 for(const g of wheelGeometry){assert.equal(g.height,102);assert.ok(g.center<1,JSON.stringify(g));assert.ok(g.rows<=9)}
 const luxury=await p.locator('.date-wheels').evaluate(el=>{const s=getComputedStyle(el),b=getComputedStyle(el,'::before'),r=getComputedStyle(el.querySelector('[data-current=true]'));return {border:s.borderTopWidth,bg:s.backgroundColor,band:b.backgroundImage,selected:r.color,weight:r.fontWeight,size:parseFloat(r.fontSize),height:el.getBoundingClientRect().height}});
 assert.equal(luxury.border,'0px');assert.equal(luxury.bg,'rgb(18, 29, 46)');assert.match(luxury.band,/linear-gradient/);assert.equal(luxury.selected,'rgb(244, 248, 255)');assert.equal(luxury.weight,'500');assert.equal(luxury.size,width<=350?17:20);assert.equal(luxury.height,102);
 await capture(p,name+'-'+width+'-date-wheel');
 // Pointer regression in both engines: exercise the exact touch handler, not mouse wheel.
 await chooseWheel(p,'Day',15);
 const touchDay=p.locator('#jumpDay');
 const touchPoint=async(type,x,y,id=71)=>touchDay.dispatchEvent(type,{pointerId:id,pointerType:'touch',isPrimary:true,clientX:x,clientY:y,bubbles:true,cancelable:true});
 const box=await touchDay.boundingBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
 await touchDay.evaluate(el=>{window.retainedWheelRow=el.querySelector('[data-value="15"]')});
 const initial=await touchDay.evaluate(el=>el.scrollTop);
 await touchPoint('pointerdown',cx,cy);await touchPoint('pointermove',cx,cy-19);
 await p.waitForFunction(v=>Math.abs(document.querySelector('#jumpDay').scrollTop-v)<1,initial+19);
 await p.waitForTimeout(260);
 assert.ok(Math.abs(await touchDay.evaluate(el=>el.scrollTop)-(initial+19))<1,'held finger must not snap');
 assert.equal(await touchDay.evaluate(el=>el.querySelector('[data-value="15"]')===window.retainedWheelRow),true,'overlapping row must retain identity');
 await touchPoint('pointermove',cx,cy+12);await p.waitForFunction(v=>Math.abs(document.querySelector('#jumpDay').scrollTop-v)<1,initial-12);
 await touchPoint('pointercancel',cx,cy+12);await p.waitForFunction(v=>Math.abs(document.querySelector('#jumpDay').scrollTop-v)<1,initial);
 assert.equal(await touchDay.getAttribute('aria-valuenow'),'15');
 await touchPoint('pointerdown',cx,cy,72);await touchPoint('pointermove',cx,cy-34,72);await p.waitForFunction(v=>Math.abs(document.querySelector('#jumpDay').scrollTop-v)<1,initial+34);await p.waitForTimeout(130);await touchPoint('pointerup',cx,cy-34,72);
 await p.waitForFunction(v=>Math.abs(document.querySelector('#jumpDay').scrollTop-v)<1,initial+34);assert.equal(await touchDay.getAttribute('aria-valuenow'),'16');
 await touchPoint('pointerdown',cx,cy,73);await touchPoint('pointermove',cx+20,cy+2,73);await touchPoint('pointerup',cx+20,cy+2,73);await p.waitForTimeout(320);assert.equal(await touchDay.getAttribute('aria-valuenow'),'16','horizontal motion must not change date');
 await touchPoint('pointerdown',cx,cy,74);await touchPoint('pointermove',cx,cy-42,74);await touchPoint('pointerup',cx,cy-42,74);await p.waitForTimeout(350);
 const settled=await touchDay.evaluate(el=>({offset:el.scrollTop,value:Number(el.getAttribute('aria-valuenow'))}));assert.ok(settled.value>=17&&settled.value<=22,JSON.stringify(settled));assert.ok(Math.abs(settled.offset-(settled.value-1)*34)<1,'inertia must finish aligned');
 await chooseWheel(p,'Day',9);console.log('PASS touch wheel',name,width,reducedMotion,'hold, stable row, reverse, cancel, slow drag, horizontal rejection, bounded inertia');

 await chooseWheel(p,'Day',31);await chooseWheel(p,'Month',2);assert.equal(await p.locator('#jumpDate').inputValue(),'2026-02-28');
 await p.locator('#jumpYear').press('ArrowDown');await p.locator('#jumpYear').press('ArrowDown');await chooseWheel(p,'Day',29);assert.equal(await p.locator('#jumpDate').inputValue(),'2028-02-29');
 await p.locator('#jumpYear').press('ArrowUp');assert.equal(await p.locator('#jumpDate').inputValue(),'2027-02-28');
 await p.locator('#jumpYear').press('Home');assert.equal(await p.locator('#jumpYear').getAttribute('aria-valuenow'),'1900');await p.locator('#jumpYear').press('End');assert.equal(await p.locator('#jumpYear').getAttribute('aria-valuenow'),'9999');
 await p.locator('#closeJump').click();await p.locator('#dateDialog').waitFor({state:'hidden'});assert.match(await p.locator('#month').textContent(),/Декабрь 2026/i);
 await setDate(p,'2026-12-09');console.log('PASS date wheel',name,width,'scroll, aligned rows, leap year, bounds, cancel');

 const sheet=p.locator('#editor'),handle=p.locator('#sheetHandle'),add=p.locator('#add');
 await p.evaluate(()=>{window.sheetAnimationSeen=false;document.querySelector('#editor').addEventListener('transitionrun',e=>{if(e.propertyName==='transform'&&e.target.id==='editor')window.sheetAnimationSeen=true})});
 await add.click();await sheet.waitFor({state:'visible'});await p.waitForFunction(()=>!document.querySelector('#editor').classList.contains('sheet-enter'));
 if(reducedMotion==='no-preference')await p.waitForFunction(()=>window.sheetAnimationSeen);
 await p.waitForFunction(()=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#editor')).transform).m42)<1);
 assert.equal(await p.locator('#cancel').evaluate(x=>getComputedStyle(x).borderTopWidth),'0px');
 assert.equal(await p.locator('#cancel').evaluate(x=>getComputedStyle(x).color),'rgb(139, 202, 255)');
 assert.equal(await p.locator('#cancel').evaluate(x=>getComputedStyle(x).boxShadow),'none');
 assert.equal(await p.locator('main').evaluate(x=>x.inert),true);
 assert.equal(await p.locator('#editor').evaluate(x=>x.matches(':modal')),true);
 assert.equal(await p.locator('body').evaluate(x=>getComputedStyle(x).overflow),'hidden');
 const handleBox=await handle.boundingBox();assert.ok(handleBox.height>=44,JSON.stringify(handleBox));assert.equal(await handle.evaluate(el=>getComputedStyle(el).minHeight),'48px');
 await handle.focus();
 assert.equal(await handle.evaluate(x=>getComputedStyle(x).outlineStyle),'none');
 assert.equal(await handle.evaluate(x=>getComputedStyle(x).borderTopWidth),'0px');
 assert.equal(await handle.evaluate(x=>getComputedStyle(x).boxShadow),'none');
 const geometry=await p.evaluate(()=>['date','start','end'].map(id=>{
 const i=document.getElementById(id),s=i.parentElement,t=document.getElementById(id+'Value'),a=s.getBoundingClientRect(),b=t.getBoundingClientRect();
 return {id,height:a.height,width:a.width,y:a.y,x:a.x,cx:Math.abs(a.x+a.width/2-b.x-b.width/2),cy:Math.abs(a.y+a.height/2-b.y-b.height/2),line:getComputedStyle(t).lineHeight,numeric:getComputedStyle(t).fontVariantNumeric,text:t.textContent}
 }));
 for(const g of geometry){assert.ok(Math.abs(g.height-46)<1,JSON.stringify(g));assert.ok(g.cx<1&&g.cy<1,JSON.stringify(g));assert.equal(g.line,'20px');assert.match(g.numeric,/tabular-nums/)}
 assert.ok(Math.abs(geometry[1].y-geometry[2].y)<1);assert.ok(Math.abs(geometry[1].width-geometry[2].width)<1);assert.equal(geometry[1].text,'09:00');assert.equal(geometry[2].text,'10:00');assert.match(geometry[0].text,/9.*2026/);
 await p.locator('#start').fill('08:15');assert.equal(await p.locator('#startValue').textContent(),'08:15');
 await p.locator('#start').fill('09:00');await p.locator('#date').fill('2026-12-10');assert.match(await p.locator('#dateValue').textContent(),/10.*2026/);await p.locator('#date').fill('2026-12-09');await handle.focus();
 await noOverflow(p);

 await capture(p,name+'-'+width+'-sheet-new-'+reducedMotion);
 const drag=async dy=>{const b=await handle.boundingBox();await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();await p.mouse.move(b.x+b.width/2,b.y+b.height/2+dy,{steps:8});assert.ok(await sheet.evaluate(x=>new DOMMatrixReadOnly(getComputedStyle(x).transform).m42)>=dy-2);await p.mouse.up()};
 await drag(28);assert.equal(await sheet.evaluate(x=>x.open),true);await p.waitForFunction(()=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#editor')).transform).m42)<1);
 await p.locator('#title').fill('Сохранить черновик');
 p.once('dialog',d=>d.dismiss());await drag(145);assert.equal(await sheet.evaluate(x=>x.open),true);assert.equal(await p.locator('#title').inputValue(),'Сохранить черновик');
 await p.waitForFunction(()=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#editor')).transform).m42)<1);
 p.once('dialog',d=>d.accept());await drag(145);await sheet.waitFor({state:'hidden'});assert.equal(await p.locator('main').evaluate(x=>x.inert),false);
 await add.click();await sheet.waitFor({state:'visible'});await p.locator('#cancel').click();await sheet.waitFor({state:'hidden'});
 await add.click();await sheet.waitFor({state:'visible'});await p.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
 assert.equal(await p.locator('main').evaluate(x=>x.inert),false);assert.equal(await p.locator('body').evaluate(x=>x.classList.contains('event-sheet-open')),false);
 assert.deepEqual(errors,[]);await ctx.close();console.log('PASS sheet',name,width,reducedMotion,'uniform blue close, modal, motion, drag, draft, close');
 }finally{await browser.close()}
}

async function disclosureRegression(engine,name,width,reducedMotion){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',reducedMotion});const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await p.locator('#add').click();await p.waitForFunction(()=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.getElementById('editor')).transform).m42)<1);
 const motion=reducedMotion!=='reduce';
 for(const id of ['eventOptions','eventDetails']){
  const result=await p.evaluate(async({id,motion})=>{const el=document.getElementById(id),sum=el.querySelector('summary'),h=()=>el.getBoundingClientRect().height,closed=h();const sample=async(stall)=>{const values=[h()],times=[],deadline=performance.now()+2500;let previous=performance.now();while(el.hasAttribute('data-disclosure-motion')&&performance.now()<deadline){await new Promise(r=>requestAnimationFrame(()=>{const now=performance.now();times.push(now-previous);previous=now;values.push(h());r()}));if(stall&&values.length===2){const until=performance.now()+220;while(performance.now()<until){/* deliberate one-frame stress */}}}return {values,times,settled:!el.hasAttribute('data-disclosure-motion')}};sum.click();const started=el.hasAttribute('data-disclosure-motion');const opening=await sample(motion),opened=h();sum.click();const closing=el.open;const collapse=await sample(false);return {closed,opened,started,closing,final:h(),open:el.open,samples:opening.values,samplesClose:collapse.values,opening,collapse}}, {id,motion});
  assert.ok(result.opened>result.closed+20,JSON.stringify(result));assert.equal(result.open,false);assert.ok(Math.abs(result.final-result.closed)<1);
  if(motion){assert.equal(result.started,true);assert.equal(result.closing,true);assert.ok(result.opening.settled&&result.collapse.settled,JSON.stringify(result));const range=result.opened-result.closed;for(const [samples,direction] of [[result.samples,1],[result.samplesClose,-1]]){const intermediate=new Set(samples.filter(h=>h>result.closed+2&&h<result.opened-2).map(h=>Math.round(h)));assert.ok(intermediate.size>=3,JSON.stringify(result));for(let k=1;k<samples.length;k++){const delta=direction*(samples[k]-samples[k-1]);assert.ok(delta>=-1&&delta<=range*.25+2,JSON.stringify(result))}}console.log('DISCLOSURE_TIMING',name,width,id,JSON.stringify({openingFrames:result.samples.length,closingFrames:result.samplesClose.length,maxOpeningGap:Math.max(...result.opening.times),maxClosingGap:Math.max(...result.collapse.times)}))}else assert.equal(result.started,false);
  await p.evaluate(id=>{const s=document.querySelector('#'+id+' summary');s.click();s.click();s.click()},id);await p.waitForFunction(id=>{const el=document.getElementById(id);return el.open&&!el.hasAttribute('data-disclosure-motion')},id);await p.locator('#'+id+' summary').click();await p.waitForFunction(id=>!document.getElementById(id).open,id);
 }
 await p.locator('#title').fill('Плавное событие');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.match(await p.locator('.event').first().textContent(),/Плавное событие/);
 for(const id of ['appearancePanel','dataPanel']){const d=p.locator('#'+id);await d.locator('summary').click();await p.waitForFunction(id=>document.getElementById(id).open&&!document.getElementById(id).hasAttribute('data-disclosure-motion'),id);await d.locator('summary').click();await p.waitForFunction(id=>!document.getElementById(id).open,id)}
 await noOverflow(p);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS disclosure intermediate heights, reversal, reduced motion, save and settings',name,width,reducedMotion);
 }finally{await browser.close()}
}
async function disclosureEvidence(){
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});try{for(const [label,dir] of [['before',resolve(process.argv[12])],['after',after]]){root=dir;const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',reducedMotion:'no-preference'});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.locator('#add').click();await p.waitForFunction(()=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.getElementById('editor')).transform).m42)<1);await p.locator('#eventOptions summary').evaluate(e=>e.click());await p.waitForTimeout(100);await p.screenshot({path:'qa-evidence/disclosure-'+label+'-100ms.png'});await ctx.close()}}finally{root=after;await browser.close()}
}
async function seriesRegression(engine,name,width){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{
 const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',acceptDownloads:true});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p,'2026-12-09');
 const cards=()=>p.locator('.event'),options=()=>p.locator('#eventOptions summary').click();
 const open=async title=>{await p.locator('#add').click();await p.locator('#title').fill(title);await p.locator('#allDay').check();await options()};
 const save=async()=>{await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'})};
 await open('Ежедневная серия');await p.locator('#repeat').selectOption('daily');await p.locator('#repeatUntil').fill('2026-12-11');await noOverflow(p);await capture(p,name+'-'+width+'-series-editor');await save();
 assert.equal(await cards().count(),1);
 assert.equal(await p.locator('#grid [data-date="2026-12-10"] .marker').count(),1);
 await setDate(p,'2026-12-10');assert.equal(await cards().count(),1);assert.match(await cards().first().textContent(),/Каждый день/);
 await setDate(p,'2026-12-12');assert.equal(await cards().count(),0);
 await p.locator('#search').fill('Ежедневная серия');assert.equal(await cards().count(),1);await p.locator('#clearFilters').click();
 await setDate(p,'2026-12-10');await cards().first().click();assert.equal(await p.locator('#date').inputValue(),'2026-12-09');assert.equal(await p.locator('#repeatUntil').inputValue(),'2026-12-11');assert.equal(await p.locator('#seriesNotice').isVisible(),true);await p.locator('#title').fill('Серия изменена');
 p.once('dialog',d=>d.dismiss());await p.locator('#form .save').click();await p.waitForFunction(()=>!document.querySelector('#form .save').disabled);assert.equal(await p.locator('#editor').evaluate(el=>el.open),true);
 p.once('dialog',d=>d.accept());await save();assert.match(await cards().first().textContent(),/Серия изменена/);assert.equal(await p.locator('#grid .day[aria-pressed=true]').getAttribute('data-date'),'2026-12-10');
 await setDate(p,'2026-12-31');await open('Поездка');await p.locator('#endDate').fill('2027-01-02');await p.locator('#repeat').selectOption('weekly');await p.locator('#form .save').click();await p.waitForFunction(()=>document.querySelector('#error').textContent.includes('Многодневное'));assert.equal(await p.locator('#editor').evaluate(el=>el.open),true);await p.locator('#repeat').selectOption('none');await save();
 await setDate(p,'2027-01-01');assert.equal(await cards().count(),1);assert.match(await cards().first().textContent(),/Поездка/);await capture(p,name+'-'+width+'-span');
 await setDate(p,'2027-01-03');assert.equal(await cards().count(),0);await setDate(p,'2026-12-09');
 await p.locator('[data-mode=year]').click();await waitModeCapsule(p);assert.equal(await p.locator('.mini small').nth(11).textContent(),'4 события');await p.locator('#next').click();assert.equal(await p.locator('.mini small').first().textContent(),'1 событие');await p.locator('[data-mode=month]').click();await waitModeCapsule(p);await setDate(p,'2026-12-10');
 await p.locator('#dataPanel summary').click();const dp=p.waitForEvent('download');await p.locator('#exportBackup').click();const dl=await dp;assert.equal(await dl.failure(),null);const exported=await readFile(await dl.path()),raw=JSON.parse(exported.toString('utf8'));assert.equal(raw.data.version,3);assert.equal(raw.data.events.length,2,'series must not be duplicated');assert.equal(raw.data.events.find(e=>e.repeat).repeatUntil,'2026-12-11');assert.equal(raw.data.events.find(e=>e.endDate).endDate,'2027-01-02');
 await p.reload();await waitReady(p);await setDate(p,'2026-12-10');assert.match(await cards().first().textContent(),/Серия изменена/);
 // Old application must refuse to read extended state, rather than silently strip new fields.
 root=before;const oldPage=await ctx.newPage();await oldPage.goto(url);await oldPage.waitForFunction(()=>document.body.dataset.storage==='blocked');assert.equal(await oldPage.locator('#add').isDisabled(),true);await oldPage.close();root=after;
 await cards().first().click();p.once('dialog',d=>d.dismiss());await p.locator('#remove').click();assert.equal(await p.locator('#editor').evaluate(el=>el.open),true);
 p.once('dialog',d=>d.accept());await p.locator('#remove').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await cards().count(),0);await setDate(p,'2026-12-11');assert.equal(await cards().count(),0);
 if(!await p.locator('#dataPanel').evaluate(el=>el.open))await p.locator('#dataPanel summary').click();await p.locator('#importMode').selectOption('replace');p.once('dialog',d=>d.accept());await p.locator('#importBackup').setInputFiles({name:'series.json',mimeType:'application/json',buffer:exported});await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Копия восстановлена'));assert.equal(await cards().count(),1);
 p.once('dialog',d=>d.accept());await p.locator('#undoRestore').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Восстановление отменено'));assert.equal(await cards().count(),0);await setDate(p,'2027-01-02');assert.equal(await cards().count(),1);assert.match(await cards().first().textContent(),/Поездка/);
 assert.deepEqual(errors,[]);await ctx.close();console.log('PASS event series',name,width,'recurrence, spans, markers, yearly counts, series edit/delete confirmation, v3 backup, old-client protection, undo');
 }finally{root=after;await browser.close()}
}
async function dataRegression(engine,name){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 const date='2026-12-09',legacy=JSON.stringify({version:1,events:[{id:'legacy-qa',title:'Старое событие',date,start:'09:00',end:'10:00',note:'legacy'}]});
 try{
 const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,locale:'ru-RU',serviceWorkers:'block',acceptDownloads:true});
 await ctx.addInitScript(raw=>{if(localStorage.getItem('g-calendar.events.v1')===null)localStorage.setItem('g-calendar.events.v1',raw)},legacy);
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p);
 assert.equal(await p.locator('.event').count(),1);assert.match(await p.locator('.event').first().textContent(),/Старое событие/);assert.equal(await p.evaluate(()=>localStorage.getItem('g-calendar.events.v1')),legacy);
 await p.locator('#dataPanel summary').click();const dlPromise=p.waitForEvent('download');await p.locator('#exportBackup').click();const dl=await dlPromise;assert.equal(await dl.failure(),null);const exported=await readFile(await dl.path());const raw=JSON.parse(exported.toString('utf8'));assert.equal(raw.format,'g-calendar-backup');assert.equal(raw.data.events.length,1);assert.equal(raw.data.events[0].id,'legacy-qa');assert.equal(raw.data.events[0].note,'legacy');assert.equal(raw.data.events[0].allDay,false);
 async function create(page,title){await page.locator('#add').click();await page.locator('#title').fill(title);await page.locator('#allDay').check();await page.locator('#form .save').click();await page.locator('#editor').waitFor({state:'hidden'})}
 async function status(text){await p.waitForFunction(t=>document.querySelector('#status')?.textContent.includes(t),text)}
 async function importRaw(mode,buffer,accept=true){await p.locator('#importMode').selectOption(mode);p.once('dialog',d=>accept?d.accept():d.dismiss());await p.locator('#importBackup').setInputFiles({name:'qa-backup.json',mimeType:'application/json',buffer})}
 await create(p,'Новое событие');assert.equal(await p.locator('.event').count(),2);
 await importRaw('replace',exported);await status('Копия восстановлена');assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('#undoRestore').isEnabled(),true);await capture(p,name+'-393-restore');
 await p.reload();await waitReady(p);await setDate(p);assert.equal(await p.locator('.event').count(),1);
 if(!await p.locator('#dataPanel').evaluate(x=>x.open))await p.locator('#dataPanel summary').click();assert.equal(await p.locator('#undoRestore').isEnabled(),true);
 p.once('dialog',d=>d.accept());await p.locator('#undoRestore').click();await status('Восстановление отменено');assert.equal(await p.locator('.event').count(),2);assert.equal(await p.locator('#undoRestore').isEnabled(),false);await capture(p,name+'-393-undo');
 const extra={...raw,data:{version:2,events:[{...raw.data.events[0],id:'import-qa',title:'Импортированное событие'}]}};
 const extraBytes=Buffer.from(JSON.stringify(extra));await importRaw('merge',extraBytes);await status('Копия восстановлена');assert.equal(await p.locator('.event').count(),3);
 await importRaw('merge',extraBytes);await p.waitForFunction(()=>!document.querySelector('#add').disabled);assert.equal(await p.locator('.event').count(),3);
 const conflict={...extra,data:{version:2,events:[{...extra.data.events[0],title:'Конфликт'}]}};await p.locator('#importBackup').setInputFiles({name:'conflict.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(conflict))});await status('Конфликт ID');assert.equal(await p.locator('.event').count(),3);
 const previousStorage=await p.locator('#storageInfo').textContent(),badCategory={...extra,data:{version:3,events:[{...extra.data.events[0],id:'bad-category',category:['work']}]}};
 for(const importMode of ['replace','merge']){
  await p.locator('#importMode').selectOption(importMode);
  const onUnexpectedDialog=d=>{void d.dismiss();};let prompts=0;const countPrompt=d=>{prompts++;onUnexpectedDialog(d)};p.on('dialog',countPrompt);
  await p.locator('#importBackup').setInputFiles({name:'invalid-category.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(badCategory))});
  await status('Импорт отменён');await p.waitForFunction(()=>!document.querySelector('#add').disabled);
  p.off('dialog',countPrompt);assert.equal(prompts,0,'invalid import must be rejected before confirmation');assert.equal(await p.locator('.event').count(),3);assert.equal(await p.locator('#storageInfo').textContent(),previousStorage);assert.match(await p.locator('#status').textContent(),/Некорректная категория|Повреждён формат/);
 }
 console.log('PASS invalid category import protection',name);
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await setDate(other);assert.equal(await other.locator('.event').count(),3);
 await p.bringToFront();await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');
 await other.bringToFront();await create(other,'Из другой вкладки');assert.equal(await other.locator('.event').count(),4);await p.bringToFront();
 await p.waitForFunction(()=>document.querySelector('#error')?.textContent.includes('другой вкладке'));assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 await p.locator('#allDay').check();await p.locator('#form .save').click();await p.waitForFunction(()=>document.querySelector('#error')?.textContent.includes('другой вкладке'));assert.equal(await p.locator('#editor').evaluate(x=>x.open),true);
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#editor').waitFor({state:'hidden'});await p.waitForFunction(()=>document.querySelectorAll('.event').length===4);await other.close();
 await p.reload();await waitReady(p);await setDate(p);assert.equal(await p.locator('.event').count(),4);assert.equal(await p.evaluate(()=>localStorage.getItem('g-calendar.events.v1')),legacy);assert.deepEqual(errors,[]);await ctx.close();
 const bad=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});await bad.addInitScript(()=>localStorage.setItem('g-calendar.events.v1','{invalid'));const p2=await bad.newPage();await p2.goto(url);await p2.waitForFunction(()=>document.body.dataset.storage==='blocked');assert.equal(await p2.locator('#add').isDisabled(),true);assert.equal(await p2.evaluate(()=>localStorage.getItem('g-calendar.events.v1')),'{invalid');await bad.close();
 console.log('PASS data regression',name,'legacy migration, export, replace, undo across reload, merge, duplicate and conflict protection, cross-tab draft, corrupt legacy');
 }finally{await browser.close()}
}

async function advancedRegression(engine,name,width){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',acceptDownloads:true});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p,'2026-12-09');
 const cards=()=>p.locator('.event'),save=async()=>{await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'})};
 await p.locator('#add').click();await p.locator('#title').fill('Новая серия');await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#repeatUntil').fill('2026-12-13');await save();
 await setDate(p,'2026-12-10');await cards().first().click();await p.locator('#scope').selectOption('single');assert.equal(await p.locator('#date').inputValue(),'2026-12-10');assert.equal(await p.locator('#repeat').isDisabled(),true);await p.locator('#title').fill('Отдельное событие');await noOverflow(p);await capture(p,name+'-'+width+'-single-occurrence');
 p.once('dialog',d=>d.accept());await save();assert.equal(await cards().count(),1);assert.match(await cards().first().textContent(),/Отдельное событие/);
 await setDate(p,'2026-12-11');await cards().first().click();await p.locator('#scope').selectOption('single');p.once('dialog',d=>d.accept());await p.locator('#remove').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await cards().count(),0);
 await setDate(p,'2026-12-12');assert.match(await cards().first().textContent(),/Новая серия/);await p.reload();await waitReady(p);await setDate(p,'2026-12-10');assert.match(await cards().first().textContent(),/Отдельное событие/);
 await setDate(p,'2026-12-31');await p.locator('#add').click();await p.locator('#title').fill('Ночная поездка');await p.locator('#start').fill('22:30');await p.locator('#end').fill('01:15');await p.locator('#eventOptions summary').click();await p.locator('#endDate').fill('2027-01-02');await noOverflow(p);await capture(p,name+'-'+width+'-timed-span-editor');await save();assert.match(await cards().first().textContent(),/22:30 – 24:00/);
 await setDate(p,'2027-01-01');assert.match(await cards().first().textContent(),/00:00 – 24:00/);await p.locator('[data-mode=day]').click();await waitModeCapsule(p);assert.equal(await p.locator('.slot').count(),1);assert.equal(await p.locator('.slot').evaluate(e=>parseFloat(e.style.height)),1152);await capture(p,name+'-'+width+'-timed-span-day');
 await setDate(p,'2027-01-02');assert.match(await cards().first().textContent(),/00:00 – 01:15/);await setDate(p,'2027-01-03');assert.equal(await cards().count(),0);
 await p.locator('#dataPanel summary').click();const dp=p.waitForEvent('download');await p.locator('#exportBackup').click();const dl=await dp;const bytes=await readFile(await dl.path()),raw=JSON.parse(bytes.toString('utf8'));assert.equal(raw.data.version,4);assert.equal(raw.data.events.length,3);assert.deepEqual(raw.data.events.find(e=>e.repeat).excludedDates,['2026-12-10','2026-12-11']);
 root=resolve(process.argv[5]);const oldPage=await ctx.newPage();await oldPage.goto(url);await oldPage.waitForFunction(()=>document.body.dataset.storage==='blocked');assert.equal(await oldPage.locator('#add').isDisabled(),true);await oldPage.close();root=after;
 await p.locator('#importMode').selectOption('replace');p.once('dialog',d=>d.accept());await p.locator('#importBackup').setInputFiles({name:'advanced.json',mimeType:'application/json',buffer:bytes});await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Копия восстановлена'));await setDate(p,'2026-12-11');assert.equal(await cards().count(),0);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS individual series exceptions, timed multi-day, v4 backup and previous-client protection',name,width);
 }finally{root=after;await browser.close()}
}

async function metadataRegression(engine,name,width){
 root=after;const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{const ctx=await browser.newContext({viewport:{width,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',acceptDownloads:true});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(url);await waitReady(p);await setDate(p,'2026-12-09');
 const cards=()=>p.locator('.event'),save=async()=>{await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'})};
 await p.locator('#add').click();await p.locator('#title').fill('День рождения');await p.locator('#category').selectOption('birthday');assert.equal(await p.locator('#allDay').isChecked(),true);assert.equal(await p.locator('#repeat').inputValue(),'yearly');
 await p.locator('#eventDetails summary').click();await p.locator('#place').fill('Берлин, зал 2');await p.locator('#link').fill('javascript:alert(1)');assert.equal(await p.locator('#openEventLink').isVisible(),false);await p.locator('#form .save').click();assert.equal(await p.locator('#editor').evaluate(el=>el.open),true);
 await p.locator('#link').fill('https://example.com/meet');assert.equal(await p.locator('#openEventLink').getAttribute('href'),'https://example.com/meet');assert.equal(await p.locator('#openEventLink').getAttribute('rel'),'noopener noreferrer');await noOverflow(p);await capture(p,name+'-'+width+'-event-metadata');await save();
 assert.match(await cards().first().textContent(),/Берлин, зал 2/);await p.locator('#search').fill('зал 2');assert.equal(await cards().count(),1);await p.locator('#filter').selectOption('sport');assert.equal(await cards().count(),0);await p.locator('#clearFilters').click();await setDate(p,'2027-12-09');assert.match(await cards().first().textContent(),/День рождения/);
 await cards().first().click();await p.locator('#scope').selectOption('single');await p.locator('#place').fill('Новый зал');p.once('dialog',d=>d.accept());await save();assert.match(await cards().first().textContent(),/Новый зал/);await p.reload();await waitReady(p);await setDate(p,'2027-12-09');await cards().first().click();assert.equal(await p.locator('#link').inputValue(),'https://example.com/meet');await p.locator('#cancel').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.locator('#add').click();await p.locator('#title').fill('Праздник');await p.locator('#category').selectOption('holiday');assert.equal(await p.locator('#repeat').inputValue(),'yearly');await save();
 await p.locator('#dataPanel summary').click();const dp=p.waitForEvent('download');await p.locator('#exportBackup').click();const dl=await dp;const bytes=await readFile(await dl.path()),raw=JSON.parse(bytes.toString('utf8'));assert.equal(raw.data.version,5);assert.equal(raw.data.events.length,3);assert.equal(raw.data.events.find(e=>e.place==='Новый зал').link,'https://example.com/meet');
 root=resolve(process.argv[6]);const oldPage=await ctx.newPage();await oldPage.goto(url);await oldPage.waitForFunction(()=>document.body.dataset.storage==='blocked');assert.equal(await oldPage.locator('#add').isDisabled(),true);await oldPage.close();root=after;
 await p.locator('#importMode').selectOption('replace');p.once('dialog',d=>d.accept());await p.locator('#importBackup').setInputFiles({name:'metadata.json',mimeType:'application/json',buffer:bytes});await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Копия восстановлена'));assert.equal(await cards().count(),2);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS birthdays, holidays, categories, safe links, place and v5 storage',name,width);
 }finally{root=after;await browser.close()}
}


async function seasonal14Regression(){
 const scenarios=[['winter','2026-12-01T00:00:00+01:00',30,0,0],['spring','2026-03-01T00:00:00+01:00',10,0,0],['summer','2026-06-01T00:00:00+02:00',10,0,5],['autumn','2026-09-01T00:00:00+02:00',12,23,0]];
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{for(const width of [320,360,393,430]){root=after;const ctx=await browser.newContext({viewport:{width,height:852},deviceScaleFactor:3,ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',timezoneId:'Europe/Berlin',reducedMotion:'no-preference'});const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.clock.setFixedTime(new Date(scenarios[0][1]));await p.goto(url);await waitReady(p);await p.evaluate(async()=>{window.seasonQA=await import('./seasonal.mjs?v=0.6.0+7')});
 const stats=()=>p.evaluate(()=>seasonQA.seasonStats(document.getElementById('seasonCanvas')));
 const pixels=()=>p.evaluate(()=>{const c=document.querySelector('.gc-season-weather')?.shadowRoot?.querySelector('canvas.weather');if(!c||!c.width)return 0;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n});
 const current=async(s)=>{await p.waitForFunction(s=>{const a=seasonQA.seasonStats(document.getElementById('seasonCanvas'));return a?.season===s&&a.frames>=2&&!a.paused},s,{timeout:15000})};
 assert.equal(await p.locator('#seasonChoice').isChecked(),true);
 for(const [s,date,particles,rain,rays] of scenarios){await p.clock.setFixedTime(new Date(date));await p.evaluate(()=>{dispatchEvent(new Event('focus'));scrollTo(0,0)});await current(s);let a=await stats();assert.equal(a.width,width*2);assert.equal(a.height,460);assert.equal(a.particles,particles);assert.equal(a.rain,rain);assert.equal(a.rays,rays);assert.ok(a.bufferBytes>0&&a.bufferBytes<4*1024*1024,JSON.stringify(a));assert.ok(await pixels()>100);assert.equal(await p.locator('.gc-season-weather').count(),1);assert.equal(await p.locator('#seasonCanvas').evaluate(e=>getComputedStyle(e).pointerEvents),'none');
 const before=await stats(),t0=Date.now();await p.waitForTimeout(1000);a=await stats();const seconds=(Date.now()-t0)/1000;assert.ok(a.frames>before.frames+5,JSON.stringify(a));assert.ok(Number.isFinite(a.drawMs)&&a.drawMs>=before.drawMs);console.log('SEASON14_METRICS',JSON.stringify({name,width,season:s,fps:(a.frames-before.frames)/seconds,drawMs:a.drawMs-before.drawMs,maxDrawMs:a.maxDrawMs,bufferBytes:a.bufferBytes}));
 await p.locator('#add').click();await p.waitForFunction(s=>document.getElementById('editor').dataset.season===s,s);await p.locator('#editor').evaluate(e=>e.scrollTop=0);await p.waitForFunction(()=>!document.getElementById('editor').classList.contains('sheet-enter'));const edge=await p.evaluate(()=>{const host=document.querySelector('.gc-season-edge'),el=host?.shadowRoot?.querySelector('.season-edge'),renew=el?.querySelector('.renew-leaf'),a=renew&&getComputedStyle(renew);return {visible:!!el&&el.getBoundingClientRect().width>0,season:el?.className,svg:!!el?.querySelector('svg'),renew:!!renew,duration:a?.animationDuration,animation:a?.animationName,pointer:host&&getComputedStyle(host).pointerEvents}});assert.ok(edge.visible&&edge.svg&&edge.season.includes(s));assert.equal(edge.pointer,'none');if(s==='winter')assert.equal(edge.renew,false);else{assert.equal(edge.renew,true);assert.match(edge.duration,/22s/);assert.notEqual(edge.animation,'none')}
 await noOverflow(p);await p.locator('#title').fill('Сезон '+s);await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});await current(s);assert.ok(await p.locator('.event').filter({hasText:'Сезон '+s}).count());console.log('PASS Seasonal Edge 14 actual '+s+' canvas and island',name,width);
 }
 await p.evaluate(()=>{for(let i=0;i<35;i++)dispatchEvent(new Event('resize'))});let a=await stats();await p.waitForTimeout(250);assert.equal((await stats()).rebuilds,a.rebuilds);
 await p.evaluate(()=>dispatchEvent(new Event('pagehide')));a=await stats();await p.waitForTimeout(200);assert.equal((await stats()).frames,a.frames);assert.equal((await stats()).pendingFrame,false);assert.equal((await stats()).timer,false);await p.evaluate(()=>dispatchEvent(new Event('pageshow')));await p.waitForFunction(n=>seasonQA.seasonStats(document.getElementById('seasonCanvas')).frames>n,a.frames);
 await p.evaluate(()=>{const spacer=document.createElement('div');spacer.id='seasonQA-spacer';spacer.style.height='1800px';document.body.append(spacer);scrollTo(0,1500)});await p.waitForFunction(()=>seasonQA.seasonStats(document.getElementById('seasonCanvas')).paused);a=await stats();await p.waitForTimeout(200);assert.equal((await stats()).frames,a.frames);assert.equal((await stats()).pendingFrame,false);await p.evaluate(()=>{document.getElementById('seasonQA-spacer').remove();scrollTo(0,0)});await p.waitForFunction(n=>seasonQA.seasonStats(document.getElementById('seasonCanvas')).frames>n,a.frames);
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(250);a=await stats();await p.waitForTimeout(250);assert.equal((await stats()).frames,a.frames);assert.equal((await stats()).pendingFrame,false);assert.ok(await pixels()>100);
 await p.locator('#appearancePanel summary').click();await p.locator('#themeChoice').selectOption('light');await p.evaluate(()=>scrollTo(0,0));await p.waitForFunction(()=>document.documentElement.dataset.theme==='light');assert.ok(await pixels()>100);await p.locator('#themeChoice').selectOption('dark');
 await p.locator('#seasonChoice').uncheck();a=await stats();assert.equal(a.enabled,false);assert.equal(a.pendingFrame,false);assert.equal(a.timer,false);assert.equal(a.bufferBytes,0);assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);
 await p.locator('#add').click();assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);await p.locator('#cancel').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.reload();await waitReady(p);assert.equal(await p.locator('#seasonChoice').isChecked(),false);assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);assert.ok(await p.locator('.event').count());
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);assert.equal(await other.locator('#seasonChoice').isChecked(),false);await p.bringToFront();await p.locator('#appearancePanel summary').click();await p.locator('#seasonChoice').check();await other.waitForFunction(()=>document.getElementById('seasonChoice').checked);await other.close();await p.evaluate(()=>scrollTo(0,0));await p.waitForFunction(()=>!!document.querySelector('.gc-season-weather'));assert.deepEqual(errors,[]);await ctx.close();console.log('PASS Seasonal Edge 14 lifecycle, pause, persistence, cross-tab, theme, event data',name,width);
 }}finally{await browser.close()}}
}
async function seasonMidnightRegression(){
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){const browser=await engine.launch(name==='chromium'?{args:['--ignore-certificate-errors']}:{});
 try{for(const [date,from,to] of [['2026-02-28T23:59:58+01:00','winter','spring'],['2026-05-31T23:59:58+02:00','spring','summer'],['2026-08-31T23:59:58+02:00','summer','autumn'],['2026-11-30T23:59:58+01:00','autumn','winter']]){root=after;const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Europe/Berlin',reducedMotion:'reduce'});const p=await ctx.newPage();await p.clock.install({time:new Date(date)});await p.clock.pauseAt(new Date(date));await p.goto(url);await waitReady(p);assert.equal(await p.locator('#seasonCanvas').getAttribute('data-season'),from);await p.clock.runFor(2500);assert.equal(await p.locator('#seasonCanvas').getAttribute('data-season'),to);await ctx.close();console.log('PASS automatic local midnight',name,from,to)}
 }finally{await browser.close()}}
}
async function seasonal14Evidence(){
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});try{for(const theme of ['dark','light'])for(const [season,date] of [['winter','2026-12-12T12:00:00+01:00'],['spring','2027-04-12T12:00:00+02:00'],['summer','2027-07-12T12:00:00+02:00'],['autumn','2027-10-12T12:00:00+02:00']])for(const [label,dir] of [['before',resolve(process.argv[10])],['after',after]]){root=dir;const ctx=await browser.newContext({viewport:{width:393,height:852},deviceScaleFactor:1,ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',timezoneId:'Europe/Berlin',reducedMotion:'reduce'});await ctx.addInitScript(theme=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme,haptic:false})),theme);const p=await ctx.newPage();await p.clock.setFixedTime(new Date(date));await p.goto(url);await waitReady(p);await p.locator('#add').click();await p.waitForFunction(()=>!document.getElementById('editor').classList.contains('sheet-enter'));await p.locator('#editor').evaluate(e=>e.scrollTop=0);if(label==='after')await p.waitForFunction(s=>document.getElementById('editor').dataset.season===s,season);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:'qa-evidence/seasonal14-'+theme+'-'+season+'-'+label+'-393.png'});await ctx.close()}
 root=resolve(process.argv[11]);const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,reducedMotion:'reduce'});const p=await ctx.newPage();await p.goto(url+'g_seasonal_edge_14.html');for(const season of ['winter','spring','summer','autumn']){await p.locator('label[for=s-'+season+']').click();await p.waitForTimeout(150);await p.screenshot({path:'qa-evidence/seasonal14-original-'+season+'-393.png'})}await ctx.close();
 }finally{root=after;await browser.close()}
}
async function premiumEditorEvidence(){
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});try{
 for(const theme of ['light','dark'])for(const [label,dir] of [['before',resolve(process.argv[9])],['after',after]]){root=dir;const ctx=await browser.newContext({viewport:{width:393,height:852},deviceScaleFactor:1,ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce'});await ctx.addInitScript(theme=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme,haptic:false})),theme);const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p,'2026-12-12');await p.locator('#add').click();await p.waitForFunction(()=>!document.querySelector('#editor').classList.contains('sheet-enter'));await p.locator('#editor').evaluate(e=>e.scrollTop=0);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:'qa-evidence/premium-editor-'+theme+'-'+label+'-393.png'});await ctx.close()}
 }finally{root=after;await browser.close()}
}
async function metadataEvidence(){
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});try{
 for(const [label,dir] of [['before',resolve(process.argv[6])],['after',after]]){root=dir;const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce'});await ctx.addInitScript(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p,'2026-12-09');await p.locator('#add').click();await p.locator('#title').fill('Встреча');if(label==='after'){await p.locator('#eventDetails summary').click();await p.locator('#place').fill('Берлин, зал 2');await p.locator('#link').fill('https://example.com/meet')}await p.locator('#note').scrollIntoViewIfNeeded();await p.screenshot({path:'qa-evidence/metadata-'+label+'-393.png'});await ctx.close()}
 }finally{root=after;await browser.close()}
}
async function scopeEvidence(){
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});try{
 for(const [label,dir] of [['before',resolve(process.argv[5])],['after',after]]){root=dir;const ctx=await browser.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce'});await ctx.addInitScript(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p,'2026-12-09');await p.locator('#add').click();await p.locator('#title').fill('Тренировка');await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});await setDate(p,'2026-12-10');await p.locator('.event').first().click();await p.locator('#editor').evaluate(e=>e.scrollTop=0);await p.screenshot({path:'qa-evidence/occurrence-'+label+'-393.png'});await ctx.close()}
 }finally{root=after;await browser.close()}
}
async function contrastEvidence(){
 const baseline=process.argv[4];if(!baseline)return;
 const browser=await chromium.launch({args:['--ignore-certificate-errors']});
 try{
  const result=[];
  for(const [label,dir] of [['before',resolve(baseline)],['after',after]]){
   root=dir;
   const ctx=await browser.newContext({viewport:{width:393,height:852},deviceScaleFactor:1,ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce'});
   await ctx.addInitScript(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
   const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p,'2026-12-10');await p.locator('[data-mode=month]').click();await waitModeCapsule(p);
   await p.evaluate(()=>scrollTo(0,0));await p.evaluate(()=>document.fonts.ready);
   const layout=await p.evaluate(()=>['#prev','#next','#modes','#modes [aria-pressed=true]','#grid','#add'].map(sel=>{const b=document.querySelector(sel).getBoundingClientRect();return [b.x,b.y,b.width,b.height]}));
   result.push(layout);await p.screenshot({path:'qa-evidence/contrast-'+label+'-393.png'});await ctx.close();
  }
  assert.deepEqual(result[0],result[1],'navigation contrast must not change geometry');
  console.log('PASS equal geometry and comparable 393px light screenshots');
 }finally{await browser.close();root=after}
}
try{
 assert.ok(process.argv[5],'published 0.6.0+1 baseline required');
 assert.ok(process.argv[6],'published 0.6.0+2 baseline required');
 assert.ok(process.argv[7],'previous tested editor baseline required');
 assert.ok(process.argv[8],'premium editor baseline required');
 await disclosureEvidence();
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const width of [320,393,430])await disclosureRegression(engine,name,width,'no-preference');
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])await disclosureRegression(engine,name,393,'reduce');
 await contrastEvidence();await scopeEvidence();await metadataEvidence();await premiumEditorEvidence();await seasonal14Evidence();await seasonal14Regression();await seasonMidnightRegression();
 root=before;const b=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b.newContext({viewport:{width:393,height:852},ignoreHTTPSErrors:true,serviceWorkers:'block',locale:'ru-RU'});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await setDate(p);await capture(p,'before-0.5.4-month');await p.locator('#jump').click();await capture(p,'before-0.5.4-date-dialog');await p.locator('#closeJump').click();await p.locator('#add').click();await capture(p,'before-0.5.4-editor');await ctx.close()}finally{await b.close()}
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await exercise(engine,name,w);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await appearanceRegression(engine,name,w);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])await dataRegression(engine,name);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await seriesRegression(engine,name,w);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await advancedRegression(engine,name,w);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']])for(const w of [320,360,393,430])await metadataRegression(engine,name,w);
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){for(const width of [320,393,430])await sheetRegression(engine,name,width);await sheetRegression(engine,name,393,'reduce')}
{
 root=before;const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.5.4')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.5.4');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.5.4');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.5.4');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.5.4')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);console.log('PASS extended offline save after migration');console.log('PASS update 0.5.4 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
}
assert.ok(process.argv[4],'published baseline required');
{
 root=resolve(process.argv[4]);failedRequests=0;failAsset=false;const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
}
{
 root=resolve(process.argv[5]);failedRequests=0;failAsset=false;const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+1')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0+1');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+1');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+1');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0+1')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0+1 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
}

{
 root=resolve(process.argv[6]);failedRequests=0;failAsset=false;failName='seasonal.mjs';const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+2')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0+2');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+2');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+2');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);await p.waitForFunction(()=>document.querySelector('.gc-season-weather')?.shadowRoot?.querySelector('canvas.weather')?.width===393);assert.ok(await p.evaluate(async()=>{const cache=await caches.open('g-calendar-web-0.6.0+7');return !!(await cache.match(new URL('./seasonal.mjs?v=0.6.0+7',location.href)))}));assert.ok(await p.locator('.gc-season-weather').evaluate(h=>{const c=h.shadowRoot.querySelector('canvas.weather');const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return data.some((v,i)=>i%4===3&&v>0)}));console.log('PASS actual seasonal animation offline and atomic seasonal asset failure');assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0+2')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0+2 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
 {
 root=resolve(process.argv[9]);failedRequests=0;failAsset=false;failName='seasonal.mjs';const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+3')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0+3');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+3');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+3');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);await p.waitForFunction(()=>document.querySelector('.gc-season-weather')?.shadowRoot?.querySelector('canvas.weather')?.width===393);assert.ok(await p.evaluate(async()=>{const cache=await caches.open('g-calendar-web-0.6.0+7');return !!(await cache.match(new URL('./seasonal.mjs?v=0.6.0+7',location.href)))}));assert.ok(await p.locator('.gc-season-weather').evaluate(h=>{const c=h.shadowRoot.querySelector('canvas.weather');const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return data.some((v,i)=>i%4===3&&v>0)}));console.log('PASS actual seasonal animation offline and atomic seasonal asset failure');assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0+3')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0+3 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
 }
 {
 root=resolve(process.argv[10]);failedRequests=0;failAsset=false;failName='seasonal.mjs';const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+4')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0+4');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+4');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+4');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);await p.waitForFunction(()=>document.querySelector('.gc-season-weather')?.shadowRoot?.querySelector('canvas.weather')?.width===393);assert.ok(await p.evaluate(async()=>{const cache=await caches.open('g-calendar-web-0.6.0+7');return !!(await cache.match(new URL('./seasonal.mjs?v=0.6.0+7',location.href)))}));assert.ok(await p.locator('.gc-season-weather').evaluate(h=>{const c=h.shadowRoot.querySelector('canvas.weather');const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return data.some((v,i)=>i%4===3&&v>0)}));console.log('PASS actual seasonal animation offline and atomic seasonal asset failure');assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0+4')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);assert.equal(await p.locator('#seasonChoice').isChecked(),true);await p.locator('#appearancePanel summary').click();await p.locator('#seasonChoice').uncheck();await p.reload();await waitReady(p);assert.equal(await p.locator('#seasonChoice').isChecked(),false);assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);assert.equal(await p.locator('.event').count(),2);console.log('PASS seasonal preference retained on offline reload after upgrade');console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0+4 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
 }
 {
 root=resolve(process.argv[12]);failedRequests=0;failAsset=false;failName='seasonal.mjs';const b2=await chromium.launch({args:['--ignore-certificate-errors']});try{const ctx=await b2.newContext({ignoreHTTPSErrors:true,viewport:{width:393,height:852}});const p=await ctx.newPage();await p.goto(url);await waitReady(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});await setDate(p);await p.locator('#add').click();await p.locator('#title').fill('Сохранить при обновлении');await p.locator('#allDay').check();await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});
 await p.evaluate(()=>localStorage.setItem('g-calendar.appearance.v1',JSON.stringify({theme:'light',haptic:false,seasonal:false})));
 await p.locator('#add').click();await p.locator('#title').fill('Незавершённый черновик');root=after;
 // Simulate interrupted deployment: a required module returns 503.
 failAsset=true;const failureDeadline=Date.now()+45000;
 // A registration update can resolve before installation fetches begin. Observe the actual HTTP failure first.
 await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();try{await r.update()}catch{}});
 while(failedRequests===0&&Date.now()<failureDeadline)await delay(100);
 assert.ok(failedRequests>0,'failed asset was actually requested');
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r&&!r.installing&&!r.waiting&&!(await caches.keys()).includes('g-calendar-web-0.6.0+7')},{},{timeout:45000});
 assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+6')&&!k.includes('g-calendar-web-0.6.0+7')}),'old cache retained; partial cache removed');assert.equal(await p.locator('.version-label').textContent(),'0.6.0+6');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 failAsset=false;
 // A second tab must block activation even after the first editor closes.
 const other=await ctx.newPage();await other.goto(url);await waitReady(other);await p.bringToFront();
 await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{},{timeout:90000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+6');assert.equal(await p.locator('#title').inputValue(),'Незавершённый черновик');
 p.once('dialog',d=>d.accept());await p.locator('#cancel').click();await p.locator('#updateMessage').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#updateMessage')?.textContent.includes('Закрой остальные вкладки'),{},{timeout:40000});assert.equal(await p.locator('.version-label').textContent(),'0.6.0+6');await other.close();await p.bringToFront();
 console.log('PASS failed asset, retained old cache and draft, multi-tab deferral, automatic retry');await p.waitForFunction(()=>document.querySelector('.version-label')?.textContent==='0.6.0+7',{},{timeout:45000});await waitReady(p);assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');await ctx.setOffline(true);await p.reload();await waitReady(p);assert.equal(await p.locator('#seasonChoice').isChecked(),false);assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);await p.locator('#appearancePanel summary').click();await p.locator('#seasonChoice').check();await p.evaluate(()=>scrollTo(0,0));await p.waitForFunction(()=>document.querySelector('.gc-season-weather')?.shadowRoot?.querySelector('canvas.weather')?.width===393);await p.locator('#appearancePanel summary').click();assert.ok(await p.evaluate(async()=>{const cache=await caches.open('g-calendar-web-0.6.0+7');return !!(await cache.match(new URL('./seasonal.mjs?v=0.6.0+7',location.href)))}));assert.ok(await p.locator('.gc-season-weather').evaluate(h=>{const c=h.shadowRoot.querySelector('canvas.weather');const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return data.some((v,i)=>i%4===3&&v>0)}));console.log('PASS actual seasonal animation offline and atomic seasonal asset failure');assert.equal(await p.locator('.event').count(),1);assert.equal(await p.locator('html').getAttribute('data-theme'),'light');assert.ok(await p.evaluate(async()=>{const k=await caches.keys();return k.includes('g-calendar-web-0.6.0+7')&&!k.includes('g-calendar-web-0.6.0+6')}));await p.locator('#add').click();await p.locator('#title').fill('Офлайн серия');await p.locator('#allDay').check();await p.locator('#eventOptions summary').click();await p.locator('#repeat').selectOption('daily');await p.locator('#form .save').click();await p.locator('#editor').waitFor({state:'hidden'});assert.equal(await p.locator('.event').count(),2);await p.reload();await waitReady(p);assert.equal(await p.locator('.event').count(),2);assert.equal(await p.locator('#seasonChoice').isChecked(),true);await p.locator('#appearancePanel summary').click();await p.locator('#seasonChoice').uncheck();await p.reload();await waitReady(p);assert.equal(await p.locator('#seasonChoice').isChecked(),false);assert.equal(await p.locator('.gc-season-weather,.gc-season-edge').count(),0);assert.equal(await p.locator('.event').count(),2);console.log('PASS seasonal preference retained on offline reload after upgrade');console.log('PASS extended offline save after migration');console.log('PASS update 0.6.0+6 -> 0.6.0+7, open editor protection, saved event, offline reload');await ctx.close()}finally{await b2.close()}
 }
}

}finally{await new Promise(r=>server.close(r))}
