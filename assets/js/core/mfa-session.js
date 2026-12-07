/* Staged in-memory AAL2 session for the future server-backed console.
   No local session or register access is created by this module. */
(function(root){
'use strict';
function createSession(config){
 let endpoint;
 try{endpoint=new URL(config.endpoint);}catch(_){throw new Error('Invalid session configuration');}
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||!config.key||typeof config.fetch!=='function'||!config.email)throw new Error('Invalid session configuration');
 const base=endpoint.origin,email=String(config.email).toLowerCase(),now=config.now||(()=>Date.now());
 let access='',refresh='',expires=0,generation=0,refreshing=null;
 const error=code=>Object.assign(new Error(code),{code});
 function clear(){generation++;access='';refresh='';expires=0;refreshing=null;}
 async function call(path,body,token){
  let res;
  try{res=await config.fetch(base+path,{method:body===undefined?'GET':'POST',headers:Object.assign({apikey:config.key,'Content-Type':'application/json'},token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',credentials:'omit',redirect:'error'});}catch(_){throw error('network');}
  if(!res.ok)throw error(res.status===401||res.status===403?'denied':'request_failed');
  try{return await res.json();}catch(_){throw error('invalid_response');}
 }
 async function validate(candidate,g){
  if(!candidate||typeof candidate.access_token!=='string'||!candidate.access_token||typeof candidate.refresh_token!=='string'||!candidate.refresh_token||!Number.isFinite(candidate.expires_in)||candidate.expires_in<=0)throw error('invalid_session');
  const validUntil=now()+candidate.expires_in*1000;
  const user=await call('/auth/v1/user',undefined,candidate.access_token);
  if(g!==generation)throw error('cancelled');
  if(!user||user.is_anonymous!==false||!user.email_confirmed_at||String(user.email||'').toLowerCase()!==email)throw error('denied');
  const allowed=await call('/rest/v1/rpc/lab_require_mfa_admin',{},candidate.access_token);
  if(g!==generation)throw error('cancelled');
  if(allowed!==true)throw error('denied');
  if(now()>=validUntil)throw error('invalid_session');
  access=candidate.access_token;refresh=candidate.refresh_token;expires=validUntil;
 }
 return {
  async adopt(candidate){clear();const g=generation;try{await validate(candidate,g);}catch(e){if(g===generation)clear();throw e;}},
  async token(){
   if(!access||!refresh)throw error('signed_out');
   if(now()<expires-60000){
    // Role and MFA assurance can be revoked while a token remains valid. Before
    // exposing it to a client operation, recheck the current server-side gate.
    const g=generation,current=access;
    try{
     const permitted=await call('/rest/v1/rpc/lab_require_mfa_admin',{},current);
     if(g!==generation||current!==access)throw error('cancelled');
     if(permitted!==true)throw error('denied');
     return current;
    }catch(e){if(g===generation)clear();throw e;}
   }
   if(refreshing)return refreshing;
   const g=generation,previous=refresh;
   const operation=(async()=>{try{const next=await call('/auth/v1/token?grant_type=refresh_token',{refresh_token:previous});if(g!==generation)throw error('cancelled');await validate(next,g);return access;}catch(e){if(g===generation)clear();throw e;}})();
   refreshing=operation;
   try{return await operation;}finally{if(refreshing===operation)refreshing=null;}
  },
  async signOut(){const old=access;clear();if(old)try{await call('/auth/v1/logout',{},old);}catch(_){}},
  clear
 };
}
if(typeof module==='object'&&module.exports)module.exports={createSession};else root.LSMfaSession={createSession};
})(typeof window==='undefined'?globalThis:window);
