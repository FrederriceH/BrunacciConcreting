// Only scheduling data crosses into the calendar service; no prices, notes or photos.
export function calendarProjection(state){
 const out={events:{},people:{},jobs:{},feeds:{}};
 for(const [id,e] of Object.entries(state.events||{}))out.events[id]={id,jobId:e.jobId,type:e.type,start:e.start,end:e.end,contractorIds:e.contractorIds,deleted:!!e.deleted,updatedAt:e.updatedAt||''};
 for(const [id,p] of Object.entries(state.contractors||{}))out.people[id]={id,name:p.name,email:p.email||'',deleted:!!p.deleted,updatedAt:p.updatedAt||''};
 for(const [id,j] of Object.entries(state.jobs||{}))out.jobs[id]={id,title:j.title,address:j.address||'',status:j.status,deleted:!!j.deleted,updatedAt:j.updatedAt||''};
 for(const [id,f] of Object.entries(state.feeds||{}))out.feeds[id]={id,name:f.name||'Work',displayName:f.displayName||'Sam',titleTemplate:f.titleTemplate||'{person} - Work',eventTypes:f.eventTypes||['excavate','prep','pour'],jobIds:f.jobIds||[],shareLocation:!!f.shareLocation,deleted:!!f.deleted,updatedAt:f.updatedAt||''};
 return out;
}
export class CalendarService{
 constructor(config,fetcher=(...args)=>fetch(...args)){const u=new URL(config.url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Use the HTTPS calendar service address.');this.url=u.origin;this.key=config.key;this.fetcher=fetcher;}
 async call(path,body){const response=await this.fetcher(this.url+'/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+this.key,'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(30000),...(body?{body:JSON.stringify(body)}:{})});let result;try{result=await response.json();}catch{throw Error('The calendar address did not return a calendar service response.');}if(!response.ok)throw Error(result.error||'Calendar service unavailable.');return result;}
 status(){return this.call('status');}
 sync(state){return this.call('sync',calendarProjection(state));}
}
