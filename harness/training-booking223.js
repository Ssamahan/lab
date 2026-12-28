'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
 const {w,dom,go}=await boot('#/training');
 try{
  const S=w.LS.store,U=w.LSU,doc=w.document;
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  const ids=['s5','szy5ldejuej','sik67mpn5sy'];
  S.db().staff=[
   {id:ids[0],name:'Patrick Test',status:'active',role:'Technologist',joinDate:'2020-01-01'},
   {id:ids[1],name:'Bernadette Test',status:'active',role:'Technologist',joinDate:'2020-01-02'},
   {id:ids[2],name:'Claudine Test',status:'active',role:'Technologist',joinDate:'2020-01-03'}
  ];
  U.todayISO=()=>'2026-11-20';
  const planned={id:'planned-booking-223',title:'Later planned session',location:'Kigali',start:'2026-11-30',end:'2026-12-02',status:'scheduled',attendees:[ids[0]],labTraining:true,audience:'managerAndStaff',fifoTurnProcessed:false};
  const rolePlanned={id:'role-booking-223',title:'Post-specific session',location:'Kigali',start:'2026-12-05',end:'2026-12-07',status:'scheduled',attendees:[ids[0]],labTraining:true,audience:'manager'};
  S.db().trainings=[planned,rolePlanned];
  const order=()=>w.LS.modules.training.fifoData().map(row=>row.s.id);
  const baseline=order();
  assert.deepEqual(baseline,ids,'the starting queue uses the confirmed order');
  await go('#/training');
  let attendeeRow=[...doc.querySelectorAll('.fifo-flow .list-row')].find(row=>row.textContent.includes('Patrick Test'));
  assert(attendeeRow,'the booked attendee is visible');
  assert(attendeeRow.textContent.includes('booked'),'the future booking remains visible');
  assert(attendeeRow.querySelector('.pill[title*="until the attendance day"]'),'the row explains that a planned booking holds position until attendance day');
  assert.deepEqual(order(),baseline,'a future booking keeps its attendee in the current FIFO position');

  U.todayISO=()=>planned.start;
  await go('#/training');
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'the attendee moves to the back when the attendance day is reached');
  U.todayISO=()=>planned.end;
  await go('#/training');
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'the attendee keeps their place at the back through the session');
  U.todayISO=()=>w.LSU.addDays(planned.end,1);
  await go('#/training');
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'the attendee remains at the back after the scheduled session is completed');
  assert.equal(planned.fifoTurnProcessed,true,'the completed mixed-audience booking is reconciled once');
  const auditsBeforeEarlierTurn=S.db().audit.filter(entry=>entry.action==='training.fifo-reassign').length;

  U.todayISO=()=>'2026-11-20';
  await go('#/training');
  doc.querySelector('[data-schedule]').click();await wait(20);
  const modal=doc.querySelector('.modal-scrim:last-child');assert(modal,'training entry form opens');
  modal.querySelector('#trTitle').value='Earlier qualifying training';
  modal.querySelector('#trLoc').value='Kigali';
  modal.querySelector('#trStart').value='2026-11-16';
  modal.querySelector('#trEnd').value='2026-11-18';
  modal.querySelector('#trStatus').value='scheduled';
  modal.querySelector('[data-att][value="'+ids[0]+'"]').checked=true;
  modal.querySelector('[data-save]').click();await wait(100);
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'an earlier completed turn advances the next person while the later booking is still in the future');
  assert.deepEqual(planned.attendees,[ids[1]],'the next person automatically takes over the later FIFO booking');
  assert.deepEqual(rolePlanned.attendees,[ids[0]],'post-specific bookings are not shifted by FIFO turns');
  assert.equal(S.db().trainings.find(t=>t.title==='Earlier qualifying training').fifoTurnProcessed,true,'the completed turn is marked after one reconciliation');
  const auditsAfterShift=S.db().audit.filter(entry=>entry.action==='training.fifo-reassign').length;
  assert.equal(auditsAfterShift,auditsBeforeEarlierTurn+1,'the attendee change is recorded in the audit trail');
  await go('#/training');
  assert.equal(S.db().audit.filter(entry=>entry.action==='training.fifo-reassign').length,auditsAfterShift,'redrawing the flow does not shift the booking again');
  console.log('training-booking223: future bookings hold position until attendance day; cumulative turns move attendees back and shift later bookings once');
 }finally{
  dom.window.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
