import {emptyState,validate} from './domain.js';
const enc=new TextEncoder(),dec=new TextDecoder();
export function encode64(bytes){let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);}
export function decode64(value){return Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0));}
export class GitHubBackup {
 constructor(config,fetcher=(...args)=>fetch(...args)){if(!/^[\w.-]+\/[\w.-]+$/.test(config.repository||''))throw Error('Enter a repository as owner/name.');this.config=config;this.fetcher=fetcher;this.root='https://api.github.com/repos/'+config.repository;this.branch=config.branch||'main';}
 async call(url,options={},raw=false){
  const response=await this.fetcher(url,{...options,cache:'no-store',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+this.config.token,Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
  if(!response.ok){let message;try{message=(await response.json()).message;}catch{}throw Object.assign(Error(response.status===401?'Backup access key expired or is incorrect.':response.status===403||response.status===429?'GitHub backup access or rate limit needs attention.':message||'GitHub backup is unavailable.'),{status:response.status});}
  return raw?response:response.json();
 }
 async connect(){const repo=await this.call(this.root);if(!repo.private)throw Error('Use a private repository for job backups.');if(repo.permissions?.push===false)throw Error('This access key needs Contents read and write permission.');this.branch=repo.default_branch;return {account:repo.owner.login,branch:this.branch};}
 fileURL(path){return this.root+'/contents/'+path.split('/').map(encodeURIComponent).join('/')+'?ref='+encodeURIComponent(this.branch);}
 async readState(){
  try{const data=await this.call(this.fileURL('backup/state.json'));const text=data.encoding==='none'?await(await this.call(this.fileURL('backup/state.json'),{},true)).text():dec.decode(decode64(data.content));const payload=JSON.parse(text);if(payload.format!=='brunacci-v1')throw Error('This repository contains an incompatible backup.');return {state:{...emptyState(),...payload.state},sha:data.sha};}
  catch(error){if(error.status===404)return {state:emptyState(),sha:null};throw error;}
 }
 async sync(changes){
  for(const c of changes){validate(c.kind,c.record);if(c.id!==c.record.id||!Number.isSafeInteger(c.baseVersion)||c.baseVersion<0)throw Error('Invalid queued change.');}
  for(let attempt=0;attempt<4;attempt++){
   const current=await this.readState(),state=current.state,accepted=[],conflicts=[];let writes=0;
   for(const c of changes){
    const old=state[c.kind][c.id];
    if(c.opId&&old?.mutationId===c.opId){accepted.push({kind:c.kind,id:c.id,version:old.version});continue;}
    if((old?.version||0)!==c.baseVersion){conflicts.push({kind:c.kind,id:c.id});continue;}
    const record={...c.record,version:c.baseVersion+1,updatedAt:new Date().toISOString(),mutationId:c.opId||null};
    state[c.kind][c.id]=record;accepted.push({kind:c.kind,id:c.id,version:record.version});writes++;
   }
   if(!writes)return {state,accepted,conflicts};
   const payload=JSON.stringify({format:'brunacci-v1',savedAt:new Date().toISOString(),state});
   try{
    await this.call(this.root+'/contents/backup/state.json',{method:'PUT',body:JSON.stringify({message:'Back up job records',content:encode64(enc.encode(payload)),branch:this.branch,...(current.sha?{sha:current.sha}:{})})});
    return {state,accepted,conflicts};
   }catch(error){if(![409,422].includes(error.status)||attempt===3)throw error;}
  }
 }
 async putFile(id,blob,category='photo'){
  if(blob.size>8388608)throw Error('Files must be smaller than 8 MB.');
  const path=(category==='invoice'?'invoices/':'photos/')+id;
  try{await this.call(this.fileURL(path));return;}catch(e){if(e.status!==404)throw e;}
  await this.call(this.root+'/contents/'+path,{method:'PUT',body:JSON.stringify({message:'Back up job photo or document',content:encode64(new Uint8Array(await blob.arrayBuffer())),branch:this.branch})});
 }
 async publishCalendar(token,content){
  if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid calendar link.');
  const path='public/calendars/'+token+'.ics';
  for(let attempt=0;attempt<3;attempt++){
   let old;try{old=await this.call(this.fileURL(path));}catch(e){if(e.status!==404)throw e;}
   if(content===null&&!old)return;
   if(content!==null&&old?.content&&dec.decode(decode64(old.content))===content)return;
   try{await this.call(this.root+'/contents/'+path,{method:content===null?'DELETE':'PUT',body:JSON.stringify({message:content===null?'Remove shared calendar':'Update shared calendar',branch:this.branch,...(old?{sha:old.sha}:{}),...(content===null?{}:{content:encode64(enc.encode(content))})})});return;}catch(e){if(![409,422].includes(e.status)||attempt===2)throw e;}
  }
 }
 async getFile(id,type,storagePath){const path=storagePath&&/^(photos|invoices)\/[a-zA-Z0-9_-]+$/.test(storagePath)?storagePath:'photos/'+id;const response=await this.call(this.fileURL(path),{},true);return new Blob([await response.arrayBuffer()],{type:type||'application/octet-stream'});}
}
