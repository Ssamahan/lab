'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {w,dom,go}=await boot('#/roster');try{
 const S=w.LS.store,U=w.LSU,doc=w.document,db=S.db();w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
 const date='2026-12-04',start='2026-11-30',dates=S.weekDates(start);U.todayISO=()=>date;
 const patrick=S.activeStaff().find(x=>/patrick/i.test(x.name)),bernadette=S.activeStaff().find(x=>/bernadette/i.test(x.name));assert(patrick&&bernadette);
 db.leaves=[];db.trainings=[{id:'t',title:'Training',start:date,end:'2026-12-05',status:'scheduled',attendees:[patrick.id,bernadette.id]}];
 const staff=S.activeStaff().map(s=>({id:s.id,name:s.name,codes:dates.map(()=>s.id===patrick.id?'N':'D')}));
 db.workingPlans['2026-12']={primary:{dates,staff,meta:{}},versions:[]};db.workingPlans['2026-11']={primary:{dates,staff:JSON.parse(JSON.stringify(staff)),meta:{}},versions:[]};
 const bench=S.services().find(x=>!/temperature/i.test(x.name)).name;
 db.unitRosters[start]={weekStart:start,assignments:{[date]:{[bench]:bernadette.name}},auto:{},overrides:{}};
 const before=JSON.stringify(db.workingPlans['2026-12']);const host=doc.querySelector('#roBody').parentElement;w.LS.modules.roster.render(host,{tab:'week',month:'2026-12'});
 assert.equal(S.shiftState(bernadette,date).kind,'training');assert.equal(S.shiftState(patrick,date).kind,'training');assert(!S.onDuty(date).some(x=>[patrick.id,bernadette.id].includes(x.staff.id)));assert.equal(S.nightCover(date).source,'training-conflict');
 let conflict=doc.querySelector('[data-wcell="'+date+'|'+bench+'"]');assert(conflict.textContent.includes('Training conflict'));assert(doc.querySelector('[data-night="'+date+'"]').textContent.includes('Training conflict'));
 doc.querySelector('[data-auto-week]').click();await wait(80);const week=db.unitRosters[start];assert.equal(week.assignments[date][bench],bernadette.name);assert(!Object.values(week.auto[date]||{}).includes(bernadette.name));assert(!Object.values(week.auto[date]||{}).includes(patrick.name));assert.equal(JSON.stringify(db.workingPlans['2026-12']),before);
 let captured=null;const real=w.LS.sheets.weeklySVG;w.LS.sheets.weeklySVG=data=>{captured=data;return real(data);};w.LS.sheets.toPNG=async()=>new w.Blob();U.download=()=>{};doc.querySelector('[data-week-png]').click();await wait(50);assert(captured);assert(!Object.values(captured.alloc[date]||{}).includes(bernadette.name));assert(!captured.night[date]);
 const session=db.trainings[0];U.todayISO=()=>'2026-10-20';await go('#/training');let row=[...doc.querySelectorAll('.fifo-flow .list-row')].find(el=>el.textContent.includes(bernadette.name));assert(row&&row.textContent.includes('booked'));const dateFlag=doc.querySelector('[data-fifo-date-conflict]');assert(dateFlag&&dateFlag.dataset.fifoDateConflict==='2026-11-11');assert.match(dateFlag.getAttribute('aria-label'),/confirm with the data owner/i);assert(doc.querySelector('.training-fifo-card .card-foot').textContent.includes('Confirmed starting order as at 11 November 2026'));assert.equal(session.start,date,'the source training date is preserved while the future-dated queue confirmation is flagged');U.todayISO=()=>'2026-12-06';doc.querySelector('[data-tr-tab="registry"]').click();await wait(20);assert(doc.querySelector('[data-tr="t"]').textContent.includes('Completed automatically'));assert.equal(session.status,'scheduled');assert.equal(S.trainingEffectiveStatus(session,'2026-12-05'),'scheduled');assert.equal(S.trainingEffectiveStatus(session,'2026-12-06'),'completed');session.holdScheduled=true;assert.equal(S.trainingEffectiveStatus(session,'2026-12-06'),'scheduled');session.status='cancelled';assert.equal(S.trainingFor(bernadette,date),null);assert.equal(S.shiftState(bernadette,date).kind,'day');
 /* A future qualifying booking is visible without moving a person in the flow. Adding
    another booking during the wait must not change that; the move happens on start day. */
 S.db().trainings=[];U.todayISO=()=>'2026-12-19';await go('#/training');
 const flowIndex=name=>[...doc.querySelectorAll('.fifo-flow .list-row')].findIndex(el=>el.querySelector('.lr-title').textContent.includes(name));
 const baselineIndex=flowIndex(patrick.name);assert(baselineIndex>=0);
 S.db().trainings=[{id:'flow-plan-207-a',title:'Planned laboratory course',organizer:'RBC',type:'External',location:'Kigali',
   start:'2026-12-20',end:'2026-12-22',status:'scheduled',attendees:[patrick.id]}];
 await go('#/training');assert.equal(flowIndex(patrick.name),baselineIndex,'the future plan leaves the staff member in the same place');
 S.db().trainings.push({id:'flow-plan-207-b',title:'Second planned laboratory course',organizer:'RBC',type:'External',location:'Kigali',
   start:'2026-12-25',end:'2026-12-27',status:'scheduled',attendees:[patrick.id]});
 await go('#/training');assert.equal(flowIndex(patrick.name),baselineIndex,'another planned course still does not move the queue early');
 U.todayISO=()=>'2026-12-20';await go('#/training');
 assert.equal(flowIndex(patrick.name),doc.querySelectorAll('.fifo-flow .list-row').length-1,'the booking moves the attendee to the back on its start date');
 console.log('training-roster207: roster, training status and start-date FIFO passed');
 }finally{await wait(100);dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
