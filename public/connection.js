import {queueChange,KINDS} from './domain.js';
export const BACKUP_REPOSITORY='FrederriceH/BCBackups';
export const APP_REPOSITORY='FrederriceH/BrunacciConcreting';
export function retireOldConnection(box){
 if(box.github&&box.github.repository?.toLowerCase()!==BACKUP_REPOSITORY.toLowerCase()){
  delete box.github;box.email='';box.lastSync=null;box.publishedFeeds={};box.backupPrompted=false;
 }
}
export function queueMissingRecords(state,pending,cloud){
 let next={...pending};
 for(const kind of KINDS)for(const record of Object.values(state[kind]||{})){
  if(cloud[kind]?.[record.id])continue;
  const key=kind+':'+record.id;delete next[key];
  next=queueChange(next,kind,record,null);
 }
 return next;
}
