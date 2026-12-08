'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const token='e30.'+Buffer.from(JSON.stringify({sub:'synthetic-admin',aal:'aal2'})).toString('base64url')+'.test';
(async()=>{
 const {w,dom}=await boot('#/dash'),S=w.LS.store,SY=w.LS.sync;SY.stopLive();w.fetch=async()=>{throw Error('unexpected network');};let sent,mode='committed',readCount=0,localDuringRead=false;
 try{
  let remote={revision:40,data:JSON.parse(JSON.stringify(S.db()))};
  w.LSAdminTransport={createMfaAdminTransport:()=>({
   read:async()=>{readCount++;if(localDuringRead)S.commit(d=>{d.settings.localAfter='keep';});if(mode==='offline')throw Error('offline');return remote;},
   write:async(_token,revision,data)=>{sent=JSON.parse(JSON.stringify(data));if(mode==='committed'){remote={revision:revision+1,data:sent};}else if(mode==='different'){remote={revision:revision+1,data:{...sent,other:'different'}};}else if(mode==='unchanged'){remote={revision,data:sent};}const e=Error('unknown_write');e.code='unknown_write';throw e;}
  })};
  S.clearPending();let r=await SY.secureMfaAdminSync(token);assert.equal(r.action,'read');
  S.commit(d=>{d.settings.syncTest='first';});S.save(true);r=await SY.secureMfaAdminSync(token);assert.equal(r.verifiedAfterTimeout,true);assert.equal(r.revision,41);assert.equal(S.pendingChanges(),0);assert.equal(SY.state().mfaSecureBaseRevision.revision,41);
  S.commit(d=>{d.settings.syncTest='second';});S.save(true);mode='different';let pending=S.pendingChanges();await assert.rejects(()=>SY.secureMfaAdminSync(token),e=>e.code==='unknown_write');assert.equal(S.pendingChanges(),pending);assert.equal(SY.state().mfaSecureBaseRevision.revision,41);
  mode='unchanged';await assert.rejects(()=>SY.secureMfaAdminSync(token),e=>e.code==='unknown_write');assert.equal(S.pendingChanges(),pending);
  mode='offline';await assert.rejects(()=>SY.secureMfaAdminSync(token),e=>e.code==='unknown_write');assert.equal(S.pendingChanges(),pending);
  mode='committed';localDuringRead=true;r=await SY.secureMfaAdminSync(token);assert.equal(r.verifiedAfterTimeout,true);assert(S.pendingChanges()>pending);assert.equal(S.settings().localAfter,'keep');assert.equal(SY.state().mfaSecureBaseRevision.revision,42);
  assert(readCount>=5);console.log('mfa-ambiguous-write: exact protected read confirms lost response; conflicts, offline and in-flight edits preserve the queue');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
