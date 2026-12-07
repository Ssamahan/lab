'use strict';
const assert=require('node:assert/strict');const {createSession}=require('../assets/js/core/mfa-session');
(async()=>{
 let now=0,allow=true,identity=true,refreshes=0,delayed=null,hold=false;
 const response=(data,ok=true,status=200)=>({ok,status,json:async()=>data});
 const fetch=async(url,opts)=>{
  if(url.endsWith('/auth/v1/user'))return response({email:identity?'owner@example.test':'other@example.test',email_confirmed_at:'now',is_anonymous:false});
  if(url.endsWith('/rest/v1/rpc/lab_require_mfa_admin'))return allow?response(true):response({},false,403);
  if(url.includes('grant_type=refresh_token')){refreshes++;if(hold)await new Promise(r=>delayed=r);return response({access_token:'renewed',refresh_token:'rotated',expires_in:300});}
  if(url.endsWith('/auth/v1/logout'))return response({});throw Error('unexpected');
 };
 const create=()=>createSession({endpoint:'https://example.test',key:'public-key',email:'owner@example.test',fetch,now:()=>now});
 const session=create(),candidate={access_token:'aal2',refresh_token:'refresh',expires_in:120};
 await session.adopt(candidate);assert.equal(await session.token(),'aal2');
 // An Admin role revoked while the access token is still valid must stop the
 // next protected operation, not wait for a token refresh.
 allow=false;await assert.rejects(session.token(),e=>e.code==='denied');await assert.rejects(session.token(),e=>e.code==='signed_out');allow=true;await session.adopt(candidate);now=70000;
 assert.deepEqual(await Promise.all([session.token(),session.token()]),['renewed','renewed']);assert.equal(refreshes,1);
 now=400000;allow=false;await assert.rejects(session.token(),e=>e.code==='denied');await assert.rejects(session.token(),e=>e.code==='signed_out');
 allow=true;identity=false;await assert.rejects(session.adopt(candidate),e=>e.code==='denied');identity=true;
 await session.adopt(candidate);now+=70000;hold=true;const pending=session.token();while(!delayed)await new Promise(r=>setImmediate(r));await session.signOut();delayed();await assert.rejects(pending,e=>e.code==='cancelled');await assert.rejects(session.token(),e=>e.code==='signed_out');
 assert.throws(()=>createSession({endpoint:'http://example.test',key:'x',email:'a',fetch}),/Invalid/);
 console.log('mfa-session220: server AAL2 checks, refresh rotation, concurrent refresh, revocation and sign-out races passed');
})().catch(e=>{console.error(e);process.exit(1)});
