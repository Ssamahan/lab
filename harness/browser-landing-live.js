'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const fs=require('node:fs');
(async()=>{const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});try{
 fs.mkdirSync('landing-live-screenshots',{recursive:true});
 for(const width of [360,768,1280]){
  const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce'});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  console.log(`CHECK ${width}px: loading production Workers URL`);
  const liveUrl=new URL('https://lab.smhnklvn.workers.dev/');liveUrl.searchParams.set('live-check',String(Date.now()));
  const response=await page.goto(liveUrl.href,{waitUntil:'domcontentloaded',timeout:45000});if(!response||!response.ok())throw Error(`Live site returned ${response&&response.status()} at ${width}px`);
  console.log(`CHECK ${width}px: document loaded (${response.status()}); waiting for public landing`);
  await page.locator('#landing:not([hidden])').waitFor({timeout:30000});
  const button=page.locator('#landSignIn');await button.waitFor({state:'visible',timeout:15000});
  const geometry=await button.boundingBox();if(!geometry||geometry.y+geometry.height>800)throw Error(`Sign-in below fold at ${width}px`);
  const dims=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));if(dims.scroll>dims.width+1)throw Error(`Horizontal overflow at ${width}px: ${JSON.stringify(dims)}`);
  if(await page.locator('#app').isVisible())throw Error(`Console visible while signed out at ${width}px`);
  await page.screenshot({path:`landing-live-screenshots/landing-${width}.png`,fullPage:true});
  await button.click();await page.locator('#authUser').waitFor({state:'visible',timeout:15000});await page.screenshot({path:`landing-live-screenshots/login-${width}.png`,fullPage:true});
  if(errors.length)throw Error(`Page errors at ${width}px: ${errors.join(' | ')}`);
  console.log(`PASS live ${width}px: sign-in above fold, no horizontal overflow, signed-out console hidden, login opens`);await context.close();
 }
 }finally{await browser.close();}})().catch(e=>{console.error(e);console.log(`::error title=Workers live verification::${String(e.message||e).replace(/[\r\n]/g,' ').slice(0,240)}`);process.exitCode=1;});
