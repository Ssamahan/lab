'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function codes(dates,overrides){return dates.map(date=>overrides[date]||'');}
(async()=>{
 const {w,dom,go}=await boot('#/roster?month=2026-11&tab=grid');
 try{
  w.LS.sync.stopLive();
  const d=w.document,S=w.LS.store;
  const november=['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06','2026-11-07','2026-11-08'];
  const novemberRows=[
    {name:'Night Edit',codes:codes(november,{})},
    {name:'Night Run',codes:codes(november,{})},
    {name:'Existing Assignment',codes:codes(november,{'2026-11-03':'D'})},
    {name:'Leave Protected',codes:codes(november,{})},
    {name:'Weekend Rest',codes:codes(november,{})}
  ];
  S.db().workingPlans['2026-11']={primary:{dates:november,staff:novemberRows,meta:{draft:true}},versions:[]};
  const originalLeave=S.leaveCodeFor;
  S.leaveCodeFor=function(who,iso){
    if(who==='Leave Protected'&&iso==='2026-11-03')return 'AL';
    return originalLeave.apply(this,arguments);
  };
  await go('#/roster?month=2026-11&tab=grid');
  const cell=(name,iso)=>{
    const p=S.planForMonth(iso.slice(0,7)),si=p.staff.findIndex(row=>row.name===name),di=p.dates.indexOf(iso);
    assert(si>=0&&di>=0,'fixture row and date exist: '+name+' '+iso);
    return {si,di};
  };
  const open=async(name,iso)=>{
    const {si,di}=cell(name,iso),target=d.querySelector('[data-cell="'+si+'-'+di+'"]');
    assert(target,'editable plan cell exists');target.click();await wait(35);
    const modals=d.querySelectorAll('#layer .modal');
    return modals[modals.length-1]||null; // the prior dialog may still be in its 160 ms fade-out
  };
  const initial=d.querySelector('.cal thead [data-date="2026-11-02"]');
  assert(initial&&initial.classList.contains('missing-night')&&initial.dataset.missingNight==='true','zero night cover is prominently red in the date header');
  assert(initial.querySelector('.missing-night-flag')?.textContent==='NO NIGHT','the header labels missing cover instead of relying on colour alone');
  const modal=await open('Night Edit','2026-11-02');
  assert(modal.querySelector('[data-missing-night-edit]')?.textContent.includes('NO NIGHT COVER ON THIS DATE'),'the edit modal repeats the missing-night warning');
  modal.querySelector('[data-code="N"]').click();await wait(70);
  let p=S.planForMonth('2026-11'),edit=p.staff.find(row=>row.name==='Night Edit');
  assert.equal(edit.codes[0],'N','the selected night is assigned');
  assert.equal(edit.codes[1],'OFF','one ordinary post-night rest day is filled automatically');
  assert(!d.querySelector('.cal thead [data-date="2026-11-02"]').classList.contains('missing-night'),'the red missing-night marker clears as soon as N is recorded');
  assert(!d.querySelector('.cal tfoot tr:nth-child(2) td[data-date="2026-11-02"]').classList.contains('missing-night'),'the night coverage footer recalculates after the edit');

  const runModal=await open('Night Run','2026-11-02');
  runModal.querySelector('[data-run="N"][data-n="2"]').click();await wait(70);
  p=S.planForMonth('2026-11');const run=p.staff.find(row=>row.name==='Night Run');
  assert.deepEqual(run.codes.slice(0,5),['N','N','OFF','OFF',''],'a two-night run automatically fills two following ordinary rest days');

  const assignedModal=await open('Existing Assignment','2026-11-02');
  assignedModal.querySelector('[data-code="N"]').click();await wait(60);
  p=S.planForMonth('2026-11');const assigned=p.staff.find(row=>row.name==='Existing Assignment');
  assert.equal(assigned.codes[1],'D','an existing duty assignment is not overwritten');
  assert.equal(assigned.codes[2],'','the auto-fill stops at an existing assignment instead of moving rest onto another date');

  const leaveModal=await open('Leave Protected','2026-11-02');
  leaveModal.querySelector('[data-code="N"]').click();await wait(60);
  p=S.planForMonth('2026-11');const leave=p.staff.find(row=>row.name==='Leave Protected');
  assert.equal(leave.codes[1],'','an approved leave-register date remains blank in storage');
  assert.equal(leave.codes[2],'','post-night OFF is not moved past leave to a different day');

  const weekendModal=await open('Weekend Rest','2026-11-06');
  weekendModal.querySelector('[data-code="N"]').click();await wait(60);
  p=S.planForMonth('2026-11');const weekend=p.staff.find(row=>row.name==='Weekend Rest');
  assert.equal(weekend.codes[5],'','a weekend cell stays blank rather than receiving OFF');
  assert.equal(weekend.codes[6],'','the weekend rest debt is not written onto a later weekday');
  S.leaveCodeFor=originalLeave;

  const december=['2026-12-24','2026-12-25','2026-12-26','2026-12-27','2026-12-28'];
  S.db().workingPlans['2026-12']={primary:{dates:december,staff:[{name:'Holiday Rest',codes:codes(december,{})}],meta:{draft:true}},versions:[]};
  await go('#/roster?month=2026-12&tab=grid');
  const holidayModal=await open('Holiday Rest','2026-12-24');
  assert(holidayModal.querySelector('[data-missing-night-edit]'),'the warning is present before assigning night duty');
  holidayModal.querySelector('[data-code="N"]').click();await wait(70);
  p=S.planForMonth('2026-12');const holiday=p.staff[0];
  assert.equal(holiday.codes[1],'','the public-holiday rest cell remains blank, not OFF');
  assert.equal(holiday.codes[2],'','the owed holiday rest is not rewritten onto the weekend');
  assert.equal(holiday.codes[4],'','no automatic OFF is written on the next ordinary date after the holiday/weekend debt was counted');
  assert(d.querySelector('.cal thead [data-date="2026-12-25"].missing-night'),'the holiday remains red when it has no night-duty assignment');
  const missingHolidayModal=await open('Holiday Rest','2026-12-25');
  assert(missingHolidayModal.querySelector('[data-missing-night-edit]'),'a date with no night cover keeps the warning visible during edits');
  console.log('roster-night-duty226: red no-night alerts, auto post-night OFFs, existing duty/leave protection, and clean rest dates passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
