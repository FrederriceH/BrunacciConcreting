import ICAL from 'ical.js';
import {calendarICS,foldLine} from '../public/domain.js';
import {escape} from './core.js';
const clean=v=>String(v||'').replace(/[\r\n]/g,' ');
const firstName=value=>clean(value).trim().split(/\s+/)[0]||'mate';
const dayLabel=value=>new Intl.DateTimeFormat('en-AU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(value.slice(0,10)+'T12:00:00Z'));
const timeLabel=value=>{const [h,m]=value.slice(11,16).split(':').map(Number);return (h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h<12?'am':'pm');};
const workLabel=type=>({excavate:'Excavation',prep:'Prep',pour:'Pour',other:'Work'}[type]||'Work');
export function invitationICS(doc,inv,owner){
 const event=doc.events[inv.eventId],job=doc.jobs[inv.jobId],cancelled=inv.status==='cancelled';
 let ics=calendarICS({events:{[event.id]:{...event,start:inv.start,end:inv.end,type:inv.type,deleted:cancelled,version:inv.sequence}},jobs:{[job.id]:job}}, {titleTemplate:'{job} · {type}',shareLocation:true},event.id,cancelled?'CANCEL':'REQUEST');
 ics=ics.replace(/UID:[^\r\n]+/,'UID:'+inv.id+'@brunacci.app').replace(/SEQUENCE:\d+/,'SEQUENCE:'+inv.sequence);
 const result=ics.replace('END:VEVENT',[
  'ORGANIZER;CN=Sam:mailto:'+clean(owner),
  'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:'+clean(inv.email),
  cancelled?'DESCRIPTION:Sorry mate\\, this day is off. - Sam':'DESCRIPTION:Let me know if you can make it by replying to my email with yes\\, no\\, or maybe. - Sam',
 ].map(foldLine).join('\r\n')+'\r\nEND:VEVENT');
 return result.replace(/\r\n[ \t]/g,'').trimEnd().split('\r\n').map(foldLine).join('\r\n')+'\r\n';
}
export function outgoing(doc,operation,owner){
 const inv=doc.invitations[operation.invitationId],job=doc.jobs[inv.jobId],cancelled=operation.kind==='cancel',changed=operation.kind==='update';
 const name=firstName(doc.people?.[inv.contractorId]?.name),day=dayLabel(inv.start);
 const subject=(cancelled?'Day off':changed?'Change of plans':'Work on '+day)+': '+clean(job.title)+' [BC:'+inv.token+']';
 const greeting='Hey '+name+',';
 const intro=cancelled?'Sorry mate, we’re not going ahead with this day anymore.':changed?'Bit of a change of plans for this job. Can you still make it?':'Are you free to give me a hand with this job?';
 const hours=day+' · '+timeLabel(inv.start)+' – '+(inv.end.slice(0,10)!==inv.start.slice(0,10)?dayLabel(inv.end)+' ':'')+timeLabel(inv.end);
 const details=[job.title,workLabel(inv.type)+' · '+hours,job.address].filter(Boolean);
 const instructions='Hit Yes, Maybe, or No below and then press Send. Or just reply with yes, no, or maybe.';
 const note='Gmail’s calendar buttons may only update your calendar. Use the buttons in this email to send me your reply.';
 const links=['Yes','Maybe','No'].map(answer=>'<a href="'+escape('mailto:'+owner+'?subject='+encodeURIComponent('Re: '+subject)+'&body='+encodeURIComponent(answer))+'" style="display:inline-block;padding:10px 19px;margin:4px;border:1px solid #a8b7a9;border-radius:6px;background:#f1f5ef;color:#213b30;text-decoration:none;font-weight:600">'+answer+'</a>').join(' ');
 return {from:{name:'Sam',address:owner},to:inv.email,replyTo:owner,subject,messageId:'<'+inv.token+'.'+operation.kind+'@brunacci.app>',
  text:[greeting,intro,details.join('\n'),...(cancelled?[]:[instructions,note]),'Cheers,\nSam'].join('\n\n'),
  html:'<p>'+escape(greeting)+'</p><p>'+escape(intro)+'</p><p><strong>'+escape(details[0])+'</strong><br>'+details.slice(1).map(escape).join('<br>')+'</p>'+(cancelled?'':'<p>'+escape(instructions)+'</p><p>'+links+'</p><p style="font-size:13px;color:#555">'+escape(note)+'</p>')+'<p>Cheers,<br>Sam</p>',
  icalEvent:{method:cancelled?'CANCEL':'REQUEST',filename:'work.ics',content:invitationICS(doc,inv,owner)},disableFileAccess:true,disableUrlAccess:true};
}
export const calendarRelay=address=>/^(calendar-notification|calendar-server)@google\.com$/i.test(address||'');
function verifiedRelay(mail,sender){if(!calendarRelay(sender))return false;const h=mail.headers?.get?.('authentication-results');const values=Array.isArray(h)?h:[h];return values.some(v=>typeof v==='string'&&/^mx\.google\.com\s*;/i.test(v.trim())&&/\bdkim=pass\b[^;]*(?:header\.i=@google\.com|header\.d=google\.com)(?=\s|;|$)/i.test(v));}
const statuses={ACCEPTED:'confirmed',TENTATIVE:'tentative',DECLINED:'declined'};
export function applyReply(doc,mail,now=new Date().toISOString()){
 const senders=mail.from?.value||[];if(senders.length!==1)return false;
 const sender=senders[0].address?.toLowerCase(),relay=verifiedRelay(mail,sender);let candidate=null,status=null;
 // Native calendar responses must identify both the attendee and current sequence.
 for(const file of mail.attachments||[]){
  if(!/calendar/i.test(file.contentType||'')&&!/\.ics$/i.test(file.filename||''))continue;
  try{
   const cal=new ICAL.Component(ICAL.parse(file.content.toString()));if(String(cal.getFirstPropertyValue('method')).toUpperCase()!=='REPLY')continue;
   const e=cal.getFirstSubcomponent('vevent');if(!e)continue;
   const uid=e.getFirstPropertyValue('uid'),seq=Number(e.getFirstPropertyValue('sequence')||0);
   const inv=Object.values(doc.invitations).find(i=>uid===i.id+'@brunacci.app'&&i.sequence===seq&&(i.email.toLowerCase()===sender||relay));
   if(!inv)continue;
   const attendee=e.getAllProperties('attendee').find(a=>String(a.getFirstValue()).replace(/^mailto:/i,'').toLowerCase()===inv.email.toLowerCase());
   const found=statuses[String(attendee?.getParameter('partstat')).toUpperCase()];if(found){candidate=inv;status=found;break;}
  }catch{/* Ignore unrelated or malformed calendar attachments. */}
 }
 if(!candidate&&!relay){
  const refs=[mail.subject||'',mail.inReplyTo||'',...(Array.isArray(mail.references)?mail.references:[mail.references||''])].join(' ');
  const inv=Object.values(doc.invitations).find(i=>i.email.toLowerCase()===sender&&refs.includes(i.token));
  // Never match words inside the quoted request or forwarded email.
  const line=(mail.text||'').trim().split(/\r?\n/)[0].trim();
  const vote=line.toLowerCase().replace(/[.!\s]+$/g,'');
  if(inv&&/^(yes(?:[, ]+i can(?: make it)?)?|accept(?:ed)?|confirm(?:ed)?|i can make it)$/.test(vote)){
   candidate=inv;status='confirmed';
  }else if(inv&&/^(maybe|tentative)$/.test(vote)){
   candidate=inv;status='tentative';
  }else if(inv&&/^(no(?:[, ]+(?:sorry|i can['’]t(?: make it)?))?|decline[ds]?|unavailable|i can['’]t make it)$/.test(vote)){
   candidate=inv;status='declined';
  }
 }
 if(!candidate||candidate.status==='cancelled'||candidate.autoConfirmed||!candidate.sentAt)return false;
 if(candidate.status===status)return false;
 candidate.status=status;candidate.updatedAt=now;return true;
}
// Save before SMTP: an interrupted or ambiguous send must never be retried silently.
export async function deliver(doc,send,persist,now=new Date().toISOString(),limit=40){
 for(const m of Object.values(doc.mail))if(m.state==='sending'){m.state='uncertain';m.error='Delivery outcome unknown. Check Sent mail before retrying.';}
 await persist();let count=0;
 for(const m of Object.values(doc.mail)){
  if(count>=limit)break;
  if(!['pending','failed'].includes(m.state)||m.nextAttempt&&m.nextAttempt>now)continue;
  const i=doc.invitations[m.invitationId];if(!i||m.sequence!==i.sequence){m.state='superseded';continue;}
  if(m.attempts>=4)continue;
  m.state='sending';m.attempts++;await persist();count++;
  try{await send(m);m.state='sent';m.sentAt=now;i.sentAt=now;delete m.error;}
  catch(e){const rejected=Number(e.responseCode)>=400;m.state=rejected?'failed':'uncertain';m.error=rejected?'Gmail rejected delivery.':'Delivery outcome unknown. Check Gmail Sent mail.';m.nextAttempt=new Date(Date.parse(now)+15*60*1000*m.attempts).toISOString();}
  await persist();
 }
 await persist();return count;
}
