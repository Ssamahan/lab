'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 const {w,dom,errors}=await boot('#/roster');
 try{
  w.LS.sync.stopLive();
  const S=w.LS.store,U=w.LSU,db=S.db(),doc=w.document,start='2026-12-28',dates=S.weekDates(start);
  U.todayISO=()=>start;
  assert.deepEqual(Array.from(dates),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
  db.leaves=[];db.trainings=[];db.holidays=[];db.unitRosters={};

  /* Mirror the production identity shape without editing any live staff record:
     two active duplicate-name rows exist, but the plan's D row points at the
     correct ID. Name fallback used to lend that D shift to both records. */
  const plannedPeople=[
   {id:'s1',name:'Kelvin SAMAHANI',code:'D'},
   {id:'s3',name:'Beatrice NGEZEKURE',code:'AL'},
   {id:'s4',name:'Aurelie YANSONEYE',code:'OFF'},
   {id:'s5',name:'Patrick ISHIMWE',code:'D'},
   {id:'s6',name:'Jean Paul NSENGIYUMVA',code:'D'},
   {id:'s9',name:'Dieudonne NIYIDUHABYOSE',code:'N'},
   {id:'roster-duplicate-primary-bern',name:'Bernadette MUHAWENIMANA',code:'D'},
   {id:'roster-duplicate-primary-jeanne',name:'Jeanne Claudine UWAYISABA',code:'D'}
  ];
  db.staff.push(
   {id:'roster-duplicate-primary-bern',name:'Bernadette MUHAWENIMANA',status:'active',role:'Lab Technician'},
   {id:'roster-duplicate-primary-jeanne',name:'Jeanne Claudine UWAYISABA',status:'active',role:'Lab Technician'}
  );
  const planRows=plannedPeople.map(person=>({id:person.id,name:person.name,codes:[] }));
  const byMonth={};dates.forEach(iso=>(byMonth[iso.slice(0,7)]=byMonth[iso.slice(0,7)]||[]).push(iso));
  Object.keys(byMonth).forEach(month=>{
   const monthDates=byMonth[month];
   db.workingPlans[month]={primary:{dates:monthDates,staff:planRows.map((row,index)=>({
    id:row.id,name:row.name,codes:monthDates.map(()=>plannedPeople[index].code)
   })),meta:{}},versions:[]};
  });
  const staffBefore=JSON.stringify(db.staff);

  for(const iso of ['2026-12-29','2026-12-30']){
   const duty=S.onDuty(iso).filter(item=>item.kind==='day'||item.kind==='daynight');
   assert.equal(duty.length,5,iso+' has five unique day-duty people, not seven active records');
   assert.equal(new Set(duty.map(item=>item.staff.name)).size,5,iso+' day-duty names are unique');
   assert.equal(duty.filter(item=>item.staff.name==='Bernadette MUHAWENIMANA').length,1,'Bernadette counts once');
   assert.equal(duty.filter(item=>item.staff.name==='Jeanne Claudine UWAYISABA').length,1,'Jeanne counts once');
   assert.equal(S.codeFor('Bernadette MUHAWENIMANA',iso),'D','the name resolves to the plan row ID for that date');
   assert.equal(S.codeFor(S.staffById('s10'),iso),null,'the duplicate legacy record does not borrow that D code');
   assert.equal(S.codeFor(S.staffById('s11'),iso),null,'the other duplicate legacy record does not borrow that D code');
  }

  const weekTab=doc.querySelector('[data-view="week"]');assert(weekTab,'weekly roster tab is available');
  weekTab.click();await wait(180);
  assert.match(doc.querySelector('[data-wknav="0"]').textContent,/28 Dec.*3 Jan 2027/,'the roster is on the Dec 28–Jan 3 week');
  const auto=doc.querySelector('[data-auto-week]');assert(auto,'Auto-allocate is available');
  auto.click();await wait(350);
  assert(!doc.body.textContent.includes('More than six non-reserve day staff'),'the duplicate rows do not trigger the 2C review');
  for(const iso of ['2026-12-29','2026-12-30']){
   const assignments=(db.unitRosters[start].assignments||{})[iso]||{};
   const services=S.services().filter(service=>!/^temperature\s+monitoring$/i.test(service.name));
   services.forEach(service=>assert(assignments[service.name],iso+' assigns '+service.name));
   assert.equal(Object.keys(assignments).filter(name=>services.some(service=>service.name===name)).length,services.length,
    iso+' fully generates every service allocation');
  }
  assert.equal(JSON.stringify(db.staff),staffBefore,'allocation changes neither active production staff records nor their duplicate entries');
  assert.equal(errors.length,0,'no runtime errors: '+errors.join(' | '));
  console.log('roster-duplicate-staff: ID-aware five-person duty count and Dec 29–30 auto-allocation passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
