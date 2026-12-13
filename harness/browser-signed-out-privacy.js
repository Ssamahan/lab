'use strict';
/* Every signed-out application route must expose only the static landing. The only
   network response stubbed here is a signed-out BFF session; this test never reaches DB. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
const root=path.resolve(__dirname,'..');
const base='http://127.0.0.1:8000/';
const screenshot=path.join(root,'signin-live-screenshots/signed-out-landing-390x844.png');
function isDatabaseRequest(url){
 return /\.supabase\.co$/i.test(url.hostname)||
  /^\/(?:api\/lab-auth\/)?(?:rest\/v1|rpc|functions\/v1)(?:\/|$)/i.test(url.pathname);
}
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage();
  const requests=[],errors=[];
  const origin=new URL(base).origin;
  page.on('request',request=>{
   const url=new URL(request.url());
   if(isDatabaseRequest(url))requests.push(url.href);
  });
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='lab.smhnklvn.workers.dev'&&url.pathname.startsWith('/api/lab-auth/'))
    return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({ok:false,error:'signed_out'})});
   if(url.origin!==origin)return route.abort();
   return route.continue();
  });

  await page.goto(base+'#/dash',{waitUntil:'domcontentloaded'});
  await page.locator('#landing:not([hidden])').waitFor({timeout:15000});
  const hashes=await page.evaluate(()=>[
   '#/welcome','#/overview','#/home','#/signin','#/login','#/unrecognized',
   ...Object.keys((window.LS&&LS.shell&&LS.shell.ROUTES)||{}).map(route=>'#/'+route)
  ]);
  const unique=[...new Set(hashes)];
  for(const hash of unique){
   errors.length=0;requests.length=0;
   await page.goto(base+hash,{waitUntil:'domcontentloaded'});
   await page.locator('#landing:not([hidden])').waitFor({timeout:15000});
   const state=await page.evaluate(()=>({
    hash:location.hash,
    landingVisible:!!(document.getElementById('landing')&&!document.getElementById('landing').hidden),
    signInVisible:!!(document.getElementById('landSignIn')&&!document.getElementById('landSignIn').hidden),
    authVisible:!!(document.getElementById('auth')&&!document.getElementById('auth').hidden),
    appVisible:!!(document.getElementById('app')&&!document.getElementById('app').hidden),
    route:document.querySelector('#page[data-route]')?.dataset.route||null,
    dataText:[...document.querySelectorAll('[data-land-phone],[data-land-email],[data-land-staff],[data-land-centres],[data-land-tests]')]
      .map(node=>node.textContent.trim()).filter(Boolean)
   }));
   assert.equal(state.hash,hash,'deep link remains available for post-auth routing');
   assert.equal(state.landingVisible,true,hash+' shows the static landing');
   assert.equal(state.signInVisible,true,hash+' shows the Sign in button');
   assert.equal(state.authVisible,false,hash+' does not open the sign-in form automatically');
   assert.equal(state.appVisible,false,hash+' keeps the register hidden');
   assert.equal(state.route,null,hash+' does not render a console route');
   assert.deepEqual(state.dataText,[],hash+' has no register/settings-backed landing values');
   assert.deepEqual(requests,[],hash+' makes no Supabase, register, or RPC requests');
   assert.deepEqual(errors,[],hash+' produces no browser/database errors');
   if(hash==='#/dash'){
    fs.mkdirSync(path.dirname(screenshot),{recursive:true});
    await page.screenshot({path:screenshot,fullPage:true});
   }
  }

  errors.length=0;requests.length=0;
  await page.goto(base+'#/samples',{waitUntil:'domcontentloaded'});
  await page.locator('#landSignIn').click();
  await page.locator('#auth:not([hidden])').waitFor({timeout:10000});
  assert.equal(await page.locator('#app').isVisible(),false,'explicit Sign in opens auth without revealing the console');
  assert.equal(await page.locator('#landing').isVisible(),false,'the landing is replaced only after the Sign in action');
  assert.deepEqual(requests,[],'opening the sign-in form does not fetch register data');
  assert.deepEqual(errors,[],'opening the sign-in form produces no browser/database errors');
  console.log('Chromium: '+unique.length+' signed-out routes show only the static landing at 390x844; no database requests/errors; screenshot saved at '+path.relative(root,screenshot));
  await context.close();
 }finally{
  await browser.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
