export const APP_VERSION='2026.11.29.19';
export async function manageUpdates({busy,onWaiting=()=>{}}){
 if(!('serviceWorker' in navigator))return;
 const hadController=!!navigator.serviceWorker.controller;
 let registration,reloadPending=false,reloading=false;
 const apply=()=>{if(!reloadPending||reloading||document.hidden||busy())return;reloading=true;location.reload();};
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController){reloadPending=true;onWaiting();apply();}});
 try{registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});}catch{
  // Safari can refuse an update check while offline; the saved app still works.
  window.addEventListener('online',()=>{void manageUpdates({busy,onWaiting});},{once:true});return;
 }
 const activate=()=>{if(registration.waiting)registration.waiting.postMessage('ACTIVATE');};
 const watch=worker=>worker?.addEventListener('statechange',()=>{if(worker.state==='installed')activate();});
 watch(registration.installing);registration.addEventListener('updatefound',()=>watch(registration.installing));activate();
 const check=()=>{if(navigator.onLine&&!document.hidden)void registration.update().catch(()=>{});apply();};
 document.addEventListener('visibilitychange',check);window.addEventListener('online',check);
 document.addEventListener('close',apply,true);setInterval(apply,500);setInterval(check,60000);check();
}
