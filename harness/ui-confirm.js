'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
 const {dom,w}=await boot('#/training');
 try{
  const d=w.document,confirm=w.LS.ui.confirm;
  async function open(){
   const result=confirm({title:'Confirm test',confirm:'Continue'});
   await wait(20);
   assert(d.querySelector('#layer [data-yes]'),'confirm action is mounted');
   return {result};
  }
  async function released(){
   await wait(200);
   assert.equal(d.querySelectorAll('#layer .modal-scrim').length,0,'confirm layer is removed');
   assert(!d.body.classList.contains('scroll-lock'),'body scroll lock is released');
   assert(!d.documentElement.classList.contains('scroll-lock'),'document scroll lock is released');
   assert.equal(d.body.style.overflow,'','page overflow is restored');
  }

  let result=(await open()).result;
  d.querySelector('#layer [data-yes]').click();
  assert.equal(await result,true,'affirmative click resolves true');
  await released();

  result=(await open()).result;
  d.querySelector('#layer [data-close]').click();
  assert.equal(await result,false,'cancel click resolves false');
  await released();

  result=(await open()).result;
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(await result,false,'Escape resolves false');
  await released();

  result=(await open()).result;
  w.LS.ui.closeAll();
  assert.equal(await result,false,'programmatic close resolves false');
  await released();

  let drawerDismiss;
  w.LS.ui.drawer({title:'Drawer dismissal test',body:'<p>Test drawer</p>',onMount:(panel,close)=>{drawerDismiss=close;}});
  await wait(20);
  assert(d.querySelector('#layer .drawer'),'drawer is mounted');
  assert(d.body.classList.contains('modal-open'),'drawer participates in the shared layer guard');
  drawerDismiss();
  await wait(220);
  assert.equal(d.querySelectorAll('#layer .drawer').length,0,'onMount dismissal removes the drawer');
  assert(!d.body.classList.contains('modal-open'),'drawer dismissal releases the layer guard');
  assert(!d.body.classList.contains('scroll-lock'),'drawer dismissal releases the page scroll lock');

  d.getElementById('userBtn').click();
  await wait(20);
  d.querySelector('#layer [data-logout]').click();
  await wait(20);
  d.querySelector('#layer [data-yes]').click();
  await wait(250);
  assert.equal(w.LS.auth.user,null,'confirming sign-out clears the local identity');
  assert.equal(d.getElementById('app').hidden,true,'sign-out hides the application');
  assert.equal(d.getElementById('auth').hidden,false,'sign-out returns to sign-in');
  await released();
  console.log('ui-confirm: affirmative actions, cancellation, Escape, programmatic dismissal and account sign-out all settle and release the modal');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
