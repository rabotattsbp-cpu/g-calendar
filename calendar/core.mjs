// Civil dates, not instants: UTC is used only for Gregorian calendar arithmetic.
export function validDate(s){if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"1900-01-01"||s>"9999-12-31")return false;const d=new Date(s+"T00:00:00Z");return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s}
const pad=n=>String(n).padStart(2,"0");
export function localToday(d=new Date()){return String(d.getFullYear()).padStart(4,"0")+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
export function shiftMonth(y,m,delta){if(!Number.isInteger(y)||!Number.isInteger(m)||!Number.isInteger(delta)||y<1900||y>9999||m<1||m>12)return null;const n=y*12+m-1+delta;const yy=Math.floor(n/12);return yy<1900||yy>9999?null:[yy,n%12+1]}
export function monthGrid(y,m){if(!shiftMonth(y,m,0))throw Error("Некорректный месяц");const first=new Date(Date.UTC(y,m-1,1));const offset=(first.getUTCDay()+6)%7;return Array.from({length:42},(_,i)=>{const d=new Date(Date.UTC(y,m-1,1-offset+i));const key=String(d.getUTCFullYear()).padStart(4,"0")+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate());return {key,day:d.getUTCDate(),inMonth:d.getUTCMonth()===m-1&&d.getUTCFullYear()===y,valid:validDate(key)}})}
export const CATEGORIES=Object.freeze({general:"Общее",work:"Работа",personal:"Личное",health:"Здоровье",study:"Учёба",family:"Семья",sport:"Спорт",travel:"Поездки",birthday:"День рождения",holiday:"Праздник"});
export const QUICK_CATEGORIES=Object.freeze(["general","work","personal","health","study"]);
export function safeEventLink(value){if(value===undefined||value==="")return "";if(typeof value!=="string"||value.length>2048||/[\\\u0000-\u0020\u007f]/u.test(value)||!/^https?:\/\//i.test(value))throw Error("Введите корректную ссылку http или https");let u;try{u=new URL(value)}catch{throw Error("Некорректная ссылка")}if(!u.hostname||u.username||u.password||!["https:","http:"].includes(u.protocol)||u.href.length>2048)throw Error("Некорректная ссылка");return u.href}
export function eventPreset(category){return category==="birthday"||category==="holiday"?{allDay:true,repeat:"yearly"}:null}
const timeOK=s=>typeof s==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function shiftDay(date,count){if(!validDate(date)||!Number.isInteger(count))return null;const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+count);if(!Number.isFinite(+d))return null;const s=d.toISOString().slice(0,10);return validDate(s)?s:null}
export function weekGrid(date){if(!validDate(date))throw Error("Некорректная дата");const offset=(new Date(date+"T00:00:00Z").getUTCDay()+6)%7;return Array.from({length:7},(_,i)=>shiftDay(date,i-offset))}
export function moveDate(date,mode,delta){if(!validDate(date)||!Number.isInteger(delta))return null;if(mode==="day"||mode==="week")return shiftDay(date,delta*(mode==="week"?7:1));if(!["month","year"].includes(mode))return null;const [y,m,d]=date.split("-").map(Number),n=shiftMonth(y,m,delta*(mode==="year"?12:1));if(!n)return null;return n[0]+"-"+pad(n[1])+"-"+pad(Math.min(d,new Date(Date.UTC(n[0],n[1],0)).getUTCDate()))}
export const REPEATS=Object.freeze({none:"Не повторять",daily:"Каждый день",weekdays:"По будням",weekly:"Каждую неделю",monthly:"Каждый месяц",yearly:"Каждый год"});
const daysBetween=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);
export function validateEvent(e){
 if(!e||typeof e.id!=="string"||!e.id||e.id.length>100)throw Error("Некорректный ID");
 const title=typeof e.title==="string"?e.title.trim():"";if(!title||title.length>160)throw Error("Введи название (до 160 символов)");
 if(!validDate(e.date))throw Error("Некорректная дата");
 const allDay=e.allDay===undefined?false:e.allDay,category=e.category===undefined?"general":e.category;
 if(typeof allDay!=="boolean"||typeof category!=="string"||!Object.hasOwn(CATEGORIES,category))throw Error("Некорректная категория или тип события");
 if(!allDay&&(!timeOK(e.start)||!timeOK(e.end)))throw Error("Некорректное время");
 if(typeof e.note!=="string"||e.note.length>1000)throw Error("Заметка слишком длинная");
 const repeat=e.repeat===undefined?"none":e.repeat,endDate=e.endDate===undefined?e.date:e.endDate,until=e.repeatUntil===undefined?null:e.repeatUntil;
 if(typeof repeat!=="string"||!Object.hasOwn(REPEATS,repeat))throw Error("Некорректное повторение");
 if(!validDate(endDate)||endDate<e.date)throw Error("Дата окончания должна быть не раньше начала");
 if(endDate!==e.date&&repeat!=="none")throw Error("Многодневное событие должно быть без повторения");
 if(!allDay&&endDate===e.date&&e.end<=e.start)throw Error("Окончание должно быть позже начала в пределах одного дня");
 if(until!==null&&(repeat==="none"||!validDate(until)||until<e.date))throw Error("Некорректная дата окончания повторов");
 if(repeat==="weekdays"&&[0,6].includes(new Date(e.date+"T00:00:00Z").getUTCDay()))throw Error("Событие по будням должно начинаться в будний день");
 const result={id:e.id,title,date:e.date,start:allDay?null:e.start,end:allDay?null:e.end,note:e.note,allDay,category};
 if(endDate!==e.date)result.endDate=endDate;
 if(repeat!=="none"){result.repeat=repeat;if(until!==null)result.repeatUntil=until}
 if(e.excludedDates!==undefined){
  if(!Array.isArray(e.excludedDates)||e.excludedDates.length>10000||!result.repeat||e.excludedDates.some(d=>!baseOccursOn(result,d))||new Set(e.excludedDates).size!==e.excludedDates.length)throw Error("Некорректные исключения серии: даты должны соответствовать повторению");
  if(e.excludedDates.length)result.excludedDates=[...e.excludedDates].sort();
 }
 if(e.place!==undefined){if(typeof e.place!=="string"||e.place.length>300)throw Error("Место — до 300 символов");const place=e.place.trim();if(place)result.place=place}
 const link=safeEventLink(e.link);if(link)result.link=link;
 return result;
}
export const isMetadataEvent=e=>!!(e.place||e.link||!QUICK_CATEGORIES.includes(e.category));
export const isExtendedEvent=e=>!!(e.repeat||e.endDate||e.repeatUntil);
export const isAdvancedEvent=e=>!!(e.excludedDates?.length||(!e.allDay&&e.endDate));
export function excludeOccurrence(event,date){const e=validateEvent(event);if(!e.repeat||!occursOn(e,date))throw Error("Повторение не найдено");return validateEvent({...e,excludedDates:[...(e.excludedDates??[]),date]})}
export function editOccurrence(events,id,date,replacement=null){
 const original=events.find(e=>e.id===id);if(!original)throw Error("Серия не найдена");
 const updated=excludeOccurrence(original,date),next=events.map(e=>e.id===id?updated:e);
 if(replacement!==null){const n=validateEvent(replacement);if(n.repeat||n.excludedDates||next.some(e=>e.id===n.id))throw Error("Отдельное событие требует новый ID и отсутствие повторения");next.push(n)}
 return next;
}
export function decodeEvents(raw){
 if(raw===null)return [];const v=JSON.parse(raw);
 if(!v||![1,2,3,4,5].includes(v.version)||!Array.isArray(v.events))throw Error("Неизвестный формат данных");
 const a=v.events.map(e=>{if(v.version>=2&&(typeof e?.allDay!=="boolean"||typeof e?.category!=="string"||!Object.hasOwn(CATEGORIES,e.category)))throw Error("Повреждён формат событий");const n=validateEvent(e);if(v.version<3&&isExtendedEvent(n))throw Error("Расширенное событие требует формат v3");if(v.version<4&&isAdvancedEvent(n))throw Error("Исключения и события с временем требуют формат v4");if(v.version<5&&isMetadataEvent(n))throw Error("Расширенные категории, место и ссылка требуют формат v5");return n});
 if(new Set(a.map(e=>e.id)).size!==a.length)throw Error("Повторяющиеся ID");return a;
}
export function encodeEvents(events){const a=events.map(validateEvent),raw=JSON.stringify({version:a.some(isMetadataEvent)?5:a.some(isAdvancedEvent)?4:a.some(isExtendedEvent)?3:2,events:a});decodeEvents(raw);return raw}
const dayOrder=(a,b)=>Number(b.allDay)-Number(a.allDay)||(a.start??"").localeCompare(b.start??"")||(a.end??"").localeCompare(b.end??"")||a.id.localeCompare(b.id);
const order=(a,b)=>a.date.localeCompare(b.date)||dayOrder(a,b);
// A series remains one stored event. Civil-date arithmetic avoids DST drift.
export function lastVisibleDay(e){return !e.allDay&&e.endDate&&e.end==="00:00"?shiftDay(e.endDate,-1):e.endDate??e.date}
function baseOccursOn(e,date){
 if(!validDate(date)||date<e.date)return false;
 const repeat=e.repeat??"none";
 if(repeat==="none")return date<=lastVisibleDay(e);
 if(e.repeatUntil&&date>e.repeatUntil)return false;
 switch(repeat){
 case "daily":return true;
 case "weekdays":return ![0,6].includes(new Date(date+"T00:00:00Z").getUTCDay());
 case "weekly":return daysBetween(e.date,date)%7===0;
 case "monthly":return date.slice(8)===e.date.slice(8);
 case "yearly":return date.slice(5)===e.date.slice(5);
 default:return false;
 }
}
export function occursOn(e,date){return baseOccursOn(e,date)&&!(e.excludedDates??[]).includes(date)}
// Count actual occurrences in one month; a spanning non-recurring event counts once per intersecting month.
export function monthEventCounts(events,year){
 if(!Number.isInteger(year)||year<1900||year>9999)throw Error("Некорректный год");
 const counts=new Map();
 for(let m=1;m<=12;m++){
  const first=year+"-"+pad(m)+"-01",last=year+"-"+pad(m)+"-"+pad(new Date(Date.UTC(year,m,0)).getUTCDate());let count=0;
  for(const e of events){
   if(e.date>last)continue;
   if(!e.repeat){if(lastVisibleDay(e)>=first)count++;continue}
   const lo=e.date>first?e.date:first,hi=e.repeatUntil&&e.repeatUntil<last?e.repeatUntil:last;if(hi<lo)continue;
   count-=(e.excludedDates??[]).filter(d=>d>=lo&&d<=hi).length;
   const n=daysBetween(lo,hi)+1;
   if(e.repeat==="daily"){count+=n;continue}
   if(e.repeat==="weekly"){const offset=(7-daysBetween(e.date,lo)%7)%7;count+=offset<n?1+Math.floor((n-1-offset)/7):0;continue}
   if(e.repeat==="weekdays"){count+=Math.floor(n/7)*5;const wd=new Date(lo+"T00:00:00Z").getUTCDay();for(let i=0;i<n%7;i++)if((wd+i)%7>=1&&(wd+i)%7<=5)count++;continue}
   const candidate=year+"-"+pad(m)+"-"+e.date.slice(8);if(candidate>=lo&&candidate<=hi&&baseOccursOn(e,candidate))count++;
  }
  counts.set(first.slice(0,7),count);
 }
 return counts;
}
export function eventsFor(events,date){return events.filter(e=>occursOn(e,date)).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||(a.allDay?0:timeSegment(a,date).start-timeSegment(b,date).start||timeSegment(a,date).end-timeSegment(b,date).end)||a.id.localeCompare(b.id))}
export function searchEvents(events,query,category="all"){const q=query.trim().toLocaleLowerCase("ru");return events.filter(e=>(category==="all"||e.category===category)&&(!q||[e.title,e.note,e.place??"",e.link??"",e.date,e.endDate??"",e.repeatUntil??"",REPEATS[e.repeat??"none"],CATEGORIES[e.category]].some(s=>s.toLocaleLowerCase("ru").includes(q)))).sort(order)}
const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
export function timeSegment(e,date=e.date){return {start:e.endDate&&date>e.date?0:minutes(e.start),end:e.endDate&&date<e.endDate?1440:minutes(e.end)}}
export function timeLabel(e,date){if(e.allDay)return "Весь день";const fmt=n=>pad(Math.floor(n/60))+":"+pad(n%60);const t=timeSegment(e,date);return fmt(t.start)+" – "+fmt(t.end)}
export function timeline(events,date){const sorted=events.filter(e=>!e.allDay&&(!date||occursOn(e,date))).map(e=>({id:e.id,...timeSegment(e,date??e.date)})).sort((a,b)=>a.start-b.start||a.end-b.end||a.id.localeCompare(b.id));const lanes=[];return sorted.map(({id,start,end})=>{let lane=lanes.findIndex(t=>t<=start);if(lane<0)lane=lanes.length;lanes[lane]=end;return {id,start,end,lane}})}

// Copy or move a saved event. A series operation is deliberately limited to one actual occurrence.
export function transferEvent(events,id,instance,target,kind,newId){
 if(!validDate(target)||!["copy","move"].includes(kind))throw Error("Некорректная операция или дата");
 const original=events.find(e=>e.id===id);if(!original)throw Error("Событие не найдено");
 const e=validateEvent(original),source=e.repeat?instance:e.date;
 if(e.repeat&&!occursOn(e,source))throw Error("Выбери существующее повторение в календаре");
 if(kind==="move"&&source===target)throw Error("Выбери другую дату");
 const independent=kind==="copy"||!!e.repeat;
 if(independent&&(typeof newId!=="string"||events.some(x=>x.id===newId)))throw Error("Нужен новый уникальный ID");
 const endDate=e.endDate?shiftDay(target,daysBetween(e.date,e.endDate)):target;
 if(!endDate)throw Error("Дата окончания вне допустимого диапазона");
 const result=validateEvent({...e,id:independent?newId:e.id,date:target,endDate,repeat:"none",repeatUntil:null,excludedDates:undefined});
 const next=kind==="copy"?[...events,result]:e.repeat?editOccurrence(events,id,source,result):events.map(x=>x.id===id?result:x);
 return {events:next,event:result};
}
// Timed intersections on a civil day; touching endpoints are not conflicts.
// All-day items are reminders, not reservations of every minute.
export function conflictIdsOnDay(events,date){
 if(!validDate(date))return new Set();
 const slots=events.filter(e=>!e.allDay&&occursOn(e,date)).map(e=>({id:e.id,...timeSegment(e,date)})).sort((a,b)=>a.start-b.start||b.end-a.end);
 const ids=new Set();let longest=null;
 for(const s of slots){if(longest&&s.start<longest.end){ids.add(s.id);ids.add(longest.id)}if(!longest||s.end>longest.end)longest=s}
 return ids;
}
