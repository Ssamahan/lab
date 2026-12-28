'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
 const {w,dom,go}=await boot('#/training');
 try{
  const S=w.LS.store,U=w.LSU,doc=w.document;
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;
  const ids={patrick:'s5',staff:'szy5ldejuej',other:'sik67mpn5sy',manager:'s1'};
  S.db().staff=[
   {id:ids.patrick,name:'Patrick Test',status:'active',role:'Technologist',joinDate:'2020-01-01'},
   {id:ids.staff,name:'Staff Test',status:'active',role:'Technologist',joinDate:'2020-01-02'},
   {id:ids.other,name:'Other Test',status:'active',role:'Technologist',joinDate:'2020-01-03'},
   {id:ids.manager,name:'Manager Test',status:'active',role:'Laboratory Manager',duty:'manager',joinDate:'2020-01-04'}
  ];
  S.db().trainings=[];
  U.todayISO=()=>'2026-11-20';
  const order=()=>w.LS.modules.training.fifoData().map(row=>row.s.id);
  const baseline=[ids.patrick,ids.staff,ids.other,ids.manager];
  assert.deepEqual(order(),baseline,'the synthetic staff start in the manager-confirmed queue order');

  const upcoming={id:'mixed-upcoming-224',title:'Upcoming manager and staff training',location:'Kigali',
   start:'2026-11-30',end:'2026-12-02',status:'scheduled',attendees:[ids.manager],labTraining:true,
   audience:'managerAndStaff',fifoTurnProcessed:false};
  S.db().trainings=[upcoming];
  await go('#/training');
  assert.deepEqual(order(),baseline,'a future mixed-audience booking does not change queue order');
  const managerRow=[...doc.querySelectorAll('.fifo-flow .list-row')].find(row=>row.textContent.includes('Manager Test'));
  assert(managerRow&&managerRow.querySelector('.pill[title*="until the attendance day"]'),
   'the queue explains that the booking waits for recorded completion');
  U.todayISO=()=>upcoming.start;
  await go('#/training');
  assert.equal(order()[order().length-1],ids.manager,'the attendee moves to the back when the attendance day is reached');
  U.todayISO=()=>upcoming.end;
  await go('#/training');
  assert.equal(order()[order().length-1],ids.manager,'the attendee keeps their position at the back while the session is underway');
  U.todayISO=()=>U.addDays(upcoming.end,1);
  await go('#/training');
  assert.equal(upcoming.fifoTurnProcessed,true,'the scheduled session is reconciled after its end');
  const afterCompletion=order();
  assert.equal(afterCompletion[afterCompletion.length-1],ids.manager,'the attendee remains at the back once the session is completed');

  /* The November record was saved as post-only even though the Lab Manager and
     another staff member attended. Editing its audience to the new mixed option
     should make both recorded attendees count, without changing either name. */
  U.todayISO=()=>'2026-11-20';
  const legacy={id:'november-training-224',title:'November mixed training',location:'Kigali',
   start:'2026-11-16',end:'2026-11-18',status:'completed',attendees:[ids.manager,ids.staff],
   labTraining:true,audience:'manager',audienceLabel:'Laboratory Manager'};
  S.db().trainings=[
   {id:'manager-only-224',title:'Manager-only session',location:'Kigali',start:'2026-11-01',end:'2026-11-03',
    status:'completed',attendees:[ids.other],labTraining:true,audience:'manager'},
   legacy
  ];
  await go('#/training');
  assert.deepEqual(order(),baseline,'the misclassified November record and a post-only session do not affect FIFO');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.manager).last,null,
   'a non-quarterly manager-only session is not counted');

  const quarterly={id:'quarterly-cpd-224',title:'Quarterly multi-sectoral meeting for surveillance',location:'Rubavu District',
   facilityType:'Hotel',start:'2026-11-02',end:'2026-11-06',status:'completed',attendees:[ids.manager],
   labTraining:null,audience:'manager'};
  const quarterlyDuplicate={id:'quarterly-cpd-224-duplicate',title:quarterly.title.toUpperCase(),location:'Rubavu District',
   start:'2026-11-02',end:'2026-11-06',status:'completed',attendees:[ids.manager],labTraining:null,audience:'manager'};
  const quarterlyInHospital={id:'quarterly-hospital-224',title:'Quarterly meeting in hospital',location:'Musanze',
   facilityType:'Hospital',start:'2026-11-07',end:'2026-11-11',status:'completed',attendees:[ids.staff],
   labTraining:true,audience:''};
  S.db().trainings.push(quarterly,quarterlyDuplicate,quarterlyInHospital);
  await go('#/training');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.manager).last.id,quarterly.id,
   'an external quarterly meeting counts as CPD for the laboratory manager despite its manager-only audience');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.manager).counted,1,
   'the five-day CPD meeting serves one FIFO turn');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.staff).last,null,
   'a quarterly meeting hosted at a hospital does not count');
  assert.equal(order()[order().length-1],ids.manager,'the CPD attendee moves to the back after the meeting');

  await go('#/training?tab=registry');
  const legacyRow=doc.querySelector('[data-tr="'+legacy.id+'"]');assert(legacyRow,'the November record is in the registry');
  legacyRow.querySelector('[data-edit-tr]').click();await wait(20);
  const modal=doc.querySelector('.modal-scrim:last-child');assert(modal,'the existing training record opens for correction');
  const audience=modal.querySelector('#trAudience');
  assert([...audience.options].some(option=>option.value==='managerAndStaff'&&/Laboratory Manager & other lab staff/.test(option.textContent)),
   'the audience selector offers Laboratory Manager & other lab staff');
  assert(modal.querySelector('[data-att][value="'+ids.manager+'"]').checked&&modal.querySelector('[data-att][value="'+ids.staff+'"]').checked,
   'editing preserves both attendees already recorded');
  audience.value='managerAndStaff';audience.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert(modal.querySelector('[data-att][value="'+ids.manager+'"]').checked,
   'choosing the mixed audience preselects the Lab Manager');
  assert(modal.querySelector('[data-att][value="'+ids.staff+'"]').checked,
   'choosing the mixed audience preserves other staff already selected');
  assert(modal.querySelector('#trAudienceNote').textContent.includes('actually attended'),
   'the note tells the user to record actual attendees');
  modal.querySelector('[data-save]').click();await wait(120);

  const mixed=S.db().trainings.find(training=>training.id===legacy.id);
  assert(mixed,'the corrected November training remains in the registry');
  assert.equal(mixed.audience,'managerAndStaff','the combined audience is persisted');
  assert.deepEqual(new Set(mixed.attendees),new Set([ids.manager,ids.staff]),
   'the record still contains the Lab Manager and the other staff member who attended');
  assert.equal(mixed.fifoTurnProcessed,true,'the completed qualifying training is processed once');
  delete mixed.audienceLabel; // Simulate a shared-register projection that keeps the audience key only.
  await go('#/training');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.manager).last.id,mixed.id,
   'the Lab Manager\'s November attendance is counted as a FIFO turn');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.staff).last.id,mixed.id,
   'the other staff member\'s November attendance is counted as a FIFO turn');
  assert.equal(w.LS.modules.training.fifoData().find(row=>row.s.id===ids.other).counted,0,
   'the role-only session does not count for FIFO');
  assert.equal(order()[0],ids.patrick,'Patrick leads the queue after the November attendees move back');

  await go('#/training?tab=registry');
  const registryRow=doc.querySelector('[data-tr="'+mixed.id+'"]');
  assert(registryRow&&registryRow.textContent.includes('aimed at the laboratory manager & other lab staff'),
   'the registry derives the audience label from its persisted key');
  assert(!doc.querySelector('[data-tr="'+mixed.id+'"]').textContent.includes('non-lab · no FIFO turn'),
   'the mixed lab-team session is not mislabeled as non-lab');
  let exportRows=null;U.exportCSV=(filename,rows)=>{exportRows={filename,rows};};
  doc.querySelector('#trBody [data-export]').click();
  assert(exportRows,'the training registry export runs');
  const audienceColumn=exportRows.rows[0].indexOf('Audience');
  const exportedMixed=exportRows.rows.find(row=>row[0]===mixed.title);
  assert(audienceColumn>=0&&exportedMixed&&exportedMixed[audienceColumn]==='Laboratory Manager & other lab staff',
   'the CSV includes the derived mixed audience label');
  console.log('training-audience224: mixed audience, external quarterly CPD, duplicate-session handling, hospital exclusion and post-only behavior passed');
 }finally{
  dom.window.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
