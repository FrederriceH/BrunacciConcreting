import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import sharp from 'sharp';
const fixturePNG=await sharp({create:{width:20,height:20,channels:3,background:'#999999'}}).png().toBuffer();
const server=spawn(process.execPath,['scripts/serve.mjs'],{stdio:['ignore','pipe','inherit']});
await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject);});
await mkdir('screenshots',{recursive:true});
try{
 for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await engine.launch(),context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(/^(APP:|FILE:)/.test(message.text()))console.log(name+' '+message.text());});
  page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(15000);
  try{
  await page.goto('http://127.0.0.1:4173');
  await page.getByRole('button',{name:'Use on this phone'}).click();
  await page.evaluate(()=>new MutationObserver(()=>console.log('APP: '+document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'),{subtree:true,childList:true}));
  await page.locator('[data-view="crew"]').click();
  await page.locator('[data-action="new-contractor"]').first().click();
  await page.locator('[name="name"]').fill('Pat Worker');
  await page.locator('[name="email"]').fill('pat@example.com');
  await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-view="jobs"]').click();
  await page.locator('.page-heading [data-action="new-job"]').click();
  await page.locator('[name="title"]').fill('Test driveway');
  await page.locator('[name="address"]').fill('1 Work Road, Sydney');
  await page.locator('[name="area"]').fill('100');await page.locator('[name="depth"]').fill('100');
  await page.locator('[name="notes"]').fill('Saved offline note');
  await page.getByRole('button',{name:'Save job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-tab="bookings"]').click();
  await page.locator('[data-action="new-event"]').click();
  await page.locator('[name="contractorIds"]').check();
  await page.getByRole('button',{name:'Save booking',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.match(await page.locator('main').innerText(),/Pat Worker/);
  await page.locator('[data-tab="expenses"]').click();await page.locator('[data-action="new-expense"]').click();
  await page.locator('[name="title"]').fill('Pat labour');await page.locator('[name="amount"]').fill('450');
  await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  assert.match(await page.locator('main').innerText(),/\$450.00/);
  await page.locator('[data-tab="photos"]').click();
  await page.evaluate(()=>document.addEventListener('change',e=>{if(e.target.type==='file')console.log('FILE: change '+e.target.files.length);},true));
  const chooser=page.waitForEvent('filechooser');await page.locator('[data-action="add-file"][data-category="photo"]').click();
  await (await chooser).setFiles({name:'site.png',mimeType:'image/png',buffer:fixturePNG});
  console.log(name+' file inputs:',await page.locator('input[type=file]').evaluateAll(xs=>xs.map(x=>({files:x.files?.length,connected:x.isConnected}))));
  await page.getByText('site.png',{exact:false}).first().waitFor();
  console.log(name+': saved booking, expense and photo; waiting for offline cache');
  await page.evaluate(async()=>{await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not become ready')),10000))]);});
  await page.reload();await page.locator('[data-view="jobs"]').waitFor();
  console.log(name+': switching offline');await context.setOffline(true);await page.reload();
  await page.locator('[data-view="jobs"]').click();
  await page.getByRole('heading',{name:'Test driveway',exact:true}).waitFor();
  await page.locator('[data-action="open-job"]').click();
  assert.match(await page.locator('main').innerText(),/Saved offline note/);
  await page.locator('[data-action="edit-job-current"]').click();
  await page.locator('[name="notes"]').fill('Edited with no reception');await page.getByRole('button',{name:'Save job',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.reload();await page.locator('[data-view="jobs"]').click();await page.locator('[data-action="open-job"]').click();
  assert.match(await page.locator('main').innerText(),/Edited with no reception/);
  await page.locator('[data-tab="photos"]').click();await page.locator('[data-file]').waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-file]')?.naturalWidth>0,undefined,{timeout:15000});
  await page.screenshot({path:'screenshots/'+name+'-offline.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
  assert.deepEqual(errors,[]);
  console.log(name+': offline create/edit/reload, contractors, booking, expenses and photo persistence passed');
  }catch(error){console.error(name+' failed:',await page.locator('body').innerText());await page.screenshot({path:'screenshots/'+name+'-failure.png',fullPage:true});throw error;}finally{await browser.close();}
 }
}finally{server.kill();}
