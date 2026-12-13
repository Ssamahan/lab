'use strict';
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const page=await context.newPage();
  for(const width of [375,1440]){
   await page.setViewportSize({width,height:900});
   await page.goto('http://127.0.0.1:8000/#/welcome');
   await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
   await page.reload();
   await page.locator('#landing:not([hidden])').waitFor({state:'visible',timeout:30000});
   const guest=page.locator('#landEnter');
   if(await guest.count())throw Error('Anonymous register entry remains in the landing page');
   const button=page.locator('#landSignIn');
   if(!(await button.isVisible()))throw Error('Explicit Sign in is hidden at '+width);
   const box=await button.boundingBox();
   if(!box||box.x<0||box.x+box.width>width)throw Error('Sign in extends beyond viewport at '+width);
   await button.focus();
   if(await page.evaluate(()=>document.activeElement.id)!=='landSignIn')throw Error('Sign in is not keyboard focusable');
   await button.press('Enter');
   await page.locator('#auth:not([hidden])').waitFor();
   if(await page.locator('#app').isVisible())throw Error('Sign-in action exposed the console');
   console.log('Static signed-out landing and explicit keyboard sign-in work at '+width+'px; no anonymous register entry.');

   await page.goto('http://127.0.0.1:8000/#/samples');
   await page.locator('#landing:not([hidden])').waitFor();
   if(await page.locator('#auth').isVisible()||await page.locator('#app').isVisible())throw Error('Signed-out deep link exposed sign-in or the console at '+width+'px');
   if(!(await page.locator('#landSignIn').isVisible()))throw Error('Signed-out deep link hid the explicit Sign in button at '+width+'px');
   if(new URL(page.url()).hash!=='#/samples')throw Error('Signed-out deep link hash was not retained at '+width+'px');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
