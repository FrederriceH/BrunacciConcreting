import {emptyState,validate,calendarICS,invitationStatus} from '../public/domain.js';
const enc=new TextEncoder();
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const hash=async value=>hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function signedToken(env,id){
 const key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode(id)));
}
async function readState(env){
 const state=emptyState();
 const rows=await env.DB.prepare('SELECT kind,id,json,version FROM records').all();
 for(const r of rows.results)if(state[r.kind])state[r.kind][r.id]={...JSON.parse(r.json),version:r.version};
 const invites=await env.DB.prepare('SELECT id,json FROM invitations').all();
 state.invitations={};
 for(const r of invites.results){const i=JSON.parse(r.json);i.effectiveStatus=invitationStatus(i,state.events[i.eventId],state.jobs[state.events[i.eventId]?.jobId]);state.invitations[r.id]=i;}
 return state;
}
function sessionToken(request){return request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]||(request.headers.get('Cookie')||'').match(/(?:^|;\s*)brunacci_session=([a-f0-9]{64})(?:;|$)/)?.[1];}
function trusted(request,env){const origin=request.headers.get('Origin');return origin===new URL(request.url).origin||origin===env.WEB_ORIGIN;}
async function loggedIn(request,env){
 const token=sessionToken(request);
 if(!token)return false;
 return !!await env.DB.prepare('SELECT hash FROM sessions WHERE hash=? AND expires>?').bind(await hash(token),Date.now()).first();
}
export async function applyChanges(env,changes){
 if(!Array.isArray(changes)||changes.length>150)fail('Sync at most 150 changes at a time.');
 const accepted=[],conflicts=[];
 for(const change of changes){
  if(!Number.isSafeInteger(change.baseVersion)||change.baseVersion<0||change.id!==change.record?.id)fail('Invalid sync change.');
  validate(change.kind,change.record);
  const record={...change.record,version:change.baseVersion+1,updatedAt:new Date().toISOString()};
  let r;
  if(change.baseVersion===0)r=await env.DB.prepare('INSERT OR IGNORE INTO records(kind,id,json,version) VALUES(?,?,?,1)').bind(change.kind,change.id,JSON.stringify(record)).run();
  else r=await env.DB.prepare('UPDATE records SET json=?,version=version+1 WHERE kind=? AND id=? AND version=?').bind(JSON.stringify(record),change.kind,change.id,change.baseVersion).run();
  if(r.meta.changes)accepted.push({kind:change.kind,id:change.id,version:record.version});
  else conflicts.push({kind:change.kind,id:change.id});
 }
 return {accepted,conflicts,state:await readState(env)};
}
async function body(request,limit=1000000){
 if(Number(request.headers.get('Content-Length')||0)>limit)fail('Request is too large.',413);
 const raw=await request.text();if(enc.encode(raw).length>limit)fail('Request is too large.',413);
 try{return JSON.parse(raw);}catch{fail('Invalid JSON.');}
}
const configured=env=>!!(env.DB&&env.ADMIN_PASSWORD?.length>=12&&env.SESSION_SECRET?.length>=32&&env.ACCOUNT_EMAIL);
function htmlPage(content,status=200){
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brunacci Concreting</title><link rel="stylesheet" href="/style.css"><body class="guest"><main class="guest-card"><p class="eyebrow">BRUNACCI CONCRETING</p>'+content+'</main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
async function invitation(request,env,url){
 const token=url.pathname.split('/')[2],row=await env.DB.prepare('SELECT * FROM invitations WHERE token_hash=? AND expires>?').bind(await hash(token),Date.now()).first();
 if(!row)return htmlPage('<h1>Link unavailable</h1><p>This invitation has expired or was removed. Contact Brunacci Concreting for a new request.</p>',404);
 const inv=JSON.parse(row.json),state=await readState(env),event=state.events[inv.eventId],job=state.jobs[event?.jobId],person=state.contractors[inv.contractorId];
 const status=invitationStatus(inv,event,job);
 if(status==='cancelled')return htmlPage('<h1>Booking cancelled</h1><p>You are no longer assigned to this booking. Remove any old calendar entry.</p>');
 if(url.pathname.endsWith('/calendar.ics')){
  if(status!=='confirmed')return htmlPage('<h1>Confirm this booking first</h1>',409);
  const cfg={displayName:person?.name||'Work',titleTemplate:'Brunacci - {type}',shareLocation:true,shareCrew:false,shareNotes:false};
  return new Response(calendarICS(state,cfg,event.id),{headers:{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="brunacci-work.ics"','Cache-Control':'no-store'}});
 }
 if(request.method==='POST'){
  const form=await request.formData(),answer=form.get('answer');
  if(!['confirmed','declined'].includes(answer))fail('Choose accept or decline.');
  const updated={...inv,status:answer,start:event.start,end:event.end,type:event.type,jobId:event.jobId,address:job.address||'',respondedAt:new Date().toISOString()};
  await env.DB.prepare('UPDATE invitations SET json=? WHERE id=?').bind(JSON.stringify(updated),inv.id).run();
  return Response.redirect(url.origin+'/invite/'+token,303);
 }
 const fmt=value=>new Intl.DateTimeFormat('en-AU',{dateStyle:'full',timeStyle:'short',timeZone:'Australia/Sydney'}).format(new Date((()=>{return value;})()));
 const dates=escape(event.start.replace('T',' '))+' – '+escape(event.end.replace('T',' '));
 return htmlPage('<h1>'+escape(job.title)+'</h1><p>Hi '+escape(person?.name||'there')+', can you work this '+escape(event.type)+'?</p><dl><dt>When</dt><dd>'+dates+' (Sydney time)</dd><dt>Where</dt><dd>'+escape(job.address||'Location to be confirmed')+'</dd></dl><p class="badge">'+escape(status.replaceAll('-',' '))+'</p>'+(status==='needs-reconfirmation'?'<p>The booking has changed. Please confirm the details above again.</p>':'')+'<form method="post"><button name="answer" value="confirmed">Accept work</button><button class="secondary" name="answer" value="declined">Decline</button></form>'+(status==='confirmed'?'<p><a class="button" href="/invite/'+token+'/calendar.ics">Add to my calendar</a></p><p>Follow your calendar’s prompt to save the event. Changes will require an updated invitation.</p>':'')+'<p class="muted">This link is private to you. It shows this booking only.</p>');
}
async function dispatch(request,env,url){
 const data=await body(request),state=await readState(env),event=state.events[data.eventId],person=state.contractors[data.contractorId],job=state.jobs[event?.jobId];
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(data.id||''))fail('Invalid request ID.');
 if(!event||event.deleted||!person||person.deleted||!job||job.deleted||job.status==='cancelled'||!event.contractorIds.includes(person.id))fail('Select an active booking and assigned contractor.');
 if(data.email&&(!env.RESEND_API_KEY||!env.EMAIL_FROM))fail('Email is not configured. You can create and share a request link instead.',503);
 if(data.email&&!person.email)fail('Add an email address for this contractor.');
 const existing=await env.DB.prepare('SELECT json FROM invitations WHERE id=?').bind(data.id).first();
 let inv=existing?JSON.parse(existing.json):{id:data.id,eventId:event.id,contractorId:person.id,jobId:event.jobId,address:job.address||'',start:event.start,end:event.end,type:event.type,status:'pending',createdAt:new Date().toISOString(),delivery:'link'};
 if(existing&&(inv.eventId!==event.id||inv.contractorId!==person.id))fail('Request ID already used.',409);
 const token=await signedToken(env,data.id),link=url.origin+'/invite/'+token;
 if(!existing)await env.DB.prepare('INSERT INTO invitations(id,token_hash,event_id,contractor_id,json,expires) VALUES(?,?,?,?,?,?) ON CONFLICT(event_id,contractor_id) DO UPDATE SET id=excluded.id,token_hash=excluded.token_hash,json=excluded.json,expires=excluded.expires').bind(inv.id,await hash(token),event.id,person.id,JSON.stringify(inv),Date.now()+180*86400000).run();
 if(data.email&&inv.delivery!=='sent'){
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'brunacci-'+inv.id},body:JSON.stringify({from:env.EMAIL_FROM,to:[person.email],subject:'Work request: '+job.title,text:'Hi '+person.name+',\n\nCan you work this '+event.type+'?\n'+event.start.replace('T',' ')+' to '+event.end.replace('T',' ')+' (Sydney time)\n'+(job.address||'')+'\n\nView details and accept or decline:\n'+link+'\n\nBrunacci Concreting'})});
  if(!response.ok)fail('Email was not confirmed as sent. Retry this request or share its link.',502);
  inv={...inv,delivery:'sent'};await env.DB.prepare('UPDATE invitations SET json=? WHERE id=?').bind(JSON.stringify(inv),inv.id).run();
 }
 return json({invitation:inv,link});
}
function feedOptions(data){return {name:String(data.name||'Work calendar').slice(0,100),displayName:String(data.displayName||'Sam').slice(0,100),titleTemplate:String(data.titleTemplate||'{person} - Work').slice(0,200),shareLocation:!!data.shareLocation,shareCrew:!!data.shareCrew,shareNotes:!!data.shareNotes,eventTypes:['prep','pour','other'].filter(x=>(data.eventTypes||[]).includes(x)),jobIds:Array.isArray(data.jobIds)?data.jobIds.filter(x=>typeof x==='string'):[]};}
async function route(request,env){
 const url=new URL(request.url),path=url.pathname;
 if(request.method==='OPTIONS'&&path.startsWith('/api/')){if(!trusted(request,env))fail('Origin not allowed.',403);return new Response(null,{status:204});}
 if(!['GET','HEAD'].includes(request.method)&&!trusted(request,env))fail('Please use this app to submit changes.',403);
 if(path==='/api/status')return json({configured:configured(env),emailReady:!!(env.RESEND_API_KEY&&env.EMAIL_FROM),photosReady:!!env.PHOTOS,accountEmail:undefined});
 if(path.startsWith('/invite/')||path.startsWith('/calendar/')){
  if(!configured(env))return htmlPage('<h1>Setup required</h1><p>The app owner needs to finish cloud setup.</p>',503);
  if(path.startsWith('/invite/'))return invitation(request,env,url);
  const token=path.split('/')[2]?.replace(/\.ics$/,''),feed=await env.DB.prepare('SELECT json FROM feeds WHERE token_hash=? AND revoked=0').bind(await hash(token||'')).first();
  if(!feed)return new Response('Calendar unavailable',{status:404});
  return new Response(calendarICS(await readState(env),JSON.parse(feed.json)),{headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-cache','Referrer-Policy':'no-referrer'}});
 }
 if(path.startsWith('/api/')){
  if(!configured(env))fail('Cloud account setup is incomplete.',503);
  if(path==='/api/login'&&request.method==='POST'){
   const data=await body(request,10000),key=await hash(request.headers.get('CF-Connecting-IP')||'local');
   await env.DB.prepare('DELETE FROM login_attempts WHERE expires<?').bind(Date.now()).run();
   await env.DB.prepare('INSERT INTO login_attempts(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1').bind(key,Date.now()+3600000).run();
   const attempt=await env.DB.prepare('SELECT count FROM login_attempts WHERE key=?').bind(key).first();
   if(attempt.count>15)fail('Too many attempts. Try again in an hour.',429);
   const a=await hash(String(data.password)),b=await hash(env.ADMIN_PASSWORD);let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
   if(diff||String(data.email||'').toLowerCase().trim()!==env.ACCOUNT_EMAIL.toLowerCase().trim())fail('Email or password is incorrect.',401);
   const token=random();await env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()).run();
   await env.DB.prepare('INSERT INTO sessions(hash,expires) VALUES(?,?)').bind(await hash(token),Date.now()+30*86400000).run();
   return json({email:env.ACCOUNT_EMAIL,sessionToken:token},200,{'Set-Cookie':'brunacci_session='+token+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000'});
  }
  if(!await loggedIn(request,env))fail('Sign in to sync with your cloud account.',401);
  if(path==='/api/me')return json({email:env.ACCOUNT_EMAIL});
  if(path==='/api/logout'&&request.method==='POST'){
   const token=sessionToken(request);if(token)await env.DB.prepare('DELETE FROM sessions WHERE hash=?').bind(await hash(token)).run();
   return json({ok:true},200,{'Set-Cookie':'brunacci_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'});
  }
  if(path==='/api/state'&&request.method==='GET')return json({state:await readState(env)});
  if(path==='/api/sync'&&request.method==='POST'){const data=await body(request,2000000);return json(await applyChanges(env,data.changes));}
  if(path==='/api/invitations'&&request.method==='POST')return dispatch(request,env,url);
  if(path==='/api/feeds'&&request.method==='GET'){
   const rows=await env.DB.prepare('SELECT id,json FROM feeds WHERE revoked=0').all();
   return json({feeds:rows.results.map(r=>({id:r.id,...JSON.parse(r.json)}))});
  }
  if(path==='/api/feeds'&&request.method==='POST'){
   const data=await body(request,10000),token=random(),id=crypto.randomUUID();
   const cfg={name:String(data.name||'Work calendar').slice(0,100),displayName:String(data.displayName||'Sam').slice(0,100),titleTemplate:String(data.titleTemplate||'{person} - Work').slice(0,200),shareLocation:!!data.shareLocation,shareCrew:!!data.shareCrew,shareNotes:!!data.shareNotes,eventTypes:['prep','pour','other'].filter(x=>(data.eventTypes||[]).includes(x)),jobIds:Array.isArray(data.jobIds)?data.jobIds.filter(x=>typeof x==='string'):[]};
   await env.DB.prepare('INSERT INTO feeds(id,token_hash,json) VALUES(?,?,?)').bind(id,await hash(token),JSON.stringify(cfg)).run();
   return json({id,url:url.origin+'/calendar/'+token+'.ics'});
  }
  if(path.startsWith('/api/feeds/')&&request.method==='PUT'){const data=await body(request,10000);await env.DB.prepare('UPDATE feeds SET json=? WHERE id=? AND revoked=0').bind(JSON.stringify(feedOptions(data)),path.split('/').pop()).run();return json({ok:true});}
  if(path.startsWith('/api/feeds/')&&request.method==='DELETE'){
   await env.DB.prepare('UPDATE feeds SET revoked=1 WHERE id=?').bind(path.split('/').pop()).run();return json({ok:true});
  }
  if(path.startsWith('/api/files/')){
   if(!env.PHOTOS)fail('Photo storage is not configured.',503);
   const id=path.split('/').pop();if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))fail('Invalid file ID.');
   if(request.method==='PUT'){
    const type=request.headers.get('Content-Type')||'';
    if(!['image/jpeg','image/png','image/webp','image/heic','application/pdf'].includes(type))fail('Upload JPEG, PNG, WebP, HEIC or PDF files.');
    if(Number(request.headers.get('Content-Length')||0)>8388608)fail('Files must be smaller than 8 MB.',413);
    const buffer=await request.arrayBuffer();if(buffer.byteLength>8388608)fail('Files must be smaller than 8 MB.',413);
    const existing=await env.PHOTOS.head(id);
    if(existing&&existing.size!==buffer.byteLength)fail('File ID already exists.',409);
    if(!existing)await env.PHOTOS.put(id,buffer,{httpMetadata:{contentType:type}});
    return json({ok:true});
   }
   if(request.method==='GET'){
    const item=await env.PHOTOS.get(id);if(!item)fail('File not found.',404);
    return new Response(item.body,{headers:{'Content-Type':item.httpMetadata?.contentType||'application/octet-stream','Content-Disposition':item.httpMetadata?.contentType==='application/pdf'?'attachment':'inline','Cache-Control':'private, no-store'}});
   }
  }
  fail('Not found.',404);
 }
 return env.ASSETS.fetch(request);
}
export default {async fetch(request,env){
 let response;try{response=await route(request,env);}catch(error){response=json({error:error.status?error.message:'The server could not complete this request. Try again.'},error.status||500);}
 const h=new Headers(response.headers);
 if(env.WEB_ORIGIN&&request.headers.get('Origin')===env.WEB_ORIGIN){h.set('Access-Control-Allow-Origin',env.WEB_ORIGIN);h.set('Vary','Origin');h.set('Access-Control-Allow-Methods','GET, POST, PUT, DELETE, OPTIONS');h.set('Access-Control-Allow-Headers','Authorization, Content-Type');h.set('Access-Control-Max-Age','600');}
 h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer');h.set('X-Frame-Options','DENY');
 h.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://*.tile.openstreetmap.org; connect-src 'self' https://*.tile.openstreetmap.org; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h});
}};
