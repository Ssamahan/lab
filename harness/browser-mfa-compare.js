'use strict';
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const jwt=aal=>'e30.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.test';
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='127.0.0.1')return route.continue();
   if(url.hostname!=='lkjwztvhmzhasclmlocx.supabase.co')return route.abort();
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type'}});
   let data;
   if(url.pathname==='/auth/v1/token')data={access_token:jwt('aal1')};
   else if(url.pathname==='/auth/v1/user')data={email:'smhnklvn@gmail.com',email_confirmed_at:'2026-01-01',is_anonymous:false,factors:[{id:'fake',status:'verified',factor_type:'totp'}]};
   else if(url.pathname.endsWith('/lab_my_access_role'))data='Admin';
   else if(url.pathname.endsWith('/lab_require_mfa_admin'))data=true;
   else if(url.pathname.endsWith('/challenge'))data={id:'challenge'};
   else if(url.pathname.endsWith('/verify'))data={access_token:jwt('aal2'),refresh_token:'fake',expires_in:3600};
   else if(url.pathname.endsWith('/lab_mfa_admin_read_register'))data={revision:7,data:{meta:{schema:1},staff:[{name:'private-server'}],trainings:[]}};
   else if(url.pathname.endsWith('/logout'))data={};else return route.abort();
   return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('labSystems.v1',JSON.stringify({meta:{schema:1},staff:[{name:'private-device'}],trainings:[{id:'t'}]}));localStorage.setItem('labSystems.pending.v1','2');});
  await page.goto('http://127.0.0.1:8000/sysadmin-preview.html');
  await page.locator('#username').fill('sysadmin');await page.locator('#password').fill('test-password');await page.locator('#login button[type=submit]').click();
  await page.locator('#code').fill('123456');await page.locator('#verify button[type=submit]').click();
  await page.locator('#compare-register').click();await page.waitForFunction(()=>document.querySelector('#compare-status').textContent.includes('revision 7'));
  for(const width of [320,390,700]){
   await page.setViewportSize({width,height:800});
   const result=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,text:document.querySelector('#compare-result').textContent,status:document.querySelector('#compare-status').textContent,pending:localStorage.getItem('labSystems.pending.v1')}));
   if(result.scroll>result.width+1)throw Error('comparison overflows at '+width);
   if(!result.text.includes('staff: differs')||result.text.includes('private-')||!result.status.includes('pending changes: 2')||result.pending!=='2')throw Error('unexpected comparison at '+width);
  }
  await page.locator('#signout').click();if(await page.locator('#compare-result').textContent())throw Error('comparison remained after sign-out');
  if(errors.length)throw Error(errors.join(' | '));
  console.log('MFA read-only comparison fits mobile widths, hides values and preserves pending work');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
