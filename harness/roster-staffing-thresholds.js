'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {w,dom}=await boot('#/roster');
 try{
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  const S=w.LS.store,U=w.LSU,db=S.db(),doc=w.document,start='2026-11-30',dates=S.weekDates(start);
  U.todayISO=()=>start;db.leaves=[];db.absences=[];db.trainings=[];db.holidays=[];db.unitRosters={};
  const people=S.activeStaff(),kelvin=people.find(s=>/^laboratory manager$/i.test(s.role||'')),crew=people.filter(s=>s!==kelvin);
  assert(kelvin&&kelvin.name==='Kelvin SAMAHANI','Kelvin is identified as the reserve manager');assert(crew.length>=6,'the fixture has six non-Kelvin staff');
  people.forEach(s=>{
   s.reserveOnly=s===kelvin;s.reserveMinDay=2;s.neverBench=[];s.avoidBench=[];s.soloBench=[];
   s.homeBench='';s.altBench='';s.altMaxMonth=0;s.rareBench=[];s.joinDate='2020-01-01';s.weekendOnly=false;
  });
  db.settings=db.settings||{};delete db.settings.rosterModel;
  const makePlan=count=>({primary:{dates,staff:people.map(person=>({id:person.id,name:person.name,
   codes:dates.map(iso=>iso===start&&(person===kelvin||crew.slice(0,count).includes(person))?'D':'OFF')})),meta:{}},versions:[]});
  const host=doc.querySelector('#roBody').parentElement;
  async function allocate(count){
   const plan=makePlan(count);db.workingPlans['2026-11']=plan;db.workingPlans['2026-12']=JSON.parse(JSON.stringify(plan));db.unitRosters={};
   w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
   assert.equal(S.onDuty(start).length,count+1,'Kelvin is on the plan but excluded from the non-reserve headcount');
   assert(doc.querySelector('[data-auto-week]'),'Auto-allocate is available');doc.querySelector('[data-auto-week]').click();await wait(100);
   const week=db.unitRosters[start],assignments=week.assignments[start];assert(assignments,'the weekday allocation is saved');
   assert(!Object.values(assignments).includes(kelvin.name),'Kelvin is not a candidate above his two-person reserve limit');
   assert(!doc.body.textContent.includes('More than six non-reserve day staff'),'this staffing level does not require the 2C review');
   return assignments;
  }
  async function allocateSavedPair(count,withOverride){
   const plan=makePlan(count),pairStaff=crew[0].name,other=crew[1].name;
   db.workingPlans['2026-11']=plan;db.workingPlans['2026-12']=JSON.parse(JSON.stringify(plan));
   db.unitRosters={[start]:{
    weekStart:start,assignments:{[start]:{Biochemistry:pairStaff,Serology:pairStaff,Reception:other}},
    auto:{[start]:{}},overrides:withOverride?{[start]:{Biochemistry:{kind:'admin-manual',by:'fixture'}}}:{ }
   }};
   w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
   assert.equal(S.onDuty(start).length,count+1,'the saved-pair fixture includes Kelvin in total day duty');
   doc.querySelector('[data-auto-week]').click();await wait(100);
   const week=db.unitRosters[start];
   return {assignments:week.assignments[start],auto:week.auto[start],overrides:week.overrides[start]||{}};
  }
  const four=await allocate(4);
  assert.equal(four.Biochemistry,four.Serology,'four non-reserve staff assign Biochemistry and Serology to the same person');
  assert.equal(four.Phlebotomy,four.Hematology,'four non-reserve staff also combine phlebotomy and hematology');
  assert.equal(four.Parasitology,four['TB/Molecular'],'Parasitology and TB/Molecular stay paired');
  assert.equal(new Set([four.Reception,four.Phlebotomy,four.Biochemistry,four.Parasitology]).size,4,'four core staff cover four posts: Reception, combined Phlebotomy/Hematology, combined Bio/Ser, and combined Parasitology/TB');
  assert(doc.body.textContent.includes('Short · 4 non-reserve staff'),'four core staff are shown as short with Bio/Ser combined');
  const five=await allocate(5);
  assert.equal(five.Phlebotomy,five.Hematology,'at five non-Kelvin staff phlebotomy and hematology remain one post');
  assert.equal(five.Parasitology,five['TB/Molecular'],'the fifth post combines Parasitology and TB/Molecular');
  assert.notEqual(five.Biochemistry,five.Serology,'at five non-Kelvin staff Biochemistry and Serology have different people');
  assert.equal(new Set([five.Reception,five.Phlebotomy,five.Biochemistry,five.Serology,five.Parasitology]).size,5,'five non-Kelvin staff cover five distinct posts');
  assert(doc.body.textContent.includes('Full · 5 non-reserve staff'),'the posting summary reports the five-person core count, not total duty including Kelvin');
  const six=await allocate(6);
  assert.notEqual(six.Phlebotomy,six.Hematology,'at six non-Kelvin staff a sixth person splits off Hematology');
  assert.equal(six.Parasitology,six['TB/Molecular'],'the sixth-post model still pairs Parasitology and TB/Molecular');
  assert.notEqual(six.Biochemistry,six.Serology,'Biochemistry and Serology remain separate at six');
  assert.equal(new Set([six.Reception,six.Phlebotomy,six.Hematology,six.Biochemistry,six.Serology,six.Parasitology]).size,6,'six non-Kelvin staff cover six distinct posts');
  assert(doc.body.textContent.includes('Many · 6 non-reserve staff'),'the posting summary reports six non-reserve staff');
  const retainedPair=await allocateSavedPair(4,false);
  assert.equal(retainedPair.assignments.Biochemistry,retainedPair.assignments.Serology,
   'at four core staff, Auto-allocate keeps Bio/Ser as one combined post');
  const reopened=await allocateSavedPair(5,false);
  assert.notEqual(reopened.assignments.Biochemistry,reopened.assignments.Serology,
   'at five core staff, Auto-allocate reopens a saved same-person Bio/Ser pair without an explicit override');
  assert(reopened.auto.Biochemistry&&reopened.auto.Serology,
   'both reallocated Bio/Ser services are recorded as automatic assignments');
  assert.equal(reopened.assignments.Reception,crew[1].name,'an unrelated saved manual assignment is preserved');
  const protectedPair=await allocateSavedPair(5,true);
  assert.equal(protectedPair.assignments.Biochemistry,protectedPair.assignments.Serology,
   'a recorded per-service override protects an intentional saved Bio/Ser pair even at five core staff');
  assert.equal(protectedPair.overrides.Biochemistry.kind,'admin-manual','the explicit override remains recorded');
  console.log('roster-staffing-thresholds: five-person combined and six-person split Bio/Ser, core/staffing thresholds, saved-pair reallocation, override preservation and Kelvin reserve limits passed');
 }finally{await wait(80);dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
