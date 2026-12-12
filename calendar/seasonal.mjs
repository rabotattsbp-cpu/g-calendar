// GC Winter 03: seasonal lifecycle and parameter-matched reconstruction. Original prototype source not recovered.
export const SEASONS=Object.freeze(['winter','spring','summer','autumn']);
export const WINTER03=Object.freeze({height:230,particles:60,shaped:18,variants:3,minSpeed:6,maxSpeed:20,maxDpr:2,background:'#101B29'});
const mounted=new WeakMap();
const MAX_WIDTH=2048, RESIZE_MS=120, FRAME_MS=16;
export function mountSeason(canvas,renderer,{season='winter',env=globalThis,config=WINTER03,onError=()=>{}}={}){
 if(!SEASONS.includes(season)||!canvas||typeof canvas.getContext!=='function'||!['create','frost','draw'].every(k=>typeof renderer?.[k]==='function'))throw Error('Invalid seasonal renderer');
 if(season!=='winter'&&config===WINTER03)throw Error('Explicit configuration required for another season');
 if(!Number.isFinite(config.height)||config.height<=0||config.height>230||!Number.isFinite(config.maxDpr)||config.maxDpr<=0||config.maxDpr>2)throw Error('Invalid canvas limits');
 const prior=mounted.get(canvas);if(prior?.renderer===renderer&&prior.season===season&&prior.config===config)return prior.handle;prior?.handle.destroy();
 const doc=canvas.ownerDocument,ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas 2D unavailable');
 const frost=doc.createElement('canvas'),fctx=frost.getContext('2d');if(!fctx)throw Error('Frost canvas unavailable');
 const reduced=env.matchMedia('(prefers-reduced-motion: reduce)');
 let dead=false,offscreen=false,pagePaused=false,dirty=true,raf=null,timer=null,last=null,view=null,scene=null,ro=null,io=null,resolution=null,frames=0,builds=0,drawMs=0,maxDrawMs=0;
 const listen=(target,type,fn)=>{target.addEventListener(type,fn);return()=>target.removeEventListener(type,fn)};
 const clean=[];const mlisten=(mq,fn)=>{if(mq.addEventListener)return listen(mq,'change',fn);mq.addListener(fn);return()=>mq.removeListener(fn)};
 let unwatchDpr=()=>{};
 const active=()=>!dead&&!pagePaused&&!doc.hidden&&!offscreen;
 function cancel(){if(raf!==null)env.cancelAnimationFrame(raf);raf=null;if(timer!==null)env.clearTimeout(timer);timer=null;last=null;dirty=true}
 function schedule(){if(active()&&raf===null&&(dirty||!reduced.matches)&&(!view||view.width>0))raf=env.requestAnimationFrame(tick)}
 function measure(){const width=canvas.getBoundingClientRect().width,height=config.height;if(!Number.isFinite(width)||width<=0)return null;const dpr=Math.min(config.maxDpr,Math.max(1,env.devicePixelRatio||1),MAX_WIDTH/width),w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));return {width,height,dpr,w,h}}
 function same(a,b){return !!(a&&b&&a.width===b.width&&a.height===b.height&&a.w===b.w&&a.h===b.h)}
 function resize(){const measured=measure();if(same(view,measured))return;dirty=true;if(!active())return;if(!view){schedule();return}if(timer!==null)env.clearTimeout(timer);timer=env.setTimeout(()=>{timer=null;schedule()},RESIZE_MS)}
 function watchDpr(){unwatchDpr();resolution=env.matchMedia(`(resolution: ${env.devicePixelRatio||1}dppx)`);unwatchDpr=mlisten(resolution,()=>{watchDpr();resize()})}
 function changed(){if(active()){dirty=true;schedule()}else cancel()}
 function geometry(){
  const measured=measure();if(!measured)return null;if(same(view,measured))return view;const {width,height,dpr,w,h}=measured;
  const next=Object.freeze({width,height,w,h,dpr,scaleX:w/width,scaleY:h/height,config});
  const previous=scene;const nextScene=renderer.create(next,previous);scene=nextScene;if(previous!==null&&previous!==nextScene)renderer.release?.(previous);
  canvas.width=w;canvas.height=h;frost.width=w;frost.height=h;
  fctx.setTransform(next.scaleX,0,0,next.scaleY,0,0);fctx.clearRect(0,0,width,height);renderer.frost(fctx,next,scene);builds++;view=next;return view;
 }
 function tick(now){
  raf=null;if(!active())return;
  try{
   const redraw=dirty&&timer===null;if(redraw){dirty=false;if(!geometry()){view=null;last=null;return}}
   if(!view)return;
   if(reduced.matches&&!redraw)return;
   if(!redraw&&last!==null&&now-last<FRAME_MS){schedule();return}
   const dt=reduced.matches||last===null?0:Math.max(0,Math.min(.05,(now-last)/1000));last=reduced.matches?null:now;
   ctx.setTransform(view.scaleX,0,0,view.scaleY,0,0);ctx.clearRect(0,0,view.width,view.height);
   const start=env.performance.now();renderer.draw(ctx,{dt,view,scene,frost,static:reduced.matches});const elapsed=env.performance.now()-start;drawMs+=elapsed;maxDrawMs=Math.max(maxDrawMs,elapsed);frames++;
   if(!reduced.matches)schedule();
  }catch(error){destroy();onError(error)}
 }
 function destroy(){if(dead)return;dead=true;cancel();ro?.disconnect();io?.disconnect();unwatchDpr();for(const fn of clean.splice(0))fn();try{if(scene!==null)renderer.release?.(scene)}finally{scene=null;view=null;canvas.width=0;canvas.height=0;frost.width=0;frost.height=0;if(mounted.get(canvas)?.handle===handle)mounted.delete(canvas)}}
 const handle=Object.freeze({destroy,stats:()=>Object.freeze({season,frames,frostBuilds:builds,drawMs,maxDrawMs,pendingFrame:raf!==null,pendingResize:timer!==null,disposed:dead,active:active(),width:view?.w??0,height:view?.h??0,rgbaBytes:view?view.w*view.h*8:0})});
 mounted.set(canvas,{renderer,season,config,handle});
 try{
  clean.push(listen(doc,'visibilitychange',changed),listen(env,'resize',resize),listen(env,'pagehide',()=>{pagePaused=true;cancel()}),listen(env,'pageshow',()=>{pagePaused=false;changed()}),mlisten(reduced,()=>{last=null;changed()}));watchDpr();
  if(env.ResizeObserver){ro=new env.ResizeObserver(resize);ro.observe(canvas)}
  if(env.IntersectionObserver){io=new env.IntersectionObserver(entries=>{const entry=entries.find(x=>x.target===canvas);if(entry&&offscreen===entry.isIntersecting){offscreen=!entry.isIntersecting;changed()}});io.observe(canvas)}
  schedule();return handle;
 }catch(error){destroy();throw error}
}

export function seasonStats(canvas){return mounted.get(canvas)?.handle.stats()??null}
function random(seed){let state=seed>>>0;return()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}}
const TAU=Math.PI*2;
function snowPath(type){
 const path=new Path2D();for(let i=0;i<6;i++){const a=i*TAU/6,c=Math.cos(a),s=Math.sin(a);
  const point=(x,y)=>[x*c-y*s,x*s+y*c];
  const line=(x,y,xx,yy)=>{path.moveTo(...point(x,y));path.lineTo(...point(xx,yy))};
  line(0,0,1,0);
  for(const [at,len] of type===0?[[.58,.23],[.81,.16]]:type===1?[[.46,.24],[.72,.27]]:[[.66,.25]]){
   line(at,0,at-len*.60,len*.8);line(at,0,at-len*.60,-len*.8);
  }
  if(type===1){line(.72,0,.62,.18);line(.72,0,.62,-.18)}
  if(type===2){line(.23,0,.35,.13);line(.35,.13,.48,0);line(.23,0,.35,-.13);line(.35,-.13,.48,0)}
 }return path
}
export function createWinterRenderer(theme='dark'){
 const light=theme==='light';
 const ink=light?'#6589a9':'#e0f0ff',ice=light?'#789bb8':'#d5e9fb';
 return {
  create(view,previous){
   if(previous){const scale=view.width/previous.width;for(const p of previous.particles)p.x*=scale;previous.width=view.width;return previous}
   const rng=random(0x573033),paths=[0,1,2].map(snowPath),particles=Array.from({length:WINTER03.particles},(_,i)=>({x:rng()*view.width,y:rng()*view.height,size:i<18?3.6+rng()*4.6:.55+rng()*1.20,speed:6+rng()*14,phase:rng()*TAU,angle:rng()*TAU,spin:(rng()-.5)*.52,drift:(rng()-.5)*2.8,alpha:i<18?.24+rng()*.30:.18+rng()*.31,variant:i<18?i%3:-1}));
   return {width:view.width,paths,particles,clock:0};
  },
  frost(ctx,view){
   const w=view.width,h=view.height,rng=random(0x1ce003),span=Math.min(168,w*.52),depth=94;
   ctx.save();ctx.translate(w,0);ctx.scale(-1,1);
   const haze=ctx.createRadialGradient(0,0,0,0,0,span);haze.addColorStop(0,light?'rgba(130,166,193,.17)':'rgba(196,225,249,.17)');haze.addColorStop(.55,light?'rgba(130,166,193,.05)':'rgba(196,225,249,.05)');haze.addColorStop(1,'rgba(200,225,247,0)');ctx.fillStyle=haze;ctx.fillRect(0,0,span,Math.min(h,span));
   ctx.strokeStyle=ice;ctx.lineCap='round';ctx.lineJoin='round';
   const crystal=(x,y,a,len,depthLeft)=>{const ex=x+Math.cos(a)*len,ey=y+Math.sin(a)*len;ctx.moveTo(x,y);ctx.lineTo(ex,ey);if(depthLeft>0){for(const sign of [-1,1]){const k=.45+rng()*.22;crystal(x+(ex-x)*k,y+(ey-y)*k,a+sign*(.65+rng()*.38),len*(.34+rng()*.19),depthLeft-1)}}};
   for(let i=0;i<46;i++){const x=rng()*span*.91,y=rng()*depth*.54;if(x/span+y/depth>1.03)continue;const fade=Math.max(0,1-x/span-y/depth),len=3+rng()*18*fade;ctx.globalAlpha=(.07+rng()*.15)*fade;ctx.lineWidth=.35+rng()*.40;ctx.beginPath();crystal(x,y,.42+rng()*1.35,len,2);ctx.stroke()}
   ctx.fillStyle=ice;for(let i=0;i<170;i++){const x=rng()*span,y=rng()*depth;if(x/span+y/depth>1)continue;ctx.globalAlpha=(.06+rng()*.21)*(1-x/span-y/depth);ctx.beginPath();ctx.arc(x,y,.23+rng()*.66,0,TAU);ctx.fill()}
   ctx.restore();
  },
  draw(ctx,{dt,view,scene,frost}){
   scene.clock+=dt;ctx.drawImage(frost,0,0,view.width,view.height);ctx.fillStyle=ink;ctx.strokeStyle=ink;ctx.lineCap='round';ctx.lineJoin='round';
   for(const p of scene.particles){p.y+=p.speed*dt;p.x+=(p.drift+Math.sin(scene.clock*.55+p.phase)*1.5)*dt;p.angle+=p.spin*dt;if(p.y>view.height+10)p.y=-10;if(p.x>view.width+10)p.x=-10;else if(p.x< -10)p.x=view.width+10;
    ctx.globalAlpha=p.alpha*Math.max(0,Math.min(1,(view.height+5-p.y)/34,(p.y+10)/24));if(p.variant<0){ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,TAU);ctx.fill()}else{ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle);ctx.scale(p.size,p.size);ctx.lineWidth=.78/p.size;ctx.stroke(scene.paths[p.variant]);ctx.restore()}
   }ctx.globalAlpha=1;
  },
  release(scene){scene.particles.length=0;scene.paths.length=0}
 };
}
