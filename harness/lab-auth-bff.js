'use strict';
const assert=require('node:assert/strict');
const {createHandler}=require('../supabase/functions/lab-auth/handler.mjs');
(async()=>{
 let now=Date.now(),revision=7,data={samples:[],staff:[]},reportRows=[{ym:'2026-11',data:{month:'2026-11',values:{x64:{total:1364}}},updated_at:'2026-12-10T19:05:40Z',updated_by:'test'}],reportReads=0,writeMode='ok',refreshMode='ok',refreshCount=0,currentRole='Admin',memberActive=true,sessionPatchFails=false,sessionReadMode='ok',loginLookupFails=false,roleLookupFails=false,profileLookupFails=false;
 let sessionRow=null,authAccess='access-test-1',authRefresh='refresh-test-1';
 const member={user_id:'11111111-1111-4111-8111-111111111111',username:'kelvin',display_name:'Kelvin SAMAHANI',member_role:'Admin'};
 const resp=(value,status=200)=>new Response(status===204?null:value===null?'':JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 const setCookies=headers=>typeof headers.getSetCookie==='function'?headers.getSetCookie():[headers.get('set-cookie')].filter(Boolean);
 const primaryCookie=headers=>setCookies(headers).find(value=>/^__Host-lab_session=/i.test(value))||'';
 const cookiePair=headers=>primaryCookie(headers).split(';',1)[0];
 const hasExpectedSessionCookie=headers=>{
  const cookies=setCookies(headers),session=primaryCookie(headers),legacy=cookies.find(value=>/^lab_session=/i.test(value))||'';
  return cookies.length>=2&&/^__Host-lab_session=[A-Za-z0-9_-]{40,64}; Path=\/; Secure; HttpOnly; SameSite=Lax(?:; Max-Age=\d+)?$/i.test(session)&&
   /^lab_session=; Path=\/api\/lab-auth; Secure; HttpOnly; SameSite=None; Max-Age=0$/i.test(legacy);
 };
 const hasClearedSessionCookies=headers=>{
  const cookies=setCookies(headers),session=cookies.find(value=>/^__Host-lab_session=/i.test(value))||'',legacy=cookies.find(value=>/^lab_session=/i.test(value))||'';
  return /Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0/i.test(session)&&/Path=\/api\/lab-auth; Secure; HttpOnly; SameSite=None; Max-Age=0/i.test(legacy);
 };
 const fetch=async(url,options)=>{
  const target=new URL(url),method=options.method||'GET';
  const body=options.body?JSON.parse(options.body):null;
  if(target.pathname.endsWith('/rest/v1/rpc/lab_resolve_login'))return loginLookupFails?resp({code:'database_unavailable'},503):resp(memberActive?[Object.assign({},member,{member_role:currentRole})]:[]);
  if(target.pathname.startsWith('/auth/v1/admin/users/'))return resp({user:{id:member.user_id,email:'private@example.test',is_anonymous:false}});
  if(target.pathname==='/auth/v1/token'&&target.searchParams.get('grant_type')==='password'){
   if(body&&body.password==='route-probe-not-a-real-password')return resp({msg:'Invalid login credentials'},400);
   return resp({access_token:authAccess,refresh_token:authRefresh,expires_in:3600,user:{id:member.user_id,is_anonymous:false}});
  }
  if(target.pathname==='/auth/v1/token'&&target.searchParams.get('grant_type')==='refresh_token'){
   refreshCount++;
   if(refreshMode==='unavailable')return resp({code:'database_unavailable'},503);
   if(refreshMode==='rate')return resp({error_code:'over_request_rate_limit',msg:'Too many requests'},429);
   if(refreshMode==='rejected')return resp({error_code:'invalid_grant',msg:'Invalid Refresh Token'},400);
   if(refreshMode==='identity-mismatch')return resp({access_token:'wrong-access',refresh_token:'wrong-refresh',expires_in:3600,user:{id:'99999999-9999-4999-8999-999999999999',is_anonymous:false}});
   authAccess='access-test-'+(refreshCount+1);authRefresh='refresh-test-'+(refreshCount+1);
   return resp({access_token:authAccess,refresh_token:authRefresh,expires_in:3600,user:{id:member.user_id,is_anonymous:false}});
  }
  if(target.pathname.endsWith('/rest/v1/rpc/lab_my_access_role'))return roleLookupFails?resp({code:'database_unavailable'},503):resp(currentRole);
  if(target.pathname==='/rest/v1/profiles')return profileLookupFails?resp({code:'database_unavailable'},503):resp([{username:'kelvin',full_name:'Kelvin SAMAHANI'}]);
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='POST'){
   sessionRow=body[0];return resp(null,204);
  }
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='GET'){
   if(sessionReadMode==='unavailable')return resp({code:'database_unavailable'},503);
   if(sessionReadMode==='malformed')return resp({not:'an array'});
   const hash=(target.searchParams.get('session_hash')||'').replace(/^eq\./,'');
   return resp(sessionRow&&sessionRow.session_hash===hash?[sessionRow]:[]);
  }
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='PATCH'){
   if(sessionPatchFails)return resp({code:'database_unavailable'},503);
   if(sessionRow&&target.searchParams.get('session_hash')==='eq.'+sessionRow.session_hash)sessionRow=Object.assign({},sessionRow,body);
   return resp(null,204);
  }
  if(target.pathname==='/rest/v1/lab_report_months'){
   if(method!=='GET')return resp({code:'method_not_allowed'},405);
   if(options.headers.get('authorization')!=='Bearer '+authAccess)return resp({code:'not_authorized'},401);
   reportReads++;
   if(target.searchParams.get('select')!=='ym,data,updated_at,updated_by'||target.searchParams.get('order')!=='ym.asc'||target.searchParams.get('limit')!=='100')
    return resp({code:'invalid_query'},400);
   return resp(reportRows);
  }
  if(target.pathname.endsWith('/rest/v1/rpc/lab_admin_read_register_version'))
   return resp({revision,updated_at:new Date(now).toISOString(),updated_by:'uuid',client_id:'device-test'});
  if(target.pathname.endsWith('/rest/v1/rpc/lab_admin_read_register'))return resp({data,revision,updated_at:new Date(now).toISOString()});
  if(target.pathname.endsWith('/rest/v1/rpc/lab_admin_write_register')){
   if(writeMode==='conflict')return resp({code:'40001'},409);
   revision=Number(body.p_expected_revision)+1;data=body.p_data;
   if(writeMode==='ambiguous')throw new Error('simulated response loss after commit');
   return resp(revision);
  }
  throw new Error('unexpected request '+method+' '+url);
 };
 const handler=createHandler({env:{
  SUPABASE_URL:'https://project.example.test',SUPABASE_ANON_KEY:'public-test-key',SUPABASE_SERVICE_ROLE_KEY:'server-only-test-key'
 },fetch,now:()=>now});
 const request=(path,options={})=>new Request('https://edge.example.test/functions/v1/lab-auth'+path,options);
 const hostedRequest=(path,options={})=>new Request('https://lkjwztvhmzhasclmlocx.supabase.co/lab-auth'+path,options);
 const probeBody=JSON.stringify({username:'kelvin',password:'route-probe-not-a-real-password'});
 for(const [label,makeRequest] of [['Supabase rewritten path',hostedRequest],['long function path',request]]){
  const loginRoute=await handler(makeRequest('/login',{method:'POST',headers:{'content-type':'application/json'},body:probeBody}));
  assert.equal(loginRoute.status,401,`${label}: login route reaches credential verification, not 404`);
  assert.deepEqual(await loginRoute.json(),{ok:false,error:'invalid_credentials'});
  const sessionRoute=await handler(makeRequest('/session'));
  assert.equal(sessionRoute.status,401,`${label}: session route is recognized without a cookie`);
  assert.deepEqual(await sessionRoute.json(),{ok:false,error:'signed_out'});
  const registerRoute=await handler(makeRequest('/rest/v1/lab_registers'));
  assert.equal(registerRoute.status,401,`${label}: register route is recognized before session authorization`);
  assert.deepEqual(await registerRoute.json(),{ok:false,error:'signed_out'});
  const reportRoute=await handler(makeRequest('/rest/v1/lab_report_months?select=ym%2Cdata%2Cupdated_at%2Cupdated_by&order=ym.asc&limit=100'));
  assert.equal(reportRoute.status,401,`${label}: report history is recognized but requires a server session`);
  assert.deepEqual(await reportRoute.json(),{ok:false,error:'signed_out'});
  const logoutRoute=await handler(makeRequest('/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}));
  assert.equal(logoutRoute.status,200,`${label}: logout route is recognized without an existing cookie`);
  assert.deepEqual(await logoutRoute.json(),{ok:true});
 }
 assert.equal(sessionRow,null,'route-shape probes never create a session');
 const hiddenAlias=await handler(request('/extra/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'x'})}));
 assert.equal(hiddenAlias.status,404,'only exact BFF route paths are accepted');
 const nonJson=await handler(request('/login',{method:'POST',headers:{'content-type':'text/plain'},body:'{}'}));
 assert.equal(nonJson.status,415,'login rejects non-JSON request bodies');
 const oversizedDeclared=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json','content-length':'4097'},body:'{}'}));
 assert.equal(oversizedDeclared.status,413,'login rejects an oversized declared body before parsing it');
 const oversizedStream=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:' '.repeat(4097)}));
 assert.equal(oversizedStream.status,413,'login enforces its byte limit even when Content-Length is absent');
 assert.equal(sessionRow,null,'invalid and oversized login requests never create a session');
 loginLookupFails=true;
 const backendFailure=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed'})}));
 assert.equal(backendFailure.status,503,'a server/database outage is not misreported as an incorrect password');
 assert.deepEqual(await backendFailure.json(),{ok:false,error:'auth_service_unavailable'});
 assert.equal(sessionRow,null,'an authentication backend failure does not create a session');
 loginLookupFails=false;
 const invalidRemember=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed',remember:'false'})}));
 assert.equal(invalidRemember.status,400,'remember must be a boolean; the string "false" cannot silently create a 30-day session');
 assert.equal(sessionRow,null,'a malformed remember value does not create a session row');
 const login=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'Kelvin',password:'not-echoed',remember:true})}));
 assert.equal(login.status,200);
 const loginBody=await login.json();
 assert.deepEqual(loginBody.user,{username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'});
 assert(!JSON.stringify(loginBody).includes('private@example.test'));
 assert(!JSON.stringify(loginBody).includes('access-test-1'));
 assert(!JSON.stringify(loginBody).includes('refresh-test-1'));
 assert.ok(hasExpectedSessionCookie(login.headers),
  'login sets the __Host cookie at Path=/ with Secure, HttpOnly, SameSite=Lax and clears the legacy cookie (values redacted)');
 let cookie=cookiePair(login.headers);
 assert(sessionRow&&sessionRow.token_ciphertext);
 assert(!sessionRow.token_ciphertext.includes('access-test-1'));
 assert(!sessionRow.token_ciphertext.includes('refresh-test-1'));
 assert.equal(sessionRow.user_id,member.user_id);
 assert.equal(sessionRow.username,'kelvin');
 const restored=await handler(request('/session',{headers:{cookie}}));
 assert.equal(restored.status,200);
 const restoredBody=await restored.json();
 assert.deepEqual(restoredBody.user,{username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'});
 assert(!JSON.stringify(restoredBody).includes('private@example.test'));
 sessionReadMode='malformed';
 const malformedSessionStore=await handler(request('/session',{headers:{cookie}}));
 assert.equal(malformedSessionStore.status,503,'a malformed session-store response is an outage, not a signed-out session');
 assert.equal(malformedSessionStore.headers.get('set-cookie'),null);
 assert(!sessionRow.revoked_at&&sessionRow.token_ciphertext,'a session-store response error does not revoke the session');
 sessionReadMode='ok';
 roleLookupFails=true;
 const roleUnavailable=await handler(request('/session',{headers:{cookie}}));
 assert.equal(roleUnavailable.status,503,'a role-service outage does not masquerade as a revoked membership');
 assert.equal(roleUnavailable.headers.get('set-cookie'),null);
 assert(!sessionRow.revoked_at&&sessionRow.token_ciphertext,'a transient role lookup failure retains the server session for retry');
 roleLookupFails=false;
 profileLookupFails=true;
 const profileUnavailable=await handler(request('/session',{headers:{cookie}}));
 assert.equal(profileUnavailable.status,503,'a profile service outage does not revoke a valid session');
 assert.equal(profileUnavailable.headers.get('set-cookie'),null);
 profileLookupFails=false;
 loginLookupFails=true;
 const membershipUnavailable=await handler(request('/session',{headers:{cookie}}));
 assert.equal(membershipUnavailable.status,503,'a membership lookup outage does not revoke a valid session');
 assert.equal(membershipUnavailable.headers.get('set-cookie'),null);
 loginLookupFails=false;
 currentRole='Manager';
 const denied=await handler(request('/rest/v1/lab_registers?id=eq.ruli-dh&select=id,data,revision',{headers:{cookie}}));
 assert.equal(denied.status,403,'a valid non-Admin membership cannot use the Admin register endpoint');
 currentRole='Admin';
 memberActive=false;
 const revoked=await handler(request('/session',{headers:{cookie}}));
 assert.equal(revoked.status,401,'a revoked membership invalidates the BFF session instead of leaving a stale local role');
 assert.ok(hasClearedSessionCookies(revoked.headers),'revocation clears both current and legacy cookie names (values redacted)');
 assert(sessionRow.revoked_at&&sessionRow.token_ciphertext===null);
 memberActive=true;
 const relogin=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed'})}));
 assert.equal(relogin.status,200);
 cookie=cookiePair(relogin.headers);
 const version=await handler(request('/rest/v1/lab_registers?id=eq.ruli-dh&select=revision,updated_at,client_id,updated_by',{headers:{cookie}}));
 assert.equal(version.status,200);assert.equal((await version.json())[0].revision,7);
 const reportQuery='/rest/v1/lab_report_months?select=ym%2Cdata%2Cupdated_at%2Cupdated_by&order=ym.asc&limit=100';
 const reportRead=await handler(request(reportQuery,{headers:{cookie}}));
 assert.equal(reportRead.status,200,'an Admin can read the fixed monthly-report projection through the BFF');
 assert.deepEqual(await reportRead.json(),reportRows);
 assert.equal(reportReads,1);
 const invalidReportQuery=await handler(request('/rest/v1/lab_report_months?select=*',{headers:{cookie}}));
 assert.equal(invalidReportQuery.status,400,'the BFF refuses a wider or arbitrary report-table projection');
 assert.equal(reportReads,1,'invalid projections never reach PostgREST');
 const reportWrite=await handler(request('/rest/v1/lab_report_months',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'[]'}));
 assert.equal(reportWrite.status,405,'the BFF report-table route is read-only');
 assert.equal(reportReads,1,'write attempts never reach PostgREST');
 currentRole='Manager';
 const deniedReportRead=await handler(request(reportQuery,{headers:{cookie}}));
 assert.equal(deniedReportRead.status,403,'non-Admin members cannot read the official workbook table through the BFF');
 assert.equal(reportReads,1,'role-denied reads never reach PostgREST');
 currentRole='Admin';
 const next={samples:[{id:'local-1'}],staff:[]};
 const write=await handler(request('/rest/v1/lab_registers?on_conflict=id',{method:'POST',headers:{cookie,'content-type':'application/json','if-match':'7'},body:JSON.stringify([{id:'ruli-dh',data:next,client_id:'device-test',updated_by:'local'}])}));
 assert.equal(write.status,200);assert.equal((await write.json())[0].revision,8);assert.deepEqual(data,next);
 writeMode='conflict';
 const conflict=await handler(request('/rest/v1/lab_registers?on_conflict=id',{method:'POST',headers:{cookie,'content-type':'application/json','if-match':'8'},body:JSON.stringify([{id:'ruli-dh',data:{samples:[{id:'not-written'}]},client_id:'device-test'}])}));
 assert.equal(conflict.status,409);assert.equal(data.samples[0].id,'local-1');
 writeMode='ambiguous';
 const uncertainData={samples:[{id:'committed'}],staff:[]};
 const confirmed=await handler(request('/rest/v1/lab_registers?on_conflict=id',{method:'POST',headers:{cookie,'content-type':'application/json','if-match':'9'},body:JSON.stringify([{id:'ruli-dh',data:uncertainData,client_id:'device-test'}])}));
 assert.equal(confirmed.status,200);assert.equal((await confirmed.json())[0].revision,10);assert.deepEqual(data,uncertainData);
 now+=3600*1000; // access token expiry: a transient Auth outage must not revoke the BFF session.
 refreshMode='unavailable';
 const refreshUnavailable=await handler(request('/session',{headers:{cookie}}));
 assert.equal(refreshUnavailable.status,503,'a refresh service outage is retryable and preserves the session');
 assert.equal(refreshUnavailable.headers.get('set-cookie'),null);
 assert(!sessionRow.revoked_at&&sessionRow.token_ciphertext);
 refreshMode='rate';
 const refreshRateLimited=await handler(request('/session',{headers:{cookie}}));
 assert.equal(refreshRateLimited.status,429,'Auth refresh rate limiting remains distinguishable from an invalid token');
 assert(!sessionRow.revoked_at&&sessionRow.token_ciphertext);
 refreshMode='ok';
 const afterRefresh=await handler(request('/session',{headers:{cookie}}));
 assert.equal(afterRefresh.status,200);assert.equal(refreshCount,3);
 assert(!JSON.stringify(await afterRefresh.clone().json()).includes('access-test-4'));
 now+=3600*1000;
 refreshMode='rejected';
 const refreshRejectedResponse=await handler(request('/session',{headers:{cookie}}));
 assert.equal(refreshRejectedResponse.status,401,'a confirmed invalid refresh token ends the server session');
 assert.ok(hasClearedSessionCookies(refreshRejectedResponse.headers),'refresh rejection clears the browser cookies (values redacted)');
 assert(sessionRow.revoked_at&&sessionRow.token_ciphertext===null);
 const identityLogin=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed'})}));
 const identityCookie=cookiePair(identityLogin.headers);
 now+=3600*1000;
 refreshMode='identity-mismatch';
 const identityMismatch=await handler(request('/session',{headers:{cookie:identityCookie}}));
 assert.equal(identityMismatch.status,401,'refreshing into a different account revokes the opaque session');
 assert.ok(hasClearedSessionCookies(identityMismatch.headers),'identity mismatch clears the browser cookies (values redacted)');
 assert(sessionRow.revoked_at&&sessionRow.token_ciphertext===null);
 refreshMode='ok';
 const logoutLogin=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed'})}));
 cookie=cookiePair(logoutLogin.headers);
 const csrfLogout=await handler(request('/logout',{method:'POST',headers:{cookie}}));
 assert.equal(csrfLogout.status,415,'logout requires JSON so a cross-site form cannot revoke the session');
 assert(!sessionRow.revoked_at&&sessionRow.token_ciphertext,'a non-JSON logout attempt leaves the server session intact');
 const logout=await handler(request('/logout',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'}));
 assert.equal(logout.status,200);assert.ok(hasClearedSessionCookies(logout.headers),'logout clears both cookie names (values redacted)');
 assert(sessionRow.revoked_at);assert.equal(sessionRow.token_ciphertext,null);
 const afterLogout=await handler(request('/session',{headers:{cookie}}));assert.equal(afterLogout.status,401);
 const secondLogin=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'kelvin',password:'not-echoed'})}));
 const secondCookie=cookiePair(secondLogin.headers);
 sessionPatchFails=true;
 const uncertainLogout=await handler(request('/logout',{method:'POST',headers:{cookie:secondCookie,'content-type':'application/json'},body:'{}'}));
 assert.equal(uncertainLogout.status,503,'logout reports when remote session revocation cannot be confirmed');
 assert.ok(hasClearedSessionCookies(uncertainLogout.headers),'browser cookies are cleared even if server revocation is uncertain (values redacted)');
 assert(!sessionRow.revoked_at,'the test confirms the server row stayed active during the simulated outage');
 console.log('lab-auth-bff: private email lookup, outage classification, strict session policy, opaque cookies, role revocation, CAS, ambiguous-write recovery and explicit logout failure passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
