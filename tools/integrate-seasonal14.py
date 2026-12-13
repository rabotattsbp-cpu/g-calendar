from pathlib import Path
import zipfile, re, json, hashlib, sys
ROOT=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).parent
ZIP=Path(sys.argv[2]) if len(sys.argv)>2 else Path('/mnt/data/g_seasonal_edge_14.zip')
raw=zipfile.ZipFile(ZIP).read('g_seasonal_edge_14.html')
assert hashlib.sha256(raw).hexdigest()=='06e03d6fe32ae3249b169f98b65dddbdee8b138d521d6ee03475c06ff4edf00f'
s=raw.decode('utf-8'); css=s.split('<style>',1)[1].split('</style>',1)[0]; js=s.split('<script>',1)[1].split('</script>',1)[0].strip()
seasons=['winter','spring','summer','autumn']
def div(cls):
 m=re.search(r'<div class="'+re.escape(cls)+r'"[^>]*>',s); assert m,cls
 depth=0
 for x in re.finditer(r'<(/?)div\b[^>]*>',s[m.start():]):
  depth+=-1 if x.group(1) else 1
  if depth==0:return s[m.start():m.start()+x.end()]
 raise ValueError(cls)
edge={k:div('season-edge '+k) for k in seasons}; fallback={k:div('css-weather '+k) for k in seasons}
# Exact source visual CSS and SVG/fallback HTML; change only lifecycle and mounting of the Canvas script.
start="(()=>{const root=document.querySelector('.demo'),edge=root.querySelector('.edge'),weather=root.querySelector('.weather'),e=edge.getContext('2d'),g=weather.getContext('2d'),mq=matchMedia('(prefers-reduced-motion: reduce)');let season=root.querySelector('.season-choice:checked').value,"
assert js.startswith(start)
js=js.replace(start,"function mountOriginal(root,season){const edge=root.querySelector('.edge'),weather=root.querySelector('.weather'),e=edge.getContext('2d'),g=weather.getContext('2d'),mq=matchMedia('(prefers-reduced-motion: reduce)');if(!e||!g)throw Error('Canvas unavailable');let ",1)
js=js.replace('function draw(now){raf=0;','function draw(now){raf=0;if(disposed||paused||document.hidden)return;const frameStart=performance.now();frames++;',1)
js=js.replace("root.classList.add('live');if(moving)raf=requestAnimationFrame(draw);","root.classList.add('live');const cost=performance.now()-frameStart;drawMs+=cost;maxDrawMs=Math.max(maxDrawMs,cost);if(moving)raf=requestAnimationFrame(draw);",1)
cut=js.index('function start(){if(raf)'); js=js[:cut]+'''let disposed=false,paused=false,frames=0,drawMs=0,maxDrawMs=0,rebuilds=0,ro=null,oldWidth=0,oldDpr=0;
function stop(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;}
function start(){stop();if(!disposed&&!paused&&!document.hidden)draw(performance.now());}
function resized(){if(disposed)return;const width=weather.clientWidth,dpr=Math.min(devicePixelRatio||1,2);if(!width||(width===oldWidth&&dpr===oldDpr))return;oldWidth=width;oldDpr=dpr;size();rebuilds++;start();}
function visibility(){if(document.hidden)stop();else{resized();start();}}
if(typeof ResizeObserver==='function'){ro=new ResizeObserver(resized);ro.observe(weather);}window.addEventListener('resize',resized);document.addEventListener('visibilitychange',visibility);if(mq.addEventListener)mq.addEventListener('change',start);else mq.addListener(start);resized();
return {setPaused(value){value=!!value;if(value===paused)return;paused=value;if(paused)stop();else start()},destroy(){if(disposed)return;disposed=true;stop();ro?.disconnect();window.removeEventListener('resize',resized);document.removeEventListener('visibilitychange',visibility);if(mq.removeEventListener)mq.removeEventListener('change',start);else mq.removeListener(start);weather.width=weather.height=edge.width=edge.height=0;for(const sprite of sprites)sprite.width=sprite.height=0;beam.width=beam.height=0;P=[];autumnLeaves=[];},stats(){return {frames,drawMs,maxDrawMs,rebuilds,pendingFrame:!!raf,disposed,paused,width:weather.width,height:weather.height,bufferBytes:4*(weather.width*weather.height+edge.width*edge.height+beam.width*beam.height+sprites.reduce((n,x)=>n+x.width*x.height,0)),particles:season==="winter"?P.length:season==="autumn"?autumnLeaves.length:10,rain:season==="autumn"?rain.length:0,rays:season==="summer"?rays.length:0,season}}};}
'''
# Original CSS kept byte-for-byte, including original fallback, isolated in shadow roots.
js_header='''// GC Seasonal Edge 14 — extracted verbatim visual source, lifecycle adapter only.
export const SOURCE_SHA256="06e03d6fe32ae3249b169f98b65dddbdee8b138d521d6ee03475c06ff4edf00f";
export function seasonForDate(d=new Date()){const m=d.getMonth();if(!Number.isInteger(m)||m<0||m>11)throw Error("Invalid local date");return ["winter","winter","spring","spring","spring","summer","summer","summer","autumn","autumn","autumn","winter"][m]}
'''
js_header+='const originalCSS='+json.dumps(css,ensure_ascii=False)+';\nconst edges='+json.dumps(edge,ensure_ascii=False)+';\nconst fallbacks='+json.dumps(fallback,ensure_ascii=False)+';\n'
adapter='''
const adapterCSS=`:host{display:block;pointer-events:none;position:absolute;inset:0;overflow:visible}.demo{max-width:none;margin:0;padding:0;width:100%;height:100%;pointer-events:none}.stage{position:relative;padding:0;width:100%;height:100%}.phone{position:relative;overflow:hidden;border:0;border-radius:0;padding:0;background:transparent;width:100%;height:230px}.title-island{position:relative;overflow:visible;width:100%;height:100%}.edge{height:54px}.weather{display:block}.demo.live .weather{visibility:visible}.demo.live .edge{visibility:hidden!important}:host([data-paused]) *, :host([data-paused]) *::after{animation-play-state:paused!important}@media(prefers-reduced-motion:reduce){*,*::after{animation-play-state:paused!important}}`;
let sheet;
function makeShadow(host,season,kind){const sh=host.attachShadow({mode:"open"});if(typeof CSSStyleSheet==='function'&&'adoptedStyleSheets' in sh){try{if(!sheet){const c=new CSSStyleSheet();c.replaceSync(originalCSS+adapterCSS);sheet=c}sh.adoptedStyleSheets=[sheet]}catch{const s=document.createElement('style');s.textContent=originalCSS+adapterCSS;sh.append(s)}}else{const s=document.createElement('style');s.textContent=originalCSS+adapterCSS;sh.append(s)}
const root=document.createElement('div');root.className='demo';const choice=document.createElement('input');choice.type='radio';choice.id='s-'+season;choice.value=season;choice.className='season-choice';choice.checked=true;choice.tabIndex=-1;choice.setAttribute('aria-hidden','true');root.append(choice);const stage=document.createElement('div');stage.className='stage';root.append(stage);if(kind==='edge'){const island=document.createElement('div');island.className='title-island';island.innerHTML=edges[season];stage.append(island)}else{const phone=document.createElement('div');phone.className='phone';phone.innerHTML='<canvas class="weather" aria-hidden="true"></canvas><canvas class="edge" aria-hidden="true"></canvas>';stage.append(phone)}sh.append(root);return root}
const controllers=new WeakMap();
export const seasonStats=host=>controllers.get(host)?.stats();
export function createSeasonalController({weatherHost,edgeHost,editor,onError=()=>{}}){if(controllers.has(weatherHost))return controllers.get(weatherHost);let enabled=false,season=null,where=null,render=null,weather=null,edge=null,timer=0,disposed=false,pageHidden=false,observer=null,weatherVisible=true,edgeVisible=true;
const clear=()=>{if(timer)clearTimeout(timer);timer=0;observer?.disconnect();observer=null;render?.destroy();render=null;weather?.remove();edge?.remove();weather=edge=null;season=where=null;delete weatherHost.dataset.season;delete editor.dataset.season;weatherHost.hidden=true;edgeHost.hidden=true;};
function schedule(){if(timer)clearTimeout(timer);timer=0;if(!enabled||disposed||document.hidden||pageHidden)return;const now=new Date(),midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);timer=setTimeout(sync,Math.max(250,Math.min(60000,+midnight-+now+50)))}
function pauseVisuals(){const suspended=pageHidden||document.hidden;render?.setPaused(suspended||!weatherVisible);weather?.toggleAttribute('data-paused',suspended||!weatherVisible);edge?.toggleAttribute('data-paused',suspended||!edgeVisible)}
function sync(){if(disposed||!enabled)return;if(document.hidden||pageHidden){if(timer)clearTimeout(timer);timer=0;pauseVisuals();return}const next=seasonForDate(),loc=editor.open?'editor':'calendar';if(next!==season||loc!==where||!weather){clear();season=next;where=loc;weatherVisible=edgeVisible=true;try{weather=document.createElement('span');weather.className='gc-season-weather';weather.setAttribute('aria-hidden','true');const host=loc==='editor'?editor:weatherHost;host.prepend(weather);if(loc==='calendar')weatherHost.hidden=false;host.dataset.season=season;const root=makeShadow(weather,season,'weather');try{render=mountOriginal(root,season)}catch(e){root.querySelector('.phone').innerHTML=fallbacks[season];onError(e)}if(loc==='editor'){edge=document.createElement('span');edge.className='gc-season-edge';edge.setAttribute('aria-hidden','true');edgeHost.append(edge);edgeHost.hidden=false;makeShadow(edge,season,'edge')}if(typeof IntersectionObserver==='function'){observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.target===weather)weatherVisible=entry.isIntersecting;if(entry.target===edge)edgeVisible=entry.isIntersecting}pauseVisuals()});observer.observe(weather);if(edge)observer.observe(edge)}}catch(e){clear();onError(e)}}pauseVisuals();schedule()}
const visibility=()=>sync(),focus=()=>sync(),hide=()=>{pageHidden=true;sync()},show=()=>{pageHidden=false;sync()};document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);
const api={setEnabled(value){enabled=value===true;if(!enabled)clear();else sync()},sync,destroy(){disposed=true;enabled=false;clear();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);controllers.delete(weatherHost)},stats(){return {enabled,season,where,timer:!!timer,weather:!!weather,edge:!!edge,...(render?.stats()??{frames:0,pendingFrame:false,bufferBytes:0})}}};controllers.set(weatherHost,api);return api;}
'''
cal=ROOT/'calendar'; base=sys.argv[3] if len(sys.argv)>3 else '0.6.0+4'; ver=sys.argv[4] if len(sys.argv)>4 else '0.6.0+6'
assert '<canvas id="seasonCanvas"' in (cal/'index.html').read_text(), 'Use a clean baseline'
for p in cal.iterdir():
 if p.suffix in ('.mjs','.js','.html','.css'):p.write_text(p.read_text().replace(base,ver))
(cal/'seasonal.mjs').write_text(js_header+js+'\n'+adapter)
p=cal/'index.html'; h=p.read_text();h=h.replace('<canvas id="seasonCanvas" aria-hidden="true"></canvas>','<div id="seasonCanvas" aria-hidden="true" hidden></div>');h=h.replace('<p id="hapticNote" role="status">Проверка поддержки браузером…</p>','<p id="hapticNote" role="status">Проверка поддержки браузером…</p><label class="feedback-row" for="seasonChoice"><span>Сезонное оформление</span><input id="seasonChoice" type="checkbox" role="switch" checked></label><p id="seasonNote" role="status"></p>');h=h.replace('<label>Название<input id="title" maxlength="160" required placeholder="Например, встреча"></label>','<label>Название<span class="season-title-anchor"><input id="title" maxlength="160" required placeholder="Например, встреча"><span id="seasonTitleEdge" aria-hidden="true" hidden></span></span></label>');assert 'seasonTitleEdge' in h and 'seasonChoice' in h;p.write_text(h)
p=cal/'app.mjs';a=p.read_text();a=a.replace('import {mountSeason,createWinterRenderer}', 'import {createSeasonalController}');a=a.replace('const appearanceDefault={theme:"dark",haptic:false};','const appearanceDefault={theme:"dark",haptic:false,seasonal:true};');a=a.replace('haptic:v?.haptic===true}', 'haptic:v?.haptic===true,seasonal:v?.seasonal!==false}');i=a.index('let seasonalHandle=null,seasonalTheme=null;');j=a.index('function applyAppearance()',i);a=a[:i]+'''const seasonalController=createSeasonalController({weatherHost:$("seasonCanvas"),edgeHost:$("seasonTitleEdge"),editor:$("editor"),onError:()=>{$("seasonNote").textContent="Не удалось запустить сезонную анимацию."}});
'''+a[j:];a=a.replace('applyWinter(theme);','$("seasonChoice").checked=appearance.seasonal;seasonalController.setEnabled(appearance.seasonal);');a=a.replace('appearanceMedia.addEventListener("change",','$("seasonChoice").addEventListener("change",()=>{appearance.seasonal=$("seasonChoice").checked;$("seasonNote").textContent="";applyAppearance();saveAppearance()});\nappearanceMedia.addEventListener("change",',1);a=a.replace('cleanupSheet();sheet.close();','cleanupSheet();sheet.close();seasonalController.sync();');a=a.replace('sheet.scrollTop=0;void sheet.offsetHeight;','sheet.scrollTop=0;seasonalController.sync();void sheet.offsetHeight;');a=a.replace('if(!sheet.open)cleanupSheet()','if(!sheet.open){cleanupSheet();seasonalController.sync()}');assert 'applyWinter' not in a;p.write_text(a)
p=cal/'style.css';p.write_text(p.read_text()+'''
/* Seasonal Edge 14 host geometry only; visual rules live in the original shadow stylesheet. */
#editor>.gc-season-weather{position:absolute;inset:0 0 auto;height:230px;pointer-events:none;z-index:0;overflow:hidden}
#editor>#form{position:relative;z-index:1}
#seasonCanvas>.gc-season-weather{position:absolute;inset:0;pointer-events:none}
.season-title-anchor{position:relative;display:block;width:100%;min-width:0}
#seasonTitleEdge{position:absolute;inset:0;pointer-events:none;z-index:2}
#seasonTitleEdge[hidden]{display:none}
#seasonTitleEdge>.gc-season-edge{position:absolute;inset:0;pointer-events:none}
#seasonNote:empty{display:none}
''')
manifest={'version':ver,'files':[{'name':p.name,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(cal.iterdir())]};(ROOT/'release-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n');print('build',ver,len(manifest['files']),'resources', 'original CSS',len(css),'SVG',sum(map(len,edge.values())),'fallback',sum(map(len,fallback.values())))
