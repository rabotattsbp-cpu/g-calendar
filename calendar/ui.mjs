import {validDate,CATEGORIES,occursOn} from "./core.mjs?v=0.6.0+2";
export function dayMarkers(events,dates=events.map(e=>e.date)){
 const map=new Map(),visible=[...new Set(dates)].filter(validDate).sort(),keys=new Set(visible);
 const add=(e,d)=>{let v=map.get(d);if(!v){v={count:0,categories:[]};map.set(d,v)}v.count++;if(!v.categories.includes(e.category))v.categories.push(e.category)};
 if(!visible.length)return map;
 for(const e of events){if(!Object.hasOwn(CATEGORIES,e.category)||!validDate(e.date))continue;
  if(!e.repeat&&!e.endDate){if(keys.has(e.date))add(e,e.date);continue}
  if(e.date>visible.at(-1)||(e.repeatUntil??(!e.repeat?e.endDate:null)??"9999-12-31")<visible[0])continue;
  for(const d of visible)if(occursOn(e,d))add(e,d);
 }return map;
}
export function summaryText(n){const mod=n%100,k=n%10;return n+" "+(mod>=11&&mod<=14?"событий":k===1?"событие":k>=2&&k<=4?"события":"событий")}
const MODES=["day","week","month","year"];
export function readView(raw,today){try{const v=JSON.parse(raw);if(v?.schema===1&&validDate(v.date)&&MODES.includes(v.mode))return {date:v.date,mode:v.mode}}catch{}return {date:today,mode:"month"}}
export function serializeView(date,mode){if(!validDate(date)||!MODES.includes(mode))throw Error("Некорректный вид");return JSON.stringify({schema:1,date,mode})}

export function emptyAgenda(searching,filtering,blocked=false){if(blocked)return {symbol:"○",title:"Данные недоступны",detail:"Проверь состояние локального хранилища."};if(searching||filtering)return {symbol:"⌕",title:"Ничего не найдено",detail:"Измени запрос или сбрось фильтры."};return {symbol:"○",title:"День свободен",detail:"Добавь событие, когда появятся планы."}}
export function draftSignature(d){return JSON.stringify([d.title,d.date,d.allDay?null:d.start,d.allDay?null:d.end,d.note,d.allDay,d.category,d.endDate,d.repeat,d.repeatUntil,d.scope,d.place,d.link])}
export function swipeDirection(dx,dy){return Number.isFinite(dx)&&Number.isFinite(dy)&&Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.5?(dx<0?1:-1):0}
