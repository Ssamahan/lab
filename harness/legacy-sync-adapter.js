'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const {createFence}=require('../assets/js/core/legacy-sync-fence.js');
const {install,ASYNC_ENTRIES,SYNC_ENTRIES}=require('../assets/js/core/legacy-sync-adapter.js');
(async()=>{
 const {dom,w}=await boot('#/dash');try{
  const sy=w.LS.sync,S=w.LS.store;sy.stopLive();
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
  const missing={...sy};delete missing.vaultMerge;const old=missing.sync;assert.throws(()=>install(missing,createFence()),/Missing sync entry/);assert.equal(missing.sync,old);
  console.log('legacy-sync-adapter: real sync register/vault entry points fenced, in-flight read drained, local queue preserved');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
