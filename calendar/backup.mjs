import {decodeEvents,encodeEvents} from "./core.mjs?v=0.6.0+2";
export const MAX_BACKUP_BYTES=32*1024*1024;
const normalized=events=>decodeEvents(encodeEvents(events));
export function makeBackup(events,now=new Date()){
 const raw=JSON.stringify({format:"g-calendar-backup",version:1,createdAt:now.toISOString(),data:JSON.parse(encodeEvents(events))},null,2);
 if(new TextEncoder().encode(raw).length>MAX_BACKUP_BYTES)throw Error("Резервная копия превышает 32 МБ");
 return raw;
}
export function readBackup(raw){
 if(typeof raw!=="string"||new TextEncoder().encode(raw).length>MAX_BACKUP_BYTES)throw Error("Некорректный размер резервной копии");
 const b=JSON.parse(raw);
 if(!b||b.format!=="g-calendar-backup"||b.version!==1||typeof b.createdAt!=="string"||!Number.isFinite(Date.parse(b.createdAt))||new Date(b.createdAt).toISOString()!==b.createdAt||!b.data)throw Error("Неизвестный или повреждённый формат резервной копии");
 return decodeEvents(JSON.stringify(b.data));
}
export function mergeBackup(current,incoming){
 const result=normalized(current),map=new Map(result.map(e=>[e.id,e]));
 for(const e of normalized(incoming)){const old=map.get(e.id);if(old&&JSON.stringify(old)!==JSON.stringify(e))throw Error("Конфликт ID: разные события с одинаковым идентификатором. Импорт отменён.");if(!old){result.push(e);map.set(e.id,e)}}
 return result;
}
