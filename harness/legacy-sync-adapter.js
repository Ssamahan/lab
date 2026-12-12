'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const {createFence}=require('../assets/js/core/legacy-sync-fence.js');
const {install,ASYNC_ENTRIES,SYNC_ENTRIES}=require('../assets/js/core/legacy-sync-adapter.js');
(async()=>{
 const {dom,w}=await boot('#/dash',{authProvider:'local'});try{
  const sy=w.LS.sync,S=w.LS.store;sy.stopLive();
  /* This harness targets the retired legacy adapter; explicitly select it instead of
     the production BFF provider set by index.html. */
  w.LS.authAdapter.provider='local';
  let release,started;const called=new Promise(r=>{started=r;}),gate=new Promise(r=>{release=r;});let calls=0;
  w.fetch=async()=>{calls++;started();await gate;return {ok:true,status:200,json:async()=>[],text:async()=>''};};
  const fence=createFence(),adapter=install(sy,fence);
  S.commit(d=>{d.settings.fenceTest='offline work';});const pending=S.pendingChanges(),before=JSON.stringify(S.db());
  const pull=sy.pullBare();await called;assert.equal(adapter.status().active,1);
  const drain=adapter.sealAndDrain({timeoutMs:10});
  assert.equal(adapter.status().sealed,true);
  for(const name of ASYNC_ENTRIES)await assert.rejects(sy[name](),e=>e.code==='legacy_sync_fenced',name);
  for(const name of SYNC_ENTRIES)assert.throws(()=>sy[name](),e=>e.code==='legacy_sync_fenced',name);
  assert.equal(calls,1);assert.deepEqual(await drain,{drained:false,remaining:1,needsReconciliation:true});
  assert.equal(S.pendingChanges(),pending);assert.equal(JSON.stringify(S.db()),before);
  assert.throws(()=>adapter.uninstall(),/still running/);release();await pull;
  const settled=await adapter.sealAndDrain({timeoutMs:100});assert.equal(settled.drained,true);assert.equal(settled.needsReconciliation,true);
  assert.equal(S.pendingChanges(),pending);assert.equal(JSON.stringify(S.db()),before);
  adapter.uninstall();
  // A previously admitted legacy write can still finish and clear the queue
  // after sealing. The fence must require reconciliation even after it drains.
  S.clearPending();S.commit(d=>{d.settings.fenceWriteTest='local change';});
  let releaseWrite,writing;const writeStarted=new Promise(r=>{writing=r;}),writeGate=new Promise(r=>{releaseWrite=r;});
  w.fetch=async(url,opts)=>{
   if(opts&&opts.method==='POST'&&String(url).includes('/rest/v1/lab_registers')){writing();await writeGate;return {ok:true,status:200,json:async()=>[{revision:99}],text:async()=>''};}
   throw Error('Unexpected request in staged write test');
  };
  const writeFence=createFence(),writer=install(sy,writeFence),push=sy.push({allowPristine:true});await writeStarted;
  const writeDrain=writer.sealAndDrain({timeoutMs:1000});releaseWrite();await push;const writeResult=await writeDrain;
  assert.equal(writeResult.drained,true);assert.equal(writeResult.needsReconciliation,true);
  assert.equal(S.pendingChanges(),0,'test demonstrates legacy write acknowledges while fenced');
  assert.equal(S.settings().fenceWriteTest,'local change');writer.uninstall();
  const missing={...sy};delete missing.vaultMerge;const old=missing.sync;assert.throws(()=>install(missing,createFence()),/Missing sync entry/);assert.equal(missing.sync,old);
  console.log('legacy-sync-adapter: register/vault fenced; in-flight legacy write can acknowledge after sealing and requires reconciliation');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
