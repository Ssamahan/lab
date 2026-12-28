const {waitFor}=require('./browser-wait');
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const context=await browser.newContext();
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:8000/#/dash');
  await waitFor(page,()=>window.__lsBooted&&window.LS&&LS.auth&&LS.shell&&LS.store);
  await page.evaluate(()=>{LS.sync.stopLive();LS.auth.user={id:'u1',username:'test',name:'Test manager',role:'Admin'};['auth','landing'].forEach(id=>{const el=document.getElementById(id);if(el)el.hidden=true;});document.getElementById('app').hidden=false;location.hash='#/reports';});
  await page.locator('[data-new-month]').first().click();
  await page.locator('#nmKey').fill('2027-01');
  await page.locator('#nmPopulation').fill('120000');
  await page.locator('[data-save]').last().click();
  await waitFor(page,()=>LS.store.reportMonth('2027-01').meta.catchment===120000);
  await page.locator('[data-new-month]').first().click();
  await page.locator('#nmKey').fill('2027-02');
  // Reload in the same task as the save to exercise the pending local write.
  await page.evaluate(()=>{document.querySelector('#layer [data-save]').click();location.reload();});
  await waitFor(page,()=>window.__lsBooted&&window.LS&&LS.store);
  await waitFor(page,()=>LS.store.reportMonths().includes('2027-02')&&
    LS.store.reportPopulation('2027-02').status==='missing'&&LS.store.reportMonth('2027-01').meta.catchment===120000);
  console.log('Chromium: January population saved and persisted; February remains missing rather than inheriting it.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
