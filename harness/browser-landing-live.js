'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const fs=require('node:fs');
const baseUrl=process.env.LIVE_LANDING_URL||'https://lab.smhnklvn.workers.dev/';
const viewports=[
 {width:360,height:640},
 {width:412,height:640},
 {width:1280,height:900}
];
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  fs.mkdirSync('signin-live-screenshots',{recursive:true});
  const context=await browser.newContext({viewport:viewports[0],reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  for(const viewport of viewports){
   errors.length=0;
   await page.setViewportSize({width:viewport.width,height:viewport.height});
   if(page.url()!=='about:blank'){
    await context.clearCookies();
    await page.evaluate(()=>{try{localStorage.clear();sessionStorage.clear();}catch(_){};});
   }
   /* Each viewport gets a fresh browser profile. Never restore a pre-existing account;
      this verifier is intentionally limited to the signed-out screen. */
   await page.route('**/api/lab-auth/**',route=>route.abort());
   const liveUrl=new URL(baseUrl);liveUrl.searchParams.set('live-check',`${Date.now()}-${viewport.width}`);liveUrl.hash='';
   console.log(`CHECK ${viewport.width}x${viewport.height}: loading signed-out sign-in view`);
   const response=await page.goto(liveUrl.href,{waitUntil:'domcontentloaded',timeout:45000});
   if(!response||!response.ok())throw Error(`Live site returned ${response&&response.status()} at ${viewport.width}px`);
   await page.locator('#auth:not([hidden])').waitFor({timeout:30000});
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
   if(metrics.landingVisible||metrics.appVisible)throw Error(`Another surface is visible while signed out at ${viewport.width}px`);
   if(errors.length)throw Error(`Browser errors at ${viewport.width}px: ${errors.join(' | ')}`);
   const path=`signin-live-screenshots/signed-out-login-${viewport.width}x${viewport.height}.png`;
   await page.screenshot({path,fullPage:false});
   console.log(`PASS signed-out ${viewport.width}x${viewport.height}: centered form, visible button, 16px fields, correct responsive trust card; ${path}`);
  }
  await context.close();
 }finally{await browser.close();}
})().catch(error=>{console.error(error);console.log(`::error title=Workers signed-out sign-in verification::${String(error.message||error).replace(/[\r\n]/g,' ').slice(0,240)}`);process.exitCode=1;});
