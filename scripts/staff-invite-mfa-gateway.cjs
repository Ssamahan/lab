'use strict';
// Staged adapter only: the currently deployed invitation endpoint does NOT use it.
// Authentication, token expiry, AAL and membership are verified by Supabase on
// every call to the database helper; decoded or client-supplied claims are not trusted.
const {createGateway}=require('./staff-invite-gateway.cjs');
function createMfaGateway(config){
 const gateway=createGateway(config),base=new URL(config.url).origin,send=config.fetch;
 const verify=gateway.verify.bind(gateway);
 gateway.verify=async token=>{
  const actor=await verify(token);
  if(!actor||actor.anonymous)return null;
  const response=await send(base+'/rest/v1/rpc/lab_require_mfa_admin',{
   method:'POST',headers:{apikey:config.publicKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:'{}',cache:'no-store',redirect:'error'
  });
  if(!response.ok||await response.json()!==true)return null;
  return actor;
 };
 return gateway;
}
module.exports={createMfaGateway};
