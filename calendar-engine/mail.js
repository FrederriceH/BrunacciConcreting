import ICAL from 'ical.js';
import {calendarICS,foldLine} from '../public/domain.js';
import {escape} from './core.js';
const clean=v=>String(v||'').replace(/[\r\n]/g,' ');
export function invitationICS(doc,inv,owner){
 const event=doc.events[inv.eventId],job=doc.jobs[inv.jobId],cancelled=inv.status==='cancelled';
 let ics=calendarICS({events:{[event.id]:{...event,deleted:cancelled,version:inv.sequence}},jobs:{[job.id]:job}}, {titleTemplate:'{job} · {type}',shareLocation:true},event.id,cancelled?'CANCEL':'REQUEST');
 ics=ics.replace(/UID:[^\r\n]+/,'UID:'+inv.id+'@brunacci.app').replace(/SEQUENCE:\d+/,'SEQUENCE:'+inv.sequence);
 const result=ics.replace('END:VEVENT',[
  'ORGANIZER:mailto:'+clean(owner),
  'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:'+clean(inv.email),
  'DESCRIPTION:To confirm with Brunacci Concreting\\, send an email reply with Accept\\, Maybe or Decline. Your calendar app may not forward its RSVP.',
 ].map(foldLine).join('\r\n')+'\r\nEND:VEVENT');
 return result.replace(/\r\n[ \t]/g,'').trimEnd().split('\r\n').map(foldLine).join('\r\n')+'\r\n';
}
export function outgoing(doc,operation,owner){
 const inv=doc.invitations[operation.invitationId],job=doc.jobs[inv.jobId],cancelled=operation.kind==='cancel';
 const subject=(cancelled?'Cancelled':operation.kind==='update'?'Updated work day':'Work request')+': '+clean(job.title)+' [BC:'+inv.token+']';
 const labels={Accept:'Email acceptance',Maybe:'Email maybe',Decline:'Email decline'};
 const links=['Accept','Maybe','Decline'].map(answer=>'<a href="'+escape('mailto:'+owner+'?subject='+encodeURIComponent('Re: '+subject)+'&body='+encodeURIComponent(answer))+'" style="display:inline-block;padding:10px 16px;margin:4px;border:1px solid #aaa;border-radius:6px;color:#213b30;text-decoration:none">'+labels[answer]+'</a>').join(' ');
 return {from:{name:'Brunacci Concreting',address:owner},to:inv.email,replyTo:owner,subject,messageId:'<'+inv.token+'.'+operation.kind+'@brunacci.app>',
  text:(cancelled?'This work day has been cancelled.':'Work day: '+job.title+'\n'+inv.type+' · '+inv.start.replace('T',' ')+' to '+inv.end.replace('T',' '))+'\n'+job.address+'\n\n'+(cancelled?'Your calendar cancellation is attached.':'ACTION REQUIRED: Please reply with Accept, Maybe or Decline as the first line, then press Send. Your calendar app may show Yes, No or Maybe buttons that do not send us a response. The attached calendar file is for your diary.'),
  html:'<p>'+escape(cancelled?'This work day has been cancelled.':'Work day: '+job.title)+'</p><p>'+escape(inv.type+' · '+inv.start.replace('T',' ')+' to '+inv.end.replace('T',' '))+'<br>'+escape(job.address)+'</p>'+(cancelled?'<p>Your calendar cancellation is attached.</p>':'<p><strong>Please confirm directly with Brunacci Concreting.</strong></p><p>Choose one of our email response buttons below, then press <strong>Send</strong> in the email composer. Alternatively, reply to this email with Accept, Maybe or Decline.</p><p>'+links+'</p><p><strong>Note:</strong> Gmail or your calendar app may show its own Yes, No or Maybe buttons. These may update your personal calendar without sending us your response. Use the email response buttons above to make sure we receive it.</p><p>The attached calendar invitation is for your diary.</p>'),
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
  if(inv&&/^(accept(?:ed)?|yes|confirm(?:ed)?|maybe|tentative|decline[ds]?|no|unavailable)[.!\s]*$/i.test(line)){
   candidate=inv;status=/^(accept|yes|confirm)/i.test(line)?'confirmed':/^(maybe|tentative)/i.test(line)?'tentative':'declined';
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
