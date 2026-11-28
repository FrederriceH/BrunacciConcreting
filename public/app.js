import {GitHubBackup} from './github-store.js';
import {GoogleCalendar} from './google-calendar.js';
import {emptyState,live,DEFAULT_SETTINGS,estimateVolume,validate,queueChange,integrateSync,calendarICS,invitationStatus} from './domain.js';
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID(),money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(Number(n)||0);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
const getSettings=()=>({...DEFAULT_SETTINGS,...box.state.settings.main});
const countPending=()=>Object.keys(box.pending).length+Object.keys(box.outbox).length+Object.keys(box.uploads).length;
const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',jobs:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18m-9-2v4"/>',crew:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5v2"/>',gallery:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
let publicConfig={googleClientId:''};
let googleCalendar;
let db,box,view='calendar',jobId=null,jobTab='details',selected=today(),month=selected.slice(0,7),filter='',statusFilter='active',galleryFilter='',syncing=false,server={configured:false},syncError='',calendarError='',mapObject,photoURLs=new Map(),serverChecked=false;
async function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('brunacci-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv');r.result.createObjectStore('blobs');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function read(store,key){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).get(key);r.onsuccess=()=>{const value=r.result;resolve(store==='blobs'&&value?.bytes?new Blob([value.bytes],{type:value.type}):value);};r.onerror=()=>reject(r.error);});}
async function write(store,key,value){if(store==='blobs'&&value instanceof Blob)value={bytes:await value.arrayBuffer(),type:value.type};return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage is full. Export a backup.'));});}
async function locked(fn){return navigator.locks?navigator.locks.request('brunacci-data',fn):fn();}
async function updateBox(fn){return locked(async()=>{const fresh=await read('kv','box');if(fresh)box=fresh;await fn(box);await write('kv','box',box);});}
async function save(kind,record){
 validate(kind,record);await updateBox(b=>{const old=b.state[kind]?.[record.id];record={...record,version:old?.version||0,updatedAt:new Date().toISOString()};b.pending=queueChange(b.pending,kind,record,old);b.state[kind][record.id]=record;});
 render();void sync();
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
function onForm(handler){modal.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await handler(new FormData(e.target));modal.close();}catch(error){modal.querySelector('.field-error').textContent=error.message;}finally{button.disabled=false;}};}
function header(title,subtitle,action,label){return '<div class="page-heading"><div><h1>'+title+'</h1>'+(subtitle?'<p class="muted">'+subtitle+'</p>':'')+'</div>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function empty(title,action,label){return '<div class="card empty"><h2>'+title+'</h2>'+(action?'<button data-action="'+action+'">'+label+'</button>':'')+'</div>';}
function syncLabel(){if(!navigator.onLine)return 'Offline · '+countPending()+' pending';if(syncing)return 'Syncing…';if(syncError)return 'Sync needs attention';if(!box.github)return 'On this phone';return countPending()?countPending()+' pending':'Backed up';}
function nav(){return '<nav class="nav" aria-label="Main">'+Object.entries({calendar:'Calendar',jobs:'Jobs',crew:'Contractors',gallery:'Photos',more:'More'}).map(([id,label])=>'<button data-view="'+id+'" class="'+((view===id||(id==='jobs'&&view==='job')||(id==='more'&&view==='map'))?'active':'')+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg>'+label+'</button>').join('')+'</nav>';}
function render(){
 if(!box)return;
 if(!box.usingLocal&&!box.email){app.innerHTML='<main class="welcome"><img src="./assets/logo.png" alt="Brunacci Concreting"><h1>Brunacci Concreting</h1><div class="card"><button class="full" data-action="login">Connect backup</button><button class="ghost full" style="margin-top:12px" data-action="start-local">Use on this phone</button></div></main>';return;}
 const pages={calendar:calendarPage,jobs:jobsPage,crew:crewPage,gallery:galleryPage,job:jobPage,more:morePage,map:mapPage};
 app.innerHTML='<header class="topbar"><div class="brand"><img src="./assets/logo.png" alt="Brunacci Concreting"></div><button class="sync-button '+(syncError||!navigator.onLine?'warn':'')+'" data-action="sync">'+esc(syncLabel())+'</button></header><main class="workspace">'+(box.conflicts.length?'<div class="notice"><button class="secondary" data-action="conflicts">'+box.conflicts.length+' conflicting edit(s) · Review</button></div>':'')+(pages[view]||jobsPage)()+'</main>'+nav();
 for(const image of app.querySelectorAll('.brand img,.welcome img'))image.onerror=()=>{image.style.display='none';image.parentElement.append('Brunacci Concreting');};
 if(view==='gallery'||view==='job'&&jobTab==='photos')void loadThumbnails();
 if(view==='map')setTimeout(makeMap,0);
}
function eventCard(event){
 const job=box.state.jobs[event.jobId],invites=Object.values(box.state.invitations||{}).filter(i=>i.eventId===event.id),crew=(event.contractorIds||[]).map(id=>box.state.contractors[id]?.name).filter(Boolean);
 const confirmed=invites.filter(i=>invitationStatus(i,event,job)==='confirmed').map(i=>i.contractorId);
 return '<article class="card event-row '+event.type+'"><div class="row between"><div><p class="event-time">'+esc(event.start.slice(11))+'–'+esc(event.end.slice(11))+' · '+esc(event.type)+'</p><h3>'+esc(job?.title||'Job')+'</h3></div><button class="ghost" data-action="edit-event" data-id="'+event.id+'">Edit</button></div><p class="muted">'+esc(job?.address||'')+'</p><div class="row">'+crew.map(n=>'<span class="badge">'+esc(n)+'</span>').join('')+'</div><div class="actions"><button class="secondary" data-action="open-job" data-id="'+event.jobId+'">Job</button><button class="ghost" data-action="requests" data-id="'+event.id+'">Crew · '+new Set(confirmed).size+'/'+crew.length+' confirmed</button></div></article>';
}
function calendarPage(){
 const jobs=live(box.state,'jobs'),events=live(box.state,'events').filter(e=>jobs.some(j=>j.id===e.jobId&&j.status!=='cancelled'));
 const [year,mo]=month.split('-').map(Number),first=new Date(year,mo-1,1,12),offset=(first.getDay()+6)%7;
 const days=Array.from({length:42},(_,i)=>{const d=new Date(year,mo-1,i-offset+1,12),key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),es=events.filter(e=>e.start.slice(0,10)<=key&&e.end.slice(0,10)>=key);return '<button class="day '+(key.slice(0,7)!==month?'dim ':'')+(key===today()?'today ':'')+(key===selected?'selected':'')+'" data-day="'+key+'" aria-label="'+esc(dateLabel(key))+'"><span class="dayno">'+d.getDate()+'</span>'+es.slice(0,3).map(e=>'<span class="cal-event '+e.type+'">'+esc(box.state.jobs[e.jobId]?.title)+'</span>').join('')+(es.length>3?'<small>+'+(es.length-3)+'</small>':'')+'</button>';}).join('');
 const selectedEvents=events.filter(e=>e.start.slice(0,10)<=selected&&e.end.slice(0,10)>=selected).sort((a,b)=>a.start.localeCompare(b.start));
 return header('Calendar','', 'new-event','+ Booking')+'<div class="toolbar row between"><button class="ghost" data-action="prev-month" aria-label="Previous month">‹</button><h2 style="margin:0">'+first.toLocaleDateString('en-AU',{month:'long',year:'numeric'})+'</h2><button class="ghost" data-action="next-month" aria-label="Next month">›</button><button class="secondary" data-action="today">Today</button></div><div class="calendar"><div class="weekdays">'+['MON','TUE','WED','THU','FRI','SAT','SUN'].map(d=>'<span>'+d+'</span>').join('')+'</div><div class="days">'+days+'</div></div><p class="legend">Green: prep · Orange: pour</p><section class="schedule-list"><div class="row between"><h2>'+esc(dateLabel(selected))+'</h2><button class="ghost" data-action="new-event">+ Add</button></div>'+selectedEvents.map(eventCard).join('')+(selectedEvents.length?'':'<p class="muted">No bookings.</p>')+'</section>';
}
function jobsPage(){
 const jobs=live(box.state,'jobs').filter(j=>(statusFilter==='all'||statusFilter==='active'?!['complete','cancelled'].includes(j.status)||statusFilter==='all':j.status===statusFilter)&&[j.title,j.address,j.customer].join(' ').toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 return header('Jobs','', 'new-job','+ Job')+'<div class="toolbar"><input id="job-search" aria-label="Search jobs" placeholder="Search jobs" value="'+esc(filter)+'"><select id="job-filter" aria-label="Filter status" style="width:auto">'+[['active','Active'],['all','All jobs'],['complete','Completed'],['cancelled','Cancelled']].map(([v,t])=>'<option value="'+v+'" '+(statusFilter===v?'selected':'')+'>'+t+'</option>').join('')+'</select></div>'+(jobs.length?jobs.map(j=>'<article class="card clickable" data-action="open-job" data-id="'+j.id+'"><div class="row between"><h3>'+esc(j.title)+'</h3><span class="badge '+j.status+'">'+esc(j.status)+'</span></div><p class="muted">'+esc(j.address||'')+'</p><div class="row"><span>'+esc(j.area||0)+' m²</span><span class="muted">·</span><span>'+esc(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' m³ est.</span></div></article>').join(''):empty('No jobs yet','new-job','+ Job'));
}
function crewPage(){const crew=live(box.state,'contractors').sort((a,b)=>a.name.localeCompare(b.name));return header('Contractors','', 'new-contractor','+ Person')+(crew.length?crew.map(c=>'<article class="card"><div class="row between"><div><h3>'+esc(c.name)+'</h3><span class="muted">'+esc(c.trade||'')+'</span></div><button class="ghost" data-action="edit-contractor" data-id="'+c.id+'">Edit</button></div><div class="actions">'+(c.phone?'<a class="button secondary" href="tel:'+esc(c.phone.replace(/[^\d+]/g,''))+'">Call</a>':'')+(c.email?'<a class="button ghost" href="mailto:'+esc(c.email)+'">Email</a>':'')+'</div></article>').join(''):empty('No contractors yet','new-contractor','+ Person'));}

function jobPage(){
 const j=box.state.jobs[jobId];if(!j)return empty('Job not found');
 const events=live(box.state,'events').filter(e=>e.jobId===j.id).sort((a,b)=>a.start.localeCompare(b.start)),expenses=live(box.state,'expenses').filter(e=>e.jobId===j.id),files=live(box.state,'files').filter(f=>f.jobId===j.id);
 const tabs=['details','bookings','photos','expenses'];
 let content='';
 if(jobTab==='details')content='<div class="card"><dl class="detail">'+[['Status',j.status],['Customer',j.customer],['Phone',j.phone],['Address',j.address],['Area',(j.area||0)+' m²'],['Thickness',(j.depth||0)+' mm'],['Estimate',(j.volume||estimateVolume(j.area||0,j.depth||0,j.waste??10))+' m³'],['Concrete',j.supplier],['Booked',j.concreteBooked?'Yes':'No'],['Delivery',j.bookedTime?.replace('T',' ')],['Volume',(j.bookedVolume||0)+' m³'],['Notes',j.notes]].filter(x=>x[1]!==undefined&&x[1]!=='').map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl><div class="actions"><button class="secondary" data-action="set-pin">Set map pin</button><button class="secondary" data-action="edit-job" data-id="'+j.id+'">Edit job</button>'+(j.address?'<a class="button secondary" target="_blank" rel="noopener" href="https://maps.apple.com/?q='+encodeURIComponent(j.address)+'">Directions</a>':'')+'</div></div>';
 if(jobTab==='bookings')content='<button data-action="new-event" style="margin-bottom:16px">+ Booking</button>'+events.map(eventCard).join('')+(events.length?'':'<p class="muted">No bookings.</p>');
 if(jobTab==='photos')content='<div class="toolbar"><button data-action="add-file" data-category="photo">+ Photos</button><button class="secondary" data-action="add-file" data-category="invoice">+ Invoice / receipt</button><button class="ghost" data-action="cache-files">Save all offline</button></div>'+photosGrid(files);
 if(jobTab==='expenses')content='<div class="card row between"><div><small>Total expenses</small><div class="stat">'+money(expenses.reduce((n,e)=>n+Number(e.amount),0))+'</div></div><button data-action="new-expense">+ Expense</button></div>'+expenses.map(e=>'<article class="card row between"><div><h3>'+esc(e.title)+'</h3><small>'+esc(e.category)+' · '+esc(e.date)+'</small></div><div><b>'+money(e.amount)+'</b><button class="ghost" data-action="edit-expense" data-id="'+e.id+'" style="margin-left:10px">Edit</button></div></article>').join('');
 return '<button class="ghost" data-view="jobs" style="margin-bottom:15px">‹ Jobs</button>'+header(esc(j.title),esc(j.address||''),'edit-job-current','Edit')+'<div class="subnav">'+tabs.map(t=>'<button class="'+(jobTab===t?'active':'')+'" data-tab="'+t+'">'+({details:'Details',bookings:'Bookings',photos:'Photos & invoices',expenses:'Expenses'}[t])+'</button>').join('')+'</div>'+content;
}
function photosGrid(files){return files.length?'<div class="photo-grid">'+files.map(f=>'<article class="photo" data-action="view-file" data-id="'+f.id+'">'+(f.type.startsWith('image/')?'<img data-file="'+f.id+'" alt="'+esc(f.name)+'">':'<div class="file-placeholder">PDF</div>')+'<div class="caption">'+esc(f.name)+'<br><small>'+esc(f.category==='photo'?'Photo':'Invoice / receipt')+(box.uploads[f.id]?' · Upload pending':'')+'</small></div></article>').join('')+'</div>':'<p class="muted">No files.</p>';}
function galleryPage(){const files=live(box.state,'files').filter(f=>!galleryFilter||f.jobId===galleryFilter);return header('Photos & files','')+'<div class="toolbar"><select id="gallery-filter" aria-label="Select job"><option value="">All jobs</option>'+live(box.state,'jobs').map(j=>'<option value="'+j.id+'" '+(galleryFilter===j.id?'selected':'')+'>'+esc(j.title)+'</option>').join('')+'</select></div>'+photosGrid(files);}
function mapPage(){return header('Job map','')+(!navigator.onLine?'<div class="notice">Offline. Addresses below are saved.</div>':'')+'<div id="job-map" class="map card"></div>'+live(box.state,'jobs').filter(j=>j.status!=='complete'&&j.status!=='cancelled').map(j=>'<article class="card row between"><div><h3>'+esc(j.title)+'</h3><small>'+esc(j.address)+'</small></div><button class="secondary" data-action="open-job" data-id="'+j.id+'">Job</button></article>').join('');}
function makeMap(){
 if(!$('#job-map'))return;if(mapObject){mapObject.remove();mapObject=null;}
 if(!window.L){$('#job-map').innerHTML='<div class="empty">Map unavailable.</div>';return;}
 mapObject=L.map('job-map').setView([-33.72,150.8],10);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(mapObject);
 const bounds=[];for(const j of live(box.state,'jobs')){
  if(j.status==='complete'||j.status==='cancelled'||j.lat===''||j.lng===''||!Number.isFinite(Number(j.lat))||!Number.isFinite(Number(j.lng)))continue;
  const p=[Number(j.lat),Number(j.lng)];bounds.push(p);
  const popup=document.createElement('div'),title=document.createElement('strong'),address=document.createElement('p'),button=document.createElement('button');
  title.textContent=j.title;address.textContent=j.address||'';button.textContent='Open job';button.onclick=()=>{jobId=j.id;view='job';jobTab='details';render();};popup.append(title,address,button);L.marker(p).addTo(mapObject).bindPopup(popup);
 }
 if(bounds.length)mapObject.fitBounds(bounds,{padding:[25,25],maxZoom:14});
}
function morePage(){
 const pending=countPending(),setting=getSettings();
 return header('More','')+'<div class="card"><h2>Backup</h2><p>'+esc(box.github?.repository||'On this phone only')+'</p><p class="muted">'+(box.lastSync?'Last synced '+new Date(box.lastSync).toLocaleString('en-AU'):'No cloud backup yet')+'</p>'+(pending?'<p>'+pending+' change(s) pending</p>':'')+(syncError?'<p class="field-error">'+esc(syncError)+'</p>':'')+'<div class="actions"><button data-action="'+(box.email?'sync':'login')+'">'+(box.email?'Sync now':'Connect backup')+'</button>'+(box.github?'<button class="ghost" data-action="login">Reconnect</button>':'')+'<button class="secondary" data-action="export">Export backup</button><button class="ghost" data-action="import">Import backup</button></div></div><div class="card"><h2>Calendar sharing</h2>'+(calendarError?'<p class="field-error">'+esc(calendarError)+'</p>':'')+'<p class="muted">'+esc(setting.titleTemplate.replace('{person}',setting.displayName))+'</p><div class="actions"><button data-action="connect-calendar">'+(googleCalendar?.connected?'Calendar connected':'Connect Calendar')+'</button><button class="secondary" data-action="calendar-settings">Calendar options</button><button class="secondary" data-action="feeds">Share calendar</button><button class="ghost" data-action="export-calendar">Download calendar</button></div></div><div class="card"><h2>Tools</h2><div class="actions"><button class="secondary" data-view="map">Job map</button><button class="secondary" data-action="storage">Phone storage</button><button class="ghost" data-action="install">Add to Home Screen</button>'+(box.email?'<button class="danger" data-action="logout">Sign out</button>':'')+'</div></div>';
}
function jobForm(id){
 const j=box.state.jobs[id]||{id:uid(),title:'',status:'planned',waste:10};
 dialog(id?'Edit job':'New job','<form>'+field('Job name','title',j.title,'text','required maxlength="180"')+selectField('Status','status',j.status,[['planned','Planned'],['preparing','Preparing'],['booked','Pour booked'],['complete','Complete'],['cancelled','Cancelled']])+field('Customer','customer',j.customer)+field('Phone','phone',j.phone,'tel')+field('Address','address',j.address)+
 '<div class="grid2 form-grid">'+field('Area (m²)','area',j.area,'number','min="0" step="0.01"')+field('Thickness (mm)','depth',j.depth,'number','min="0" step="1"')+field('Allowance (%)','waste',j.waste??10,'number','min="0" step="1"')+field('Volume override (m³)','volume',j.volume,'number','min="0" step="0.01"')+'</div><p id="estimate" class="muted"></p><hr class="divider">'+check('Concrete booked','concreteBooked',j.concreteBooked)+field('Supplier','supplier',j.supplier)+field('Delivery date & time','bookedTime',j.bookedTime,'datetime-local')+field('Booked volume (m³)','bookedVolume',j.bookedVolume,'number','min="0" step="0.01"')+area('Notes','notes',j.notes)+'<details><summary>Map pin</summary><div class="grid2 form-grid">'+field('Latitude','lat',j.lat,'number','step="any" min="-90" max="90"')+field('Longitude','lng',j.lng,'number','step="any" min="-180" max="180"')+'</div></details>'+formEnd('Save job'));
 const update=()=>{$('#estimate').textContent='Estimate: '+estimateVolume(modal.querySelector('[name=area]').value,modal.querySelector('[name=depth]').value,modal.querySelector('[name=waste]').value)+' m³';};modal.querySelector('form').addEventListener('input',update);update();
 onForm(async data=>{await save('jobs',{...j,...Object.fromEntries(data),concreteBooked:data.has('concreteBooked')});jobId=j.id;jobTab='details';view='job';render();});
}
function contractorForm(id){
 const c=box.state.contractors[id]||{id:uid(),name:''};
 dialog(id?'Edit contractor':'Add contractor','<form>'+field('Name','name',c.name,'text','required')+field('Phone','phone',c.phone,'tel')+field('Email','email',c.email,'email')+field('Trade / role','trade',c.trade)+field('Usual day rate ($)','rate',c.rate,'number','min="0" step="0.01"')+area('Notes','notes',c.notes)+formEnd('Save')+(id?'<div class="actions"><button class="danger" data-action="archive-contractor" data-id="'+id+'">Archive contractor</button></div>':''));
 onForm(data=>save('contractors',{...c,...Object.fromEntries(data)}));
}
function eventForm(id){
 if(!live(box.state,'jobs').length){jobForm();return;}
 const e=box.state.events[id]||{id:uid(),jobId:view==='job'?jobId:live(box.state,'jobs')[0].id,type:'prep',start:selected+'T07:00',end:selected+'T15:00',contractorIds:[]};
 dialog(id?'Edit booking':'New booking','<form>'+selectField('Job','jobId',e.jobId,live(box.state,'jobs').filter(j=>j.status!=='cancelled').map(j=>[j.id,j.title]))+selectField('Work','type',e.type,[['prep','Prep'],['pour','Pour'],['other','Other']])+field('Start · Sydney time','start',e.start,'datetime-local','required')+field('Finish · Sydney time','end',e.end,'datetime-local','required')+'<label>Contractors</label>'+live(box.state,'contractors').map(c=>check(c.name,'contractorIds',e.contractorIds.includes(c.id),c.id)).join('')+(live(box.state,'contractors').length?'':'<p class="muted">Add people under Contractors.</p>')+formEnd('Save booking')+(id?'<div class="actions"><button class="danger" data-action="cancel-event" data-id="'+id+'">Cancel booking</button></div>':''));
 onForm(data=>save('events',{...e,...Object.fromEntries(data),contractorIds:data.getAll('contractorIds')}));
}
function expenseForm(id){
 const e=box.state.expenses[id]||{id:uid(),jobId,date:today(),category:'Labour',title:''};
 dialog(id?'Edit expense':'Add expense','<form>'+field('Description','title',e.title,'text','required')+selectField('Category','category',e.category,['Labour','Concrete','Materials','Equipment','Other'].map(x=>[x,x]))+field('Amount ($)','amount',e.amount,'number','required min="0" step="0.01"')+field('Date','date',e.date,'date','required')+area('Notes','notes',e.notes)+formEnd('Save')+(id?'<button class="danger" data-action="delete-expense" data-id="'+id+'">Delete expense</button>':''));
 onForm(data=>save('expenses',{...e,...Object.fromEntries(data)}));
}

async function sync(){
 if(syncing||!box.email||!navigator.onLine||!server.configured)return;
 syncing=true;syncError='';render();
 try{
  await api('me');
  for(const id of Object.keys(box.uploads)){
   const blob=await read('blobs',id);if(!blob)throw Error('A queued file is missing. Restore it from a backup.');
   await api('files/'+id,{method:'PUT',headers:{'Content-Type':blob.type||box.state.files[id]?.type||'image/jpeg'},body:blob});
   await updateBox(b=>{delete b.uploads[id];});
  }
  const snapshot=structuredClone(box.pending),changes=Object.values(snapshot).slice(0,150);
  const result=changes.length?await api('sync',{method:'POST',body:JSON.stringify({changes})}):{...await api('state'),accepted:[],conflicts:[]};
  await updateBox(b=>{const merged=integrateSync(b.state,b.pending,snapshot,result);Object.assign(b,merged);b.lastSync=new Date().toISOString();});
  if(!box.conflicts.length&&!Object.keys(box.pending).length&&googleCalendar?.connected){
   for(const request of Object.values(box.outbox)){
    const result=await api('invitations',{method:'POST',body:JSON.stringify(request)});
    await updateBox(b=>{delete b.outbox[request.id];b.links[request.id]=result.link;b.state.invitations||={};const record=result.invitation;b.pending=queueChange(b.pending,'invitations',record,b.state.invitations[record.id]);b.state.invitations[record.id]=record;});
   }
  }
 if(googleCalendar?.connected){try{const updates=await googleCalendar.synchronize(box.state);if(updates.length)await updateBox(b=>{for(const {kind,record} of updates){b.pending=queueChange(b.pending,kind,record,b.state[kind][record.id]);b.state[kind][record.id]=record;}});}catch(error){calendarError=error.message;}}
 }catch(error){syncError=error.status===401?'Reconnect backup to resume syncing.':error.message;}
 finally{syncing=false;render();if(!syncError&&!box.conflicts.length&&Object.keys(box.pending).length)setTimeout(sync,500);}
}
async function checkServer(){
 try{const r=await api('status');server=r;serverChecked=true;await updateBox(b=>{b.serverConfigured=r.configured;});}
 catch{server={configured:!!box.serverConfigured};}
}
function loginForm(){
 dialog('Connect backup','<form>'+field('Private repository','repository',box.github?.repository||'FrederriceH/BrunacciConcretingData','text','required autocomplete="off"')+field('Access key','token','','password','required autocomplete="off"')+formEnd('Connect'));
 onForm(async data=>{
  const config={repository:data.get('repository').trim(),token:data.get('token').trim()},store=new GitHubBackup(config),result=await store.connect();config.branch=result.branch;
  await updateBox(b=>{b.github=config;b.email=result.account;b.usingLocal=true;});await checkServer();await sync();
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
 dialog('Work requests',(googleCalendar?.connected?'':'<button class="secondary" data-action="connect-calendar">Connect Calendar</button>')+(crew.length?crew.map(c=>{
  const i=invites.filter(i=>i.contractorId===c.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0],queued=Object.values(box.outbox).some(o=>o.eventId===id&&o.contractorId===c.id);
  return '<div class="card"><h3>'+esc(c.name)+'</h3><span class="badge '+(i?invitationStatus(i,e,box.state.jobs[e.jobId]):'pending')+'">'+esc(queued?'Queued':i?invitationStatus(i,e,box.state.jobs[e.jobId]).replaceAll('-',' '):'Not requested')+'</span>'+(queued?'<div class="actions"><button class="danger" data-action="cancel-request" data-id="'+Object.values(box.outbox).find(o=>o.eventId===id&&o.contractorId===c.id).id+'">Cancel queued request</button></div>':'')+'<div class="actions"><button '+(queued?'disabled':'')+' data-action="request-email" data-event="'+id+'" data-person="'+c.id+'">Send invite</button></div></div>';
 }).join(''):'<p>Add contractors to this booking first.</p>'));
}
async function requestWork(eventId,contractorId,email){
 if(!box.email){loginForm();return;}
 if(email&&!(getSettings().googleClientId||publicConfig.googleClientId))throw Error('Set up Google Calendar under Calendar options first.');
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
function calendarSettings(){
 const s=getSettings();
 dialog('Calendar options','<form>'+field('Name on calendar','displayName',s.displayName,'text','required')+field('Event title','titleTemplate',s.titleTemplate,'text','required')+'<small>Available: {person}, {job}, {type}</small>'+check('Include location','shareLocation',s.shareLocation)+check('Include crew names','shareCrew',s.shareCrew)+check('Include job notes','shareNotes',s.shareNotes)+'<label>Include bookings</label>'+['prep','pour','other'].map(t=>check(t[0].toUpperCase()+t.slice(1),'eventTypes',s.eventTypes.includes(t),t)).join('')+'<details><summary>Limit to selected jobs</summary>'+live(box.state,'jobs').map(j=>check(j.title,'jobIds',(s.jobIds||[]).includes(j.id),j.id)).join('')+'<small>None selected means all jobs.</small></details><details><summary>Calendar connection</summary>'+field('Google client ID','googleClientId',s.googleClientId||publicConfig.googleClientId||'')+'</details>'+formEnd('Save'));
 onForm(data=>save('settings',{...s,googleClientId:data.get('googleClientId')||s.googleClientId||'',displayName:data.get('displayName'),titleTemplate:data.get('titleTemplate'),shareLocation:data.has('shareLocation'),shareCrew:data.has('shareCrew'),shareNotes:data.has('shareNotes'),eventTypes:data.getAll('eventTypes'),jobIds:data.getAll('jobIds')}));
}
async function feeds(){
 dialog('Share work calendar','<button data-action="create-feed">+ Share</button>'+live(box.state,'feeds').map(f=>'<div class="card row between"><div><h3>'+esc(f.name)+'</h3><small>'+esc(f.email)+'</small></div><div class="actions"><button class="secondary" data-action="update-feed" data-id="'+f.id+'">Apply options</button><button class="danger" data-action="revoke-feed" data-id="'+f.id+'">Remove</button></div></div>').join(''));
}
async function createFeed(){
 dialog('Share work calendar','<form>'+field('Name','name','Work calendar','text','required')+field('Recipient email','email','','email','required')+'<p class="muted">Uses your saved calendar options.</p>'+formEnd('Save'));
 onForm(async data=>{await save('feeds',{...getSettings(),id:uid(),name:data.get('name'),email:data.get('email'),remote:{}});toast(googleCalendar?.connected?'Calendar sharing saved.':'Saved. Connect Calendar to send.');});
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
async function exportBackup(){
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
  }catch(error){toast(error.message);}
 };input.click();
}
function setPin(){
 const j=box.state.jobs[jobId];dialog('Set job pin','<div id="pin-map" class="map"></div><div class="actions"><button id="save-pin">Save pin</button></div>');
 if(!window.L){$('#pin-map').textContent='Map is unavailable.';return;}
 let point=[Number(j.lat)||-33.72,Number(j.lng)||150.8];const map=L.map('pin-map').setView(point,13),marker=L.marker(point).addTo(map);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);
 map.on('click',e=>{point=[e.latlng.lat,e.latlng.lng];marker.setLatLng(point);});
 $('#save-pin').onclick=async()=>{try{await save('jobs',{...j,lat:point[0],lng:point[1]});map.remove();modal.close();}catch(e){toast(e.message);}};
 setTimeout(()=>map.invalidateSize(),100);
}

async function action(name,el){
 const id=el.dataset.id;
 if(name==='close')return modal.close();
 if(name==='start-local'){await updateBox(b=>b.usingLocal=true);render();return;}
 if(name==='new-job')return jobForm();
 if(name==='edit-job')return jobForm(id);
 if(name==='edit-job-current')return jobForm(jobId);
 if(name==='open-job'){view='job';jobId=id;jobTab='details';render();return;}
 if(name==='new-contractor')return contractorForm();
 if(name==='edit-contractor')return contractorForm(id);
 if(name==='new-event')return eventForm();
 if(name==='edit-event')return eventForm(id);
 if(name==='cancel-event'){if(confirm('Cancel this booking?')){await save('events',{...box.state.events[id],deleted:true});modal.close();}return;}
 if(name==='archive-contractor'){if(confirm('Archive this contractor?')){await save('contractors',{...box.state.contractors[id],deleted:true});modal.close();}return;}
 if(name==='new-expense')return expenseForm();
 if(name==='edit-expense')return expenseForm(id);
 if(name==='delete-expense'){if(confirm('Delete this expense?')){await save('expenses',{...box.state.expenses[id],deleted:true});modal.close();}return;}
 if(name==='today'){selected=today();month=selected.slice(0,7);render();return;}
 if(name==='prev-month'||name==='next-month'){const [y,m]=month.split('-').map(Number),d=new Date(y,m-1+(name==='next-month'?1:-1),1,12);month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');render();return;}
 if(name==='cancel-request'){await updateBox(b=>delete b.outbox[id]);modal.close();render();return;}
 if(name==='login')return loginForm();
 if(name==='sync'){
  if(!box.email)return loginForm();
  await checkServer();await sync();
  if(syncError){dialog('Sync','<p>'+esc(syncError)+'</p>'+(/backup|access|key/i.test(syncError)?'<button data-action="login">Reconnect backup</button>':''));}
  else if(!navigator.onLine)toast('Offline. Changes are saved on this phone.');
  else toast(countPending()?'Changes still pending.':'Synced.');
  return;
 }
 if(name==='add-file')return chooseFiles(el.dataset.category);
 if(name==='view-file'){const blob=await fileBlob(id),url=URL.createObjectURL(blob),file=box.state.files[id];if(file.type.startsWith('image/'))dialog(file.name,'<img src="'+url+'" alt="'+esc(file.name)+'" style="max-width:100%;max-height:65vh"><div class="actions"><a class="button secondary" download="'+esc(file.name)+'" href="'+url+'">Save file</a><button class="danger" data-action="delete-file" data-id="'+id+'">Remove</button></div>');else download(file.name,blob,file.type);return;}
 if(name==='delete-file'){if(confirm('Remove this file from the job?')){await save('files',{...box.state.files[id],deleted:true});modal.close();}return;}
 if(name==='cache-files'){
  const files=live(box.state,'files').filter(f=>f.jobId===jobId);for(const f of files)await fileBlob(f.id);toast(files.length+' files saved offline.');return;
 }
 if(name==='requests')return requests(id);
 if(name==='request-email'||name==='request-link')return requestWork(el.dataset.event,el.dataset.person,name==='request-email');
 if(name==='connect-calendar'){await googleCalendar.connect();calendarError='';modal.close();await sync();toast('Calendar connected.');return;}
 if(name==='calendar-settings')return calendarSettings();
 if(name==='feeds')return feeds();
 if(name==='create-feed')return createFeed();
 if(name==='update-feed'){const old=box.state.feeds[id];await save('feeds',{...old,...getSettings(),id:old.id,email:old.email,name:old.name,remote:old.remote});toast('Calendar options updated.');return;}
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
  await api('logout',{method:'POST'});
  await new Promise((resolve,reject)=>{const tx=db.transaction(['kv','blobs'],'readwrite');tx.objectStore('kv').clear();tx.objectStore('blobs').clear();tx.oncomplete=resolve;tx.onerror=reject;});
  for(const u of photoURLs.values())URL.revokeObjectURL(u);
  location.reload();return;
 }
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-action],[data-view],[data-day],[data-tab]');if(!el)return;
 try{
  if(el.dataset.view){view=el.dataset.view;render();return;}
  if(el.dataset.day){selected=el.dataset.day;render();return;}
  if(el.dataset.tab){jobTab=el.dataset.tab;render();return;}
  if(el.tagName==='BUTTON'&&el.type!=='submit'&&el.closest('form'))e.preventDefault();
  await action(el.dataset.action,el);
 }catch(error){toast(error.message);}
});
document.addEventListener('change',e=>{
 if(e.target.id==='job-filter'){statusFilter=e.target.value;render();}
 if(e.target.id==='gallery-filter'){galleryFilter=e.target.value;render();}
});
document.addEventListener('input',e=>{
 if(e.target.id==='job-search'){const pos=e.target.selectionStart;filter=e.target.value;render();$('#job-search').focus();$('#job-search').setSelectionRange(pos,pos);}
});
window.addEventListener('online',()=>{void checkServer().then(sync);render();});
window.addEventListener('offline',render);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkServer().then(sync);});
setInterval(()=>{if(!document.hidden)void sync();},60000);
async function start(){
 db=await openDB();box=await read('kv','box')||{state:emptyState(),pending:{},uploads:{},outbox:{},links:{},conflicts:[],email:'',usingLocal:false,lastSync:null};
 googleCalendar=new GoogleCalendar(()=>getSettings().googleClientId||publicConfig.googleClientId);
 await write('kv','box',box);render();
 try{const r=await fetch('./config.json',{cache:'no-store',signal:AbortSignal.timeout(3000)});const c=await r.json();publicConfig=c;await updateBox(b=>{b.publicConfig=c;});}catch{publicConfig=box.publicConfig||{};}
 await checkServer();
 if(server.configured&&!box.email){try{const me=await api('me');await updateBox(b=>{b.email=me.email;b.usingLocal=true;});}catch{}}
 render();void sync();
 if('serviceWorker' in navigator){
  const registration=await navigator.serviceWorker.register('./sw.js');
  registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)toast('App update ready. Close and reopen when finished.');});});
 }
}
start().catch(error=>{app.innerHTML='<main class="welcome"><h1>Could not open saved data</h1><p>'+esc(error.message)+'</p><p>Check that private browsing is off and this phone has free storage.</p></main>';});
