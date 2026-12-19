'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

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
  const planned={id:'planned-booking-223',title:'Later planned session',location:'Kigali',start:'2026-11-30',end:'2026-12-02',status:'scheduled',attendees:[ids[0]],labTraining:true};
  S.db().trainings=[planned];
  const order=()=>w.LS.modules.training.fifoData().map(row=>row.s.id);
  const baseline=order();
  assert.deepEqual(baseline,ids,'the starting queue uses the confirmed order');
  await go('#/training');
  let attendeeRow=[...doc.querySelectorAll('.fifo-flow .list-row')].find(row=>row.textContent.includes('Patrick Test'));
  assert(attendeeRow,'the booked attendee is visible');
  assert(attendeeRow.textContent.includes('booked'),'the future booking remains visible');
  assert(attendeeRow.querySelector('.pill[title*="Keeps this queue position"]'),'the row explains that the future booking does not consume the turn early');
  assert.deepEqual(order(),baseline,'a future booking keeps its attendee in the current FIFO position');

  U.todayISO=()=>planned.start;
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'the attendee moves to the back when the planned start date arrives');

  U.todayISO=()=>'2026-11-20';
  S.db().trainings.unshift({id:'earlier-attendance-223',title:'Earlier qualifying training',location:'Kigali',start:'2026-11-16',end:'2026-11-18',status:'completed',attendees:[ids[0]],labTraining:true});
  assert.deepEqual(order(),[ids[1],ids[2],ids[0]],'an earlier completed turn advances the next person while the later booking is still in the future');
  console.log('training-booking223: future bookings hold FIFO position until start; active and completed turns reorder correctly');
 }finally{
  dom.window.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
