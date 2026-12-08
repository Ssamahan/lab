'use strict';
const assert=require('node:assert/strict'),{createMarker,beginTransition,KEY}=require('../assets/js/core/cutover-marker.js'),{createFence}=require('../assets/js/core/legacy-sync-fence.js');
function storage(){const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v))};}
(async()=>{
 const s=storage(),fence=createFence(),adapter={status:()=>fence.status(),sealAndDrain:o=>fence.sealAndDrain(o)},marker=createMarker(s,()=>1234);
 let finish;const running=fence.run(()=>new Promise(r=>{finish=r;}));
 const transition=beginTransition(adapter,marker,{pending:7,revision:12},{timeoutMs:1000});
 assert.equal(fence.status().sealed,true);const persisted=JSON.parse(s.getItem(KEY));assert.deepEqual(persisted,{version:1,phase:'review_required',pending:7,active:1,revision:12,startedAt:1234});
 assert.deepEqual(createMarker(s).read(),persisted,'marker survives a new page instance');assert.throws(()=>createMarker(s).begin({pending:0,active:0,revision:null}),{code:'marker_exists'});
 await assert.rejects(fence.run(()=>{}),{code:'legacy_sync_fenced'});finish();await running;const result=await transition;assert(result.drain.drained);assert(result.needsReview);
 assert(!s.getItem(KEY).includes('password'));assert(!s.getItem(KEY).includes('records'));
 s.setItem(KEY,'broken');assert.throws(()=>createMarker(s).read(),{code:'marker_invalid'});
 const blocked={getItem(){return null;},setItem(){throw Error('quota');}},f2=createFence(),a2={status:()=>f2.status(),sealAndDrain:o=>f2.sealAndDrain(o)};
 await assert.rejects(beginTransition(a2,createMarker(blocked),{pending:2,revision:null}),{code:'marker_unavailable'});assert.equal(f2.status().sealed,true);
 const silent={getItem(){return null;},setItem(){}};assert.throws(()=>createMarker(silent).begin({pending:0,active:0,revision:null}),{code:'marker_unavailable'});
 const inaccessible={getItem(){throw Error('denied');},setItem(){}};assert.throws(()=>createMarker(inaccessible).read(),{code:'marker_unavailable'});
 assert.throws(()=>createMarker(storage()).begin({pending:-1,active:0,revision:null}),{code:'invalid_evidence'});
 console.log('cutover-marker: verified durable review flag, in-flight evidence, reload, corruption and storage failure fail closed');
})().catch(e=>{console.error(e);process.exitCode=1;});
