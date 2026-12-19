'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
 const {w,dom,go}=await boot('#/training');
 try{
  const doc=w.document,S=w.LS.store,U=w.LSU;
  w.LS.sync.stopLive();w.LS.auth.guard=()=>true;U.todayISO=()=>'2026-10-20';
  const date=offset=>U.addDays(U.todayISO(),offset),attendee=S.activeStaff()[0].id;
  S.db().trainings=[
   {id:'trainer-edit-220',title:'Edit target session',organizer:'RBC',location:'Kigali',start:'2026-10-10',end:'2026-10-11',status:'completed',attendees:[attendee],certificateGiven:false,certificate:'',labTraining:true},
   {id:'trainer-certified-220',title:'Certified session',organizer:'RBC',location:'Kigali',start:'2026-10-08',end:'2026-10-09',status:'completed',attendees:[attendee],certificateGiven:true,certificate:'Certificate issued',labTraining:true},
   {id:'sort-oldest-220',title:'Sort order oldest',start:'2022-01-01',end:'2022-01-02',status:'completed',attendees:[],certificateGiven:false},
   {id:'sort-recent-220',title:'Sort order recent',start:date(-3),end:date(-2),status:'completed',attendees:[],certificateGiven:false},
   {id:'sort-future-later-220',title:'Sort order future later',start:date(10),end:date(12),status:'scheduled',attendees:[],certificateGiven:false},
   {id:'sort-future-soon-220',title:'Sort order future soon',start:date(2),end:date(4),status:'scheduled',attendees:[],certificateGiven:false}
  ];
  await go('#/training');
  const showRegistry=async()=>{doc.querySelector('[data-tr-tab="registry"]').click();await wait(30);};
  const latestDrawer=()=>Array.from(doc.querySelectorAll('.drawer')).pop();
  await showRegistry();

  let row=doc.querySelector('[data-tr="trainer-edit-220"]');assert(row,'the existing training is in the registry');
  assert(!row.textContent.includes('Trainer:'),'an empty trainer is not represented as missing');
  assert(!/not certified|uncertified/i.test(row.textContent),'a session without a certificate has no uncertified badge');
  row.click();await wait(20);
  let drawer=latestDrawer();assert(drawer,'the training details drawer opens');
  assert(!drawer.textContent.includes('Trainer'),'the drawer omits an empty trainer section');
  assert(drawer.querySelector('.list-row .lr-title'),'the test session attendee is visible in the drawer');
  assert(!/not certified|uncertified/i.test(drawer.textContent),'attendees on a session without certificates are not labelled uncertified');
  let printed='';U.printDoc=(title,body,options)=>{printed=options.meta;};
  drawer.querySelector('[data-print]').click();
  assert(!printed.includes('Trainer'),'the printout omits trainer metadata when none was recorded');
  drawer.querySelector('[data-close]').click();await wait(20);

  row=doc.querySelector('[data-tr="trainer-edit-220"]');row.querySelector('[data-edit-tr]').click();await wait(20);
  let modal=doc.querySelector('.modal-scrim:last-child');assert(modal,'the edit form opens');
  let trainerInput=modal.querySelector('#trTrainer');assert(trainerInput,'the edit form exposes a Trainer field');
  assert.equal(trainerInput.hasAttribute('required'),false,'trainer stays optional when editing');
  assert.equal(trainerInput.value,'','a blank trainer remains blank in the edit field');
  trainerInput.value='Dr. Aline M.';modal.querySelector('[data-save]').click();await wait(80);
  let record=S.db().trainings.find(t=>t.id==='trainer-edit-220');assert.equal(record.trainer,'Dr. Aline M.','saving the edit persists the trainer');
  await showRegistry();row=doc.querySelector('[data-tr="trainer-edit-220"]');
  assert(row.textContent.includes('Trainer: Dr. Aline M.'),'the registry displays the newly saved trainer');
  assert(!/not certified|uncertified/i.test(row.textContent),'no-certificate sessions still hide uncertified labels');
  row.click();await wait(20);drawer=latestDrawer();
  assert(drawer.textContent.includes('Trainer')&&drawer.textContent.includes('Dr. Aline M.'),'the drawer displays the saved trainer');
  printed='';drawer.querySelector('[data-print]').click();
  assert(printed.includes('Trainer: Dr. Aline M.'),'the attendance printout includes the saved trainer');
  drawer.querySelector('[data-close]').click();await wait(20);
  doc.querySelector('[data-tr-tab="history"]').click();await wait(30);
  const historyTitle=Array.from(doc.querySelectorAll('#trBody .small.strong')).find(node=>node.textContent==='Edit target session');
  assert(historyTitle&&historyTitle.parentElement.querySelector('.xs.faint').textContent.includes('Trainer: Dr. Aline M.'),
   'training history displays the saved trainer');
  doc.querySelector('[data-tr-tab="registry"]').click();await wait(30);
  const search=doc.querySelector('#trSearch');search.value='aline';search.dispatchEvent(new w.Event('input',{bubbles:true}));await wait(300);
  assert(doc.querySelector('[data-tr="trainer-edit-220"]'),'saved trainer names are searchable');
  search.value='';search.dispatchEvent(new w.Event('input',{bubbles:true}));await wait(300);

  row=doc.querySelector('[data-tr="trainer-edit-220"]');row.querySelector('[data-edit-tr]').click();await wait(20);
  modal=doc.querySelector('.modal-scrim:last-child');trainerInput=modal.querySelector('#trTrainer');
  assert.equal(trainerInput.value,'Dr. Aline M.','editing again shows the saved trainer');
  trainerInput.value='';modal.querySelector('[data-save]').click();await wait(80);
  record=S.db().trainings.find(t=>t.id==='trainer-edit-220');assert.equal(record.trainer,'','clearing the trainer is allowed');
  await showRegistry();row=doc.querySelector('[data-tr="trainer-edit-220"]');
  assert(!row.textContent.includes('Trainer:'),'clearing the trainer removes its registry label');

  doc.querySelector('[data-schedule]').click();await wait(20);
  modal=doc.querySelector('.modal-scrim:last-child');assert(modal,'the create form opens');
  trainerInput=modal.querySelector('#trTrainer');assert(trainerInput,'the create form exposes a Trainer field');
  assert.equal(trainerInput.hasAttribute('required'),false,'trainer stays optional when creating');
  modal.querySelector('#trTitle').value='Optional session';
  modal.querySelector('#trStatus').value='completed';
  modal.querySelector('#trStart').value=date(-6);modal.querySelector('#trEnd').value=date(-5);
  trainerInput.value='';modal.querySelector('[data-save]').click();await wait(80);
  const optional=S.db().trainings.find(t=>t.title==='Optional session');assert(optional,'a session saves without a trainer');
  assert.equal(optional.trainer,'','an absent trainer is saved as a blank optional value');
  await showRegistry();row=doc.querySelector('[data-tr="'+optional.id+'"]');
  assert(!row.textContent.includes('Trainer:'),'the registry does not imply a trainer is missing');
  row.click();await wait(20);drawer=latestDrawer();
  assert(!drawer.textContent.includes('Trainer'),'the details omit the empty trainer field');
  assert(!/not certified|uncertified/i.test(drawer.textContent),'the details do not call attendees uncertified when no certificate was issued');
  drawer.querySelector('[data-close]').click();await wait(20);
  doc.querySelector('[data-tr-tab="history"]').click();await wait(30);
  const optionalHistoryTitle=Array.from(doc.querySelectorAll('#trBody .small.strong')).find(node=>node.textContent==='Optional session');
  assert(optionalHistoryTitle&&!optionalHistoryTitle.parentElement.querySelector('.xs.faint').textContent.includes('Trainer:'),
   'history does not imply that an unrecorded trainer is missing');
  await showRegistry();

  const certifiedRow=doc.querySelector('[data-tr="trainer-certified-220"]');
  assert(certifiedRow.textContent.includes('Certified'),'an issued certificate remains visible');
  certifiedRow.click();await wait(20);drawer=latestDrawer();
  assert(drawer.querySelector('.list-row .pill.teal'),'attendees remain labelled when a certificate was issued');
  drawer.querySelector('[data-close]').click();await wait(20);

  let exportRows=null;U.exportCSV=(filename,rows)=>{exportRows={filename,rows};};
  doc.querySelector('[data-export]').click();assert(exportRows,'the training CSV export runs');
  const trainerColumn=exportRows.rows[0].indexOf('Trainer'),certificateColumn=exportRows.rows[0].indexOf('Certificate');
  assert(trainerColumn>=0&&certificateColumn>=0,'CSV has Trainer and Certificate columns');
  const exportedOptional=exportRows.rows.find(values=>values[0]==='Optional session');
  assert.equal(exportedOptional[trainerColumn],'','CSV keeps an unrecorded trainer cell blank');
  assert.equal(exportedOptional[certificateColumn],'','CSV keeps a no-certificate cell blank');

  search.value='sort order';search.dispatchEvent(new w.Event('input',{bubbles:true}));await wait(300);
  const ordered=Array.from(doc.querySelectorAll('#trBody [data-tr]')).map(item=>item.dataset.tr);
  assert.deepEqual(ordered,['sort-future-soon-220','sort-future-later-220','sort-recent-220','sort-oldest-220'],
   'registry places the nearest upcoming session first, then recent records through the oldest');
  assert(doc.querySelector('[data-tr="sort-future-soon-220"]').textContent.includes('Upcoming'),
   'a future planned session is marked Upcoming');
  assert(doc.querySelector('[data-tr="sort-recent-220"]').textContent.includes('Completed'),
   'past sessions retain their completed status');

  console.log('training-trainer220: trainer edit/create/clear, blank certificate labels, upcoming status and registry order passed');
 }finally{
  await wait(60);dom.window.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
