export const APP_VERSION='2026.11.29.31';
export async function manageUpdates({busy,onWaiting=()=>{}}){
 if(!('serviceWorker' in navigator))return;
 const hadController=!!navigator.serviceWorker.controller;
 let registration,reloadPending=false,reloading=false,checking=false,started=false;
 const apply=()=>{if(!reloadPending||reloading||document.hidden||busy())return;reloading=true;location.reload();};
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController){reloadPending=true;onWaiting();apply();}});
 // A cached page can report navigator.onLine even when its origin is unavailable.
 // Check the real origin before asking WebKit to fetch a new worker.
 const reachable=async()=>{if(!navigator.onLine)return false;try{const r=await fetch('./sw.js?__update_probe=1',{cache:'no-store',signal:AbortSignal.timeout(5000)});return r.ok;}catch{return false;}};
 const activate=()=>{if(registration?.waiting)registration.waiting.postMessage('ACTIVATE');};
 const watch=worker=>worker?.addEventListener('statechange',()=>{if(worker.state==='installed')activate();});
 const attach=()=>{if(!registration||started)return;started=true;watch(registration.installing);registration.addEventListener('updatefound',()=>watch(registration.installing));activate();};
 const check=async()=>{apply();if(checking||document.hidden||!navigator.onLine)return;checking=true;
  try{
   if(!await reachable())return;
   if(!registration){registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});attach();}
   else await registration.update();
  }catch{/* Offline or transient failure; retry at the next online/visible check. */}
  finally{checking=false;}
 };
 try{registration=await navigator.serviceWorker.getRegistration();attach();}catch{}
 document.addEventListener('visibilitychange',()=>{void check();});window.addEventListener('online',()=>{void check();});
 document.addEventListener('close',apply,true);setInterval(apply,500);setInterval(()=>{void check();},60000);void check();
}
