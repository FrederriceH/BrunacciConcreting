import {token,hash,escape,project,validateProjection,applyProjection,publicInvitations,feedICS,requestICS,enqueue,active} from './core.js';
import {localUTC} from '../public/domain.js';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(data,status=200)=>Response.json(data,{status,headers});
async function load(env){const row=await env.DB.prepare('SELECT revision, document FROM calendar WHERE id=1').first();if(!row)throw Error('Apply calendar database migrations first.');return {revision:row.revision,doc:JSON.parse(row.document)};}
async function change(env,fn){for(let tries=0;tries<6;tries++){const {revision,doc}=await load(env),value=await fn(doc);if(JSON.stringify(doc).length>1800000)throw Error('Calendar storage needs archiving.');const result=await env.DB.prepare('UPDATE calendar SET document=?,revision=revision+1 WHERE id=1 AND revision=?').bind(JSON.stringify(doc),revision).run();if(result.meta.changes===1)return {doc,value,revision:revision+1};}throw Object.assign(Error('Calendar busy. Try again.'),{status:409});}
function ready(env){return !!(env.RESEND_API_KEY&&env.MAIL_FROM&&env.OWNER_EMAIL&&env.PUBLIC_URL);}
function prune(doc){const keep=Date.now()-30*86400000;for(const [id,m] of Object.entries(doc.mail))if(['sent','superseded'].includes(m.state)&&Date.parse(m.createdAt)<keep)delete doc.mail[id];}
export async function deliver(env){
 if(!env.PUBLIC_URL){const saved=await load(env);env={...env,PUBLIC_URL:saved.doc.publicURL};}if(!ready(env))return;
 await change(env,doc=>{prune(doc);for(const inv of Object.values(doc.invitations)){const e=doc.events[inv.eventId],p=doc.people[inv.contractorId];if(inv.status!=='confirmed'||inv.autoConfirmed||!active(doc,e,p))continue;const hours=(Date.parse(localUTC(e.start))-Date.now())/3600000;if(hours>0&&hours<=24)enqueue(doc,inv,'reminder',new Date().toISOString());}});
 for(let count=0;count<15;count++){
  const lease=token(),now=Date.now();
  const claimed=await change(env,doc=>{const item=Object.values(doc.mail).find(m=>m.state==='pending'&&(!m.leaseUntil||m.leaseUntil<now)&&(!m.nextAttempt||m.nextAttempt<now));if(!item)return null;if(now-Date.parse(item.createdAt)>20*3600000||item.attempts>=5){item.state='failed';return null;}const inv=doc.invitations[item.invitationId];if(!inv||inv.sequence!==item.sequence||inv.status==='cancelled'&&item.kind!=='cancel'){item.state='superseded';return null;}item.lease=lease;item.leaseUntil=now+300000;item.attempts++;return structuredClone(item);});
  const item=claimed.value;if(!item)break;const {doc}=await load(env),inv=doc.invitations[item.invitationId],event=doc.events[inv.eventId],job=doc.jobs[inv.jobId],url=env.PUBLIC_URL.replace(/\/$/,'');
  let failure='';try{
   const label={invite:'Work request',update:'Work request updated',cancel:'Work cancelled',reminder:'Work reminder'}[item.kind],reply=url+'/r/'+inv.token;
   const text=label+' · '+job.title+'\n'+event.start.replace('T',' ')+' – '+event.end.replace('T',' ')+' (Sydney time)\n'+(job.address||'')+'\n'+(item.kind==='cancel'?'This day has been cancelled.':'Respond: '+reply+'\nCalendar: '+reply+'/calendar.ics');
   const ics=requestICS(doc,inv,url,env.OWNER_EMAIL),bytes=new TextEncoder().encode(ics);let encoded='';for(const b of bytes)encoded+=String.fromCharCode(b);
   const response=await (env.EMAIL_FETCH||fetch)('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'brunacci-'+await hash(item.id+':'+(item.retryGeneration||0))},body:JSON.stringify({from:env.MAIL_FROM,to:[inv.email],reply_to:env.OWNER_EMAIL,subject:label+' · '+job.title,text,html:'<h2>'+escape(label+' · '+job.title)+'</h2><p>'+escape(event.start.replace('T',' ')+' – '+event.end.replace('T',' ')+' (Sydney time)')+'</p><p>'+escape(job.address)+'</p>'+(item.kind==='cancel'?'<p>This day has been cancelled.</p>':'<p><a href="'+escape(reply)+'">Accept, Maybe or Decline</a></p><p>Use this link to send your response to Brunacci.</p>'),attachments:[{filename:'work.ics',content:btoa(encoded),content_type:'text/calendar; method='+(item.kind==='cancel'?'CANCEL':'PUBLISH')}]})});
   if(!response.ok)throw Error('Email provider returned '+response.status);
  }catch(error){failure=error.message;}
  await change(env,doc=>{const current=doc.mail[item.id];if(!current||current.lease!==lease)return;current.leaseUntil=0;if(failure){current.error=failure;current.nextAttempt=Date.now()+Math.min(3600000,60000*2**current.attempts);if(current.attempts>=5)current.state='failed';}else{current.state='sent';current.sentAt=new Date().toISOString();const i=doc.invitations[item.invitationId];if(i&&i.sequence===item.sequence)i.sentAt=current.sentAt;}});
 }
}
const page=(title,body,status=200)=>new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+'</title><style>body{font:16px/1.5 system-ui;background:#f3f4ef;color:#203730;margin:0;padding:24px}main{max-width:480px;margin:10vh auto;background:white;padding:24px;border-radius:18px}button,a{display:inline-block;padding:12px;margin:5px;border-radius:9px;border:0;background:#284a38;color:white}h1{font-size:25px}p{white-space:pre-wrap}</style><main><h1>'+escape(title)+'</h1>'+body+'</main></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
async function route(request,env,ctx){
 const url=new URL(request.url),path=url.pathname;
 if(path.startsWith('/api/')){
  if(!env.ADMIN_KEY||env.ADMIN_KEY.length<32)throw Object.assign(Error('Set the calendar administrator key.'),{status:503});
  if(await hash(request.headers.get('Authorization')||'')!==await hash('Bearer '+env.ADMIN_KEY))return json({error:'Calendar access key is incorrect.'},401);
  if(!env.PUBLIC_URL){await change(env,d=>{d.publicURL=url.origin;});env.PUBLIC_URL=url.origin;}
  if(path==='/api/status'&&request.method==='GET'){const {doc}=await load(env);return json({ok:true,emailReady:ready(env),pending:Object.values(doc.mail).filter(m=>m.state==='pending').length,failed:Object.values(doc.mail).filter(m=>m.state==='failed').length});}
  if(path==='/api/retry'&&request.method==='POST'){const result=await change(env,doc=>{let count=0;for(const m of Object.values(doc.mail)){if(m.state!=='failed')continue;const inv=doc.invitations[m.invitationId];if(!inv||inv.sequence!==m.sequence){m.state='superseded';continue;}m.state='pending';m.retryGeneration=(m.retryGeneration||0)+1;m.attempts=0;m.createdAt=new Date().toISOString();m.nextAttempt=0;m.leaseUntil=0;count++;}return count;});ctx.waitUntil(deliver(env).catch(()=>{}));return json({queued:result.value});}
  if(path==='/api/sync'&&request.method==='POST'){
   const text=await request.text();if(text.length>950000)return json({error:'Calendar sync is too large.'},413);const input=validateProjection(JSON.parse(text));
   const {doc}=await change(env,d=>applyProjection(d,input,env.OWNER_EMAIL||''));ctx.waitUntil(deliver(env).catch(()=>{}));
   return json({calendar:project(doc),invitations:publicInvitations(doc),feeds:Object.values(doc.feeds).map(f=>({id:f.id,url:env.PUBLIC_URL.replace(/\/$/,'')+'/feeds/'+f.token+'.ics'})),emailReady:ready(env),failed:Object.values(doc.mail).filter(m=>m.state==='failed').length});
  }
  return json({error:'Unknown calendar action.'},404);
 }
 const feedMatch=path.match(/^\/feeds\/([a-f0-9]{64})\.ics$/);
 if(feedMatch&&request.method==='GET'){const {doc}=await load(env),f=Object.values(doc.feeds).find(f=>f.token===feedMatch[1]&&!f.deleted);if(!f)return page('Calendar unavailable','<p>This calendar link was removed.</p>',404);const ics=feedICS(doc,f);return new Response(ics,{headers:{...headers,'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="work.ics"',ETag:'"'+await hash(ics)+'"'}});}
 const match=path.match(/^\/r\/([a-f0-9]{64})(\/calendar\.ics)?$/);
 if(match){const {doc}=await load(env);env={...env,PUBLIC_URL:env.PUBLIC_URL||doc.publicURL};const inv=Object.values(doc.invitations).find(i=>i.token===match[1]);if(!inv)return page('Request unavailable','<p>This request was replaced or removed. Contact Brunacci Concreting for the latest details.</p>',404);
  if(match[2]&&request.method==='GET'){return new Response(requestICS(doc,inv,env.PUBLIC_URL,env.OWNER_EMAIL),{headers:{...headers,'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="work.ics"'}});}
  if(request.method==='POST'){
   if(request.headers.get('Origin')!==url.origin)return page('Request denied','<p>Open the request link and try again.</p>',403);
   const body=await request.text();if(body.length>2000)return page('Invalid response','',400);const status=new URLSearchParams(body).get('response');if(!['confirmed','tentative','declined'].includes(status))return page('Invalid response','',400);
   const result=await change(env,d=>{const current=Object.values(d.invitations).find(i=>i.token===match[1]);if(!current||current.status==='cancelled')return false;if(current.status!==status)d.icalRevision=(d.icalRevision||0)+1;current.status=status;current.updatedAt=new Date().toISOString();return true;});
   return page(result.value?'Response saved':'Request cancelled','<p>'+(result.value?escape({confirmed:'Accepted',tentative:'Maybe',declined:'Declined'}[status]):'This day is no longer booked.')+'</p>'+(result.value&&status!=='declined'?'<a href="'+path+'/calendar.ics">Add to calendar</a>':''),result.value?200:409);
  }
  if(request.method!=='GET')return new Response(null,{status:405,headers});
  const job=doc.jobs[inv.jobId],event=doc.events[inv.eventId],personal=doc.feeds['crew_'+inv.contractorId],subscribe=personal?'<a href="'+escape(env.PUBLIC_URL.replace(/^https:/,'webcal:')+'/feeds/'+personal.token+'.ics')+'">Subscribe to my work calendar</a>':'';return page(inv.status==='cancelled'?'Work cancelled':job.title,'<p>'+escape(event.type+' · '+event.start.replace('T',' ')+' – '+event.end.replace('T',' ')+' (Sydney time)\n'+job.address)+'</p><p>Response: '+escape(inv.status)+'</p>'+(inv.status==='cancelled'?'':'<form method="post"><button name="response" value="confirmed">Accept</button><button name="response" value="tentative">Maybe</button><button name="response" value="declined">Decline</button></form><a href="'+path+'/calendar.ics">Add to calendar</a>'+subscribe));
 }
 return page('Brunacci Calendar','<p>Open your work-request link, or connect this calendar service from the Brunacci app.</p>');
}
export default {
 async fetch(request,env,ctx){const origin=request.headers.get('Origin'),allowed=origin&&origin===env.APP_ORIGIN;let response;
  if(request.method==='OPTIONS')response=new Response(null,{status:204});else try{response=await route(request,{...env},ctx);}catch(error){response=json({error:error.status?error.message:'Calendar request could not complete. Check setup and try again.'},error.status||400);}
  response=new Response(response.body,response);if(allowed){response.headers.set('Access-Control-Allow-Origin',origin);response.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');response.headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');response.headers.set('Vary','Origin');}return response;
 },
 async scheduled(controller,env,ctx){ctx.waitUntil(deliver(env));}
};
