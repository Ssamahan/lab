'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const token='e30.'+Buffer.from(JSON.stringify({sub:'test-admin',aal:'aal2'})).toString('base64url')+'.test';
(async()=>{
 const {w,dom}=await boot('#/dash');try{
  const S=w.LS.store,SY=w.LS.sync;SY.stopLive();let writes=0;
  w.fetch=async()=>{throw Error('unexpected network');};
  w.LSAdminTransport={createMfaAdminTransport:()=>({read:async()=>({revision:20,data:JSON.parse(JSON.stringify(S.db()))}),write:async()=>{writes++;return 21;}})};
  S.clearPending();await SY.secureMfaAdminSync(token);
  S.commit(d=>{d.settings.preflightTest='unsaved';});const pending=S.pendingChanges();
  await assert.rejects(SY.secureMfaAdminSync(token),e=>e.code==='local_durability');
  assert.equal(writes,0);assert.equal(S.pendingChanges(),pending);assert.equal(S.settings().preflightTest,'unsaved');
  S.save(true);
  const other=JSON.parse(w.localStorage.getItem(S.STORAGE_KEY));other.settings.preflightTest='another tab';
  const otherRaw=JSON.stringify(other);w.localStorage.setItem(S.STORAGE_KEY,otherRaw);
  await assert.rejects(SY.secureMfaAdminSync(token),e=>e.code==='local_durability');
  assert.equal(writes,0);assert.equal(w.localStorage.getItem(S.STORAGE_KEY),otherRaw);assert.equal(S.pendingChanges(),pending);
  console.log('mfa-sync-preflight: unsaved and divergent device snapshots are not sent or overwritten');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
