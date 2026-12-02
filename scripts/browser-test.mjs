import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import sharp from 'sharp';
import sodium from 'libsodium-wrappers';
await sodium.ready;const setupPair=sodium.crypto_box_keypair();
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
  assert.equal(await page.locator('.subnav [data-tab="bookings"]').getAttribute('aria-pressed'),'true','Saving a job’s day keeps the Days tab open');
  await page.locator('.nav [data-view="calendar"]').click();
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
  // The phone chrome stays mounted while changing months and switching tabs.
  await page.evaluate(()=>window.__diaryNav=document.querySelector('.nav'));
  const sameNav=()=>page.evaluate(()=>window.__diaryNav===document.querySelector('.nav'));
  // Swiping changes month without selecting a day.
  const beforeMonth=await page.locator('.toolbar h2').innerText();
  await page.locator('.calendar').dispatchEvent('touchstart',{touches:[{identifier:0,clientX:300,clientY:250}]});
  await page.locator('.calendar').dispatchEvent('touchmove',{touches:[{identifier:0,clientX:170,clientY:255}],cancelable:true});
  assert.notEqual(await page.locator('.calendar .days').evaluate(el=>getComputedStyle(el).transform),'none','Calendar follows the finger during the swipe');
  await page.locator('.calendar').dispatchEvent('touchend',{changedTouches:[{identifier:0,clientX:100,clientY:260}]});
  assert.notEqual(await page.locator('.toolbar h2').innerText(),beforeMonth);assert.ok(await page.locator('.calendar').evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.playState==='running')),'Swipe visibly animates both month grids');await page.locator('.month-outgoing').waitFor({state:'hidden'});
  assert.equal(await sameNav(),true,'Swiping keeps the bottom navigation mounted');
  const monthAfterSwipe=await page.locator('.calendar-toolbar h2').innerText();
  await page.locator('.calendar').dispatchEvent('touchstart',{touches:[{identifier:0,clientX:250,clientY:250}]});
  await page.locator('.calendar').dispatchEvent('touchmove',{touches:[{identifier:0,clientX:244,clientY:175}],cancelable:true});
  await page.locator('.calendar').dispatchEvent('touchend',{changedTouches:[{identifier:0,clientX:235,clientY:115}]});
  assert.equal(await page.locator('.calendar-toolbar h2').innerText(),monthAfterSwipe,'Vertical scrolling does not change months');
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
  await page.locator('[data-view="calendar"]').click();
  const layout=await page.evaluate(async()=>{const main=document.querySelector('.workspace'),nav=document.querySelector('.nav'),before=nav.getBoundingClientRect().top;const spacer=document.createElement('div');spacer.style.height='900px';main.append(spacer);main.scrollTop=main.scrollHeight;await new Promise(r=>requestAnimationFrame(r));const after=nav.getBoundingClientRect().top,scroll=main.scrollTop,reachable=spacer.getBoundingClientRect().bottom<=nav.getBoundingClientRect().top+1;spacer.remove();main.scrollTop=0;return {before,after,scroll,reachable};});
  assert.ok(layout.scroll>0,'Calendar workspace scrolls');assert.ok(Math.abs(layout.before-layout.after)<2,'Bottom navigation stays anchored');assert.ok(await page.evaluate(()=>Math.abs(document.querySelector('.nav').getBoundingClientRect().bottom-innerHeight)<2),'Navigation is flush with the viewport bottom');assert.ok(layout.reachable,'Last schedule content remains above navigation');

  
  if(name==='webkit'){await startServer();originOffline=false;}else await context.setOffline(false);
  const backupFiles=new Map(),savedSecrets=new Map();let revision=0;let setupAccess=false,setupOutcome='connected';
  const mockRequest=({url,method,body,headers:requestHeaders={}})=>{
   const u=new URL(url),isApp=u.pathname.includes('/BrunacciConcreting/'),filePath=decodeURIComponent(u.pathname.split('/contents/')[1]||''),path=isApp?'app:'+filePath:filePath,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Accept, Content-Type, X-GitHub-Api-Version','Access-Control-Allow-Methods':'GET, PUT, POST, OPTIONS','Content-Type':'application/json'};
   if(method==='OPTIONS')return {status:204,headers,body:''};
   if(u.pathname.includes('/actions/')){
    if(!setupAccess||requestHeaders.authorization!=='Bearer fixture-setup-only')return {status:403,headers,body:'{}'};
    if(u.pathname.endsWith('/secrets/public-key'))return {status:200,headers,body:JSON.stringify({key:sodium.to_base64(setupPair.publicKey,sodium.base64_variants.ORIGINAL),key_id:'fixture-key'})};
    if(u.pathname.includes('/secrets/')&&method==='PUT'){const data=JSON.parse(body);savedSecrets.set(u.pathname.split('/').pop(),data);return {status:201,headers,body:''};}
    if(u.pathname.endsWith('/dispatches')){const id=JSON.parse(body).inputs?.setup_id;if(id){const value={format:'brunacci-calendar-v1',invitations:[],feeds:[],owner:'sam@gmail.com',checkedAt:new Date().toISOString(),setup:{id,state:setupOutcome,issue:setupOutcome==='error'?'Gmail rejected the app password.':''}};backupFiles.set('calendar/status.json',{sha:String(++revision),content:Buffer.from(JSON.stringify(value)).toString('base64')});}return {status:204,headers,body:''};}
    return {status:204,headers,body:''};
   }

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
  for(const setting of ['shareLocation','shareCrew','shareNotes'])assert.equal(await page.locator('[name="'+setting+'"]').isChecked(),false);
  await page.getByRole('button',{name:'Create link',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.link-box')?.textContent.includes('.ics'));
  await page.waitForTimeout(600);
  assert.equal([...backupFiles.keys()].some(k=>k.startsWith('app:')),false,'Sharing is queued privately; GitHub Actions publishes the feed without a phone publishing key');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal([...backupFiles.keys()].some(k=>/^app:(backup|photos)\//.test(k)),false,'Business data stays in the backup repository');
  assert.ok(backupFiles.has('backup/state.json'));assert.ok([...backupFiles.keys()].some(k=>k.startsWith('photos/')));assert.ok([...backupFiles.keys()].some(k=>k.startsWith('invoices/')));
  const restored=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await attachConnection(restored);
  await attachBackup(restored);
  const fresh=await restored.newPage();fresh.setDefaultTimeout(15000);
  await fresh.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
  await fresh.getByRole('heading',{name:'Connect backup',exact:true}).waitFor();
  await fresh.locator('[name="token"]').fill('test-key');
  await fresh.getByRole('button',{name:'Connect',exact:true}).click();await fresh.locator('#modal').waitFor({state:'hidden'});
  await fresh.locator('[data-view="jobs"]').click();await fresh.locator('[data-action="open-job"]').click();
  assert.match(await fresh.locator('main').innerText(),/Edited with no reception/);
  await fresh.locator('.subnav [data-tab="photos"]').click();await fresh.waitForFunction(()=>document.querySelector('[data-file]')?.naturalWidth>0,undefined,{timeout:15000});
  await fresh.locator('.subnav [data-tab="invoices"]').first().click();await fresh.waitForFunction(()=>document.querySelector('[data-file]')?.naturalWidth>0,undefined,{timeout:15000});assert.match(await fresh.locator('main').innerText(),/receipt.png/);
  console.log(name+': replacement phone restored jobs, photo and separate invoice from private GitHub API');
  await restored.close();
  await page.locator('[data-view="jobs"]').click();await page.locator('[data-action="open-job"]').click();await page.locator('[data-action="edit-job-current"]').click();
  page.once('dialog',d=>d.dismiss());await page.getByText('Manage job',{exact:true}).click();await page.getByRole('button',{name:'Cancel job',exact:true}).click();await page.getByRole('heading',{name:'Edit job',exact:true}).waitFor();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Cancel job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('.subnav [data-tab="bookings"]').click();assert.equal(await page.locator('.event-row').count(),0);
  await page.locator('[data-action="edit-job-current"]').click();page.once('dialog',d=>d.accept());await page.getByText('Manage job',{exact:true}).click();await page.getByRole('button',{name:'Delete job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await page.getByRole('heading',{name:'No active jobs',exact:true}).waitFor();

  // Install an actual new worker while a form is open: retain the draft, reload on close.
  const sw=await readFile('dist/sw.js','utf8');
  try{
   await page.locator('[data-view="crew"]').click();await page.locator('[data-action="edit-contractor"]').first().click();await page.locator('[name="name"]').fill('Unsaved draft');await page.evaluate(()=>window.__updateMarker=true);
   await writeFile('dist/sw.js',sw.replace(/brunacci-shell-v\d+/,'brunacci-shell-update-test-'+name));
   await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
   await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated'&&document.querySelector('#toast')?.textContent.includes('Update ready'));
   assert.equal(await page.locator('[name="name"]').inputValue(),'Unsaved draft');assert.equal(await page.evaluate(()=>window.__updateMarker),true);
   await page.getByRole('button',{name:'Close',exact:true}).click();await page.waitForFunction(()=>window.__updateMarker===undefined);await page.locator('.topbar').waitFor();
   await page.locator('[data-view="crew"]').click();assert.match(await page.locator('main').innerText(),/Pat Worker/);assert.doesNotMatch(await page.locator('main').innerText(),/Unsaved draft/);
   console.log(name+': automatic update preserved an open form and retained saved data after reload');
  }finally{await writeFile('dist/sw.js',sw);}
  await page.locator('[data-view="more"]').click();await page.locator('[data-action="calendar-service-setup"]').click();
  assert.equal(await page.locator('[name="gmailEmail"]').count(),1);assert.equal(await page.locator('[name="enabled"]').count(),0);assert.doesNotMatch(await page.locator('#modal').innerText(),/CALENDAR_MAIL_PASSWORD/);
  await page.locator('[name="gmailEmail"]').fill('sam@gmail.com');await page.locator('[name="gmailPassword"]').fill('abcd efgh ijkl mnop');
  await page.getByRole('button',{name:'Connect Gmail',exact:true}).click();await page.locator('.field-error').filter({hasText:'GitHub needs a setup key'}).waitFor();assert.equal(await page.locator('#gmail-key-details').getAttribute('open'),'');assert.equal(savedSecrets.size,0);
  setupAccess=true;setupOutcome='error';await page.locator('[name="setupToken"]').fill('fixture-setup-only');
  await page.getByRole('button',{name:'Connect Gmail',exact:true}).click();await page.locator('.field-error').filter({hasText:'Gmail rejected the app password.'}).waitFor();
  const failedPayload=JSON.parse(Buffer.from(backupFiles.get('backup/state.json').content,'base64').toString());assert.equal(failedPayload.state.settings.main.calendarMode,'off','A rejected Gmail password never enables invitations');
  setupOutcome='connected';await page.locator('[name="gmailPassword"]').fill('abcd efgh ijkl mnop');
  await page.getByRole('button',{name:'Connect Gmail',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.equal(savedSecrets.size,3);for(const [key,value] of savedSecrets){const plain=sodium.to_string(sodium.crypto_box_seal_open(sodium.from_base64(value.encrypted_value,sodium.base64_variants.ORIGINAL),setupPair.publicKey,setupPair.privateKey));assert.equal(plain,key==='CALENDAR_MAIL_USER'?'sam@gmail.com':key==='CALENDAR_MAIL_PASSWORD'?'abcdefghijklmnop':'test-key');}
  const phoneBox=await page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('brunacci-v1',1);r.onsuccess=()=>resolve(r.result);});return await new Promise(resolve=>{const r=db.transaction('kv').objectStore('kv').get('box');r.onsuccess=()=>resolve(r.result);});});assert.equal(phoneBox.state.settings.main.calendarMode,'github');assert.doesNotMatch(JSON.stringify(phoneBox),/abcdefghijklmnop|fixture-setup-only/);
  await page.locator('[data-view="more"]').click();await page.getByText(/Gmail checked/).waitFor();assert.match(await page.locator('main').innerText(),/Gmail checked/);assert.equal(await page.getByRole('heading',{name:'Google Calendar',exact:true}).count(),0);
  console.log(name+': in-app Gmail setup encrypted all secrets, started its test, confirmed success and retained no mail/setup password');
  assert.deepEqual(errors,[]);
  console.log(name+': offline create/edit/reload, contractors, booking, expenses and photo persistence passed');
  }catch(error){console.error(name+' failed:',await page.locator('body').innerText());await page.screenshot({path:'screenshots/'+name+'-failure.png',fullPage:true});throw error;}finally{await browser.close();}
 }
}finally{server.kill();}
