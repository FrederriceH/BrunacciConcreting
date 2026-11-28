import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,jobCosts,jobPoint,validate} from '../public/domain.js';
import {contractorResponse,GoogleCalendar} from '../public/google-calendar.js';
test('crew day costs deduplicate work stages, include each day and combine concrete and receipts',()=>{
 const s=emptyState();s.jobs.j={id:'j',title:'Driveway',concreteBooked:true,concretePrice:'2200',supplier:'Local Concrete',bookedTime:'2026-12-02T07:00'};s.contractors.c={id:'c',name:'Pat',rate:'450'};
 s.events.a={id:'a',jobId:'j',start:'2026-12-01T07:00',end:'2026-12-02T15:00',contractorIds:['c','c']};s.events.b={id:'b',jobId:'j',start:'2026-12-02T07:00',end:'2026-12-02T12:00',contractorIds:['c']};s.events.other={...s.events.a,id:'other',jobId:'other'};
 s.expenses.x={id:'x',jobId:'j',amount:80,title:'Fuel'};s.expenses.deleted={id:'deleted',jobId:'j',amount:999,deleted:true};
 const costs=jobCosts(s,'j');assert.equal(costs.total,3180);assert.equal(costs.crew.length,2);
 s.jobs.j.concreteBooked=false;assert.equal(jobCosts(s,'j').total,980);
 s.events.a.deleted=true;s.events.b.deleted=true;assert.equal(jobCosts(s,'j').total,80);
});
test('midnight finish does not cost an extra day, archived crew rates still count, invalid prices rejected',()=>{
 const s=emptyState();s.jobs.j={id:'j'};s.contractors.c={id:'c',name:'Pat',rate:400,deleted:true};s.events.a={id:'a',jobId:'j',start:'2026-12-01T07:00',end:'2026-12-02T00:00',contractorIds:['c']};assert.equal(jobCosts(s,'j').total,400);assert.throws(()=>validate('jobs',{id:'j',title:'Job',concretePrice:-10}));
});
test('job pins reject blank, null and invalid coordinates and accept saved numeric strings',()=>{
 for(const j of [{},{lat:null,lng:null},{lat:'',lng:''},{lat:' ',lng:150},{lat:-100,lng:150},{lat:-33,lng:200}])assert.equal(jobPoint(j),null);
 assert.deepEqual(jobPoint({lat:'-33.55',lng:'150.66'}),[-33.55,150.66]);
});
test('Google owner is confirmed without an attendee reply; unrelated guests remain pending',()=>{
 const event={organizer:{self:true,email:'sam@example.com'},attendees:[{email:'worker@example.com',responseStatus:'needsAction'}]};
 assert.equal(contractorResponse(event,'SAM@example.com'),'confirmed');assert.equal(contractorResponse(event,'worker@example.com'),'pending');assert.equal(contractorResponse({...event,status:'cancelled'},'sam@example.com'),'cancelled');assert.equal(contractorResponse({attendees:[{self:true,email:'sam@example.com'}]},'sam@example.com'),'confirmed');
});
test('self confirmation is persisted on invite and refresh without another invitation',async()=>{
 const s=emptyState();s.jobs.j={id:'j',title:'Job',status:'planned'};s.contractors.c={id:'c',name:'Sam',email:'sam@example.com'};s.events.e={id:'e',jobId:'j',start:'2099-12-01T07:00',end:'2099-12-01T15:00',type:'pour',contractorIds:['c']};let remote,posts=0;
 const calendar=new GoogleCalendar(()=>'',async(url,options)=>{if(options.method==='POST'){posts++;remote={...JSON.parse(options.body),organizer:{self:true,email:'sam@example.com'},attendees:[]};return Response.json(remote);}return remote?Response.json(remote):Response.json({}, {status:404});});calendar.token='fixture';
 const {invitation}=await calendar.invite({id:'i',eventId:'e',contractorId:'c'},s);assert.equal(invitation.status,'confirmed');s.invitations.i={...invitation,status:'pending'};const changes=await calendar.synchronize(s);assert.equal(changes[0].record.status,'confirmed');assert.equal(posts,1);
});

test('quote surplus includes automatic crew, concrete and manual costs; unset quote is not a zero quote',()=>{
 const s=emptyState();s.jobs.j={id:'j',title:'Job',quotePrice:'10000',concreteBooked:true,concretePrice:2000};s.contractors.c={id:'c',name:'Pat',rate:500};s.events.e={id:'e',jobId:'j',start:'2026-12-01T07:00',end:'2026-12-01T15:00',contractorIds:['c']};s.expenses.x={id:'x',jobId:'j',amount:250};assert.equal(jobCosts(s,'j').surplus,7250);s.jobs.j.quotePrice='2000';assert.equal(jobCosts(s,'j').surplus,-750);s.jobs.j.quotePrice='';assert.equal(jobCosts(s,'j').surplus,null);s.jobs.j.quotePrice=0;assert.equal(jobCosts(s,'j').surplus,-2750);assert.throws(()=>validate('jobs',{id:'j',title:'Job',quotePrice:-1}));
});
