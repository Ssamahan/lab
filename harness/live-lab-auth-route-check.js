'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const origin=process.env.LAB_AUTH_WORKER_ORIGIN||'https://lab.smhnklvn.workers.dev';
const base=origin.replace(/\/$/,'')+'/api/lab-auth';
const sharedSource=fs.readFileSync(path.join(__dirname,'../assets/js/core/shared.js'),'utf8');
const keyMatch=sharedSource.match(/^\s*key:\s*'([^']+)'/m);
if(!keyMatch)throw new Error('Could not find the public Supabase key in shared.js');
const headers={'apikey':keyMatch[1],'content-type':'application/json','accept':'application/json'};
async function bodyOf(response){try{return await response.json();}catch(_){return null;}}
(async()=>{
 const login=await fetch(base+'/login',{
  method:'POST',headers,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(20000),
  body:JSON.stringify({username:process.env.LAB_AUTH_PROBE_USERNAME||'kelvin',
   password:'route-probe-not-a-real-password-'+randomUUID(),remember:false})
 });
 const loginBody=await bodyOf(login);
 assert.equal(login.status,401,`POST /api/lab-auth/login should be 401 invalid_credentials; received HTTP ${login.status}`);
 assert.equal(loginBody&&loginBody.error,'invalid_credentials',`login error should be invalid_credentials; received ${String(loginBody&&loginBody.error)}`);
 console.log(`PASS POST ${base}/login -> ${login.status} ${loginBody.error} (random dummy password; never logged)`);

 /* Deliberately omit Cookie: Node fetch has no shared cookie jar, and this request
    provides no cookie header even if the login response changes in a future version. */
 const session=await fetch(base+'/session',{
  method:'GET',headers,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(20000)
 });
 const sessionBody=await bodyOf(session);
 assert.equal(session.status,401,`GET /api/lab-auth/session without Cookie should be 401 signed_out; received HTTP ${session.status}`);
 assert.equal(sessionBody&&sessionBody.error,'signed_out',`session error should be signed_out; received ${String(sessionBody&&sessionBody.error)}`);
 console.log(`PASS GET ${base}/session (no Cookie) -> ${session.status} ${sessionBody.error}`);
})().catch(error=>{
 console.error(error);
 console.log(`::error title=Live lab-auth route probe::${String(error.message||error).replace(/[\r\n]/g,' ').slice(0,240)}`);
 process.exitCode=1;
});
