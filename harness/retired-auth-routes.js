'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..');
const routes=[
 ['email-login.html','assets/js/core/email-login.js'],
 ['sysadmin-preview.html','assets/js/core/sysadmin-preview.js'],
 ['staff-access.html','assets/js/core/staff-access.js'],
 ['staff-catalog.html','assets/js/core/staff-catalog.js'],
 ['staff-password-reset.html','assets/js/core/staff-password-reset.js'],
 ['invite.html','assets/js/core/invite-accept.js']
];
function check(page,script){
 const html=fs.readFileSync(path.join(root,page),'utf8');
 const source=fs.readFileSync(path.join(root,script),'utf8');
 assert(!/<\s*(?:form|input)\b/i.test(html),page+' no longer collects account credentials');
 const scriptRefs=[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(match=>match[1]);
 assert.deepEqual(scriptRefs,[script.replace(/\\/g,'/')],page+' loads only its same-origin token-scrubbing route guard');
 const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/i);
 assert(policy&&/default-src 'none'/.test(policy[1])&&/script-src 'self'/.test(policy[1])&&/form-action 'none'/.test(policy[1]),page+' has a restrictive retired-route CSP');
 assert(!/\/auth\/v1|supabase\.co|fetch\s*\(/i.test(html),page+' contains no direct Auth request');
 assert(/retired|paused|disabled/i.test(html),page+' clearly identifies the legacy route as disabled');
 assert(!/\/auth\/v1|supabase\.co|fetch\s*\(/i.test(source),script+' cannot call Supabase or another network endpoint');
 assert(!/Authorization|access_token|refresh_token|smhnklvn@gmail\.com/i.test(source),script+' does not process account tokens or a hard-coded account email');
 const dom=new JSDOM('<form><input type="email" value="old@example.test"><input type="password" value="test-password"></form><p id="status"></p>',{
  url:'https://lab.smhnklvn.workers.dev/'+page+'#access_token=must-not-be-read&refresh_token=must-not-be-read',
  runScripts:'outside-only'
 });
 const w=dom.window;let calls=0;w.fetch=async()=>{calls++;throw new Error('unexpected network call');};
 w.eval(source);
 assert.equal(calls,0,script+' makes no network request even if loaded by a stale page');
 assert.equal(w.location.hash,'',script+' removes any legacy token fragment');
 assert([...w.document.querySelectorAll('input')].every(input=>input.disabled&&!input.value),script+' clears and disables any stale credential fields');
 const submit=new w.Event('submit',{bubbles:true,cancelable:true});w.document.querySelector('form').dispatchEvent(submit);
 assert.equal(submit.defaultPrevented,true,script+' blocks stale credential form submission');
 assert(/retired|paused|disabled/i.test(w.document.querySelector('#status').textContent),script+' communicates that the old route is disabled');
 dom.window.close();
 const actual=new JSDOM(html,{url:'https://lab.smhnklvn.workers.dev/'+page+'#access_token=legacy&refresh_token=legacy',runScripts:'outside-only'});
 actual.window.eval(source);
 assert.equal(actual.window.location.hash,'',page+' scrubs invitation or legacy Auth tokens from the address bar');
 actual.window.close();
}
if(require.main===module){
 routes.forEach(([page,script])=>check(page,script));
 const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert(/name="lab-auth-provider" content="supabase-bff"/.test(index),'main app selects the BFF provider');
 for(const route of ['email-login.html','sysadmin-preview.html','staff-access.html','staff-catalog.html','staff-password-reset.html'])
  assert(!index.includes(route),`main login does not link to the retired ${route} route`);
 console.log('retired-auth-routes: legacy email, invitation, catalog and admin-preview paths fail closed; main login uses the BFF');
}
module.exports={check};
