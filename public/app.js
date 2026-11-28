import {APP_VERSION,manageUpdates} from './updates.js';
import {GitHubBackup} from './github-store.js';
import {BACKUP_REPOSITORY,APP_REPOSITORY,queueMissingRecords,retireOldConnection} from './connection.js';
import {AddressSearch,strongAddress} from './addresses.js';
import {GoogleCalendar,googleEventURL} from './google-calendar.js';
import {emptyState,live,DEFAULT_SETTINGS,estimateVolume,validate,queueChange,integrateSync,calendarICS,invitationStatus,jobRemovalChanges,jobCosts,jobPoint} from './domain.js';
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID(),money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(Number(n)||0);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
const getSettings=()=>({...DEFAULT_SETTINGS,...box.state.settings.main});
const countPending=()=>Object.keys(box.pending).length+Object.keys(box.outbox).length+Object.keys(box.uploads).length;
const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',jobs:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18m-9-2v4"/>',crew:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5v2"/>',gallery:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
const truckIcon='<svg class="truck-icon" viewBox="0 0 32 24" aria-hidden="true"><path d="M2 16h27V9l-5-5h-5v12M3 6l7-4 8 4-3 9H6zM22 5v6h7M3 16v3h2m8 0h8m7 0h2v-3"/><circle cx="9" cy="19" r="3"/><circle cx="24" cy="19" r="3"/></svg>';
const truckBadge=j=>j.concreteBooked?'<span class="truck-badge" title="Concrete booked" aria-label="Concrete booked">'+truckIcon+'</span>':'';
const statusLabel=j=>({planned:'Planned',preparing:'In progress',booked:'Planned',complete:'Complete',cancelled:'Cancelled'}[j.status]||j.status);
let publicConfig={googleClientId:''};
let googleCalendar;
let syncTask=null;
const headerIcons={refresh:'<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 4v7h-7"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>'};
const headerIcon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+headerIcons[name]+'</svg>';
const addressSearch=new AddressSearch();
let monthAnimating=false,pendingRender=false;
let selectingDays=true,selectedDays=new Set(),swipeStart=null,suppressDayClickUntil=0,monthMotion=0,photoSelection=null;
let db,box,view='calendar',jobId=null,jobTab='details',selected=today(),month=selected.slice(0,7),filter='',statusFilter='active',galleryFilter='',syncing=false,server={configured:false},syncError='',calendarError='',mapObject,photoURLs=new Map(),serverChecked=false;
async function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('brunacci-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv');r.result.createObjectStore('blobs');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function read(store,key){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).get(key);r.onsuccess=()=>{const value=r.result;resolve(store==='blobs'&&value?.bytes?new Blob([value.bytes],{type:value.type}):value);};r.onerror=()=>reject(r.error);});}
let storageWrites=0,fileOperations=0;
async function write(store,key,value){storageWrites++;try{return await writeStored(store,key,value);}finally{storageWrites--;}}
async function writeStored(store,key,value){if(store==='blobs'&&value instanceof Blob)value={bytes:await value.arrayBuffer(),type:value.type};return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage is full. Export a backup.'));});}
async function locked(fn){return navigator.locks?navigator.locks.request('brunacci-data',fn):fn();}
async function updateBox(fn){return locked(async()=>{const fresh=await read('kv','box');if(fresh)box=fresh;await fn(box);await write('kv','box',box);});}
async function save(kind,record){
 validate(kind,record);await updateBox(b=>{const old=b.state[kind]?.[record.id];record={...record,version:old?.version||0,updatedAt:new Date().toISOString()};b.pending=queueChange(b.pending,kind,record,old);b.state[kind][record.id]=record;});
 render();void sync();if(kind==='jobs'&&record.addressPending)void resolveAddresses();
}
function backup(){if(!box.github)throw Error('Connect GitHub backup first.');return new GitHubBackup(box.github);}
async function api(path,options={}){
 const data=options.body&&typeof options.body==='string'?JSON.parse(options.body):{};
 if(path==='status')return {configured:!!box.github,emailReady:!!(getSettings().googleClientId||publicConfig.googleClientId),photosReady:true};
 if(path==='me'){const result=await backup().connect();if(box.github.branch!==result.branch)await updateBox(b=>b.github.branch=result.branch);return {email:result.account};}
 if(path==='logout')return {ok:true};
 if(path==='state')return backup().readState();
 if(path==='sync')return backup().sync(data.changes);
 if(path.startsWith('files/')&&options.method==='PUT'){await backup().putFile(path.split('/').pop(),options.body);return {ok:true};}
 if(path==='invitations'){
  if(!googleCalendar?.connected)throw Error('Connect Google Calendar to send pending invites.');
  return googleCalendar.invite(data,box.state);
 }
 if(path==='feeds'&&options.method==='GET')return {feeds:live(box.state,'feeds')};
 throw Error('This action is unavailable.');
}
function toast(text){$('#toast').textContent=text;$('#toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').style.display='none',4500);}
function dialog(title,content){modal.innerHTML='<div class="dialog-head"><h2>'+esc(title)+'</h2><button class="ghost" data-action="close" aria-label="Close">×</button></div>'+content;if(!modal.open)modal.showModal();}
const field=(label,name,value='',type='text',extra='')=>'<label for="f-'+name+'">'+label+'</label><input id="f-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'>';
const area=(label,name,value='')=>'<label for="f-'+name+'">'+label+'</label><textarea id="f-'+name+'" name="'+name+'">'+esc(value)+'</textarea>';
const check=(label,name,checked,value='on')=>'<label class="check"><input type="checkbox" name="'+name+'" value="'+esc(value)+'" '+(checked?'checked':'')+'>'+esc(label)+'</label>';
const selectField=(label,name,value,options)=>'<label for="f-'+name+'">'+label+'</label><select id="f-'+name+'" name="'+name+'">'+options.map(o=>'<option value="'+esc(o[0])+'" '+(value===o[0]?'selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select>';
const formEnd=label=>'<div class="field-error" role="alert"></div><div class="actions"><button type="submit">'+label+'</button><button type="button" class="ghost" data-action="close">Cancel</button></div></form>';
function onForm(handler){modal.querySelector('form').onsubmit=async e=>{e.preventDefault();const form=e.target,button=e.submitter;if(form.elements.namedItem('planJob')||form.elements.namedItem('start')||form.elements.namedItem('status'))reconnectGoogleIfNeeded();button.disabled=true;try{await handler(new FormData(form));if(form.isConnected)modal.close();}catch(error){if(form.isConnected)form.querySelector('.field-error').textContent=error.message;else toast(error.message);}finally{button.disabled=false;}};}
function header(title,subtitle,action,label){return '<div class="page-heading"><div><h1>'+title+'</h1>'+(subtitle?'<p class="muted">'+subtitle+'</p>':'')+'</div>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function empty(title,action,label){return '<div class="card empty"><h2>'+title+'</h2>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function syncLabel(){if(!navigator.onLine)return 'Offline · '+countPending()+' pending';if(syncing)return 'Syncing…';if(syncError)return 'Sync needs attention';if(!box.github)return 'On this phone';return countPending()?countPending()+' pending':'Backed up';}
function nav(){return '<nav class="nav" aria-label="Main">'+Object.entries({calendar:'Calendar',jobs:'Jobs',crew:'Contractors',gallery:'Photos',more:'More'}).map(([id,label])=>'<button data-view="'+id+'" class="'+((view===id||(id==='jobs'&&view==='job')||(id==='more'&&view==='map'))?'active':'')+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg>'+label+'</button>').join('')+'</nav>';}
function render(){
 if(monthAnimating){pendingRender=true;return;}
 if(!box)return;
 if(!box.usingLocal&&!box.email){app.innerHTML='<main class="welcome"><img src="./assets/logo.png" alt="Brunacci Concreting"><h1>Brunacci Concreting</h1><div class="card"><button class="full" data-action="login">Connect backup</button><button class="ghost full" style="margin-top:12px" data-action="start-local">Use on this phone</button></div></main>';return;}
 const pages={calendar:calendarPage,jobs:jobsPage,crew:crewPage,gallery:galleryPage,job:jobPage,more:morePage,map:mapPage,notifications:notificationsPage};
 app.innerHTML='<header class="topbar"><div class="brand"><img src="./assets/logo.png" alt="Brunacci Concreting"></div><div class="top-actions"><span class="sync-status '+(syncError||!navigator.onLine?'warn':'')+'">'+esc(syncLabel())+'</span><button class="top-icon" data-action="refresh" aria-label="Refresh" title="Refresh" '+(syncing?'disabled':'')+'>'+headerIcon('refresh')+'</button><button class="top-icon" data-view="notifications" aria-label="Notifications" title="Notifications">'+headerIcon('bell')+(unreadCount()?'<span class="notification-count">'+Math.min(unreadCount(),99)+'</span>':'')+'</button></div></header><main class="workspace">'+(box.conflicts.length?'<div class="notice"><button class="secondary" data-action="conflicts">'+box.conflicts.length+' conflicting edit(s) · Review</button></div>':'')+(pages[view]||jobsPage)()+'</main>'+nav();
 for(const image of app.querySelectorAll('.brand img,.welcome img'))image.onerror=()=>{image.style.display='none';image.parentElement.append('Brunacci Concreting');};
 if(view==='gallery'||view==='job'&&jobTab==='photos')void loadThumbnails();
 if(view==='map'){setTimeout(makeMap,0);if(!resolveAddresses.running)void resolveAddresses();}
}
function unreadCount(){return (box.notifications||[]).filter(n=>!n.read).length;}
function collectNotifications(b){
 b.responseSeen||={};b.notifications||=[];
 for(const i of Object.values(b.state.invitations||{})){
  const previous=b.responseSeen[i.id];b.responseSeen[i.id]=i.status;
  if(previous===i.status||!['confirmed','declined'].includes(i.status))continue;
  const event=b.state.events[i.eventId],job=b.state.jobs[i.jobId||event?.jobId],person=b.state.contractors[i.contractorId];
  b.notifications.unshift({id:uid(),eventId:i.eventId,jobId:job?.id,person:person?.name||'Contractor',job:job?.title||'Job',date:event?.start?.slice(0,10)||i.start?.slice(0,10)||'',status:i.status,at:new Date().toISOString(),read:false});
 }
 b.notifications=b.notifications.slice(0,200);
}
function notificationsPage(){
 const items=box.notifications||[];
 return header('Notifications','Contractor responses','read-notifications','Mark all read')+(items.length?items.map(n=>'<article class="card notification '+(!n.read?'unread':'')+'"><div class="row between"><span class="badge '+n.status+'">'+(n.status==='confirmed'?'Accepted':'Declined')+'</span><small>'+esc(new Date(n.at).toLocaleString('en-AU',{dateStyle:'short',timeStyle:'short'}))+'</small></div><h3>'+esc(n.person)+' '+(n.status==='confirmed'?'accepted':'declined')+'</h3><p class="muted">'+esc(n.job)+(n.date?' · '+esc(dateLabel(n.date)):'')+'</p>'+(n.jobId?'<button class="secondary" data-action="open-job" data-id="'+esc(n.jobId)+'">View job</button>':'')+'</article>').join(''):'<div class="card empty"><h2>No notifications yet</h2><p>Contractor responses will appear here after refreshing.</p></div>');
}
function eventCard(event){
 const job=box.state.jobs[event.jobId],invites=Object.values(box.state.invitations||{}).filter(i=>i.eventId===event.id),crew=(event.contractorIds||[]).map(id=>box.state.contractors[id]?.name).filter(Boolean);
 const confirmed=invites.filter(i=>invitationStatus(i,event,job)==='confirmed').map(i=>i.contractorId);
 return '<article class="card event-row '+event.type+'"><div class="row between"><div><p class="event-time">'+esc(event.start.slice(11))+'–'+esc(event.end.slice(11))+' · '+esc(event.type)+'</p><h3>'+esc(job?.title||'Job')+'</h3></div><button class="ghost" data-action="edit-event" data-id="'+event.id+'">Edit</button></div><p class="muted">'+esc(job?.address||'')+'</p><div class="row">'+crew.map(n=>'<span class="badge">'+esc(n)+'</span>').join('')+'</div><div class="actions"><button class="secondary" data-action="open-job" data-id="'+event.jobId+'">Job</button>'+'<button class="ghost" data-action="requests" data-id="'+event.id+'">Crew · '+new Set(confirmed).size+'/'+crew.length+' confirmed</button></div></article>';
}
function calendarEvents(day){return live(box.state,'events').filter(e=>{const j=box.state.jobs[e.jobId];return j&&!j.deleted&&j.status!=='cancelled'&&e.start.slice(0,10)<=day&&e.end.slice(0,10)>=day;}).sort((a,b)=>a.start.localeCompare(b.start));}
function changeMonth(delta){
 if(monthAnimating)return;
 const previous=$('.calendar .days')?.cloneNode(true),[y,m]=month.split('-').map(Number),d=new Date(y,m-1+delta,1,12);
 month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');selected=month+'-01';monthMotion=0;render();
 const current=$('.calendar .days'),stage=$('.calendar');
 if(!previous||!current||!current.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 monthAnimating=true;suppressDayClickUntil=Date.now()+300;stage.style.position='relative';previous.className='days month-outgoing';previous.setAttribute('aria-hidden','true');previous.inert=true;previous.style.cssText='position:absolute;left:0;width:100%;pointer-events:none;top:'+current.offsetTop+'px';stage.append(previous);
 const options={duration:280,easing:'cubic-bezier(.22,.61,.36,1)',fill:'both'};
 const outgoing=previous.animate([{transform:'translateX(0)'},{transform:'translateX('+(-delta*100)+'%)'}],options),incoming=current.animate([{transform:'translateX('+(delta*100)+'%)'},{transform:'translateX(0)'}],options);
 Promise.allSettled([outgoing.finished,incoming.finished]).then(()=>{previous.remove();incoming.cancel();monthAnimating=false;if(pendingRender){pendingRender=false;render();}});
}
function calendarPage(){
 const [year,mo]=month.split('-').map(Number),first=new Date(year,mo-1,1,12),offset=(first.getDay()+6)%7;
 const days=Array.from({length:42},(_,i)=>{const d=new Date(year,mo-1,i-offset+1,12),key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),es=calendarEvents(key),active=selectingDays?selectedDays.has(key):key===selected;return '<button class="day '+(key.slice(0,7)!==month?'dim ':'')+(key===today()?'today ':'')+(active?'selected':'')+'" data-day="'+key+'" aria-pressed="'+active+'" aria-label="'+esc(dateLabel(key))+'"><span class="dayno">'+d.getDate()+'</span>'+es.slice(0,2).map(e=>'<span class="cal-event '+e.type+'" title="'+esc(box.state.jobs[e.jobId]?.title)+'">'+esc(box.state.jobs[e.jobId]?.title)+'</span>').join('')+(es.length>2?'<small>+'+(es.length-2)+'</small>':'')+'</button>';}).join('');
 const previewDays=selectedDays.size?[...selectedDays].sort():[selected];
 const preview=previewDays.map(day=>{const events=calendarEvents(day);return '<section class="schedule-list"><div class="row between"><h2>'+esc(dateLabel(day))+'</h2><button class="ghost" data-action="new-event" data-date="'+day+'">+ Day</button></div>'+events.map(eventCard).join('')+(events.length?'':'<p class="muted">No jobs scheduled</p>')+'</section>';}).join('');
 return (googleCalendar?.remembered&&!googleCalendar.connected?'<div class="notice row between"><span>Reconnect Google to send calendar changes.</span><button data-action="connect-calendar">Reconnect Google</button></div>':'')+header('Calendar','',selectedDays.size?'cancel-selection':'',selectedDays.size?'Clear':'')+'<div class="toolbar row between calendar-toolbar"><button class="ghost" data-action="prev-month" aria-label="Previous month">‹</button><h2 style="margin:0">'+first.toLocaleDateString('en-AU',{month:'long',year:'numeric'})+'</h2><button class="ghost" data-action="next-month" aria-label="Next month">›</button><button class="secondary" data-action="today">Today</button></div><div class="calendar"><div class="weekdays">'+['MON','TUE','WED','THU','FRI','SAT','SUN'].map(d=>'<span>'+d+'</span>').join('')+'</div><div class="days '+(monthMotion>0?'slide-next':monthMotion<0?'slide-prev':'')+'">'+days+'</div></div><div class="selection-bar"><b>'+selectedDays.size+' '+(selectedDays.size===1?'day':'days')+' selected</b><button data-action="plan-days" '+(!selectedDays.size?'disabled':'')+' aria-label="Continue">Assign days</button></div>'+preview;
}
function dayPlanner(dates=[selected],forceNew=false){
 dates=[...dates].sort();const jobs=live(box.state,'jobs').filter(j=>!['cancelled','complete'].includes(j.status));
 dialog(dates.length===1?dateLabel(dates[0]):'Plan '+dates.length+' days','<form>'+selectField('Job','planJob',forceNew||!jobs.length?'new':view==='job'?jobId:jobs[0].id,[['new','+ New job'],...jobs.map(j=>[j.id,j.title])])+'<div id="plan-new-job">'+field('Job name','title','','text','maxlength="180"')+field('Address','address','','text','autocomplete="off"')+'<div id="address-results"></div></div><div class="day-plan-list">'+dates.map((date,i)=>'<div class="plan-day"><b>'+esc(dateLabel(date))+'</b>'+selectField('Work','type-'+i,i===dates.length-1&&dates.length>1?'pour':'prep',[['excavate','Excavate'],['prep','Prep'],['pour','Pour']])+'</div>').join('')+'</div><div class="grid2 form-grid"><div>'+field('Start','startTime','07:00','time','required')+'</div><div>'+field('Finish','endTime','15:00','time','required')+'</div></div><label>Contractors · all selected days</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',false,c.id)).join('')+formEnd('Save days'));
 const choice=modal.querySelector('[name=planJob]'),newJob=$('#plan-new-job');const toggle=()=>{newJob.hidden=choice.value!=='new';modal.querySelector('[name=title]').required=choice.value==='new';};choice.onchange=toggle;toggle();
 const address=attachAddress(modal.querySelector('[name=address]'));
 onForm(async data=>{
  let job=data.get('planJob'),newRecord;
  if(job==='new'){newRecord={id:uid(),title:data.get('title').trim(),address:data.get('address').trim(),status:'planned',waste:10,...await address.resolve()};job=newRecord.id;}
  const records=dates.map((date,i)=>({id:uid(),jobId:job,type:data.get('type-'+i),start:date+'T'+data.get('startTime'),end:date+'T'+data.get('endTime'),contractorIds:data.getAll('contractorIds')}));
  if(newRecord)validate('jobs',newRecord);for(const r of records)validate('events',r);
  await updateBox(b=>{for(const [kind,r] of [...(newRecord?[['jobs',newRecord]]:[]),...records.map(r=>['events',r])]){r.version=0;r.updatedAt=new Date().toISOString();b.pending=queueChange(b.pending,kind,r,null);b.state[kind][r.id]=r;}});
  selectingDays=true;selectedDays.clear();selected=dates[0];month=selected.slice(0,7);view='calendar';render();void sync();
 });
}
function attachAddress(input,existing={}){
 const results=$('#address-results');let picked=existing.address===input.value&&existing.lat!==''&&existing.lat!=null?{address:existing.address,lat:existing.lat,lng:existing.lng,addressVerified:existing.addressVerified}:null,timer,request=0;
 input.oninput=()=>{picked=null;clearTimeout(timer);const n=++request;if(input.value.trim().length<5){results.innerHTML='';return;}timer=setTimeout(async()=>{try{const query=input.value.trim(),items=await addressSearch.search(query);if(n!==request||!input.isConnected)return;results.innerHTML=items.map((p,i)=>'<button type="button" class="address-option" data-address-index="'+i+'">'+esc(p.address)+'</button>').join('')+(items.length?'<small>'+esc(items[0].source||'© OpenStreetMap contributors')+'</small>':'<small>No exact address found. Your typed address will be kept; add the suburb or postcode to refine.</small>');results.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{picked=items[i];input.value=picked.address;results.innerHTML='';});}catch{results.innerHTML='';}},700);};
 return {async resolve(){clearTimeout(timer);request++;const value=input.value.trim();if(!value)return {address:'',lat:'',lng:'',addressPending:false,addressVerified:false};if(picked)return {...picked,addressPending:false};try{const candidates=await Promise.race([addressSearch.search(value),new Promise((_,reject)=>setTimeout(()=>reject(Error('Lookup pending')),2500))]),match=strongAddress(value,candidates);if(match)return {...match,addressPending:false};}catch{}return {address:value,lat:'',lng:'',addressPending:true,addressVerified:false};}};
}
async function resolveAddresses(){
 if(!navigator.onLine||resolveAddresses.running)return;resolveAddresses.running=true;
 try{for(const job of live(box.state,'jobs').filter(j=>j.address&&(!jobPoint(j)||j.addressPending))){try{const match=strongAddress(job.address,await addressSearch.search(job.address));if(match){const current=box.state.jobs[job.id];if(current&&!current.deleted&&current.address===job.address)await save('jobs',{...current,...match,addressPending:false});}}catch{continue;}}}finally{resolveAddresses.running=false;}
}
function jobsPage(){
 const jobs=live(box.state,'jobs').filter(j=>(statusFilter==='all'||statusFilter==='active'?!['complete','cancelled'].includes(j.status)||statusFilter==='all':j.status===statusFilter)&&[j.title,j.address,j.customer].join(' ').toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 return header('Jobs','', 'new-job','+ Job')+'<div class="toolbar"><input id="job-search" aria-label="Search jobs" placeholder="Search jobs" value="'+esc(filter)+'"><select id="job-filter" aria-label="Filter status" style="width:auto">'+[['active','Active'],['all','All jobs'],['complete','Completed'],['cancelled','Cancelled']].map(([v,t])=>'<option value="'+v+'" '+(statusFilter===v?'selected':'')+'>'+t+'</option>').join('')+'</select></div>'+(jobs.length?jobs.map(j=>'<article class="card clickable" data-action="open-job" data-id="'+j.id+'"><div class="row between"><h3>'+esc(j.title)+'</h3><div class="row">'+truckBadge(j)+'<span class="badge '+j.status+'">'+esc(statusLabel(j))+'</span></div></div><p class="muted">'+esc(j.address||'')+'</p><div class="row"><span>'+esc(j.area||0)+' m²</span><span class="muted">·</span><span>'+esc(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' m³ est.</span></div></article>').join(''):empty('No jobs yet','new-job','+ Job'));
}
function crewPage(){const crew=live(box.state,'contractors').sort((a,b)=>a.name.localeCompare(b.name));return header('Contractors','', 'new-contractor','+ Person')+(crew.length?crew.map(c=>'<article class="card"><div class="row between"><div><h3>'+esc(c.name)+'</h3><span class="muted">'+esc(c.trade||'')+'</span></div><button class="ghost" data-action="edit-contractor" data-id="'+c.id+'">Edit</button></div><div class="actions">'+(c.phone?'<a class="button secondary" href="tel:'+esc(c.phone.replace(/[^\d+]/g,''))+'">Call</a>':'')+(c.email?'<a class="button ghost" href="mailto:'+esc(c.email)+'">Email</a>':'')+'</div></article>').join(''):empty('No contractors yet','new-contractor','+ Person'));}

function jobPage(){
 const j=box.state.jobs[jobId];if(!j)return empty('Job not found');
 const events=live(box.state,'events').filter(e=>e.jobId===j.id).sort((a,b)=>a.start.localeCompare(b.start)),costs=jobCosts(box.state,j.id),expenses=costs.items,files=live(box.state,'files').filter(f=>f.jobId===j.id);
 const tabs=['details','bookings','photos','expenses'];
 let content='';
 if(jobTab==='details')content='<div class="job-metrics"><div><small>Area</small><b>'+esc(j.area||'—')+' <small>m²</small></b></div><div><small>Concrete estimate</small><b>'+esc(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' <small>m³</small></b></div><div><small>Expenses</small><b>'+money(costs.total)+'</b></div></div><div class="card concrete-card"><div class="row between"><div><p class="eyebrow">CONCRETE DELIVERY</p><h3>'+(j.concreteBooked?esc(j.supplier||'Concrete booked'):'Ready to book?')+'</h3>'+(j.concreteBooked?'<p class="muted">'+esc(j.bookedTime?.replace('T',' ')||'Time to be arranged')+' · '+esc(j.bookedVolume||0)+' m³ · '+money(j.concretePrice)+'</p>':'')+'</div>'+truckBadge(j)+'</div><button class="'+(j.concreteBooked?'secondary':'')+'" data-action="book-concrete">'+(j.concreteBooked?'Edit concrete booking':'Book concrete')+'</button></div><div class="card"><dl class="detail">'+[['Status',statusLabel(j)],['Customer',j.customer],['Phone',j.phone],['Address',j.address],['Thickness',j.depth?j.depth+' mm':''],['Notes',j.notes]].filter(x=>x[1]!==undefined&&x[1]!=='').map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl><div class="actions">'+(j.address?'<a class="button secondary" target="_blank" rel="noopener" href="https://maps.apple.com/?q='+encodeURIComponent(j.address)+'">Directions</a><button class="ghost" data-action="job-on-map">View on map</button>':'')+'</div></div>';
 if(jobTab==='bookings')content='<button data-action="new-event" style="margin-bottom:16px">+ Day</button>'+events.map(eventCard).join('')+(events.length?'':'<p class="muted">No days planned.</p>');
 if(jobTab==='photos')content='<div class="toolbar"><button data-action="add-file" data-category="photo">+ Photos</button><button class="secondary" data-action="add-file" data-category="invoice">+ Invoice / receipt</button><button class="ghost" data-action="cache-files">Download for offline</button></div><p class="photo-backup-status muted">'+(files.some(f=>box.uploads[f.id]||box.pending['files:'+f.id])?'Photos waiting to back up'+(!navigator.onLine?' · offline':''):box.github?'Photos synced to private backup':'Connect backup to protect these photos')+'</p>'+photosGrid(files);
 if(jobTab==='expenses')content='<div class="card row between"><div><small>Total expenses</small><div class="stat">'+money(costs.total)+'</div></div><button data-action="new-expense">+ Expense</button></div>'+expenses.map(e=>'<article class="card row between"><div><h3>'+esc(e.title)+'</h3><small>'+esc(e.category)+' · '+esc(e.date)+'</small></div><div><b>'+money(e.amount)+'</b>'+(e.automatic?'<small class="automatic-cost">Included automatically</small>':'<button class="ghost" data-action="edit-expense" data-id="'+e.id+'" style="margin-left:10px">Edit</button>')+'</div></article>').join('');
 return '<button class="ghost" data-view="jobs" style="margin-bottom:15px">‹ Jobs</button>'+'<div class="job-title">'+header(esc(j.title),esc(j.address||''),'edit-job-current','Edit')+truckBadge(j)+'</div>'+'<div class="subnav">'+tabs.map(t=>'<button class="'+(jobTab===t?'active':'')+'" data-tab="'+t+'">'+({details:'Details',bookings:'Days',photos:'Photos & invoices',expenses:'Expenses'}[t])+'</button>').join('')+'</div>'+content;
}
function visibleFiles(){return live(box.state,'files').filter(f=>view==='job'?f.jobId===jobId:!galleryFilter||f.jobId===galleryFilter);}
function photoTitle(f){return box.state.jobs[f.jobId]?.title||'Unassigned job';}
function photosGrid(files){
 const photos=files.filter(f=>f.category==='photo'),selecting=photoSelection!==null;
 const tools=photos.length?'<div class="toolbar photo-tools">'+(selecting?'<button class="ghost" data-action="photo-select-all">Select all</button><button class="ghost" data-action="photo-cancel">Cancel</button><button data-action="photo-export" '+(!photoSelection.size?'disabled':'')+'>Export '+photoSelection.size+'</button>':'<button class="secondary" data-action="photo-select">Select photos</button><button class="ghost" data-action="photo-export-all">Export all photos</button>')+'</div>':'';
 return tools+(files.length?'<div class="photo-grid">'+files.map(f=>{const chosen=selecting&&photoSelection.has(f.id),pick=selecting&&f.category==='photo';return '<article class="photo '+(chosen?'photo-selected':'')+'" data-action="'+(pick?'photo-toggle':'view-file')+'" data-id="'+f.id+'">'+(f.type.startsWith('image/')?'<img data-file="'+f.id+'" alt="'+esc(f.name)+'">':'<div class="file-placeholder">PDF</div>')+(pick?'<span class="photo-tick">'+(chosen?'✓':'○')+'</span>':'')+'<div class="caption"><b>'+esc(photoTitle(f))+'</b><br>'+esc(f.name)+'<br><small>'+esc(f.category==='photo'?'Photo':'Invoice / receipt')+(box.uploads[f.id]?' · Upload pending':'')+'</small></div></article>';}).join('')+'</div>':'<p class="muted">No files.</p>');
}

const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const zipClean=s=>String(s||'Photo').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'_').slice(0,140)||'Photo';
async function photoZIP(entries){
 const enc=new TextEncoder(),parts=[],central=[],used=new Set();let offset=0,centralSize=0;
 const ext={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/heic':'.heic'};
 for(const entry of entries){
  const folder=zipClean(entry.folder),base=zipClean(entry.name).replace(/\.[^.]+$/,''),extension=ext[entry.type]||'',stem=folder+'/'+base;let name=stem+extension,n=2;
  while(used.has(name.toLowerCase()))name=stem+' ('+(n++)+')'+extension;used.add(name.toLowerCase());
  const filename=enc.encode(name),bytes=new Uint8Array(await entry.blob.arrayBuffer()),crc=crc32(bytes),local=new Uint8Array(30+filename.length),l=new DataView(local.buffer);
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,bytes.length,true);l.setUint32(22,bytes.length,true);l.setUint16(26,filename.length,true);local.set(filename,30);
  const center=new Uint8Array(46+filename.length),c=new DataView(center.buffer);
  c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,filename.length,true);c.setUint32(42,offset,true);center.set(filename,46);
  parts.push(local,bytes);central.push(center);offset+=local.length+bytes.length;centralSize+=center.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}

function galleryPage(){return header('Photos & files','')+'<div class="toolbar"><select id="gallery-filter" aria-label="Select job"><option value="">All jobs</option>'+live(box.state,'jobs').map(j=>'<option value="'+j.id+'" '+(galleryFilter===j.id?'selected':'')+'>'+esc(j.title)+'</option>').join('')+'</select></div>'+photosGrid(visibleFiles());}
async function exportPhotos(ids){fileOperations++;try{return await performPhotoExport(ids);}finally{fileOperations--;}}
async function performPhotoExport(ids){
 const files=visibleFiles().filter(f=>f.category==='photo'&&ids.includes(f.id));if(!files.length)return;
 if(files.reduce((n,f)=>n+(Number(f.size)||0),0)>100*1024*1024)throw Error('Please export smaller groups (up to 100 MB).');
 toast('Preparing '+files.length+' photos…');
 const entries=[];for(const f of files){const blob=await fileBlob(f.id);entries.push({folder:photoTitle(f),name:f.name,type:blob.type,blob});}
 const zip=await photoZIP(entries);download('Brunacci-photos-'+today()+'.zip',zip,'application/zip');photoSelection=null;render();toast(files.length+' photos exported.');
}
function mapJobs(){return live(box.state,'jobs').filter(j=>!['complete','cancelled'].includes(j.status));}
function mapPage(){const jobs=mapJobs(),located=jobs.filter(jobPoint);return header('Job map',located.length+' of '+jobs.length+' jobs located','resolve-pins','Refresh pins')+(!navigator.onLine?'<div class="notice">Map tiles need internet. Saved job locations are kept on this phone.</div>':'')+'<div id="job-map" class="map job-map" aria-label="Job locations"></div><div class="map-job-list">'+jobs.map((j,i)=>'<article class="card row between"><div><h3><span class="map-number">'+(i+1)+'</span>'+esc(j.title)+'</h3><small>'+esc(j.address||'No address')+'</small>'+(!jobPoint(j)?'<p class="pin-missing">Address needs a suburb or pin</p>':'')+'</div><div class="actions"><button class="secondary" data-action="open-job" data-id="'+j.id+'">Job</button><button class="ghost" data-action="locate-job" data-id="'+j.id+'">'+(jobPoint(j)?'Locate':'Set pin')+'</button></div></article>').join('')+'</div>';}
let mapFocus=null,mapBuild=0,mapSignature='';
async function makeMap(){
 const build=++mapBuild,container=$('#job-map');if(!container)return;
 const signature=JSON.stringify(mapJobs().map(j=>[j.id,jobPoint(j)])),previous=mapObject&&signature===mapSignature?{center:mapObject.getCenter(),zoom:mapObject.getZoom()}:null;
 if(mapObject){mapObject.remove();mapObject=null;}mapSignature=signature;
 // The app module can finish loading before the deferred map script on a slow phone.
 for(let tries=0;!window.L&&tries<40;tries++)await new Promise(r=>setTimeout(r,100));
 if(build!==mapBuild||!container.isConnected)return;
 if(!window.L){container.innerHTML='<div class="empty">Map could not load. <button data-action="resolve-pins">Retry</button></div>';return;}
 const map=mapObject=L.map(container,{zoomControl:false}).setView([-33.60,150.75],10);L.control.zoom({position:'bottomright'}).addTo(map);
 const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19,crossOrigin:true}).addTo(map);
 let failures=0;tiles.on('tileerror',()=>{if(++failures===3){const notice=document.createElement('div');notice.className='map-error';notice.textContent='Map tiles unavailable. Job pins and directions are still saved.';container.append(notice);}});
 const bounds=[],markers=new Map();for(const [i,j] of mapJobs().entries()){
  const point=jobPoint(j);if(!point)continue;bounds.push(point);
  const popup=document.createElement('div'),title=document.createElement('strong'),address=document.createElement('p'),button=document.createElement('button');
  title.textContent=j.title;address.textContent=j.address||'';button.textContent='Open job';button.onclick=()=>{jobId=j.id;view='job';jobTab='details';render();};popup.append(title,address,button);
  const marker=L.marker(point,{icon:L.divIcon({className:'job-pin',html:'<span>'+(i+1)+'</span>',iconSize:[34,42],iconAnchor:[17,42],popupAnchor:[0,-42]})}).addTo(map).bindPopup(popup);markers.set(j.id,marker);
 }
 map.invalidateSize();if(previous)map.setView(previous.center,previous.zoom);else if(bounds.length)map.fitBounds(bounds,{padding:[40,40],maxZoom:15});
 if(mapFocus&&markers.has(mapFocus)){const marker=markers.get(mapFocus);map.setView(marker.getLatLng(),16);marker.openPopup();mapFocus=null;}
 setTimeout(()=>{if(container.isConnected&&mapObject===map)map.invalidateSize();},150);
 
}
function morePage(){
 const setting=getSettings();
 return header('More','')+'<div class="card"><div class="settings-row"><div><h2>Backup</h2><small>'+esc(box.lastSync?'Saved '+new Date(box.lastSync).toLocaleString('en-AU'):'On this phone')+'</small></div><button data-action="'+(box.github?'sync':'login')+'">'+(box.github?'Sync now':'Connect backup')+'</button></div>'+(syncError?'<p class="field-error">'+esc(syncError)+'</p>':'')+'</div><div class="card"><h2>Google Calendar</h2><p class="muted">'+(googleCalendar?.connected?'Connected · invitations enabled':googleCalendar?.remembered?'Reconnect to send pending invitations':'Connect Google to send contractor invitations')+'</p><div class="actions"><button data-action="connect-calendar" '+(googleCalendar?.connected?'disabled':'')+'>'+(googleCalendar?.connected?'Google connected':googleCalendar?.remembered?'Reconnect Google':'Sign in with Google')+'</button>'+(googleCalendar?.connected||googleCalendar?.remembered?'<button class="ghost" data-action="disconnect-calendar">Disconnect</button>':'')+'</div><h2 style="margin-top:16px">Calendar sharing</h2><p class="muted">'+esc(setting.titleTemplate.replace('{person}',setting.displayName))+'</p><div class="actions"><button data-action="feeds">Share calendar</button><button class="secondary" data-action="calendar-settings">Options</button></div>'+(calendarError?'<p class="field-error">'+esc(calendarError)+'</p>':'')+'</div><div class="card"><button class="secondary full" data-view="map">Job map</button><details style="margin-top:20px"><summary>Other options</summary><p class="muted" style="margin-top:12px">Version '+APP_VERSION+'</p><div class="actions"><button class="ghost" data-action="export">Export backup</button><button class="ghost" data-action="import">Import backup</button><button class="ghost" data-action="export-calendar">Download calendar</button><button class="ghost" data-action="storage">Phone storage</button><button class="ghost" data-action="install">Add to Home Screen</button>'+(getSettings().googleClientId||publicConfig.googleClientId?'<button class="ghost" data-action="connect-calendar">Google work invites</button>':'')+(box.github?'<button class="ghost" data-action="login">Change backup key</button><button class="danger" data-action="logout">Sign out</button>':'')+'</div></details></div>';
}
function jobForm(id){
 const j=box.state.jobs[id]||{id:uid(),title:'',status:'planned',waste:10};
 const metric=(label,name,value,extra='')=>'<div>'+field(label,name,value,'number','min="0" step="0.01" '+extra)+'</div>';
 dialog(id?'Edit job':'New job','<form class="job-form">'+field('Job name','title',j.title,'text','required maxlength="180"')+field('Address','address',j.address,'text','autocomplete="off" placeholder="Street address and suburb"')+'<div id="address-results"></div>'+selectField('Status','status',j.status==='booked'?'planned':j.status,[['planned','Planned'],['preparing','In progress'],['complete','Complete'],['cancelled','Cancelled']])+'<div class="grid2 form-grid"><div>'+field('Customer','customer',j.customer)+'</div><div>'+field('Phone','phone',j.phone,'tel')+'</div></div><details open><summary>Measurements</summary><div class="grid2 form-grid">'+metric('Area · m²','area',j.area)+metric('Thickness · mm','depth',j.depth)+'</div><p id="estimate" class="estimate-strip"></p><details><summary>Adjust estimate</summary><div class="grid2 form-grid">'+metric('Allowance · %','waste',j.waste??10)+metric('Volume override · m³','volume',j.volume)+'</div></details></details>'+area('Notes','notes',j.notes)+formEnd('Save job')+(id?'<details class="job-danger-actions"><summary>Manage job</summary><div class="actions">'+(j.status!=='cancelled'?'<button class="ghost" data-action="cancel-job" data-id="'+j.id+'">Cancel job</button>':'')+'<button class="danger" data-action="delete-job" data-id="'+j.id+'">Delete job</button></div></details>':''));
 const address=attachAddress(modal.querySelector('[name=address]'),j);
 const update=()=>{$('#estimate').textContent='Estimate: '+estimateVolume(modal.querySelector('[name=area]').value,modal.querySelector('[name=depth]').value,modal.querySelector('[name=waste]').value)+' m³';};modal.querySelector('form').addEventListener('input',update);update();
 onForm(async data=>{const next={...j,...Object.fromEntries(data),...await address.resolve()};if(next.status==='cancelled'&&j.status!=='cancelled'){if(!await removeJob(next,false))throw Error('Job cancellation was not applied.');}else await save('jobs',next);jobId=j.id;jobTab='details';view='job';render();});
}
function concreteForm(){
 const j=box.state.jobs[jobId],pour=live(box.state,'events').find(e=>e.jobId===j.id&&e.type==='pour');
 dialog('Book concrete','<form class="concrete-form"><p class="eyebrow">'+esc(j.title)+'</p>'+field('Supplier','supplier',j.supplier,'text','required')+field('Delivery date & time','bookedTime',j.bookedTime||pour?.start||'','datetime-local','required')+'<div class="grid2 form-grid"><div>'+field('Volume · m³','bookedVolume',j.bookedVolume||j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10),'number','required min="0.01" step="0.01"')+'</div><div>'+field('Total price · $','concretePrice',j.concretePrice,'number','min="0" step="0.01" placeholder="Optional"')+'</div></div><div id="concrete-total" class="estimate-strip"></div>'+formEnd('Save booking')+(j.concreteBooked?'<button class="danger" data-action="remove-concrete">Remove concrete booking</button>':''));
 const update=()=>{const amount=modal.querySelector('[name=concretePrice]').value,volume=Number(modal.querySelector('[name=bookedVolume]').value);$('#concrete-total').textContent=amount?money(amount)+' added to expenses'+(volume?' · '+money(Number(amount)/volume)+'/m³':''):'Price can be added later';};modal.querySelector('form').addEventListener('input',update);update();
 onForm(data=>save('jobs',{...box.state.jobs[j.id],...Object.fromEntries(data),concreteBooked:true}));
}
async function removeJob(job,remove){
 const count=live(box.state,'events').filter(e=>e.jobId===job.id).length;
 if(!confirm((remove?'Delete':'Cancel')+' “'+job.title+'” and remove all '+count+' calendar days?'+(remove?' Job photos and expenses will also be removed.':'')))return false;
 await updateBox(b=>{for(const {kind,record} of jobRemovalChanges(b.state,job,remove)){const old=b.state[kind][record.id],next={...record,updatedAt:new Date().toISOString()};b.pending=queueChange(b.pending,kind,next,old);b.state[kind][next.id]=next;}});
 if(remove){view='jobs';jobId=null;}modal.close();render();void sync();return true;
}
function contractorForm(id){
 const c=box.state.contractors[id]||{id:uid(),name:''};
 dialog(id?'Edit contractor':'Add contractor','<form>'+field('Name','name',c.name,'text','required')+field('Phone','phone',c.phone,'tel')+field('Email','email',c.email,'email')+field('Trade / role','trade',c.trade)+field('Usual day rate ($)','rate',c.rate,'number','min="0" step="0.01"')+area('Notes','notes',c.notes)+formEnd('Save')+(id?'<div class="actions"><button class="danger" data-action="archive-contractor" data-id="'+id+'">Archive contractor</button></div>':''));
 onForm(data=>save('contractors',{...c,...Object.fromEntries(data)}));
}
function eventForm(id){
 if(!live(box.state,'jobs').length){jobForm();return;}
 const e=box.state.events[id]||{id:uid(),jobId:view==='job'?jobId:live(box.state,'jobs')[0].id,type:'prep',start:selected+'T07:00',end:selected+'T15:00',contractorIds:[]};
 dialog(id?'Edit day':'New day','<form>'+selectField('Job','jobId',e.jobId,live(box.state,'jobs').filter(j=>j.status!=='cancelled').map(j=>[j.id,j.title]))+selectField('Work','type',e.type,[['excavate','Excavate'],['prep','Prep'],['pour','Pour']])+field('Start · Sydney time','start',e.start,'datetime-local','required')+field('Finish · Sydney time','end',e.end,'datetime-local','required')+'<label>Contractors</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',e.contractorIds.includes(c.id),c.id)).join('')+(live(box.state,'contractors').length?'':'<p class="muted">Add people under Contractors.</p>')+formEnd('Save day')+(id?'<div class="actions"><button class="danger" data-action="cancel-event" data-id="'+id+'">Cancel day</button></div>':''));
 onForm(data=>save('events',{...e,...Object.fromEntries(data),contractorIds:data.getAll('contractorIds')}));
}
function expenseForm(id){
 const e=box.state.expenses[id]||{id:uid(),jobId,date:today(),category:'Labour',title:''};
 dialog(id?'Edit expense':'Add expense','<form>'+field('Description','title',e.title,'text','required')+selectField('Category','category',e.category,['Labour','Concrete','Materials','Equipment','Other'].map(x=>[x,x]))+field('Amount ($)','amount',e.amount,'number','required min="0" step="0.01"')+field('Date','date',e.date,'date','required')+area('Notes','notes',e.notes)+formEnd('Save')+(id?'<button class="danger" data-action="delete-expense" data-id="'+id+'">Delete expense</button>':''));
 onForm(data=>save('expenses',{...e,...Object.fromEntries(data)}));
}

function sync(){if(syncTask)return syncTask;if(!navigator.onLine)return Promise.resolve();syncTask=runSync().finally(()=>{syncTask=null;});return syncTask;}
async function runSync(){
 syncing=true;syncError='';render();
 try{
  if(box.github){
   await api('me');
   for(const id of Object.keys(box.uploads)){
    const blob=await read('blobs',id);if(!blob)throw Error('A queued file is missing. Restore it from a backup.');
    await backup().putFile(id,blob);await updateBox(b=>{delete b.uploads[id];});
   }
   const snapshot=structuredClone(box.pending),changes=Object.values(snapshot).slice(0,150);
   const result=changes.length?await backup().sync(changes):{...await backup().readState(),accepted:[],conflicts:[]};
   await updateBox(b=>{Object.assign(b,integrateSync(b.state,b.pending,snapshot,result));b.lastSync=new Date().toISOString();collectNotifications(b);});
   if(!box.conflicts.length&&!Object.keys(box.pending).length){try{await publishCalendars();calendarError='';}catch(error){calendarError='Calendar publishing: '+error.message;}}
  }
 }catch(error){syncError=error.status===401?'Reconnect backup to resume syncing.':error.message;}
 try{
  if(googleCalendar?.connected&&!box.conflicts.length){
   for(const request of Object.values(box.outbox)){
    const result=await googleCalendar.invite(request,box.state);
    await updateBox(b=>{delete b.outbox[request.id];b.links[request.id]=result.link;const record=result.invitation;b.pending=queueChange(b.pending,'invitations',record,b.state.invitations[record.id]);b.state.invitations[record.id]=record;});
   }
   const updates=await googleCalendar.synchronize(box.state);if(updates.length)await updateBox(b=>{for(const {kind,record} of updates){b.pending=queueChange(b.pending,kind,record,b.state[kind][record.id]);b.state[kind][record.id]=record;}collectNotifications(b);});
  calendarError=googleCalendar.warning||'';
   }else if(googleCalendar?.remembered){calendarError='Google Calendar needs reconnecting. Invitations will send after reconnecting.';}
 }catch(error){calendarError=error.message;}
 finally{await updateBox(b=>collectNotifications(b)).catch(()=>{});syncing=false;render();if(box.github&&!syncError&&!box.conflicts.length&&Object.keys(box.pending).length)setTimeout(sync,500);}
}
const feedURL=f=>new URL('calendars/'+f.shareToken+'.ics',location.href.split('#')[0]).href;
async function publishCalendars(){
 for(const feed of Object.values(box.state.feeds||{})){
  if(!feed.shareToken)continue;
  const content=feed.deleted?null:calendarICS(box.state,feed),digest=content?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content))),v=>v.toString(16).padStart(2,'0')).join(''):'deleted';
  if(box.publishedFeeds?.[feed.id]===digest)continue;
  await new GitHubBackup({...box.github,repository:APP_REPOSITORY,branch:'main'}).publishCalendar(feed.shareToken,content);await updateBox(b=>{b.publishedFeeds||={};b.publishedFeeds[feed.id]=digest;});
 }
}
async function checkServer(){
 try{const r=await api('status');server=r;serverChecked=true;await updateBox(b=>{b.serverConfigured=r.configured;});}
 catch{server={configured:!!box.serverConfigured};}
}
function loginForm(){
 dialog('Connect backup','<form><p class="muted">'+BACKUP_REPOSITORY+'</p>'+field('Access key','token','','password','required autocomplete="off" autocapitalize="none" spellcheck="false"')+formEnd('Connect'));
 onForm(async data=>{
  const config={repository:BACKUP_REPOSITORY,token:data.get('token').trim()},store=new GitHubBackup(config),result=await store.connect();config.branch=result.branch;
  const cloud=await store.readState();
  await updateBox(b=>{b.pending=queueMissingRecords(b.state,b.pending,cloud.state);for(const f of live(b.state,'files'))if(!cloud.state.files[f.id])b.uploads[f.id]=true;b.github=config;b.email=result.account;b.usingLocal=true;b.backupPrompted=true;});
  await checkServer();await sync();if(syncError)throw Error(syncError);
 });
}
async function fileBlob(id){
 let blob=await read('blobs',id);
 if(!blob&&navigator.onLine&&box.github){blob=await backup().getFile(id,box.state.files[id]?.type);await write('blobs',id,blob);}
 if(!blob)throw Error('This file has not been saved on this phone.');
 return blob;
}
async function loadThumbnails(){
 for(const img of app.querySelectorAll('[data-file]')){
  const id=img.dataset.file;
  try{if(!photoURLs.has(id))photoURLs.set(id,URL.createObjectURL(await fileBlob(id)));if(img.isConnected)img.src=photoURLs.get(id);}
  catch{if(img.isConnected){img.alt='Not saved on this phone';img.style.objectFit='contain';}}
 }
}
async function chooseFiles(category){
 const input=document.createElement('input');input.type='file';input.accept=category==='photo'?'image/*':'image/*,application/pdf';input.multiple=true;input.hidden=true;document.body.append(input);input.addEventListener('cancel',()=>input.remove());
 input.onchange=async()=>{
  try{
   for(const original of input.files){
    let blob=original;
    if(original.size>1048576&&original.type.startsWith('image/')&&!original.type.includes('heic')){
     try{const img=await Promise.race([createImageBitmap(original),new Promise((_,reject)=>setTimeout(()=>reject(Error('Photo conversion timed out')),5000))]),scale=Math.min(1,2000/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);const compressed=await Promise.race([new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.86)),new Promise(resolve=>setTimeout(()=>resolve(null),5000))]);img.close();if(compressed&&compressed.size<original.size)blob=compressed;}catch{}
    }
    if(blob.size>8388608)throw Error(original.name+': maximum 8 MB per file.');
    const type=blob.type||original.type;if(!['image/jpeg','image/png','image/webp','image/heic','application/pdf'].includes(type))throw Error('Use JPEG, PNG, WebP, HEIC or PDF.');
    const id=uid();await write('blobs',id,new Blob([await blob.arrayBuffer()],{type}));
    const record={id,jobId,name:original.name,type,category,size:blob.size,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),version:0};
    await updateBox(b=>{b.state.files[id]=record;b.pending=queueChange(b.pending,'files',record,null);b.uploads[id]=true;});
   }
   render();toast('Saved on this phone.');void sync();
  }catch(error){toast(error.message);}finally{input.remove();}
 };input.click();
}
async function requests(id){
 const e=box.state.events[id];if(!e)return;
 const crew=(e.contractorIds||[]).map(x=>box.state.contractors[x]).filter(c=>c&&!c.deleted);
 const invites=Object.values(box.state.invitations||{}).filter(i=>i.eventId===id);
 dialog('Work requests',(googleCalendar?.connected?'':'<button class="secondary" data-action="connect-calendar">Sign in with Google</button>')+(crew.length?crew.map(c=>{
  const i=invites.filter(i=>i.contractorId===c.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0],queued=Object.values(box.outbox).some(o=>o.eventId===id&&o.contractorId===c.id);
  return '<div class="card"><h3>'+esc(c.name)+'</h3><span class="badge '+(i?invitationStatus(i,e,box.state.jobs[e.jobId]):'pending')+'">'+esc(queued?'Queued':i?invitationStatus(i,e,box.state.jobs[e.jobId]).replaceAll('-',' '):'Not requested')+'</span>'+(queued?'<div class="actions"><button class="danger" data-action="cancel-request" data-id="'+Object.values(box.outbox).find(o=>o.eventId===id&&o.contractorId===c.id).id+'">Cancel queued request</button></div>':'')+'<div class="actions"><button '+(queued?'disabled':'')+' data-action="request-email" data-event="'+id+'" data-person="'+c.id+'">Send invite</button></div></div>';
 }).join(''):'<p>Add contractors to this day first.</p>'));
}
async function requestWork(eventId,contractorId,email){
 if(email&&!googleCalendar?.connected&&!(getSettings().googleClientId||publicConfig.googleClientId))throw Error('Set up Google Calendar under Calendar options first.');
 if(email&&!box.state.contractors[contractorId]?.email)throw Error('Add this contractor’s email address first.');
 const existing=Object.values(box.outbox).find(o=>o.eventId===eventId&&o.contractorId===contractorId);
 const request=existing||{id:uid(),eventId,contractorId,email};
 await updateBox(b=>{b.outbox[request.id]=request;});
 await sync();
 const link=box.links[request.id];
 if(link){
  toast('Invitation sent.');await requests(eventId);
 }else if(syncError)throw Error(syncError);
 else toast('Invite queued.'); 
}
let googleReconnectTask=null;
function reconnectGoogleIfNeeded(){
 if(!navigator.onLine||!googleCalendar?.remembered||googleCalendar.connected||googleReconnectTask)return;
 googleReconnectTask=googleCalendar.connect().then(()=>{calendarError='';void sync();}).catch(error=>{calendarError=error.message;toast('Tap Reconnect Google to send pending calendar changes.');}).finally(()=>{googleReconnectTask=null;render();});
}
function calendarSettings(){
 const s=getSettings();
 dialog('Calendar options','<form>'+field('Name on calendar','displayName',s.displayName,'text','required')+field('Event title','titleTemplate',s.titleTemplate,'text','required')+'<small>Available: {person}, {job}, {type}</small>'+check('Include location','shareLocation',s.shareLocation)+check('Include crew names','shareCrew',s.shareCrew)+check('Include job notes','shareNotes',s.shareNotes)+'<label>Include days</label>'+['excavate','prep','pour','other'].map(t=>check(t[0].toUpperCase()+t.slice(1),'eventTypes',s.eventTypes.includes(t),t)).join('')+'<details><summary>Limit to selected jobs</summary>'+live(box.state,'jobs').map(j=>check(j.title,'jobIds',(s.jobIds||[]).includes(j.id),j.id)).join('')+'<small>None selected means all jobs.</small></details>'+(!publicConfig.googleClientId?'<details><summary>Advanced administrator setup</summary>'+field('Google client ID','googleClientId',s.googleClientId||'')+'</details>':'')+''+formEnd('Save'));
 onForm(data=>save('settings',{...s,googleClientId:data.get('googleClientId')||s.googleClientId||'',displayName:data.get('displayName'),titleTemplate:data.get('titleTemplate'),shareLocation:data.has('shareLocation'),shareCrew:data.has('shareCrew'),shareNotes:data.has('shareNotes'),eventTypes:data.getAll('eventTypes'),jobIds:data.getAll('jobIds')}));
}
async function feeds(){
 dialog('Share work calendar','<button data-action="create-feed">+ Calendar link</button>'+live(box.state,'feeds').filter(f=>f.shareToken).map(f=>'<div class="card"><h3>'+esc(f.name)+'</h3><p class="muted">'+(box.publishedFeeds?.[f.id]?'Ready · calendar apps refresh periodically':'Waiting to publish')+'</p><div class="actions"><button class="secondary" data-action="feed-link" data-id="'+f.id+'">Open link</button><button class="ghost" data-action="update-feed" data-id="'+f.id+'">Apply options</button><button class="danger" data-action="revoke-feed" data-id="'+f.id+'">Remove</button></div></div>').join(''));
}
function showFeed(id){
 const f=box.state.feeds[id],url=feedURL(f),webcal=url.replace(/^https?:/,'webcal:');
 dialog(f.name,'<p>Shared calendar details are public.</p><div class="actions"><a class="button" href="'+esc(webcal)+'">Add to iPhone Calendar</a><button class="secondary" data-action="copy" data-text="'+esc(url)+'">Copy link</button><button class="ghost" data-action="share-feed" data-id="'+f.id+'">Share</button></div><p style="margin-top:18px">Google Calendar: on a computer, use Other calendars → From URL.</p><div class="link-box">'+esc(url)+'</div>');
}
async function createFeed(){
 if(!box.github){loginForm();return;}
 dialog('Share work calendar','<form>'+field('Name','name','Sam - Work','text','required')+formEnd('Create link'));
 onForm(async data=>{const f={...getSettings(),id:uid(),name:data.get('name'),shareToken:uid().replaceAll('-','')+uid().replaceAll('-','')};await save('feeds',f);await sync();if(syncError)throw Error(syncError);toast('Calendar saved. Open its link after publishing finishes.');setTimeout(()=>showFeed(f.id),0);});
}
function conflicts(){
 dialog('Conflicting edits',box.conflicts.map(c=>{
  const local=box.pending[c.kind+':'+c.id]?.record;
  return '<div class="card"><h3>'+esc(local?.title||local?.name||c.kind)+'</h3><p>This was also changed on another device.</p><div class="actions"><button data-action="resolve-mine" data-kind="'+c.kind+'" data-id="'+c.id+'">Keep this phone’s edit</button><button class="secondary" data-action="resolve-cloud" data-kind="'+c.kind+'" data-id="'+c.id+'">Use cloud copy</button></div></div>';
 }).join(''));
}
async function resolveConflict(kind,id,mine){
 const latest=await api('state'),cloud=latest.state[kind][id];
 await updateBox(b=>{
  const key=kind+':'+id;
  if(mine&&b.pending[key])b.pending[key].baseVersion=cloud?.version||0;
  else{delete b.pending[key];if(cloud)b.state[kind][id]=cloud;else delete b.state[kind][id];}
  b.conflicts=b.conflicts.filter(c=>c.kind!==kind||c.id!==id);
 });modal.close();await sync();
}
function download(name,data,type){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([data],{type}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}
async function exportBackup(){fileOperations++;try{return await performBackupExport();}finally{fileOperations--;}}
async function performBackupExport(){
 toast('Preparing backup…');
 const blobs={};for(const f of live(box.state,'files')){const blob=await read('blobs',f.id);if(blob)blobs[f.id]=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
 download('Brunacci-backup-'+today()+'.json',JSON.stringify({format:'brunacci-v1',exportedAt:new Date().toISOString(),state:box.state,blobs}), 'application/json');toast('Backup exported.');
}
async function importBackup(){
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.hidden=true;document.body.append(input);input.addEventListener('cancel',()=>input.remove());input.onchange=async()=>{
  try{
   if(!input.files[0])return;if(input.files[0].size>268435456)throw Error('Backup is larger than 256 MB.');
   const data=JSON.parse(await input.files[0].text());if(data.format!=='brunacci-v1'||!data.state)throw Error('Choose a Brunacci backup.');
   for(const kind of Object.keys(emptyState()))for(const record of Object.values(data.state[kind]||{}))validate(kind,record);
   if(!confirm('Import these jobs and settings? Matching records will be replaced on this phone.'))return;
   for(const [id,url] of Object.entries(data.blobs||{})){
    if(!data.state.files?.[id]||!/^data:(image\/(jpeg|png|webp|heic)|application\/pdf);base64,/.test(url))throw Error('Invalid backup file.');
    const parts=url.split(','),bytes=Uint8Array.from(atob(parts[1]),c=>c.charCodeAt(0)),blob=new Blob([bytes],{type:parts[0].slice(5).split(';')[0]});if(blob.size>8388608)throw Error('A file exceeds 8 MB.');await write('blobs',id,blob);
   }
   await updateBox(b=>{
    for(const kind of Object.keys(emptyState()))for(const record of Object.values(data.state[kind]||{})){b.pending=queueChange(b.pending,kind,record,b.state[kind][record.id]);b.state[kind][record.id]=record;}
    for(const id of Object.keys(data.blobs||{}))b.uploads[id]=true;
   });render();toast('Backup imported.');void sync();
  }catch(error){toast(error.message);}finally{input.remove();}
 };input.click();
}
function setPin(){
 const j=box.state.jobs[jobId];dialog('Set job pin','<div id="pin-map" class="map"></div><div class="actions"><button id="save-pin">Save pin</button></div>');
 if(!window.L){$('#pin-map').textContent='Map is unavailable.';return;}
 let point=[Number(j.lat)||-33.72,Number(j.lng)||150.8];const map=L.map('pin-map').setView(point,13),marker=L.marker(point).addTo(map);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);
 map.on('click',e=>{point=[e.latlng.lat,e.latlng.lng];marker.setLatLng(point);});
 $('#save-pin').onclick=async()=>{try{await save('jobs',{...box.state.jobs[j.id],lat:point[0],lng:point[1],addressPending:false});map.remove();modal.close();}catch(e){toast(e.message);}};
 setTimeout(()=>map.invalidateSize(),100);
}

async function action(name,el){
 const id=el.dataset.id;
 if(name==='close')return modal.close();
 if(name==='start-local'){await updateBox(b=>b.usingLocal=true);render();return;}
 if(name==='book-concrete')return concreteForm();
 if(name==='remove-concrete'){if(confirm('Remove this concrete booking and its cost?')){await save('jobs',{...box.state.jobs[jobId],concreteBooked:false});modal.close();}return;}
 if(name==='job-on-map'){mapFocus=jobId;view='map';render();return;}
 if(name==='locate-job'){if(jobPoint(box.state.jobs[id])){mapFocus=id;render();}else{jobId=id;setPin();}return;}
 if(name==='resolve-pins'){render();await resolveAddresses();if(view==='map')render();return;}
 if(name==='new-job')return jobForm();
 if(name==='edit-job')return jobForm(id);
 if(name==='edit-job-current')return jobForm(jobId);
 if(name==='delete-job'||name==='cancel-job')return removeJob(box.state.jobs[id],name==='delete-job');
 if(name==='open-job'){view='job';jobId=id;jobTab='details';render();return;}
 if(name==='new-contractor')return contractorForm();
 if(name==='edit-contractor')return contractorForm(id);
 if(name==='new-event')return dayPlanner([el.dataset.date||selected]);
 if(name==='select-days'){selectingDays=true;selectedDays.clear();render();return;}
 if(name==='cancel-selection'){selectingDays=true;selectedDays.clear();render();return;}
 if(name==='plan-days')return dayPlanner([...selectedDays]);
 if(name==='plan-single-day')return dayPlanner([selected],true);
 if(name==='lookup-address'){const j=box.state.jobs[jobId],match=strongAddress(j.address,await addressSearch.search(j.address));if(match){await save('jobs',{...j,...match,addressPending:false});toast('Address and pin updated.');}else {jobForm(jobId);toast('No exact match yet. Add a suburb or postcode, or keep the full typed address.');}return;}
 if(name==='edit-event')return eventForm(id);
 if(name==='cancel-event'){if(confirm('Cancel this day?')){await save('events',{...box.state.events[id],deleted:true});modal.close();}return;}
 if(name==='archive-contractor'){if(confirm('Archive this contractor?')){await save('contractors',{...box.state.contractors[id],deleted:true});modal.close();}return;}
 if(name==='new-expense')return expenseForm();
 if(name==='edit-expense')return expenseForm(id);
 if(name==='delete-expense'){if(confirm('Delete this expense?')){await save('expenses',{...box.state.expenses[id],deleted:true});modal.close();}return;}
 if(name==='today'){selected=today();month=selected.slice(0,7);render();return;}
 if(name==='prev-month'||name==='next-month'){changeMonth(name==='next-month'?1:-1);return;}
 if(name==='cancel-request'){await updateBox(b=>delete b.outbox[id]);modal.close();render();return;}
 if(name==='login')return loginForm();
 if(name==='read-notifications'){await updateBox(b=>{for(const n of b.notifications||[])n.read=true;});render();return;}
 if(name==='refresh'){if(!navigator.onLine){toast('Offline · changes saved on this phone.');return;}if(googleCalendar?.remembered&&!googleCalendar.connected)await googleCalendar.connect();await checkServer();await sync();if(syncError||calendarError)toast(syncError||calendarError);else toast('Refreshed.');return;}
 if(name==='sync'){
  if(!box.github)return loginForm();
  await checkServer();await sync();
  if(syncError){dialog('Sync','<p>'+esc(syncError)+'</p>'+(/backup|access|key/i.test(syncError)?'<button data-action="login">Reconnect backup</button>':''));}
  else if(!navigator.onLine)toast('Offline. Changes are saved on this phone.');
  else if(calendarError)toast(calendarError);else toast(countPending()?'Changes still pending.':'Synced.');
  return;
 }
 if(name==='add-file')return chooseFiles(el.dataset.category);
 if(name==='photo-select'){photoSelection=new Set();render();return;}
 if(name==='photo-cancel'){photoSelection=null;render();return;}
 if(name==='photo-toggle'&&photoSelection){if(photoSelection.has(id))photoSelection.delete(id);else photoSelection.add(id);render();return;}
 if(name==='photo-select-all'){photoSelection=new Set(visibleFiles().filter(f=>f.category==='photo').map(f=>f.id));render();return;}
 if(name==='photo-export')return exportPhotos([...(photoSelection||[])]);
 if(name==='photo-export-all')return exportPhotos(visibleFiles().filter(f=>f.category==='photo').map(f=>f.id));
 if(name==='view-file'){const blob=await fileBlob(id),url=URL.createObjectURL(blob),file=box.state.files[id];if(file.type.startsWith('image/'))dialog(file.name,'<img src="'+url+'" alt="'+esc(file.name)+'" style="max-width:100%;max-height:65vh"><div class="actions"><a class="button secondary" download="'+esc(file.name)+'" href="'+url+'">Save file</a><button class="danger" data-action="delete-file" data-id="'+id+'">Remove</button></div>');else download(file.name,blob,file.type);return;}
 if(name==='delete-file'){if(confirm('Remove this file from the job?')){await save('files',{...box.state.files[id],deleted:true});modal.close();}return;}
 if(name==='cache-files'){
  const files=live(box.state,'files').filter(f=>f.jobId===jobId);for(const f of files)await fileBlob(f.id);toast(files.length+' files saved offline.');return;
 }
 if(name==='requests')return requests(id);
 if(name==='request-email'||name==='request-link')return requestWork(el.dataset.event,el.dataset.person,name==='request-email');
 if(name==='connect-calendar'||name==='oauth-calendar'){
  await googleCalendar.connect();calendarError='';modal.close();await sync();toast('Google Calendar connected.');return;
 }
 if(name==='disconnect-calendar'){if(!confirm('Disconnect Google Calendar on this phone? Existing events will remain in Google Calendar.'))return;googleCalendar.forget();calendarError='';modal.close();render();return;}
 if(name==='calendar-settings')return calendarSettings();
 if(name==='feeds')return feeds();
 if(name==='create-feed')return createFeed();
 if(name==='feed-link')return showFeed(id);
 if(name==='share-feed'){const f=box.state.feeds[id];if(navigator.share)await navigator.share({title:f.name,url:feedURL(f)});else showFeed(id);return;}
 if(name==='update-feed'){const old=box.state.feeds[id];await save('feeds',{...old,...getSettings(),id:old.id,email:old.email,name:old.name,shareToken:old.shareToken,remote:old.remote});toast('Calendar options updated.');return;}
 if(name==='revoke-feed'){if(confirm('Stop sharing this calendar?')){await save('feeds',{...box.state.feeds[id],deleted:true});await feeds();}return;}
 if(name==='export-calendar'){download('Brunacci-work.ics',calendarICS(box.state,getSettings()),'text/calendar');return;}
 if(name==='copy'){try{await navigator.clipboard.writeText(el.dataset.text);toast('Copied.');}catch{dialog('Copy link','<textarea readonly>'+esc(el.dataset.text)+'</textarea>');}return;}
 if(name==='conflicts')return conflicts();
 if(name==='resolve-mine'||name==='resolve-cloud')return resolveConflict(el.dataset.kind,id,name==='resolve-mine');
 if(name==='export')return exportBackup();
 if(name==='import')return importBackup();
 if(name==='set-pin')return setPin();
 if(name==='install'){dialog('Add to Home Screen','<p>Open this app in Safari. Tap Share, then Add to Home Screen.</p>');return;}
 if(name==='storage'){
  const persistent=await navigator.storage?.persist?.(),estimate=await navigator.storage?.estimate?.();
  dialog('Phone storage','<p>'+Math.round((estimate?.usage||0)/1048576)+' MB used</p><p>'+(persistent?'Persistent storage enabled.':'Keep an exported backup of unsynced work.')+'</p>');return;
 }
 if(name==='logout'){
  if(!navigator.onLine)throw Error('Go online before signing out.');
  if(countPending())throw Error('Sync or export your pending work before signing out.');
  if(!confirm('Sign out and remove the saved copies on this phone?'))return;
  googleCalendar?.forget();await api('logout',{method:'POST'});
  await new Promise((resolve,reject)=>{const tx=db.transaction(['kv','blobs'],'readwrite');tx.objectStore('kv').clear();tx.objectStore('blobs').clear();tx.oncomplete=resolve;tx.onerror=reject;});
  for(const u of photoURLs.values())URL.revokeObjectURL(u);
  location.reload();return;
 }
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-action],[data-view],[data-day],[data-tab]');if(!el)return;
 try{
  if(el.dataset.view){photoSelection=null;view=el.dataset.view;render();return;}
  if(el.dataset.day){if(Date.now()<suppressDayClickUntil)return;selected=el.dataset.day;if(selectedDays.has(selected))selectedDays.delete(selected);else selectedDays.add(selected);render();return;}
  if(el.dataset.tab){photoSelection=null;jobTab=el.dataset.tab;render();return;}
  if(el.tagName==='BUTTON'&&el.type!=='submit'&&el.closest('form'))e.preventDefault();
  await action(el.dataset.action,el);
 }catch(error){toast(error.message);}
});
document.addEventListener('touchstart',e=>{if(e.target.closest('.calendar')&&e.touches.length===1)swipeStart={x:e.touches[0].clientX,y:e.touches[0].clientY};else swipeStart=null;},{passive:true});
document.addEventListener('touchend',e=>{if(!swipeStart)return;const dx=e.changedTouches[0].clientX-swipeStart.x,dy=e.changedTouches[0].clientY-swipeStart.y;swipeStart=null;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.4){suppressDayClickUntil=Date.now()+500;changeMonth(dx<0?1:-1);}},{passive:true});
document.addEventListener('touchcancel',()=>swipeStart=null,{passive:true});
document.addEventListener('change',e=>{
 if(e.target.id==='job-filter'){statusFilter=e.target.value;render();}
 if(e.target.id==='gallery-filter'){photoSelection=null;galleryFilter=e.target.value;render();}
});
document.addEventListener('input',e=>{
 if(e.target.id==='job-search'){const pos=e.target.selectionStart;filter=e.target.value;render();$('#job-search').focus();$('#job-search').setSelectionRange(pos,pos);}
});
window.addEventListener('online',()=>{void checkServer().then(sync);void resolveAddresses();render();});
window.addEventListener('offline',render);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkServer().then(sync);});
setInterval(()=>{if(!document.hidden&&googleCalendar?.connected)void sync();},30000);
setInterval(()=>{if(!document.hidden&&!googleCalendar?.connected)void sync();},60000);
async function start(){
 db=await openDB();box=await read('kv','box')||{state:emptyState(),pending:{},uploads:{},outbox:{},links:{},conflicts:[],email:'',usingLocal:false,lastSync:null};
 retireOldConnection(box);collectNotifications(box);
 googleCalendar=new GoogleCalendar(()=>publicConfig.googleClientId||getSettings().googleClientId);
 await write('kv','box',box);render();
 try{const r=await fetch('./config.json',{cache:'no-store',signal:AbortSignal.timeout(3000)});const c=await r.json();publicConfig=c;await updateBox(b=>{b.publicConfig=c;});}catch{publicConfig=box.publicConfig||{};}
 googleCalendar.restore();await checkServer();
 if(server.configured&&!box.email){try{const me=await api('me');await updateBox(b=>{b.email=me.email;b.usingLocal=true;});}catch{}}
 render();void sync();void resolveAddresses();
 if(!box.github&&!box.backupPrompted){await updateBox(b=>b.backupPrompted=true);loginForm();}
 await manageUpdates({busy:()=>modal.open||syncing||storageWrites>0||fileOperations>0||monthAnimating||!!document.querySelector('input[type=file]'),onWaiting:()=>{if(modal.open)toast('Update ready · it will apply after you finish.');}});
}
start().catch(error=>{app.innerHTML='<main class="welcome"><h1>Could not open saved data</h1><p>'+esc(error.message)+'</p><p>Check that private browsing is off and this phone has free storage.</p></main>';});
