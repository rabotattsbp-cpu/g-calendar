import {decodeEvents,encodeEvents,isExtendedEvent,isAdvancedEvent,isMetadataEvent} from "./core.mjs?v=0.6.0+4";
export const LEGACY_KEY="g-calendar.events.v1";
export const DATABASE="g-calendar-storage";
const STORE="state",KEY="calendar",MAX_REVISION=Number.MAX_SAFE_INTEGER;
export function normalizeEvents(events){return decodeEvents(encodeEvents(events))}
export function validateState(value){
 if(!value||![1,2,3,4].includes(value.schema)||!Number.isSafeInteger(value.revision)||value.revision<0||!Array.isArray(value.events))throw Error("Повреждённое или неизвестное хранилище");
 const events=decodeEvents(JSON.stringify({version:value.schema===4?5:value.schema===3?4:value.schema===2?3:2,events:value.events}));
 const rollback=value.rollback===null?null:decodeEvents(JSON.stringify({version:value.schema===4?5:value.schema===3?4:value.schema===2?3:2,events:value.rollback}));
 return {schema:value.schema,revision:value.revision,events,rollback};
}
export function nextState(current,expected,events,keepRollback=false){
 const old=validateState(current);
 if(old.revision!==expected)throw Error("Данные изменились в другой вкладке. Обнови данные и повтори действие.");
 if(old.revision>=MAX_REVISION)throw Error("Исчерпан номер ревизии");
 const normalized=normalizeEvents(events);return {schema:old.schema===4||normalized.some(isMetadataEvent)?4:old.schema===3||normalized.some(isAdvancedEvent)?3:old.schema===2||normalized.some(isExtendedEvent)?2:1,revision:old.revision+1,events:normalized,rollback:keepRollback?old.events:null};
}
export function undoState(current,expected){
 const old=validateState(current);
 if(old.rollback===null)throw Error("Нет доступного восстановления");
 return nextState(old,expected,old.rollback);
}
function transaction(db,mode,operation){
 return new Promise((resolve,reject)=>{
  let tx,result,failure;
  try{tx=db.transaction(STORE,mode)}catch(e){reject(e);return}
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||tx.error||Error("Транзакция отменена"));
  const store=tx.objectStore(STORE),request=store.get(KEY);
  request.onsuccess=()=>{try{const out=operation(request.result);result=out.value;if(out.write)store.put(out.value,KEY)}catch(e){failure=e;tx.abort()}};
 });
}
export async function openStorage(legacyReader=()=>localStorage.getItem(LEGACY_KEY),factory=globalThis.indexedDB){
 if(!factory)throw Error("IndexedDB недоступна");
 const db=await new Promise((resolve,reject)=>{
  const req=factory.open(DATABASE,1);let settled=false;
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)};
  req.onerror=()=>{settled=true;reject(req.error||Error("Не удалось открыть хранилище"))};
  req.onblocked=()=>{settled=true;reject(Error("Закрой остальные вкладки календаря и повтори"))};
  req.onsuccess=()=>{if(settled){req.result.close();return}settled=true;resolve(req.result)};
 });
 db.onversionchange=()=>db.close();
 try{
  await transaction(db,"readwrite",raw=>{
   if(raw!==undefined)return {value:validateState(raw),write:false};
   // Read old data only if the database has no state. Preserve original legacy bytes.
   const events=decodeEvents(legacyReader());return {value:{schema:events.some(isMetadataEvent)?4:events.some(isAdvancedEvent)?3:events.some(isExtendedEvent)?2:1,revision:0,events,rollback:null},write:true};
  });
 }catch(e){db.close();throw e}
 return {
  read:()=>transaction(db,"readonly",raw=>({value:validateState(raw),write:false})),
  save:(revision,events,keepRollback=false)=>transaction(db,"readwrite",raw=>({value:nextState(raw,revision,events,keepRollback),write:true})),
  undo:revision=>transaction(db,"readwrite",raw=>({value:undoState(raw,revision),write:true})),
  close:()=>db.close()
 };
}
