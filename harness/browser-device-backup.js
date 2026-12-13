'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:844},bypassCSP:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:8000/#/staff?tab=data');
  await page.waitForFunction(()=>window.__lsBooted&&window.LS&&LS.store&&LS.shell);
  await page.evaluate(()=>{
   LS.sync.stopLive();LS.authAdapter.hasServerSession=()=>true;LS.auth.user={id:'u1',username:'test',name:'Test',role:'Admin'};
   ['auth','landing'].forEach(id=>document.getElementById(id).hidden=true);document.getElementById('app').hidden=false;
   LS.store.setPatientName('backup-sample','test private name');LS.store.db().trainings.push({id:'test-backup',title:'test private training'});
   localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify([{id:'mission'}]));
   window.backupFile=null;LSU.download=(name,data)=>{window.backupFile={name,data};};LS.shell.route();
  });
  await page.locator('[data-encrypted-backup]').click();
  for(const width of [320,390,700]){await page.setViewportSize({width,height:844});const dims=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));if(dims.scroll>dims.client+1)throw Error('backup modal overflow at '+width);}
  await page.locator('#backupPass').fill('a long testing passphrase');await page.locator('#backupConfirm').fill('a long testing passphrase');await page.locator('[data-create-backup]').click();
  await page.waitForFunction(()=>window.backupFile!==null,{timeout:20000});
  const out=await page.evaluate(()=>window.backupFile);if(out.data.includes('test private name')||out.data.includes('test private training'))throw Error('sensitive text in encrypted file');
  await page.waitForTimeout(250);await page.locator('[data-verify-backup]').click();
  await page.locator('#verifyBackupFile').setInputFiles({name:out.name,mimeType:'application/json',buffer:Buffer.from(out.data)});
  await page.locator('#verifyBackupPass').fill('a long testing passphrase');await page.locator('[data-verify-file]').click();
  await page.waitForFunction(()=>document.querySelector('[data-verify-status]').textContent.includes('integrity verified'),{timeout:20000});
  if(errors.length)throw Error(errors.join(' | '));
  console.log('Encrypted device backup and verification work in mobile Chromium without exposing plaintext');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
