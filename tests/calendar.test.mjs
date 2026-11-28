import test from 'node:test';import assert from 'node:assert/strict';
import {GoogleCalendar,requestPayload,sharedPayload,responseStatus,googleEventURL} from '../public/google-calendar.js';
import {emptyState} from '../public/domain.js';
function fixture(){const state=emptyState();state.jobs.j={id:'j',title:'Driveway',address:'1 Work Rd',notes:'PRIVATE',status:'planned'};state.contractors.c={id:'c',name:'Pat',email:'pat@example.com',rate:500};state.events.e={id:'e',jobId:'j',type:'prep',start:'2099-12-02T07:00',end:'2099-12-02T15:00',contractorIds:['c']};return state;}
function calendar(){const remote=new Map(),calls=[];const client=new GoogleCalendar(()=>'',async(url,options)=>{calls.push({url,...options});const u=new URL(url),id=u.pathname.split('/events/')[1];
 if(options.method==='POST'){const data=JSON.parse(options.body);remote.set(data.id,{...data,htmlLink:'https://calendar.google.com/event'});return Response.json(remote.get(data.id));}
 if(options.method==='PATCH'){const data=JSON.parse(options.body);remote.set(id,{...remote.get(id),...data,id});return Response.json(remote.get(id));}
 if(options.method==='DELETE'){remote.delete(id);return new Response(null,{status:204});}
 return remote.has(id)?Response.json(remote.get(id)):Response.json({error:{message:'Not found'}},{status:404});
 });client.token='calendar-token';client.expires=Date.now()+3600000;return {client,remote,calls};}
test('calendar payloads share only selected fields',()=>{const s=fixture(),p={id:'f',email:'wife@example.com',displayName:'Sam',titleTemplate:'{person} - Work',shareLocation:true,shareCrew:false,shareNotes:false},out=sharedPayload(s.events.e,s.jobs.j,p,s.contractors);
 assert.equal(out.summary,'Sam - Work');assert.equal(out.location,'1 Work Rd');assert.ok(!JSON.stringify(out).includes('PRIVATE'));assert.ok(!JSON.stringify(out).includes('500'));assert.ok(!JSON.stringify(out).includes('Pat'));
});
test('Google sends contractor invitations and accepted responses become confirmed',async()=>{
 const {client,remote,calls}=calendar(),s=fixture();const result=await client.invite({id:'i',eventId:'e',contractorId:'c'},s);s.invitations.i=result.invitation;
 assert.ok(calls.some(c=>c.method==='POST'&&c.url.endsWith('sendUpdates=all')));
 remote.get(result.invitation.googleId).attendees[0].responseStatus='accepted';
 const updates=await client.synchronize(s);assert.equal(updates[0].record.status,'confirmed');
});
test('rescheduling sends an updated invite and requires a new response',async()=>{
 const {client,calls}=calendar(),s=fixture();const created=await client.invite({id:'i',eventId:'e',contractorId:'c'},s);s.invitations.i={...created.invitation,status:'confirmed'};s.events.e.start='2099-12-03T07:00';s.events.e.end='2099-12-03T15:00';
 const changes=await client.synchronize(s);assert.equal(changes[0].record.start,s.events.e.start);assert.equal(changes[0].record.status,'pending');assert.ok(calls.some(c=>c.method==='PATCH'&&c.url.includes('sendUpdates=all')));
});
test('shared calendar updates are idempotent and removed sharing cancels entries',async()=>{
 const {client,calls}=calendar(),s=fixture();s.events.e.contractorIds=[];s.feeds.f={id:'f',email:'wife@example.com',displayName:'Sam',titleTemplate:'Sam - Work',eventTypes:['prep'],jobIds:[],remote:{}};
 const changes=await client.synchronize(s);s.feeds.f=changes[0].record;const count=calls.filter(c=>c.method==='POST').length;
 assert.equal((await client.synchronize(s)).length,0);assert.equal(calls.filter(c=>c.method==='POST').length,count);
 s.feeds.f.deleted=true;const removed=await client.synchronize(s);assert.deepEqual(removed[0].record.remote,{});assert.ok(calls.some(c=>c.method==='DELETE'));
});

test('assigned crew are automatically invited once and removal cancels the invitation',async()=>{const {client,calls}=calendar(),s=fixture();let changes=await client.synchronize(s);assert.equal(changes.length,1);const inv=changes[0].record;s.invitations[inv.id]=inv;assert.equal((await client.synchronize(s)).length,0);assert.equal(calls.filter(c=>c.method==='POST').length,1);s.events.e.contractorIds=[];changes=await client.synchronize(s);assert.equal(changes[0].record.status,'cancelled');assert.ok(calls.some(c=>c.method==='DELETE'));});

test('Google event editor link includes time, address and contractor',()=>{const s=fixture(),u=new URL(googleEventURL(s.events.e,s.jobs.j,s.contractors));assert.equal(u.hostname,'calendar.google.com');assert.equal(u.searchParams.get('add'),'pat@example.com');assert.equal(u.searchParams.get('location'),'1 Work Rd');assert.match(u.searchParams.get('dates'),/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);});

test('address-only edit patches location silently without resetting response',async()=>{const {client,calls,remote}=calendar(),s=fixture();const sent=await client.invite({id:'i',eventId:'e',contractorId:'c'},s);s.invitations.i={...sent.invitation,status:'confirmed'};remote.get(sent.invitation.googleId).attendees[0].responseStatus='accepted';s.jobs.j.address='2 Work Rd';const changes=await client.synchronize(s);assert.equal(changes[0].record.status,'confirmed');assert.equal(changes[0].record.address,'2 Work Rd');const patch=calls.filter(c=>c.method==='PATCH').at(-1);assert.ok(patch.url.endsWith('sendUpdates=none'));assert.deepEqual(JSON.parse(patch.body),{location:'2 Work Rd'});});

test('wife calendar address update preserves acceptance and suppresses another invite',async()=>{
 const {client,calls,remote}=calendar(),s=fixture();s.events.e.contractorIds=[];s.feeds.f={id:'f',email:'wife@example.com',displayName:'Sam',titleTemplate:'Sam - Work',eventTypes:['prep'],shareLocation:true,remote:{}};
 let changes=await client.synchronize(s);s.feeds.f=changes[0].record;const id=s.feeds.f.remote.e.googleId;remote.get(id).attendees[0].responseStatus='accepted';s.jobs.j.address='Updated address';changes=await client.synchronize(s);
 const patch=calls.filter(c=>c.method==='PATCH').at(-1),body=JSON.parse(patch.body);assert.ok(patch.url.endsWith('sendUpdates=none'));assert.equal(body.attendees,undefined);assert.equal(body.start,undefined);assert.equal(remote.get(id).attendees[0].responseStatus,'accepted');assert.equal(calls.filter(c=>c.method==='POST').length,1);
});
test('saved session survives restarts and only an actual Google rejection signs it out',async()=>{
 const oldLocal=globalThis.localStorage,oldSession=globalThis.sessionStorage;const store=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
 globalThis.localStorage=store();globalThis.sessionStorage=store();try{
 const a=new GoogleCalendar(()=>'client');a.token='test-token';a.expires=Date.now()+3600000;a.remember();const b=new GoogleCalendar(()=>'client');b.restore();assert.equal(b.connected,true);assert.equal(b.token,'test-token');
 const wrong=new GoogleCalendar(()=>'other-client');wrong.restore();assert.equal(wrong.connected,false);a.expires=Date.now()-1000;a.remember();const expired=new GoogleCalendar(()=>'client',async()=>Response.json({error:{message:'Invalid credentials'}},{status:401}));expired.restore();assert.equal(expired.connected,true);await assert.rejects(expired.call('?maxResults=1'),/Reconnect/);assert.equal(expired.connected,false);assert.equal(expired.remembered,true);
 }finally{globalThis.localStorage=oldLocal;globalThis.sessionStorage=oldSession;}
});

test('self confirmations are marked automatic and do not create acceptance notifications',async()=>{
 const {notifyResponse}=await import('../public/domain.js');const {client,remote}=calendar(),s=fixture();const sent=await client.invite({id:'i',eventId:'e',contractorId:'c'},s);s.invitations.i=sent.invitation;Object.assign(remote.get(sent.invitation.googleId),{organizer:{self:true,email:s.contractors.c.email},attendees:[]});const changes=await client.synchronize(s),record=changes[0].record;assert.equal(record.status,'confirmed');assert.equal(record.autoConfirmed,true);assert.equal(notifyResponse(record,'pending'),false);assert.equal(notifyResponse({status:'confirmed'},'pending'),true);assert.equal(notifyResponse({status:'declined'},'pending'),true);
});
