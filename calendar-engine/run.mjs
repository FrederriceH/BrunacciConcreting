import nodemailer from 'nodemailer';
import {ImapFlow} from 'imapflow';
import {simpleParser} from 'mailparser';
import {Repository} from './github.js';
import {project,validateProjection,applyProjection,publicInvitations} from './core.js';
import {applyReply,calendarRelay,deliver,outgoing} from './mail.js';
import {publishFeeds} from './feeds.js';
import {checkGmail,gmailError} from './setup.mjs';
const env=process.env,owner=(env.CALENDAR_MAIL_USER||'').trim().toLowerCase(),password=(env.CALENDAR_MAIL_PASSWORD||'').replace(/\s/g,'');
async function run(){
 if(env.CALENDAR_SETUP_ID){
  if(!/^[a-f0-9-]{36}$/.test(env.CALENDAR_SETUP_ID))throw Error('Invalid setup check.');
  if(!env.CALENDAR_BACKUP_TOKEN)throw Error('Calendar backup access has not been saved. Reconnect Gmail in the app.');
  const repo=new Repository(env.CALENDAR_BACKUP_REPOSITORY||'FrederriceH/BCBackups',env.CALENDAR_BACKUP_TOKEN);
  const old=await repo.read('calendar/status.json',{format:'brunacci-calendar-v1',invitations:[],feeds:[]});
  const result={...old,format:'brunacci-calendar-v1',owner,issue:'',setup:{id:env.CALENDAR_SETUP_ID,state:'checking',stage:'inbox'},checkedAt:new Date().toISOString()};
  const report=async stage=>{result.setup.stage=stage;result.checkedAt=new Date().toISOString();await repo.write('calendar/status.json',result);};
  await report('inbox');
  const outcome=await checkGmail({owner,password,onStage:report});
  result.setup={...result.setup,...outcome};result.issue=outcome.issue;result.checkedAt=new Date().toISOString();await repo.write('calendar/status.json',result);
  console.log(outcome.state==='connected'?'Gmail sending and inbox access verified. No invitations sent by this check.':outcome.issue);
  if(outcome.state!=='connected')process.exitCode=1;return;
 }
 if(!env.CALENDAR_BACKUP_TOKEN){console.log('Calendar inactive: connect the private backup using docs/GMAIL-CALENDAR.md.');return;}
 const repo=new Repository(env.CALENDAR_BACKUP_REPOSITORY||'FrederriceH/BCBackups',env.CALENDAR_BACKUP_TOKEN);
 const backup=await repo.read('backup/state.json',null);
 if(!backup||backup.format!=='brunacci-v1'){console.log('Calendar is waiting for a private backup.');return;}
 const prior=await repo.read('calendar/status.json',null);
 const feeds=await publishFeeds(backup.state);
 const reporting={format:'brunacci-calendar-v1',checkedAt:new Date().toISOString(),owner,feeds,...(prior?.setup?{setup:prior.setup}:{})};
 if(backup.state?.settings?.main?.calendarMode!=='github'){
  await repo.write('calendar/status.json',{...reporting,issue:'',invitations:prior?.invitations||[]});
  console.log('Shared calendars processed. Gmail delivery is paused.');return;
 }
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)||!password){
  await repo.write('calendar/status.json',{...reporting,issue:'Reconnect Gmail in the app to resume delivery.',invitations:prior?.invitations||[]});
  process.exitCode=1;return;
 }
 const doc=await repo.read('calendar/engine.json',{events:{},people:{},jobs:{},feeds:{},invitations:{},mail:{},icalRevision:0});
 let saved=JSON.stringify(doc);const save=async()=>{const value=JSON.stringify(doc);if(value!==saved){await repo.write('calendar/engine.json',doc);saved=value;}};let issue='',stage='calendar';
 try{
  await applyProjection(doc,validateProjection(project(backup.state)),owner);
  const retry=backup.state.settings.main.calendarRetryNonce;if(retry&&doc.retryNonce!==retry){for(const m of Object.values(doc.mail))if(['failed','uncertain'].includes(m.state)){m.state='pending';m.attempts=0;delete m.nextAttempt;}doc.retryNonce=retry;}await save();
  const auth={user:owner,pass:password};
  let inboxIssue='';
  const client=new ImapFlow({host:'imap.gmail.com',port:993,secure:true,auth,logger:false,socketTimeout:30000,connectionTimeout:30000});
  try{
   stage='inbox';await client.connect();const mailboxes=await client.list();const mailbox=mailboxes.find(m=>m.specialUse==='\\All')?.path||'INBOX';const lock=await client.getMailboxLock(mailbox,{readOnly:true});
   try{
    const validity=String(client.mailbox.uidValidity),cursor=doc.inbox?.mailbox===mailbox&&doc.inbox?.parserVersion===3&&doc.inbox?.validity===validity?doc.inbox.uid:0;
    const since=new Date(Date.now()-30*86400000);
    const senders=[...new Set(Object.values(doc.invitations).filter(i=>!i.autoConfirmed&&i.sentAt&&i.status!=='cancelled').map(i=>i.email.toLowerCase())),'calendar-notification@google.com','calendar-server@google.com'];
    const uids=(await client.search({since,or:senders.map(from=>({from}))},{uid:true})).filter(n=>n>cursor).sort((a,b)=>a-b).slice(0,200);
    // Fetch without changing Seen or moving/deleting messages.
    for(const uid of uids){
     const meta=await client.fetchOne(uid,{size:true,envelope:true},{uid:true});const from=meta?.envelope?.from||[];const known=from.length===1&&(calendarRelay(from[0].address)||Object.values(doc.invitations).some(i=>!i.autoConfirmed&&i.email.toLowerCase()===from[0].address?.toLowerCase()));if(known&&meta.size<=2*1024*1024){const message=await client.fetchOne(uid,{source:true},{uid:true});if(message?.source){const parsed=await simpleParser(message.source,{skipHtmlToText:true,skipTextToHtml:true,maxHtmlLengthToParse:0});applyReply(doc,parsed);}}
     doc.inbox={mailbox,parserVersion:3,validity,uid};
    }
   }finally{lock.release();}
  }catch(error){inboxIssue=gmailError(error,'inbox');}
  finally{await client.logout().catch(()=>{});}
  await save();
  const smtp=nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth,logger:false,debug:false,connectionTimeout:30000,greetingTimeout:30000,socketTimeout:30000});
  try{stage='sending';await deliver(doc,m=>smtp.sendMail(outgoing(doc,m,owner)),save);issue=inboxIssue;}finally{smtp.close();}
 }catch(error){issue=gmailError(error,stage);}
 const invitations=publicInvitations(doc).map(i=>{const inv=doc.invitations[i.id];const m=Object.values(doc.mail).find(m=>m.invitationId===i.id&&m.sequence===inv.sequence&&['failed','uncertain','sending'].includes(m.state));return {...i,delivery:m?.state||i.delivery};});
 await repo.write('calendar/status.json',{...reporting,checkedAt:new Date().toISOString(),issue,invitations});
 if(issue){process.exitCode=1;console.log(issue);}else console.log('Gmail calendar processed. Private mail and job data remain in BCBackups.');
}
run().catch(()=>{console.error('Calendar stopped safely. Check access to the private backup repository.');process.exitCode=1;});
