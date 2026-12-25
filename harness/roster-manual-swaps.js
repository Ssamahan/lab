'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {w,dom}=await boot('#/roster');try{
 const S=w.LS.store,U=w.LSU,db=S.db(),doc=w.document,start='2026-11-30',dates=S.weekDates(start),date=dates[0];
 w.LS.sync.stopLive();U.todayISO=()=>start;db.leaves=[];db.trainings=[];db.holidays=[];
 const people=S.activeStaff(),manager=people.find(s=>/^laboratory manager$/i.test(s.role||''));assert(manager);assert(people.length>=6);
 const uo=people.find(s=>s!==manager),trainee=people.find(s=>s!==manager&&s!==uo),others=people.filter(s=>s!==manager&&s!==uo&&s!==trainee);
 assert(others.length>=3);
 people.forEach(s=>{s.neverBench=[];s.avoidBench=[];s.soloBench=[];s.reserveOnly=false;s.joinDate='2020-01-01';});
 manager.reserveOnly=true;manager.reserveMinDay=2;
 db.trainings=[{id:'manual-training',title:'Scheduled lab training',start:date,end:date,status:'Scheduled',attendees:[trainee.id]}];
 const byMonth={};dates.forEach(iso=>(byMonth[iso.slice(0,7)]=byMonth[iso.slice(0,7)]||[]).push(iso));
 Object.keys(byMonth).forEach(month=>{const monthDates=byMonth[month];db.workingPlans[month]={primary:{dates:monthDates,staff:people.map(s=>({id:s.id,name:s.name,codes:monthDates.map(iso=>iso===date&&s===uo?'UO':'D')})),meta:{}},versions:[]};});
 const originalBio=others[0].name,other=others[1].name,other2=others[2].name;
 const repeatAssignments={Reception:uo.name,Hematology:other,Serology:other};
 const assignments={[date]:{Biochemistry:originalBio,Reception:uo.name,Hematology:other,Serology:other,Phlebotomy:others[2].name,'TB/Molecular':trainee.name,Parasitology:other2},[dates[1]]:Object.assign({},repeatAssignments),[dates[2]]:Object.assign({},repeatAssignments),[dates[4]]:Object.assign({},repeatAssignments)};
 db.unitRosters[start]={weekStart:start,assignments,auto:Object.fromEntries(Object.entries(assignments).map(([day,map])=>[day,Object.assign({},map)])),overrides:{}};
 w.LS.auth.user={id:'u1',name:manager.name,role:'Admin'};
  const beforePlans=JSON.stringify(db.workingPlans);
  w.LS.modules.roster.render(doc.querySelector('#roBody').parentElement,{tab:'week',month:'2026-11'});
 assert(doc.querySelector('[data-swap-staff]'),'admin sees the direct staff-swap action');
 assert.equal(doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').getAttribute('role'),'button','service cells are keyboard-accessible');

 // Admin can put themself on a service even though the manager is beyond the reserve threshold.
 doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').click();await wait(10);
 let modal=doc.querySelector('.modal-scrim:last-child'),picker=modal.querySelector('#alStaff');
 assert.equal(picker.value,originalBio,'the existing assignment is selected when the editor opens');
 picker.value=manager.name;modal.querySelector('[data-save]').click();await wait(350);
 let week=db.unitRosters[start],a=week.assignments[date];
 assert.equal(a.Biochemistry,manager.name,'admin can manually assign themself');
 assert.equal(week.overrides[date].Biochemistry.kind,'admin-manual');
 assert.match(week.overrides[date].Biochemistry.rule,/reserve/,'the reserve exception is recorded');
 assert(doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').textContent.includes('override'),'admin exception is visible in the weekly cell');
 assert(!week.auto[date].Biochemistry,'manual assignment is no longer marked automatic');

 // Admin overrides an availability rule too; Auto-allocate policy itself is unchanged.
 doc.querySelector('[data-wcell="'+date+'|TB/Molecular"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('#alStaff').value=trainee.name;modal.querySelector('[data-save]').click();await wait(350);
 week=db.unitRosters[start];a=week.assignments[date];
 assert.equal(a['TB/Molecular'],trainee.name,'admin can manually assign a person booked for training');
 assert.equal(week.overrides[date]['TB/Molecular'].kind,'admin-manual');
 assert.match(week.overrides[date]['TB/Molecular'].rule,/training/i,'training conflict is recorded on the cell');
 assert.equal(JSON.stringify(db.workingPlans),beforePlans,'manual roster edits do not rewrite working plans');

 // Selecting two staff swaps their complete service sets, including multiple services for one person.
 doc.querySelector('[data-swap-staff]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');
 const pA=modal.querySelector('#ssPersonA'),pB=modal.querySelector('#ssPersonB');
 assert(!modal.querySelector('#ssStationA'),'the new swap flow does not ask for one station at a time');
 pA.value=uo.name;pA.dispatchEvent(new w.Event('change',{bubbles:true}));
 pB.value=other;pB.dispatchEvent(new w.Event('change',{bubbles:true}));
 const globalDates=[...modal.querySelectorAll('[data-ss-date]')],globalOtherDate=globalDates.find(x=>x.value===dates[1]);assert(globalOtherDate&&!globalOtherDate.disabled);globalOtherDate.checked=true;globalOtherDate.dispatchEvent(new w.Event('change',{bubbles:true}));
 [dates[2],dates[4]].forEach(day=>{const choice=globalDates.find(x=>x.value===day);assert(choice&&!choice.disabled,'every jointly staffed weekday can be selected');choice.checked=true;choice.dispatchEvent(new w.Event('change',{bubbles:true}));});
 assert(modal.querySelector('.modal.roster-swap-modal'),'multi-date dialogs use a bounded scrolling layout');
 assert(modal.querySelector('.modal-foot [data-swap-apply]'),'the swap action remains in the visible dialog footer after several dates are selected');
 assert(modal.querySelector('#ssPreview').textContent.includes('Reception')&&modal.querySelector('#ssPreview').textContent.includes('Hematology')&&modal.querySelector('#ssPreview').textContent.includes('Serology')&&modal.querySelector('#ssPreview').textContent.includes('4 days'),'preview shows each staff member receiving the other’s full service set on all selected dates');
 assert.equal(modal.querySelector('[data-swap-apply]').disabled,false);
 modal.querySelector('[data-swap-apply]').click();await wait(350);
 week=db.unitRosters[start];a=week.assignments[date];
 [date,dates[1],dates[2],dates[4]].forEach(day=>{
  assert.equal(week.assignments[day].Reception,other);assert.equal(week.assignments[day].Hematology,uo.name);assert.equal(week.assignments[day].Serology,uo.name,'each selected date receives the complete staff-set swap');
 });
 assert.equal(week.overrides[date].Hematology.kind,'admin-swap');assert.equal(week.overrides[date].Serology.kind,'admin-swap');
 assert.match(week.overrides[date].Hematology.rule,/UO is unattended off/);
 assert.equal(db.audit[0].action,'roster.swap.stations','the existing roster-swap audit action remains compatible');
 assert.equal(db.audit[0].actor,manager.name,'the swap audit remains attributed to the administering staff member');
 assert.match(db.audit[0].detail,/Reception/);assert.match(db.audit[0].detail,/Hematology/);assert.match(db.audit[0].detail,/Serology/);
 [date,dates[1],dates[2],dates[4]].forEach(day=>assert(!week.auto[day].Reception&&!week.auto[day].Hematology&&!week.auto[day].Serology,'every exchanged service on each selected date becomes manual'));
 assert.equal(week.assignments[date].Phlebotomy,others[2].name,'unrelated staff allocations are unchanged');

 // A Manager still sees the selected off-duty assignment and cannot bypass the hard UO check.
 w.LS.auth.user={id:'manager-user',name:'Roster Manager',role:'Manager'};
 w.LS.modules.roster.render(doc.querySelector('#roBody').parentElement,{tab:'week',month:'2026-11'});
 assert(!doc.querySelector('[data-swap-staff]'),'direct staff swaps are admin-only');
 doc.querySelector('[data-wcell="'+date+'|Hematology"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');picker=modal.querySelector('#alStaff');
 assert(!modal.querySelector('[data-allocation-mode="swap"]'),'inline staff swaps are admin-only');
 assert.equal(picker.value,uo.name,'an existing off-duty assignment remains selected for review');
 const before=week.assignments[date].Hematology;picker.value=uo.name;modal.querySelector('[data-save]').click();await wait(20);
 assert.equal(week.assignments[date].Hematology,before,'non-admin cannot use the admin override path');
 assert.equal(JSON.stringify(db.workingPlans),beforePlans);

 // The service editor swaps full service sets and allows several eligible dates in one action.
 w.LS.auth.user={id:'u1',name:manager.name,role:'Admin'};
 const inlineDate=dates[1],multiDate=dates[2],unavailableDate=dates[3],extraDate=dates[4],inlineA=others[0].name,inlineB=others[1].name,unrelated=others[2].name,inlineEligibleDates=[dates[0],inlineDate,multiDate,extraDate];
 inlineEligibleDates.forEach(day=>{
  week.assignments[day]={Reception:inlineA,Biochemistry:inlineB,Serology:inlineB,Hematology:unrelated};
  week.auto[day]=Object.assign({},week.assignments[day]);
 });
 week.assignments[unavailableDate]={Reception:inlineA,Hematology:unrelated};
 week.auto[unavailableDate]=Object.assign({},week.assignments[unavailableDate]);
 w.LS.modules.roster.render(doc.querySelector('#roBody').parentElement,{tab:'week',month:'2026-11'});
 doc.querySelector('[data-wcell="'+inlineDate+'|Reception"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');
 assert(modal.querySelector('[data-allocation-mode="swap"]'),'the service-allocation popup exposes a swap tab');
 assert(!/08:00|17:00/.test(modal.textContent),'staff chips show shift names without clock hours');
 modal.querySelector('[data-allocation-mode="swap"]').click();
 const inlineTarget=[...modal.querySelectorAll('[data-al-swap-staff]')].find(x=>x.dataset.alSwapStaff===inlineB);assert(inlineTarget,'the other assigned staff member is offered');inlineTarget.click();
 const inlineDateInputs=[...modal.querySelectorAll('[data-al-swap-date]')],otherDate=inlineDateInputs.find(x=>x.value===multiDate),invalidDate=inlineDateInputs.find(x=>x.value===unavailableDate);
 assert(otherDate&&!otherDate.disabled,'a date with both staff allocated can be selected');assert(invalidDate&&invalidDate.disabled,'a date without both staff allocations is unavailable');
 [dates[0],multiDate,extraDate].forEach(day=>{const choice=inlineDateInputs.find(x=>x.value===day);assert(choice&&!choice.disabled);choice.checked=true;choice.dispatchEvent(new w.Event('change',{bubbles:true}));});
 assert(modal.querySelector('.modal.roster-swap-modal'),'the inline multi-date swap uses a bounded scrolling layout');
 assert(modal.querySelector('.modal-foot [data-swap-apply]'),'the apply button stays in the dialog footer after selecting many dates');
 assert.equal(modal.querySelector('[data-swap-apply]').disabled,false,'the swap is ready for the selected dates');
 const preview=modal.querySelector('#alSwapPreview').textContent;
 assert(preview.includes('Biochemistry')&&preview.includes('Serology')&&preview.includes('Reception')&&preview.includes('4 days'),'preview shows the full service-set exchange on all selected dates');
 modal.querySelector('[data-swap-apply]').click();await wait(350);week=db.unitRosters[start];
 inlineEligibleDates.forEach(day=>{
  assert.equal(week.assignments[day].Reception,inlineB);assert.equal(week.assignments[day].Biochemistry,inlineA);assert.equal(week.assignments[day].Serology,inlineA);
  assert.equal(week.assignments[day].Hematology,unrelated,'unrelated service allocations remain unchanged');
  assert(!week.auto[day].Reception&&!week.auto[day].Biochemistry&&!week.auto[day].Serology,'all exchanged services become manual');
  assert.equal(week.auto[day].Hematology,unrelated,'unselected services remain automatic');
 });
 assert.equal(week.assignments[unavailableDate].Reception,inlineA,'the unselected and ineligible date stays untouched');
 console.log('roster-manual-swaps: premium allocation picker, whole-set multi-day swaps, audit metadata, manual/auto separation and role gates passed');
 }finally{await wait(100);dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
