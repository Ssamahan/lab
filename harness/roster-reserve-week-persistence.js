'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const seedText=fs.readFileSync(require('node:path').join(__dirname,'../assets/js/core/seed.js'),'utf8');
const register=JSON.parse(seedText.slice(seedText.indexOf('=')+1).trim().replace(/;\s*$/,''));
/* Reproduce an existing register after the broad v6.9 manager migration has run:
   Jean's post title and reserve threshold are intact, and the old migration markers
   prevent earlier upgrades from being replayed over this record. */
register.meta=Object.assign({},register.meta,{workforceV63:1,workforceV69:1,workforceV610:1,rolesV6957:1});
const jeanRow=register.staff.find(st=>st.id==='s6');
Object.assign(jeanRow,{role:'Lab Quality Manager',reserveOnly:true,reserveMinDay:2});
const kelvinRow=register.staff.find(st=>st.id==='s1');
Object.assign(kelvinRow,{reserveOnly:true,reserveMinDay:2});

(async()=>{
 const first=await boot('#/roster?month=2027-01&tab=week&week=2027-01-04',{
  now:'2027-01-18T12:00:00Z',seed(win){win.localStorage.setItem('labSystems.v1',JSON.stringify(register));}
 });
 try{
  const {w,dom,errors}=first;
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  const S=w.LS.store,U=w.LSU,db=S.db(),start='2027-01-04',dates=S.weekDates(start);
  const jean=S.staffById('s6'),kelvin=S.staffById('s1');
  assert.equal(jean.reserveOnly,false,'the one-time correction removes Jean’s legacy reserve flag');
  assert.equal(jean.reserveMinDay,2,'the correction preserves his stored threshold value');
  assert.equal(jean.role,'Lab Quality Manager','the correction leaves Jean’s recorded role intact');
  assert.equal(kelvin.reserveOnly,true,'Kelvin remains reserve cover');

  /* Four core staff and the reserve manager are on duty Tuesday and Wednesday,
     matching the staffing shape that previously blocked Jean from Auto-allocate. */
  const coreIds=new Set(['s3','s5','s6','s9']),onDutyIds=new Set(['s1','s3','s5','s6','s9']);
  const active=S.activeStaff();
  active.forEach(st=>{
   st.reserveOnly=st.id==='s1';st.reserveMinDay=2;st.neverBench=[];st.avoidBench=[];
   st.soloBench=[];st.rareBench=[];st.homeBench='';st.altBench='';st.altMaxMonth=0;
   st.joinDate='2020-01-01';st.weekendOnly=false;st.pattern='normal';
  });
  const dayCodes=dates.map(iso=>iso==='2027-01-05'||iso==='2027-01-06'?'D':'OFF');
  db.workingPlans['2027-01']={primary:{dates,staff:active.map(st=>({
   id:st.id,name:st.name,codes:onDutyIds.has(st.id)?dayCodes.slice():dates.map(()=>'OFF')
  })),meta:{official:true}},versions:[]};
  db.leaves=[];db.trainings=[];db.absences=[];db.holidays=[];db.unitRosters={};
  assert.equal(S.onDuty('2027-01-05').length,5,'Tuesday has four core staff plus the reserve manager');
  assert.equal(S.onDuty('2027-01-06').length,5,'Wednesday has four core staff plus the reserve manager');
  assert(coreIds.has(jean.id),'Jean is included among the working-plan core staff');

  const host=w.document.querySelector('#roBody').parentElement;
  w.LS.modules.roster.render(host,{tab:'week',month:'2027-01',week:start});
  assert.match(w.document.querySelector('[data-wknav="0"]').textContent,/4 Jan.*10 Jan 2027/,
   'the route opens the requested Jan 4–10 week instead of the current week');
  w.document.querySelector('[data-auto-week]').click();await wait(350);
  const generated=db.unitRosters[start];assert(generated,'Auto-allocate saves the week under its Monday key');
  for(const iso of ['2027-01-05','2027-01-06']){
   const assignments=(generated.assignments||{})[iso]||{};
   assert(Object.values(assignments).includes(jean.name),iso+' now allocates Jean instead of blocking him as reserve');
   assert.equal(assignments.Biochemistry,assignments.Serology,iso+' gives the combined Bio/Ser post to one person with four core staff');
  }
  const stored=JSON.parse(w.localStorage.getItem(S.STORAGE_KEY)||'{}');
  assert(stored.unitRosters&&stored.unitRosters[start],
   'the saved weekly roster reaches this browser’s localStorage after the save debounce');
  assert(Object.values(stored.unitRosters[start].assignments['2027-01-05']).includes(jean.name),
   'the locally persisted Tuesday roster includes Jean');

  w.document.querySelector('[data-wknav="1"]').click();await wait(120);
  assert.match(w.document.querySelector('[data-wknav="0"]').textContent,/11 Jan.*17 Jan 2027/,
   'week navigation moves forward');
  w.document.querySelector('[data-wknav="-1"]').click();await wait(120);
  assert.match(w.document.querySelector('[data-wknav="0"]').textContent,/4 Jan.*10 Jan 2027/,
   'week navigation returns to Jan 4–10');
  assert.equal(JSON.stringify(S.db().unitRosters[start]),JSON.stringify(generated),
   'navigating away and back does not remove the saved roster');
  assert.match(w.location.hash,/week=2027-01-04/,'the selected week is retained in the route');
  assert.equal(errors.length,0,'the app reports no runtime errors: '+errors.join(' | '));
 }finally{
  if(first.w.LS&&first.w.LS.sync)first.w.LS.sync.stopLive();
  await wait(500);first.dom.window.close();
 }

 /* A full module remount has no in-memory `wk`; session state restores the saved
    week even if an older caller drops it from the route query. */
 const second=await boot('#/roster?month=2027-01&tab=week',{
  now:'2027-01-18T12:00:00Z',seed(win){
   win.sessionStorage.setItem('labSystems.workingPlanRoute.v1',JSON.stringify({
    month:'2027-01',tab:'week',week:'2027-01-11'
   }));
  }
 });
 try{
  second.w.LS.sync.stopLive();
  const freshStore=second.w.LS.store;
  assert(!freshStore.staffById('s6').reserveOnly,'fresh migrations do not classify the Lab Quality Manager as reserve');
  assert.equal(freshStore.staffById('s1').reserveOnly,true,'fresh migrations still classify Kelvin as reserve cover');
  assert.match(second.w.document.querySelector('[data-wknav="0"]').textContent,/11 Jan.*17 Jan 2027/,
   'a remount restores the previously selected week from session storage');
  assert.match(second.w.location.hash,/week=2027-01-11/,
   'the restored week is written back into the canonical route');
  assert.equal(second.errors.length,0,'the remounted app reports no runtime errors: '+second.errors.join(' | '));
 }finally{
  if(second.w.LS&&second.w.LS.sync)second.w.LS.sync.stopLive();
  await wait(500);second.dom.window.close();
 }
 console.log('roster-reserve-week-persistence: Jean reserve migration, Tue/Wed allocation, local save and week revisit passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
