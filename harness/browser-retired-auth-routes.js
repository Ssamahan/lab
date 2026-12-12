'use strict';
/* Browser-level check that retired identity and invitation routes load only their
   same-origin scrubber, never collect credentials, and remove legacy hash tokens. */
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const routes=[
 ['email-login.html','Email sign-in is retired'],
 ['sysadmin-preview.html','Administrator preview is retired'],
 ['staff-access.html','Staff invitations are paused'],
 ['staff-catalog.html','Staff catalog sign-in is retired'],
 ['staff-password-reset.html','Password help'],
 ['invite.html','Invitation setup is paused']
];
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage();
  const external=[];const failures=[];
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.hostname!=='lab.smhnklvn.workers.dev')external.push(request.url());
  });
  page.on('pageerror',error=>failures.push(error.message));
  await page.route('https://lab.smhnklvn.workers.dev/**',async route=>{
   const url=new URL(route.request().url());
   const relative=decodeURIComponent(url.pathname).split('/').filter(Boolean).join('/')||'index.html';
   const resolved=path.resolve(root,relative);
   if(!resolved.startsWith(root+path.sep)||!fs.existsSync(resolved))return route.fulfill({status:404,body:'not found'});
   const type=relative.endsWith('.html')?'text/html; charset=utf-8':relative.endsWith('.js')?'text/javascript; charset=utf-8':'application/octet-stream';
   return route.fulfill({status:200,contentType:type,body:fs.readFileSync(resolved)});
  });
  for(const [file,heading] of routes){
   external.length=0;failures.length=0;
   const url='https://lab.smhnklvn.workers.dev/'+file+'#access_token=legacy-test&refresh_token=legacy-test&type=invite';
   await page.goto(url,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>location.hash==='',{timeout:5000});
   const state=await page.evaluate(()=>({
    heading:document.querySelector('h1')&&document.querySelector('h1').textContent.trim(),
    forms:document.querySelectorAll('form').length,
    inputs:document.querySelectorAll('input').length,
    scripts:[...document.scripts].map(script=>script.getAttribute('src')),
    policy:document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content||''
   }));
   if(state.heading!==heading)throw Error(file+': unexpected notice heading '+state.heading);
   if(state.forms||state.inputs)throw Error(file+': retired page unexpectedly collects credentials');
   if(state.scripts.length!==1||!state.scripts[0]?.startsWith('assets/js/core/'))throw Error(file+': unexpected script list '+JSON.stringify(state.scripts));
   if(!state.policy.includes("default-src 'none'")||!state.policy.includes("script-src 'self'")||!state.policy.includes("form-action 'none'"))throw Error(file+': restrictive CSP missing');
   if(external.length)throw Error(file+': unexpected external requests '+external.join(', '));
   if(failures.length)throw Error(file+': browser error '+failures.join(' | '));
  }
  console.log('Chromium: six retired sign-in, recovery, administrator and invitation routes scrub tokens, collect no credentials and make no external requests.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
