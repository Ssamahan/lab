'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createWorkerHandler}=require('../workers/lab/src.mjs');
const deploy=JSON.parse(fs.readFileSync(path.join(__dirname,'../wrangler.jsonc'),'utf8'));
assert.equal(deploy.assets.run_worker_first,true,'Cloudflare must run the route gate before serving any static asset');
(async()=>{
 const calls=[];
 const handler=createWorkerHandler({fetch:async(url,options)=>{
  const body=options.body?await new Response(options.body).text():null;
  calls.push({url,options,body});
  const responseHeaders=new Headers({'content-type':'application/json'});
  responseHeaders.append('set-cookie','__Host-lab_session=opaque; Path=/; Secure; HttpOnly; SameSite=Lax');
  responseHeaders.append('set-cookie','lab_session=; Path=/api/lab-auth; Max-Age=0');
  return new Response(JSON.stringify({ok:true,user:{username:'kelvin',role:'Admin'}}),{
   status:200,headers:responseHeaders
  });
 }});
 const origin='https://lab.smhnklvn.workers.dev';
 const req=new Request(origin+'/api/lab-auth/login?from=test',{
  method:'POST',headers:{origin,apikey:'public-key','content-type':'application/json',cookie:'other=x; __Host-lab_session=opaque; another=y','authorization':'Bearer should-not-forward'},
  body:JSON.stringify({username:'kelvin',password:'not-a-secret-in-output'})
 });
 const res=await handler(req,{});
 assert.equal(res.status,200);
 const forwardedCookies=typeof res.headers.getSetCookie==='function'?res.headers.getSetCookie():[res.headers.get('set-cookie')];
 assert.ok(forwardedCookies.length===2&&
  forwardedCookies[0]==='__Host-lab_session=opaque; Path=/; Secure; HttpOnly; SameSite=Lax'&&
  forwardedCookies[1]==='lab_session=; Path=/api/lab-auth; Max-Age=0',
  'every Set-Cookie value is returned unchanged (values redacted)');
 assert.match(res.headers.get('cache-control')||'',/no-store/i,'BFF responses are never cacheable');
 assert.equal(calls[0].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/login?from=test');
 assert.equal(calls[0].options.headers.get('apikey'),'public-key');
 assert.ok(calls[0].options.headers.get('cookie')==='other=x; __Host-lab_session=opaque; another=y',
  'the complete incoming Cookie header reaches the function (value redacted)');
 assert.equal(calls[0].options.headers.get('authorization'),null);
 assert.equal(calls[0].body,JSON.stringify({username:'kelvin',password:'not-a-secret-in-output'}));
 const push=await handler(new Request(origin+'/api/lab-auth/rest/v1/lab_registers?on_conflict=id',{
  method:'POST',headers:{origin,apikey:'public-key','content-type':'application/json','if-match':'7',cookie:'__Host-lab_session=opaque'},
  body:'[]'
 }),{});
 assert.equal(push.status,200);
 assert.equal(calls[1].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/rest/v1/lab_registers?on_conflict=id');
 assert.equal(calls[1].options.headers.get('if-match'),'7');
 const reportQuery='select=ym%2Cdata%2Cupdated_at%2Cupdated_by&order=ym.asc&limit=100';
 const report=await handler(new Request(origin+'/api/lab-auth/rest/v1/lab_report_months?'+reportQuery,{
  method:'GET',headers:{origin,apikey:'public-key',cookie:'__Host-lab_session=opaque'}
 }),{});
 assert.equal(report.status,200);
 assert.equal(calls[2].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/rest/v1/lab_report_months?'+reportQuery,
  'the Worker forwards the fixed report-read route to the authenticated Edge Function');
 assert.equal(calls[2].options.method,'GET');
 const session=await handler(new Request(origin+'/api/lab-auth/session?source=live-check',{
  method:'GET',headers:{origin,cookie:'__Host-lab_session=opaque'}
 }),{});
 assert.equal(session.status,200);
 assert.equal(calls[3].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/session?source=live-check');
 assert.equal(calls[3].options.method,'GET');
 const logout=await handler(new Request(origin+'/api/lab-auth/logout',{
  method:'POST',headers:{origin,'content-type':'application/json',cookie:'__Host-lab_session=opaque'},body:'{}'
 }),{});
 assert.equal(logout.status,200);
 assert.equal(calls[4].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/logout');
 assert.equal(calls[4].options.method,'POST');
 const imports=await handler(new Request(origin+'/api/lab-auth/rest/v1/lab_report_imports',{
  method:'GET',headers:{origin,apikey:'public-key',cookie:'__Host-lab_session=opaque'}
 }),{});
 assert.equal(imports.status,200);
 assert.equal(calls[5].url,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/rest/v1/lab_report_imports',
  'the Worker forwards the fixed Admin candidate queue route');
 assert.equal(calls[5].options.method,'GET');
 const review=await handler(new Request(origin+'/api/lab-auth/rest/v1/lab_report_imports',{
  method:'POST',headers:{origin,apikey:'public-key','content-type':'application/json',cookie:'__Host-lab_session=opaque'},
  body:JSON.stringify({action:'approve',candidateId:'11111111-1111-4111-8111-111111111111',sourceHash:'a'.repeat(64),monthKeys:['2026-12']})
 }),{});
 assert.equal(review.status,200);
 assert.equal(calls[6].options.method,'POST');
 assert.equal(calls[6].options.headers.get('cookie'),'__Host-lab_session=opaque');
 const preflight=await handler(new Request(origin+'/api/lab-auth/rest/v1/lab_registers?on_conflict=id',{
  method:'OPTIONS',headers:{origin:'https://ssamahan.github.io','access-control-request-headers':'apikey,content-type,if-match'}
 }),{});
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),'https://ssamahan.github.io');
 assert.equal(preflight.headers.get('access-control-allow-credentials'),'true');
 assert.match(preflight.headers.get('access-control-allow-headers'),/if-match/i);
 const badRoute=await handler(new Request(origin+'/api/lab-auth/extra/login',{
  method:'POST',headers:{origin, 'content-type':'application/json'},body:'{}'
 }),{});
 assert.equal(badRoute.status,404,'only the documented BFF routes are forwarded');
 const denied=await handler(new Request(origin+'/api/lab-auth/login',{
  method:'POST',headers:{origin:'https://untrusted.example','content-type':'application/json'},body:'{}'
 }),{});
 assert.equal(denied.status,403);
 let staticCalls=0;
 const assets={fetch:async request=>{staticCalls++;return new Response('static:'+new URL(request.url).pathname,{status:200});}};
 const staticResponse=await handler(new Request(origin+'/'),{ASSETS:assets});
 assert.equal(await staticResponse.text(),'static:/');
 const retired=['email-login.html','invite.html','staff-access.html','staff-catalog.html','staff-password-reset.html','sysadmin-preview.html'];
 for(const file of retired){
  const deniedPage=await handler(new Request(origin+'/'+file),{ASSETS:assets});
  assert.equal(deniedPage.status,404,file+' is denied before the packaged static asset can be served');
  assert.match(deniedPage.headers.get('cache-control'),/no-store/);
 }
 for(const alias of ['/EMAIL-LOGIN.HTML','/staff-access%2Ehtml','/staff-access%252Ehtml','/invite/']){
  const deniedPage=await handler(new Request(origin+alias),{ASSETS:assets});
  assert.equal(deniedPage.status,404,alias+' cannot bypass retired-route protection');
 }
 assert.equal(staticCalls,1,'retired pages never reach the static asset binding');
 const reset=await handler(new Request(origin+'/reset.html'),{ASSETS:assets});
 assert.equal(reset.status,200,'the standalone device-repair route remains available');
 assert.equal(await reset.text(),'static:/reset.html');
 console.log('lab-worker-bff: same-origin proxy, cookie forwarding, CORS allowlist, static fallback, retired-route denial and reset-page availability passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
