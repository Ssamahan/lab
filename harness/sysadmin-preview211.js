'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'sysadmin-preview.html'),'utf8'),js=fs.readFileSync(path.join(root,'assets/js/core/sysadmin-preview.js'),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,5)),jwt=aal=>'e30.'+Buffer.from(JSON.stringify({aal})).toString('base64url')+'.test';
async function setup({factors=[],role='Admin',wrongUser=false,denyOTP=false,upgrade=true}={}){
 const dom=new JSDOM(html,{url:'https://lab.smhnklvn.workers.dev/sysadmin-preview.html',runScripts:'outside-only'}),w=dom.window,calls=[];
 w.LS_SHARED={endpoint:'https://project.supabase.co',key:'publishable'};w.localStorage.setItem('offline-data','keep');
 w.fetch=async(url,opts)=>{calls.push({url,opts});let data={};let ok=true;
  if(url.includes('/auth/v1/recover?'))return {ok:true,json:async()=>({})};
  if(url.includes('grant_type=password'))data={access_token:jwt('aal1')};
  else if(url.endsWith('/auth/v1/user'))data={email:wrongUser?'wrong@example.org':'smhnklvn@gmail.com',email_confirmed_at:'2026-01-01',is_anonymous:false,factors};
  else if(url.includes('/rpc/'))data=role;
  else if(url.endsWith('/auth/v1/factors'))data={id:'factor-id',totp:{secret:'MANUALKEY',qr_code:'<svg xmlns="http://www.w3.org/2000/svg"></svg>'}};
  else if(url.endsWith('/challenge'))data={id:'challenge-id'};
  else if(url.endsWith('/verify')){ok=!denyOTP;data={access_token:jwt(upgrade?'aal2':'aal1')};}
  else if(opts.method==='DELETE'&&url.includes('/auth/v1/factors/'))return {ok:true,json:async()=>({})};
  else if(url.endsWith('/logout'))return {ok:true,json:async()=>({})};
  else throw Error('unexpected');return {ok,json:async()=>data};
 };
 w.eval(js);return {dom,w,calls};
}
function submit(w,id){w.document.querySelector(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));}
async function start(x){const d=x.w.document;d.querySelector('#username').value='sysadmin';d.querySelector('#password').value='test-only-password';submit(x.w,'#login');await tick();}
async function verify(x,value='123456'){x.w.document.querySelector('#code').value=value;submit(x.w,'#verify');await tick();}
(async()=>{
 let x=await setup();x.w.document.querySelector('#reset-password').click();await tick();let recovery=x.calls.find(c=>c.url.includes('/auth/v1/recover?'));assert(recovery);assert.equal(JSON.parse(recovery.opts.body).email,'smhnklvn@gmail.com');assert.equal(new URL(recovery.url).searchParams.get('redirect_to'),'https://lab.smhnklvn.workers.dev/staff-password-reset');assert.match(x.w.document.querySelector('#reset-status').textContent,/reset link has been sent/i);assert.equal(x.w.localStorage.getItem('offline-data'),'keep');x.dom.window.close();
 x=await setup();x.w.fetch=async()=>({ok:false});x.w.document.querySelector('#reset-password').click();await tick();assert.match(x.w.document.querySelector('#reset-status').textContent,/could not request/i);x.dom.window.close();
 x=await setup();await start(x);let d=x.w.document;assert(!d.querySelector('#enrollment').hidden);assert(!x.calls.some(c=>c.url.endsWith('/auth/v1/factors')));d.querySelector('#start-enrollment').click();await tick();assert.equal(d.querySelector('#secret').value,'MANUALKEY');assert(!d.querySelector('#qr').hidden);assert(d.querySelector('#qr').src.startsWith('data:image/svg+xml'));assert.equal(d.querySelector('#password').value,'');assert.equal(x.calls[0].opts.body,JSON.stringify({email:'smhnklvn@gmail.com',password:'test-only-password'}));
 let copied='';Object.defineProperty(x.w.navigator,'clipboard',{value:{writeText:async value=>{copied=value;}},configurable:true});d.querySelector('#copy-secret').click();await tick();assert.equal(copied,'MANUALKEY');assert.match(d.querySelector('#copy-status').textContent,/copied/i);assert(!d.querySelector('#manual-key').hidden);
 await verify(x);assert(!d.querySelector('#success').hidden);assert.equal(d.querySelector('#secret').value,'');assert(!d.querySelector('#qr').hasAttribute('src'));assert.equal(d.querySelector('#code').value,'');assert.equal(x.w.localStorage.getItem('offline-data'),'keep');assert.equal(x.w.localStorage.length,1);assert.equal(x.w.sessionStorage.length,0);assert(d.body.textContent.includes('protected console is not connected'));d.querySelector('#signout').click();await tick();assert(x.calls.some(c=>c.url.endsWith('/logout')));x.dom.window.close();
 x=await setup();await start(x);x.w.document.querySelector('#start-enrollment').click();await tick();x.w.document.querySelector('#copy-secret').click();await tick();assert.match(x.w.document.querySelector('#copy-status').textContent,/copy it manually/i);assert.equal(x.w.document.activeElement.id,'secret');assert.equal(x.w.document.querySelector('#secret').selectionEnd,'MANUALKEY'.length);x.w.document.querySelector('#cancel').click();await tick();assert(x.w.document.querySelector('#manual-key').hidden);assert(x.calls.some(c=>c.opts.method==='DELETE'&&c.url.endsWith('/auth/v1/factors/factor-id')));assert.equal(x.w.document.querySelector('#secret').value,'');x.dom.window.close();
 x=await setup({factors:[{id:'verified-id',status:'verified',factor_type:'totp'}]});await start(x);assert(x.w.document.querySelector('#enrollment').hidden);assert(!x.calls.some(c=>c.url.endsWith('/auth/v1/factors')));await verify(x);assert(!x.w.document.querySelector('#success').hidden);x.dom.window.close();
 x=await setup({role:'Viewer'});await start(x);assert(x.w.document.querySelector('#verify').hidden);assert(!x.calls.some(c=>c.url.endsWith('/auth/v1/factors')));x.dom.window.close();
 x=await setup({wrongUser:true});await start(x);assert(x.w.document.querySelector('#verify').hidden);x.dom.window.close();
 for(const options of [{denyOTP:true},{upgrade:false}]){x=await setup(options);await start(x);x.w.document.querySelector('#start-enrollment').click();await tick();await verify(x);assert(x.w.document.querySelector('#success').hidden);assert.equal(x.w.document.querySelector('#code').value,'');x.dom.window.close();}
 x=await setup({factors:[{id:'verified-id',status:'verified',factor_type:'totp'}]});await start(x);const fetch=x.w.fetch;let release;const gate=new Promise(resolve=>{release=resolve;});x.w.fetch=async(url,opts)=>{if(url.endsWith('/challenge'))await gate;return fetch(url,opts);};x.w.document.querySelector('#code').value='123456';submit(x.w,'#verify');await tick();x.w.document.querySelector('#cancel').click();release();await tick();assert(x.w.document.querySelector('#success').hidden);assert(!x.calls.some(c=>c.url.endsWith('/verify')));assert.match(x.w.document.querySelector('#status').textContent,/cancelled/i);x.dom.window.close();
 x=await setup();x.w.document.querySelector('#username').value='kelvin';x.w.document.querySelector('#password').value='secret';submit(x.w,'#login');await tick();assert.equal(x.calls.length,0);assert.equal(x.w.document.querySelector('#password').value,'');x.dom.window.close();
 console.log('sysadmin-preview211: server identity, role, enrollment, verified factor, OTP and fail-closed preview passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
