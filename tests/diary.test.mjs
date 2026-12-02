import assert from 'node:assert/strict';
import test from 'node:test';
import {calendarICS,calendarMonth,emptyState,jobStatus,scheduleIndex} from '../public/domain.js';
import {applyProjection,project} from '../calendar-engine/core.js';

function diary(){
 const state=emptyState();
 state.jobs.j={id:'j',title:'Driveway',address:'1 Work Road',status:'booked',notes:'Private job note'};
 state.contractors.c={id:'c',name:'Pat Worker',email:'pat@example.com'};
 state.events.e={id:'e',jobId:'j',type:'prep',start:'2026-12-31T07:00',end:'2027-01-01T00:00',contractorIds:['c']};
 return state;
}

test('month navigation crosses years and provides six complete weeks',()=>{
 const january=calendarMonth('2026-12',1);
 assert.equal(january.month,'2027-01');
 assert.equal(january.days.length,42);
 assert.equal(january.days[0].key,'2026-12-28');
 assert.equal(january.days.at(-1).key,'2027-02-07');
 assert.equal(calendarMonth(january.month,-1).month,'2026-12');
});

test('the calendar indexes selected days, excludes midnight finishes, and recognises legacy statuses',()=>{
 const state=diary();
 assert.equal(jobStatus(state.jobs.j.status),'preparing');
 assert.equal(jobStatus('toString'),'planned');
 const dates=['2027-01-01','2026-12-31','2026-12-31'];
 assert.deepEqual([...scheduleIndex(state,dates)].map(([date,entries])=>[date,entries.length]),[['2026-12-31',1],['2027-01-01',0]]);
 state.jobs.j.status='rejected';
 assert.equal(scheduleIndex(state,dates).get('2026-12-31').length,0);
});

test('a shared calendar uses its name and includes only opted-in details',()=>{
 const state=diary();
 const feed=calendarICS(state,{name:'Sam, work',shareLocation:false,shareCrew:false,shareNotes:false});
 assert.match(feed,/X-WR-CALNAME:Sam\\, work/);
 assert.doesNotMatch(feed,/Driveway|1 Work Road|Pat Worker|Private job note/);
});

test('an address edit preserves a legacy Gmail confirmation while moving the day queues one update',async()=>{
 const state=diary(),doc={events:{},people:{},jobs:{},feeds:{},invitations:{},mail:{}};
 const projectDiary=()=>applyProjection(doc,project(state),'sam@example.com','2026-12-01T00:00:00Z');
 await projectDiary();
 const invitation=Object.values(doc.invitations)[0];
 invitation.signature=JSON.stringify([...JSON.parse(invitation.signature),'Driveway','1 Work Road']);
 invitation.status='confirmed';invitation.sentAt='2026-12-01T00:00:00Z';
 Object.values(doc.mail)[0].state='sent';
 state.jobs.j.address='2 Work Road';
 state.jobs.j.title='Driveway extension';
 await projectDiary();
 assert.equal(doc.invitations[invitation.id].status,'confirmed');
 assert.equal(doc.invitations[invitation.id].token,invitation.token);
 assert.equal(Object.keys(doc.mail).length,1);
 state.events.e.start='2027-01-01T07:00';state.events.e.end='2027-01-01T15:00';
 await projectDiary();await projectDiary();
 assert.equal(doc.invitations[invitation.id].status,'pending');
 assert.equal(doc.invitations[invitation.id].sequence,2);
 assert.deepEqual(Object.values(doc.mail).map(item=>item.kind),['invite','update']);
});

test('Sam’s own assignments confirm without mail',async()=>{
 const state=diary(),doc={events:{},people:{},jobs:{},feeds:{},invitations:{},mail:{}};
 await applyProjection(doc,project(state),'PAT@example.com','2026-12-01T00:00:00Z');
 assert.equal(Object.values(doc.invitations)[0].status,'confirmed');
 assert.equal(Object.values(doc.invitations)[0].autoConfirmed,true);
 assert.deepEqual(doc.mail,{});
});
