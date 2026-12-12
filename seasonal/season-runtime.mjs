// GC Winter 03: lifecycle only. The original, approved drawing code is NOT included.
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
 let dead=false,offscreen=false,pagePaused=false,dirty=true,raf=null,timer=null,last=null,view=null,scene=null,ro=null,io=null,resolution=null,frames=0,builds=0;
 const listen=(target,type,fn)=>{target.addEventListener(type,fn);return()=>target.removeEventListener(type,fn)};
 const clean=[];const mlisten=(mq,fn)=>{if(mq.addEventListener)return listen(mq,'change',fn);mq.addListener(fn);return()=>mq.removeListener(fn)};
 let unwatchDpr=()=>{};
 const active=()=>!dead&&!pagePaused&&!doc.hidden&&!offscreen;
 function cancel(){if(raf!==null)env.cancelAnimationFrame(raf);raf=null;if(timer!==null)env.clearTimeout(timer);timer=null;last=null;dirty=true}
 function schedule(){if(active()&&raf===null&&(dirty||!reduced.matches)&&(!view||view.width>0))raf=env.requestAnimationFrame(tick)}
 function resize(){dirty=true;if(!active())return;if(!view){schedule();return}if(timer!==null)env.clearTimeout(timer);timer=env.setTimeout(()=>{timer=null;schedule()},RESIZE_MS)}
 function watchDpr(){unwatchDpr();resolution=env.matchMedia(`(resolution: ${env.devicePixelRatio||1}dppx)`);unwatchDpr=mlisten(resolution,()=>{watchDpr();resize()})}
 function changed(){if(active()){dirty=true;schedule()}else cancel()}
 function geometry(){
  const width=canvas.getBoundingClientRect().width,height=config.height;if(!Number.isFinite(width)||width<=0)return null;
  const dpr=Math.min(config.maxDpr,Math.max(1,env.devicePixelRatio||1),MAX_WIDTH/width),w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
  if(view&&view.width===width&&view.height===height&&view.w===w&&view.h===h)return view;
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
   renderer.draw(ctx,{dt,view,scene,frost,static:reduced.matches});frames++;
   if(!reduced.matches)schedule();
  }catch(error){destroy();onError(error)}
 }
 function destroy(){if(dead)return;dead=true;cancel();ro?.disconnect();io?.disconnect();unwatchDpr();for(const fn of clean.splice(0))fn();try{if(scene!==null)renderer.release?.(scene)}finally{scene=null;view=null;canvas.width=0;canvas.height=0;frost.width=0;frost.height=0;if(mounted.get(canvas)?.handle===handle)mounted.delete(canvas)}}
 const handle=Object.freeze({destroy,stats:()=>Object.freeze({season,frames,frostBuilds:builds,pendingFrame:raf!==null,pendingResize:timer!==null,disposed:dead,active:active(),width:view?.w??0,height:view?.h??0,rgbaBytes:view?view.w*view.h*8:0})});
 mounted.set(canvas,{renderer,season,config,handle});
 try{
  clean.push(listen(doc,'visibilitychange',changed),listen(env,'resize',resize),listen(env,'pagehide',()=>{pagePaused=true;cancel()}),listen(env,'pageshow',()=>{pagePaused=false;changed()}),mlisten(reduced,()=>{last=null;changed()}));watchDpr();
  if(env.ResizeObserver){ro=new env.ResizeObserver(resize);ro.observe(canvas)}
  if(env.IntersectionObserver){io=new env.IntersectionObserver(entries=>{const entry=entries.find(x=>x.target===canvas);if(entry){offscreen=!entry.isIntersecting;changed()}});io.observe(canvas)}
  schedule();return handle;
 }catch(error){destroy();throw error}
}
