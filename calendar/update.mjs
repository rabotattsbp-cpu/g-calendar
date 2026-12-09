export const UPDATE_INTERVAL=10000;
export function createUpdatePoller({check,allowed,onSlow=()=>{},onError=()=>{},now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,interval=UPDATE_INTERVAL,slowAfter=20000}){
 let timer=null,watchdog=null,running=false,stopped=false,lastStart=-Infinity;
 function clear(){if(timer!==null){clearTimer(timer);timer=null}}
 function schedule(){clear();if(stopped||running||!allowed())return;timer=setTimer(()=>{timer=null;void run(false)},Math.max(0,lastStart+interval-now()))}
 async function run(manual=false){
  if(stopped||running||!allowed())return false;
  clear();running=true;lastStart=now();watchdog=setTimer(()=>onSlow(),slowAfter);
  try{await check(manual)}catch(e){onError(e)}finally{clearTimer(watchdog);watchdog=null;running=false;schedule()}
  return true;
 }
 return {wake:schedule,manual:()=>run(true),pause:clear,stop:()=>{stopped=true;clear();if(watchdog!==null)clearTimer(watchdog)},get running(){return running}};
}
