import nodemailer from 'nodemailer';
import {ImapFlow} from 'imapflow';
export function gmailError(error,stage){
 if(error?.code==='EAUTH'||error?.authenticationFailed||error?.responseStatus==='NO')return 'Gmail rejected the address or app password. Create a new 16-letter app password for this Gmail account and try again.';
 if(['ETIMEDOUT','ETIMEOUT','ECONNECTION','ESOCKET','ECONNREFUSED','ENOTFOUND'].includes(error?.code))return 'Gmail could not be reached. Try Connect Gmail again.';
 if([401,403,404].includes(error?.status))return 'The saved backup key cannot access BCBackups. Reconnect backup with a Contents read/write key, then try Gmail again.';
 return stage==='inbox'?'Gmail inbox access failed. Check the app password and any Google Workspace mail restrictions.':stage==='sending'?'Gmail sending access failed. Check the app password and any Google Workspace mail restrictions.':'GitHub could not save the connection result in the private backup. Check backup access and retry.';
}
export async function checkGmail({owner,password,onStage=async()=>{},createIMAP=options=>new ImapFlow(options),createSMTP=options=>nodemailer.createTransport(options)}){
 let stage='inbox';
 try{
  await onStage(stage);const auth={user:owner,pass:password};
  const imap=createIMAP({host:'imap.gmail.com',port:993,secure:true,auth,logger:false,connectionTimeout:20000,socketTimeout:20000});
  try{await imap.connect();await imap.mailboxOpen('INBOX',{readOnly:true});}finally{await imap.logout().catch(()=>{});}
  stage='sending';await onStage(stage);
  const smtp=createSMTP({host:'smtp.gmail.com',port:465,secure:true,auth,logger:false,debug:false,connectionTimeout:20000,greetingTimeout:20000,socketTimeout:20000});
  try{await smtp.verify();}finally{smtp.close();}
  return {state:'connected',stage:'complete',issue:''};
 }catch(error){return {state:'error',stage,issue:gmailError(error,stage)};}
}
