'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const fs=require('node:fs');
const baseUrl=process.env.LIVE_LANDING_URL||'https://lab.smhnklvn.workers.dev/';
const viewports=[
 {width:360,height:640},
 {width:390,height:844},
 {width:412,height:640},
 {width:1280,height:900}
];
function isDatabaseRequest(url){
 return /\.supabase\.co$/i.test(url.hostname)||
  /^\/(?:api\/lab-auth\/)?(?:rest\/v1|rpc|functions\/v1)(?:\/|$)/i.test(url.pathname);
}
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  fs.mkdirSync('signin-live-screenshots',{recursive:true});
  const context=await browser.newContext({viewport:viewports[0],reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],databaseRequests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('request',request=>{const url=new URL(request.url());if(isDatabaseRequest(url))databaseRequests.push(url.href);});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='lab.smhnklvn.workers.dev'&&url.pathname.startsWith('/api/lab-auth/'))
    return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({ok:false,error:'signed_out'})});
   if(url.origin!==new URL(baseUrl).origin)return route.abort();
   return route.continue();
  });
  for(const viewport of viewports){
   errors.length=0;databaseRequests.length=0;
   await page.setViewportSize({width:viewport.width,height:viewport.height});
   if(page.url()!=='about:blank'){
    await context.clearCookies();
    await page.evaluate(()=>{try{localStorage.clear();sessionStorage.clear();}catch(_){}});
   }
   /* Each viewport uses a fresh, signed-out browser profile. The BFF session check is
      locally stubbed as signed_out so no user or database data is touched. */
   const liveUrl=new URL(baseUrl);liveUrl.searchParams.set('live-check',`${Date.now()}-${viewport.width}`);liveUrl.hash='';
   console.log(`CHECK ${viewport.width}x${viewport.height}: loading static signed-out landing`);
   const response=await page.goto(liveUrl.href,{waitUntil:'domcontentloaded',timeout:45000});
   if(!response||!response.ok())throw Error(`Live site returned ${response&&response.status()} at ${viewport.width}px`);
   await page.locator('#landing:not([hidden])').waitFor({timeout:30000});
   await page.locator('#landSignIn').waitFor({state:'visible',timeout:15000});
   const landing=await page.evaluate(()=>({
    viewportWidth:document.documentElement.clientWidth,
    documentWidth:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),
    signInVisible:!!(document.getElementById('landSignIn')&&!document.getElementById('landSignIn').hidden),
    landingVisible:!!(document.getElementById('landing')&&!document.getElementById('landing').hidden),
    authVisible:!!(document.getElementById('auth')&&!document.getElementById('auth').hidden),
    appVisible:!!(document.getElementById('app')&&!document.getElementById('app').hidden),
    route:document.querySelector('#page[data-route]')?.dataset.route||null
   }));
   if(landing.documentWidth>landing.viewportWidth+1)throw Error(`Landing overflows at ${viewport.width}px: ${JSON.stringify(landing)}`);
   if(!landing.signInVisible||!landing.landingVisible||landing.authVisible||landing.appVisible||landing.route)
    throw Error(`Signed-out visitor did not see only the static landing at ${viewport.width}px: ${JSON.stringify(landing)}`);
   if(databaseRequests.length)throw Error(`Signed-out landing requested database data at ${viewport.width}px: ${databaseRequests.join(', ')}`);
   if(errors.length)throw Error(`Browser errors at ${viewport.width}px: ${errors.join(' | ')}`);
   const landingShot=`signin-live-screenshots/signed-out-landing-${viewport.width}x${viewport.height}.png`;
   await page.screenshot({path:landingShot,fullPage:true});

   /* Opening the auth form is an explicit action. Validate its responsive presentation
      separately from the signed-out default. */
   await page.locator('#landSignIn').click();
   await page.locator('#auth:not([hidden])').waitFor({timeout:15000});
   await page.locator('#authUser').waitFor({state:'visible',timeout:15000});
   await page.locator('#authPass').waitFor({state:'visible',timeout:15000});
   const metrics=await page.evaluate(()=>{
    const auth=document.getElementById('auth'),grid=auth.querySelector('.login-grid'),main=auth.querySelector('.login-main');
    const trust=auth.querySelector('.auth-trust'),button=auth.querySelector('#authSubmit');
    const user=auth.querySelector('#authUser'),pass=auth.querySelector('#authPass');
    const rect=button.getBoundingClientRect(),mainRect=main.getBoundingClientRect();
    return {
     viewportWidth:document.documentElement.clientWidth,viewportHeight:window.innerHeight,
     documentWidth:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),
     buttonBottom:rect.bottom,buttonVisible:rect.width>0&&rect.height>0,
     userFont:getComputedStyle(user).fontSize,passFont:getComputedStyle(pass).fontSize,
     gridColumns:getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
     mainCenter:mainRect.left+mainRect.width/2,
     trustDisplay:getComputedStyle(trust).display,
     hasPasswordTab:!!auth.querySelector('.auth-tabs,[role="tab"]'),
     landingVisible:!!(document.getElementById('landing')&&!document.getElementById('landing').hidden),
     appVisible:!!(document.getElementById('app')&&!document.getElementById('app').hidden)
    };
   });
   if(metrics.documentWidth>metrics.viewportWidth+1)throw Error(`Horizontal overflow at ${viewport.width}px: ${JSON.stringify(metrics)}`);
   if(!metrics.buttonVisible||metrics.buttonBottom>viewport.height+1)throw Error(`Sign-in button is below the fold at ${viewport.width}x${viewport.height}: ${JSON.stringify(metrics)}`);
   if(metrics.userFont!=='16px'||metrics.passFont!=='16px')throw Error(`Sign-in fields are not 16px at ${viewport.width}px: ${JSON.stringify(metrics)}`);
   if(viewport.width<1024){
    if(metrics.gridColumns!==1||metrics.trustDisplay!=='none')throw Error(`Mobile/tablet layout is not one centered column at ${viewport.width}px: ${JSON.stringify(metrics)}`);
    if(Math.abs(metrics.mainCenter-viewport.width/2)>2)throw Error(`Sign-in column is not centered at ${viewport.width}px: ${JSON.stringify(metrics)}`);
   }else if(metrics.trustDisplay==='none')throw Error('Built for the lab card should be visible at desktop width');
   if(metrics.hasPasswordTab)throw Error(`Stray sign-in tab remains above Username at ${viewport.width}px`);
   if(metrics.landingVisible||metrics.appVisible)throw Error(`Another surface is visible after opening the sign-in form at ${viewport.width}px`);
   if(databaseRequests.length)throw Error(`Opening sign-in requested database data at ${viewport.width}px: ${databaseRequests.join(', ')}`);
   if(errors.length)throw Error(`Browser errors after opening sign-in at ${viewport.width}px: ${errors.join(' | ')}`);
   const loginShot=`signin-live-screenshots/signed-out-login-${viewport.width}x${viewport.height}.png`;
   await page.screenshot({path:loginShot,fullPage:false});
   console.log(`PASS ${viewport.width}x${viewport.height}: static landing, explicit sign-in, responsive form; ${landingShot} and ${loginShot}`);

   /* Direct console links retain their destination but still expose only the landing. */
   databaseRequests.length=0;errors.length=0;
   await context.clearCookies();
   await page.evaluate(()=>{try{localStorage.clear();sessionStorage.clear();}catch(_){}});
   const deepUrl=new URL(liveUrl.href);deepUrl.hash='#/samples';
   const deepResponse=await page.goto(deepUrl.href,{waitUntil:'domcontentloaded',timeout:45000});
   if(!deepResponse||!deepResponse.ok())throw Error(`Live deep-link returned ${deepResponse&&deepResponse.status()} at ${viewport.width}px`);
   await page.locator('#landing:not([hidden])').waitFor({timeout:30000});
   await page.waitForTimeout(300); // include the boot and idle sync-start windows
   const deepState=await page.evaluate(()=>({
    hash:location.hash,
    signInVisible:!!(document.getElementById('landSignIn')&&!document.getElementById('landSignIn').hidden),
    authVisible:!!(document.getElementById('auth')&&!document.getElementById('auth').hidden),
    landingVisible:!!(document.getElementById('landing')&&!document.getElementById('landing').hidden),
    appVisible:!!(document.getElementById('app')&&!document.getElementById('app').hidden),
    route:document.getElementById('page')?.dataset.route||null
   }));
   if(deepState.hash!=='#/samples'||!deepState.signInVisible||deepState.authVisible||!deepState.landingVisible||deepState.appVisible||deepState.route)
    throw Error(`Signed-out deep link exposed another surface or lost its destination at ${viewport.width}px: ${JSON.stringify(deepState)}`);
   if(databaseRequests.length)throw Error(`Signed-out deep link requested database data at ${viewport.width}px: ${databaseRequests.join(', ')}`);
   if(errors.length)throw Error(`Browser errors during signed-out deep-link check at ${viewport.width}px: ${errors.join(' | ')}`);
   console.log(`PASS signed-out deep link at ${viewport.width}px: static landing only; no database request; hash retained`);
  }
  await context.close();
 }finally{await browser.close();}
})().catch(error=>{console.error(error);console.log(`::error title=Workers signed-out landing verification::${String(error.message||error).replace(/[\r\n]/g,' ').slice(0,240)}`);process.exitCode=1;});
