import {localUTC,invitationStatus} from './domain.js';
export function googleEventURL(event,job,people){
 const stamp=v=>localUTC(v).replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const guests=[...new Set((event.contractorIds||[]).map(id=>people[id]).filter(p=>p&&!p.deleted&&p.email).map(p=>p.email))];
 const params=new URLSearchParams({action:'TEMPLATE',text:'Brunacci · '+event.type+' · '+job.title,dates:stamp(event.start)+'/'+stamp(event.end),ctz:'Australia/Sydney',location:job.address||''});
 if(guests.length)params.set('add',guests.join(','));
 return 'https://calendar.google.com/calendar/render?'+params;
}
export const responseStatus=value=>({accepted:'confirmed',declined:'declined',tentative:'pending',needsAction:'pending'}[value]||'pending');
export function requestPayload(event,job,person,id){
 return {summary:'Brunacci · '+(event.type==='excavate'?'Excavate':event.type==='pour'?'Pour':event.type==='prep'?'Prep':'Work')+' · '+job.title,location:job.address||'',start:{dateTime:localUTC(event.start),timeZone:'Australia/Sydney'},end:{dateTime:localUTC(event.end),timeZone:'Australia/Sydney'},attendees:[{email:person.email,responseStatus:'needsAction'}],guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,extendedProperties:{private:{brunacciKind:'request',brunacciId:id}}};
}
export function sharedPayload(event,job,profile,people){
 const text=String(profile.titleTemplate||'{person} - Work').replace(/\{(person|job|type)\}/g,(_,k)=>({person:profile.displayName||'Sam',job:job.title,type:event.type==='excavate'?'Excavate':event.type==='prep'?'Prep':event.type==='pour'?'Pour':'Work'}[k]));
 const notes=[];if(profile.shareCrew)notes.push('Crew: '+event.contractorIds.map(id=>people[id]?.name).filter(Boolean).join(', '));if(profile.shareNotes&&job.notes)notes.push(job.notes);
 return {summary:text,location:profile.shareLocation?job.address||'':'',description:notes.join('\n'),start:{dateTime:localUTC(event.start),timeZone:'Australia/Sydney'},end:{dateTime:localUTC(event.end),timeZone:'Australia/Sydney'},attendees:[{email:profile.email}],guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,extendedProperties:{private:{brunacciKind:'shared',brunacciId:profile.id}}};
}
async function eventID(text){return 'b'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');}
export class GoogleCalendar{
 constructor(clientId,fetcher=(...args)=>fetch(...args)){this.clientId=clientId;this.fetcher=fetcher;this.token='';this.expires=0;}
 get connected(){return !!this.bridge||!!this.token&&Date.now()<this.expires;}
 get remembered(){try{return !!this.bridge||!!localStorage.getItem('brunacci-calendar-connected');}catch{return false;}}
 restore(){try{const b=JSON.parse(localStorage.getItem('brunacci-calendar-bridge')||'null');if(b&&/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(b.url)&&/^[a-f0-9]{64}$/.test(b.key))this.bridge=b;}catch{}try{const s=JSON.parse(localStorage.getItem('brunacci-calendar-session')||sessionStorage.getItem('brunacci-calendar-session')||'null');if(s?.client===this.clientId()&&typeof s.token==='string'&&s.token&&Number.isFinite(s.expires)&&s.expires>Date.now()){this.token=s.token;this.expires=s.expires;this.remember();}else if(s){localStorage.removeItem('brunacci-calendar-session');sessionStorage.removeItem('brunacci-calendar-session');}}catch{}}
 remember(){try{localStorage.setItem('brunacci-calendar-session',JSON.stringify({client:this.clientId(),token:this.token,expires:this.expires}));localStorage.setItem('brunacci-calendar-connected','1');}catch{}}
 forget(){this.bridge=null;this.token='';this.expires=0;try{sessionStorage.removeItem('brunacci-calendar-session');localStorage.removeItem('brunacci-calendar-session');localStorage.removeItem('brunacci-calendar-connected');localStorage.removeItem('brunacci-calendar-bridge');}catch{}}
 connect(){
  if(!this.clientId())return Promise.reject(Error('Set a Google Calendar client ID under Calendar options first.'));
  if(!window.google?.accounts?.oauth2)return Promise.reject(Error('Calendar sign-in is loading. Try again.'));
  return new Promise((resolve,reject)=>{
   const client=window.google.accounts.oauth2.initTokenClient({client_id:this.clientId(),scope:'https://www.googleapis.com/auth/calendar.events',callback:response=>{if(response.error){reject(Error(response.error));return;}this.bridge=null;try{localStorage.removeItem('brunacci-calendar-bridge');}catch{}this.token=response.access_token;this.expires=Date.now()+(Number(response.expires_in)||3600)*1000-60000;this.remember();resolve();},error_callback:()=>reject(Error('Calendar sign-in was cancelled.'))});
   client.requestAccessToken({prompt:''});
  });
 }
 async connectBridge(url,key){
  url=url.trim();key=key.trim().toLowerCase();
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||!/^[a-f0-9]{64}$/.test(key))throw Error('Check the deployment URL and 64-character connection key.');
  const next={url,key};await this.bridgeCall(next,'ping',{});this.bridge=next;
  try{localStorage.setItem('brunacci-calendar-bridge',JSON.stringify(next));}catch{}
 }
 async bridgeCall(bridge,path,options){
  const r=await this.fetcher(bridge.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({key:bridge.key,path,method:options.method||'GET',payload:options.body?JSON.parse(options.body):null}),credentials:'omit',redirect:'follow',signal:AbortSignal.timeout(30000)});
  let result;try{result=await r.json();}catch{throw Error('Calendar bridge did not return a response. Check deployment permissions.');}
  if(!r.ok||!result.ok)throw Object.assign(Error(result.error||'Calendar bridge request failed.'),{status:result.status||r.status});
  return result.data||{};
 }
 async call(path,options={}){
  if(this.bridge)return this.bridgeCall(this.bridge,path,options);
  if(!this.connected)throw Error('Connect Google Calendar first.');
  const response=await this.fetcher('https://www.googleapis.com/calendar/v3/calendars/primary/events'+path,{...options,signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json'}});
  if(response.status===401){this.token='';try{sessionStorage.removeItem('brunacci-calendar-session');localStorage.removeItem('brunacci-calendar-session');}catch{}throw Error('Reconnect Google Calendar.');}
  if(!response.ok){let error;try{error=(await response.json()).error?.message;}catch{}throw Object.assign(Error(error||'Calendar could not update.'),{status:response.status});}
  return response.status===204?{}:response.json();
 }
 async put(id,payload){
  let old;try{old=await this.call('/'+id);}catch(e){if(e.status!==404&&e.status!==410)throw e;}
  if(old?.status==='cancelled')return this.call('?sendUpdates=all',{method:'POST',body:JSON.stringify({...payload,id:await eventID(id+JSON.stringify(payload))})});
  if(old){
   if(payload.extendedProperties?.private?.brunacciKind==='shared'){
    const sameGuest=old.attendees?.some(a=>a.email?.toLowerCase()===payload.attendees[0].email.toLowerCase());
    const timeChanged=new Date(old.start?.dateTime).getTime()!==new Date(payload.start.dateTime).getTime()||new Date(old.end?.dateTime).getTime()!==new Date(payload.end.dateTime).getTime();
    const patch={...payload};if(sameGuest)delete patch.attendees;
    if(!timeChanged){delete patch.start;delete patch.end;}
    return this.call('/'+id+'?sendUpdates='+(timeChanged||!sameGuest?'all':'none'),{method:'PATCH',body:JSON.stringify(patch)});
   }
   return this.call('/'+id+'?sendUpdates=all',{method:'PATCH',body:JSON.stringify(payload)});
  }
  return this.call('?sendUpdates=all',{method:'POST',body:JSON.stringify({...payload,id})});
 }
 async remove(id){try{await this.call('/'+id+'?sendUpdates=all',{method:'DELETE'});}catch(e){if(e.status!==404&&e.status!==410)throw e;}}
 async invite(data,state){
  const event=state.events[data.eventId],job=state.jobs[event?.jobId],person=state.contractors[data.contractorId];
  if(!event||event.deleted||!job||job.deleted||job.status==='cancelled'||!person||person.deleted||!event.contractorIds.includes(person.id))throw Error('Choose an active booking and contractor.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email||''))throw Error('Add this contractor’s email address first.');
  const previous=Object.values(state.invitations||{}).filter(i=>i.eventId===event.id&&i.contractorId===person.id).sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''))[0];
  const remoteId=previous?.googleId||await eventID('request:'+event.id+':'+person.id);
  const result=await this.put(remoteId,requestPayload(event,job,person,data.id));
  return {invitation:{id:previous?.id||data.id,eventId:event.id,contractorId:person.id,jobId:job.id,address:job.address||'',start:event.start,end:event.end,type:event.type,status:responseStatus(result.attendees?.find(a=>a.email?.toLowerCase()===person.email.toLowerCase())?.responseStatus),createdAt:new Date().toISOString(),personEmail:person.email,jobTitle:job.title,googleId:result.id,delivery:'sent'},link:result.htmlLink||''};
 }
 async synchronize(state){
  const changes=[];this.warning='';
  for(const inv of Object.values(state.invitations||{})){
   const event=state.events[inv.eventId],job=state.jobs[event?.jobId],person=state.contractors[inv.contractorId];
   if(!inv.googleId)continue;
   const effective=(!person||person.deleted||!person.email)?'cancelled':invitationStatus(inv,event,job);
   if(effective==='cancelled'){
    if(inv.status!=='cancelled'){await this.remove(inv.googleId);changes.push({kind:'invitations',record:{...inv,status:'cancelled',assignmentRemoved:true}});}
    continue;
   }
   if(inv.status!=='cancelled'&&(effective==='needs-reconfirmation'||(inv.personEmail&&inv.personEmail!==person.email))){
    const updated=await this.invite({id:inv.id,eventId:inv.eventId,contractorId:inv.contractorId},state);
    changes.push({kind:'invitations',record:updated.invitation});continue;
   }
   if(inv.status==='cancelled')continue;
   let remote;try{remote=await this.call('/'+inv.googleId);}catch(e){if(e.status===404||e.status===410){if(inv.status!=='cancelled')changes.push({kind:'invitations',record:{...inv,status:'cancelled'}});continue;}throw e;}
   const status=remote.status==='cancelled'?'cancelled':responseStatus(remote.attendees?.find(a=>a.email?.toLowerCase()===person?.email?.toLowerCase())?.responseStatus);
   const address=job.address||'';
   const metadata={};if(inv.address!==address)metadata.location=address;if(inv.jobTitle&&inv.jobTitle!==job.title)metadata.summary=requestPayload(event,job,person,inv.id).summary;
   if(status!=='cancelled'&&Object.keys(metadata).length)await this.call('/'+inv.googleId+'?sendUpdates=none',{method:'PATCH',body:JSON.stringify(metadata)});
   if(status!==inv.status||Object.keys(metadata).length)changes.push({kind:'invitations',record:{...inv,status,address,jobTitle:job.title}});
  }
  const known=new Map(Object.values(state.invitations||{}).map(i=>[i.eventId+':'+i.contractorId,i]));
  for(const event of Object.values(state.events||{})){
   const job=state.jobs[event.jobId];if(event.deleted||!job||job.deleted||job.status==='cancelled'||localUTC(event.end)<new Date().toISOString())continue;
   for(const id of new Set(event.contractorIds||[])){
    const person=state.contractors[id],key=event.id+':'+id,old=known.get(key);if(!person||person.deleted||old&&!old.assignmentRemoved)continue;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email||'')){this.warning='Some assigned contractors need email addresses before invitations can be sent.';continue;}
    try{const result=await this.invite({id:old?.id||await eventID(key),eventId:event.id,contractorId:id},state);changes.push({kind:'invitations',record:result.invitation});}catch(error){if(!this.connected)throw error;this.warning='Some invitations could not be sent: '+error.message;}
   }
  }
  for(const profile of Object.values(state.feeds||{})){
   if(profile.shareToken)continue;
   const next={...profile,remote:{...(profile.remote||{})}},keep=new Set();let changed=false;
   for(const event of Object.values(state.events||{})){
    const job=state.jobs[event.jobId],valid=!profile.deleted&&!event.deleted&&job&&!job.deleted&&job.status!=='cancelled'&&(profile.eventTypes||[]).includes(event.type)&&(!(profile.jobIds||[]).length||profile.jobIds.includes(job.id));
    if(!valid)continue;
    const old=next.remote[event.id];
    if(!old&&localUTC(event.end)<new Date().toISOString())continue;
    keep.add(event.id);
    const payload=sharedPayload(event,job,profile,state.contractors),signature=await eventID(JSON.stringify(payload));
    if(old?.signature===signature)continue;
    const result=await this.put(old?.googleId||await eventID('share:'+profile.id+':'+event.id),payload);
    next.remote[event.id]={googleId:result.id,signature};changed=true;
   }
   for(const [id,remote] of Object.entries(next.remote)){if(keep.has(id))continue;await this.remove(remote.googleId);delete next.remote[id];changed=true;}
   if(changed)changes.push({kind:'feeds',record:next});
  }
  return changes;
 }
}
