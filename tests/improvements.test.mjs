import test from 'node:test';
import assert from 'node:assert/strict';
import {strongAddress,streetQuery,nswAddressResults} from '../public/addresses.js';
import {queueMissingRecords,retireOldConnection,BACKUP_REPOSITORY} from '../public/connection.js';
import {emptyState,validate,calendarICS} from '../public/domain.js';
import {GitHubBackup} from '../public/github-store.js';
test('exact house and street match sets a pin; ambiguous/road-only matches do not',()=>{
 const exact={house:'1128',street:'Grose Vale Road',address:'1128 Grose Vale Road, NSW',lat:-33.5,lng:150.6};
 assert.deepEqual(strongAddress('1128 Grose Vale Rd',[exact]),exact);
 assert.equal(strongAddress('1128 Grose Vale Rd',[exact,{...exact,lng:150.7}]),null);
 assert.equal(strongAddress('1128 Grose Vale Rd',[{...exact,house:''}]),null);
 assert.equal(strongAddress('1129 Grose Vale Rd',[exact]),null);
});
test('excavate days validate and appear in default external calendar',()=>{
 const state=emptyState();state.jobs.j={id:'j',title:'Private job'};state.events.e=validate('events',{id:'e',jobId:'j',type:'excavate',start:'2026-12-01T07:00',end:'2026-12-01T15:00',contractorIds:[]});
 assert.match(calendarICS(state),/BEGIN:VEVENT/);assert.match(calendarICS(state,{titleTemplate:'{type}'}),/SUMMARY:Excavate/);
});
test('moving backup preserves local records and queues them against the empty destination',()=>{
 const state=emptyState(),cloud=emptyState();state.jobs.j={id:'j',title:'Existing job',version:4};
 const pending=queueMissingRecords(state,{'jobs:j':{baseVersion:3}},cloud);assert.equal(pending['jobs:j'].baseVersion,0);assert.equal(pending['jobs:j'].record.title,'Existing job');
 const box={state,github:{repository:'FrederriceH/BrunacciConcreting',token:'old-key'},email:'Fred'};retireOldConnection(box);assert.equal(box.github,undefined);assert.equal(box.state.jobs.j.version,4);assert.equal(box.backupPrompted,false);
 const configured={github:{repository:BACKUP_REPOSITORY,token:'saved-key'}};retireOldConnection(configured);assert.equal(configured.github.token,'saved-key');
});
test('subscription publishing skips identical content and revokes by deleting the file',async()=>{
 let file=null,writes=0;const store=new GitHubBackup({repository:'Fred/Private',token:'example'},async(url,options)=>{
  if(options.method==='PUT'){writes++;file={content:JSON.parse(options.body).content,sha:'1'};return Response.json({});}
  if(options.method==='DELETE'){writes++;file=null;return Response.json({});}
  return file?Response.json(file):Response.json({}, {status:404});
 });
 const token='a'.repeat(64);await store.publishCalendar(token,'BEGIN:VCALENDAR');await store.publishCalendar(token,'BEGIN:VCALENDAR');assert.equal(writes,1);await store.publishCalendar(token,null);assert.equal(file,null);assert.equal(writes,2);await store.publishCalendar(token,null);assert.equal(writes,2);
});

test('NSW fallback validates number and street, rejects nearby house numbers',()=>{assert.deepEqual(streetQuery('1128 Grose Vale Rd'),{house:'1128',street:'grose vale road',locality:''});const result=nswAddressResults('1128 Grose Vale Rd',{features:[{attributes:{address:'1128 GROSE VALE ROAD GROSE VALE NSW'},geometry:{x:150.6,y:-33.5}},{attributes:{address:'1126 GROSE VALE ROAD GROSE VALE NSW'},geometry:{x:150.7,y:-33.5}}]});assert.equal(result.length,1);assert.equal(result[0].house,'1128');assert.equal(result[0].addressVerified,true);});
