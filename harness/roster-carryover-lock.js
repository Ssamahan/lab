'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sameStaff=(a,b)=>a&&b&&((a.id&&b.id&&a.id===b.id)||a.name===b.name);
(async()=>{
 const {w,dom,go}=await boot('#/roster');
 try{
  const S=w.LS.store,U=w.LSU,doc=w.document;
  w.LS.sync.stopLive();w.LS.sync.configured=()=>false;
  const sourceMonth='2026-11',targetMonth='2026-12',source=S.planForMonth(sourceMonth);
  S.createPlan(targetMonth);
  const first=S.planForMonth(targetMonth);
  assert.equal(first.meta.carryoverLock.sourceMonth,sourceMonth,'a new month records the source and dates of its incoming spillover');
  /* Simulate a plan saved by an older build, which has carriedFrom/Through but no
     explicit lock field yet. Regeneration should upgrade it without losing its week. */
  delete first.meta.carryoverLock;
  let cell=null;
  for(const date of first.dates.filter(d=>d.slice(0,7)===targetMonth&&source.dates.includes(d))){
   const sourceIndex=source.dates.indexOf(date),targetIndex=first.dates.indexOf(date);
   for(const row of first.staff){
    const old=source.staff.find(x=>sameStaff(x,row));
    if(old&&old.codes[sourceIndex]==='D'&&!S.leaveCodeFor(row.name,date)){
     cell={date,sourceIndex,targetIndex,id:row.id,name:row.name};break;
    }
   }
   if(cell)break;
  }
  assert(cell,'fixture has a carryover cell suitable for a manual override');
  S.commit(db=>{
   const p=db.workingPlans[targetMonth].primary,row=p.staff.find(x=>x.id===cell.id||x.name===cell.name);
   row.codes[cell.targetIndex]='N';p.meta.draft=true;p.meta.edited=U.nowISO();
  },{action:'test.carryover.manual',entity:'workingPlans',entityId:targetMonth});
  S.commit(db=>{
   const p=db.workingPlans[sourceMonth].primary,row=p.staff.find(x=>x.id===cell.id||x.name===cell.name);
   row.codes[cell.sourceIndex]='OFF';p.meta.draft=true;p.meta.edited=U.nowISO();
  },{action:'test.carryover.source',entity:'workingPlans',entityId:sourceMonth});

  await go('#/roster?month='+targetMonth);
  let confirmation='';
  w.LS.ui.confirm=async options=>{confirmation=options.body;return true;};
  const regenerate=()=>doc.querySelector('[data-generate]').click();
  assert(doc.querySelector('[data-generate]'),'the existing month’s Generate draft action is available');
  regenerate();await wait(120);
  let saved=S.planForMonth(targetMonth);
  assert.match(confirmation,/already-saved first-week carry-over is retained/i,'the confirmation explains the carryover lock');
  assert.equal(saved.staff.find(x=>x.id===cell.id||x.name===cell.name).codes[saved.dates.indexOf(cell.date)],'N',
   'regeneration preserves the manually overridden incoming cell instead of replacing it from the previous month');
  assert.equal(saved.meta.carryoverLock.sourceMonth,sourceMonth,'the lock survives regeneration');
  assert.equal(S.db().workingPlans[targetMonth].versions.at(-1).staff.find(x=>x.id===cell.id||x.name===cell.name).codes[cell.targetIndex],'N',
   'the version that was replaced remains archived');

  regenerate();await wait(120);
  saved=S.planForMonth(targetMonth);
  assert.equal(saved.staff.find(x=>x.id===cell.id||x.name===cell.name).codes[saved.dates.indexOf(cell.date)],'N',
   'the saved manual override remains stable across repeated regenerations');

  const january=S.buildPlan('2027-01');
  assert.equal(january.meta.carryoverLock.sourceMonth,targetMonth,
   'a brand-new upcoming plan still takes its first week from the previous month');
  const dec=S.planForMonth(targetMonth),janLock=january.meta.carryoverLock;
  let futureCell=null;
  for(const date of january.dates.filter(d=>d>=janLock.from&&d<=janLock.through&&dec.dates.includes(d))){
   const di=dec.dates.indexOf(date),ji=january.dates.indexOf(date);
   for(const row of dec.staff){
    const next=january.staff.find(x=>sameStaff(x,row));
    if(next&&['D','N','DN','OFF','RBW'].includes(row.codes[di])&&!S.leaveCodeFor(row.name,date)){
     futureCell={date,old:row.codes[di],next:next.codes[ji]};break;
    }
   }
   if(futureCell)break;
  }
  assert(futureCell,'fixture has a scheduled date in the next plan’s incoming week');
  assert.equal(futureCell.next,futureCell.old,'a future first-time plan still carries forward the previous plan’s saved shifts');
  console.log('roster-carryover-lock: regenerated months retain saved incoming spillover; future plans still carry over normally');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
