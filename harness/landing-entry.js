'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
 const {w,dom}=await boot('#/dash');try{
  const landing=w.LS.landing,S=w.LS.store,d=w.document,A=w.LS.auth;
  A.user=null;
  S.settings().phone='0123';S.settings().email='lab@example.test';
  landing.show();
  assert.equal(d.querySelector('[data-land-phone-row]'),null,'landing has no settings-backed phone row');
  assert.equal(d.querySelector('[data-land-email-row]'),null,'landing has no settings-backed email row');
  assert.equal(d.querySelectorAll('[data-land-staff],[data-land-centres],[data-land-tests]').length,0,'landing contains no data-derived counters');
  assert.equal(d.querySelector('#landEnter'),null,'anonymous register entry is removed');
  const guestAttempt=landing.enterAsVisitor();
  assert.equal(typeof guestAttempt.then,'function','the old guest entry target resolves with a denial');
  await guestAttempt;
  assert.equal(A.user,null,'the guest entry does not create an authenticated identity');
  assert.equal(d.querySelector('#app').hidden,true,'the register is hidden after a guest-entry attempt');
  assert.equal(d.querySelector('#auth').hidden,true,'a guest-entry attempt does not open the sign-in form');
  assert.equal(d.querySelector('#landing').hidden,false,'a guest-entry attempt stays on the static landing');
  d.querySelector('#authBack').click();
  assert.equal(d.querySelector('#landing').hidden,false,'the landing remains visible after a back action');
  d.querySelector('#landSignIn').click();
  assert.equal(d.querySelector('#auth').hidden,false,'the explicit Sign in action opens the form');
  assert.equal(d.querySelector('#landing').hidden,true,'the landing is hidden behind sign-in');
  console.log('landing-entry: sign-in works; the public shell reads no device settings or register counters; guest entry fails closed');
 }finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
