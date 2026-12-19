'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {w,dom}=await boot('#/roster');try{
 const S=w.LS.store,U=w.LSU,db=S.db(),doc=w.document,start='2026-11-30',dates=S.weekDates(start);w.LS.sync.stopLive();w.LS.auth.guard=()=>true;U.todayISO=()=>start;db.leaves=[];db.trainings=[];db.holidays=[];
 const people=S.activeStaff();assert(people.length>=5);people.forEach(x=>{x.reserveOnly=false;x.neverBench=[];x.soloBench=[];x.joinDate='2020-01-01';});
 const staff=people.map((p,i)=>({id:p.id,name:p.name,codes:dates.map((d,j)=>i<([2,3,4,4,4,2,2][j])?'D':i===4?'UO':'OFF')}));
 db.workingPlans['2026-11']={primary:{dates,staff,meta:{}},versions:[]};db.workingPlans['2026-12']={primary:{dates,staff:JSON.parse(JSON.stringify(staff)),meta:{}},versions:[]};
 db.unitRosters[start]={weekStart:start,assignments:{[dates[3]]:{Reception:people[4].name}},auto:{},overrides:{},night:{[dates[3]]:people[4].name}};
 const before=JSON.stringify(db.workingPlans);const host=doc.querySelector('#roBody').parentElement;w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
 assert.equal(S.shiftState(people[4],dates[3]).kind,'off');assert(!S.onDuty(dates[3]).some(x=>x.staff.id===people[4].id));assert.equal(S.nightCover(dates[3]).source,'uo-conflict');assert(doc.querySelector('[data-wcell="'+dates[3]+'|Reception"]').textContent.includes('UO conflict'));
 doc.querySelector('[data-auto-week]').click();await wait(100);const week=db.unitRosters[start],a=week.assignments;
 for(const day of dates.slice(0,3)){
  const x=a[day];assert(x.Reception&&x.Phlebotomy&&x.Hematology&&x.Parasitology&&x.Biochemistry&&x.Serology&&x['TB/Molecular'],day+' incomplete '+JSON.stringify(x));
  if(day===dates[1]){assert.equal(x.Phlebotomy,x.Hematology);assert.equal(x.Phlebotomy,x.Parasitology);assert.equal(x.Biochemistry,x.Serology);assert.equal(x.Biochemistry,x['TB/Molecular']);}
  if(day===dates[2]){assert.equal(x.Phlebotomy,x.Hematology);assert.equal(x.Parasitology,x['TB/Molecular']);}
  if(day!==dates[0])assert.notEqual(x.Reception,x.Parasitology);
 }
 assert(!Object.values(week.auto[dates[3]]).includes(people[4].name));assert.equal(a[dates[3]].Reception,people[4].name);assert.equal(JSON.stringify(db.workingPlans),before);
 let captured;const original=w.LS.sheets.weeklySVG;w.LS.sheets.weeklySVG=x=>{captured=x;return original(x);};w.LS.sheets.toPNG=async()=>new w.Blob();U.download=()=>{};doc.querySelector('[data-week-png]').click();await wait(40);assert(!Object.values(captured.alloc[dates[3]]).includes(people[4].name));assert(!captured.night[dates[3]]);assert(captured.trainingConflicts>0);
 doc.querySelector('[data-wcell="'+dates[4]+'|Reception"]').click();await wait(10);let modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('#alStaff').value=people[4].name;modal.querySelector('[data-save]').click();await wait(20);assert.equal(a[dates[4]].Reception,people[4].name);assert.equal(week.overrides[dates[4]].Reception.kind,'admin-manual');assert.match(week.overrides[dates[4]].Reception.rule,/UO is unattended off/);
 console.log('roster-uo208: Auto-allocate excludes UO, admin override is recorded, export filtering, and two/three/four-person post rules passed');
 }finally{await wait(100);dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
