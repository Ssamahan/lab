'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:360,height:640},bypassCSP:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:8000/#/signin');await page.locator('#landSignIn').waitFor({state:'visible'});await page.locator('#landSignIn').click();await page.locator('#authUser').waitFor({state:'visible'});
  for(const {width,height} of [
   {width:320,height:640},{width:360,height:640},{width:390,height:844},{width:412,height:640},
   {width:700,height:844},{width:1023,height:844},{width:1024,height:900},{width:1200,height:900},{width:1280,height:900}
  ]){
   await page.setViewportSize({width,height});
   const layout=await page.locator('#auth').evaluate(el=>{
    const input=el.querySelector('#authPass'),style=getComputedStyle(input),card=el.querySelector('.auth-card').getBoundingClientRect();
    const button=el.querySelector('#authSubmit').getBoundingClientRect(),grid=getComputedStyle(el.querySelector('.login-grid'));
    const trust=el.querySelector('.auth-trust');
    return {
     width:document.documentElement.clientWidth,scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),
     color:style.color,bg:style.backgroundColor,fontSize:style.fontSize,card:card.width,
     buttonBottom:button.bottom,gridColumns:grid.gridTemplateColumns.trim().split(/\s+/).length,
     trustDisplay:getComputedStyle(trust).display
    };
   });
   if(layout.scroll>layout.width+1)throw Error('Login horizontal overflow at '+width+'x'+height+' '+JSON.stringify(layout));
   if(layout.color!=='rgb(28, 25, 23)'||layout.bg!=='rgb(255, 255, 255)')throw Error('Login input contrast regression '+JSON.stringify(layout));
   if(layout.fontSize!=='16px')throw Error('Login input must be 16px to prevent phone zoom '+JSON.stringify(layout));
   if(await page.locator('#auth .auth-tabs, #auth [role="tab"]').count())throw Error('Stray sign-in method tab remains above Username');
   if(width<1024&&(layout.gridColumns!==1||layout.trustDisplay!=='none'))throw Error('Mobile/tablet sign-in is not one column with the trust card hidden '+JSON.stringify(layout));
   if(width>=1024&&layout.trustDisplay==='none')throw Error('Desktop trust card unexpectedly hidden at '+width+'px');
   if(width===360&&layout.buttonBottom>height+1)throw Error('Sign in button is below the fold at 360x640 '+JSON.stringify(layout));
   if(width===412&&layout.buttonBottom>height+1)throw Error('Sign in button is below the fold at 412x640 '+JSON.stringify(layout));
   if(width===1280&&layout.card<390)throw Error('Desktop card unexpectedly narrow '+JSON.stringify(layout));
  }
  await page.locator('#authShowPw').click();if(await page.locator('#authPass').getAttribute('type')!=='text')throw Error('Password visibility button failed');
  await page.locator('#authShowPw').click();if(await page.locator('#authPass').getAttribute('type')!=='password')throw Error('Password visibility did not reset');
  const loginHelp=await page.locator('#auth .login-help').innerText();
  if(!loginHelp.includes('This sign-in uses the server-backed username route; it does not ask for an account email.'))throw Error('BFF username sign-in guidance not visible');
  if(await page.locator('#auth .login-trial, #auth a[href="sysadmin-preview.html"]').count())throw Error('Retired sysadmin trial link should not appear on the sign-in page');
  if(await page.locator('[data-sso]').count())throw Error('Nonfunctional SSO buttons should not appear');
  await page.locator('#authUser').fill('unknown');await page.locator('#authPass').fill('test-only');await page.locator('#authSubmit').click();await page.locator('#authFeedback').waitFor({state:'visible'});
  const error=await page.locator('#authErrMessage').innerText();
  if(!/sign-in service is not reachable/i.test(error)||!/Support code: NETWORK/i.test(error))throw Error('Network failure did not explain the cause and support code: '+error);
  if(await page.locator('#authRetry').isHidden())throw Error('Retry is not offered for the retryable service outage');
  if(errors.length)throw Error(errors.join(' | '));
  console.log('Sign-in verified at 360x640, 412x640, tablet and desktop widths; service outage reason and Retry work.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
