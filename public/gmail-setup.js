import {APP_REPOSITORY} from './connection.js';
export const setupKeyURL='https://github.com/settings/personal-access-tokens/new?'+new URLSearchParams({name:'Brunacci Gmail setup',description:'One-time permission to configure Gmail calendar secrets and start its connection test',target_name:APP_REPOSITORY.split('/')[0],expires_in:'7',secrets:'write',actions:'write'});
export function gmailCredentials(email,password){
 email=String(email||'').trim().toLowerCase();password=String(password||'').replace(/\s/g,'');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter the full Gmail address.');
 if(!/^[a-z]{16}$/i.test(password))throw Error('Paste Google’s 16-letter app password, not your usual Gmail password. Spaces are fine.');
 return {email,password};
}
export class GmailSetup {
 constructor(token,{fetcher=(...args)=>fetch(...args),seal=async(value,key)=>(await import('./setup-crypto.js')).sealSecret(value,key)}={}){this.token=token;this.fetcher=fetcher;this.seal=seal;this.root='https://api.github.com/repos/'+APP_REPOSITORY;}
 async call(path,method='GET',body){
  let response;try{response=await this.fetcher(this.root+path,{method,cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+this.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch{throw Error('Could not reach GitHub. Check your internet connection and try again.');}
  if(!response.ok){const denied=[401,403,404].includes(response.status);throw Object.assign(Error(denied?'GitHub needs a setup key with Secrets and Actions read/write access to BrunacciConcreting.':response.status===422?'GitHub could not start this calendar version. Refresh the app and try again.':'GitHub could not complete setup. Try again in a moment.'),{code:denied?'SETUP_ACCESS':'GITHUB_SETUP',status:response.status});}
  if(response.status===204)return null;const text=await response.text();return text?JSON.parse(text):null;
 }
 async configure({email,password,backupToken,setupId,onProgress=()=>{}}){
  const credentials=gmailCredentials(email,password);if(!backupToken)throw Error('Connect the private backup first.');
  onProgress('Checking GitHub access…');
  const key=await this.call('/actions/secrets/public-key');
  // Confirm Actions write permission before changing any credentials; pause scheduled runs during setup.
  await this.call('/actions/workflows/calendar.yml/disable','PUT');
  onProgress('Saving Gmail securely…');
  const secrets={CALENDAR_MAIL_USER:credentials.email,CALENDAR_MAIL_PASSWORD:credentials.password,CALENDAR_BACKUP_TOKEN:backupToken};
  try{
   for(const [name,value] of Object.entries(secrets)){
    const encrypted_value=await this.seal(value,key.key);
    await this.call('/actions/secrets/'+name,'PUT',{encrypted_value,key_id:key.key_id});
   }
  }catch(error){
   // Delivery stays paused in the backed-up settings during a failed setup.
   await this.call('/actions/workflows/calendar.yml/enable','PUT').catch(()=>{});
   throw error;
  }
  await this.call('/actions/workflows/calendar.yml/enable','PUT');
  onProgress('Starting Gmail connection test…');
  await this.start(setupId);return {setupId,email:credentials.email};
 }
 start(setupId){return this.call('/actions/workflows/calendar.yml/dispatches','POST',{ref:'main',inputs:setupId?{setup_id:setupId}:{}});}
 async latestRun(since,setupId){const data=await this.call('/actions/workflows/calendar.yml/runs?event=workflow_dispatch&per_page=10');return data.workflow_runs?.find(r=>Date.parse(r.created_at)>=Date.parse(since)-2000&&r.display_title==='Check Gmail '+setupId);}
}
export async function waitForGmail({setupId,readStatus,onProgress=()=>{},checkRun,wait=ms=>new Promise(r=>setTimeout(r,ms)),timeout=180000,now=()=>Date.now()}){
 const started=now();let polls=0;
 while(now()-started<timeout){
  const status=await readStatus(),check=status.setup;
  if(check?.id===setupId){
   if(check.state==='connected')return status;
   if(check.state==='error')throw Error(check.issue||status.issue||'Gmail could not connect. Try a new app password.');
   onProgress(check.stage==='sending'?'Checking Gmail sending access…':'Checking Gmail inbox access…');
  }else onProgress('Waiting for GitHub to start the Gmail check…');
  if(checkRun&&++polls%4===0){const run=await checkRun();if(run?.status==='completed'&&run.conclusion!=='success')throw Error('GitHub could not finish the connection test. Check that your saved backup key has Contents read/write access to BCBackups, then try again.');}
  await wait(3000);
 }
 throw Object.assign(Error('GitHub is still queued. You can close this screen; use Check connection to see the result later.'),{code:'SETUP_WAITING'});
}
