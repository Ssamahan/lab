'use strict';
const assert=require('node:assert/strict'),{createMfaGateway}=require('../scripts/staff-invite-mfa-gateway.cjs'),{invite}=require('../scripts/staff-invitations.cjs');
const actor='11111111-1111-4111-8111-111111111111',target='22222222-2222-4222-8222-222222222222';
(async()=>{
 let calls=[],allow=false,role='Admin',anonymous=false,fail=false;
 async function transport(url,opts){calls.push({url,opts});
  if(url.endsWith('/auth/v1/user'))return new Response(JSON.stringify({id:actor,email:'admin@example.org',is_anonymous:anonymous}),{status:200});
  if(url.endsWith('/rpc/lab_require_mfa_admin')){if(fail)throw Error('network');return new Response(JSON.stringify(allow),{status:allow?200:403});}
  if(url.includes('/rest/v1/lab_access_members?'))return new Response(JSON.stringify([{role}]),{status:200});
  if(url.includes('/auth/v1/invite?'))return new Response(JSON.stringify({id:target}),{status:200});
  if(url.endsWith('/rest/v1/lab_access_members'))return new Response(JSON.stringify([{user_id:target}]),{status:201});
  throw Error('unexpected');
 }
 const g=createMfaGateway({url:'https://example.supabase.co',publicKey:'public',serviceKey:'secret',redirect:'https://site.example/invite.html',fetch:transport});
 const send=()=>invite({token:'user-token',email:'person@example.org',role:'Viewer'},g);
 assert.equal((await send()).code,'unauthorized');assert(!calls.some(x=>x.url.includes('/auth/v1/invite')));
 assert.equal(calls[1].opts.headers.Authorization,'Bearer user-token');assert.equal(calls[1].opts.headers.apikey,'public');
 calls=[];fail=true;assert.equal((await send()).code,'unauthorized');assert(!calls.some(x=>x.url.includes('/auth/v1/invite')));
 calls=[];fail=false;allow=true;role='Viewer';assert.equal((await send()).code,'forbidden');assert(!calls.some(x=>x.url.includes('/auth/v1/invite')));
 calls=[];role='Admin';anonymous=true;assert.equal((await send()).code,'unauthorized');assert.equal(calls.length,1);
 calls=[];anonymous=false;assert.equal((await send()).code,'sent');assert.equal(calls.length,5);assert.equal(calls[2].opts.headers.Authorization,'Bearer secret');
 console.log('staff-invite-mfa213: server AAL2 gate fails closed before privileged invitation actions');
})().catch(e=>{console.error(e);process.exitCode=1;});
