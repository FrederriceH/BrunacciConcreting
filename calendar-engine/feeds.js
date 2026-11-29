import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import {calendarICS} from '../public/domain.js';
export async function publishFeeds(state,directory='public/calendars'){
 await mkdir(directory,{recursive:true});const feeds=[];
 // Only explicit, opt-in feeds become public. No internal queue or contractor feeds.
 for(const f of Object.values(state.feeds||{})){
  if(!/^[a-f0-9]{64}$/.test(f.shareToken||''))continue;
  const path=directory+'/'+f.shareToken+'.ics';if(f.deleted){await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});continue;}
  const content=calendarICS(state,f);let old='';try{old=await readFile(path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}if(old!==content)await writeFile(path,content);
  feeds.push({id:f.id,token:f.shareToken});
 }
 return feeds;
}
