'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

(async()=>{
 const {w,go,dom,errors}=await boot('#/dash');
 try{
  w.LS.sync.stopLive();
  await go('#/revenue');
  const root=w.document.querySelector('#app');
  const tabs=Array.from(root.querySelectorAll('[data-finance-tab]'));
  assert.deepEqual(tabs.map(tab=>tab.dataset.financeTab),['training','combined','travel'],'training is the first finance dashboard');
  assert.equal(tabs[0].getAttribute('aria-pressed'),'true','training dashboard is selected by default');
  assert(root.querySelector('.training-analysis'),'the first view shows the training finance dashboard');
  assert(root.querySelector('.training-map-section'),'training detail content is present on the default view');
  tabs[1].click();
  assert(root.querySelector('[aria-label="Combined analysis"]'),'the combined dashboard remains available as the second view');
  assert.equal(errors.length,0,errors.join(' | '));
  console.log('revenue-dashboard-first: Training dashboard is first and selected by default; combined and travel views remain available');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
