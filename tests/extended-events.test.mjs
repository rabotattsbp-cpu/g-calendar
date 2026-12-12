import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEvent,decodeEvents,encodeEvents,occursOn,eventsFor,monthEventCounts,shiftDay,timeline,searchEvents,editOccurrence,timeSegment,timeLabel,eventPreset,safeEventLink,CATEGORIES,QUICK_CATEGORIES,transferEvent,conflictIdsOnDay} from '../calendar/core.mjs';
import {dayMarkers, draftSignature} from '../calendar/ui.mjs';
import {validateState,nextState,undoState} from '../calendar/storage.mjs';
import {makeBackup,readBackup,mergeBackup} from '../calendar/backup.mjs';
const e=(extra={})=>validateEvent({id:'a',title:'Тест',date:'2026-12-09',start:'09:00',end:'10:00',note:'',allDay:false,category:'general',...extra});
const state=(events=[])=>({schema:1,revision:0,events,rollback:null});
test('legacy v1/v2 normalize without adding fields or losing values',()=>{const old=e();assert.deepEqual(decodeEvents(JSON.stringify({version:1,events:[old]})),[old]);assert.equal(JSON.parse(encodeEvents([old])).version,2);assert.deepEqual(validateState(state([old])),state([old]))});
test('daily series includes anchor and end, excludes past and later dates',()=>{const x=e({repeat:'daily',repeatUntil:'2026-12-11'});assert.deepEqual(['2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12'].map(d=>occursOn(x,d)),[false,true,true,true,false])});
test('weekly and weekdays span civil dates without DST drift',()=>{const weekly=e({date:'2026-03-22',repeat:'weekly'}),work=e({date:'2026-12-11',repeat:'weekdays'});assert.equal(occursOn(weekly,'2026-03-29'),true);assert.equal(occursOn(weekly,'2026-04-05'),true);assert.equal(occursOn(work,'2026-12-12'),false);assert.equal(occursOn(work,'2026-12-14'),true)});
test('monthly 31 and leap-day yearly skip missing days',()=>{const m=e({date:'2026-01-31',repeat:'monthly'}),y=e({date:'2024-02-29',repeat:'yearly'});assert.equal(occursOn(m,'2026-02-28'),false);assert.equal(occursOn(m,'2026-03-31'),true);assert.equal(occursOn(y,'2025-02-28'),false);assert.equal(occursOn(y,'2028-02-29'),true);assert.equal(occursOn(y,'2100-02-28'),false)});
test('all-day spans inclusive across year, no duplicated storage',()=>{const x=e({date:'2026-12-31',allDay:true,endDate:'2027-01-02'});assert.equal(eventsFor([x],'2027-01-01').length,1);assert.equal(eventsFor([x],'2027-01-02').length,1);assert.equal(eventsFor([x],'2027-01-03').length,0);assert.equal(monthEventCounts([x],2026).get('2026-12'),1);assert.equal(monthEventCounts([x],2027).get('2027-01'),1)});
test('reject invalid recurrence, end date and unsupported combinations',()=>{for(const bad of [{repeat:'__proto__'},{repeat:null},{repeatUntil:'2027-01-01'},{repeat:'daily',repeatUntil:'2026-12-08'},{endDate:'2026-12-08'},{end:'09:00'},{endDate:'2026-12-10',repeat:'daily'},{allDay:true,endDate:'2026-12-10',repeat:'daily'},{date:'2026-12-12',repeat:'weekdays'},{repeat:'daily',repeatUntil:'2027-02-29'}])assert.throws(()=>e(bad))});
test('date bounds and invalid date never produce phantom occurrence',()=>{const x=e({date:'1900-01-01',repeat:'daily'});assert.equal(occursOn(x,'9999-12-31'),true);assert.equal(occursOn(x,'10000-01-01'),false);assert.equal(occursOn(x,'1900-02-29'),false);assert.equal(shiftDay('9999-12-31',1),null)});
test('month counts match independent daily scan across leap and century years',()=>{const inputs=[e({id:'d',date:'1900-01-01',repeat:'daily'}),e({id:'w',date:'1900-01-02',repeat:'weekly'}),e({id:'wd',date:'1900-01-01',repeat:'weekdays'}),e({id:'m',date:'1900-01-31',repeat:'monthly'}),e({id:'y',date:'1904-02-29',repeat:'yearly'}),e({id:'limited',date:'2026-12-09',repeat:'daily',repeatUntil:'2026-12-11'})];for(const y of [1900,1904,2000,2026,2027,2100,9999]){const counts=monthEventCounts(inputs,y);for(let m=1;m<=12;m++){const key=y+'-'+String(m).padStart(2,'0');let expected=0;for(let i=1;i<=31;i++){const d=key+'-'+String(i).padStart(2,'0');expected+=inputs.filter(x=>occursOn(x,d)).length}assert.equal(counts.get(key),expected,key)}}});
test('markers and agenda sort occurrences by time, not series anchor',()=>{const a=e({id:'a',date:'2026-01-01',repeat:'daily',start:'12:00',end:'13:00'}),b=e({id:'b',start:'09:00',end:'10:00',category:'work'});const d='2026-12-09',items=eventsFor([a,b],d);assert.deepEqual(items.map(x=>x.id),['b','a']);assert.deepEqual(dayMarkers([a,b],[d,d]).get(d),{count:2,categories:['general','work']});assert.deepEqual(timeline(items).map(x=>[x.id,x.lane]),[['b',0],['a',0]])});
test('extended backups v3 roundtrip and old formats reject extended fields',()=>{const x=e({repeat:'yearly'}),y=e({id:'b',allDay:true,endDate:'2026-12-10'});assert.equal(JSON.parse(encodeEvents([x,y])).version,3);const raw=makeBackup([x,y],new Date('2026-12-10T00:00:00Z'));assert.deepEqual(readBackup(raw),[x,y]);assert.deepEqual(mergeBackup([x],readBackup(raw)),[x,y]);assert.throws(()=>mergeBackup([x],[{...x,title:'другое'}]),/Конфликт ID/);assert.throws(()=>decodeEvents(JSON.stringify({version:2,events:[x]})));assert.throws(()=>decodeEvents(JSON.stringify({version:3,events:[x,x]})))});
test('schema2 migration atomic, old schema rejects extended and downgrade never happens',()=>{const old=state([e()]),x=e({repeat:'daily'}),next=nextState(old,0,[x],true);assert.equal(next.schema,2);assert.equal(next.revision,1);assert.deepEqual(next.rollback,old.events);assert.deepEqual(validateState(next),next);assert.throws(()=>validateState({...next,schema:1}));assert.throws(()=>nextState(next,0,[]));const undo=undoState(next,1);assert.equal(undo.schema,2);assert.deepEqual(undo.events,old.events);assert.equal(undo.rollback,null);assert.equal(nextState(undo,2,[]).schema,2)});
test('extended draft changes are detected',()=>{const x={title:'a',date:'2026-12-09',allDay:true,note:'',category:'general',repeat:'none',endDate:'',repeatUntil:''};for(const patch of [{repeat:'daily'},{endDate:'2026-12-11'},{repeatUntil:'2027-01-01'}])assert.notEqual(draftSignature(x),draftSignature({...x,...patch}))});
test('long-running daily series remains one object; bounded year counting',()=>{const x=e({date:'1900-01-01',repeat:'daily'});assert.equal(JSON.parse(encodeEvents([x])).events.length,1);assert.equal([...monthEventCounts([x],9999).values()].reduce((a,b)=>a+b,0),365)});

test('category must be a string; malformed imports and stored states fail closed',()=>{
 const good=e({category:'work'});assert.deepEqual(searchEvents([good],'','work'),[good]);
 for(const category of [['work'],['general'],{},null,1,true,'__proto__','constructor']){
  const bad={...good,category};assert.throws(()=>validateEvent(bad));
  for(const version of [1,2,3]){const data={version,events:[bad]};assert.throws(()=>decodeEvents(JSON.stringify(data)));assert.throws(()=>readBackup(JSON.stringify({format:'g-calendar-backup',version:1,createdAt:'2026-12-10T00:00:00.000Z',data})))}
  const original=state([good]);const before=JSON.stringify(original);assert.throws(()=>nextState(original,0,[bad],true));assert.equal(JSON.stringify(original),before);assert.throws(()=>validateState({...original,events:[bad]}));assert.throws(()=>validateState({...original,schema:2,rollback:[bad]}));
 }
 assert.equal(validateEvent({...good,category:undefined}).category,'general');
});

test('delete or edit only an occurrence without changing other repetitions',()=>{
 const series=e({repeat:'daily',repeatUntil:'2026-12-13'});
 const deleted=editOccurrence([series],'a','2026-12-10');
 assert.deepEqual(deleted[0].excludedDates,['2026-12-10']);assert.equal(eventsFor(deleted,'2026-12-10').length,0);assert.equal(eventsFor(deleted,'2026-12-11').length,1);
 const changed=editOccurrence(deleted,'a','2026-12-11',e({id:'b',date:'2026-12-12',title:'Отдельное',start:'12:00',end:'13:00'}));
 assert.deepEqual(changed[0].excludedDates,['2026-12-10','2026-12-11']);assert.equal(eventsFor(changed,'2026-12-11').length,0);
 assert.deepEqual(eventsFor(changed,'2026-12-12').map(x=>x.id),['a','b']);assert.equal(monthEventCounts(changed,2026).get('2026-12'),4);
 assert.equal(dayMarkers(changed,['2026-12-10','2026-12-12']).has('2026-12-10'),false);assert.equal(dayMarkers(changed,['2026-12-12']).get('2026-12-12').count,2);
 assert.equal(series.excludedDates,undefined);assert.throws(()=>editOccurrence(changed,'a','2026-12-10'));assert.throws(()=>editOccurrence(changed,'a','2026-12-12',e({id:'a'})));assert.throws(()=>editOccurrence(changed,'a','2026-12-12',e({id:'c',repeat:'daily'})));
});
test('exception dates validated, canonical, and never silently discarded',()=>{
 const x=e({repeat:'weekly',excludedDates:['2026-12-23','2026-12-16']});assert.deepEqual(x.excludedDates,['2026-12-16','2026-12-23']);
 for(const patch of [{repeat:'none'},{excludedDates:['2026-12-10']},{excludedDates:['2026-12-16','2026-12-16']},{excludedDates:'2026-12-16'},{repeatUntil:'2026-12-15'},{date:'2026-12-10'}])assert.throws(()=>validateEvent({...x,...patch}));
 assert.equal(monthEventCounts([x],2026).get('2026-12'),2);
 for(const repeat of ['daily','weekdays','weekly','monthly','yearly']){const a=e({repeat}),b=editOccurrence([a],'a',a.date);assert.equal(monthEventCounts(b,2026).get('2026-12'),monthEventCounts([a],2026).get('2026-12')-1)}
});
test('timed multi-day events clip each day, count midnight exclusively and preserve lanes',()=>{
 const x=e({date:'2026-12-31',start:'22:30',end:'01:15',endDate:'2027-01-02'});assert.deepEqual(timeSegment(x,'2026-12-31'),{start:1350,end:1440});assert.deepEqual(timeSegment(x,'2027-01-01'),{start:0,end:1440});assert.deepEqual(timeSegment(x,'2027-01-02'),{start:0,end:75});assert.equal(timeLabel(x,'2027-01-01'),'00:00 – 24:00');
 const z=e({id:'b',date:'2027-01-01',start:'09:00',end:'10:00'});assert.deepEqual(timeline(eventsFor([z,x],'2027-01-01'),'2027-01-01'),[{id:'a',start:0,end:1440,lane:0},{id:'b',start:540,end:600,lane:1}]);
 const midnight=e({...x,endDate:'2027-01-01',end:'00:00'});assert.equal(occursOn(midnight,'2027-01-01'),false);assert.equal(monthEventCounts([midnight],2027).get('2027-01'),0);assert.equal(dayMarkers([midnight],['2027-01-01']).size,0);
 assert.equal(monthEventCounts([x],2027).get('2027-01'),1);assert.throws(()=>e({endDate:'2026-12-08'}));
 const long=e({date:'1900-01-01',endDate:'9999-12-31'});assert.equal(eventsFor([long],'9999-12-31').length,1);assert.equal([...monthEventCounts([long],2026).values()].reduce((a,b)=>a+b),12);
});
test('advanced schema and v4 backups roundtrip without unsafe downgrade',()=>{
 const x=e({repeat:'daily',excludedDates:['2026-12-10']}),y=e({id:'b',endDate:'2026-12-11',end:'01:00'});const old=nextState(state([e()]),0,[e({repeat:'daily'})],true);const next=nextState(old,1,[x,y],true);
 assert.equal(next.schema,3);assert.deepEqual(validateState(next),next);assert.equal(JSON.parse(encodeEvents([x,y])).version,4);assert.deepEqual(readBackup(makeBackup([x,y])),[x,y]);assert.throws(()=>decodeEvents(JSON.stringify({version:3,events:[x]})));assert.throws(()=>decodeEvents(JSON.stringify({version:3,events:[y]})));assert.throws(()=>validateState({...next,schema:2}));
 const undo=undoState(next,2);assert.equal(undo.schema,3);assert.deepEqual(undo.events,old.events);assert.throws(()=>nextState(next,1,[]));assert.throws(()=>mergeBackup([x],[{...x,excludedDates:['2026-12-11']}]));
});

test('birthday and holiday presets are annual and all day, no automatic official holiday claims',()=>{
 for(const category of ['birthday','holiday']){const p=eventPreset(category);assert.deepEqual(p,{allDay:true,repeat:'yearly'});const x=e({date:'2026-12-09',category,...p});assert.equal(occursOn(x,'2027-12-09'),true);assert.equal(occursOn(x,'2027-12-10'),false);assert.equal(x.start,null);assert.equal(JSON.parse(encodeEvents([x])).version,5)}
 assert.equal(eventPreset('work'),null);assert.equal(QUICK_CATEGORIES.length,5);assert.equal(Object.keys(CATEGORIES).length,10);
});
test('place and safe links survive search, edit, recurrence exceptions and export',()=>{
 const x=e({repeat:'daily',place:'  Берлин, зал 2  ',link:'https://example.com/meet?q=123',category:'sport'});
 assert.equal(x.place,'Берлин, зал 2');assert.equal(searchEvents([x],'зал 2','sport').length,1);assert.equal(searchEvents([x],'example.com').length,1);
 const y=e({...x,id:'b',date:'2026-12-10',repeat:'none',title:'Новая встреча'});const n=editOccurrence([x],'a','2026-12-10',y);assert.deepEqual(readBackup(makeBackup(n)),n);assert.equal(n[1].link,x.link);assert.equal(n[0].place,x.place);
 for(const p of [null,{},'x'.repeat(301)])assert.throws(()=>e({place:p}));
 assert.equal(safeEventLink('https://example.com'),'https://example.com/');assert.equal(safeEventLink('http://example.com/'),'http://example.com/');
 for(const url of ['javascript:alert(1)','data:text/html,x','file:///etc/passwd','//example.com','https://user:pass@example.com','https://example.com\\evil','https://example.com/\n','https://','https://example.com/ bad','https://example.com/'+ 'x'.repeat(2048),null,{}])assert.throws(()=>safeEventLink(url),String(url));
 assert.equal(e({place:'   ',link:''}).place,undefined);assert.equal(e({place:'   ',link:''}).link,undefined);
});
test('schema4 migration and v5 backup protect new metadata from older clients',()=>{
 const old=nextState(state([e()]),0,[e({repeat:'daily',excludedDates:['2026-12-10']})],true);const x=e({category:'family',place:'Дом',link:'https://example.com/'}),next=nextState(old,1,[x],true);
 assert.equal(next.schema,4);assert.deepEqual(validateState(next),next);assert.equal(JSON.parse(encodeEvents([x])).version,5);assert.throws(()=>validateState({...next,schema:3}));assert.throws(()=>decodeEvents(JSON.stringify({version:4,events:[x]})));assert.throws(()=>decodeEvents(JSON.stringify({version:4,events:[e({place:'Дом'})]})));
 const restored=undoState(next,2);assert.equal(restored.schema,4);assert.deepEqual(restored.events,old.events);assert.throws(()=>mergeBackup([x],[{...x,place:'Другое'}]));
 for(const patch of [{place:'Дом'},{link:'https://example.com/'}])assert.notEqual(draftSignature({}),draftSignature(patch));
});

test('copy and move preserve metadata, ID semantics and multi-day span',()=>{
 const x=e({date:'2026-12-31',endDate:'2027-01-02',place:'Зал',link:'https://example.com/',note:'Запись',category:'sport'});
 const c=transferEvent([x],'a',null,'2027-02-28','copy','b');assert.equal(c.events.length,2);assert.deepEqual(c.events[0],x);assert.deepEqual(c.event,{...x,id:'b',date:'2027-02-28',endDate:'2027-03-02'});
 const m=transferEvent(c.events,'a',null,'2027-01-05','move');assert.equal(m.events.length,2);assert.equal(m.event.id,'a');assert.equal(m.event.endDate,'2027-01-07');assert.deepEqual(readBackup(makeBackup(m.events)),m.events);
 assert.throws(()=>transferEvent([x],'a',null,'9999-12-31','copy','b'));assert.throws(()=>transferEvent([x],'a',null,x.date,'move'));assert.throws(()=>transferEvent([x],'a',null,'2027-01-01','copy','a'));assert.throws(()=>transferEvent([x],'missing',null,x.date,'copy','b'));
});
test('copy series occurrence does not change series; move excludes only chosen occurrence',()=>{
 const x=e({repeat:'daily',repeatUntil:'2026-12-15',excludedDates:['2026-12-10']});
 const c=transferEvent([x],'a','2026-12-11','2026-12-20','copy','b');assert.deepEqual(c.events[0],x);assert.equal(c.event.repeat,undefined);
 const m=transferEvent(c.events,'a','2026-12-12','2026-12-21','move','c');assert.deepEqual(m.events[0].excludedDates,['2026-12-10','2026-12-12']);assert.equal(occursOn(m.events[0],'2026-12-13'),true);assert.equal(m.event.repeat,undefined);
 assert.throws(()=>transferEvent([x],'a','2026-12-10','2026-12-20','move','b'));assert.throws(()=>transferEvent([x],'a',null,'2026-12-20','copy','b'));
 const n=nextState(state([x].map(y=>e())),0,m.events);assert.deepEqual(validateState(n).events,m.events);
});
test('day conflict sweep handles boundaries, nested intervals, recurrence, midnight and all-day',()=>{
 const a=e({id:'a',start:'09:00',end:'12:00'}),b=e({id:'b',start:'09:30',end:'10:00'}),c=e({id:'c',start:'10:30',end:'11:00'}),d=e({id:'d',start:'12:00',end:'13:00'}),z=e({id:'z',allDay:true});
 assert.deepEqual([...conflictIdsOnDay([a,b,c,d,z],a.date)].sort(),['a','b','c']);
 const overnight=e({id:'o',date:'2026-12-08',start:'22:00',endDate:'2026-12-09',end:'10:00'});assert.deepEqual([...conflictIdsOnDay([overnight,b,d],a.date)].sort(),['b','o']);
 const series=e({id:'s',repeat:'daily',excludedDates:['2026-12-10']});assert.equal(conflictIdsOnDay([series,e({id:'t',date:'2026-12-10'})],'2026-12-10').size,0);
 assert.equal(conflictIdsOnDay([a,b],'bad').size,0);
});
