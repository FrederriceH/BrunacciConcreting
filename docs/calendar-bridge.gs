// Google Apps Script: limited bridge for Brunacci-managed events only.
// Add the Calendar advanced service before running setup.
function setup(){
  const props=PropertiesService.getScriptProperties();
  if(!props.getProperty('BRUNACCI_KEY'))props.setProperty('BRUNACCI_KEY',(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase());
  Calendar.CalendarList.get('primary');
  console.log('Connection key: '+props.getProperty('BRUNACCI_KEY'));
}
function output_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function equal_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function doPost(e){
 const lock=LockService.getScriptLock();let held=false;
 try{
  if(!e||!e.postData||e.postData.contents.length>50000)return output_({ok:false,status:400,error:'Invalid request.'});
  const q=JSON.parse(e.postData.contents),key=PropertiesService.getScriptProperties().getProperty('BRUNACCI_KEY');
  if(!key||!equal_(q.key,key))return output_({ok:false,status:403,error:'Invalid connection key.'});
  if(q.path==='ping')return output_({ok:true,data:{connected:true}});
  const method=q.method,path=q.path,match=typeof path==='string'&&path.match(/^\/(b[a-f0-9]{64})(?:\?sendUpdates=(?:all|none))?$/);
  const id=match&&match[1],payload=q.payload,notify=/sendUpdates=none$/.test(path)?'none':'all';
  if(method==='POST'&&path==='?sendUpdates=all'){
   if(!payload||!/^b[a-f0-9]{64}$/.test(payload.id)||!valid_(payload))return output_({ok:false,status:400,error:'Invalid event.'});
  }else if(!id||!['GET','PATCH','DELETE'].includes(method))return output_({ok:false,status:400,error:'Unsupported calendar operation.'});
  lock.waitLock(20000);held=true;
  let data;
  if(method==='POST'){data=Calendar.Events.insert(payload,'primary',{sendUpdates:'all'});}
  else{
   const old=Calendar.Events.get('primary',id);
   if(!['request','shared'].includes(old.extendedProperties&&old.extendedProperties.private&&old.extendedProperties.private.brunacciKind))return output_({ok:false,status:403,error:'Not a Brunacci-managed event.'});
   if(method==='GET')data=old;
   if(method==='PATCH'){const detailOnly=notify==='none'&&payload&&Object.keys(payload).every(k=>['summary','description','location','extendedProperties','guestsCanModify','guestsCanInviteOthers','guestsCanSeeOtherGuests'].includes(k));if(!detailOnly&&!valid_(Object.assign({},old,payload)))return output_({ok:false,status:400,error:'Invalid event.'});data=Calendar.Events.patch(payload,'primary',id,{sendUpdates:notify});}
   if(method==='DELETE'){Calendar.Events.remove('primary',id,{sendUpdates:'all'});data={};}
  }
  return output_({ok:true,data:data||{}});
 }catch(err){
  const msg=String(err.message||err),status=/not found/i.test(msg)?404:/gone|deleted/i.test(msg)?410:/already exists|duplicate/i.test(msg)?409:500;
  return output_({ok:false,status,error:'Calendar request failed ('+status+').'});
 }finally{if(held)lock.releaseLock();}
}
function valid_(p){return p&&typeof p.summary==='string'&&p.summary.length<500&&p.start&&p.end&&p.extendedProperties&&p.extendedProperties.private&&['request','shared'].includes(p.extendedProperties.private.brunacciKind)&&Array.isArray(p.attendees)&&p.attendees.length===1&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.attendees[0].email||'')&&!p.recurringEventId&&!p.recurrence&&!p.attachments&&!p.conferenceData;}
