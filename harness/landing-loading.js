'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{boot}=require('./env');
(async()=>{
 const {w,dom}=await boot('#/dash');
 try{
  const d=w.document,landing=w.LS.landing,box=d.getElementById('landCentres'),store=w.LS.store;
  const originalDb=store.db;
  const skeletonHtml='<span class="land-skeleton" aria-hidden="true"></span><span class="sr-only" role="status">Loading referral network</span>';
  box.innerHTML=skeletonHtml;box.dataset.loading='true';
  store.db=()=>{throw new Error('local register unavailable')};
  const timers=[],nativeTimeout=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms,...args)=>{if(ms===6000){timers.push(fn);return timers.length;}return nativeTimeout(fn,ms,...args)};
  landing.watchReferralNetwork();
  assert.match(box.innerHTML,/land-skeleton/,'skeleton remains while the store is unavailable');
  assert.equal(timers.length,1,'network timeout is scheduled at six seconds');
  timers[0]();
  assert.match(box.textContent,/couldn’t load the referral network/i,'friendly error replaces the skeleton');
  const retry=box.querySelector('button');assert(retry,'retry action is available');
  store.db=originalDb;retry.click();
  assert.equal(box.dataset.loading,'false','successful retry resolves the loading state');
  assert(!box.querySelector('.land-skeleton'),'successful retry removes skeletons');

  const bootSource=fs.readFileSync(path.join(__dirname,'../assets/js/core/boot.js'),'utf8');
  assert.match(bootSource,/},6000\);/,'boot recovery deadline is six seconds');
  d.getElementById('boot')?.remove();
  const bootPanel=d.createElement('div');bootPanel.id='boot';d.body.appendChild(bootPanel);
  for(const id of ['landing','auth','app']){const el=d.getElementById(id);if(el)el.hidden=true;}
  w.__lsRecover('test delay');
  assert.match(bootPanel.textContent,/trouble opening your workspace/i,'boot timeout has a friendly message');
  assert.match(bootPanel.textContent,/saved records are still on this device/i,'boot recovery reassures users data is preserved');
  assert.equal(bootPanel.querySelector('button')?.textContent,'Try again','boot recovery offers retry');
  console.log('landing-loading: skeleton, six-second retry/error, successful recovery, and boot timeout text are verified');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
