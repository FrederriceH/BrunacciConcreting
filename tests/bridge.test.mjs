import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../docs/calendar-bridge.gs',import.meta.url),'utf8');
function fixture(){const calls=[],old={id:'b'+'a'.repeat(64),summary:'Sam - Work',location:'Old address',start:{dateTime:'2099-01-01T07:00:00+11:00'},end:{dateTime:'2099-01-01T15:00:00+11:00'},attendees:[{email:'wife@example.com',responseStatus:'accepted'}],extendedProperties:{private:{brunacciKind:'shared'}}};
 const context=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'private-key'})},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},ContentService:{MimeType:{JSON:'JSON'},createTextOutput:text=>({text,setMimeType(){return this}})},Calendar:{Events:{get:()=>old,patch:(payload,calendar,id,opts)=>{calls.push({payload,opts});return {...old,...payload}},remove:()=>{},insert:()=>{}}}});vm.runInContext(source,context);
 const request=(payload,key='private-key',notify='none')=>JSON.parse(context.doPost({postData:{contents:JSON.stringify({key,method:'PATCH',path:'/'+old.id+'?sendUpdates='+notify,payload})}}).text);return {request,calls,old};}
test('persistent bridge silently patches an address without resetting acceptance',()=>{const f=fixture();const r=f.request({location:'New address'});assert.equal(r.ok,true);assert.equal(f.calls[0].opts.sendUpdates,'none');assert.equal(r.data.attendees[0].responseStatus,'accepted');});
test('persistent bridge permits rescheduling without replacing attendees',()=>{const f=fixture();const r=f.request({start:{dateTime:'2099-01-02T07:00:00+11:00'},end:{dateTime:'2099-01-02T15:00:00+11:00'}},'private-key','all');assert.equal(r.ok,true);assert.equal(f.calls[0].opts.sendUpdates,'all');});
test('persistent bridge rejects wrong keys without touching calendar data',()=>{const f=fixture();assert.equal(f.request({location:'New'},'wrong-key').status,403);assert.equal(f.calls.length,0);});
