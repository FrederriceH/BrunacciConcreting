import {calendarICS,localUTC,foldLine} from '../public/domain.js';
export const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
export const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
export const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function project(state){
 const out={events:{},people:{},jobs:{},feeds:{}};
 for(const [id,e] of Object.entries(state.events||{}))out.events[id]={id,jobId:e.jobId,type:e.type,start:e.start,end:e.end,contractorIds:e.contractorIds,deleted:!!e.deleted,updatedAt:e.updatedAt||''};
 for(const [id,p] of Object.entries(state.contractors||state.people||{}))out.people[id]={id,name:p.name,email:p.email||'',deleted:!!p.deleted,updatedAt:p.updatedAt||''};
 for(const [id,j] of Object.entries(state.jobs||{}))out.jobs[id]={id,title:j.title,address:j.address||'',status:j.status,deleted:!!j.deleted,updatedAt:j.updatedAt||''};
 for(const [id,f] of Object.entries(state.feeds||{}))out.feeds[id]={id,name:f.name||'Work',displayName:f.displayName||'Sam',titleTemplate:f.titleTemplate||'{person} - Work',eventTypes:f.eventTypes||['excavate','prep','pour'],jobIds:f.jobIds||[],shareLocation:!!f.shareLocation,deleted:!!f.deleted,updatedAt:f.updatedAt||''};
 return out;
}
export function validateProjection(input){
 if(!input||JSON.stringify(input).length>900000)throw Error('Calendar sync is too large.');
 const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
 for(const kind of ['events','people','jobs','feeds']){
  if(!input[kind]||typeof input[kind]!=='object'||Array.isArray(input[kind])||Object.keys(input[kind]).length>2000)throw Error('Invalid '+kind);
  for(const [key,r] of Object.entries(input[kind])){if(!id(key)||!r||r.id!==key)throw Error('Invalid record ID.');if(r.updatedAt&&!Number.isFinite(Date.parse(r.updatedAt)))throw Error('Invalid modification date.');}
 }
 for(const e of Object.values(input.events)){if(!id(e.jobId)||!Array.isArray(e.contractorIds)||e.contractorIds.length>50||e.contractorIds.some(c=>!id(c)))throw Error('Invalid crew.');if(localUTC(e.start)>=localUTC(e.end))throw Error('Invalid day times.');if(!['excavate','prep','pour','other'].includes(e.type))throw Error('Invalid work type.');}
 for(const p of Object.values(input.people))if(typeof p.name!=='string'||p.name.length>180||p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||p.email?.length>254)throw Error('Invalid contractor.');
 for(const j of Object.values(input.jobs))if(typeof j.title!=='string'||j.title.length>180||typeof j.address!=='string'||j.address.length>1000)throw Error('Invalid job.');
 return project(input);
}
export const signature=(e,p)=>JSON.stringify([e.start,e.end,e.type,e.jobId,p.email.toLowerCase()]);
export function active(doc,e,p){const j=doc.jobs[e?.jobId];return !!(e&&!e.deleted&&j&&!j.deleted&&!['cancelled','rejected'].includes(j.status)&&p&&!p.deleted&&p.email&&e.contractorIds.includes(p.id));}
export function enqueue(doc,inv,kind,now){
 const id=inv.id+':'+inv.sequence+':'+kind;if(doc.mail[id])return;
 doc.mail[id]={id,invitationId:inv.id,sequence:inv.sequence,kind,createdAt:now,attempts:0,state:'pending'};
}
export async function applyProjection(doc,input,ownerEmail,now=new Date().toISOString()){
 for(const kind of ['events','people','jobs'])for(const [id,r] of Object.entries(input[kind])){const old=doc[kind][id];if(old?.updatedAt&&r.updatedAt<old.updatedAt)continue;if(old?.updatedAt&&old.updatedAt===r.updatedAt&&JSON.stringify(old)!==JSON.stringify(r))throw Object.assign(Error('Calendar record changed on another device. Refresh backup before retrying.'),{status:409});if(JSON.stringify(old)!==JSON.stringify(r))doc.icalRevision=(doc.icalRevision||0)+1;doc[kind][id]=r;}
 // Absence is never deletion: restoring a phone cannot erase server records.
 for(const [id,f] of Object.entries(input.feeds)){const old=doc.feeds[id];if(old?.updatedAt&&f.updatedAt<old.updatedAt||old?.deleted&&!f.deleted&&f.updatedAt<=old.updatedAt)continue;doc.feeds[id]={...f,token:old?.token||token()};}
 for(const inv of Object.values(doc.invitations)){
  const e=doc.events[inv.eventId],p=doc.people[inv.contractorId];
  if(!active(doc,e,p)&&inv.status!=='cancelled'){inv.status='cancelled';inv.sequence++;inv.updatedAt=now;for(const m of Object.values(doc.mail))if(m.invitationId===inv.id&&m.state==='pending')m.state='superseded';if(inv.sentAt&&!inv.autoConfirmed)enqueue(doc,inv,'cancel',now);}
 }
 for(const e of Object.values(doc.events))for(const id of new Set(e.contractorIds||[])){
  const p=doc.people[id];if(!active(doc,e,p))continue;
  const key=await hash(e.id+':'+p.id),old=doc.invitations[key],sig=signature(e,p);
  if(old?.signature===sig&&old.status!=='cancelled')continue;
  if(localUTC(e.end)<now)continue;
  if(old)for(const m of Object.values(doc.mail))if(m.invitationId===key&&m.state==='pending')m.state='superseded';
  const inv={id:key,eventId:e.id,contractorId:p.id,jobId:e.jobId,start:e.start,end:e.end,type:e.type,email:p.email,signature:sig,token:token(),sequence:(old?.sequence||0)+1,status:p.email.toLowerCase()===ownerEmail.trim().toLowerCase()?'confirmed':'pending',autoConfirmed:p.email.toLowerCase()===ownerEmail.trim().toLowerCase(),updatedAt:now,sentAt:old?.sentAt||null};
  doc.invitations[key]=inv;const feedID='crew_'+p.id;if(!doc.feeds[feedID])doc.feeds[feedID]={id:feedID,name:p.name+' · Work',displayName:p.name,titleTemplate:'{job} · {type}',shareLocation:true,eventTypes:['excavate','prep','pour','other'],contractorId:p.id,token:token()};if(!inv.autoConfirmed)enqueue(doc,inv,old?.sentAt?'update':'invite',now);
 }
 return doc;
}
export function publicInvitations(doc){return Object.values(doc.invitations).map(i=>({id:i.id,eventId:i.eventId,contractorId:i.contractorId,jobId:i.jobId,start:i.start,end:i.end,type:i.type,status:i.status,autoConfirmed:i.autoConfirmed,personEmail:i.email,createdAt:i.updatedAt,delivery:i.autoConfirmed?'self':Object.values(doc.mail).some(m=>m.invitationId===i.id&&m.sequence===i.sequence&&m.state==='failed')?'failed':i.sentAt?'sent':'queued'}));}
export function feedICS(doc,feed){
 const events={};for(const [id,e] of Object.entries(doc.events)){if(feed.contractorId&&!e.contractorIds.includes(feed.contractorId))continue;const inv=feed.contractorId?Object.values(doc.invitations).find(i=>i.eventId===id&&i.contractorId===feed.contractorId):null;events[id]={...e,deleted:e.deleted||!!feed.contractorId&&inv?.status!=='confirmed',version:doc.icalRevision||0,updatedAt:inv?.updatedAt||e.updatedAt};}return calendarICS({events,jobs:doc.jobs,contractors:doc.people},feed);
}
export function requestICS(doc,inv,publicURL,ownerEmail){
 const e=doc.events[inv.eventId],j=doc.jobs[inv.jobId],cfg={displayName:'Brunacci',titleTemplate:'{job} · {type}',shareLocation:true,eventTypes:['excavate','prep','pour','other']};
 let ics=calendarICS({events:{[e.id]:{...e,deleted:e.deleted||inv.status==='cancelled'}},jobs:{[j.id]:j},contractors:doc.people},cfg,e.id,inv.status==='cancelled'?'CANCEL':'PUBLISH');
 ics=ics.replace(/SEQUENCE:\d+/, 'SEQUENCE:'+(doc.icalRevision||inv.sequence)).replace('END:VEVENT',foldLine('URL:'+publicURL+'/r/'+inv.token)+'\r\nEND:VEVENT');return ics;
}
