import test from 'node:test';
import assert from 'node:assert/strict';
import {strongAddress} from '../public/addresses.js';
import {unlockConnection} from '../public/connection.js';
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
test('connection unlocks with password and rejects incorrect passwords',async()=>{
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),encode=v=>Buffer.from(v).toString('base64');
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode('example'),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:310000},material,{name:'AES-GCM',length:256},false,['encrypt']);
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('Brunacci backup v1')},key,new TextEncoder().encode(JSON.stringify({token:'example-key'})));
 const payload={salt:encode(salt),iv:encode(iv),ciphertext:encode(encrypted),iterations:310000};
 assert.deepEqual(await unlockConnection('example',payload),{token:'example-key'});await assert.rejects(unlockConnection('wrong',payload),/Incorrect app password/);
});
test('subscription publishing skips identical content and revokes by deleting the file',async()=>{
 let file=null,writes=0;const store=new GitHubBackup({repository:'Fred/Private',token:'example'},async(url,options)=>{
  if(options.method==='PUT'){writes++;file={content:JSON.parse(options.body).content,sha:'1'};return Response.json({});}
  if(options.method==='DELETE'){writes++;file=null;return Response.json({});}
  return file?Response.json(file):Response.json({}, {status:404});
 });
 const token='a'.repeat(64);await store.publishCalendar(token,'BEGIN:VCALENDAR');await store.publishCalendar(token,'BEGIN:VCALENDAR');assert.equal(writes,1);await store.publishCalendar(token,null);assert.equal(file,null);assert.equal(writes,2);await store.publishCalendar(token,null);assert.equal(writes,2);
});
