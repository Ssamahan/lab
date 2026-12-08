'use strict';
const assert=require('node:assert/strict');
const {createFence}=require('../assets/js/core/legacy-sync-fence.js');
(async()=>{
 let release;const f=createFence(),gate=new Promise(r=>{release=r;}),events=[];
 const prior=f.run(async()=>{events.push('started');await gate;events.push('finished');return 7;});
 const drain=f.sealAndDrain({timeoutMs:1000});
 assert.deepEqual(f.status(),{sealed:true,active:1});
 await assert.rejects(f.run(()=>{throw Error('should not start');}),{code:'legacy_sync_fenced'});
 assert.throws(()=>f.reopen(),{code:'legacy_sync_fenced'});
 release();assert.equal(await prior,7);assert.deepEqual(await drain,{drained:true,remaining:0});assert.deepEqual(events,['started','finished']);
 await assert.rejects(f.run(()=>{}),{code:'legacy_sync_fenced'});f.reopen();assert.equal(await f.run(()=>42),42);
 let releaseLate;const late=f.run(()=>new Promise(r=>{releaseLate=r;}));const result=await f.sealAndDrain({timeoutMs:5});
 assert.deepEqual(result,{drained:false,remaining:1});assert(f.status().sealed);assert.throws(()=>f.reopen());releaseLate();await late;assert.deepEqual(await f.sealAndDrain(),{drained:true});
 f.reopen();await assert.rejects(f.run(()=>{throw Error('failed');}),/failed/);assert.equal(f.status().active,0);
 const settled=f.sealAndDrain();await assert.rejects(f.run(()=>{}),{code:'legacy_sync_fenced'});assert.deepEqual(await settled,{drained:true});
 console.log('legacy-sync-fence: synchronous admission, drain, timeout fail-closed, rejection and reopen passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
