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
 const assignments={[date]:{Biochemistry:originalBio,Reception:uo.name,Hematology:other,Serology:other,Phlebotomy:others[2].name,'TB/Molecular':trainee.name,Parasitology:other2}};
 db.unitRosters[start]={weekStart:start,assignments,auto:{[date]:Object.assign({},assignments[date])},overrides:{}};
 w.LS.auth.user={id:'u1',name:manager.name,role:'Admin'};
 const beforePlans=JSON.stringify(db.workingPlans),host=doc.querySelector('#roBody').parentElement;
 w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
 assert(doc.querySelector('[data-swap-stations]'),'admin sees the direct station-swap action');
 assert.equal(doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').getAttribute('role'),'button','service cells are keyboard-accessible');

 // Admin can put themself on a service even though the manager is beyond the reserve threshold.
 doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').click();await wait(10);
 let modal=doc.querySelector('.modal-scrim:last-child'),picker=modal.querySelector('#alStaff');
 assert.equal(picker.value,originalBio,'the existing assignment is selected when the editor opens');
 picker.value=manager.name;modal.querySelector('[data-save]').click();await wait(25);
 let week=db.unitRosters[start],a=week.assignments[date];
 assert.equal(a.Biochemistry,manager.name,'admin can manually assign themself');
 assert.equal(week.overrides[date].Biochemistry.kind,'admin-manual');
 assert.match(week.overrides[date].Biochemistry.rule,/reserve/,'the reserve exception is recorded');
 assert(doc.querySelector('[data-wcell="'+date+'|Biochemistry"]').textContent.includes('override'),'admin exception is visible in the weekly cell');
 assert(!week.auto[date].Biochemistry,'manual assignment is no longer marked automatic');

 // Admin overrides an availability rule too; Auto-allocate policy itself is unchanged.
 doc.querySelector('[data-wcell="'+date+'|TB/Molecular"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('#alStaff').value=trainee.name;modal.querySelector('[data-save]').click();await wait(25);
 week=db.unitRosters[start];a=week.assignments[date];
 assert.equal(a['TB/Molecular'],trainee.name,'admin can manually assign a person booked for training');
 assert.equal(week.overrides[date]['TB/Molecular'].kind,'admin-manual');
 assert.match(week.overrides[date]['TB/Molecular'].rule,/training/i,'training conflict is recorded on the cell');
 assert.equal(JSON.stringify(db.workingPlans),beforePlans,'manual roster edits do not rewrite working plans');

 // Select two people, choose one of the second person’s multiple stations, and swap only that pair.
 doc.querySelector('[data-swap-stations]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');
 const pA=modal.querySelector('#ssPersonA'),pB=modal.querySelector('#ssPersonB'),sA=modal.querySelector('#ssStationA'),sB=modal.querySelector('#ssStationB');
 pA.value=uo.name;pA.dispatchEvent(new w.Event('change',{bubbles:true}));
 pB.value=other;pB.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(sA.value,'Reception');assert(['Hematology','Serology'].includes(sB.value));sB.value='Hematology';sB.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert(modal.querySelector('#ssPreview').textContent.includes('Hematology'),'swap preview names both selected stations');
 modal.querySelector('[data-swap-apply]').click();await wait(25);
 week=db.unitRosters[start];a=week.assignments[date];
 assert.equal(a.Reception,other);assert.equal(a.Hematology,uo.name);assert.equal(a.Serology,other,'other stations remain unchanged');
 assert.equal(week.overrides[date].Hematology.kind,'admin-swap');
 assert.match(week.overrides[date].Hematology.rule,/UO is unattended off/);
 assert(!week.auto[date].Reception&&!week.auto[date].Hematology,'swapped cells become manual');
 assert.equal(week.auto[date].Serology,other,'unselected automatic assignments are preserved');

 // A Manager still sees the selected off-duty assignment and cannot bypass the hard UO check.
 w.LS.auth.user={id:'manager-user',name:'Roster Manager',role:'Manager'};
 w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
 assert(!doc.querySelector('[data-swap-stations]'),'direct station swaps are admin-only');
 doc.querySelector('[data-wcell="'+date+'|Hematology"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');picker=modal.querySelector('#alStaff');
 assert(!modal.querySelector('[data-allocation-mode="swap"]'),'inline staff swaps are admin-only');
 assert.equal(picker.value,uo.name,'an existing off-duty assignment remains selected for review');
 const before=week.assignments[date].Hematology;picker.value=uo.name;modal.querySelector('[data-save]').click();await wait(20);
 assert.equal(week.assignments[date].Hematology,before,'non-admin cannot use the admin override path');
 assert.equal(JSON.stringify(db.workingPlans),beforePlans);

 // The service editor itself exposes a one-click staff swap and shows shift names without clock hours.
 w.LS.auth.user={id:'u1',name:manager.name,role:'Admin'};
 const inlineDate=dates[1],inlineA=others[0].name,inlineB=others[1].name;
 week.assignments[inlineDate]={Reception:inlineA,Hematology:inlineB};
 week.auto[inlineDate]={Reception:inlineA,Hematology:inlineB};
 w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
 doc.querySelector('[data-wcell="'+inlineDate+'|Reception"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');
 assert(modal.querySelector('[data-allocation-mode="swap"]'),'the service-allocation popup exposes a swap tab');
 assert(!/08:00|17:00/.test(modal.textContent),'staff chips show shift names without clock hours');
 modal.querySelector('[data-allocation-mode="swap"]').click();
 const inlineTarget=[...modal.querySelectorAll('[data-al-swap-staff]')].find(x=>x.dataset.alSwapStaff===inlineB);assert(inlineTarget,'the other assigned staff member is offered');inlineTarget.click();
 assert(modal.querySelector('#alSwapServiceWrap').hidden,'a single existing service is inferred automatically');
 assert.equal(modal.querySelector('[data-swap-apply]').disabled,false,'the direct swap is ready after choosing the second staff member');
 assert(modal.querySelector('#alSwapPreview').textContent.includes('Reception')&&modal.querySelector('#alSwapPreview').textContent.includes('Hematology'),'the popup previews both exchanged allocations');
 modal.querySelector('[data-swap-apply]').click();await wait(25);
 assert.equal(week.assignments[inlineDate].Reception,inlineB);assert.equal(week.assignments[inlineDate].Hematology,inlineA);
 assert(!week.auto[inlineDate].Reception&&!week.auto[inlineDate].Hematology,'contextual swaps convert only the exchanged slots to manual');

 // A colleague with multiple service posts must choose which one to exchange.
 const multiDate=dates[2];week.assignments[multiDate]={Reception:inlineA,Hematology:inlineB,Serology:inlineB};week.auto[multiDate]={Reception:inlineA,Hematology:inlineB,Serology:inlineB};
 w.LS.modules.roster.render(host,{tab:'week',month:'2026-11'});
 doc.querySelector('[data-wcell="'+multiDate+'|Reception"]').click();await wait(10);
 modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('[data-allocation-mode="swap"]').click();
 [...modal.querySelectorAll('[data-al-swap-staff]')].find(x=>x.dataset.alSwapStaff===inlineB).click();
 assert.equal(modal.querySelector('#alSwapServiceWrap').hidden,false,'multiple assigned services are shown for an explicit choice');
 assert.equal(modal.querySelector('[data-swap-apply]').disabled,true,'the service choice is required before swapping');
 const swapPost=modal.querySelector('#alSwapService');swapPost.value='Hematology';swapPost.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(modal.querySelector('[data-swap-apply]').disabled,false);modal.querySelector('[data-swap-apply]').click();await wait(25);
 assert.equal(week.assignments[multiDate].Reception,inlineB);assert.equal(week.assignments[multiDate].Hematology,inlineA);assert.equal(week.assignments[multiDate].Serology,inlineB,'unselected allocations stay with their original staff member');
 console.log('roster-manual-swaps: premium allocation picker, contextual staff swaps, audit metadata, manual/auto separation and role gates passed');
 }finally{await wait(100);dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
