'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},bypassCSP:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:8000/#/signin');await page.locator('#authUser').waitFor({state:'visible'});
  for(const width of [320,390,700,1200]){
   await page.setViewportSize({width,height:844});
   const layout=await page.locator('#auth').evaluate(el=>{const input=el.querySelector('#authPass'),style=getComputedStyle(input),card=el.querySelector('.auth-card').getBoundingClientRect();return {width:el.clientWidth,scroll:el.scrollWidth,color:style.color,bg:style.backgroundColor,card:card.width};});
   if(layout.scroll>layout.width+1)throw Error('Login horizontal overflow at '+width+' '+JSON.stringify(layout));
   if(layout.color!=='rgb(28, 25, 23)'||layout.bg!=='rgb(255, 255, 255)')throw Error('Login input contrast regression '+JSON.stringify(layout));
   if(width===1200&&layout.card<390)throw Error('Desktop card unexpectedly narrow');
  }
  await page.locator('#authShowPw').click();if(await page.locator('#authPass').getAttribute('type')!=='text')throw Error('Password visibility button failed');
  await page.locator('#authShowPw').click();if(await page.locator('#authPass').getAttribute('type')!=='password')throw Error('Password visibility did not reset');
  const loginHelp=await page.locator('#auth .login-help').innerText();
  if(!loginHelp.includes('This sign-in uses the server-backed username route; it does not ask for an account email.'))throw Error('BFF username sign-in guidance not visible');
  if(await page.locator('#auth .login-trial, #auth a[href="sysadmin-preview.html"]').count())throw Error('Retired sysadmin trial link should not appear on the sign-in page');
  if(await page.locator('[data-sso]').count())throw Error('Nonfunctional SSO buttons should not appear');
  await page.locator('#authUser').fill('unknown');await page.locator('#authPass').fill('test-only');await page.locator('#authForm button[type=submit]').click();await page.locator('#authErr').waitFor({state:'visible'});
  if(errors.length)throw Error(errors.join(' | '));console.log('Sign-in fits mobile and desktop, preserves form interactions and describes the BFF route honestly.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
