'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {w,dom}=await boot('#/dash');try{
 const landing=w.LS.landing,S=w.LS.store,d=w.document;w.LS.auth.user=null;
 const prev=S.settings().phone,prevMail=S.settings().email;S.settings().phone='';S.settings().email='  ';
 landing.show();assert.equal(d.querySelector('[data-land-phone-row]').hidden,true);assert.equal(d.querySelector('[data-land-email-row]').hidden,true);
 S.settings().phone='0123';S.settings().email='lab@example.test';landing.show();assert.equal(d.querySelector('[data-land-phone-row]').hidden,false);assert.equal(d.querySelector('[data-land-phone]').textContent,'0123');assert.equal(d.querySelector('[data-land-email]').textContent,'lab@example.test');
 S.settings().phone=prev;S.settings().email=prevMail;
 assert.equal(d.querySelector('#landEnter').textContent.includes('visitor'),true);d.querySelector('#landSignIn').click();assert.equal(d.querySelector('#auth').hidden,false);assert.equal(d.querySelector('#landing').hidden,true);
 console.log('landing-entry: sign-in works; visitor entry remains; unconfigured contacts are hidden');
 }finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
