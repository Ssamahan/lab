'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const token='e30.'+Buffer.from(JSON.stringify({sub:'synthetic-admin',aal:'aal2'})).toString('base64url')+'.test';
async function scenario(blockKey,silent){
 const {w,dom}=await boot('#/dash');try{
  const S=w.LS.store,SY=w.LS.sync;SY.stopLive();w.fetch=async()=>{throw Error('unexpected network');};
  let remote={revision:8,data:JSON.parse(JSON.stringify(S.db()))},writes=0;
  w.LSAdminTransport={createMfaAdminTransport:()=>({read:async()=>remote,write:async(_token,base,data)=>{writes++;assert.equal(base,8);remote={revision:9,data};return 9;}})};
  S.clearPending();assert.equal((await SY.secureMfaAdminSync(token)).action,'read');
  S.commit(d=>{d.settings.testDurability='local work';});S.save(true);const pending=S.pendingChanges(),snapshot=JSON.stringify(S.db());
  const proto=Object.getPrototypeOf(w.localStorage),real=proto.setItem,read=proto.getItem;
  proto.setItem=function(key,value){if(key===blockKey){if(silent)return;throw Error('storage full');}return real.call(this,key,value);};
  proto.getItem=function(key){if(key===blockKey&&blockKey==='labSystems.v1')return null;return read.call(this,key);};
  try{await assert.rejects(SY.secureMfaAdminSync(token),e=>e.code==='local_durability');}finally{proto.setItem=real;proto.getItem=read;}
  assert.equal(writes,blockKey==='labSystems.v1'?0:1);assert.equal(S.pendingChanges(),pending);assert.equal(JSON.stringify(S.db()),snapshot);assert.equal(SY.state().mfaSecureBaseRevision.revision,8);
  // A missing device snapshot is rejected before sending; state failures may occur after a commit.
  assert.equal(remote.revision,blockKey==='labSystems.v1'?8:9);assert.equal(S.settings().testDurability,'local work');
 }finally{dom.window.close();}
}
(async()=>{
 await scenario('labSystems.syncState.v1',false);
 await scenario('labSystems.syncState.v1',true);
 await scenario('labSystems.v1',false);
 console.log('mfa-sync-durability: failed state writes or unverifiable device snapshots retain queued work after a confirmed remote write');
})().catch(e=>{console.error(e);process.exitCode=1;});
