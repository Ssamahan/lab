'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{boot}=require('./env');
(async()=>{
 const {w,dom}=await boot('#/dash');
 try{
  const d=w.document,landing=w.LS.landing,store=w.LS.store;
  const originalDb=store.db,originalSettings=store.settings;
  store.db=()=>{throw new Error('signed-out landing must not read the register');};
  store.settings=()=>{throw new Error('signed-out landing must not read settings');};
  landing.show();
  assert.equal(d.getElementById('landing').hidden,false,'static landing is visible');
  assert.equal(d.getElementById('app').hidden,true,'the console is hidden on the public landing');
  assert.equal(d.getElementById('landCentres'),null,'the landing has no dynamic referral directory');
  assert.equal(d.querySelectorAll('[data-land-staff],[data-land-centres],[data-land-tests]').length,0,
    'the landing has no data-derived register counters');
  assert.equal(d.getElementById('landEnter'),null,'anonymous register entry is retired');
  assert(d.getElementById('landSignIn'),'the static page keeps an explicit sign-in action');
  store.db=originalDb;store.settings=originalSettings;

  const bootSource=fs.readFileSync(path.join(__dirname,'../assets/js/core/boot.js'),'utf8');
  assert.match(bootSource,/},6000\);/,'boot recovery deadline is six seconds');
  d.getElementById('boot')?.remove();
  const bootPanel=d.createElement('div');bootPanel.id='boot';d.body.appendChild(bootPanel);
  for(const id of ['landing','auth','app']){const el=d.getElementById(id);if(el)el.hidden=true;}
  w.__lsRecover('test delay');
  assert.match(bootPanel.textContent,/trouble opening your workspace/i,'boot timeout has a friendly message');
  assert.match(bootPanel.textContent,/saved records are still on this device/i,'boot recovery reassures users data is preserved');
  assert.equal(bootPanel.querySelector('button')?.textContent,'Try again','boot recovery offers retry');
  console.log('landing-loading: public landing reads no register/settings data; boot timeout keeps its friendly recovery state');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
