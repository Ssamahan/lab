'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/core/bff-client.js'),'utf8');
async function clientAt(origin){
 const dom=new JSDOM('',{url:origin,runScripts:'outside-only'}),w=dom.window,calls=[];
 w.LS_SHARED={authEndpoint:'https://lab.smhnklvn.workers.dev/api/lab-auth',key:'public-test-key'};
 w.fetch=async(url,options)=>{
  calls.push({url:String(url),options,body:options&&options.body});
  return new Response(JSON.stringify({ok:true,user:{username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'},expires_at:new Date(Date.now()+3600000).toISOString()}),{
   status:200,headers:{'content-type':'application/json'}
  });
 };
 w.eval(source);
 return {dom,w,calls};
}
(async()=>{
 const {dom,w,calls}=await clientAt('https://lab.smhnklvn.workers.dev/');
 const login=await w.LSBff.signIn({username:'Kelvin',password:'test-only-password',remember:true});
 assert.equal(login.ok,true);
 assert.equal(calls[0].url,'/api/lab-auth/login');
 assert.equal(calls[0].options.credentials,'include');
 assert.deepEqual(Object.keys(JSON.parse(calls[0].body)).sort(),['password','remember','username']);
 assert.equal(JSON.parse(calls[0].body).username,'Kelvin');
 assert.equal(calls[1].url,'/api/lab-auth/session','login 200 is verified by a session read before the app enters the console');
 assert.equal(calls[1].options.method,'GET');
 assert.equal(calls[1].options.credentials,'include');
 assert(!JSON.stringify(login).includes('@'));
 assert(!JSON.stringify(login).includes('access_token'));
 assert(!JSON.stringify(login).includes('refresh_token'));
 const response=await w.LSBff.rest('lab_registers?id=eq.ruli-dh&select=id,data,revision',{
  method:'POST',extra:{'If-Match':'12','Prefer':'resolution=merge-duplicates,return=representation','Authorization':'Bearer browser-token'},body:'[]'
 });
 assert.equal(response.status,200);
 assert.equal(calls[2].url,'/api/lab-auth/rest/v1/lab_registers?id=eq.ruli-dh&select=id,data,revision');
 assert.equal(calls[2].options.headers['If-Match'],'12');
 assert.equal(calls[2].options.headers.Prefer,undefined,'the legacy REST preference is not sent to the RPC adapter');
 assert.equal(calls[2].options.headers.Authorization,undefined,'browser bearer credentials cannot bypass the opaque session cookie');
 assert.equal(calls[2].options.headers.apikey,'public-test-key');
 assert.equal(calls[2].options.credentials,'include');
 await w.LSBff.rest('lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100');
 assert.equal(calls[3].url,'/api/lab-auth/rest/v1/lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100',
  'the browser can request only the fixed official monthly-report projection');
 assert.equal(calls[3].options.method,'GET');
 await assert.rejects(()=>w.LSBff.rest('lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100',{method:'POST',body:'[]'}),/refused/);
 await assert.rejects(()=>w.LSBff.rest('lab_report_months?select=ym,data'),/refused/);
 const logout=await w.LSBff.signOut();
 assert.equal(logout.ok,true,'successful BFF logout is distinguishable from a network failure');
 assert.equal(calls[4].url,'/api/lab-auth/logout');
 const importQueue=await w.LSBff.rest('lab_report_imports',{method:'GET'});
 assert.equal(importQueue.status,200);
 assert.equal(calls[5].url,'/api/lab-auth/rest/v1/lab_report_imports','the BFF client exposes only the fixed Admin review queue');
 assert.equal(calls[5].options.method,'GET');
 const reviewBody=JSON.stringify({action:'approve',candidateId:'11111111-1111-4111-8111-111111111111',
  sourceHash:'a'.repeat(64),monthKeys:['2026-12']});
 await w.LSBff.rest('lab_report_imports',{method:'POST',body:reviewBody});
 assert.equal(calls[6].url,'/api/lab-auth/rest/v1/lab_report_imports');
 assert.equal(calls[6].options.method,'POST');
 assert.equal(calls[6].body,reviewBody,'the bounded source-hash-bound Admin decision reaches the server');
 await assert.rejects(()=>w.LSBff.rest('lab_report_imports?select=*'),/refused/);
 await assert.rejects(()=>w.LSBff.rest('lab_report_imports',{method:'DELETE'}),/refused/);
 await assert.rejects(()=>w.LSBff.rest('rpc/lab_admin_write_register'),/refused/);
 dom.window.close();
 const cookieRejected=await clientAt('https://lab.smhnklvn.workers.dev/');
 cookieRejected.w.fetch=async(url,options)=>{
  cookieRejected.calls.push({url:String(url),options});
  const body=String(url).endsWith('/login')
   ?{ok:true,user:{username:'kelvin',name:'Server Kelvin',role:'Admin'}}
   :{ok:false,error:'signed_out'};
  return new Response(JSON.stringify(body),{status:String(url).endsWith('/login')?200:401,headers:{'content-type':'application/json'}});
 };
 await assert.rejects(()=>cookieRejected.w.LSBff.signIn({username:'kelvin',password:'test-only-password'}),
  error=>error.message==='Session cookie was not accepted. Sign in again. Support code: SESSION-401.',
  'a 200 login is not accepted until the cookie-backed /session check returns 200');
 assert.equal(cookieRejected.calls.length,2,'an explicit signed-out session response is definitive and not retried');
 assert.equal(cookieRejected.calls[1].url,'/api/lab-auth/session');
 cookieRejected.dom.window.close();
 const transientSession=await clientAt('https://lab.smhnklvn.workers.dev/');
 let sessionReads=0;
 transientSession.w.fetch=async(url,options)=>{
  transientSession.calls.push({url:String(url),options});
  if(String(url).endsWith('/login'))return new Response(JSON.stringify({ok:true,user:{username:'kelvin',name:'Server Kelvin',role:'Admin'}}),{status:200,headers:{'content-type':'application/json'}});
  sessionReads++;
  if(sessionReads===1)return new Response(JSON.stringify({ok:false,error:'auth_service_unavailable'}),{status:503,headers:{'content-type':'application/json'}});
  return new Response(JSON.stringify({ok:true,user:{username:'kelvin',name:'Server Kelvin',role:'Admin'},expires_at:new Date(Date.now()+3600000).toISOString()}),{status:200,headers:{'content-type':'application/json'}});
 };
 const recovered=await transientSession.w.LSBff.signIn({username:'kelvin',password:'test-only-password'});
 assert.equal(recovered.user.username,'kelvin','transient session errors retry once and do not prevent a confirmed sign-in');
 assert.equal(sessionReads,2,'session confirmation retries one transient error');
 transientSession.dom.window.close();
 const signedOut=await clientAt('https://lab.smhnklvn.workers.dev/');
 signedOut.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'signed_out'}),{status:401,headers:{'content-type':'application/json'}});
 const signedOutResult=await signedOut.w.LSBff.restore();
 assert.equal(signedOutResult.signedOut,true,'only explicit /session 401 signed_out/access_revoked is definitive');
 signedOut.dom.window.close();
 const unknown401=await clientAt('https://lab.smhnklvn.workers.dev/');let unknownReads=0;
 unknown401.w.fetch=async()=>{unknownReads++;return new Response(JSON.stringify({ok:false,error:'not_authorized'}),{status:401,headers:{'content-type':'application/json'}});};
 const unknownResult=await unknown401.w.LSBff.restore();
 assert.equal(unknownResult.signedOut,false,'other 401 codes remain retryable service errors, not a sign-out');
 assert.equal(unknownReads,2,'an unclassified 401 session failure retries once');
 unknown401.dom.window.close();
 const cross=await clientAt('https://ssamahan.github.io/lab/');
 await cross.w.LSBff.restore();
 assert.equal(cross.calls[0].url,'https://lab.smhnklvn.workers.dev/api/lab-auth/session');
 assert.equal(cross.calls[0].options.credentials,'include');
 cross.dom.window.close();
 const stalled=await clientAt('https://lab.smhnklvn.workers.dev/');
 stalled.w.fetch=async()=>({ok:true,status:200,json:()=>new Promise(()=>{})});
 const realSetTimeout=stalled.w.setTimeout.bind(stalled.w);
 stalled.w.setTimeout=(fn,ms,...args)=>realSetTimeout(fn,ms===3000?10:ms,...args);
 const started=Date.now(),restore=await stalled.w.LSBff.restore();
 assert.equal(restore.ok,false);
 assert.equal(restore.code,'network','a stalled response body is bounded by the startup session timeout');
 assert(Date.now()-started<500,'a stalled body does not hold the offline-first shell');
 stalled.dom.window.close();
 const logoutFailed=await clientAt('https://lab.smhnklvn.workers.dev/');
 logoutFailed.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'logout_unconfirmed'}),{status:503,headers:{'content-type':'application/json'}});
 const failedStatus=await logoutFailed.w.LSBff.signOut();
 assert.equal(failedStatus.ok,false,'a failed server revocation is never reported as a successful logout');
 assert.equal(failedStatus.status,503);
 logoutFailed.dom.window.close();
 const outage=await clientAt('https://lab.smhnklvn.workers.dev/');
 outage.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'auth_service_unavailable'}),{status:503,headers:{'content-type':'application/json'}});
 let outageError;
 try{await outage.w.LSBff.signIn({username:'kelvin',password:'wrong'});}catch(error){outageError=error;}
 assert.match(outageError&&outageError.message,/Sign-in service is not reachable \(route error\)/,'5xx dependency failures are not shown as incorrect passwords');
 assert.match(outageError.message,/Support code: SERVICE-503/,'service outage includes a short support code');
 assert.equal(outageError.retryable,true,'service outage exposes the retryable state without secret details');
 outage.dom.window.close();
 const credentials=await clientAt('https://lab.smhnklvn.workers.dev/');
 credentials.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'invalid_credentials'}),{status:401,headers:{'content-type':'application/json'}});
 let credentialsError;
 try{await credentials.w.LSBff.signIn({username:'kelvin',password:'wrong'});}catch(error){credentialsError=error;}
 assert.equal(credentialsError&&credentialsError.message,'Username or password is incorrect. Support code: AUTH-401.');
 assert.equal(credentialsError.retryable,false,'a credential refusal is distinct from a retryable service outage');
 credentials.dom.window.close();
 const notFound=await clientAt('https://lab.smhnklvn.workers.dev/');
 notFound.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'not_found'}),{status:404,headers:{'content-type':'application/json'}});
 let routeError;
 try{await notFound.w.LSBff.signIn({username:'kelvin',password:'not-a-real-password'});}catch(error){routeError=error;}
 assert.equal(routeError&&routeError.message,'Sign-in service is not reachable (route error). Support code: ROUTE-404.');
 assert.equal(routeError.retryable,true,'route failure offers a retry');
 notFound.dom.window.close();
 const forbidden=await clientAt('https://lab.smhnklvn.workers.dev/');
 forbidden.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'not_authorized'}),{status:403,headers:{'content-type':'application/json'}});
 let forbiddenError;
 try{await forbidden.w.LSBff.signIn({username:'kelvin',password:'not-a-real-password'});}catch(error){forbiddenError=error;}
 assert.match(forbiddenError&&forbiddenError.message,/not authorized/,'only HTTP 401 is described as incorrect credentials');
 assert.doesNotMatch(forbiddenError.message,/password is incorrect/i);
 forbidden.dom.window.close();
 const throttled=await clientAt('https://lab.smhnklvn.workers.dev/');
 throttled.w.fetch=async()=>new Response(JSON.stringify({ok:false,error:'try_later'}),{status:429,headers:{'content-type':'application/json'}});
 await assert.rejects(()=>throttled.w.LSBff.signIn({username:'kelvin',password:'wrong'}),/Too many attempts/);
 throttled.dom.window.close();
 console.log('lab-auth-bff-client: username-only browser contract, opaque credential handling, guarded register route, cross-origin endpoint, bounded body timeout, outage classification and logout status passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
