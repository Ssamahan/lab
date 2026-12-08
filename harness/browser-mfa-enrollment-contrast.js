'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const jwt=aal=>'e30.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.test';
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.hostname==='127.0.0.1')return route.continue();if(u.hostname!=='lkjwztvhmzhasclmlocx.supabase.co')return route.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, DELETE, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','content-type':'application/json'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});let data;
   if(u.pathname==='/auth/v1/token')data={access_token:jwt('aal1')};
   else if(u.pathname==='/auth/v1/user')data={email:'smhnklvn@gmail.com',email_confirmed_at:'2026-01-01',is_anonymous:false,factors:[]};
   else if(u.pathname.endsWith('/lab_my_access_role'))data='Admin';
   else if(u.pathname==='/auth/v1/factors')data={id:'fake',totp:{secret:'TESTKEY',qr_code:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="black"/></svg>'}};
   else if(u.pathname.endsWith('/fake')&&route.request().method()==='DELETE')data={};else return route.abort();
   return route.fulfill({status:200,headers,body:JSON.stringify(data)});
  });
  await page.goto('http://127.0.0.1:8000/sysadmin-preview.html');await page.locator('#username').fill('sysadmin');await page.locator('#password').fill('test');await page.locator('#login button[type=submit]').click();
  for(const selector of ['#start-enrollment','#cancel-enrollment']){
   const contrast=await page.locator(selector).evaluate(el=>{const st=getComputedStyle(el),parse=s=>s.match(/\d+/g).slice(0,3).map(n=>{n=Number(n)/255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4)}),lum=v=>v[0]*.2126+v[1]*.7152+v[2]*.0722,a=lum(parse(st.color)),b=lum(parse(st.backgroundColor));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)});
   if(contrast<4.5)throw Error(selector+' has insufficient contrast '+contrast);
  }
  await page.locator('#start-enrollment').click();await page.locator('#qr').waitFor({state:'visible'});
  if(!await page.locator('#qr').evaluate(e=>e.src.startsWith('data:image/svg+xml')&&e.complete&&e.naturalWidth>0))throw Error('Enrollment QR did not render');
  if(!await page.locator('#manual-key').isVisible())throw Error('Manual Google Authenticator option not visible');
  const codeStyle=await page.locator('#code').evaluate(el=>getComputedStyle(el).color);if(codeStyle!=='rgb(21, 61, 50)')throw Error('Authenticator input not readable: '+codeStyle);
  await page.locator('#cancel').click();if(await page.locator('#qr').getAttribute('src'))throw Error('QR retained after cancellation');
  if(errors.length)throw Error(errors.join(' | '));console.log('Authenticator setup controls meet contrast, QR renders and clears on cancellation.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
