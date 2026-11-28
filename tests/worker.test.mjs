import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{applyChanges} from '../worker/index.js';
function environment(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('migrations/0001_initial.sql','utf8'));
 return {DB:{prepare(sql){let args=[];const stmt=sqlite.prepare(sql);return {bind(...a){args=a;return this;},async first(){return stmt.get(...args)||null;},async all(){return {results:stmt.all(...args)};},async run(){return {meta:{changes:stmt.run(...args).changes}};}};}},ADMIN_PASSWORD:'a-long-test-password',SESSION_SECRET:'a-long-random-test-secret-at-least-32-characters',ACCOUNT_EMAIL:'owner@example.com',ASSETS:{fetch:async()=>new Response('app shell')}};
}
const request=(path,options={})=>new Request('https://app.test'+path,{...options,headers:{Origin:'https://app.test',...options.headers}});
async function login(env){const r=await worker.fetch(request('/api/login',{method:'POST',body:JSON.stringify({email:'owner@example.com',password:env.ADMIN_PASSWORD})}),env);assert.equal(r.status,200);return r.headers.get('Set-Cookie').split(';')[0];}
const job={id:'j',title:'Driveway',address:'1 Work Road',notes:'PRIVATE',status:'planned'};
const event={id:'e',jobId:'j',start:'2026-12-02T07:00',end:'2026-12-02T15:00',type:'pour',contractorIds:['c']};
test('unauthenticated state and files are protected; cross-origin writes rejected',async()=>{const env=environment();assert.equal((await worker.fetch(request('/api/state'),env)).status,401);assert.equal((await worker.fetch(request('/api/files/x'),env)).status,401);assert.equal((await worker.fetch(request('/api/login',{method:'POST',headers:{Origin:'https://evil.test'},body:'{}'}),env)).status,403);});
test('sync detects stale versions without losing the saved edit',async()=>{const env=environment();let r=await applyChanges(env,[{kind:'jobs',id:'j',baseVersion:0,record:job}]);assert.equal(r.accepted[0].version,1);r=await applyChanges(env,[{kind:'jobs',id:'j',baseVersion:0,record:{...job,title:'Old phone'}}]);assert.equal(r.conflicts.length,1);assert.equal(r.state.jobs.j.title,'Driveway');});
test('account login, contractor response, calendar download and rescheduling',async()=>{
 const env=environment(),cookie=await login(env);
 await applyChanges(env,[{kind:'jobs',id:'j',baseVersion:0,record:job},{kind:'contractors',id:'c',baseVersion:0,record:{id:'c',name:'Pat',email:'pat@example.com'}},{kind:'events',id:'e',baseVersion:0,record:event}]);
 let r=await worker.fetch(request('/api/invitations',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({id:'request1',eventId:'e',contractorId:'c',email:false})}),env);assert.equal(r.status,200);
 const {link}=await r.json(),path=new URL(link).pathname;
 r=await worker.fetch(request(path),env);assert.equal(r.status,200);assert.ok(!(await r.text()).includes('PRIVATE'));
 r=await worker.fetch(request(path+'/calendar.ics'),env);assert.equal(r.status,409);
 r=await worker.fetch(request(path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'answer=confirmed'}),env);assert.equal(r.status,303);
 r=await worker.fetch(request(path+'/calendar.ics'),env);assert.equal(r.status,200);assert.match(await r.text(),/SUMMARY:Brunacci - Pour/);
 const change=await applyChanges(env,[{kind:'events',id:'e',baseVersion:1,record:{...event,start:'2026-12-03T07:00',end:'2026-12-03T15:00'}}]);
 assert.equal(change.state.invitations.request1.effectiveStatus,'needs-reconfirmation');
 assert.equal((await worker.fetch(request(path+'/calendar.ics'),env)).status,409);
});
test('calendar feeds exclude private details and can be revoked',async()=>{
 const env=environment(),cookie=await login(env);
 await applyChanges(env,[{kind:'jobs',id:'j',baseVersion:0,record:job},{kind:'events',id:'e',baseVersion:0,record:event}]);
 const r=await worker.fetch(request('/api/feeds',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({titleTemplate:'Sam - Work',displayName:'Sam',shareLocation:true,eventTypes:['pour']})}),env);
 const f=await r.json(),path=new URL(f.url).pathname;
 const text=await (await worker.fetch(request(path),env)).text();assert.match(text,/Sam - Work/);assert.ok(!text.includes('PRIVATE'));assert.ok(!text.includes('Driveway'));
 await worker.fetch(request('/api/feeds/'+f.id,{method:'DELETE',headers:{Cookie:cookie}}),env);
 assert.equal((await worker.fetch(request(path),env)).status,404);
});

test('GitHub frontend can sign in and sync without third-party cookies',async()=>{
 const env=environment();env.WEB_ORIGIN='https://frederriceh.github.io';
 const origin={Origin:env.WEB_ORIGIN};
 let r=await worker.fetch(request('/api/login',{method:'OPTIONS',headers:origin}),env);
 assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),env.WEB_ORIGIN);
 r=await worker.fetch(request('/api/login',{method:'POST',headers:origin,body:JSON.stringify({email:'owner@example.com',password:env.ADMIN_PASSWORD})}),env);
 const data=await r.json();assert.match(data.sessionToken,/^[a-f0-9]{64}$/);
 r=await worker.fetch(request('/api/state',{headers:{...origin,Authorization:'Bearer '+data.sessionToken}}),env);assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),env.WEB_ORIGIN);
 r=await worker.fetch(request('/api/sync',{method:'POST',headers:{...origin,Authorization:'Bearer '+data.sessionToken},body:'{"changes":[]}'}),env);assert.equal(r.status,200);
 r=await worker.fetch(request('/api/logout',{method:'POST',headers:{...origin,Authorization:'Bearer '+data.sessionToken}}),env);assert.equal(r.status,200);
 r=await worker.fetch(request('/api/state',{headers:{...origin,Authorization:'Bearer '+data.sessionToken}}),env);assert.equal(r.status,401);
});
