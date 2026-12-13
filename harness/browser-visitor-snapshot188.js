'use strict';
/* Browser regression: the legacy standalone visitor URL redirects to the static landing,
   never opens the auth form or requests register data. */
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
const base='http://127.0.0.1:8000/';
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage(),dataRequests=[];
  const origin=new URL(base).origin;
  page.on('request',request=>{
   const url=new URL(request.url());
   if(/\/api\/lab-auth\/rest\/v1\/lab_registers(?:\/|$)/i.test(url.pathname)||
      /\/rest\/v1\/lab_registers(?:\/|$)/i.test(url.pathname)||
      /\/rpc\/lab_read_public_snapshot$/i.test(url.pathname))dataRequests.push(request.url());
  });
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='lab.smhnklvn.workers.dev'&&url.pathname.startsWith('/api/lab-auth/'))
    return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({ok:false,error:'signed_out'})});
   if(url.origin!==origin)return route.abort();
   return route.continue();
  });
  await page.goto(base+'visitor-view.html',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForURL(url=>url.hash==='#/signin',{timeout:10000});
  await page.locator('#landing:not([hidden])').waitFor({timeout:15000});
  const state=await page.evaluate(()=>({
   hash:location.hash,
   authVisible:!!(document.getElementById('auth')&&!document.getElementById('auth').hidden),
   landingVisible:!!(document.getElementById('landing')&&!document.getElementById('landing').hidden),
   signInVisible:!!(document.getElementById('landSignIn')&&!document.getElementById('landSignIn').hidden),
   appVisible:!!(document.getElementById('app')&&!document.getElementById('app').hidden)
  }));
  if(state.hash!=='#/signin'||state.authVisible||!state.landingVisible||!state.signInVisible||state.appVisible)
   throw Error('visitor URL did not resolve to the static signed-out landing: '+JSON.stringify(state));
  if(dataRequests.length)throw Error('retired visitor URL requested register data: '+dataRequests.join(', '));
  await context.close();
  console.log('Chromium: legacy visitor URL redirects to the static landing without any register or public-snapshot request.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
