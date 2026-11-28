import test from 'node:test';
import assert from 'node:assert/strict';
import {GitHubBackup,encode64,decode64} from '../public/github-store.js';
function github(){
 const files=new Map();let seq=0,writes=0;const log=[];
 const fetcher=async(url,options={})=>{
  assert.ok(!url.includes('test-token'));assert.equal(options.headers.Authorization,'Bearer test-token');log.push({url,method:options.method||'GET'});
  const parsed=new URL(url),path=decodeURIComponent(parsed.pathname.split('/contents/')[1]||'');
  if(!path)return Response.json({private:true,default_branch:'main',owner:{login:'Fred'},permissions:{push:true}});
  if(options.method==='PUT'){
   const data=JSON.parse(options.body),old=files.get(path);if((old?.sha||undefined)!==(data.sha||undefined))return Response.json({message:'Conflict'},{status:409});
   const value={sha:String(++seq),content:data.content};files.set(path,value);writes++;return Response.json({content:{sha:value.sha}});
  }
  const file=files.get(path);if(!file)return Response.json({message:'Not Found'},{status:404});
  if(options.headers.Accept==='application/vnd.github.raw+json')return new Response(decode64(file.content));
  return Response.json({...file,encoding:'base64'});
 };
 return {files,fetcher,log,get writes(){return writes;}};
}
const config={repository:'Fred/PrivateBackup',token:'test-token'};
const change=(title,version=0,id='j',opId=crypto.randomUUID())=>({kind:'jobs',id,baseVersion:version,opId,record:{id,title,status:'planned'}});
test('private GitHub backup restores records and detects two-phone conflicts',async()=>{
 const gh=github(),phoneA=new GitHubBackup(config,gh.fetcher);await phoneA.connect();
 let r=await phoneA.sync([change('Driveway')]);assert.equal(r.state.jobs.j.version,1);
 const phoneB=new GitHubBackup(config,gh.fetcher);assert.equal((await phoneB.readState()).state.jobs.j.title,'Driveway');
 await phoneA.sync([change('A edit',1)]);r=await phoneB.sync([change('B edit',1)]);
 assert.equal(r.conflicts.length,1);assert.equal(r.state.jobs.j.title,'A edit');
 const encoded=gh.files.get('backup/state.json').content;assert.ok(!new TextDecoder().decode(decode64(encoded)).includes('test-token'));
});
test('a repeated operation is acknowledged without creating another commit',async()=>{
 const gh=github(),store=new GitHubBackup(config,gh.fetcher),c=change('A');await store.sync([c]);const writes=gh.writes;
 const again=await store.sync([c]);assert.equal(again.accepted[0].version,1);assert.equal(again.conflicts.length,0);assert.equal(gh.writes,writes);
});
test('photos and unicode settings survive recovery on a new phone',async()=>{
 const gh=github(),a=new GitHubBackup(config,gh.fetcher);await a.putFile('photo1',new Blob([new Uint8Array([1,2,3,4])],{type:'image/png'}));
 await a.sync([{kind:'settings',id:'main',baseVersion:0,opId:'x',record:{id:'main',displayName:'Sam – Café'}}]);
 const b=new GitHubBackup(config,gh.fetcher);assert.equal((await b.readState()).state.settings.main.displayName,'Sam – Café');
 assert.deepEqual(new Uint8Array(await(await b.getFile('photo1','image/png')).arrayBuffer()),new Uint8Array([1,2,3,4]));
});
test('public repositories are rejected before backup',async()=>{
 const store=new GitHubBackup(config,async()=>Response.json({private:false,default_branch:'main',owner:{login:'Fred'}}));await assert.rejects(store.connect(),/private repository/);
});
test('revision races are retried against the newest backup',async()=>{
 const gh=github();let race=true;
 const fetcher=async(url,options)=>{if(options.method==='PUT'&&url.endsWith('/backup/state.json')&&race){race=false;await new GitHubBackup(config,gh.fetcher).sync([change('Other job',0,'other')]);return Response.json({message:'Conflict'},{status:409});}return gh.fetcher(url,options);};
 const result=await new GitHubBackup(config,fetcher).sync([change('Our job')]);assert.equal(result.state.jobs.other.title,'Other job');assert.equal(result.state.jobs.j.title,'Our job');
});

test('new invoices back up in their own folder, while legacy invoices remain readable from photos',async()=>{
 const gh=github(),store=new GitHubBackup(config,gh.fetcher),blob=new Blob(['receipt bytes'],{type:'application/pdf'});await store.putFile('receipt',blob,'invoice');assert.ok(gh.files.has('invoices/receipt'));assert.equal(gh.files.has('photos/receipt'),false);assert.equal(await(await store.getFile('receipt','application/pdf','invoices/receipt')).text(),'receipt bytes');await store.putFile('legacy',blob);assert.equal(await(await store.getFile('legacy','application/pdf')).text(),'receipt bytes');
});
