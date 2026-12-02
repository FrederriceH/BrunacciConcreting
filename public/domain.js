export const KINDS = ['jobs','contractors','events','expenses','files','settings','invitations','feeds'];
export const DEFAULT_SETTINGS = {id:'main',displayName:'Sam',timezone:'Australia/Sydney',titleTemplate:'{person} - Work',shareLocation:true,shareCrew:false,shareNotes:false,eventTypes:['excavate','prep','pour'],jobIds:[]};
export function emptyState(){return Object.fromEntries(KINDS.map(k=>[k,{}]));}
export function live(state,kind){return Object.values(state[kind]||{}).filter(r=>!r.deleted);}
const longDate = new Intl.DateTimeFormat('en-AU', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const localTimeFormatters = new Map();
const jobStatuses = {planned:'planned', quotes:'planned', preparing:'preparing', booked:'preparing', accepted:'preparing', complete:'complete', completed:'complete', rejected:'cancelled', cancelled:'cancelled'};

export function jobStatus(status){
  return Object.hasOwn(jobStatuses,status) ? jobStatuses[status] : 'planned';
}

export function scheduleDayKey(date){
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}

export function calendarMonth(month,offset=0){
  const [year,number]=month.split('-').map(Number);
  const first=new Date(year,number-1+offset,1,12);
  const current=scheduleDayKey(first).slice(0,7);
  const leadingDays=(first.getDay()+6)%7;
  const days=Array.from({length:42},(_,index)=>{
    const date=new Date(first.getFullYear(),first.getMonth(),index-leadingDays+1,12);
    return {key:scheduleDayKey(date),number:date.getDate(),label:longDate.format(date)};
  });
  return {month:current,first,days};
}

export function scheduleIndex(state,dates){
  const index=new Map([...new Set(dates)].sort().map(date=>[date,[]]));
  const events=live(state,'events').filter(event=>{
    const job=state.jobs[event.jobId];
    return job&&!job.deleted&&jobStatus(job.status)!=='cancelled';
  }).sort((a,b)=>a.start.localeCompare(b.start));
  for(const event of events){
    const start=event.start.slice(0,10);
    const end=event.end.slice(0,10);
    const endsAtMidnight=event.end.endsWith('T00:00');
    for(const [date,entries] of index){
      if(date<start)continue;
      if(date>end||date===end&&endsAtMidnight)break;
      entries.push(event);
    }
  }
  return index;
}

export function estimateVolume(area,depth,waste=10){
  const a=Number(area),d=Number(depth),w=Number(waste);
  if(!Number.isFinite(a+d+w)||a<0||d<0||w<0)throw Error('Use positive dimensions.');
  return Math.round(a*d/1000*(1+w/100)*1000)/1000;
}
export function localUTC(value,zone='Australia/Sydney'){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value||''))throw Error('Choose a valid date and time.');
  const [y,m,d,h,mi]=value.match(/\d+/g).map(Number), target=Date.UTC(y,m-1,d,h,mi);
  const check=new Date(target);if(check.getUTCFullYear()!==y||check.getUTCMonth()!==m-1||check.getUTCDate()!==d||h>23||mi>59)throw Error('Choose a valid date and time.');
  if(!localTimeFormatters.has(zone))localTimeFormatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
  const fmt=localTimeFormatters.get(zone);
  let guess=target;
  for(let i=0;i<4;i++){
    const p=Object.fromEntries(fmt.formatToParts(new Date(guess)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
    const diff=target-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute);
    if(!diff)return new Date(guess).toISOString();
    guess+=diff;
  }
  throw Error('That local time does not exist because of daylight saving.');
}
export function validate(kind,record){
  if(!KINDS.includes(kind)||!record||typeof record!=='object'||Array.isArray(record))throw Error('Invalid record.');
  if(['__proto__','constructor','prototype'].includes(record.id)||!/^[a-zA-Z0-9_-]{1,100}$/.test(record.id||''))throw Error('Invalid record ID.');
  if(JSON.stringify(record).length>100000)throw Error('Record is too large.');
  if(kind==='jobs'&&!String(record.title||'').trim())throw Error('Give the job a name.');
  if(kind==='contractors'){
    if(!String(record.name||'').trim())throw Error('Enter a contractor name.');
    if(record.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email))throw Error('Check the email address.');
  }
  if(kind==='events'){
    if(!record.jobId)throw Error('Select a job.');
    const s=localUTC(record.start),e=localUTC(record.end);
    if(e<=s)throw Error('End time must be after start time.');
    if(!['excavate','prep','pour','other'].includes(record.type))throw Error('Choose an event type.');
    if(!Array.isArray(record.contractorIds))throw Error('Invalid crew.');
  }
  for(const field of ['area','depth','volume','bookedVolume','amount','rate','waste','concretePrice','quotePrice','truckCount']){
    if(record[field]!==undefined&&record[field]!==''&&(!Number.isFinite(Number(record[field]))||Number(record[field])<0))throw Error('Amounts and dimensions must be positive.');
  }
  return record;
}
export function changedSchedule(a,b){return !a||!b||a.start!==b.start||a.end!==b.end||a.jobId!==b.jobId||a.deleted!==b.deleted||a.type!==b.type;}
export function invitationStatus(invite,event,job){
  if(!event||event.deleted||!job||job.deleted||jobStatus(job.status)==='cancelled')return 'cancelled';
  if(!(event.contractorIds||[]).includes(invite.contractorId))return 'cancelled';
  if((invite.type&&invite.type!==event.type)||invite.start!==event.start||invite.end!==event.end||invite.jobId!==event.jobId)return 'needs-reconfirmation';
  return invite.status;
}
export function icsEscape(value){return String(value??'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r/g,'');}
export function foldLine(value){
  const encoder=new TextEncoder();let parts=[],part='',bytes=0;
  for(const char of value){const n=encoder.encode(char).length;if(bytes+n>75){parts.push(part);part=' ';bytes=1;}part+=char;bytes+=n;}
  parts.push(part);return parts.join('\r\n');
}
const stamp=value=>value.replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
export function calendarICS(state,options={},onlyEvent=null,method='PUBLISH'){
  const cfg={...DEFAULT_SETTINGS,...options},jobs=state.jobs||{},people=state.contractors||{};
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Brunacci Concreting//Work Calendar//EN','CALSCALE:GREGORIAN','METHOD:'+method,'X-WR-CALNAME:'+icsEscape(cfg.name||'Brunacci Work'),'REFRESH-INTERVAL;VALUE=DURATION:PT1H','X-PUBLISHED-TTL:PT1H'];
  for(const event of Object.values(state.events||{})){
    if(onlyEvent&&event.id!==onlyEvent)continue;
    if(!onlyEvent&&!(cfg.eventTypes||[]).includes(event.type))continue;
    if((cfg.jobIds||[]).length&&!cfg.jobIds.includes(event.jobId))continue;
    const job=jobs[event.jobId];if(!job)continue;
    const cancelled=event.deleted||job.deleted||jobStatus(job.status)==='cancelled';
    const crew=(event.contractorIds||[]).map(id=>people[id]?.name).filter(Boolean).join(', ');
    const title=String(cfg.titleTemplate||'{person} - Work').replace(/\{(person|job|type)\}/g,(_,k)=>({person:cfg.displayName,job:job.title,type:event.type==='excavate'?'Excavate':event.type==='prep'?'Prep':event.type==='pour'?'Pour':'Work'}[k]));
    lines.push('BEGIN:VEVENT','UID:'+event.id+'@brunacci.app','DTSTAMP:'+stamp([event.updatedAt,job.updatedAt].filter(Boolean).sort().pop()||'2026-01-01T00:00:00.000Z'),'SEQUENCE:'+((event.version||0)+(job.version||0)),'DTSTART:'+stamp(localUTC(event.start)),'DTEND:'+stamp(localUTC(event.end)),'SUMMARY:'+icsEscape(title),'STATUS:'+(cancelled?'CANCELLED':'CONFIRMED'));
    if(cfg.shareLocation)lines.push('LOCATION:'+icsEscape(job.address));
    const details=[];if(cfg.shareCrew&&crew)details.push('Crew: '+crew);if(cfg.shareNotes&&job.notes)details.push(job.notes);
    if(details.length)lines.push('DESCRIPTION:'+icsEscape(details.join('\n')));
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');return lines.map(foldLine).join('\r\n')+'\r\n';
}
export function queueChange(pending,kind,record,previous){
  const key=kind+':'+record.id,old=pending[key];
  return {...pending,[key]:{kind,id:record.id,baseVersion:old?old.baseVersion:(previous?.version||0),opId:crypto.randomUUID(),record:structuredClone(record)}};
}
export function integrateSync(local,pending,snapshot,result){
  const state=structuredClone(result.state),next=structuredClone(pending);
  for(const ack of result.accepted||[]){
    const key=ack.kind+':'+ack.id;
    if(!next[key])continue;
    if(JSON.stringify(next[key].record)===JSON.stringify(snapshot[key]?.record))delete next[key];
    else next[key].baseVersion=ack.version;
  }
  for(const item of Object.values(next)){state[item.kind]||={};state[item.kind][item.id]=item.record;}
  return {state,pending:next,conflicts:result.conflicts||[]};
}

export function jobRemovalChanges(state,job,remove=false){
 const changes=[{kind:'jobs',record:{...job,...(remove?{deleted:true}:{status:'cancelled'})}}];
 for(const kind of remove?['events','files','expenses']:['events'])for(const record of live(state,kind))if(record.jobId===job.id)changes.push({kind,record:{...record,deleted:true}});
 return changes;
}

// A contractor is costed once per job/date, even across overlapping work stages.
export function jobCosts(state,jobId){
 const job=state.jobs[jobId],manual=live(state,'expenses').filter(e=>e.jobId===jobId),days=new Map();
 for(const event of live(state,'events').filter(e=>e.jobId===jobId)){
  const start=event.start.slice(0,10),last=event.end.endsWith('T00:00')?new Date(Date.parse(event.end.slice(0,10)+'T12:00:00Z')-86400000).toISOString().slice(0,10):event.end.slice(0,10);
  for(let date=start;date<=last;date=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10))for(const id of new Set(event.contractorIds||[])){
   const person=state.contractors[id];if(!person)continue;
   const key=id+':'+date;if(!days.has(key))days.set(key,{id:'crew:'+key,title:person.name,category:'Crew day rate',date,amount:Number(person.rate)||0,automatic:true});
  }
 }
 const crew=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title));
 const concrete=job?.concreteBooked?[{id:'concrete:'+jobId,title:job.supplier||'Concrete delivery',category:'Concrete booking',date:job.bookedTime?.slice(0,10)||'',amount:Number(job.concretePrice)||0,automatic:true}]:[];
 const items=[...crew,...concrete,...manual],total=Math.round(items.reduce((n,e)=>n+Number(e.amount||0),0)*100)/100,quote=job?.quotePrice!=null&&job.quotePrice!==''?Number(job.quotePrice):null;return {items,crew,concrete,total,quote,surplus:quote===null?null:Math.round((quote-total)*100)/100};
}
export function jobPoint(job){
 if(job.lat===null||job.lng===null||job.lat===undefined||job.lng===undefined||String(job.lat).trim()===''||String(job.lng).trim()==='')return null;
 const lat=Number(job.lat),lng=Number(job.lng);return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?[lat,lng]:null;
}

export function isSelfConfirmation(remote,email){return remote.status!=='cancelled'&&((remote.organizer?.self&&String(remote.organizer.email).toLowerCase()===String(email).toLowerCase())||!!remote.attendees?.some(a=>a.self&&String(a.email).toLowerCase()===String(email).toLowerCase()));}
export function notifyResponse(invite,previous){return !invite.autoConfirmed&&previous!==invite.status&&['confirmed','declined','tentative'].includes(invite.status);}
