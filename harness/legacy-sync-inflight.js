'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
 const {w,dom}=await boot('#/dash');try{
  const S=w.LS.store,SY=w.LS.sync;SY.stopLive();let started,release,requestBody;
  const running=new Promise(r=>{started=r;}),gate=new Promise(r=>{release=r;});
  w.fetch=async(url,opts)=>{if(!String(url).includes('/rest/v1/lab_registers')||opts.method!=='POST')throw Error('unexpected request');requestBody=JSON.parse(opts.body);started();await gate;return {ok:true,status:200,json:async()=>[{revision:42}],text:async()=>''};};
  S.clearPending();S.commit(d=>{d.settings.testInflight='first';});assert.equal(S.pendingChanges(),1);
  const sending=SY.push({allowPristine:true});await running;
  // Simulate acknowledgement/reset plus a new local edit leaving the same count.
  S.clearPending();S.commit(d=>{d.settings.testInflight='second';});assert.equal(S.pendingChanges(),1);
  release();await sending;
  assert.equal(requestBody[0].data.settings.testInflight,'first');assert.equal(S.settings().testInflight,'second');assert.equal(S.pendingChanges(),1);
  console.log('legacy-sync-inflight: matching counts cannot acknowledge an altered local document');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
