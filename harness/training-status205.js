'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {w,dom}=await boot('#/training');try{
  const doc=w.document,S=w.LS.store,U=w.LSU;w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  doc.querySelector('[data-schedule]').click();await wait(20);let modal=doc.querySelector('.modal-scrim:last-child');assert(modal);assert.equal(modal.querySelector('#trStatus').value,'scheduled');
  modal.querySelector('#trTitle').value='Status test future';modal.querySelector('#trStart').value=U.addDays(U.todayISO(),7);modal.querySelector('#trEnd').value=U.addDays(U.todayISO(),9);modal.querySelector('[data-att]').checked=true;
  modal.querySelector('[data-save]').click();await wait(80);const rec=S.db().trainings.find(t=>t.title==='Status test future');assert(rec);assert.equal(rec.status,'scheduled');assert.equal(rec.completionDate,null);assert(!doc.body.classList.contains('scroll-lock'));
  doc.querySelector('[data-tr-tab="registry"]').click();await wait(30);let row=doc.querySelector('[data-tr="'+rec.id+'"]');assert(row.textContent.includes('Scheduled'));row.querySelector('[data-edit-tr]').click();await wait(20);modal=doc.querySelector('.modal-scrim:last-child');assert.equal(modal.querySelector('#trStatus').value,'scheduled');modal.querySelector('#trStatus').value='completed';modal.querySelector('[data-save]').click();await wait(30);assert.equal(rec.status,'scheduled');assert(doc.querySelector('#trStatus'));modal.querySelector('#trStatus').value='cancelled';modal.querySelector('[data-save]').click();await wait(80);assert.equal(S.db().trainings.find(t=>t.id===rec.id).status,'cancelled');
  doc.querySelector('[data-schedule]').click();await wait(20);modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('#trTitle').value='Scheduled past test';modal.querySelector('#trHold').checked=true;modal.querySelector('#trStart').value=U.addDays(U.todayISO(),-8);modal.querySelector('#trEnd').value=U.addDays(U.todayISO(),-6);modal.querySelector('[data-save]').click();await wait(80);
  const past=S.db().trainings.find(t=>t.title==='Scheduled past test');assert.equal(past.status,'scheduled');doc.querySelector('[data-tr-tab="history"]').click();await wait(30);assert(!doc.querySelector('#trBody').textContent.includes('Scheduled past test'));
  doc.querySelector('[data-tr-tab="registry"]').click();await wait(30);row=doc.querySelector('[data-tr="'+past.id+'"]');row.querySelector('[data-edit-tr]').click();await wait(20);modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('#trStatus').value='completed';modal.querySelector('[data-save]').click();await wait(70);assert.equal(S.db().trainings.find(t=>t.id===past.id).status,'completed');doc.querySelector('[data-tr-tab="history"]').click();await wait(30);assert(doc.querySelector('#trBody').textContent.includes('Scheduled past test'));
  console.log('training-status205: scheduled creation, future completion guard, cancellation, explicit completion and scroll unlock passed');
 }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
