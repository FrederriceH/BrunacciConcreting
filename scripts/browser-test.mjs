import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import sharp from 'sharp';
async function attachConnection(target){await target.route(/^https:\/\/(tile\.openstreetmap\.org|basemaps\.cartocdn\.com)\//,async route=>{try{const r=await fetch(route.request().url(),{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'BrunacciConcreting/1.0 (+https://github.com/FrederriceH/BrunacciConcreting)','Referer':'https://frederriceh.github.io/BrunacciConcreting/'}});await route.fulfill({status:r.status,contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'},body:Buffer.from(await r.arrayBuffer())});}catch{await route.abort();}});await target.addInitScript(()=>{const native=window.fetch.bind(window);window.fetch=(input,options)=>{const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;if(/^https:\/\/(photon\.komoot\.io|portal\.spatial\.nsw\.gov\.au|mapsq\.six\.nsw\.gov\.au)\//.test(url))return Promise.resolve(new Response(JSON.stringify(url.includes('Address_Location')?{addressResult:{addresses:[]}}:{features:[]}),{headers:{'Content-Type':'application/json'}}));return native(input,options);};});await target.route('https://portal.spatial.nsw.gov.au/**',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{features:[]}}));await target.route('https://mapsq.six.nsw.gov.au/**',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{addressResult:{addresses:[]}}}));await target.route('https://photon.komoot.io/**',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{features:[]}}));}
const fixturePNG=await sharp({create:{width:20,height:20,channels:3,background:'#999999'}}).png().toBuffer();
let server;
async function startServer(){server=spawn(process.execPath,['scripts/serve.mjs'],{stdio:['ignore','pipe','inherit']});await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject);});}
await startServer();
await mkdir('screenshots',{recursive:true});
try{
 for(const [name,engine] of [['chromium',chromium],['webkit',webkit]].filter(([name])=>!process.env.TEST_BROWSER||process.env.TEST_BROWSER===name)){
  const browser=await engine.launch(),context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage(),errors=[];
  await attachConnection(context);
  let originOffline=false;
  page.on('pageerror',error=>{
   // WebKit can independently attempt a service-worker update during a cached
   // navigation. With the origin deliberately stopped, its network diagnostic
   // is expected; every other page error remains a test failure.
   if(name==='webkit'&&originOffline&&/^(?:https?:\/\/)?\/?127\.0\.0\.1:4173\/sw\.js due to access control checks\.$/.test(error.message)){console.log('webkit: expected offline service-worker network diagnostic');return;}
   errors.push(error.message);
  });
  page.on('console',message=>{if(/^(APP:|FILE:)/.test(message.text()))console.log(name+' '+message.text());});
  page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(15000);
  try{
  const reload=async()=>{await page.evaluate(()=>window.__reloadMarker=true);try{await page.reload({waitUntil:'domcontentloaded'});}catch(error){if(name!=='webkit'||!error.message.includes('internal error'))throw error;}await page.locator('.topbar').waitFor();assert.equal(await page.evaluate(()=>window.__reloadMarker),undefined);};
  await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Connect backup',exact:true}).waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Use on this phone'}).click();
  await page.evaluate(()=>new MutationObserver(()=>console.log('APP: '+document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'),{subtree:true,childList:true}));
  await page.locator('[data-view="crew"]').click();
  await page.locator('[data-action="new-contractor"]').first().click();
  await page.locator('[name="name"]').fill('Pat Worker');
  await page.locator('[name="email"]').fill('pat@example.com');await page.locator('[name="rate"]').fill('450');
  await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-view="jobs"]').click();
  await page.locator('.page-heading [data-action="new-job"]').click();
  await page.locator('[name="title"]').fill('Test driveway');
  await page.locator('[name="address"]').fill('1 Work Road, Sydney');
  await page.locator('[name="area"]').fill('100');await page.locator('[name="depth"]').fill('100');
  await page.locator('[name="notes"]').fill('Saved offline note');await page.locator('[name="quotePrice"]').fill('10000');
  await page.getByRole('button',{name:'Save job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.ok(await page.locator('.job-overview').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight-65),'Job overview fits on an iPhone screen');
  await page.locator('.job-money [data-action="expense-breakdown"]').first().click();await page.getByRole('heading',{name:'Expense breakdown',exact:true}).waitFor();assert.equal(await page.locator('#modal [data-action="new-expense"]').count(),1);await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('[data-action="book-concrete"]').click();
  await page.locator('[name="supplier"]').fill('Local Concrete');await page.locator('[name="bookedTime"]').fill('2026-12-02T07:00');await page.locator('[name="concretePrice"]').fill('2200');
  await page.getByRole('button',{name:'Save booking',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.equal(await page.locator('.job-title [aria-label="Concrete booked"]').count(),1);
  await page.locator('.subnav [data-tab="expenses"]').click();assert.match(await page.locator('main').innerText(),/\$2,200.00/);
  await page.locator('.subnav [data-tab="bookings"]').click();
  await page.locator('[data-action="new-event"]').click();
  await page.locator('[name="contractorIds"]').check();
  await page.getByRole('button',{name:'Save days',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.match(await page.locator('main').innerText(),/Pat Worker/);
  // Select dates directly in the month calendar, across a month boundary.
  // Multi-day selection is enabled by default.
  const firstDate=await page.locator('.day:not(.dim)').first().getAttribute('data-day');
  await page.locator('[data-day="'+firstDate+'"]').click();
  await page.locator('[data-action="next-month"]').click();await page.locator('.month-outgoing').waitFor({state:'hidden'});
  const secondDate=await page.locator('.day:not(.dim)').first().getAttribute('data-day');
  await page.locator('[data-day="'+secondDate+'"]').click();
  assert.match(await page.locator('.selection-bar').innerText(),/2 days selected/);
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.locator('[name="type-0"]').selectOption('excavate');
  await page.locator('[name="type-1"]').selectOption('pour');
  await page.locator('[name="contractorIds"]').check();
  await page.getByRole('button',{name:'Save days',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  // Swiping changes month without selecting a day.
  const beforeMonth=await page.locator('.toolbar h2').innerText();
  await page.locator('.calendar').dispatchEvent('touchstart',{touches:[{identifier:0,clientX:300,clientY:250}]});
  await page.locator('.calendar').dispatchEvent('touchmove',{touches:[{identifier:0,clientX:170,clientY:255}],cancelable:true});
  assert.notEqual(await page.locator('.calendar .days').evaluate(el=>getComputedStyle(el).transform),'none','Calendar follows the finger during the swipe');
  await page.locator('.calendar').dispatchEvent('touchend',{changedTouches:[{identifier:0,clientX:100,clientY:260}]});
  assert.notEqual(await page.locator('.toolbar h2').innerText(),beforeMonth);assert.ok(await page.locator('.calendar').evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.playState==='running')),'Swipe visibly animates both month grids');await page.locator('.month-outgoing').waitFor({state:'hidden'});
  await page.emulateMedia({reducedMotion:'reduce'});await page.locator('[data-action="next-month"]').click();assert.ok(await page.locator('.calendar').evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.effect.getKeyframes().some(k=>'opacity' in k))),'Reduce Motion still gets a fade transition');await page.locator('.month-outgoing').waitFor({state:'hidden'});await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('[data-view="jobs"]').click();await page.locator('[data-action="open-job"]').click();
  await page.locator('.job-quick-actions [data-action="new-expense"]').click();
  await page.locator('[name="title"]').fill('Pat labour');await page.locator('[name="amount"]').fill('450');
  const invoiceChooser=page.waitForEvent('filechooser');await page.locator('#scan-expense-invoice').click();assert.equal(await page.locator('#modal input[type=file]').getAttribute('capture'),'environment');await(await invoiceChooser).setFiles({name:'receipt.png',mimeType:'image/png',buffer:fixturePNG});await page.locator('#expense-invoices').getByText('receipt.png',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('.subnav [data-tab="expenses"]').first().click();assert.match(await page.locator('main').innerText(),/\$450.00/);
  await page.locator('.subnav [data-tab="invoices"]').first().click();await page.getByText('receipt.png',{exact:false}).first().waitFor();
  await page.locator('.subnav [data-tab="photos"]').click();
  await page.evaluate(()=>document.addEventListener('change',e=>{if(e.target.type==='file')console.log('FILE: change '+e.target.files.length);},true));
  const chooser=page.waitForEvent('filechooser');await page.locator('[data-action="add-file"][data-category="photo"]').click();
  await (await chooser).setFiles({name:'site.png',mimeType:'image/png',buffer:fixturePNG});
  console.log(name+' file inputs:',await page.locator('input[type=file]').evaluateAll(xs=>xs.map(x=>({files:x.files?.length,connected:x.isConnected}))));
  await page.getByText('site.png',{exact:false}).first().waitFor();
  assert.equal(await page.locator('main').getByText('receipt.png',{exact:false}).count(),0,'Invoice is absent from job photos');
  console.log(name+': saved booking, expense, scanned invoice and photo; waiting for offline cache');
  await page.evaluate(async()=>{await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not become ready')),10000))]);});
  await reload();await page.locator('[data-view="jobs"]').waitFor();
  console.log(name+': switching offline');
  // Playwright WebKit's offline emulation blocks SW responses (microsoft/playwright#42775).
  // Stop the origin for WebKit instead, then prove that fresh navigation uses cached files.
  if(name==='webkit'){originOffline=true;await new Promise(resolve=>{server.once('exit',resolve);server.kill();});await assert.rejects(fetch('http://127.0.0.1:4173/'));}else await context.setOffline(true);
  await reload();
  await page.locator('[data-view="jobs"]').click();
  await page.getByRole('heading',{name:'Test driveway',exact:true}).waitFor();
  await page.locator('[data-action="open-job"]').click();
  assert.match(await page.locator('main').innerText(),/Saved offline note/);
  await page.locator('[data-action="edit-job-current"]').click();
  await page.locator('[name="notes"]').fill('Edited with no reception');await page.getByRole('button',{name:'Save job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await reload();await page.locator('[data-view="jobs"]').click();await page.locator('[data-action="open-job"]').click();
  assert.match(await page.locator('main').innerText(),/Edited with no reception/);
  await page.locator('.subnav [data-tab="photos"]').click();await page.locator('[data-file]').waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-file]')?.naturalWidth>0,undefined,{timeout:15000});
  await page.screenshot({path:'screenshots/'+name+'-offline.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
  
  if(name==='webkit'){await startServer();originOffline=false;}else await context.setOffline(false);
  const backupFiles=new Map();let revision=0;
  const mockRequest=({url,method,body,headers:requestHeaders={}})=>{
   const u=new URL(url),isApp=u.pathname.includes('/BrunacciConcreting/'),filePath=decodeURIComponent(u.pathname.split('/contents/')[1]||''),path=isApp?'app:'+filePath:filePath,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Accept, Content-Type, X-GitHub-Api-Version','Access-Control-Allow-Methods':'GET, PUT, OPTIONS','Content-Type':'application/json'};
   if(method==='OPTIONS')return {status:204,headers,body:''};
   if(!filePath)return {status:200,headers,body:JSON.stringify({private:true,default_branch:'main',owner:{login:'Fred'},permissions:{push:true}})};
   if(method==='PUT'){const data=JSON.parse(body),old=backupFiles.get(path);if((old?.sha||undefined)!==(data.sha||undefined))return {status:409,headers,body:'{"message":"Conflict"}'};backupFiles.set(path,{sha:String(++revision),content:data.content});return {status:200,headers,body:'{"ok":true}'};}
   const file=backupFiles.get(path);if(!file)return {status:404,headers,body:'{"message":"Not Found"}'};
   if(requestHeaders.accept==='application/vnd.github.raw+json')return {status:200,headers:{...headers,'Content-Type':'application/octet-stream'},base64:file.content};
   return {status:200,headers,body:JSON.stringify({...file,encoding:'base64'})};
  };
  const installPageFixture=()=>{
   const nativeFetch=window.fetch.bind(window);
   window.fetch=async(input,options={})=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    if(!url.startsWith('https://api.github.com/'))return nativeFetch(input,options);
    const result=await window.__githubFixture({url,method:options.method||'GET',body:options.body,headers:Object.fromEntries(new Headers(options.headers).entries())});
    const body=result.base64?Uint8Array.from(atob(result.base64),c=>c.charCodeAt(0)):result.body;
    return new Response(result.status===204?null:body,{status:result.status,headers:result.headers});
   };
  };
  const attachBackup=async(target,currentPage)=>{
   if(name==='webkit'){
    // WebKit routing can bypass interception for requests observed by a service worker.
    // Mock only GitHub's API in the page; the app and offline cache still use real fetch.
    await target.exposeFunction('__githubFixture',mockRequest);
    await target.addInitScript(installPageFixture);
    if(currentPage)await currentPage.evaluate(installPageFixture);
   }else await target.route('https://api.github.com/**',async route=>{
    const req=route.request(),result=mockRequest({url:req.url(),method:req.method(),body:req.postData(),headers:req.headers()});
    await route.fulfill({status:result.status,headers:result.headers,body:result.base64?Buffer.from(result.base64,'base64'):result.body});
   });
  };
  await attachBackup(context,page);
  await page.locator('[data-view="more"]').click();await page.locator('[data-action="login"]').first().click();
  await page.locator('[name="token"]').fill('test-key');
  await page.getByRole('button',{name:'Connect',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.getByText('Backed up',{exact:true}).waitFor();
  // A response arriving through backup/refresh appears once and can be marked read.
  const backed=backupFiles.get('backup/state.json'),payload=JSON.parse(Buffer.from(backed.content,'base64').toString()),event=Object.values(payload.state.events)[0],person=event.contractorIds[0];
  payload.state.invitations.response={id:'response',eventId:event.id,jobId:event.jobId,contractorId:person,status:'confirmed',start:event.start,end:event.end,address:payload.state.jobs[event.jobId].address,createdAt:new Date().toISOString(),version:1};
  backed.content=Buffer.from(JSON.stringify(payload)).toString('base64');backed.sha=String(++revision);
  await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.locator('.notification-count').waitFor();
  await page.getByRole('button',{name:'Notifications',exact:true}).click();assert.match(await page.locator('main').innerText(),/Pat Worker accepted/);
  await page.getByRole('button',{name:'Mark all read',exact:true}).click();await page.locator('.notification-count').waitFor({state:'hidden'});
  for(const width of [320,390,430]){await page.setViewportSize({width,height:844});await page.locator('[data-view="calendar"]').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.waitForTimeout(300);await page.screenshot({path:'screenshots/'+name+'-calendar-'+width+'.png',fullPage:true});}
  await page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('brunacci-v1',1);r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv'),r=store.get('box');r.onsuccess=()=>{const box=r.result,j=Object.values(box.state.jobs).find(j=>!j.deleted);j.lat=-33.5559;j.lng=150.6643;j.addressPending=false;box.pending['jobs:'+j.id]={kind:'jobs',id:j.id,baseVersion:j.version||0,opId:crypto.randomUUID(),record:structuredClone(j)};store.put(box,'box');};tx.oncomplete=resolve;});db.close();});
  await reload();await page.locator('[data-view="more"]').click();await page.locator('[data-view="map"]').click();
  await page.locator('.job-pin').waitFor();assert.equal(await page.locator('.job-pin').count(),1);assert.ok((await page.locator('#job-map').boundingBox()).height>=400);
  await page.waitForFunction(()=>document.querySelectorAll('.leaflet-tile-loaded').length>=4,undefined,{timeout:20000});await page.screenshot({path:'screenshots/'+name+'-job-map.png',fullPage:true});
  await page.locator('.job-pin').click();await page.locator('.leaflet-popup-content button').click();
  assert.match(await page.locator('main').innerText(),/Test driveway/);await page.screenshot({path:'screenshots/'+name+'-job-details.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.locator('[data-view="more"]').click();
  // Sharing uses a subscription file; no Google client ID or token form.
  await page.locator('[data-action="feeds"]').click();await page.locator('[data-action="create-feed"]').click();
  await page.getByRole('button',{name:'Create link',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.link-box')?.textContent.includes('.ics'));
  await page.waitForTimeout(600);
  assert.ok([...backupFiles.keys()].some(k=>/^app:public\/calendars\/[a-f0-9]{64}\.ics$/.test(k)));
  const calendarFile=[...backupFiles].find(([k])=>k.startsWith('app:public/calendars/'))[1];
  const ics=Buffer.from(calendarFile.content,'base64').toString();assert.match(ics,/Sam - Work/);assert.doesNotMatch(ics,/Test driveway|Pat Worker|Edited with no reception/);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  asse…4027 tokens truncated…At:e.updatedAt||''};
 for(const [id,p] of Object.entries(state.contractors||state.people||{}))out.people[id]={id,name:p.name,email:p.email||'',deleted:!!p.deleted,updatedAt:p.updatedAt||''};
 for(const [id,j] of Object.entries(state.jobs||{}))out.jobs[id]={id,title:j.title,address:j.address||'',status:j.status,deleted:!!j.deleted,updatedAt:j.updatedAt||''};
 for(const [id,f] of Object.entries(state.feeds||{}))out.feeds[id]={id,name:f.name||'Work',displayName:f.displayName||'Sam',titleTemplate:f.titleTemplate||'{person} - Work',eventTypes:f.eventTypes||['excavate','prep','pour'],jobIds:f.jobIds||[],shareLocation:!!f.shareLocation,deleted:!!f.deleted,updatedAt:f.updatedAt||''};
 return out;
}
export function validateProjection(input){
 if(!input||JSON.stringify(input).length>900000)throw Error('Calendar sync is too large.');
 const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
 for(const kind of ['events','people','jobs','feeds']){
  if(!input[kind]||typeof input[kind]!=='object'||Array.isArray(input[kind])||Object.keys(input[kind]).length>2000)throw Error('Invalid '+kind);
  for(const [key,r] of Object.entries(input[kind])){if(!id(key)||!r||r.id!==key)throw Error('Invalid record ID.');if(r.updatedAt&&!Number.isFinite(Date.parse(r.updatedAt)))throw Error('Invalid modification date.');}
 }
 for(const e of Object.values(input.events)){if(!id(e.jobId)||!Array.isArray(e.contractorIds)||e.contractorIds.length>50||e.contractorIds.some(c=>!id(c)))throw Error('Invalid crew.');if(localUTC(e.start)>=localUTC(e.end))throw Error('Invalid day times.');if(!['excavate','prep','pour','other'].includes(e.type))throw Error('Invalid work type.');}
 for(const p of Object.values(input.people))if(typeof p.name!=='string'||p.name.length>180||p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||p.email?.length>254)throw Error('Invalid contractor.');
 for(const j of Object.values(input.jobs))if(typeof j.title!=='string'||j.title.length>180||typeof j.address!=='string'||j.address.length>1000)throw Error('Invalid job.');
 return project(input);
}
export const signature=(e,p)=>JSON.stringify([e.start,e.end,e.type,e.jobId,p.email.toLowerCase()]);
export function active(doc,e,p){const j=doc.jobs[e?.jobId];return !!(e&&!e.deleted&&j&&!j.deleted&&!['cancelled','rejected'].includes(j.status)&&p&&!p.deleted&&p.email&&e.contractorIds.includes(p.id));}
export function enqueue(doc,inv,kind,now){
 const id=inv.id+':'+inv.sequence+':'+kind;if(doc.mail[id])return;
 doc.mail[id]={id,invitationId:inv.id,sequence:inv.sequence,kind,createdAt:now,attempts:0,state:'pending'};
}
export async function applyProjection(doc,input,ownerEmail,now=new Date().toISOString()){
 for(const kind of ['events','people','jobs'])for(const [id,r] of Object.entries(input[kind])){const old=doc[kind][id];if(old?.updatedAt&&r.updatedAt<old.updatedAt)continue;if(old?.updatedAt&&old.updatedAt===r.updatedAt&&JSON.stringify(old)!==JSON.stringify(r))throw Object.assign(Error('Calendar record changed on another device. Refresh backup before retrying.'),{status:409});if(JSON.stringify(old)!==JSON.stringify(r))doc.icalRevision=(doc.icalRevision||0)+1;doc[kind][id]=r;}
 // Absence is never deletion: restoring a phone cannot erase server records.
 for(const [id,f] of Object.entries(input.feeds)){const old=doc.feeds[id];if(old?.updatedAt&&f.updatedAt<old.updatedAt||old?.deleted&&!f.deleted&&f.updatedAt<=old.updatedAt)continue;doc.feeds[id]={...f,token:old?.token||token()};}
 for(const inv of Object.values(doc.invitations)){
  const e=doc.events[inv.eventId],p=doc.people[inv.contractorId];
  if(!active(doc,e,p)&&inv.status!=='cancelled'){inv.status='cancelled';inv.sequence++;inv.updatedAt=now;for(const m of Object.values(doc.mail))if(m.invitationId===inv.id&&m.state==='pending')m.state='superseded';if(inv.sentAt&&!inv.autoConfirmed)enqueue(doc,inv,'cancel',now);}
 }
 for(const e of Object.values(doc.events))for(const id of new Set(e.contractorIds||[])){
  const p=doc.people[id];if(!active(doc,e,p))continue;
  const key=await hash(e.id+':'+p.id),old=doc.invitations[key],sig=signature(e,p);
  if(old?.signature===sig&&old.status!=='cancelled')continue;
  if(localUTC(e.end)<now)continue;
  if(old)for(const m of Object.values(doc.mail))if(m.invitationId===key&&m.state==='pending')m.state='superseded';
  const inv={id:key,eventId:e.id,contractorId:p.id,jobId:e.jobId,start:e.start,end:e.end,type:e.type,email:p.email,signature:sig,token:token(),sequence:(old?.sequence||0)+1,status:p.email.toLowerCase()===ownerEmail.trim().toLowerCase()?'confirmed':'pending',autoConfirmed:p.email.toLowerCase()===ownerEmail.trim().toLowerCase(),updatedAt:now,sentAt:old?.sentAt||null};
  doc.invitations[key]=inv;const feedID='crew_'+p.id;if(!doc.feeds[feedID])doc.feeds[feedID]={id:feedID,name:p.name+' · Work',displayName:p.name,titleTemplate:'{job} · {type}',shareLocation:true,eventTypes:['excavate','prep','pour','other'],contractorId:p.id,token:token()};if(!inv.autoConfirmed)enqueue(doc,inv,old?.sentAt?'update':'invite',now);
 }
 return doc;
}
export function publicInvitations(doc){return Object.values(doc.invitations).map(i=>({id:i.id,eventId:i.eventId,contractorId:i.contractorId,jobId:i.jobId,start:i.start,end:i.end,type:i.type,status:i.status,autoConfirmed:i.autoConfirmed,personEmail:i.email,createdAt:i.updatedAt,delivery:i.autoConfirmed?'self':Object.values(doc.mail).some(m=>m.invitationId===i.id&&m.sequence===i.sequence&&m.state==='failed')?'failed':i.sentAt?'sent':'queued'}));}
export function feedICS(doc,feed){
 const events={};for(const [id,e] of Object.entries(doc.events)){if(feed.contractorId&&!e.contractorIds.includes(feed.contractorId))continue;const inv=feed.contractorId?Object.values(doc.invitations).find(i=>i.eventId===id&&i.contractorId===feed.contractorId):null;events[id]={...e,deleted:e.deleted||!!feed.contractorId&&inv?.status!=='confirmed',version:doc.icalRevision||0,updatedAt:inv?.updatedAt||e.updatedAt};}return calendarICS({events,jobs:doc.jobs,contractors:doc.people},feed);
}
export function requestICS(doc,inv,publicURL,ownerEmail){
 const e=doc.events[inv.eventId],j=doc.jobs[inv.jobId],cfg={displayName:'Brunacci',titleTemplate:'{job} · {type}',shareLocation:true,eventTypes:['excavate','prep','pour','other']};
 let ics=calendarICS({events:{[e.id]:{...e,deleted:e.deleted||inv.status==='cancelled'}},jobs:{[j.id]:j},contractors:doc.people},cfg,e.id,inv.status==='cancelled'?'CANCEL':'PUBLISH');
 ics=ics.replace(/SEQUENCE:\d+/, 'SEQUENCE:'+(doc.icalRevision||inv.sequence)).replace('END:VEVENT',foldLine('URL:'+publicURL+'/r/'+inv.token)+'\r\nEND:VEVENT');return ics;
}
