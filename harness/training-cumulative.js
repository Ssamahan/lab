'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

(async()=>{
 const {w,dom,go}=await boot('#/training');
 try{
  const S=w.LS.store,U=w.LSU,doc=w.document;
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  const ids={tech:'s5',tech2:'szy5ldejuej',tech3:'sik67mpn5sy',data:'data-manager-cumulative'};
  const today='2026-11-20';
  S.db().staff=[
   {id:ids.tech,name:'Tech One',status:'active',role:'Lab Technician',joinDate:'2020-01-01'},
   {id:ids.tech2,name:'Tech Two',status:'active',role:'Laboratory Technologist',joinDate:'2020-01-02'},
   {id:ids.tech3,name:'Tech Three',status:'active',role:'Technologist',joinDate:'2020-01-03'},
   {id:ids.data,name:'Data Manager',status:'active',role:'Data Manager',joinDate:'2020-01-04'}
  ];
  S.db().trainings=[];U.todayISO=()=>today;
  const order=()=>w.LS.modules.training.fifoData().map(row=>row.s.id);
  const row=id=>w.LS.modules.training.fifoData().find(item=>item.s.id===id);
  const baseline=[ids.tech,ids.tech2,ids.tech3,ids.data];
  const record=(id,title,start,end,attendees,extra={})=>({
   id,title,location:'Kigali',start,end,status:'completed',attendees,labTraining:true,...extra
  });
  assert.deepEqual(order(),baseline,'the synthetic roster starts in its confirmed order');

  const firstShort=record('cum-short-one','Two-day lab-tech course','2026-10-01','2026-10-02',[ids.tech]);
  S.db().trainings=[firstShort];
  await go('#/training');
  assert.deepEqual(order(),baseline,'a two-day qualifying session by itself does not trigger a FIFO turn');
  assert.equal(row(ids.tech).last,null,'a short session alone does not reset the attendee\'s waiting time');
  assert.equal(row(ids.tech).counted,0,'a short session alone is not a FIFO turn');
  assert.match(row(ids.tech).why,/2 days.*banked/,'the queue explains that the short session is banked, not served as a turn');

  const hospital=record('cum-hospital','Hospital-based lab training','2026-10-03','2026-10-05',[ids.tech],
   {location:'Musanze',facilityType:'Hospital'});
  const ruli=record('cum-ruli','In-house Ruli lab training','2026-10-06','2026-10-08',[ids.tech],
   {location:'Ruli DH'});
  const otherProfession=record('cum-data-profession','Data manager training','2026-10-09','2026-10-13',[ids.tech],
   {labTraining:false});
  const mismatch=record('cum-data-attendee','Five-day lab course with a data-manager attendee','2026-10-14','2026-10-18',[ids.data]);
  S.db().trainings=[firstShort,hospital,ruli,otherProfession,mismatch];
  await go('#/training');
  assert.deepEqual(order(),baseline,'hospital, in-house and other-profession sessions do not complete the two-day FIFO credit');
  assert.equal(row(ids.tech).last,null,'excluded training does not create a FIFO turn');
  assert.equal(row(ids.tech).days,U.daysBetween('2020-01-01',today),'excluded training does not alter the lab attendee\'s waiting time');
  assert.equal(row(ids.data).last,null,'a data manager does not receive lab FIFO credit from a lab-targeted record');
  assert.equal(row(ids.data).counted,0,'the data-manager attendee has no lab FIFO turns');
  assert(row(ids.tech).count>=4,'other-profession and in-hospital records remain in the attendee history');
  assert(S.db().trainings.some(item=>item.id==='cum-data-profession'),'the data-manager training remains in the registry');

  const secondShort=record('cum-short-two','One-day qualifying lab-tech course','2026-11-01','2026-11-01',[ids.tech]);
  S.db().trainings.push(secondShort);
  await go('#/training');
  assert.equal(row(ids.tech).last.id,secondShort.id,'the second qualifying session completes the accumulated three-day threshold');
  assert.equal(row(ids.tech).counted,1,'the two-day and one-day sessions together serve one FIFO turn');
  assert.equal(order()[order().length-1],ids.tech,'the attendee moves to the last lab-queue position when the additional training occurs');
  assert.equal(row(ids.tech).days,U.daysBetween(secondShort.end,today),'waiting time restarts from the session that completes the cumulative turn');

  const laterOtherProfession=record('cum-data-after-turn','Later data-manager training','2026-11-10','2026-11-14',[ids.tech],
   {labTraining:false});
  S.db().trainings.push(laterOtherProfession);
  await go('#/training');
  assert.equal(row(ids.tech).last.id,secondShort.id,'later training for another profession does not replace the attendee\'s last FIFO turn');
  assert.equal(row(ids.tech).days,U.daysBetween(secondShort.end,today),'later other-profession training does not alter the attendee\'s waiting time');

  const extraCredit=record('cum-planned-credit','Two-day lab-tech refresher','2026-11-16','2026-11-17',[ids.tech]);
  const planned={id:'cum-planned-one-day',title:'Planned one-day lab-tech refresher',location:'Kigali',
   start:'2026-11-30',end:'2026-11-30',status:'scheduled',attendees:[ids.tech],labTraining:true,audience:'',fifoTurnProcessed:false};
  S.db().trainings.push(extraCredit,planned);
  const beforeAttendance=order();
  await go('#/training');
  assert.deepEqual(order(),beforeAttendance,'a future planned attendee keeps their current position before the attendance day');
  U.todayISO=()=> '2026-11-29';
  await go('#/training');
  assert.deepEqual(order(),beforeAttendance,'the day before attendance, the planned booking still holds the same position');
  U.todayISO=()=>planned.start;
  await go('#/training');
  assert.equal(order()[order().length-1],ids.tech,'the planned one-day training moves the attendee back on its attendance day after two banked days');
  assert.equal(row(ids.tech).activeQualifyingBooking.id,planned.id,'the queue marks the cumulative planned turn as in progress');
  assert.equal(row(ids.tech).days,U.daysBetween(secondShort.end,planned.start),'only the queue position changes on attendance day; waiting is measured from return after completed training');
  U.todayISO=()=> '2026-12-01';
  await go('#/training');
  assert.equal(planned.fifoTurnProcessed,true,'the planned cumulative turn is reconciled once after its scheduled end');
  assert.equal(row(ids.tech).last.id,planned.id,'completed attendance becomes the latest cumulative FIFO turn');

  S.db().staff=S.db().staff.map(person=>person.id===ids.tech2?{...person,id:'tech-two-cumulative'}:person);
  const bernId='s10',bernAlias='szy5ldejuej';
  S.db().staff.push(
   {id:bernId,name:'Bernadette MUHAWENIMANA',status:'active',role:'Laboratory Technologist',joinDate:'2026-09-14'},
   {id:bernAlias,name:'Bernadette MUHAWENIMANA',status:'active',role:'Laboratory Technologist',joinDate:'2026-09-14'}
  );
  const bernSession={id:'cum-bern-session',title:'Bernadette external lab course',location:'Kigali',
   start:'2026-10-01',end:'2026-10-02',status:'completed',attendees:[bernId],labTraining:true};
  const bernDuplicateA={...bernSession,id:'cum-bern-duplicate-a',attendees:[bernAlias]};
  const bernDuplicateB={...bernSession,id:'cum-bern-duplicate-b',attendees:[bernAlias]};
  const bernSecond=record('cum-bern-second','Bernadette external lab refresher','2026-10-03','2026-10-03',[bernAlias]);
  S.db().trainings.push(bernSession,bernDuplicateA,bernDuplicateB,bernSecond);
  await go('#/training');
  const bernRows=w.LS.modules.training.fifoData().filter(item=>item.s.name==='Bernadette MUHAWENIMANA');
  assert.equal(bernRows.length,1,'two active staff IDs for Bernadette produce one FIFO person');
  assert.equal(w.LS.modules.training.fifoData().length,5,'the queue counts unique active people, not duplicate staff records');
  assert.equal(bernRows[0].s.id,bernAlias,'the manager-confirmed Bernadette ID is the display representative when present');
  assert.equal(bernRows[0].counted,1,'training history from both aliases is combined and duplicate sessions count once');
  assert.equal(bernRows[0].last.id,bernSecond.id,'the turn is dated from the session that completes the combined three-day history');
  assert.equal(bernRows[0].all.length,4,'the history retains the register rows behind the unique FIFO person');
  assert.equal([...doc.querySelectorAll('.fifo-flow .list-row')].filter(item=>item.textContent.includes('Bernadette MUHAWENIMANA')).length,1,
   'the rendered flow displays Bernadette exactly once');

  console.log('training-cumulative: cumulative days, exclusions, attendance-day bookings and duplicate staff identity/session handling passed');
 }finally{
  dom.window.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
