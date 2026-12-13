import {createSeasonalController} from "./seasonal.mjs?v=0.6.0+7";
import {localToday,validDate,monthGrid,weekGrid,moveDate,CATEGORIES,validateEvent,eventsFor,searchEvents,timeline,REPEATS,monthEventCounts,occursOn,editOccurrence,timeLabel,QUICK_CATEGORIES,eventPreset,safeEventLink} from "./core.mjs?v=0.6.0+7";
import {shiftDay} from "./core.mjs?v=0.6.0+7";
import {dayMarkers,summaryText,readView,serializeView,emptyAgenda,draftSignature,swipeDirection} from "./ui.mjs?v=0.6.0+7";
import {openStorage,LEGACY_KEY} from "./storage.mjs?v=0.6.0+7";
import {makeBackup,readBackup,mergeBackup,MAX_BACKUP_BYTES} from "./backup.mjs?v=0.6.0+7";
import {createUpdatePoller,UPDATE_INTERVAL} from "./update.mjs?v=0.6.0+7";

const ICON_PATHS={"right":"M8.5 5 15.5 12l-7 7","circle":"M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16","search":"M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 21 21"};
function uiIcon(name,cls){const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");for(const [k,v] of Object.entries({class:cls,"aria-hidden":"true",focusable:"false",width:"24",height:"24",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round"}))s.setAttribute(k,v);p.setAttribute("d",ICON_PATHS[name]);s.append(p);return s}
const $=id=>document.getElementById(id), SIGNAL="g-calendar.storage.revision", VIEW_KEY="g-calendar.view.v1";
let occurrenceDate=null;
let selected=localToday(),mode="month",events=[],blocked=true,editing=null,externalChange=false,store=null,snapshot=null,busy=false,pendingRefresh=false,onIdle=()=>{},channel=null,initialDraft=null,suppressClickUntil=0;
const APPEARANCE_KEY="g-calendar.appearance.v1",appearanceMedia=matchMedia("(prefers-color-scheme: dark)");
const appearanceDefault={theme:"dark",haptic:false,seasonal:true};
function readAppearance(raw){try{const v=JSON.parse(raw);return {theme:["dark","light","system"].includes(v?.theme)?v.theme:"dark",haptic:v?.haptic===true,seasonal:v?.seasonal!==false}}catch{return {...appearanceDefault}}}
let appearance={...appearanceDefault};try{appearance=readAppearance(localStorage.getItem(APPEARANCE_KEY))}catch{}
const hapticAvailable=typeof navigator.vibrate==="function";
let lastHaptic=-Infinity;
const seasonalController=createSeasonalController({weatherHost:$("seasonCanvas"),edgeHost:$("seasonTitleEdge"),editor:$("editor"),onError:()=>{$("seasonNote").textContent="Не удалось запустить сезонную анимацию."}});
function applyAppearance(){
 const theme=appearance.theme==="system"?(appearanceMedia.matches?"dark":"light"):appearance.theme;
 document.documentElement.dataset.theme=theme;$("seasonChoice").checked=appearance.seasonal;seasonalController.setEnabled(appearance.seasonal);
 document.querySelector('meta[name="theme-color"]').content=theme==="light"?"#EFF4F9":"#101B29";
 $("themeChoice").value=appearance.theme;$("hapticChoice").disabled=!hapticAvailable;$("hapticChoice").checked=hapticAvailable&&appearance.haptic;
 $("hapticNote").textContent=hapticAvailable?"Короткий отклик при выборе и перелистывании. Зависит от устройства и системных настроек.":"Браузер не предоставляет вибрацию. Визуальный отклик работает.";
}
function saveAppearance(){try{localStorage.setItem(APPEARANCE_KEY,JSON.stringify(appearance))}catch{$("hapticNote").textContent="Настройки действуют в этой вкладке; сохранить их не удалось."}}
$("themeChoice").addEventListener("change",()=>{const v=$("themeChoice").value;if(!["dark","light","system"].includes(v))return;appearance.theme=v;applyAppearance();saveAppearance()});
$("hapticChoice").addEventListener("change",()=>{appearance.haptic=hapticAvailable&&$("hapticChoice").checked;applyAppearance();saveAppearance()});
$("seasonChoice").addEventListener("change",()=>{appearance.seasonal=$("seasonChoice").checked;$("seasonNote").textContent="";applyAppearance();saveAppearance()});
appearanceMedia.addEventListener("change",()=>{if(appearance.theme==="system")applyAppearance()});
window.addEventListener("storage",e=>{if(e.key===APPEARANCE_KEY){appearance=readAppearance(e.newValue);applyAppearance()}else if(e.key===null){appearance={...appearanceDefault};applyAppearance()}});
function pulse(e){if(!hapticAvailable||!appearance.haptic||!e?.isTrusted||document.visibilityState!=="visible"||performance.now()-lastHaptic<90)return;lastHaptic=performance.now();try{navigator.vibrate(8)}catch{}}
applyAppearance();
const formats=new Map();const format=(d,opts)=>{const key=JSON.stringify(opts);if(!formats.has(key))formats.set(key,new Intl.DateTimeFormat("ru-RU",{...opts,timeZone:"UTC"}));return formats.get(key).format(new Date(d+"T12:00:00Z"))};
try{const view=readView(sessionStorage.getItem(VIEW_KEY),selected);selected=view.date;mode=view.mode}catch{}
function weekTitle(days){const a=days[0],b=days.at(-1),months=["янв.","февр.","мар.","апр.","мая","июня","июля","авг.","сент.","окт.","нояб.","дек."],year=d=>d.slice(0,4)+"\u00a0г.",day=d=>String(Number(d.slice(8))),month=d=>months[Number(d.slice(5,7))-1],short=d=>day(d)+"\u00a0"+month(d);if(a===b)return short(a)+" "+year(a);if(a.slice(0,7)===b.slice(0,7))return day(a)+"–"+short(b)+" "+year(b);return a.slice(0,4)===b.slice(0,4)?short(a)+" —\u00a0"+short(b)+" "+year(b):short(a)+"\u00a0"+year(a)+" —\u00a0"+short(b)+"\u00a0"+year(b)}
function rememberView(){try{sessionStorage.setItem(VIEW_KEY,serializeView(selected,mode))}catch{}}
const node=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
function status(message){$("status").textContent=message}
function useSnapshot(next){snapshot=next;events=next.events;blocked=false;$("storageInfo").textContent="Локальное хранилище · "+events.length+" событий · ревизия "+next.revision;document.body.dataset.storage="ready"}
function controls(){
 $("add").disabled=blocked||busy;for(const b of $("categoryChoices").querySelectorAll("button"))b.disabled=busy;for(const id of ["exportBackup","importBackup","importMode","chooseBackup"])$(id).disabled=blocked||busy;
 for(const el of document.querySelectorAll(".event,.slot"))el.disabled=blocked||busy;
 $("undoRestore").disabled=blocked||busy||snapshot?.rollback==null;
 for(const id of ["title","date","note","allDay","category","endDate","repeat","repeatUntil","scope","place","link","cancel","remove"])$(id).disabled=busy;syncExtended();
 $("form").querySelector(".save").disabled=busy||blocked;toggleTime();
}
function notify(){try{channel?.postMessage({revision:snapshot.revision})}catch{}try{localStorage.setItem(SIGNAL,String(snapshot.revision))}catch{}}
async function initialize(){try{store=await openStorage();useSnapshot(await store.read());status("");try{channel=new BroadcastChannel("g-calendar-storage");channel.onmessage=()=>refresh()}catch{}}catch(e){blocked=true;document.body.dataset.storage="blocked";$("storageInfo").textContent="Хранилище недоступно";status("Не удалось открыть данные. Изменения заблокированы; исходные данные не удалены. "+e.message)}render()}
function markConflict() {externalChange=true;$("error").textContent="Данные изменились в другой вкладке. Черновик сохранён на экране; скопируй изменения перед закрытием."}
async function refresh(){if(!store)return;if(busy){pendingRefresh=true;return}try{const next=await store.read();if(busy){pendingRefresh=true;return}if(snapshot&&next.revision<=snapshot.revision&&!blocked)return;if($("editor").open){markConflict();return}useSnapshot(next);render()}catch(e){blocked=true;status("Ошибка чтения хранилища. Запись заблокирована. "+e.message);render()}}
async function persist(next,keepRollback=false){if(externalChange)throw Error("Данные изменились в другой вкладке. Скопируй изменения перед закрытием редактора.");if(blocked||!store||!snapshot)throw Error("Хранилище недоступно");try{useSnapshot(await store.save(snapshot.revision,next,keepRollback));notify()}catch(e){pendingRefresh=true;throw e}}
async function operation(fn){if(busy||blocked)return;busy=true;controls();try{await fn()}finally{busy=false;controls();if(pendingRefresh){pendingRefresh=false;await refresh()}onIdle()}}

function select(d,focus=false){if(validDate(d)){selected=d;render();if(focus)$("grid").querySelector("[aria-pressed=true]")?.focus({preventScroll:true})}}
function setMode(m){if(["day","week","month","year"].includes(m)){mode=m;render()}}
function dayButton(d,inMonth=true,markers=new Map()){const items=markers.get(d),today=d===localToday(),weekend=d&&[0,6].includes(new Date(d+"T00:00:00Z").getUTCDay());const b=node("button","day"+(inMonth?"":" other")+(today?" current":"")+(weekend?" weekend":""),undefined);b.type="button";if(d)b.dataset.date=d;b.append(node("span","day-number",d?String(Number(d.slice(8))):"—"));b.disabled=!d;b.setAttribute("aria-label",d?format(d,{day:"numeric",month:"long",year:"numeric"})+(items?", "+summaryText(items.count):""):"Недоступная дата");b.setAttribute("aria-pressed",String(d===selected));if(today)b.setAttribute("aria-current","date");if(items){const dots=node("span","day-markers");dots.setAttribute("aria-hidden","true");for(const cat of items.categories.slice(0,3))dots.append(node("i","marker cat-"+cat));if(items.categories.length>3)dots.append(node("i","marker marker-more"));b.append(dots)}b.onclick=e=>{if(d!==selected)pulse(e);select(d)};return b}
function render(){
 resetCalendarGesture();stopPeriodMotion();
 rememberView();$("todayLabel").textContent=format(localToday(),{weekday:"long",day:"numeric",month:"long"});
 const y=Number(selected.slice(0,4)),m=Number(selected.slice(5,7)),week=weekGrid(selected).filter(Boolean);
 $("month").textContent=mode==="year"?String(y):mode==="day"?format(selected,{day:"numeric",month:"long"}):mode==="week"?weekTitle(week):format(selected,{month:"long",year:"numeric"});
 const prevLabel={day:"Предыдущий день",week:"Предыдущая неделя",month:"Предыдущий месяц",year:"Предыдущий год"},nextLabel={day:"Следующий день",week:"Следующая неделя",month:"Следующий месяц",year:"Следующий год"};$("prev").setAttribute("aria-label",prevLabel[mode]);$("next").setAttribute("aria-label",nextLabel[mode]);$("month").textContent=$("month").textContent.replace(/^./u,c=>c.toLocaleUpperCase("ru-RU"));
 $("prev").disabled=!moveDate(selected,mode,-1);$("next").disabled=!moveDate(selected,mode,1);$("selected").textContent=format(selected,{weekday:"long",day:"numeric",month:"long"});
 syncModeCapsule(modePreview?.target??mode);
 for(const b of $("modes").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
 const query=$("search").value,cat=$("filter").value,filtered=searchEvents(events,query,cat),dates=mode==="month"?monthGrid(y,m).filter(d=>d.valid).map(d=>d.key):mode==="week"?week:mode==="day"?[selected]:[],dots=dayMarkers(filtered,dates);const grid=$("grid");grid.replaceChildren();grid.className="grid"+(mode==="year"?" year":mode==="day"?" single":"");$("weekdays").hidden=!["week","month"].includes(mode);
 if(mode==="year"){const counts=monthEventCounts(filtered,y);for(let i=1;i<=12;i++){const d=y+"-"+String(i).padStart(2,"0")+"-01",b=node("button","mini",format(d,{month:"long"}));b.append(node("small","",summaryText(counts.get(d.slice(0,7))??0)));b.setAttribute("aria-pressed",String(i===m));if(y===Number(localToday().slice(0,4))&&i===Number(localToday().slice(5,7)))b.setAttribute("aria-current","date");b.onclick=e=>{pulse(e);selected=d;setMode("month")};grid.append(b)}}
 else if(mode==="day"){grid.append(dayButton(selected,true,dots))}
 else if(mode==="week"){for(const d of weekGrid(selected))grid.append(dayButton(d,true,dots))}
 else{for(const d of monthGrid(y,m))grid.append(dayButton(d.valid?d.key:null,d.inMonth,dots))}
 const searching=query.trim().length>0;const filtering=cat!=="all";const day=eventsFor(filtered,selected);const shown=searching?filtered:day;$("selected").textContent=searching?"Результаты поиска ("+shown.length+")":format(selected,{weekday:"long",day:"numeric",month:"long"});
 $("agendaSummary").textContent=summaryText(shown.length)+(shown.some(e=>e.allDay)?" · "+shown.filter(e=>e.allDay).length+" на весь день":"");$("clearFilters").hidden=!searching&&cat==="all";
 $("events").replaceChildren();if(!shown.length){const copy=emptyAgenda(searching,filtering,blocked);const empty=node("div","empty empty-state");empty.append(uiIcon(copy.symbol==="⌕"?"search":"circle","empty-symbol"),node("strong","",copy.title),node("p","",copy.detail));$("events").append(empty)}
 for(const e of shown){const b=node("button","event cat-"+e.category),t=node("span","time",searching?(e.allDay?"Весь день":e.start+" – "+e.end):timeLabel(e,selected)),detail=node("span","detail"),title=node("strong","",e.title),tag=node("small","tag",CATEGORIES[e.category]+(searching?" · "+format(e.date,{day:"numeric",month:"short",year:"numeric"}):""));detail.append(title,tag);if(e.repeat)detail.append(node("small","event-series",REPEATS[e.repeat]+(e.repeatUntil?" · до "+format(e.repeatUntil,{day:"numeric",month:"short",year:"numeric"}):"")));if(e.endDate)detail.append(node("small","event-series",format(e.date,{day:"numeric",month:"short",year:"numeric"})+" — "+format(e.endDate,{day:"numeric",month:"short",year:"numeric"})));if(e.place)detail.append(node("small","event-series","Место: "+e.place));if(e.link)detail.append(node("small","event-series","Ссылка сохранена"));if(e.note)detail.append(node("small","",e.note));const arrow=uiIcon("right","event-arrow");b.append(t,detail,arrow);b.disabled=blocked||busy;b.onclick=()=>openEditor(e,searching?null:selected);$("events").append(b)}
 controls();renderTimeline(day,searching);
}
function renderTimeline(day,searching){const root=$("timeline"),previous=root.querySelector(".timeline-scroll"),keep=root.dataset.date===selected&&!root.hidden,top=keep?previous?.scrollTop??0:0,left=keep?previous?.scrollLeft??0:0;root.replaceChildren();root.dataset.date=selected;root.hidden=mode!=="day"||searching;if(root.hidden)return;root.append(node("h3","timeline-title","Шкала дня"));const sc=node("div","timeline-scroll"),body=node("div","timeline-body"),slots=timeline(day,selected);const lanes=slots.reduce((max,s)=>Math.max(max,s.lane+1),1);body.style.minWidth=Math.max(150,lanes*75)+"px";
 for(let h=0;h<24;h++){const t=node("span","hour",String(h).padStart(2,"0")+":00");t.style.top=(h*48)+"px";body.append(t)}
 const byId=new Map(day.map(e=>[e.id,e]));for(const s of slots){const e=byId.get(s.id),b=node("button","slot cat-"+e.category,timeLabel(e,selected)+" "+e.title);b.style.top=s.start*.8+"px";b.style.height=(s.end-s.start)*.8+"px";b.title=timeLabel(e,selected)+" "+e.title;b.style.left=(s.lane/lanes*100)+"%";b.style.width=(100/lanes)+"%";b.setAttribute("aria-label",timeLabel(e,selected)+" "+e.title);b.disabled=blocked||busy;b.onclick=()=>openEditor(e,selected);body.append(b)}sc.append(body);root.append(sc);if(keep){sc.scrollTop=top;sc.scrollLeft=left}else if(slots.length){sc.scrollTop=Math.max(0,slots[0].start*.8-48)}}
function move(delta){const n=moveDate(selected,mode,delta);if(!n)return false;select(n);animatePeriod(delta);return true}
function paintCategories(){for(const b of $("categoryChoices").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.category===$("category").value))}
function numericValue(id){
 const value=$(id).value,target=$(id+"Value");
 target.textContent=(id==="date"||id==="jumpDate")?(validDate(value)?format(value,{day:"numeric",month:"short",year:"numeric"}):"Выбери дату"):(/^\d{2}:\d{2}$/.test(value)?value:"—:—");
}
function syncEditorNumbers(){for(const id of ["date","start","end"])numericValue(id)}
function editorContext(){const d=$("date").value;$("editorContext").textContent=validDate(d)?format(d,{weekday:"long",day:"numeric",month:"long",year:"numeric"}):"Выбери дату";numericValue("date")}
for(const id of ["date","start","end"])for(const event of ["input","change"])$(id).addEventListener(event,()=>numericValue(id));
function toggleTime(){const a=$("allDay").checked;$("times").hidden=a;for(const id of ["start","end"]){$(id).disabled=a||busy;$(id).required=!a}}
function syncExtended(){const repeat=$("repeat").value;$("repeatSummary").textContent=REPEATS[repeat]??REPEATS.none;
 $("repeat").disabled=busy||$("scope").value==="single";$("repeatUntil").disabled=busy||repeat==="none";$("repeatHint").textContent=repeat==="monthly"||repeat==="yearly"?"Если такой даты нет, повтор пропускается.":repeat==="weekdays"?"Понедельник — пятница.":"";
}
function currentDraft(){return draftSignature({place:$("place").value,link:$("link").value,scope:$("scope").value,endDate:$("endDate").value,repeat:$("repeat").value,repeatUntil:$("repeatUntil").value,title:$("title").value,date:$("date").value,start:$("start").value,end:$("end").value,note:$("note").value,allDay:$("allDay").checked,category:$("category").value})}
// Animate the real disclosure height; preserve native details, keyboard access and form values.
const disclosureMotion=matchMedia("(prefers-reduced-motion: reduce)"),disclosures=new Map();
function cancelDisclosure(state){if(state.animation){cancelAnimationFrame(state.animation.frame);state.animation=null}}
function settleDisclosure(el,open){
 const state=disclosures.get(el);if(!state){el.open=open;return}
 cancelDisclosure(state);state.target=open;el.open=open;el.style.removeProperty("height");el.removeAttribute("data-disclosure-motion");el.removeAttribute("data-disclosure-target");
 for(const child of state.children)child.inert=false;
}
function animateDisclosure(el,state){
 const target=!(state.animation?state.target:el.open);
 if(disclosureMotion.matches){settleDisclosure(el,target);return}
 const from=el.getBoundingClientRect().height;
 cancelDisclosure(state);
 // Pin the current height before opening the native disclosure. No expanded layout can paint between these writes.
 el.dataset.disclosureMotion="true";el.dataset.disclosureTarget=String(target);el.style.height=from+"px";
 if(target)el.open=true;
 const computed=getComputedStyle(el),summary=el.querySelector("summary");
 const closed=summary.getBoundingClientRect().height+parseFloat(computed.paddingTop)+parseFloat(computed.borderTopWidth)+parseFloat(computed.borderBottomWidth)+(el.classList.contains("event-options")?0:parseFloat(computed.paddingBottom));
 let to=closed;
 if(target){el.style.removeProperty("height");to=el.getBoundingClientRect().height;el.style.height=from+"px"}
 if(!target&&state.children.some(c=>c.contains(document.activeElement)))summary.focus({preventScroll:true});
 for(const child of state.children)child.inert=!target;
 state.target=target;
 if(Math.abs(from-to)<1){settleDisclosure(el,target);return}
 const motion={frame:0,start:null},duration=target?320:270;state.animation=motion;
 function step(now){
  if(state.animation!==motion)return;
  if(motion.start===null)motion.start=now;
  const p=Math.min(1,Math.max(0,(now-motion.start)/duration));
  const eased=target?1-Math.pow(1-p,3):p*p*(3-2*p);
  el.style.height=(from+(to-from)*eased)+"px";
  if(p===1)settleDisclosure(el,target);else motion.frame=requestAnimationFrame(step);
 }
 motion.frame=requestAnimationFrame(step);
}
for(const id of ["eventOptions","eventDetails","appearancePanel","dataPanel"]){
 const el=$(id),summary=el.querySelector("summary"),state={animation:null,target:el.open,children:[...el.children].filter(c=>c!==summary)};disclosures.set(el,state);
 summary.addEventListener("click",e=>{if(e.defaultPrevented||e.button!==0)return;e.preventDefault();animateDisclosure(el,state)});
}
disclosureMotion.addEventListener("change",()=>{if(disclosureMotion.matches)for(const [el,state] of disclosures)if(state.animation)settleDisclosure(el,state.target)});
const sheet=$("editor"),sheetHandle=$("sheetHandle"),sheetBackground=document.querySelector("main");
let sheetDrag=null,sheetClosing=false,sheetTimer=null,sheetTransition=null,sheetPreviousInert=false,sheetOpenFrame=0,sheetDone=null;
function resetSheetDrag(){
 const drag=sheetDrag;sheetDrag=null;
 if(drag&&sheetHandle.hasPointerCapture(drag.id))sheetHandle.releasePointerCapture(drag.id);
 sheet.classList.remove("sheet-dragging");sheet.style.setProperty("--sheet-y","0px");
}
function cleanupSheet(){
 clearTimeout(sheetTimer);sheetTimer=null;if(sheetOpenFrame)cancelAnimationFrame(sheetOpenFrame);sheetOpenFrame=0;
 if(sheetTransition)sheet.removeEventListener("transitionend",sheetTransition);
 sheetTransition=null;sheetClosing=false;resetSheetDrag();sheet.classList.remove("sheet-enter","sheet-closing");
 sheetBackground.inert=sheetPreviousInert;document.body.classList.remove("event-sheet-open");
}
function closeSheetNow(){
 if(!sheet.open)return;
 // Native modal still blocks background until close(); restore explicit inert synchronously
 // so focus restoration and the next interaction do not race the queued close event.
 const done=sheetDone;sheetDone=null;for(const [el,state] of disclosures)if(sheet.contains(el)&&state.animation)settleDisclosure(el,state.target);cleanupSheet();sheet.close();seasonalController.sync();done?.();
}
function finishSheetClose(){if(sheetClosing)closeSheetNow()}
function animateSheetClose(){
 if(!sheet.open||sheetClosing)return;
 sheetClosing=true;if(sheetOpenFrame)cancelAnimationFrame(sheetOpenFrame);sheetOpenFrame=0;
 // Start from the current drag/transition position rather than jumping back to rest.
 const y=new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
 resetSheetDrag();sheet.style.setProperty("--sheet-y",Math.max(0,y)+"px");sheet.classList.remove("sheet-enter");void sheet.offsetHeight;
 if(disclosureMotion.matches){finishSheetClose();return}
 sheetTransition=e=>{if(e.target===sheet&&e.propertyName==="transform")finishSheetClose()};
 sheet.addEventListener("transitionend",sheetTransition);sheet.classList.add("sheet-closing");sheetTimer=setTimeout(finishSheetClose,440);
}
function closeSavedSheet(){return new Promise(resolve=>{if(!sheet.open){resolve();return}sheetDone=resolve;animateSheetClose()})}
function requestEditorClose(){
 if(busy||sheetClosing||!sheet.open){resetSheetDrag();return}
 if(initialDraft!==currentDraft()&&!confirm("Закрыть без сохранения изменений?")){resetSheetDrag();return}
 animateSheetClose();
}
function presentSheet(){
 if(sheet.open||sheetClosing)return;
 sheetPreviousInert=sheetBackground.inert;sheet.classList.add("sheet-enter");sheet.showModal();sheetBackground.inert=true;document.body.classList.add("event-sheet-open");
 sheet.scrollTop=0;seasonalController.sync();void sheet.offsetHeight;
 if(disclosureMotion.matches){sheet.classList.remove("sheet-enter");return}sheetOpenFrame=requestAnimationFrame(()=>{sheetOpenFrame=requestAnimationFrame(()=>{sheetOpenFrame=0;if(sheet.open&&!sheetClosing)sheet.classList.remove("sheet-enter")})});
}
sheet.addEventListener("close",()=>{if(!sheet.open){cleanupSheet();seasonalController.sync()}});
sheetHandle.addEventListener("pointerdown",e=>{
 if(!e.isPrimary||e.button!==0||busy||sheetClosing||!sheet.open||sheetDrag)return;
 sheet.classList.remove("sheet-enter");sheetDrag={id:e.pointerId,x:e.clientX,y:e.clientY,dy:0};
 sheet.classList.add("sheet-dragging");sheetHandle.setPointerCapture(e.pointerId);
});
sheetHandle.addEventListener("pointermove",e=>{
 if(sheetDrag?.id!==e.pointerId)return;
 sheetDrag.dy=Math.max(0,e.clientY-sheetDrag.y);
 sheet.style.setProperty("--sheet-y",sheetDrag.dy+"px");
});
sheetHandle.addEventListener("pointerup",e=>{
 if(sheetDrag?.id!==e.pointerId)return;
 const dy=Math.max(0,e.clientY-sheetDrag.y),dx=Math.abs(e.clientX-sheetDrag.x),close=dy>=Math.min(120,sheet.offsetHeight*.24)&&dy>dx*1.2;
 if(close)requestEditorClose();else resetSheetDrag();
});
for(const event of ["pointercancel","lostpointercapture"])sheetHandle.addEventListener(event,e=>{if(sheetDrag?.id===e.pointerId)resetSheetDrag()});
sheetHandle.addEventListener("click",e=>{if(e.detail!==0)return;requestEditorClose()});

function openEditor(e=null,instance=null){if(busy||blocked||sheet.open||sheetClosing)return;editing=e?.id??null;occurrenceDate=e?.repeat&&instance&&occursOn(e,instance)?instance:null;$("scope").value="series";$("scopeRow").hidden=!occurrenceDate;$("scope").disabled=busy||!occurrenceDate;$("editorTitle").textContent=e?.repeat?"Редактирование серии":e?"Редактирование":"Новое событие";$("title").value=e?.title??"";$("date").value=e?.date??selected;$("start").value=e?.start??"09:00";$("end").value=e?.end??"10:00";$("note").value=e?.note??"";$("place").value=e?.place??"";$("link").value=e?.link??"";settleDisclosure($("eventDetails"),!!(e?.place||e?.link));syncEventLink();$("allDay").checked=e?.allDay??false;$("category").value=e?.category??"general";$("endDate").value=e?.endDate??"";$("repeat").value=e?.repeat??"none";$("repeatUntil").value=e?.repeatUntil??"";settleDisclosure($("eventOptions"),!!(e?.repeat||e?.endDate));$("seriesNotice").hidden=!e?.repeat;$("seriesNotice").textContent="Изменения относятся ко всей серии. Ранее изменённые отдельные события остаются самостоятельными.";$("remove").textContent=e?.repeat?"Удалить всю серию":"Удалить событие";syncExtended();paintCategories();editorContext();toggleTime();syncEditorNumbers();$("error").textContent="";$("remove").hidden=!e;initialDraft=currentDraft();presentSheet()}
$("scope").addEventListener("change",()=>{
 const original=events.find(e=>e.id===editing);if(!original?.repeat||!occurrenceDate)return;
 const single=$("scope").value==="single";
 $("date").value=single?occurrenceDate:original.date;$("repeat").value=single?"none":original.repeat;
 $("repeatUntil").value=single?"":original.repeatUntil??"";$("endDate").value=single?"":original.endDate??"";
 $("editorTitle").textContent=single?"Отдельное событие":"Редактирование серии";
 $("seriesNotice").textContent=single?"Только выбранное повторение. При сохранении оно станет самостоятельным событием.":"Изменения относятся ко всей серии. Ранее изменённые отдельные события остаются самостоятельными.";
 $("remove").textContent=single?"Удалить только это событие":"Удалить всю серию";
 syncExtended();editorContext();syncEditorNumbers();
});
for(const [value,title] of Object.entries(REPEATS)){const option=node("option","",title);option.value=value;$("repeat").append(option)}
$("repeat").addEventListener("change",()=>{if($("repeat").value==="none")$("repeatUntil").value="";syncExtended()});
for(const [id,title] of Object.entries(CATEGORIES)){for(const target of ["category","filter"]){const o=node("option","",title);o.value=id;$(target).append(o)}if(!QUICK_CATEGORIES.includes(id))continue;const chip=node("button","category-chip cat-"+id,title);chip.type="button";chip.dataset.category=id;chip.onclick=()=>{$("category").value=id;paintCategories()};$("categoryChoices").append(chip)}
function syncEventLink(){const a=$("openEventLink");try{const url=safeEventLink($("link").value.trim());a.hidden=!url;if(url)a.href=url;else a.removeAttribute("href")}catch{a.hidden=true;a.removeAttribute("href")}}
$("link").addEventListener("input",syncEventLink);
$("category").onchange=()=>{paintCategories();const preset=eventPreset($("category").value);if(preset&&!editing){$("allDay").checked=true;$("repeat").value=preset.repeat;$("repeatUntil").value="";$("endDate").value="";settleDisclosure($("eventOptions"),true);toggleTime();syncExtended()}};
$("date").onchange=editorContext;$("clearFilters").onclick=()=>{$("search").value="";$("filter").value="all";render()};
// Virtual rows keep the entire supported year range scrollable without thousands of DOM nodes.
const WHEEL_ROW=34,WHEEL_MONTHS=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
const wheelDate={day:1,month:1,year:2026};
const wheelDays=()=>new Date(Date.UTC(wheelDate.year,wheelDate.month,0)).getUTCDate();
const wheelSpecs={day:{el:$("jumpDay"),min:1,max:wheelDays,format:n=>String(n)},month:{el:$("jumpMonth"),min:1,max:()=>12,format:n=>WHEEL_MONTHS[n-1]},year:{el:$("jumpYear"),min:1900,max:()=>9999,format:n=>String(n)}};
const wheelClamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const wheelRemainders=new Map(),wheelRows=new Map();
let wheelGesture=null,wheelMotion=null,wheelClickUntil=0;
const wheelReduced=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function wheelWriteDate(){$("jumpDate").value=String(wheelDate.year).padStart(4,"0")+"-"+String(wheelDate.month).padStart(2,"0")+"-"+String(wheelDate.day).padStart(2,"0")}
function paintWheel(key,position=false){
 const w=wheelSpecs[key],max=w.max(),value=wheelClamp(wheelDate[key],w.min,max),track=w.el.firstElementChild,index=value-w.min;
 wheelDate[key]=value;
 const height=(max-w.min+3)*WHEEL_ROW+"px";if(track.style.height!==height)track.style.height=height;
 if(position&&Math.abs(w.el.scrollTop-index*WHEEL_ROW)>.5)w.el.scrollTop=index*WHEEL_ROW;
 for(const [name,v] of [["aria-valuemax",max],["aria-valuenow",value],["aria-valuetext",w.format(value)]])if(w.el.getAttribute(name)!==String(v))w.el.setAttribute(name,String(v));
 let rows=wheelRows.get(key);if(!rows){rows=new Map();wheelRows.set(key,rows)}
 const from=Math.max(w.min,value-4),to=Math.min(max,value+4);
 // Retain every overlapping row; never recreate the visible track during movement.
 for(const [n,row] of rows)if(n<from||n>to){row.remove();rows.delete(n)}
 for(let n=from;n<=to;n++){
  let row=rows.get(n);if(!row){row=document.createElement("div");row.className="wheel-item";row.dataset.value=String(n);row.style.top=((n-w.min+1)*WHEEL_ROW)+"px";row.textContent=w.format(n);track.append(row);rows.set(n,row)}
  const selected=String(n===value);if(row.dataset.current!==selected)row.dataset.current=selected;
 }
}
function changeWheel(key,value,position=true){
 const w=wheelSpecs[key],previous=wheelDate[key];wheelDate[key]=wheelClamp(value,w.min,w.max());
 if(key!=="day"&&previous!==wheelDate[key]){const old=wheelDate.day;wheelDate.day=Math.min(old,wheelDays());paintWheel("day",old!==wheelDate.day)}
 paintWheel(key,position);wheelWriteDate();
}
function readWheel(key){const w=wheelSpecs[key];return wheelClamp(Math.round(w.el.scrollTop/WHEEL_ROW)+w.min,w.min,w.max())}
function setWheelOffset(key,offset){
 const w=wheelSpecs[key],pos=wheelClamp(offset,0,(w.max()-w.min)*WHEEL_ROW);
 // Materialize the destination before moving the viewport; only one writer controls scrolling.
 const next=wheelClamp(Math.round(pos/WHEEL_ROW)+w.min,w.min,w.max());
 if(next!==wheelDate[key])changeWheel(key,next,false);
 w.el.scrollTop=pos;
}
function stopWheelMotion(snap=false){
 const m=wheelMotion;if(!m)return;cancelAnimationFrame(m.frame);wheelMotion=null;
 if(snap)changeWheel(m.key,readWheel(m.key),true);
}
function clearWheelTimers(){
 stopWheelMotion();if(wheelGesture){cancelAnimationFrame(wheelGesture.frame);const w=wheelSpecs[wheelGesture.key];try{if(w.el.hasPointerCapture(wheelGesture.id))w.el.releasePointerCapture(wheelGesture.id)}catch{}wheelGesture=null}
 wheelRemainders.clear();
}
function settleWheel(key,velocity=0){
 stopWheelMotion();const w=wheelSpecs[key],from=w.el.scrollTop;
 const travel=wheelReduced()?0:wheelClamp(velocity*140,-WHEEL_ROW*5,WHEEL_ROW*5);
 const target=wheelClamp(Math.round((from+travel)/WHEEL_ROW)*WHEEL_ROW,0,(w.max()-w.min)*WHEEL_ROW);
 if(wheelReduced()||Math.abs(target-from)<1){setWheelOffset(key,target);changeWheel(key,readWheel(key),true);return}
 const duration=wheelClamp(150+Math.abs(target-from)*.55,150,300),start=performance.now(),m={key,frame:0};wheelMotion=m;
 const tick=now=>{if(wheelMotion!==m||!$("dateDialog").open)return;const t=wheelClamp((now-start)/duration,0,1);setWheelOffset(key,from+(target-from)*(1-(1-t)**3));if(t<1)m.frame=requestAnimationFrame(tick);else{wheelMotion=null;changeWheel(key,readWheel(key),true)}};
 m.frame=requestAnimationFrame(tick);
}
for(const [key,w] of Object.entries(wheelSpecs)){
 // A single, frame-coalesced pointer controller replaces native momentum plus competing snap timers.
 w.el.addEventListener("pointerdown",e=>{
  if(!$("dateDialog").open||e.pointerType==="mouse"||!e.isPrimary||wheelGesture)return;
  stopWheelMotion(wheelMotion?.key!==key);wheelRemainders.clear();
  wheelGesture={key,id:e.pointerId,x:e.clientX,y:e.clientY,lastY:e.clientY,lastT:performance.now(),velocity:0,origin:w.el.scrollTop,offset:w.el.scrollTop,frame:0,moved:false,horizontal:false};
  try{w.el.setPointerCapture(e.pointerId)}catch{}e.preventDefault();
 });
 w.el.addEventListener("pointermove",e=>{
  const g=wheelGesture;if(!g||g.key!==key||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y,now=performance.now();
  if(!g.moved&&!g.horizontal&&Math.max(Math.abs(dx),Math.abs(dy))>=4){if(Math.abs(dx)>Math.abs(dy)*1.3)g.horizontal=true;else g.moved=true}
  if(!g.moved)return;
  const dt=Math.max(1,now-g.lastT),v=wheelClamp((g.lastY-e.clientY)/dt,-2,2);
  g.velocity=dt>90?v:g.velocity*.35+v*.65;g.lastY=e.clientY;g.lastT=now;g.offset=g.origin-dy;
  if(!g.frame)g.frame=requestAnimationFrame(()=>{g.frame=0;if(wheelGesture===g)setWheelOffset(key,g.offset)});
  e.preventDefault();
 });
 const endGesture=(e,cancelled=false)=>{
  const g=wheelGesture;if(!g||g.key!==key||g.id!==e.pointerId)return;
  cancelAnimationFrame(g.frame);wheelGesture=null;wheelClickUntil=performance.now()+450;
  if(g.moved){setWheelOffset(key,g.offset);settleWheel(key,!cancelled&&performance.now()-g.lastT<90?g.velocity:0)}
  else if(!cancelled&&!g.horizontal){const b=w.el.getBoundingClientRect();const n=Math.round((w.el.scrollTop+e.clientY-b.top-WHEEL_ROW*1.5)/WHEEL_ROW)+w.min;changeWheel(key,n)}
  else settleWheel(key);
  try{if(w.el.hasPointerCapture(e.pointerId))w.el.releasePointerCapture(e.pointerId)}catch{}e.preventDefault();
 };
 w.el.addEventListener("pointerup",e=>endGesture(e));w.el.addEventListener("pointercancel",e=>endGesture(e,true));w.el.addEventListener("lostpointercapture",e=>endGesture(e,true));
 w.el.addEventListener("wheel",e=>{
  if(!$("dateDialog").open||e.ctrlKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
  e.preventDefault();if(wheelGesture)return;stopWheelMotion(true);
  const pixels=e.deltaY*(e.deltaMode===1?WHEEL_ROW:e.deltaMode===2?w.el.clientHeight:1);
  const total=(wheelRemainders.get(key)||0)+pixels,steps=Math.trunc(total/WHEEL_ROW);
  wheelRemainders.set(key,total-steps*WHEEL_ROW);if(steps)changeWheel(key,readWheel(key)+steps);
 },{passive:false});
 w.el.addEventListener("keydown",e=>{
  const delta={ArrowDown:1,ArrowUp:-1,PageDown:key==="year"?10:3,PageUp:key==="year"?-10:-3}[e.key];
  if(delta===undefined&&e.key!=="Home"&&e.key!=="End")return;
  e.preventDefault();if(wheelGesture)return;stopWheelMotion(true);changeWheel(key,e.key==="Home"?w.min:e.key==="End"?w.max():wheelDate[key]+delta);
 });
 w.el.addEventListener("click",e=>{if(e.detail!==0&&performance.now()<wheelClickUntil){e.preventDefault();return}const row=e.target.closest(".wheel-item");if(row&&w.el.contains(row)){stopWheelMotion(true);changeWheel(key,Number(row.dataset.value))}});
}
function openDateWheel(){
 clearWheelTimers();const [year,month,day]=selected.split("-").map(Number);Object.assign(wheelDate,{year,month,day});
 $("jumpError").textContent="";$("dateDialog").showModal();
 for(const key of ["year","month","day"])paintWheel(key,true);
 wheelWriteDate();
}
$("jump").onclick=openDateWheel;$("closeJump").onclick=()=>$("dateDialog").close();
$("dateDialog").addEventListener("close",clearWheelTimers);
$("jumpForm").onsubmit=e=>{e.preventDefault();clearWheelTimers();for(const key of ["year","month","day"])changeWheel(key,readWheel(key));const d=$("jumpDate").value;if(!validDate(d)){$("jumpError").textContent="Выбери корректную дату";return}$("dateDialog").close();select(d)};
$("grid").addEventListener("keydown",e=>{if(!e.target.matches(".day")||mode==="year")return;const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:mode==="day"?-1:-7,ArrowDown:mode==="day"?1:7}[e.key];if(delta===undefined)return;e.preventDefault();const d=shiftDay(e.target.dataset.date||selected,delta);if(d)select(d,true)});
// Single liquid indicator previews a touch immediately; only a completed tap commits the mode.
const modeNav=$("modes"),modeNames=["day","week","month","year"];
let modePreview=null,modeIgnoreClickUntil=0;
function syncModeCapsule(target){
 const index=modeNames.indexOf(target),previous=modeNav.dataset.selectedIndex;
 if(index<0||previous===String(index))return;
 if(previous!==undefined)modeNav.dataset.motion=index>Number(previous)?"forward":"backward";
 modeNav.style.setProperty("--mode-index",String(index));modeNav.style.setProperty("--mode-rest",String(3-index));modeNav.dataset.selectedIndex=String(index);
}
function cancelModePreview(){
 if(!modePreview)return;modePreview=null;syncModeCapsule(mode);
}
modeNav.addEventListener("pointerdown",e=>{
 const b=e.target.closest("button[data-mode]");
 if(!b||!e.isPrimary||e.button!==0)return;
 modeIgnoreClickUntil=0;
 cancelModePreview();
 if(b.dataset.mode===mode)return;
 modePreview={id:e.pointerId,target:b.dataset.mode,x:e.clientX,y:e.clientY};
 syncModeCapsule(modePreview.target);
});
window.addEventListener("pointermove",e=>{
 const g=modePreview;if(!g||e.pointerId!==g.id)return;
 if(Math.hypot(e.clientX-g.x,e.clientY-g.y)>12){modeIgnoreClickUntil=performance.now()+500;cancelModePreview()}
},{passive:true});
window.addEventListener("pointerup",e=>{
 const g=modePreview;if(!g||e.pointerId!==g.id)return;
 const b=document.elementFromPoint(e.clientX,e.clientY)?.closest("button[data-mode]");
 modePreview=null;
 if(b?.dataset.mode===g.target&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<=12){modeIgnoreClickUntil=performance.now()+500;pulse(e);setMode(g.target)}
 else{modeIgnoreClickUntil=performance.now()+500;syncModeCapsule(mode)}
});
window.addEventListener("pointercancel",e=>{if(modePreview?.id===e.pointerId){modeIgnoreClickUntil=performance.now()+500;cancelModePreview()}});
window.addEventListener("blur",cancelModePreview);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")cancelModePreview()});
modeNav.onclick=e=>{
 const b=e.target.closest("button[data-mode]");if(!b)return;
 if(e.detail!==0&&performance.now()<modeIgnoreClickUntil){e.preventDefault();return}
 cancelModePreview();if(b.dataset.mode!==mode){pulse(e);setMode(b.dataset.mode)}
};$("search").oninput=render;$("filter").onchange=render;$("allDay").onchange=toggleTime;
$("prev").onclick=e=>{if(move(-1))pulse(e)};$("next").onclick=e=>{if(move(1))pulse(e)};$("today").onclick=e=>{const d=localToday();if(d!==selected)pulse(e);select(d)};$("add").onclick=()=>openEditor();$("cancel").onclick=requestEditorClose;
$("form").onsubmit=ev=>{ev.preventDefault();if(sheetClosing)return;void operation(async()=>{try{const single=$("scope").value==="single"&&!!occurrenceDate;const original=editing?events.find(x=>x.id===editing):null;if(editing&&!original)throw Error("Событие уже удалено");const e=validateEvent({id:single?crypto.randomUUID():editing??crypto.randomUUID(),excludedDates:single?undefined:original?.excludedDates,place:$("place").value,link:$("link").value.trim(),title:$("title").value,date:$("date").value,start:$("start").value,end:$("end").value,note:$("note").value,allDay:$("allDay").checked,category:$("category").value,endDate:$("endDate").value||$("date").value,repeat:$("repeat").value,repeatUntil:$("repeatUntil").value||null});if(original?.repeat&&!confirm(single?"Изменить только выбранное повторение?":"Изменить всю серию событий?"))return;const target=!single&&editing&&occursOn(e,selected)?selected:e.date;await persist(single?editOccurrence(events,editing,occurrenceDate,e):editing?events.map(x=>x.id===editing?e:x):[...events,e]);await closeSavedSheet();$("search").value="";$("filter").value="all";select(target)}catch(e){settleDisclosure($("eventOptions"),true);$("error").textContent=e.message}})};
$("editor").addEventListener("cancel",e=>{e.preventDefault();requestEditorClose()});
$("remove").onclick=()=>{const single=$("scope").value==="single"&&!!occurrenceDate;if(sheetClosing||busy||!editing||!confirm(single?"Удалить только выбранное повторение?":events.find(e=>e.id===editing)?.repeat?"Удалить всю серию и все её повторения? Отдельно изменённые события останутся.":"Удалить событие?"))return;void operation(async()=>{try{await persist(single?editOccurrence(events,editing,occurrenceDate):events.filter(e=>e.id!==editing));await closeSavedSheet();render()}catch(e){$("error").textContent=e.message}})};
window.addEventListener("storage",e=>{if(e.key===SIGNAL||e.key===null)void refresh();if(e.key===LEGACY_KEY&&snapshot)status("Старое приложение изменило прежнее хранилище. Эти изменения не перенесены автоматически; закрой старую версию.")});
window.addEventListener("focus",()=>refresh());document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void refresh()});
$("exportBackup").onclick=()=>{void operation(async()=>{try{const latest=await store.read();const raw=makeBackup(latest.events),url=URL.createObjectURL(new Blob([raw],{type:"application/json"})),link=node("a");link.href=url;link.download="g-calendar-"+localToday()+".json";document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);status("Резервная копия подготовлена. Проверь сохранение файла в браузере.")}catch(e){status(e.message)}})};
$("chooseBackup").onclick=()=>{if(!$("importBackup").disabled)$("importBackup").click()};
$("importBackup").onchange=()=>{const file=$("importBackup").files?.[0],mode=$("importMode").value;$("importBackup").value="";if(!file)return;void operation(async()=>{try{if(file.size>MAX_BACKUP_BYTES)throw Error("Файл превышает 32 МБ");const incoming=readBackup(await file.text());const next=mode==="replace"?incoming:mergeBackup(events,incoming);if(!confirm(mode==="replace"?"Заменить все события ("+events.length+") резервной копией ("+incoming.length+")?":"Добавить события из копии ("+incoming.length+") без перезаписи существующих?"))return;await persist(next,true);status("Копия восстановлена. До следующего изменения доступна отмена.");render()}catch(e){status("Импорт отменён: "+e.message)}})};
$("undoRestore").onclick=()=>{if(!confirm("Отменить последнее восстановление?"))return;void operation(async()=>{try{useSnapshot(await store.undo(snapshot.revision));notify();status("Восстановление отменено.");render()}catch(e){pendingRefresh=true;status(e.message)}})};

// Calendar period gestures: retain native vertical scrolling; horizontal motion owns only the grid.
const panel=document.querySelector(".panel"),periodGrid=$("grid");
let calendarGesture=null,periodMotion=null;
const reducedPeriod=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function stopPeriodMotion(){if(periodMotion){periodMotion.cancel();periodMotion=null}}
function animatePeriod(delta){
 if(reducedPeriod()||!periodGrid.animate)return;
 stopPeriodMotion();const a=periodGrid.animate([{transform:"translateX("+(delta*24)+"px)",opacity:.70},{transform:"translateX(0)",opacity:1}],{duration:220,easing:"cubic-bezier(.16,.78,.26,1)"});periodMotion=a;a.onfinish=()=>{if(periodMotion===a)periodMotion=null};
}
function resetCalendarGesture(){
 const g=calendarGesture;calendarGesture=null;if(g){clearTimeout(g.hold);cancelAnimationFrame(g.frame);try{if(panel.hasPointerCapture(g.id))panel.releasePointerCapture(g.id)}catch{}}
 periodGrid.style.removeProperty("--period-drag");periodGrid.classList.remove("period-dragging","period-holding");periodGrid.querySelector("[data-hold]")?.removeAttribute("data-hold");
}
function returnPeriod(offset){
 if(reducedPeriod()||!offset||!periodGrid.animate)return;
 stopPeriodMotion();const a=periodGrid.animate([{transform:"translateX("+offset+"px)"},{transform:"translateX(0)"}],{duration:170,easing:"cubic-bezier(.16,.78,.26,1)"});periodMotion=a;a.onfinish=()=>{if(periodMotion===a)periodMotion=null};
}
panel.addEventListener("pointerdown",e=>{
 if(calendarGesture&&calendarGesture.id!==e.pointerId){resetCalendarGesture();return}
 suppressClickUntil=0;
 if(e.pointerType==="mouse"||!e.isPrimary||e.button!==0||!e.target.closest("#grid")||sheet.open||$("dateDialog").open)return;
 stopPeriodMotion();
 const day=e.target.closest(".day[data-date]"),g={id:e.pointerId,x:e.clientX,y:e.clientY,axis:null,offset:0,frame:0,hold:0,date:day?.dataset.date};calendarGesture=g;
 if(g.date&&!blocked&&!busy)g.hold=setTimeout(()=>{
  if(calendarGesture!==g||g.axis||blocked||busy||sheet.open||$("dateDialog").open)return;
  g.ready=true;periodGrid.classList.add("period-holding");day.dataset.hold="true";
 },500);
});
panel.addEventListener("pointermove",e=>{
 const g=calendarGesture;if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(Math.max(Math.abs(dx),Math.abs(dy))>=8){clearTimeout(g.hold);g.hold=0;g.ready=false;periodGrid.classList.remove("period-holding");periodGrid.querySelector("[data-hold]")?.removeAttribute("data-hold")}
 if(!g.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=12){
  if(Math.abs(dy)>=Math.abs(dx)/1.25){resetCalendarGesture();return}
  g.axis="horizontal";try{panel.setPointerCapture(e.pointerId)}catch{}
 }
 if(g.axis!=="horizontal")return;
 const available=!!moveDate(selected,mode,dx<0?1:-1);g.offset=reducedPeriod()?0:Math.max(-30,Math.min(30,dx*(available ? .28 : .12)));
 if(!g.frame)g.frame=requestAnimationFrame(()=>{g.frame=0;if(calendarGesture===g){periodGrid.classList.add("period-dragging");periodGrid.style.setProperty("--period-drag",g.offset+"px")}});
 if(e.cancelable)e.preventDefault();
});
panel.addEventListener("pointerup",e=>{
 const g=calendarGesture;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y,delta=g.axis==="horizontal"?swipeDirection(dx,dy):0,offset=g.offset,dragged=g.axis==="horizontal"||Math.max(Math.abs(dx),Math.abs(dy))>=12;
 resetCalendarGesture();if(g.ready&&!dragged&&!blocked&&!busy&&!sheet.open&&!$("dateDialog").open){suppressClickUntil=performance.now()+450;select(g.date);openEditor();pulse(e);return}if(dragged)suppressClickUntil=performance.now()+450;
 if(!delta||!move(delta))returnPeriod(offset);else pulse(e);
});
for(const event of ["pointercancel","lostpointercapture"])panel.addEventListener(event,e=>{if(calendarGesture?.id===e.pointerId){const offset=calendarGesture.offset;resetCalendarGesture();returnPeriod(offset)}});
panel.addEventListener("contextmenu",e=>{if(calendarGesture?.date&&e.target.closest("#grid"))e.preventDefault()});
panel.addEventListener("click",e=>{if(e.detail!==0&&performance.now()<suppressClickUntil){e.preventDefault();e.stopImmediatePropagation();suppressClickUntil=0}},true);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible"){resetCalendarGesture();stopPeriodMotion()}});

$("editor").addEventListener("close",()=>{if(externalChange){externalChange=false;void refresh()}});
render();void initialize();
if("serviceWorker" in navigator&&location.protocol==="https:"){
 let reg,poller,reloading=false,changed=false,installFailed=false,hadController=!!navigator.serviceWorker.controller,lastActivation=-Infinity;
 const visible=()=>document.visibilityState==="visible";
 const safe=()=>visible()&&!busy&&!$("editor").open&&!$("dateDialog").open;
 const updateStatus=message=>{if($("updateStatus").textContent!==message)$("updateStatus").textContent=message};
 const reloadIfSafe=()=>{if(changed&&!reloading&&safe()){reloading=true;location.reload()}};
 function showWaiting(force=false){const waiting=reg?.waiting&&navigator.serviceWorker.controller;$("update").hidden=!waiting;if(!waiting){lastActivation=-Infinity;return}if(safe()&&(force||performance.now()-lastActivation>=UPDATE_INTERVAL)){lastActivation=performance.now();reg.waiting.postMessage({type:"ACTIVATE_UPDATE"})}}
 function resume(){reloadIfSafe();showWaiting();poller?.wake()}
 navigator.serviceWorker.addEventListener("controllerchange",()=>{if(!hadController){hadController=true;return}changed=true;reloadIfSafe()});
 $("editor").addEventListener("close",resume);$("dateDialog").addEventListener("close",resume);onIdle=resume;
 navigator.serviceWorker.addEventListener("message",e=>{if(e.data?.type==="UPDATE_DEFERRED"){ $("update").hidden=false;$("updateMessage").textContent="Закрой остальные вкладки G Calendar. Текущая версия продолжает работать."; }});
 $("applyUpdate").onclick=()=>showWaiting(true);
 navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(r=>{
  reg=r;const allowed=()=>visible()&&navigator.onLine&&!reloading;
  async function check(manual){
   $("checkUpdate").disabled=true;
   try{showWaiting();if(r.waiting||r.installing){updateStatus("Новая версия загружается или ожидает установки.");return}
    if(manual)updateStatus("Проверка версии…");
    installFailed=false;await r.update();$("lastUpdateCheck").textContent="Последняя успешная проверка: "+new Date().toLocaleTimeString("ru-RU");showWaiting();
    updateStatus(installFailed?"Загрузка обновления не завершена. Повторим автоматически.":r.waiting||r.installing?"Новая версия загружается.":"Новых обновлений не обнаружено.");
   }finally{$("checkUpdate").disabled=false}
  }
  poller=createUpdatePoller({check,allowed,onSlow:()=>updateStatus("Сервер отвечает долго. Текущая версия продолжает работать."),onError:()=>updateStatus("Не удалось проверить обновление. Повторим автоматически.")});
  r.addEventListener("updatefound",()=>{const w=r.installing;if(w)w.addEventListener("statechange",()=>{showWaiting();if(w.state==="redundant"&&!r.waiting){installFailed=true;updateStatus("Загрузка обновления не завершена. Повторим автоматически.")}})});
  $("checkUpdate").disabled=false;$("checkUpdate").onclick=()=>{if(!allowed())updateStatus("Проверка сейчас недоступна. Проверь соединение.");else void poller.manual()};
  document.addEventListener("visibilitychange",()=>{if(visible())resume();else poller.pause()});
  window.addEventListener("online",resume);window.addEventListener("offline",()=>{poller.pause();updateStatus("Нет интернета. Календарь работает офлайн.")});
  window.addEventListener("pageshow",resume);window.addEventListener("focus",resume);window.addEventListener("pagehide",()=>poller.pause());resume();
 }).catch(()=>{updateStatus("Автообновление недоступно. Текущая версия продолжает работать.");status("Офлайн-кэш пока недоступен.")});
}
