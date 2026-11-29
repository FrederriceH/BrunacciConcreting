import {readCalendarStatus} from './github-calendar.js';
import {GmailSetup,gmailCredentials,setupKeyURL,waitForGmail} from './gmail-setup.js';
import {APP_VERSION,manageUpdates} from './updates.js';
import {GitHubBackup} from './github-store.js';
import {BACKUP_REPOSITORY,APP_REPOSITORY,queueMissingRecords,retireOldConnection} from './connection.js';
import {AddressSearch,strongAddress} from './addresses.js';
import {emptyState,live,DEFAULT_SETTINGS,estimateVolume,validate,queueChange,integrateSync,calendarICS,invitationStatus,jobRemovalChanges,jobCosts,jobPoint,notifyResponse,localUTC} from './domain.js';
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID(),money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(Number(n)||0);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
const getSettings=()=>({...DEFAULT_SETTINGS,...box.state.settings.main});
const githubCalendar=()=>getSettings().calendarMode==='github';
const countPending=()=>Object.keys(box.pending).length+Object.keys(box.outbox).length+Object.keys(box.uploads).length;
const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',jobs:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18m-9-2v4"/>',crew:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5v2"/>',gallery:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
const truckIcon='<svg class="truck-icon" viewBox="0 0 32 24" aria-hidden="true"><path d="M2 16h27V9l-5-5h-5v12M3 6l7-4 8 4-3 9H6zM22 5v6h7M3 16v3h2m8 0h8m7 0h2v-3"/><circle cx="9" cy="19" r="3"/><circle cx="24" cy="19" r="3"/></svg>';
const truckBadge=j=>true?'<span class="truck-badge '+(j.concreteBooked?'truck-booked':'truck-unbooked')+'" title="'+(j.concreteBooked?'Concrete booked':'Concrete not booked')+'" aria-label="'+(j.concreteBooked?'Concrete booked':'Concrete not booked')+'">'+truckIcon+'</span>':'';
const statusLabel=j=>({planned:'Quotes',preparing:'Accepted',booked:'Accepted',complete:'Completed',cancelled:'Rejected / Cancelled'}[j.status]||j.status);
let publicConfig={};
let syncTask=null;
const headerIcons={refresh:'<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 4v7h-7"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>'};
const headerIcon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+headerIcons[name]+'</svg>';
const addressSearch=new AddressSearch();
let monthAnimating=false,pendingRender=false,swipeOffset=0;
let planningJobId=null;
let selectingDays=true,selectedDays=new Set(),swipeStart=null,suppressDayClickUntil=0,monthMotion=0,photoSelection=null;
let db,box,view='calendar',jobId=null,jobTab='details',selected=today(),month=selected.slice(0,7),filter='',statusFilter='active',galleryFilter='',galleryCategory='photo',syncing=false,server={configured:false},syncError='',calendarError='',calendarPublishError='',mapObject,photoURLs=new Map(),serverChecked=false;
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
 if(path==='status')return {configured:!!box.github,emailReady:githubCalendar(),photosReady:true};
 if(path==='me'){const result=await backup().connect();if(box.github.branch!==result.branch)await updateBox(b=>b.github.branch=result.branch);return {email:result.account};}
 if(path==='logout')return {ok:true};
 if(path==='state')return backup().readState();
 if(path==='sync')return backup().sync(data.changes);
 if(path.startsWith('files/')&&options.method==='PUT'){await backup().putFile(path.split('/').pop(),options.body);return {ok:true};}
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
function syncLabel(){if(!navigator.onLine)return 'Offline · '+countPending()+' pending';if(syncing)return 'Syncing…';if(syncError)return 'Sync needs attention';if(githubCalendar()&&calendarError)return 'Calendar needs attention';if(!box.github)return 'On this phone';return countPending()?countPending()+' pending':'Backed up';}
function nav(){return '<nav class="nav" aria-label="Main">'+Object.entries({calendar:'Calendar',jobs:'Jobs',crew:'Contractors',gallery:'Photos',more:'More'}).map(([id,label])=>'<button data-view="'+id+'" class="'+((view===id||(id==='jobs'&&view==='job')||(id==='more'&&view==='map'))?'active':'')+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg>'+label+'</button>').join('')+'</nav>';}
let lastRenderKey='';
function render(){
 if(monthAnimating||swipeStart&&swipeOffset){pendingRender=true;return;}
 if(!box)return;
 if(!box.usingLocal&&!box.email){app.classList.remove('app-shell');lastRenderKey='';app.innerHTML='<main class="welcome"><img src="./assets/logo.png" alt="Brunacci Concreting"><h1>Brunacci Concreting</h1><div class="card"><button class="full" data-action="login">Connect backup</button><button class="ghost full" style="margin-top:12px" data-action="start-local">Use on this phone</button></div></main>';return;}
 const key=[view,view==='job'?jobId:'',view==='job'?jobTab:''].join(':');
 const oldScroll=key===lastRenderKey?app.querySelector('.workspace')?.scrollTop||0:0;lastRenderKey=key;app.classList.add('app-shell');
 const pages={calendar:calendarPage,jobs:jobsPage,crew:crewPage,gallery:galleryPage,job:jobPage,more:morePage,map:mapPage,notifications:notificationsPage};
 app.innerHTML='<header class="topbar"><div class="brand"><img src="./assets/logo.png" alt="Brunacci Concreting"></div><div class="top-actions"><span class="sync-status '+(syncError||!navigator.onLine?'warn':'')+'">'+esc(syncLabel())+'</span><button class="top-icon" data-action="refresh" aria-label="Refresh" title="Refresh" '+(syncing?'disabled':'')+'>'+headerIcon('refresh')+'</button><button class="top-icon" data-view="notifications" aria-label="Notifications" title="Notifications">'+headerIcon('bell')+(unreadCount()?'<span class="notification-count">'+Math.min(unreadCount(),99)+'</span>':'')+'</button></div></header><main class="workspace">'+(box.conflicts.length?'<div class="notice"><button class="secondary" data-action="conflicts">'+box.conflicts.length+' conflicting edit(s) · Review</button></div>':'')+(pages[view]||jobsPage)()+'</main>'+nav();
 const workspace=app.querySelector('.workspace');if(workspace)workspace.scrollTop=oldScroll;
 for(const image of app.querySelectorAll('.brand img,.welcome img'))image.onerror=()=>{image.style.display='none';image.parentElement.append('Brunacci Concreting');};
 if(view==='gallery'||view==='job'&&['photos','invoices'].includes(jobTab))void loadThumbnails();
 if(view==='map'){setTimeout(makeMap,0);if(!resolveAddresses.running)void resolveAddresses();}
}
function calendarWaiting(){
 if(!githubCalendar())return 0;
 const result=box.calendarStatus?.invitations||[],now=new Date().toISOString();let waiting=0;
 for(const e of live(box.state,'events')){
  const job=box.state.jobs[e.jobId];if(!job||job.deleted||['cancelled','rejected'].includes(job.status))continue;
  try{if(localUTC(e.end)<now)continue;}catch{continue;}
  for(const id of new Set(e.contractorIds||[])){
   const person=box.state.contractors[id];if(!person||person.deleted||!person.email)continue;
   const sent=result.find(i=>i.eventId===e.id&&i.contractorId===id&&i.start===e.start&&i.end===e.end&&i.type===e.type&&String(i.personEmail||'').toLowerCase()===person.email.toLowerCase()&&i.status!=='cancelled');
   if(!sent||!['sent','self','failed','uncertain'].includes(sent.delivery))waiting++;
  }
 }
 return waiting;
}
function calendarQueueLabel(){const n=calendarWaiting();return n?n+' contractor assignment'+(n===1?'':'s')+' waiting for the Gmail delivery run. GitHub runs periodically, even with the app closed.':'';}
function unreadCount(){return (box.notifications||[]).filter(n=>!n.read).length;}
function collectNotifications(b){
 b.responseSeen||={};b.notifications||=[];
 for(const i of Object.values(b.state.invitations||{})){
  if(i.deleted)continue;
  const previous=b.responseSeen[i.id];b.responseSeen[i.id]=i.status;
  if(i.autoConfirmed){b.notifications=b.notifications.filter(n=>!(n.eventId===i.eventId&&n.person===(b.state.contractors[i.contractorId]?.name||'Contractor')));continue;}if(!notifyResponse(i,previous))continue;
  const event=b.state.events[i.eventId],job=b.state.jobs[i.jobId||event?.jobId],person=b.state.contractors[i.contractorId];
  b.notifications.unshift({id:uid(),eventId:i.eventId,jobId:job?.id,person:person?.name||'Contractor',job:job?.title||'Job',date:event?.start?.slice(0,10)||i.start?.slice(0,10)||'',status:i.status,at:new Date().toISOString(),read:false});
 }
 b.notifications=b.notifications.slice(0,200);
}
function notificationsPage(){
 const items=box.notifications||[];
 return header('Notifications','Contractor responses','clear-notifications','Clear all')+'<button class="ghost" data-action="read-notifications">Mark all read</button>'+(items.length?items.map(n=>'<article class="card notification '+(!n.read?'unread':'')+'"><div class="row between"><span class="badge '+n.status+'">'+(n.status==='confirmed'?'Accepted':n.status==='tentative'?'Maybe':'Declined')+'</span><small>'+esc(new Date(n.at).toLocaleString('en-AU',{dateStyle:'short',timeStyle:'short'}))+'</small></div><h3>'+esc(n.person)+' '+(n.status==='confirmed'?'accepted':n.status==='tentative'?'is unsure':'declined')+'</h3><p class="muted">'+esc(n.job)+(n.date?' · '+esc(dateLabel(n.date)):'')+'</p>'+(n.jobId?'<button class="secondary" data-action="open-job" data-id="'+esc(n.jobId)+'">View job</button>':'')+'</article>').join(''):'<div class="card empty"><h2>No notifications yet</h2><p>Contractor responses will appear here after refreshing.</p></div>');
}
function eventCard(event){
 const job=box.state.jobs[event.jobId],invites=Object.values(box.state.invitations||{}).filter(i=>!i.deleted&&i.eventId===event.id),crew=(event.contractorIds||[]).map(id=>box.state.contractors[id]?.name).filter(Boolean);
 const confirmed=invites.filter(i=>invitationStatus(i,event,job)==='confirmed').map(i=>i.contractorId);
 return '<article class="card event-row '+event.type+'"><div class="row between"><div><p class="event-time">'+esc(event.start.slice(11))+'–'+esc(event.end.slice(11))+' · '+esc(event.type)+'</p><h3>'+esc(job?.title||'Job')+'</h3></div><button class="ghost" data-action="edit-event" data-id="'+event.id+'">Edit</button></div><p class="muted">'+esc(job?.address||'')+'</p><div class="row">'+crew.map(n=>'<span class="badge">'+esc(n)+'</span>').join('')+'</div><div class="actions"><button class="secondary" data-action="open-job" data-id="'+event.jobId+'">Job</button>'+'<button class="ghost" data-action="requests" data-id="'+event.id+'">Crew · '+new Set(confirmed).size+'/'+crew.length+' confirmed</button></div></article>';
}
function calendarEvents(day){return live(box.state,'events').filter(e=>{const j=box.state.jobs[e.jobId];return j&&!j.deleted&&j.status!=='cancelled'&&e.start.slice(0,10)<=day&&e.end.slice(0,10)>=day;}).sort((a,b)=>a.start.localeCompare(b.start));}
function changeMonth(delta){
 if(monthAnimating)return;
 const previous=$('.calendar .days')?.cloneNode(true),[y,m]=month.split('-').map(Number),d=new Date(y,m-1+delta,1,12);
 month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');selected=month+'-01';monthMotion=0;render();
 const current=$('.calendar .days'),stage=$('.calendar');
 if(!previous||!current||!current.animate)return;
 monthAnimating=true;suppressDayClickUntil=Date.now()+450;stage.style.position='relative';previous.className='days month-outgoing';previous.setAttribute('aria-hidden','true');previous.inert=true;previous.style.cssText='position:absolute;left:0;width:100%;pointer-events:none;top:'+current.offsetTop+'px';stage.append(previous);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,offset=swipeOffset,width=current.getBoundingClientRect().width;swipeOffset=0;previous.style.transform='none';current.style.transform='none';
 const options={duration:reduced?120:220,easing:'cubic-bezier(.22,.61,.36,1)',fill:'both'};
 const outgoing=previous.animate(reduced?[{opacity:1},{opacity:0}]:[{transform:'translateX('+offset+'px)'},{transform:'translateX('+(-delta*width)+'px)'}],options),incoming=current.animate(reduced?[{opacity:0},{opacity:1}]:[{transform:'translateX('+(delta*width+offset)+'px)'},{transform:'translateX(0)'}],options);
 Promise.allSettled([outgoing.finished,incoming.finished]).then(()=>{previous.remove();incoming.cancel();monthAnimating=false;suppressDayClickUntil=0;if(pendingRender){pendingRender=false;render();}});

}
function calendarPage(){
 const [year,mo]=month.split('-').map(Number),first=new Date(year,mo-1,1,12),offset=(first.getDay()+6)%7;
 const days=Array.from({length:42},(_,i)=>{const d=new Date(year,mo-1,i-offset+1,12),key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),es=calendarEvents(key),active=selectingDays?selectedDays.has(key):key===selected;return '<button class="day '+(key.slice(0,7)!==month?'dim ':'')+(key===today()?'today ':'')+(active?'selected':'')+'" data-day="'+key+'" aria-pressed="'+active+'" aria-label="'+esc(dateLabel(key))+'"><span class="dayno">'+d.getDate()+'</span>'+es.slice(0,2).map(e=>'<span class="cal-event '+e.type+'" title="'+esc(box.state.jobs[e.jobId]?.title)+'">'+esc(box.state.jobs[e.jobId]?.title)+'</span>').join('')+(es.length>2?'<small>+'+(es.length-2)+'</small>':'')+'</button>';}).join('');
 const previewDays=selectedDays.size?[...selectedDays].sort():[selected];
 const preview=previewDays.map(day=>{const events=calendarEvents(day);return '<section class="schedule-list"><div class="row between"><h2>'+esc(dateLabel(day))+'</h2><button class="ghost" data-action="new-event" data-date="'+day+'">+ Day</button></div>'+events.map(eventCard).join('')+(events.length?'':'<p class="muted">No jobs scheduled</p>')+'</section>';}).join('');
 return header('Calendar',planningJobId?box.state.jobs[planningJobId]?.title||'':'',selectedDays.size?'cancel-selection':'',selectedDays.size?'Clear':'')+'<div class="toolbar row between calendar-toolbar"><button class="ghost" data-action="prev-month" aria-label="Previous month">‹</button><h2 style="margin:0">'+first.toLocaleDateString('en-AU',{month:'long',year:'numeric'})+'</h2><button class="ghost" data-action="next-month" aria-label="Next month">›</button><button class="secondary" data-action="today">Today</button></div><div class="calendar"><div class="weekdays">'+['MON','TUE','WED','THU','FRI','SAT','SUN'].map(d=>'<span>'+d+'</span>').join('')+'</div><div class="days '+(monthMotion>0?'slide-next':monthMotion<0?'slide-prev':'')+'">'+days+'</div></div><div class="selection-bar"><b>'+selectedDays.size+' '+(selectedDays.size===1?'day':'days')+' selected</b><button data-action="plan-days" '+(!selectedDays.size?'disabled':'')+' aria-label="Continue">Assign days</button></div>'+preview;
}
function dayPlanner(dates=[selected],forceNew=false){
 dates=[...dates].sort();const jobs=live(box.state,'jobs').filter(j=>!['cancelled','complete'].includes(j.status));
 dialog(dates.length===1?dateLabel(dates[0]):'Plan '+dates.length+' days','<form>'+selectField('Job','planJob',forceNew||!jobs.length?'new':planningJobId|| (view==='job'?jobId:jobs[0].id),[['new','+ New job'],...jobs.map(j=>[j.id,j.title])])+'<div id="plan-new-job">'+field('Job name','title','','text','maxlength="180"')+field('Address','address','','text','autocomplete="off"')+'<div id="address-results"></div></div><div class="day-plan-list">'+dates.map((date,i)=>'<div class="plan-day"><b>'+esc(dateLabel(date))+'</b>'+selectField('Work','type-'+i,i===dates.length-1&&dates.length>1?'pour':'prep',[['excavate','Excavate'],['prep','Prep'],['pour','Pour']])+'</div>').join('')+'</div><div class="grid2 form-grid"><div>'+field('Start','startTime','07:00','time','required')+'</div><div>'+field('Finish','endTime','15:00','time','required')+'</div></div><label>Contractors · all selected days</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',false,c.id)).join('')+formEnd('Save days'));
 const choice=modal.querySelector('[name=planJob]'),newJob=$('#plan-new-job');const toggle=()=>{newJob.hidden=choice.value!=='new';modal.querySelector('[name=title]').required=choice.value==='new';};choice.onchange=toggle;toggle();
 const address=attachAddress(modal.querySelector('[name=address]'));
 onForm(async data=>{
  let job=data.get('planJob'),newRecord;
  if(job==='new'){newRecord={id:uid(),title:data.get('title').trim(),address:data.get('address').trim(),status:'planned',waste:10,...await address.resolve()};job=newRecord.id;}
  const records=dates.map((date,i)=>({id:uid(),jobId:job,type:data.get('type-'+i),start:date+'T'+data.get('startTime'),end:date+'T'+data.get('endTime'),contractorIds:data.getAll('contractorIds')}));
  if(newRecord)validate('jobs',newRecord);for(const r of records)validate('events',r);
  await updateBox(b=>{for(const [kind,r] of [...(newRecord?[['jobs',newRecord]]:[]),...records.map(r=>['events',r])]){r.version=0;r.updatedAt=new Date().toISOString();b.pending=queueChange(b.pending,kind,r,null);b.state[kind][r.id]=r;}});
  planningJobId=null;selectingDays=true;selectedDays.clear();selected=dates[0];month=selected.slice(0,7);view='calendar';render();void sync();
 });
}
function attachAddress(input,existing={}){
 const results=$('#address-results'),wrap=document.createElement('div');wrap.className='address-picker';input.before(wrap);wrap.append(input,results);results.className='address-results';results.id='address-results';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls','address-results');input.setAttribute('aria-expanded','false');input.setAttribute('autocorrect','off');input.spellcheck=false;results.setAttribute('role','listbox');
 let picked=existing.address===input.value&&jobPoint(existing)?{address:existing.address,lat:existing.lat,lng:existing.lng,addressVerified:existing.addressVerified}:null,timer,request=0,latest=[],lastQuery='',active=-1;
 const close=()=>{results.innerHTML='';input.setAttribute('aria-expanded','false');active=-1;input.removeAttribute('aria-activedescendant');};
 const choose=p=>{picked=p;input.value=p.address;request++;close();};
 const search=async n=>{const query=input.value.trim();lastQuery=query;results.innerHTML='<div class="address-searching">Finding address…</div>';input.setAttribute('aria-expanded','true');try{const items=await addressSearch.search(query,()=>n===request);if(n!==request||!input.isConnected||document.activeElement!==input)return;latest=items;results.innerHTML=items.slice(0,4).map((p,i)=>'<button type="button" role="option" id="address-choice-'+i+'" class="address-option" data-address-index="'+i+'">'+esc(p.address)+'</button>').join('')+(items.length?'':'<div class="address-searching">Add a suburb for an exact pin</div>');results.querySelectorAll('button').forEach((button,i)=>{button.onpointerdown=e=>e.preventDefault();button.onclick=()=>choose(items[i]);});}catch{if(n===request)close();}};
 input.oninput=()=>{picked=null;latest=[];clearTimeout(timer);const n=++request;close();if(input.value.trim().length<5||!navigator.onLine)return;timer=setTimeout(()=>search(n),400);};
 input.onkeydown=e=>{const options=[...results.querySelectorAll('button')];if(e.key==='Escape'){clearTimeout(timer);request++;close();return;}if(['ArrowDown','ArrowUp'].includes(e.key)&&options.length){e.preventDefault();active=(active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;options.forEach((o,i)=>o.setAttribute('aria-selected',i===active));input.setAttribute('aria-activedescendant',options[active].id);}if(e.key==='Enter'&&active>=0&&options[active]){e.preventDefault();choose(latest[active]);}};
 input.onblur=()=>{clearTimeout(timer);request++;setTimeout(close,160);};
 return {async resolve(){clearTimeout(timer);request++;const value=input.value.trim();if(!value)return {address:'',lat:'',lng:'',addressPending:false,addressVerified:false};if(picked)return {...picked,addressPending:false};const match=value===lastQuery?strongAddress(value,latest):null;if(match)return {...match,addressPending:false};return {address:value,lat:'',lng:'',addressPending:true,addressVerified:false};}};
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

function expenseRows(items){return items.map(e=>'<article class="expense-item"><div><b>'+esc(e.title)+'</b><small>'+esc(e.category)+' · '+esc(e.date)+'</small></div><div class="expense-amount"><b>'+money(e.amount)+'</b>'+(e.automatic?'<small>Automatic</small>':'<button class="ghost" data-action="edit-expense" data-id="'+e.id+'">Edit</button>')+'</div></article>').join('');}
function expenseSummary(costs){return '<div class="cost-summary"><div><span>Quote</span><button class="text-button" data-action="edit-quote">'+(costs.quote===null?'Add quote':money(costs.quote))+'</button></div><div><span>Expenses</span><b>'+money(costs.total)+'</b></div><div class="surplus '+(costs.surplus<0?'negative':'')+'"><span>Surplus</span><b>'+(costs.surplus===null?'—':money(costs.surplus))+'</b></div></div>';}
function expenseBreakdown(){const costs=jobCosts(box.state,jobId);dialog('Expense breakdown',expenseSummary(costs)+'<div class="expense-list">'+expenseRows(costs.items)+'</div><div class="actions"><button data-action="new-expense">+ Expense</button></div>');}
function quoteForm(){const j=box.state.jobs[jobId];dialog('Quote price','<form>'+field('Total quote · $','quotePrice',j.quotePrice,'number','min="0" step="0.01" placeholder="Not quoted yet"')+'<div class="actions"><button type="button" class="secondary" data-action="upload-quote">Upload quote file</button></div>'+live(box.state,'files').filter(f=>f.jobId===j.id&&f.category==='quote').map(f=>'<button type="button" class="ghost" data-action="view-file" data-id="'+f.id+'">'+esc(f.name)+'</button>').join('')+formEnd('Save quote'));onForm(data=>save('jobs',{...box.state.jobs[j.id],quotePrice:data.get('quotePrice')}));}
function jobPage(){
 const j=box.state.jobs[jobId];if(!j)return empty('Job not found');
 const events=live(box.state,'events').filter(e=>e.jobId===j.id).sort((a,b)=>a.start.localeCompare(b.start)),costs=jobCosts(box.state,j.id),files=live(box.state,'files').filter(f=>f.jobId===j.id),photos=files.filter(f=>f.category==='photo'),invoices=files.filter(f=>f.category==='invoice');
 let content='';
 if(jobTab==='details')content='<div class="job-money"><button data-action="edit-quote"><small>Quote</small><b>'+(costs.quote===null?'Add quote':money(costs.quote))+'</b></button><button data-action="expense-breakdown"><small>Expenses</small><b>'+money(costs.total)+'</b></button><button data-action="expense-breakdown" class="'+(costs.surplus<0?'negative':'')+'"><small>Surplus</small><b>'+(costs.surplus===null?'—':money(costs.surplus))+'</b></button></div><div class="job-quick-actions"><button class="secondary" data-action="book-job-days">+ Days</button><button class="secondary" data-action="new-expense">+ Expense</button><button class="secondary" data-action="add-file" data-category="photo">+ Photo</button><button class="secondary" data-action="add-file" data-category="invoice">+ Invoice</button></div><div class="card compact-concrete row between"><div><small>Concrete'+(j.concreteBooked?' · booked':'')+'</small><b>'+esc(j.concreteBooked?j.supplier||'Delivery booked':'Not booked')+'</b>'+(j.concreteBooked?'<small>'+esc(j.bookedTime?.replace('T',' ')||'Time TBC')+' · '+esc(j.bookedVolume||0)+' m³</small>':'')+'</div><button class="'+(j.concreteBooked?'secondary':'')+'" data-action="book-concrete">'+(j.concreteBooked?'Edit booking':'Book concrete')+'</button></div><div class="card job-overview"><div class="row between"><span>'+esc(statusLabel(j))+'</span><small>'+esc(j.area||0)+' m² · '+esc(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' m³ est.</small></div>'+(j.customer?'<p class="customer-line">'+esc(j.customer)+(j.phone?' · <a href="tel:'+esc(j.phone.replace(/[^\d+]/g,''))+'">'+esc(j.phone)+'</a>':'')+'</p>':'')+(j.notes?'<p class="job-note">'+esc(j.notes)+'</p>':'')+'<div class="job-links">'+(j.address?'<a class="button ghost" target="_blank" rel="noopener" href="https://maps.apple.com/?q='+encodeURIComponent(j.address)+'">Directions</a><button class="ghost" data-action="job-on-map">Map</button>':'')+'<button class="ghost" data-tab="bookings">'+events.length+' '+(events.length===1?'day':'days')+'</button><button class="ghost" data-tab="photos">'+photos.length+' '+(photos.length===1?'photo':'photos')+'</button><button class="ghost" data-tab="invoices">'+invoices.length+' '+(invoices.length===1?'invoice':'invoices')+'</button></div></div>';
 if(jobTab==='bookings')content='<button class="secondary" data-action="bulk-days" style="margin-bottom:12px">Edit multiple days</button><div class="toolbar"><button data-action="new-event">+ Days</button></div>'+events.map(eventCard).join('')+(events.length?'':'<p class="muted">No days planned.</p>');
 if(['photos','invoices'].includes(jobTab)){const category=jobTab==='photos'?'photo':'invoice',folder=category==='photo'?photos:invoices;content='<div class="toolbar"><button data-action="add-file" data-category="'+category+'">'+(category==='photo'?'+ Photos':'+ Invoice / receipt')+'</button>'+(category==='invoice'?'<button class="secondary" data-action="scan-invoice">Scan invoice</button>':'')+'<button class="ghost" data-action="cache-files" data-category="'+category+'">Download for offline</button></div><p class="photo-backup-status muted">'+(folder.some(f=>box.uploads[f.id]||box.pending['files:'+f.id])?'Files waiting to back up'+(!navigator.onLine?' · offline':''):box.github?'Files synced to private backup':'Connect backup to protect these files')+'</p>'+photosGrid(folder);}
 if(jobTab==='expenses')content='<div class="card">'+expenseSummary(costs)+'<button data-action="new-expense">+ Expense</button></div><div class="card">'+expenseRows(costs.items)+'</div>';
 return '<div class="job-back"><button class="ghost" data-view="jobs">‹ Jobs</button></div><div class="job-title">'+header(esc(j.title),esc(j.address||''),'edit-job-current','Edit')+truckBadge(j)+'</div><div class="subnav">'+[['details','Overview'],['bookings','Days'],['photos','Photos'],['invoices','Invoices'],['expenses','Expenses']].map(([tab,label])=>'<button class="'+(jobTab===tab?'active':'')+'" data-tab="'+tab+'">'+label+'</button>').join('')+'</div>'+content;
}
function visibleFiles(){return live(box.state,'files').filter(f=>view==='job'?f.jobId===jobId&&(jobTab==='invoices'?f.category==='invoice':f.category==='photo'):f.category===galleryCategory&&(!galleryFilter||f.jobId===galleryFilter));}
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

function galleryPage(){return header(galleryCategory==='invoice'?'Invoices':'Photos','')+'<div class="folder-tabs"><button class="'+(galleryCategory==='photo'?'active':'')+'" data-action="gallery-folder" data-category="photo">Photos</button><button class="'+(galleryCategory==='invoice'?'active':'')+'" data-action="gallery-folder" data-category="invoice">Invoices</button></div>'+'<div class="toolbar"><select id="gallery-filter" aria-label="Select job"><option value="">All jobs</option>'+live(box.state,'jobs').map(j=>'<option value="'+j.id+'" '+(galleryFilter===j.id?'selected':'')+'>'+esc(j.title)+'</option>').join('')+'</select></div>'+photosGrid(visibleFiles());}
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
  title.textContent=j.title;address.textContent=j.address||'';button.textContent='Open job';button.onclick=()=>{jobId=j.id;view='job';jobTab='details';render();};popup.append(title,address,button);const gallery=document.createElement('div');gallery.className='pin-photos';for(const f of live(box.state,'files').filter(f=>f.jobId===j.id&&f.category==='photo')){const img=document.createElement('img');img.alt=f.name;gallery.append(img);img.dataset.photoId=f.id;img.loading='lazy';}popup.append(gallery);
  const marker=L.marker(point,{icon:L.divIcon({className:'job-pin',html:'<span></span>',iconSize:[34,42],iconAnchor:[17,42],popupAnchor:[0,-42]})}).addTo(map).bindPopup(popup);markers.set(j.id,marker);marker.on('popupopen',()=>{for(const img of gallery.querySelectorAll('[data-photo-id]')){const id=img.dataset.photoId;delete img.dataset.photoId;fileBlob(id).then(blob=>{if(!photoURLs.has(id))photoURLs.set(id,URL.createObjectURL(blob));img.src=photoURLs.get(id);}).catch(()=>img.remove());}});
 }
 map.invalidateSize();if(previous)map.setView(previous.center,previous.zoom);else if(bounds.length)map.fitBounds(bounds,{padding:[40,40],maxZoom:15});
 if(mapFocus&&markers.has(mapFocus)){const marker=markers.get(mapFocus);map.setView(marker.getLatLng(),16);marker.openPopup();mapFocus=null;}
 setTimeout(()=>{if(container.isConnected&&mapObject===map)map.invalidateSize();},150);
 
}
function morePage(){
 const status=box.calendarStatus,ready=githubCalendar();
 return header('More','')+'<div class="card"><h2>Work calendar</h2><p class="muted">'+(box.gmailSetupPending?'Gmail connection check pending':ready?(status?.checkedAt?'Gmail checked '+new Date(status.checkedAt).toLocaleString('en-AU'):'Waiting for the first GitHub calendar run'):'Gmail invitations · GitHub hosting')+'</p>'+(calendarWaiting()?'<p class="notice calendar-queue">'+esc(calendarQueueLabel())+'</p>':'')+'<div class="actions"><button data-action="calendar-service-setup">'+(ready?'Calendar setup':'Set up Gmail')+'</button><button class="secondary" data-action="feeds">Share calendar</button>'+(ready?'<button class="secondary" data-action="check-calendar-mail">Check replies now</button>':'')+'<button class="ghost" data-action="calendar-settings">Options</button></div>'+(calendarError?'<p class="field-error">'+esc(calendarError)+'</p>'+((status?.invitations||[]).some(i=>['uncertain','failed'].includes(i.delivery))?'<button class="ghost" data-action="retry-calendar-mail">Review and retry emails</button>':''):'')+'</div><div class="card"><div class="settings-row"><div><h2>Backup</h2><small>'+esc(box.lastSync?'Saved '+new Date(box.lastSync).toLocaleString('en-AU'):'On this phone')+'</small></div><button data-action="'+(box.github?'sync':'login')+'">'+(box.github?'Sync now':'Connect backup')+'</button></div>'+(syncError?'<p class="field-error">'+esc(syncError)+'</p>':'')+'</div><div class="card"><button class="secondary full" data-view="map">Job map</button><details style="margin-top:20px"><summary>Other options</summary><p class="muted" style="margin-top:12px">Version '+APP_VERSION+'</p><div class="actions"><button class="ghost" data-action="export">Export backup</button><button class="ghost" data-action="import">Import backup</button><button class="ghost" data-action="export-calendar">Download calendar</button><button class="ghost" data-action="storage">Phone storage</button><button class="ghost" data-action="install">Add to Home Screen</button>'+(box.github?'<button class="ghost" data-action="login">Change backup key</button><button class="danger" data-action="logout">Sign out</button>':'')+'</div></details></div>';
}
function jobForm(id){
 const j=box.state.jobs[id]||{id:uid(),title:'',status:'planned',waste:10};
 const metric=(label,name,value,extra='')=>'<div>'+field(label,name,value,'number','min="0" step="0.01" '+extra)+'</div>';
 dialog(id?'Edit job':'New job','<form class="job-form">'+field('Job name','title',j.title,'text','required maxlength="180"')+field('Address','address',j.address,'text','autocomplete="off" placeholder="Street address and suburb"')+'<div id="address-results"></div>'+selectField('Status','status',j.status==='booked'?'planned':j.status,[['planned','Quotes'],['preparing','Accepted'],['complete','Completed'],['cancelled','Rejected / Cancelled']])+'<div class="grid2 form-grid"><div>'+field('Customer','customer',j.customer)+'</div><div>'+field('Phone','phone',j.phone,'tel')+'</div></div><details open><summary>Measurements</summary><div class="grid2 form-grid">'+metric('Area · m²','area',j.area)+metric('Thickness · mm','depth',j.depth)+'</div><p id="estimate" class="estimate-strip"></p><details><summary>Adjust estimate</summary><div class="grid2 form-grid">'+metric('Allowance · %','waste',j.waste??10)+metric('Volume override · m³','volume',j.volume)+'</div></details></details>'+field('Quote price · $','quotePrice',j.quotePrice,'number','min="0" step="0.01"')+area('Notes','notes',j.notes)+formEnd('Save job')+(id?'<details class="job-danger-actions"><summary>Manage job</summary><div class="actions">'+(j.status!=='cancelled'?'<button class="ghost" data-action="cancel-job" data-id="'+j.id+'">Cancel job</button>':'')+'<button class="danger" data-action="delete-job" data-id="'+j.id+'">Delete job</button></div></details>':''));
 const address=attachAddress(modal.querySelector('[name=address]'),j);
 const update=()=>{$('#estimate').textContent='Estimate: '+estimateVolume(modal.querySelector('[name=area]').value,modal.querySelector('[name=depth]').value,modal.querySelector('[name=waste]').value)+' m³';};modal.querySelector('form').addEventListener('input',update);update();
 onForm(async data=>{const next={...j,...Object.fromEntries(data),...await address.resolve()};if(next.status==='cancelled'&&j.status!=='cancelled'){if(!await removeJob(next,false))throw Error('Job cancellation was not applied.');}else await save('jobs',next);jobId=j.id;jobTab='details';view='job';render();});
}
function concreteForm(){
 const j=box.state.jobs[jobId],pour=live(box.state,'events').find(e=>e.jobId===j.id&&e.type==='pour');
 dialog('Book concrete','<form class="concrete-form"><p class="eyebrow">'+esc(j.title)+'</p>'+field('Supplier','supplier',j.supplier,'text','required')+field('Delivery date & time','bookedTime',j.bookedTime||pour?.start||'','datetime-local','required')+'<div class="grid2 form-grid"><div>'+field('Volume · m³','bookedVolume',j.bookedVolume||j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10),'number','required min="0.01" step="0.01"')+'</div><div>'+field('Number of trucks','truckCount',j.truckCount,'number','min="1" step="1"')+field('Total price · $','concretePrice',j.concretePrice,'number','min="0" step="0.01" placeholder="Optional"')+'</div></div><div id="concrete-total" class="estimate-strip"></div>'+formEnd('Save booking')+(j.concreteBooked?'<button class="danger" data-action="remove-concrete">Remove concrete booking</button>':''));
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
function bulkDays(){
 const events=live(box.state,'events').filter(e=>e.jobId===jobId).sort((a,b)=>a.start.localeCompare(b.start));
 dialog('Edit booked days','<form>'+events.map(e=>check(dateLabel(e.start.slice(0,10))+' · '+e.type,'eventIds',false,e.id)).join('')+selectField('Change','operation','move',[['move','Move dates'],['type','Change work type'],['cancel','Cancel days']])+field('Move by days · negative moves earlier','offset','0','number','step="1"')+selectField('Work type','workType','prep',[['excavate','Excavate'],['prep','Prep'],['pour','Pour']])+formEnd('Apply changes'));
 onForm(async data=>{const ids=data.getAll('eventIds');if(!ids.length)throw Error('Select at least one day.');const op=data.get('operation'),offset=Number(data.get('offset'));if(!Number.isInteger(offset))throw Error('Enter whole days.');if(!confirm('Update '+ids.length+' booked days?'))throw Error('No changes applied.');const shift=v=>{const d=new Date(v.slice(0,10)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)+v.slice(10);};const records=ids.map(id=>{const e=box.state.events[id];return {...e,...(op==='cancel'?{deleted:true}:op==='type'?{type:data.get('workType')}:{start:shift(e.start),end:shift(e.end)}),updatedAt:new Date().toISOString()};});for(const r of records)validate('events',r);await updateBox(b=>{for(const r of records){b.pending=queueChange(b.pending,'events',r,b.state.events[r.id]);b.state.events[r.id]=r;}});render();void sync();});
}
function expenseForm(id){
 const e=box.state.expenses[id]||{id:uid(),jobId,date:today(),category:'Labour',title:''},targetJob=e.jobId;let drafts=[];
 const linked=()=>live(box.state,'files').filter(f=>f.expenseId===e.id);
 dialog(id?'Edit expense':'Add expense','<form>'+field('Description','title',e.title,'text','required')+selectField('Category','category',e.category,['Labour','Concrete','Materials','Equipment','Other'].map(x=>[x,x]))+'<div class="grid2 form-grid"><div>'+field('Amount · $','amount',e.amount,'number','required min="0" step="0.01"')+'</div><div>'+field('Date','date',e.date,'date','required')+'</div></div><div class="invoice-attach"><label>Invoice / receipt</label><div class="actions"><button type="button" class="secondary" id="scan-expense-invoice">Scan invoice</button><button type="button" class="ghost" id="attach-expense-invoice">Attach file</button></div><div id="expense-invoices"></div></div>'+area('Notes','notes',e.notes)+formEnd('Save')+(id?'<button class="danger" data-action="delete-expense" data-id="'+id+'">Delete expense</button>':''));
 const form=modal.querySelector('form'),list=modal.querySelector('#expense-invoices');
 const show=()=>{list.innerHTML=linked().map(f=>'<button type="button" class="text-button" data-action="view-file" data-id="'+f.id+'">'+esc(f.name)+'</button>').join('')+drafts.map((f,i)=>'<div class="invoice-draft"><span>'+esc(f.name)+'</span><button type="button" class="ghost" data-remove-draft="'+i+'" aria-label="Remove '+esc(f.name)+'">×</button></div>').join('');list.querySelectorAll('[data-remove-draft]').forEach(button=>button.onclick=()=>{drafts.splice(Number(button.dataset.removeDraft),1);show();});};show();
 const pick=scan=>{const input=document.createElement('input');input.type='file';input.accept=scan?'image/*':'image/*,application/pdf';if(scan)input.setAttribute('capture','environment');else input.multiple=true;input.hidden=true;form.append(input);input.onchange=()=>{drafts.push(...input.files);show();input.remove();};input.addEventListener('cancel',()=>input.remove());input.click();};
 modal.querySelector('#scan-expense-invoice').onclick=()=>pick(true);modal.querySelector('#attach-expense-invoice').onclick=()=>pick(false);
 onForm(async data=>{const record={...e,...Object.fromEntries(data),updatedAt:new Date().toISOString(),version:e.version||0},attachments=[];validate('expenses',record);for(const file of drafts)attachments.push(await prepareAttachment(file,'invoice',targetJob,e.id));await updateBox(b=>{const old=b.state.expenses[e.id];b.state.expenses[e.id]=record;b.pending=queueChange(b.pending,'expenses',record,old);for(const f of attachments)queueFile(b,f);});render();void sync();});
}

function sync(){if(syncTask)return syncTask;if(!navigator.onLine)return Promise.resolve();syncTask=runSync().finally(()=>{syncTask=null;});return syncTask;}
async function runSync(){
 syncing=true;syncError='';render();
 try{
  if(box.github){
   await api('me');
   for(const id of Object.keys(box.uploads)){
    const blob=await read('blobs',id);if(!blob)throw Error('A queued file is missing. Restore it from a backup.');
    const f=box.state.files[id],path=(f?.category==='invoice'?'invoices/':'photos/')+id;await backup().putFile(id,blob,f?.category);await updateBox(b=>{if(b.state.files[id]&&!b.state.files[id].storagePath){const old=b.state.files[id],record={...old,storagePath:path};b.state.files[id]=record;b.pending=queueChange(b.pending,'files',record,old);}delete b.uploads[id];});
   }
   const snapshot=structuredClone(box.pending),changes=Object.values(snapshot).slice(0,150);
   const result=changes.length?await backup().sync(changes):{...await backup().readState(),accepted:[],conflicts:[]};
   await updateBox(b=>{Object.assign(b,integrateSync(b.state,b.pending,snapshot,result));b.lastSync=new Date().toISOString();collectNotifications(b);});
   if(!box.conflicts.length&&!Object.keys(box.pending).length){try{await publishCalendars();calendarPublishError='';}catch(error){calendarPublishError='Calendar publishing: '+error.message;}}
  }
 }catch(error){syncError=error.status===401?'Reconnect backup to resume syncing.':error.message;}
 try{
  if((githubCalendar()||box.gmailSetupPending)&&box.github&&!box.conflicts.length){
   const result=await readCalendarStatus(backup());await updateBox(b=>{
    b.calendarStatus=result;
    if(b.gmailSetupPending&&result.setup?.id===b.gmailSetupPending.id&&result.setup.state==='connected'){
     const old=b.state.settings.main,record={...DEFAULT_SETTINGS,...old,id:'main',calendarMode:'github'};b.state.settings.main=record;b.pending=queueChange(b.pending,'settings',record,old);delete b.gmailSetupPending;delete b.calendarService;b.outbox={};
    }
    for(const inv of result.invitations||[]){const record={...inv,source:'brunacci'},previous=b.state.invitations[inv.id];
     for(const old of Object.values(b.state.invitations))if(!old.deleted&&old.source!=='brunacci'&&old.eventId===inv.eventId&&old.contractorId===inv.contractorId){const next={...old,deleted:true};b.state.invitations[old.id]=next;b.pending=queueChange(b.pending,'invitations',next,old);}
     if(JSON.stringify({...previous,version:undefined,updatedAt:undefined,mutationId:undefined})!==JSON.stringify(record)){b.state.invitations[record.id]=record;b.pending=queueChange(b.pending,'invitations',record,previous);}
    }
    for(const f of result.feeds||[]){const local=b.state.feeds[f.id];if(local?.shareToken===f.token){b.publishedFeeds||={};b.publishedFeeds[f.id]='github';}}
    for(const [id,r] of Object.entries(b.outbox))if((result.invitations||[]).some(i=>i.eventId===r.eventId&&i.contractorId===r.contractorId))delete b.outbox[id];
    collectNotifications(b);
   });calendarError=result.issue||((result.invitations||[]).some(i=>['uncertain','failed'].includes(i.delivery))?'Some emails need attention. Check Gmail Sent mail and the calendar run.':'');
  }
 }catch(error){calendarError=error.message;}
 finally{await updateBox(b=>collectNotifications(b)).catch(()=>{});syncing=false;render();if(box.github&&!syncError&&!box.conflicts.length&&Object.keys(box.pending).length)setTimeout(sync,500);}
}
const feedURL=f=>new URL('calendars/'+f.shareToken+'.ics',location.href.split('#')[0]).href;
async function publishCalendars(){/* Explicit feeds are published by the GitHub calendar workflow. */}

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
 if(!blob&&navigator.onLine&&box.github){blob=await backup().getFile(id,box.state.files[id]?.type,box.state.files[id]?.storagePath);await write('blobs',id,blob);}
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
async function prepareAttachment(original,category,targetJob,expenseId){
 let blob=original;
 if(original.size>1048576&&original.type.startsWith('image/')&&!original.type.includes('heic')){
  try{const img=await Promise.race([createImageBitmap(original),new Promise((_,reject)=>setTimeout(()=>reject(Error('Photo conversion timed out')),5000))]),scale=Math.min(1,2000/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);const compressed=await Promise.race([new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9)),new Promise(resolve=>setTimeout(()=>resolve(null),5000))]);img.close();if(compressed&&compressed.size<original.size)blob=compressed;}catch{}
 }
 if(blob.size>8388608)throw Error(original.name+': maximum 8 MB per file.');
 const type=blob.type||original.type;if(!['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'].includes(type))throw Error('Use JPEG, PNG, WebP, HEIC or PDF.');
 const id=uid();await write('blobs',id,new Blob([await blob.arrayBuffer()],{type}));return {id,jobId:targetJob,name:original.name,type,category,expenseId:expenseId||null,storagePath:(category==='invoice'?'invoices/':'photos/')+id,size:blob.size,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),version:0};
}
function queueFile(b,record){b.state.files[record.id]=record;b.pending=queueChange(b.pending,'files',record,null);b.uploads[record.id]=true;}
async function chooseFiles(category,scan=false){
 const targetJob=jobId,input=document.createElement('input');input.type='file';input.accept=scan?'image/*':category==='photo'?'image/*':'image/*,application/pdf';input.multiple=!scan;if(scan)input.setAttribute('capture','environment');input.hidden=true;document.body.append(input);input.addEventListener('cancel',()=>input.remove());
 input.onchange=async()=>{fileOperations++;try{for(const original of input.files){const record=await prepareAttachment(original,category,targetJob);await updateBox(b=>queueFile(b,record));}render();toast('Saved on this phone.');void sync();}catch(error){toast(error.message);}finally{fileOperations--;input.remove();}};input.click();
}
async function requests(id){
 const e=box.state.events[id];if(!e)return;
 const crew=(e.contractorIds||[]).map(x=>box.state.contractors[x]).filter(c=>c&&!c.deleted);
 const invites=Object.values(box.state.invitations||{}).filter(i=>!i.deleted&&i.source==='brunacci'&&i.eventId===id);
 dialog('Work requests',(githubCalendar()?'<p class="muted">Invitations send automatically for assigned days.</p>':'<button data-action="calendar-service-setup">Set up Gmail</button>')+(crew.length?crew.map(c=>{
  const i=invites.filter(i=>i.contractorId===c.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
  const status=i?invitationStatus(i,e,box.state.jobs[e.jobId]):'pending';
  return '<div class="card"><h3>'+esc(c.name)+'</h3><span class="badge '+status+'">'+esc(!c.email?'Email needed':!i?(githubCalendar()?'Waiting for Gmail':'Not requested'):status.replaceAll('-',' '))+'</span>'+(i&&!i.autoConfirmed?'<small class="muted">Email: '+esc(i.delivery||'queued')+'</small>':'')+'</div>';
 }).join(''):'<p>Add contractors to this day first.</p>'));
}

async function requestWork(eventId,contractorId,email){
 if(email&&!githubCalendar())throw Error('Enable Gmail calendar under More first.');
 if(email&&!box.state.contractors[contractorId]?.email)throw Error('Add this contractor’s email address first.');
 const existing=Object.values(box.outbox).find(o=>o.eventId===eventId&&o.contractorId===contractorId);
 const request=existing||{id:uid(),eventId,contractorId,email};
 await updateBox(b=>{b.outbox[request.id]=request;});
 await sync();
 if(githubCalendar()){if(calendarError)throw Error(calendarError);toast('Saved. Gmail invitations send on the next GitHub run.');await requests(eventId);return;}
 const link=box.links[request.id];
 if(link){
  toast('Invitation sent.');await requests(eventId);
 }else if(syncError)throw Error(syncError);
 else toast('Invite queued.'); 
}
function reconnectGoogleIfNeeded(){}

let gmailSetupBusy=false;
async function flushSetupBackup(){
 for(let attempt=0;attempt<12;attempt++){await sync();if(syncError)throw Error(syncError);if(box.conflicts.length)throw Error('Resolve the backup conflict first.');if(!Object.keys(box.pending).length&&!Object.keys(box.uploads).length)return;await new Promise(r=>setTimeout(r,200));}
 throw Error('Backup is still syncing. Wait a moment and try Connect Gmail again.');
}
async function finishGmailSetup(id,client,onProgress){
 const since=box.gmailSetupPending?.startedAt||new Date().toISOString();
 const result=await waitForGmail({setupId:id,readStatus:()=>readCalendarStatus(backup()),onProgress,...(client?{checkRun:()=>client.latestRun(since,id)}:{})});
 await updateBox(b=>{b.calendarStatus=result;delete b.gmailSetupPending;delete b.calendarService;b.outbox={};});
 await save('settings',{...getSettings(),id:'main',calendarMode:'github'});await flushSetupBackup();calendarError='';
 if(client)try{await client.start();}catch{/* Verified credentials remain active; the scheduled run will pick up work. */}
 render();return result;
}
function calendarServiceSetup(){
 const current=box.calendarStatus,pending=box.gmailSetupPending;
 dialog('Connect Gmail','<form>'+field('Gmail address','gmailEmail',pending?.email||current?.owner||'','email','required autocomplete="email" autocapitalize="none" spellcheck="false"')+field('Gmail app password','gmailPassword','','password','required autocomplete="off" placeholder="16 letters"')+'<p class="muted"><a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">Get a Gmail app password</a> · Name it Brunacci, then paste the 16 letters here. Google requires <a href="https://myaccount.google.com/security" target="_blank" rel="noopener">2-Step Verification</a>.</p><details id="gmail-key-details"><summary>GitHub setup access</summary><p>Create this key once, selecting <b>BrunacciConcreting</b>. The permissions are prefilled.</p><a class="button secondary" href="'+esc(setupKeyURL)+'" target="_blank" rel="noopener">Create setup key</a>'+field('Setup key','setupToken','','password','autocomplete="off" placeholder="Paste only if requested"')+'</details><p class="muted">Connect checks Gmail, then enables invitations for assigned days. Your saved backup key is reused automatically.</p><p id="gmail-progress" role="status" aria-live="polite"></p><div class="field-error" role="alert">'+esc(current?.setup?.state==='error'?current.setup.issue:'')+'</div><div class="actions"><button type="submit">Connect Gmail</button>'+(pending?'<button type="button" class="secondary" id="gmail-check">Check connection</button>':'')+(githubCalendar()?'<button type="button" class="ghost" id="gmail-disconnect">Disconnect</button>':'')+'<button type="button" class="ghost" data-action="close">Cancel</button></div></form>');
 const form=modal.querySelector('form'),progress=modal.querySelector('#gmail-progress');let setupClient=null;
 const show=text=>{if(progress.isConnected)progress.textContent=text;};
 const busy=enabled=>{gmailSetupBusy=enabled;for(const button of modal.querySelectorAll('button'))button.disabled=enabled;};
 const preventClose=e=>{if(gmailSetupBusy)e.preventDefault();};modal.addEventListener('cancel',preventClose);modal.addEventListener('close',()=>modal.removeEventListener('cancel',preventClose),{once:true});
 const check=modal.querySelector('#gmail-check');if(check)check.onclick=async()=>{busy(true);try{await finishGmailSetup(pending.id,null,show);modal.close();toast('Gmail connected. Invitations are automatic.');}catch(e){form.querySelector('.field-error').textContent=e.message;}finally{busy(false);}};
 const disconnect=modal.querySelector('#gmail-disconnect');if(disconnect)disconnect.onclick=async()=>{await save('settings',{...getSettings(),id:'main',calendarMode:'off'});await updateBox(b=>{delete b.gmailSetupPending;});await flushSetupBackup();modal.close();toast('Calendar delivery paused.');};
 onForm(async data=>{
  if(!navigator.onLine)throw Error('Connect to the internet to set up Gmail.');
  if(!box.github)throw Error('Connect backup first; Gmail uses that saved connection.');
  const credentials=gmailCredentials(data.get('gmailEmail'),data.get('gmailPassword')),id=uid(),startedAt=new Date().toISOString();
  const enteredKey=data.get('setupToken').trim(),client=enteredKey?new GmailSetup(enteredKey):setupClient||new GmailSetup(box.github.token);busy(true);
  try{
   // Pause delivery until the new credentials have actually passed a Gmail connection test.
   show('Saving calendar settings…');await updateBox(b=>{delete b.gmailSetupPending;});await save('settings',{...getSettings(),id:'main',calendarMode:'off'});await flushSetupBackup();
   await client.configure({email:credentials.email,password:credentials.password,backupToken:box.github.token,setupId:id,onProgress:show});
   setupClient=client;form.elements.gmailPassword.value='';form.elements.setupToken.value='';
   await updateBox(b=>{b.gmailSetupPending={id,startedAt,email:credentials.email};});
   await finishGmailSetup(id,client,show);toast('Gmail connected. Invitations are automatic.');
  }catch(error){
   if(error.code==='SETUP_ACCESS'){const details=form.querySelector('#gmail-key-details');details.open=true;details.querySelector('input').focus();}
   throw error;
  }finally{busy(false);}
 });
}

function calendarSettings(){
 const s=getSettings();
 dialog('Calendar options','<form>'+field('Name on calendar','displayName',s.displayName,'text','required')+field('Event title','titleTemplate',s.titleTemplate,'text','required')+'<small>Available: {person}, {job}, {type}</small>'+check('Include location','shareLocation',s.shareLocation)+check('Include crew names','shareCrew',s.shareCrew)+check('Include job notes','shareNotes',s.shareNotes)+'<label>Include days</label>'+['excavate','prep','pour','other'].map(t=>check(t[0].toUpperCase()+t.slice(1),'eventTypes',s.eventTypes.includes(t),t)).join('')+'<details><summary>Limit to selected jobs</summary>'+live(box.state,'jobs').map(j=>check(j.title,'jobIds',(s.jobIds||[]).includes(j.id),j.id)).join('')+'<small>None selected means all jobs.</small></details>'+''+formEnd('Save'));
 onForm(data=>save('settings',{...s,displayName:data.get('displayName'),titleTemplate:data.get('titleTemplate'),shareLocation:data.has('shareLocation'),shareCrew:data.has('shareCrew'),shareNotes:data.has('shareNotes'),eventTypes:data.getAll('eventTypes'),jobIds:data.getAll('jobIds')}));
}
async function feeds(){
 dialog('Share work calendar',(githubCalendar()?'':'<p>Enable Gmail calendar under More to publish subscription links.</p><button data-action="calendar-service-setup">Set up Gmail</button>')+'<div class="actions"><button data-action="create-feed">+ Calendar link</button><button class="ghost" data-action="export-calendar">Download calendar</button></div>'+(calendarPublishError?'<p class="field-error">'+esc(calendarPublishError)+'</p>':'')+live(box.state,'feeds').filter(f=>f.shareToken).map(f=>'<div class="card"><h3>'+esc(f.name)+'</h3><p class="muted">'+(box.publishedFeeds?.[f.id]?'Ready · calendar apps refresh periodically':'Waiting to publish')+'</p><div class="actions"><button class="secondary" data-action="feed-link" data-id="'+f.id+'">Open link</button><button class="ghost" data-action="update-feed" data-id="'+f.id+'">Apply options</button><button class="danger" data-action="revoke-feed" data-id="'+f.id+'">Remove</button></div></div>').join(''));
}
function showFeed(id){
 const f=box.state.feeds[id],url=feedURL(f),webcal=url.replace(/^https?:/,'webcal:');
 dialog(f.name,'<p>Shared calendar details are public.</p><div class="actions"><a class="button" href="'+esc(webcal)+'">Add to iPhone Calendar</a><button class="secondary" data-action="copy" data-text="'+esc(url)+'">Copy link</button><button class="ghost" data-action="share-feed" data-id="'+f.id+'">Share</button></div><p style="margin-top:18px">Google Calendar: on a computer, use Other calendars → From URL.</p><div class="link-box">'+esc(url)+'</div>');
}
async function createFeed(){
 if(!box.github){loginForm();return;}
 dialog('Share work calendar','<form>'+field('Name','name','Sam - Work','text','required')+formEnd('Create link'));
 onForm(async data=>{const f={...getSettings(),id:uid(),name:data.get('name'),shareToken:uid().replaceAll('-','')+uid().replaceAll('-','')};await save('feeds',f);await sync();if(syncError||calendarPublishError)throw Error(syncError||calendarPublishError);toast('Calendar saved. Open its link after publishing finishes.');setTimeout(()=>showFeed(f.id),0);});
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
 if(name==='gallery-folder'){galleryCategory=el.dataset.category;photoSelection=null;render();return;}
 if(name==='book-job-days'){planningJobId=jobId;selectedDays.clear();view='calendar';render();return;}
 if(name==='expense-breakdown')return expenseBreakdown();
 if(name==='upload-quote')return chooseFiles('quote');
 if(name==='edit-quote')return quoteForm();
 if(name==='scan-invoice')return chooseFiles('invoice',true);
 if(name==='book-concrete')return concreteForm();
 if(name==='remove-concrete'){if(confirm('Remove this concrete booking and its cost?')){await save('jobs',{...box.state.jobs[jobId],concreteBooked:false});modal.close();}return;}
 if(name==='job-on-map'){mapFocus=jobId;view='map';render();return;}
 if(name==='locate-job'){if(jobPoint(box.state.jobs[id])){mapFocus=id;render();}else{jobId=id;setPin();}return;}
 if(name==='resolve-pins'){render();await resolveAddresses();if(view==='map')render();return;}
 if(name==='check-calendar-mail'){if(!navigator.onLine)throw Error('Connect to the internet first.');await sync();try{await new GmailSetup(box.github.token).start();toast('Calendar check requested. Refresh after GitHub finishes.');}catch{dialog('Check calendar replies','<p>GitHub’s scheduled checks can be delayed. Your backup key cannot start a calendar run directly. Open the calendar workflow and choose Run workflow to check immediately.</p><a class="button" href="https://github.com/FrederriceH/BrunacciConcreting/actions/workflows/calendar.yml" target="_blank" rel="noopener">Open calendar checker</a>');}return;}
 if(name==='retry-calendar-mail'){if(confirm('Check Gmail Sent mail first. Retry failed or uncertain emails? An uncertain email may already have arrived; retrying can send it again.')){await save('settings',{...getSettings(),id:'main',calendarRetryNonce:uid()});toast('Retry saved for the next GitHub calendar run.');}return;}
 if(name==='calendar-service-setup')return calendarServiceSetup();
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
 if(name==='calendar-key')return calendarServiceSetup();

 if(name==='bulk-days')return bulkDays();
 if(name==='new-expense')return expenseForm();
 if(name==='edit-expense')return expenseForm(id);
 if(name==='delete-expense'){if(confirm('Delete this expense?')){await save('expenses',{...box.state.expenses[id],deleted:true});modal.close();}return;}
 if(name==='today'){selected=today();month=selected.slice(0,7);render();return;}
 if(name==='prev-month'||name==='next-month'){changeMonth(name==='next-month'?1:-1);return;}
 if(name==='cancel-request'){await updateBox(b=>delete b.outbox[id]);modal.close();render();return;}
 if(name==='login')return loginForm();
 if(name==='clear-notifications'){if(confirm('Clear all notifications?')){await updateBox(b=>b.notifications=[]);render();}return;}
 if(name==='read-notifications'){await updateBox(b=>{for(const n of b.notifications||[])n.read=true;});render();return;}
 if(name==='refresh'){if(!navigator.onLine){toast('Offline · changes saved on this phone.');return;}await checkServer();await sync();if(syncError||calendarError)toast(syncError||calendarError);else toast(calendarWaiting()?'Refreshed · invitations waiting for delivery.':'Refreshed.');return;}
 if(name==='sync'){
  if(!box.github)return loginForm();
  await checkServer();await sync();
  if(syncError){dialog('Sync','<p>'+esc(syncError)+'</p>'+(/backup|access|key/i.test(syncError)?'<button data-action="login">Reconnect backup</button>':''));}
  else if(!navigator.onLine)toast('Offline. Changes are saved on this phone.');
  else if(calendarError)toast(calendarError);else toast(countPending()?'Changes still pending.':calendarWaiting()?'Saved · invitations waiting for delivery.':'Synced.');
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
  const files=live(box.state,'files').filter(f=>f.jobId===jobId&&(!el.dataset.category||f.category===el.dataset.category));for(const f of files)await fileBlob(f.id);toast(files.length+' files saved offline.');return;
 }
 if(name==='requests')return requests(id);
 if(name==='request-email'||name==='request-link')return requestWork(el.dataset.event,el.dataset.person,name==='request-email');
 if(name==='connect-calendar'||name==='oauth-calendar')return calendarServiceSetup();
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
  try{localStorage.removeItem('brunacci-google-session');sessionStorage.removeItem('brunacci-google-session');}catch{}await api('logout',{method:'POST'});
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
function resetSwipe(){const grid=$('.calendar .days');if(grid){grid.style.transition='transform 160ms ease-out';grid.style.transform='';setTimeout(()=>{if(grid.isConnected)grid.style.transition='';},180);}swipeStart=null;swipeOffset=0;if(pendingRender){pendingRender=false;render();}}
document.addEventListener('touchstart',e=>{if(e.target.closest('.calendar')&&e.touches.length===1&&!monthAnimating){swipeStart={x:e.touches[0].clientX,y:e.touches[0].clientY};swipeOffset=0;}else swipeStart=null;},{passive:true});
document.addEventListener('touchmove',e=>{if(!swipeStart||e.touches.length!==1)return;const dx=e.touches[0].clientX-swipeStart.x,dy=e.touches[0].clientY-swipeStart.y;if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){resetSwipe();return;}if(Math.abs(dx)>10&&Math.abs(dx)>Math.abs(dy)*1.2){if(e.cancelable)e.preventDefault();swipeOffset=Math.max(-innerWidth*.8,Math.min(innerWidth*.8,dx));const grid=$('.calendar .days');if(grid){grid.style.transition='none';grid.style.transform='translateX('+swipeOffset+'px)';}}},{passive:false});
document.addEventListener('touchend',e=>{if(!swipeStart)return;const dx=e.changedTouches[0].clientX-swipeStart.x,dy=e.changedTouches[0].clientY-swipeStart.y;swipeStart=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.4){suppressDayClickUntil=Date.now()+500;changeMonth(dx<0?1:-1);}else resetSwipe();},{passive:true});
document.addEventListener('touchcancel',resetSwipe,{passive:true});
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
setInterval(()=>{if(!document.hidden)void sync();},60000);
async function start(){
 db=await openDB();box=await read('kv','box')||{state:emptyState(),pending:{},uploads:{},outbox:{},links:{},conflicts:[],email:'',usingLocal:false,lastSync:null};
 retireOldConnection(box);collectNotifications(box);
 await write('kv','box',box);render();
 try{const r=await fetch('./config.json',{cache:'no-store',signal:AbortSignal.timeout(3000)});const c=await r.json();publicConfig=c;await updateBox(b=>{b.publicConfig=c;});}catch{publicConfig=box.publicConfig||{};}
 await checkServer();
 if(server.configured&&!box.email){try{const me=await api('me');await updateBox(b=>{b.email=me.email;b.usingLocal=true;});}catch{}}
 render();void sync();void resolveAddresses();
 if(!box.github&&!box.backupPrompted){await updateBox(b=>b.backupPrompted=true);loginForm();}
 await manageUpdates({busy:()=>modal.open||syncing||storageWrites>0||fileOperations>0||monthAnimating||!!document.querySelector('input[type=file]'),onWaiting:()=>{if(modal.open)toast('Update ready · it will apply after you finish.');}});
}
start().catch(error=>{app.innerHTML='<main class="welcome"><h1>Could not open saved data</h1><p>'+esc(error.message)+'</p><p>Check that private browsing is off and this phone has free storage.</p></main>';});
