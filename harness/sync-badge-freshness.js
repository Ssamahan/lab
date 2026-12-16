'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const isoAgo=ms=>new Date(Date.now()-ms).toISOString();
(async()=>{
 const {w,dom}=await boot('#/dash');
 try{
  const SY=w.LS.sync,S=w.LS.store,doc=w.document;
  SY.stopLive();S.clearPending();
  SY.setState({running:false,asking:false,lastError:null,failCount:0,gaveUp:false,nextTryAt:null,
   lastCheckAt:isoAgo(4*60*60*1000),lastPushAt:isoAgo(4*60*60*1000),lastPullAt:isoAgo(4*60*60*1000)});
  let badge=SY.badge();
  assert.equal(badge.tone,'pending');assert.match(badge.label,/Not checking/);
  let label=doc.querySelector('[data-cc-sync-label]');
  assert(label&&/Not checking/.test(label.textContent),'Command Center warns when the last exchange is stale');

  SY.setState({lastCheckAt:isoAgo(1000)});
  badge=SY.badge();
  assert.equal(badge.tone,'synced');assert.match(badge.label,/Up to date · checked/);
  assert.match(label.textContent,/Up to date · checked/,'a recent check is labelled with its freshness');

  SY.configured=()=>false;
  badge=SY.badge();
  assert.equal(badge.tone,'local');assert.notEqual(badge.label,'Synced');
  console.log('sync-badge-freshness: stale, current and local-only status labels are truthful');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
