import {readCalendarStatus} from './github-calendar.js';
import {GmailSetup,gmailCredentials,setupKeyURL,waitForGmail} from './gmail-setup.js';
import {APP_VERSION,manageUpdates} from './updates.js';
import {GitHubBackup} from './github-store.js';
import {BACKUP_REPOSITORY,APP_REPOSITORY,queueMissingRecords,retireOldConnection} from './connection.js';
import {AddressSearch,strongAddress} from './addresses.js';
import {emptyState,live,DEFAULT_SETTINGS,estimateVolume,validate,queueChange,integrateSync,calendarICS,invitationStatus,jobRemovalChanges,jobCosts,jobPoint,notifyResponse,localUTC,jobStatus,calendarMonth,scheduleIndex} from './domain.js';
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID(),money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(Number(n)||0);
const sydneyDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'});
const monthLabel=new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric'});
const today=()=>sydneyDate.format(new Date());
const dateLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
const getSettings=()=>({...DEFAULT_SETTINGS,...box.state.settings.main});
const githubCalendar=()=>getSettings().calendarMode==='github';
const countPending=()=>new Set([...Object.keys(box.pending),...Object.keys(box.uploads).map(id=>'files:'+id)]).size;
const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',jobs:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18m-9-2v4"/>',crew:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5v2"/>',gallery:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
const truckIcon='<svg class="truck-icon" viewBox="0 0 32 24" aria-hidden="true"><path d="M2 16h27V9l-5-5h-5v12M3 6l7-4 8 4-3 9H6zM22 5v6h7M3 16v3h2m8 0h8m7 0h2v-3"/><circle cx="9" cy="19" r="3"/><circle cx="24" cy="19" r="3"/></svg>';
const truckBadge=j=>'<span class="truck-badge '+(j.concreteBooked?'truck-booked':'truck-unbooked')+'" title="'+(j.concreteBooked?'Concrete booked':'Concrete not booked')+'" aria-label="'+(j.concreteBooked?'Concrete booked':'Concrete not booked')+'">'+truckIcon+'</span>';
const STATUS_OPTIONS=[['planned','Quotes'],['preparing','Accepted'],['complete','Completed'],['cancelled','Rejected / Cancelled']];
const WORK_OPTIONS=[['excavate','Excavate'],['prep','Prep'],['pour','Pour']];
const statusLabel=j=>STATUS_OPTIONS.find(([value])=>value===jobStatus(j.status))[1];
const activeJob=j=>!['complete','cancelled'].includes(jobStatus(j.status));
let syncTask=null;
const headerIcons={refresh:'<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 4v7h-7"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>'};
const headerIcon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+headerIcons[name]+'</svg>';
const addressSearch=new AddressSearch();
let monthAnimating=false,pendingRender=false,swipe=null,suppressDayClickUntil=0;
let planningJobId=null;
let selectedDays=new Set(),photoSelection=null,jobReturnView='jobs';
let db,box,view='calendar',jobId=null,jobTab='details',selected=today(),month=selected.slice(0,7),filter='',statusFilter='active',galleryFilter='',galleryCategory='photo',syncing=false,syncError='',calendarError='',mapObject,photoURLs=new Map();
async function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('brunacci-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv');r.result.createObjectStore('blobs');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function read(store,key){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).get(key);r.onsuccess=()=>{const value=r.result;resolve(store==='blobs'&&value?.bytes?new Blob([value.bytes],{type:value.type}):value);};r.onerror=()=>reject(r.error);});}
let storageWrites=0,fileOperations=0;
async function write(store,key,value){storageWrites++;try{return await writeStored(store,key,value);}finally{storageWrites--;}}
async function writeStored(store,key,value){if(store==='blobs'&&value instanceof Blob)value={bytes:await value.arrayBuffer(),type:value.type};return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage is full. Export a backup.'));});}
function updateBox(change){
 storageWrites++;
 return new Promise((resolve,reject)=>{
  const transaction=db.transaction('kv','readwrite'),store=transaction.objectStore('kv');
  const request=store.get('box');
  let next,error;
  request.onsuccess=()=>{
   try{next=request.result||structuredClone(box);change(next);store.put(next,'box');}
   catch(failure){error=failure;transaction.abort();}
  };
  transaction.oncomplete=()=>{box=next;resolve();};
  transaction.onabort=()=>reject(error||transaction.error||Error('Could not save on this phone.'));
 }).finally(()=>{storageWrites--;});
}
async function save(kind,record){
 validate(kind,record);await updateBox(b=>{const old=b.state[kind]?.[record.id];record={...record,version:old?.version||0,updatedAt:new Date().toISOString()};b.pending=queueChange(b.pending,kind,record,old);b.state[kind][record.id]=record;});
 render();void sync();if(kind==='jobs'&&record.addressPending)void resolveAddresses();
}
function backup(){if(!box.github)throw Error('Connect GitHub backup first.');return new GitHubBackup(box.github);}
function toast(text){$('#toast').textContent=text;$('#toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').style.display='none',4500);}
function dialog(title,content){modal.scrollTop=0;modal.innerHTML='<div class="dialog-head"><h2>'+esc(title)+'</h2><button class="ghost" data-action="close" aria-label="Close">×</button></div>'+content;if(!modal.open)modal.showModal();}
const field=(label,name,value='',type='text',extra='')=>'<label for="f-'+name+'">'+label+'</label><input id="f-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'>';
const area=(label,name,value='')=>'<label for="f-'+name+'">'+label+'</label><textarea id="f-'+name+'" name="'+name+'">'+esc(value)+'</textarea>';
const check=(label,name,checked,value='on')=>'<label class="check"><input type="checkbox" name="'+name+'" value="'+esc(value)+'" '+(checked?'checked':'')+'>'+esc(label)+'</label>';
const selectField=(label,name,value,options)=>'<label for="f-'+name+'">'+label+'</label><select id="f-'+name+'" name="'+name+'">'+options.map(o=>'<option value="'+esc(o[0])+'" '+(value===o[0]?'selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select>';
const formEnd=label=>'<div class="field-error" role="alert"></div><div class="actions form-submit"><button type="submit">'+label+'</button><button type="button" class="ghost" data-action="close">Cancel</button></div></form>';
function onForm(handler){
 const form=modal.querySelector('form');
 form.onsubmit=async event=>{
  event.preventDefault();
  const button=event.submitter||form.querySelector('[type=submit]');
  if(form.dataset.saving)return;
  form.dataset.saving='true';
  if(button)button.disabled=true;
  try{const result=await handler(new FormData(form));if(result!==false&&form.isConnected)modal.close();}
  catch(error){if(form.isConnected)form.querySelector('.field-error').textContent=error.message;else toast(error.message);}
  finally{delete form.dataset.saving;if(button)button.disabled=false;}
 };
}
function header(title,subtitle,action,label){return '<div class="page-heading"><div><h1>'+title+'</h1>'+(subtitle?'<p class="muted">'+subtitle+'</p>':'')+'</div>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function empty(title,action,label){return '<div class="card empty"><h2>'+title+'</h2>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function syncLabel(){if(!navigator.onLine)return 'Offline · '+countPending()+' pending';if(syncing)return 'Syncing…';if(syncError)return 'Sync needs attention';if(githubCalendar()&&calendarError)return 'Calendar needs attention';if(!box.github)return 'On this phone';return countPending()?countPending()+' pending':'Backed up';}
const TABS={calendar:'Calendar',jobs:'Jobs',crew:'Contractors',gallery:'Photos',more:'More'};
function nav(){
 return '<nav class="nav" aria-label="Main">'+Object.entries(TABS).map(([id,label])=>'<button data-view="'+id+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg>'+label+'</button>').join('')+'</nav>';
}
const chrome=()=>'<header class="topbar"><div class="brand"><img src="./assets/logo.png" alt="Brunacci Concreting"></div><div class="top-actions"><span class="sync-status" role="status"></span><button class="top-icon" data-action="refresh" aria-label="Refresh" title="Refresh">'+headerIcon('refresh')+'</button><button class="top-icon" data-view="notifications" aria-label="Notifications" title="Notifications">'+headerIcon('bell')+'<span class="notification-count" hidden></span></button></div></header><main class="workspace"></main>'+nav();
let lastRenderKey='',lastContent='';
const scrollByPage=new Map();
function updateChrome(){
 const label=app.querySelector('.sync-status'),message=syncLabel();
 if(label.textContent!==message)label.textContent=message;
 label.classList.toggle('warn',!!syncError||!navigator.onLine);
 app.querySelector('[data-action=refresh]').disabled=syncing;
 const count=unreadCount(),badge=app.querySelector('.notification-count');
 badge.hidden=!count;
 if(count)badge.textContent=Math.min(count,99);
 for(const button of app.querySelectorAll('.nav [data-view]')){
  const active=button.dataset.view===(view==='job'?'jobs':view==='map'?'more':view);
  button.classList.toggle('active',active);
  if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
 }
}
function render(){
 if(!box)return;
 if(!box.usingLocal&&!box.email){
  if(app.querySelector('.welcome'))return;
  app.classList.remove('app-shell');lastRenderKey='';lastContent='';
  app.innerHTML='<main class="welcome"><img src="./assets/logo.png" alt="Brunacci Concreting"><h1>Brunacci Concreting</h1><div class="card"><button class="full" data-action="login">Connect backup</button><button class="ghost full" style="margin-top:12px" data-action="start-local">Use on this phone</button></div></main>';
  return;
 }
 if(!app.classList.contains('app-shell')){
  app.classList.add('app-shell');app.innerHTML=chrome();
  const image=app.querySelector('.brand img');
  image.onerror=()=>{image.style.display='none';image.parentElement.append('Brunacci Concreting');};
 }
 updateChrome();
 if(view==='calendar'&&(monthAnimating||swipe?.axis==='x')){pendingRender=true;return;}
 const key=view==='job'?[view,jobId,jobTab].join(':'):view;
 const pages={calendar:calendarPage,jobs:jobsPage,crew:crewPage,gallery:galleryPage,job:jobPage,more:morePage,map:mapPage,notifications:notificationsPage};
 const conflicts=box.conflicts.length?'<div class="notice"><button class="secondary" data-action="conflicts">'+box.conflicts.length+' conflicting edit(s) · Review</button></div>':'';
 const content=conflicts+(pages[view]||jobsPage)();
 if(key===lastRenderKey&&content===lastContent)return;
 const workspace=app.querySelector('.workspace'),sameView=key===lastRenderKey;
 if(lastRenderKey&&!lastRenderKey.startsWith('job:'))scrollByPage.set(lastRenderKey,workspace.scrollTop);
 const scroll=sameView?workspace.scrollTop:scrollByPage.get(key)||0;
 const search=sameView&&document.activeElement?.id==='job-search'?document.activeElement:null;
 const selection=search?[search.selectionStart,search.selectionEnd,search.selectionDirection]:null;
 if(view!=='map'&&mapObject){mapObject.remove();mapObject=null;}
 lastRenderKey=key;lastContent=content;
 thumbnailObserver?.disconnect();
 workspace.innerHTML=content;
 workspace.scrollTop=scroll;
 if(search){const input=$('#job-search');input.focus({preventScroll:true});input.setSelectionRange(...selection);}
 if(view==='gallery'||view==='job'&&['photos','invoices'].includes(jobTab))loadThumbnails();
 if(view==='map'){setTimeout(makeMap,0);if(!resolveAddresses.running)void resolveAddresses();}
}
function calendarWaiting(){
 if(!githubCalendar())return 0;
 const result=inviteIndex(),now=new Date().toISOString();let waiting=0;
 for(const e of live(box.state,'events')){
  const job=box.state.jobs[e.jobId];if(!job||job.deleted||jobStatus(job.status)==='cancelled')continue;
  try{if(localUTC(e.end)<now)continue;}catch{continue;}
  for(const id of new Set(e.contractorIds||[])){
   const person=box.state.contractors[id];if(!person||person.deleted||!person.email)continue;
   const sent=result.get(e.id+':'+id);
   if(!sent||invitationStatus(sent,e,job)!==sent.status||sent.status==='cancelled'||String(sent.personEmail||'').toLowerCase()!==person.email.toLowerCase()){waiting++;continue;}
   if(!sent||!['sent','self','failed','uncertain'].includes(sent.delivery))waiting++;
  }
 }
 return waiting;
}
function calendarQueueLabel(){const n=calendarWaiting();return n?n+' contractor assignment'+(n===1?'':'s')+' waiting for the Gmail delivery run. GitHub runs periodically, even with the app closed.':'';}
function unreadCount(){return (box.notifications||[]).filter(n=>!n.read).length;}
function collectNotifications(b){
 b.responseSeen||={};b.notifications||=[];
 for(const i of invitationRecords(b)){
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
function invitationRecords(data){
 const reported=data.calendarStatus?.invitations||[];
 const ids=new Set(reported.map(invitation=>invitation.id));
 const pairs=new Set(reported.map(invitation=>invitation.eventId+':'+invitation.contractorId));
 const saved=live(data.state,'invitations').filter(invitation=>!ids.has(invitation.id)&&!pairs.has(invitation.eventId+':'+invitation.contractorId));
 return [...saved,...reported];
}
function inviteIndex(){
 const index=new Map();
 for(const invitation of invitationRecords(box)){
  const key=invitation.eventId+':'+invitation.contractorId;
  const previous=index.get(key);
  if(previous&&invitation.status==='cancelled'&&previous.status!=='cancelled')continue;
  if(!previous||previous.status==='cancelled'||String(invitation.createdAt||'')>=String(previous.createdAt||''))index.set(key,invitation);
 }
 return index;
}
function eventCard(event,invites){
 const job=box.state.jobs[event.jobId];
 const crew=[...new Set(event.contractorIds||[])].map(id=>box.state.contractors[id]).filter(person=>person&&!person.deleted);
 const confirmed=crew.filter(person=>{
  const invite=invites.get(event.id+':'+person.id);
  return invite&&(!invite.personEmail||invite.personEmail.toLowerCase()===person.email?.toLowerCase())&&invitationStatus(invite,event,job)==='confirmed';
 }).length;
 const type=WORK_OPTIONS.find(([value])=>value===event.type)?.[1]||'Work';
 const start=event.start.slice(11),end=event.end.slice(11);
 const date=event.start.slice(0,10)===event.end.slice(0,10)?'':dateLabel(event.start.slice(0,10))+' ';
 const finish=event.start.slice(0,10)===event.end.slice(0,10)?end:dateLabel(event.end.slice(0,10))+' '+end;
 return '<article class="card event-row '+esc(event.type)+'"><div class="row between"><div><p class="event-time">'+esc(date+start+'–'+finish+' · '+type)+'</p><h3><button class="event-job" data-action="open-job" data-id="'+event.jobId+'">'+esc(job?.title||'Job')+'</button></h3></div><button class="ghost" data-action="edit-event" data-id="'+event.id+'">Edit day</button></div>'+(job?.address?'<p class="muted">'+esc(job.address)+'</p>':'')+'<div class="row">'+crew.map(person=>'<span class="badge">'+esc(person.name)+'</span>').join('')+(crew.length?'<button class="crew-status" data-action="requests" data-id="'+event.id+'">'+confirmed+'/'+crew.length+' confirmed</button>':'')+'</div></article>';
}
function dayButtons(data,index,current){
 return data.days.map(day=>{
  const events=index.get(day.key),active=selectedDays.has(day.key);
  return '<button class="day '+(day.key.slice(0,7)!==data.month?'dim ':'')+(day.key===current?'today ':'')+(active?'selected':'')+'" data-day="'+day.key+'" aria-pressed="'+active+'" aria-label="'+esc(day.label+(events.length?', '+events.length+(events.length===1?' job':' jobs'):''))+'"><span class="dayno">'+day.number+'</span>'+events.slice(0,2).map(event=>{
   const title=box.state.jobs[event.jobId].title;
   return '<span class="cal-event '+esc(event.type)+'" title="'+esc(title)+'">'+esc(title)+'</span>';
  }).join('')+(events.length>2?'<small>+'+(events.length-2)+'</small>':'')+'</button>';
 }).join('');
}
function changeMonth(delta,gesture=null){
 if(monthAnimating)return;
 const previous=$('.calendar .days');
 const offset=gesture?.offset||0;
 month=calendarMonth(month,delta).month;
 selected=month===today().slice(0,7)?today():month+'-01';
 render();
 const current=$('.calendar .days'),stage=current?.parentElement;
 if(!previous||!current?.animate||current===previous)return;
 monthAnimating=true;
 previous.className='month-neighbor month-outgoing';
 previous.setAttribute('aria-hidden','true');previous.inert=true;
 previous.style.transform='';
 stage.append(previous);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const width=current.getBoundingClientRect().width;
 const options={duration:reduced?100:210,easing:'cubic-bezier(.2,.75,.3,1)',fill:'both'};
 const outgoing=previous.animate(reduced?[{opacity:1},{opacity:0}]:[{transform:'translateX('+offset+'px)'},{transform:'translateX('+(-delta*width)+'px)'}],options);
 const incoming=current.animate(reduced?[{opacity:0},{opacity:1}]:[{transform:'translateX('+(delta*width+offset)+'px)'},{transform:'translateX(0)'}],options);
 Promise.allSettled([outgoing.finished,incoming.finished]).then(()=>{
  previous.remove();incoming.cancel();monthAnimating=false;suppressDayClickUntil=0;
  if(pendingRender){pendingRender=false;render();}
 });
}
function calendarPage(){
 const data=calendarMonth(month),previewDays=selectedDays.size?[...selectedDays].sort():[selected];
 const index=scheduleIndex(box.state,[...data.days.map(day=>day.key),...previewDays]);
 const invites=inviteIndex();
 const preview=previewDays.map(day=>{
  const events=index.get(day);
  return '<section class="schedule-list"><div class="row between"><h2>'+esc(dateLabel(day))+'</h2><button class="ghost" data-action="new-event" data-date="'+day+'">+ Day</button></div>'+events.map(event=>eventCard(event,invites)).join('')+(events.length?'':'<p class="muted">No jobs scheduled</p>')+'</section>';
 }).join('');
 const planning=box.state.jobs[planningJobId];
 return header('Calendar',planning?esc(planning.title):'',selectedDays.size||planning?'cancel-selection':'',selectedDays.size?'Clear':'Done')+
  '<div class="toolbar calendar-toolbar"><button class="ghost month-arrow" data-action="prev-month" aria-label="Previous month">‹</button><h2>'+monthLabel.format(data.first)+'</h2><button class="ghost month-arrow" data-action="next-month" aria-label="Next month">›</button><button class="secondary" data-action="today">Today</button></div>'+
  '<div class="calendar"><div class="weekdays">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>'<span>'+day+'</span>').join('')+'</div><div class="month-stage"><div class="days">'+dayButtons(data,index,today())+'</div></div></div>'+
  '<div class="selection-bar"><b>'+(selectedDays.size?selectedDays.size+' '+(selectedDays.size===1?'day':'days')+' selected':'Tap days to select')+'</b><button data-action="plan-days" '+(!selectedDays.size?'disabled':'')+' aria-label="Continue">Assign days</button></div>'+preview;
}
function dayPlanner(dates=[selected]){
 dates=[...dates].sort();const jobs=live(box.state,'jobs').filter(j=>activeJob(j)||view==='job'&&j.id===jobId&&jobStatus(j.status)!=='cancelled').sort((a,b)=>a.title.localeCompare(b.title));
 dialog(dates.length===1?dateLabel(dates[0]):'Plan '+dates.length+' days','<form>'+selectField('Job','planJob',!jobs.length?'new':jobs.find(j=>j.id===(view==='job'?jobId:planningJobId))?.id||jobs[0].id,[['new','+ New job'],...jobs.map(j=>[j.id,j.title])])+'<div id="plan-new-job">'+field('Job name','title','','text','maxlength="180"')+field('Address','address','','text','autocomplete="off"')+'<div id="address-results"></div></div><div class="day-plan-list">'+dates.map((date,i)=>'<div class="plan-day"><b>'+esc(dateLabel(date))+'</b>'+selectField('Work','type-'+i,i===dates.length-1&&dates.length>1?'pour':'prep',WORK_OPTIONS)+'</div>').join('')+'</div><div class="grid2 form-grid"><div>'+field('Start','startTime','07:00','time','required')+'</div><div>'+field('Finish','endTime','15:00','time','required')+'</div></div><label>Contractors · all selected days</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',false,c.id)).join('')+formEnd('Save days'));
 const choice=modal.querySelector('[name=planJob]'),newJob=$('#plan-new-job');const toggle=()=>{newJob.hidden=choice.value!=='new';modal.querySelector('[name=title]').required=choice.value==='new';};choice.onchange=toggle;toggle();
 const address=attachAddress(modal.querySelector('[name=address]'));
 onForm(async data=>{
  let job=data.get('planJob'),newRecord;
  if(job==='new'){newRecord={id:uid(),title:data.get('title').trim(),address:data.get('address').trim(),status:'planned',waste:10,...await address.resolve()};job=newRecord.id;}
  const records=dates.map((date,i)=>({id:uid(),jobId:job,type:data.get('type-'+i),start:date+'T'+data.get('startTime'),end:date+'T'+data.get('endTime'),contractorIds:data.getAll('contractorIds')}));
  if(newRecord)validate('jobs',newRecord);for(const r of records)validate('events',r);
  await updateBox(b=>{
    if(!newRecord&&(!b.state.jobs[job]||b.state.jobs[job].deleted||jobStatus(b.state.jobs[job].status)==='cancelled'))throw Error('Choose an active job.');
    const existing=live(b.state,'events');
    if(records.some(record=>existing.some(event=>event.jobId===job&&event.type===record.type&&event.start===record.start&&event.end===record.end)))throw Error('That job already has a matching day. Edit the existing day to change its crew.');
    for(const [kind,r] of [...(newRecord?[['jobs',newRecord]]:[]),...records.map(r=>['events',r])]){r.version=0;r.updatedAt=new Date().toISOString();b.pending=queueChange(b.pending,kind,r,null);b.state[kind][r.id]=r;}});
  planningJobId=null;selectedDays.clear();selected=dates[0];
   if(view!=='job'){month=selected.slice(0,7);view='calendar';}
   render();void sync();if(newRecord?.addressPending)void resolveAddresses();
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
function jobsList(){
 const query=filter.trim().toLowerCase();
 const jobs=live(box.state,'jobs').filter(job=>{
  const matchesStatus=statusFilter==='all'||(statusFilter==='active'?activeJob(job):jobStatus(job.status)===statusFilter);
  return matchesStatus&&[job.title,job.address,job.customer].join(' ').toLowerCase().includes(query);
 }).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 if(!jobs.length)return query||statusFilter!=='active'?empty('No matching jobs'):empty('No active jobs','new-job','+ Job');
 return jobs.map(job=>'<article class="card clickable" data-action="open-job" data-id="'+job.id+'"><div class="row between"><h3><button class="event-job" type="button">'+esc(job.title)+'</button></h3><div class="row">'+truckBadge(job)+'<span class="badge '+jobStatus(job.status)+'">'+statusLabel(job)+'</span></div></div>'+(job.address?'<p class="muted">'+esc(job.address)+'</p>':'')+'<div class="row"><span>'+esc(job.area||0)+' m²</span><span class="muted">·</span><span>'+esc(job.volume||estimateVolume(job.area||0,job.depth||0,job.waste??10))+' m³ est.</span></div></article>').join('');
}
function jobsPage(){
 return header('Jobs','', 'new-job','+ Job')+'<div class="toolbar job-filters"><input id="job-search" type="search" aria-label="Search jobs" placeholder="Search jobs" value="'+esc(filter)+'">'+
  '<select id="job-filter" aria-label="Filter status">'+[['active','Active'],...STATUS_OPTIONS,['all','All jobs']].map(([value,label])=>'<option value="'+value+'" '+(statusFilter===value?'selected':'')+'>'+label+'</option>').join('')+'</select></div><div id="job-list">'+jobsList()+'</div>';
}
function crewPage(){const crew=live(box.state,'contractors').sort((a,b)=>a.name.localeCompare(b.name));return header('Contractors','', 'new-contractor','+ Person')+(crew.length?crew.map(c=>'<article class="card"><div class="row between"><div><h3>'+esc(c.name)+'</h3><span class="muted">'+esc(c.trade||'')+'</span></div><button class="ghost" data-action="edit-contractor" data-id="'+c.id+'">Edit</button></div><div class="actions">'+(c.phone?'<a class="button secondary" href="tel:'+esc(c.phone.replace(/[^\d+]/g,''))+'">Call</a>':'')+(c.email?'<a class="button ghost" href="mailto:'+esc(c.email)+'">Email</a>':'')+'</div></article>').join(''):empty('No contractors yet','new-contractor','+ Person'));}

function expenseRows(items){return items.map(e=>'<article class="expense-item"><div><b>'+esc(e.title)+'</b><small>'+esc(e.category)+' · '+esc(e.date)+'</small></div><div class="expense-amount"><b>'+money(e.amount)+'</b>'+(e.automatic?'<small>Automatic</small>':'<button class="ghost" data-action="edit-expense" data-id="'+e.id+'">Edit</button>')+'</div></article>').join('');}
function expenseSummary(costs){return '<div class="cost-summary"><div><span>Quote</span><button class="text-button" data-action="edit-quote">'+(costs.quote===null?'Add quote':money(costs.quote))+'</button></div><div><span>Expenses</span><b>'+money(costs.total)+'</b></div><div class="surplus '+(costs.surplus<0?'negative':'')+'"><span>Surplus</span><b>'+(costs.surplus===null?'—':money(costs.surplus))+'</b></div></div>';}
function expenseBreakdown(){const costs=jobCosts(box.state,jobId);dialog('Expense breakdown',expenseSummary(costs)+'<div class="expense-list">'+expenseRows(costs.items)+'</div><div class="actions"><button data-action="new-expense">+ Expense</button></div>');}
function listQuoteFiles(job){
 return live(box.state,'files').filter(file=>file.jobId===job&&file.category==='quote')
  .map(file=>'<button type="button" class="ghost" data-action="view-file" data-id="'+file.id+'">'+esc(file.name)+'</button>').join('');
}
function quoteForm(){
 const job=box.state.jobs[jobId];
 dialog('Quote','<form>'+field('Total quote · $','quotePrice',job.quotePrice,'number','min="0" step="0.01" placeholder="Not quoted yet"')+
  '<div class="actions"><button type="button" class="secondary" data-action="upload-quote">Upload quote file</button></div><div id="quote-files">'+listQuoteFiles(job.id)+'</div>'+formEnd('Save quote'));
 onForm(data=>save('jobs',{...box.state.jobs[job.id],quotePrice:data.get('quotePrice')}));
}
function jobPage(){
 const j=box.state.jobs[jobId];if(!j||j.deleted)return empty('Job not found');
 const events=live(box.state,'events').filter(e=>e.jobId===j.id).sort((a,b)=>a.start.localeCompare(b.start)),costs=jobCosts(box.state,j.id),files=live(box.state,'files').filter(f=>f.jobId===j.id),photos=files.filter(f=>f.category==='photo'),invoices=files.filter(f=>f.category==='invoice');
 let content='';
 if(jobTab==='details')content='<div class="job-money"><button data-action="edit-quote"><small>Quote</small><b>'+(costs.quote===null?'Add quote':money(costs.quote))+'</b></button><button data-action="expense-breakdown"><small>Expenses</small><b>'+money(costs.total)+'</b></button><button data-action="expense-breakdown" class="'+(costs.surplus<0?'negative':'')+'"><small>Surplus</small><b>'+(costs.surplus===null?'—':money(costs.surplus))+'</b></button></div><div class="job-quick-actions"><button class="secondary" data-action="book-job-days">+ Days</button><button class="secondary" data-action="new-expense">+ Expense</button><button class="secondary" data-action="add-file" data-category="photo">+ Photo</button><button class="secondary" data-action="add-file" data-category="invoice">+ Invoice</button></div><div class="card compact-concrete row between"><div><small>Concrete'+(j.concreteBooked?' · booked':'')+'</small><b>'+esc(j.concreteBooked?j.supplier||'Delivery booked':'Not booked')+'</b>'+(j.concreteBooked?'<small>'+esc(j.bookedTime?.replace('T',' ')||'Time TBC')+' · '+esc(j.bookedVolume||0)+' m³'+(j.truckCount?' · '+esc(j.truckCount)+(Number(j.truckCount)===1?' truck':' trucks'):'')+'</small>':'')+'</div><button class="'+(j.concreteBooked?'secondary':'')+'" data-action="book-concrete">'+(j.concreteBooked?'Edit booking':'Book concrete')+'</button></div><div class="card job-overview"><div class="row between"><span>'+esc(statusLabel(j))+'</span><small>'+esc(j.area||0)+' m² · '+esc(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' m³ est.</small></div>'+(j.customer?'<p class="customer-line">'+esc(j.customer)+(j.phone?' · <a href="tel:'+esc(j.phone.replace(/[^\d+]/g,''))+'">'+esc(j.phone)+'</a>':'')+'</p>':'')+(j.notes?'<p class="job-note">'+esc(j.notes)+'</p>':'')+'<div class="job-links">'+(j.address?'<a class="button ghost" target="_blank" rel="noopener" href="https://maps.apple.com/?q='+encodeURIComponent(j.address)+'">Directions</a><button class="ghost" data-action="job-on-map">Map</button>':'')+'<button class="ghost" data-tab="bookings">'+events.length+' '+(events.length===1?'day':'days')+'</button><button class="ghost" data-tab="photos">'+photos.length+' '+(photos.length===1?'photo':'photos')+'</button><button class="ghost" data-tab="invoices">'+invoices.length+' '+(invoices.length===1?'invoice':'invoices')+'</button></div></div>';
 if(jobTab==='bookings'){
  const invites=inviteIndex();
  content='<div class="toolbar"><button data-action="new-event">+ Day</button><button class="secondary" data-action="book-job-days">Select on calendar</button>'+(events.length>1?'<button class="ghost" data-action="bulk-days">Edit multiple days</button>':'')+'</div>'+events.map(event=>eventCard(event,invites)).join('')+(events.length?'':'<p class="muted">No days planned.</p>');
 }
 if(['photos','invoices'].includes(jobTab)){const category=jobTab==='photos'?'photo':'invoice',folder=category==='photo'?photos:invoices;content='<div class="toolbar"><button data-action="add-file" data-category="'+category+'">'+(category==='photo'?'+ Photos':'+ Invoice / receipt')+'</button>'+(category==='invoice'?'<button class="secondary" data-action="scan-invoice">Scan invoice</button>':'')+'<button class="ghost" data-action="cache-files" data-category="'+category+'">Download for offline</button></div><p class="photo-backup-status muted">'+(folder.some(f=>box.uploads[f.id]||box.pending['files:'+f.id])?'Files waiting to back up'+(!navigator.onLine?' · offline':''):box.github?'Files synced to private backup':'Connect backup to protect these files')+'</p>'+photosGrid(folder);}
 if(jobTab==='expenses')content='<div class="card">'+expenseSummary(costs)+'<button data-action="new-expense">+ Expense</button></div><div class="card">'+expenseRows(costs.items)+'</div>';
 return '<div class="job-back"><button class="ghost" data-view="'+jobReturnView+'">‹ '+(TABS[jobReturnView]||'Back')+'</button></div><div class="job-title">'+header(esc(j.title),esc(j.address||''),'edit-job-current','Edit')+truckBadge(j)+'</div><div class="subnav">'+[['details','Overview'],['bookings','Days'],['photos','Photos'],['invoices','Invoices'],['expenses','Expenses']].map(([tab,label])=>'<button class="'+(jobTab===tab?'active':'')+'" data-tab="'+tab+'" aria-pressed="'+(jobTab===tab)+'">'+label+'</button>').join('')+'</div>'+content;
}
function visibleFiles(){return live(box.state,'files').filter(f=>view==='job'?f.jobId===jobId&&(jobTab==='invoices'?f.category==='invoice':f.category==='photo'):f.category===galleryCategory&&(!galleryFilter||f.jobId===galleryFilter));}
function photoTitle(f){return box.state.jobs[f.jobId]?.title||'Unassigned job';}
function photosGrid(files){
 const photos=files.filter(f=>f.category==='photo'),selecting=photoSelection!==null;
 const tools=photos.length?'<div class="toolbar photo-tools">'+(selecting?'<button class="ghost" data-action="photo-select-all">Select all</button><button class="ghost" data-action="photo-cancel">Cancel</button><button data-action="photo-export" '+(!photoSelection.size?'disabled':'')+'>Export '+photoSelection.size+'</button>':'<button class="secondary" data-action="photo-select">Select photos</button><button class="ghost" data-action="photo-export-all">Export all photos</button>')+'</div>':'';
 return tools+(files.length?'<div class="photo-grid">'+files.map(f=>{const chosen=selecting&&photoSelection.has(f.id),pick=selecting&&f.category==='photo';return '<article class="photo '+(chosen?'photo-selected':'')+'" data-action="'+(pick?'photo-toggle':'view-file')+'" data-id="'+f.id+'">'+(f.type.startsWith('image/')?'<img data-file="'+f.id+'" decoding="async" alt="'+esc(f.name)+'">':'<div class="file-placeholder">PDF</div>')+(pick?'<span class="photo-tick">'+(chosen?'✓':'○')+'</span>':'')+'<div class="caption"><b>'+esc(photoTitle(f))+'</b><br>'+esc(f.name)+'<br><small>'+esc(f.category==='photo'?'Photo':'Invoice / receipt')+(box.uploads[f.id]?' · Upload pending':'')+'</small></div></article>';}).join('')+'</div>':'<p class="muted">No files.</p>');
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
function mapJobs(){return live(box.state,'jobs').filter(activeJob);}
function mapPage(){const jobs=mapJobs(),located=jobs.filter(jobPoint);return header('Job map',located.length+' of '+jobs.length+' jobs located','resolve-pins','Refresh pins')+(!navigator.onLine?'<div class="notice">Map tiles need internet. Saved job locations are kept on this phone.</div>':'')+'<div id="job-map" class="map job-map" aria-label="Job locations"></div><div class="map-job-list">'+jobs.map(j=>'<article class="card row between"><div><h3>'+esc(j.title)+'</h3><small>'+esc(j.address||'No address')+'</small>'+(!jobPoint(j)?'<p class="pin-missing">Address needs a suburb or pin</p>':'')+'</div><div class="actions"><button class="secondary" data-action="open-job" data-id="'+j.id+'">Job</button><button class="ghost" data-action="locate-job" data-id="'+j.id+'">'+(jobPoint(j)?'Locate':'Set pin')+'</button></div></article>').join('')+'</div>';}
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
 const bounds=[],markers=new Map();for(const j of mapJobs()){
  const point=jobPoint(j);if(!point)continue;bounds.push(point);
  const popup=document.createElement('div'),title=document.createElement('strong'),address=document.createElement('p'),button=document.createElement('button');
  title.textContent=j.title;address.textContent=j.address||'';button.textContent='Open job';button.onclick=()=>openJob(j.id);popup.append(title,address,button);const gallery=document.createElement('div');gallery.className='pin-photos';for(const f of live(box.state,'files').filter(f=>f.jobId===j.id&&f.category==='photo')){const img=document.createElement('img');img.alt=f.name;gallery.append(img);img.dataset.photoId=f.id;img.loading='lazy';img.decoding='async';}popup.append(gallery);
  const marker=L.marker(point,{icon:L.divIcon({className:'job-pin',html:'<span></span>',iconSize:[34,42],iconAnchor:[17,42],popupAnchor:[0,-42]})}).addTo(map).bindPopup(popup);markers.set(j.id,marker);marker.on('popupopen',()=>{for(const img of gallery.querySelectorAll('[data-photo-id]')){const id=img.dataset.photoId;delete img.dataset.photoId;photoURL(id).then(url=>img.src=url).catch(()=>img.remove());}});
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
 const job=box.state.jobs[id]||{id:uid(),title:'',status:'planned',waste:10};
 const metric=(label,name,value)=>'<div>'+field(label,name,value,'number','min="0" step="0.01"')+'</div>';
 const status=jobStatus(job.status);
 dialog(id?'Edit job':'New job','<form class="job-form">'+
  field('Job name','title',job.title,'text','required maxlength="180"')+
  field('Address','address',job.address,'text','autocomplete="off" placeholder="Street address and suburb"')+'<div id="address-results"></div>'+
  '<div class="grid2 form-grid"><div>'+selectField('Status','status',status,STATUS_OPTIONS)+'</div>'+metric('Quote price · $','quotePrice',job.quotePrice)+'</div>'+
  '<div class="grid2 form-grid">'+metric('Area · m²','area',job.area)+metric('Thickness · mm','depth',job.depth)+'</div><p id="estimate" class="estimate-strip"></p>'+
  '<details><summary>Adjust concrete estimate</summary><div class="grid2 form-grid">'+metric('Allowance · %','waste',job.waste??10)+metric('Volume override · m³','volume',job.volume)+'</div></details>'+
  '<details '+(job.customer||job.phone?'open':'')+'><summary>Customer details</summary><div class="grid2 form-grid"><div>'+field('Customer','customer',job.customer)+'</div><div>'+field('Phone','phone',job.phone,'tel')+'</div></div></details>'+
  area('Notes','notes',job.notes)+formEnd('Save job')+
  (id?'<details class="job-danger-actions"><summary>Manage job</summary><div class="actions">'+(status!=='cancelled'?'<button type="button" class="ghost" data-action="cancel-job" data-id="'+job.id+'">Cancel job</button>':'')+'<button type="button" class="danger" data-action="delete-job" data-id="'+job.id+'">Delete job</button></div></details>':''));
 const form=modal.querySelector('form'),fields=form.elements;
 const address=attachAddress(fields.address,job);
 const update=()=>{
  const estimate=$('#estimate');
  if(fields.area.validity.valid&&fields.depth.validity.valid&&fields.waste.validity.valid){
   const calculated=estimateVolume(fields.area.value,fields.depth.value,fields.waste.value||10);
   estimate.textContent='Concrete estimate · '+(fields.volume.value||calculated)+' m³';
  }else estimate.textContent='Enter valid measurements to estimate concrete.';
 };
 form.addEventListener('input',update);update();
 onForm(async data=>{
  const current=box.state.jobs[job.id]||job;
  const next={...current,...Object.fromEntries(data),title:data.get('title').trim(),...await address.resolve()};
  if(next.status==='cancelled'&&jobStatus(current.status)!=='cancelled'){
   if(!await removeJob(next,false))return false;
  }else await save('jobs',next);
  openJob(job.id);
 });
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
 dialog(id?'Edit day':'New day','<form>'+selectField('Job','jobId',e.jobId,live(box.state,'jobs').filter(j=>jobStatus(j.status)!=='cancelled').map(j=>[j.id,j.title]))+selectField('Work','type',e.type,[...WORK_OPTIONS,['other','Other']])+field('Start · Sydney time','start',e.start,'datetime-local','required')+field('Finish · Sydney time','end',e.end,'datetime-local','required')+'<label>Contractors</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',(e.contractorIds||[]).includes(c.id),c.id)).join('')+(live(box.state,'contractors').length?'':'<p class="muted">Add people under Contractors.</p>')+formEnd('Save day')+(id?'<div class="actions"><button class="danger" data-action="cancel-event" data-id="'+id+'">Cancel day</button></div>':''));
 onForm(data=>save('events',{...e,...Object.fromEntries(data),contractorIds:data.getAll('contractorIds')}));
}
function bulkDays(){
 const target=jobId,events=live(box.state,'events').filter(event=>event.jobId===target).sort((a,b)=>a.start.localeCompare(b.start));
 dialog('Edit scheduled days','<form>'+
  events.map(event=>check(dateLabel(event.start.slice(0,10))+' · '+(WORK_OPTIONS.find(([value])=>value===event.type)?.[1]||'Work'),'eventIds',false,event.id)).join('')+
  selectField('Change','operation','move',[['move','Move dates'],['type','Change work type'],['crew','Change contractors'],['cancel','Cancel days']])+
  '<section data-bulk="move">'+field('Move by days','offset','1','number','step="1" required')+'<small>Enter a negative number to move earlier.</small></section>'+
  '<section data-bulk="type">'+selectField('Work type','workType','prep',WORK_OPTIONS)+'</section>'+
  '<section data-bulk="crew"><p>Select the crew for all checked days.</p>'+live(box.state,'contractors').map(person=>check(person.name,'contractorIds',false,person.id)).join('')+'</section>'+
  formEnd('Apply changes'));
 const form=modal.querySelector('form');
 const update=()=>{
  for(const section of form.querySelectorAll('[data-bulk]')){
   section.hidden=section.dataset.bulk!==form.elements.operation.value;
   for(const input of section.querySelectorAll('input,select'))input.disabled=section.hidden;
  }
 };
 form.elements.operation.onchange=update;update();
 onForm(async data=>{
  const ids=data.getAll('eventIds'),operation=data.get('operation'),offset=Number(data.get('offset'));
  if(!ids.length)throw Error('Select at least one day.');
  if(operation==='move'&&(!Number.isInteger(offset)||offset===0))throw Error('Enter a whole number of days to move.');
  if(operation==='cancel'&&!confirm('Cancel '+ids.length+(ids.length===1?' scheduled day?':' scheduled days?')))return false;
  const shift=value=>{
   const date=new Date(value.slice(0,10)+'T12:00:00Z');
   date.setUTCDate(date.getUTCDate()+offset);
   return date.toISOString().slice(0,10)+value.slice(10);
  };
  await updateBox(b=>{
   for(const id of ids){
    const previous=b.state.events[id];
    if(!previous||previous.deleted||previous.jobId!==target)throw Error('A selected day has changed. Reopen this list and try again.');
    const record={...previous,updatedAt:new Date().toISOString()};
    if(operation==='move'){record.start=shift(previous.start);record.end=shift(previous.end);}
    if(operation==='type')record.type=data.get('workType');
    if(operation==='crew')record.contractorIds=data.getAll('contractorIds');
    if(operation==='cancel')record.deleted=true;
    validate('events',record);
    b.pending=queueChange(b.pending,'events',record,previous);b.state.events[id]=record;
   }
  });
  render();void sync();
 });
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

function sync(){
 if(syncTask)return syncTask;
 if(!box?.github||!navigator.onLine)return Promise.resolve();
 syncTask=runSync(backup()).finally(()=>{syncTask=null;});
 return syncTask;
}
async function syncRecords(repository,readIfEmpty){
 const snapshot=structuredClone(box.pending);
 const changes=Object.values(snapshot).filter(change=>change.kind!=='files'||!box.uploads[change.id]||change.record.deleted).slice(0,150);
 if(!changes.length&&!readIfEmpty)return;
 const result=changes.length?await repository.sync(changes):{...await repository.readState(),accepted:[],conflicts:[]};
 await updateBox(b=>{
  const previousConflicts=b.conflicts;
  Object.assign(b,integrateSync(b.state,b.pending,snapshot,result));
  const processed=new Set(changes.map(change=>change.kind+':'+change.id));
  b.conflicts.push(...previousConflicts.filter(c=>!processed.has(c.kind+':'+c.id)&&b.pending[c.kind+':'+c.id]));
  b.lastSync=new Date().toISOString();
  collectNotifications(b);
 });
}
async function syncFiles(repository){
 for(const id of Object.keys(box.uploads)){
  const file=box.state.files[id];
  if(file&&!file.deleted){
   const blob=await read('blobs',id);
   if(!blob)throw Error('A queued file is missing. Restore it from a backup.');
   await repository.putFile(id,blob,file.category);
  }
  await updateBox(b=>{
   const old=b.state.files[id];
   if(old&&!old.deleted&&!old.storagePath){
    const record={...old,storagePath:(old.category==='invoice'?'invoices/':'photos/')+id};
    b.state.files[id]=record;b.pending=queueChange(b.pending,'files',record,old);
   }
   delete b.uploads[id];
  });
 }
}
async function syncCalendar(repository){
 const result=await readCalendarStatus(repository);
 await updateBox(b=>{
  // A setup-only result can lack invitations that the last delivery run reported.
  if(result.setup&&b.calendarStatus?.invitations?.length&&!result.invitations.length)result.invitations=b.calendarStatus.invitations;
  b.calendarStatus=result;
  if(b.gmailSetupPending&&result.setup?.id===b.gmailSetupPending.id&&result.setup.state==='connected'){
   const old=b.state.settings.main,record={...DEFAULT_SETTINGS,...old,id:'main',calendarMode:'github'};
   b.state.settings.main=record;b.pending=queueChange(b.pending,'settings',record,old);
   delete b.gmailSetupPending;
  }
  collectNotifications(b);
 });
 calendarError=githubCalendar()?(result.issue||(result.invitations.some(i=>['uncertain','failed'].includes(i.delivery))?'Some emails need attention. Review their delivery status.':'')):'';
}
async function runSync(repository){
 syncing=true;syncError='';render();
 try{
  await syncRecords(repository,true);
  if(Object.keys(box.uploads).length){
   await syncFiles(repository);
   if(!box.conflicts.length)await syncRecords(repository,false);
  }
 }catch(error){syncError=error.status===401?'Reconnect backup to resume syncing.':error.message;}
 try{
  if(githubCalendar()||box.gmailSetupPending||live(box.state,'feeds').some(feed=>feed.shareToken))await syncCalendar(repository);
 }catch(error){if(githubCalendar()||box.gmailSetupPending)calendarError=error.message;}
 finally{
  syncing=false;render();
  if(box.github&&!syncError&&!box.conflicts.length&&Object.keys(box.pending).length)setTimeout(sync,400);
 }
}
const feedURL=feed=>new URL('calendars/'+feed.shareToken+'.ics',location.href.split('#')[0]).href;

function loginForm(){
 dialog('Connect backup','<form><p class="muted">'+BACKUP_REPOSITORY+'</p>'+field('Access key','token','','password','required autocomplete="off" autocapitalize="none" spellcheck="false"')+formEnd('Connect'));
 onForm(async data=>{
  const config={repository:BACKUP_REPOSITORY,token:data.get('token').trim()},store=new GitHubBackup(config),result=await store.connect();config.branch=result.branch;
  const cloud=await store.readState();
  await updateBox(b=>{b.pending=queueMissingRecords(b.state,b.pending,cloud.state);for(const f of live(b.state,'files'))if(!cloud.state.files[f.id])b.uploads[f.id]=true;b.github=config;b.email=result.account;b.usingLocal=true;b.backupPrompted=true;});
  await sync();if(syncError)throw Error(syncError);
 });
}
async function fileBlob(id){
 let blob=await read('blobs',id);
 if(!blob&&navigator.onLine&&box.github){blob=await backup().getFile(id,box.state.files[id]?.type,box.state.files[id]?.storagePath);await write('blobs',id,blob);}
 if(!blob)throw Error('This file has not been saved on this phone.');
 return blob;
}
const pendingFiles=new Map();
let thumbnailObserver;
function photoURL(id){
 if(photoURLs.has(id))return Promise.resolve(photoURLs.get(id));
 if(pendingFiles.has(id))return pendingFiles.get(id);
 const load=fileBlob(id).then(blob=>{
  const url=URL.createObjectURL(blob);photoURLs.set(id,url);return url;
 }).finally(()=>pendingFiles.delete(id));
 pendingFiles.set(id,load);
 return load;
}
function loadThumbnails(){
 thumbnailObserver?.disconnect();
 const images=app.querySelectorAll('img[data-file]');
 const load=async image=>{
  try{
   const src=await photoURL(image.dataset.file);
   if(image.isConnected){image.src=src;image.style.objectFit='';}
  }catch{if(image.isConnected){image.alt='Photo unavailable';image.style.objectFit='contain';}}
 };
 if(!('IntersectionObserver' in window)){for(const image of images)void load(image);return;}
 thumbnailObserver=new IntersectionObserver((entries,observer)=>{
  for(const {isIntersecting,target} of entries){
   if(isIntersecting){observer.unobserve(target);void load(target);}
  }
 },{root:app.querySelector('.workspace'),rootMargin:'160px'});
 for(const image of images)thumbnailObserver.observe(image);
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
function chooseFiles(category,scan=false){
 const targetJob=jobId,input=document.createElement('input');
 input.type='file';input.accept=scan||category==='photo'?'image/*':'image/*,application/pdf';input.multiple=!scan;
 if(scan)input.setAttribute('capture','environment');
 input.hidden=true;document.body.append(input);input.addEventListener('cancel',()=>input.remove());
 input.onchange=async()=>{
  fileOperations++;
  const records=[],errors=[];
  try{
   for(const original of input.files){
    try{records.push(await prepareAttachment(original,category,targetJob));}catch(error){errors.push(error.message);}
   }
   if(records.length){
    await updateBox(b=>{
     if(!b.state.jobs[targetJob]||b.state.jobs[targetJob].deleted)throw Error('This job was deleted.');
     for(const record of records)queueFile(b,record);
    });
    render();
    if(category==='quote'&&jobId===targetJob&&$('#quote-files'))$('#quote-files').innerHTML=listQuoteFiles(targetJob);
    void sync();
   }
   if(records.length||errors.length)toast([records.length?records.length+(records.length===1?' file saved.':' files saved.'):'',errors[0]].filter(Boolean).join(' '));
  }catch(error){toast(error.message);}
  finally{fileOperations--;input.remove();}
 };
 input.click();
}
async function requests(id){
 const e=box.state.events[id];if(!e)return;
 const crew=(e.contractorIds||[]).map(x=>box.state.contractors[x]).filter(c=>c&&!c.deleted);
 const invites=inviteIndex();
 dialog('Work requests',(githubCalendar()?'<p class="muted">Invitations send automatically for assigned days.</p>':'<button data-action="calendar-service-setup">Set up Gmail</button>')+(crew.length?crew.map(c=>{
  const i=invites.get(e.id+':'+c.id);
  const status=i?invitationStatus(i,e,box.state.jobs[e.jobId]):'pending';
  return '<div class="card"><h3>'+esc(c.name)+'</h3><span class="badge '+status+'">'+esc(!c.email?'Email needed':!i?(githubCalendar()?'Waiting for Gmail':'Not requested'):status.replaceAll('-',' '))+'</span>'+(i&&!i.autoConfirmed?'<small class="muted">Email: '+esc(i.delivery||'queued')+'</small>':'')+'</div>';
 }).join(''):'<p>Add contractors to this day first.</p>'));
}

let gmailSetupBusy=false,calendarActionClient=null;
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
   await finishGmailSetup(id,client,show);calendarActionClient=client;toast('Gmail connected. Invitations are automatic.');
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
function feeds(){
 const existing=live(box.state,'feeds').filter(feed=>feed.shareToken);
 const canPublish=!!box.github&&(githubCalendar()||!!box.calendarStatus?.checkedAt);
 dialog('Share work calendar',(canPublish?'':!box.github?'<p>Connect your private backup to create a subscription link.</p><button data-action="login">Connect backup</button>':'<p>Complete Gmail setup once to connect the GitHub calendar workflow. You can download a calendar file now.</p><button data-action="calendar-service-setup">Set up Gmail</button>')+
  '<div class="actions"><button data-action="create-feed" '+(!box.github?'disabled':'')+'>+ Calendar link</button><button class="ghost" data-action="export-calendar">Download calendar</button></div>'+
  existing.map(feed=>'<div class="card"><h3>'+esc(feed.name)+'</h3><div class="actions"><button class="secondary" data-action="feed-link" data-id="'+feed.id+'">Open link</button><button class="ghost" data-action="update-feed" data-id="'+feed.id+'">Edit</button><button class="danger" data-action="revoke-feed" data-id="'+feed.id+'">Remove</button></div></div>').join(''));
}
async function showFeed(id){
 const feed=box.state.feeds[id];
 if(!feed||feed.deleted)return feeds();
 const url=feedURL(feed),webcal=url.replace(/^https?:/,'webcal:');
 dialog(feed.name,'<p id="feed-status" role="status">Checking the subscription link…</p><div class="link-box">'+esc(url)+'</div><div id="feed-actions" class="actions"><button class="ghost" data-action="feeds">Back</button></div>');
 const status=$('#feed-status'),actions=$('#feed-actions');
 let ready=false;
 try{
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(5000)});
  ready=response.ok&&(await response.text()).startsWith('BEGIN:VCALENDAR');
 }catch{/* A link can be queued or temporarily unreachable. */}
 if(!status.isConnected)return;
 status.textContent=ready?'Anyone with the subscription link can see the details you selected.':'Waiting for GitHub to publish. Check again in a few minutes.';
 actions.innerHTML=(ready?'<a class="button" href="'+esc(webcal)+'">Add to iPhone Calendar</a><button class="secondary" data-action="copy" data-text="'+esc(url)+'">Copy link</button><button class="ghost" data-action="share-feed" data-id="'+feed.id+'">Share</button>':'<button class="secondary" data-action="feed-link" data-id="'+feed.id+'">Check again</button>')+'<button class="ghost" data-action="feeds">Back</button>';
 if(ready)actions.insertAdjacentHTML('afterend','<p class="muted">On Google Calendar desktop, add it via Other calendars → From URL.</p>');
}
function editFeed(id){
 const original=id?box.state.feeds[id]:null;
 const settings=original||{...getSettings(),name:'Sam – Work',titleTemplate:'{person} - Work',shareLocation:false,shareCrew:false,shareNotes:false};
 dialog(original?'Edit calendar link':'New calendar link','<form><p>Calendar links publish the selected details on GitHub Pages. Anyone with the link can subscribe.</p>'+
  field('Name','name',settings.name,'text','required maxlength="120"')+
  field('Event title','titleTemplate',settings.titleTemplate,'text','required maxlength="120"')+
  '<small>Use {person} for the calendar name, {job} for the job name, or {type} for the type of work.</small>'+
  check('Include addresses','shareLocation',settings.shareLocation)+check('Include crew names','shareCrew',settings.shareCrew)+check('Include job notes','shareNotes',settings.shareNotes)+
  '<details><summary>Filter days and jobs</summary>'+[...WORK_OPTIONS,['other','Other']].map(([type,label])=>check(label,'eventTypes',(settings.eventTypes||[]).includes(type),type)).join('')+
  live(box.state,'jobs').map(job=>check(job.title,'jobIds',(settings.jobIds||[]).includes(job.id),job.id)).join('')+'<small>Leave jobs unticked to include all jobs.</small></details>'+formEnd(original?'Save link':'Create link'));
 onForm(async data=>{
  const name=data.get('name').trim(),titleTemplate=data.get('titleTemplate').trim(),eventTypes=data.getAll('eventTypes');
  if(!name||!titleTemplate||!eventTypes.length)throw Error('Enter a name and title and select at least one work type.');
  const feed={...settings,id:original?.id||uid(),shareToken:original?.shareToken||uid().replaceAll('-','')+uid().replaceAll('-',''),name,titleTemplate,eventTypes,jobIds:data.getAll('jobIds'),shareLocation:data.has('shareLocation'),shareCrew:data.has('shareCrew'),shareNotes:data.has('shareNotes')};
  await save('feeds',feed);
  void showFeed(feed.id);
 });
}
function conflicts(){
 dialog('Conflicting edits',box.conflicts.map(c=>{
  const local=box.pending[c.kind+':'+c.id]?.record;
  return '<div class="card"><h3>'+esc(local?.title||local?.name||c.kind)+'</h3><p>This was also changed on another device.</p><div class="actions"><button data-action="resolve-mine" data-kind="'+c.kind+'" data-id="'+c.id+'">Keep this phone’s edit</button><button class="secondary" data-action="resolve-cloud" data-kind="'+c.kind+'" data-id="'+c.id+'">Use cloud copy</button></div></div>';
 }).join(''));
}
async function resolveConflict(kind,id,mine){
 const latest=await backup().readState(),cloud=latest.state[kind][id];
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
 if(name==='close'&&!modal.querySelector('form[data-saving=true]'))return modal.close();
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
 if(name==='locate-job'){if(jobPoint(box.state.jobs[id])){mapFocus=id;void makeMap();}else{jobId=id;setPin();}return;}
 if(name==='resolve-pins'){if(!mapObject)void makeMap();await resolveAddresses();if(view==='map')render();return;}
 if(name==='check-calendar-mail'){if(!navigator.onLine)throw Error('Connect to the internet first.');await sync();try{await (calendarActionClient||new GmailSetup(box.github.token)).start();toast('Calendar check requested. Refresh after GitHub finishes.');}catch{dialog('Check calendar replies','<p>GitHub’s scheduled checks can be delayed. Your backup key cannot start a calendar run directly. Open the calendar workflow and choose Run workflow to check immediately.</p><a class="button" href="https://github.com/FrederriceH/BrunacciConcreting/actions/workflows/calendar.yml" target="_blank" rel="noopener">Open calendar checker</a>');}return;}
 if(name==='retry-calendar-mail'){if(confirm('Check Gmail Sent mail first. Retry failed or uncertain emails? An uncertain email may already have arrived; retrying can send it again.')){await save('settings',{...getSettings(),id:'main',calendarRetryNonce:uid()});toast('Retry saved for the next GitHub calendar run.');}return;}
 if(name==='calendar-service-setup')return calendarServiceSetup();
 if(name==='new-job')return jobForm();
 if(name==='edit-job')return jobForm(id);
 if(name==='edit-job-current')return jobForm(jobId);
 if(name==='delete-job'||name==='cancel-job')return removeJob(box.state.jobs[id],name==='delete-job');
 if(name==='open-job')return openJob(id);
 if(name==='new-contractor')return contractorForm();
 if(name==='edit-contractor')return contractorForm(id);
 if(name==='new-event')return dayPlanner([el.dataset.date||(view==='job'?today():selected)]);
 if(name==='cancel-selection'){if(!selectedDays.size)planningJobId=null;selectedDays.clear();render();return;}
 if(name==='plan-days'&&selectedDays.size)return dayPlanner([...selectedDays]);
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
 if(name==='login')return loginForm();
 if(name==='clear-notifications'){if(confirm('Clear all notifications?')){await updateBox(b=>b.notifications=[]);render();}return;}
 if(name==='read-notifications'){await updateBox(b=>{for(const n of b.notifications||[])n.read=true;});render();return;}
 if(name==='refresh'){if(!navigator.onLine){toast('Offline · changes saved on this phone.');return;}await sync();if(syncError||calendarError)toast(syncError||calendarError);else toast(calendarWaiting()?'Refreshed · invitations waiting for delivery.':'Refreshed.');return;}
 if(name==='sync'){
  if(!box.github)return loginForm();
  await sync();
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
 if(name==='connect-calendar'||name==='oauth-calendar')return calendarServiceSetup();
 if(name==='calendar-settings')return calendarSettings();
 if(name==='feeds')return feeds();
 if(name==='create-feed')return editFeed();
 if(name==='feed-link')return showFeed(id);
 if(name==='share-feed'){const f=box.state.feeds[id];if(navigator.share)await navigator.share({title:f.name,url:feedURL(f)});else showFeed(id);return;}
 if(name==='update-feed')return editFeed(id);
 if(name==='revoke-feed'){if(confirm('Stop sharing this calendar?')){await save('feeds',{...box.state.feeds[id],deleted:true});feeds();toast('Removal queued. Calendar apps may keep an existing copy.');}return;}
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
  try{localStorage.removeItem('brunacci-google-session');sessionStorage.removeItem('brunacci-google-session');}catch{}
  await new Promise((resolve,reject)=>{const tx=db.transaction(['kv','blobs'],'readwrite');tx.objectStore('kv').clear();tx.objectStore('blobs').clear();tx.oncomplete=resolve;tx.onerror=reject;});
  for(const u of photoURLs.values())URL.revokeObjectURL(u);
  location.reload();return;
 }
}
function openJob(id){
 const job=box.state.jobs[id];
 if(!job||job.deleted){toast('Job no longer available.');return;}
 if(view!=='job')jobReturnView=view;
 photoSelection=null;view='job';jobId=id;jobTab='details';render();
}
document.addEventListener('click',async event=>{
 const control=event.target.closest('[data-action],[data-view],[data-day],[data-tab]');
 if(!control)return;
 if(control.tagName==='BUTTON'&&control.closest('form'))event.preventDefault();
 try{
  if(control.dataset.view){
   photoSelection=null;view=control.dataset.view;
   if(view!=='calendar')planningJobId=null;
   render();return;
  }
  if(control.dataset.day){
   if(monthAnimating||event.detail&&performance.now()<suppressDayClickUntil)return;
   selected=control.dataset.day;
   if(selectedDays.has(selected))selectedDays.delete(selected);else selectedDays.add(selected);
   render();
   if(!event.detail)app.querySelector('[data-day="'+selected+'"]')?.focus({preventScroll:true});
   return;
  }
  if(control.dataset.tab){photoSelection=null;jobTab=control.dataset.tab;render();return;}
  await action(control.dataset.action,control);
 }catch(error){if(error.name!=='AbortError')toast(error.message);}
});
function paintSwipe(gesture){
 if(!gesture.neighbor)return;
 gesture.grid.style.transform='translateX('+gesture.offset+'px)';
 gesture.neighbor.style.transform='translateX('+(gesture.direction*gesture.width+gesture.offset)+'px)';
}
function snapBack(gesture){
 if(!gesture?.neighbor)return;
 gesture.grid.style.transform='';gesture.neighbor.remove();
 if(pendingRender){pendingRender=false;render();}
}
document.addEventListener('touchstart',event=>{
 if(event.touches.length!==1){
  const previous=swipe;swipe=null;snapBack(previous);return;
 }
 if(!event.target.closest('.calendar')||monthAnimating)return;
 suppressDayClickUntil=0;
 const grid=$('.calendar .days'),touch=event.touches[0];
 swipe={x:touch.clientX,y:touch.clientY,axis:null,start:performance.now(),grid,width:grid.getBoundingClientRect().width,offset:0,direction:0};
},{passive:true});
document.addEventListener('touchmove',event=>{
 if(!swipe||event.touches.length!==1)return;
 const touch=event.touches[0],dx=touch.clientX-swipe.x,dy=touch.clientY-swipe.y;
 if(!swipe.axis){
  if(Math.max(Math.abs(dx),Math.abs(dy))<10)return;
  if(Math.abs(dx)<Math.abs(dy)*1.2){swipe=null;return;}
  swipe.axis='x';
 }
 if(event.cancelable)event.preventDefault();
 const direction=dx<0?1:-1;
 if(direction!==swipe.direction){
  swipe.neighbor?.remove();
  const data=calendarMonth(month,direction),index=scheduleIndex(box.state,data.days.map(day=>day.key));
  const neighbor=document.createElement('div');
  neighbor.className='month-neighbor';neighbor.inert=true;neighbor.setAttribute('aria-hidden','true');
  neighbor.innerHTML=dayButtons(data,index,today());
  swipe.grid.parentElement.append(neighbor);swipe.neighbor=neighbor;swipe.direction=direction;
 }
 swipe.offset=Math.max(-swipe.width,Math.min(swipe.width,dx));
 paintSwipe(swipe);
},{passive:false});
document.addEventListener('touchend',event=>{
 const gesture=swipe;swipe=null;
 if(gesture?.axis!=='x')return;
 suppressDayClickUntil=performance.now()+300;
 const distance=(event.changedTouches[0]?.clientX??gesture.x+gesture.offset)-gesture.x;
 const elapsed=Math.max(1,performance.now()-gesture.start);
 const commit=Math.abs(distance)>=gesture.width*.20||Math.abs(distance)>=36&&Math.abs(distance)/elapsed>.35;
 if(commit){changeMonth(distance<0?1:-1,gesture);return;}
 const grid=gesture.grid,neighbor=gesture.neighbor;
 if(!grid.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){snapBack(gesture);return;}
 const options={duration:140,easing:'ease-out'};
 const home=grid.animate([{transform:grid.style.transform},{transform:'none'}],options);
 neighbor.animate([{transform:neighbor.style.transform},{transform:'translateX('+gesture.direction*gesture.width+'px)'}],options);
 home.finished.then(()=>snapBack(gesture),()=>snapBack(gesture));
},{passive:true});
document.addEventListener('touchcancel',()=>{const previous=swipe;swipe=null;snapBack(previous);},{passive:true});
function refreshJobs(){
 const list=$('#job-list');
 if(!list)return;
 list.innerHTML=jobsList();
 const heading=lastContent.indexOf('<div class="page-heading">');
 if(heading>=0)lastContent=lastContent.slice(0,heading)+jobsPage();
}
document.addEventListener('change',event=>{
 if(event.target.id==='job-filter'){statusFilter=event.target.value;render();}
 if(event.target.id==='gallery-filter'){photoSelection=null;galleryFilter=event.target.value;render();}
});
document.addEventListener('input',event=>{
 if(event.target.id==='job-search'){filter=event.target.value;refreshJobs();}
});
window.addEventListener('online',()=>{void sync();void resolveAddresses();render();});
window.addEventListener('offline',render);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void sync();});
setInterval(()=>{if(!document.hidden)void sync();},60000);
async function start(){
 db=await openDB();box=await read('kv','box')||{state:emptyState(),pending:{},uploads:{},outbox:{},links:{},conflicts:[],email:'',usingLocal:false,lastSync:null};
 retireOldConnection(box);collectNotifications(box);
 await write('kv','box',box);render();
 void sync();void resolveAddresses();
 if(!box.github&&!box.backupPrompted){await updateBox(b=>b.backupPrompted=true);loginForm();}
 await manageUpdates({busy:()=>modal.open||syncing||storageWrites>0||fileOperations>0||monthAnimating||!!swipe||!!document.querySelector('input[type=file]'),onWaiting:()=>{if(modal.open)toast('Update ready · it will apply after you finish.');}});
}
start().catch(error=>{app.innerHTML='<main class="welcome"><h1>Could not open saved data</h1><p>'+esc(error.message)+'</p><p>Check that private browsing is off and this phone has free storage.</p></main>';});
