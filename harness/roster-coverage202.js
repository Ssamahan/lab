'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {w,dom}=await boot('#/roster');
 try{
  w.LS.sync.stopLive();const S=w.LS.store,doc=w.document,db=S.db();
  const dates=['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-26','2026-12-28','2026-12-29','2026-12-30'];
  const people=[
   {id:'coverage202-trainee-a',name:'Coverage trainee A'},
   {id:'coverage202-trainee-b',name:'Coverage trainee B'},
   {id:'coverage202-worker-a',name:'Coverage worker A'},
   {id:'coverage202-worker-b',name:'Coverage worker B'},
   {id:'coverage202-worker-c',name:'Coverage worker C'},
   {id:'coverage202-worker-d',name:'Coverage worker D'}
  ];
  const inactiveTrainee={id:'coverage202-inactive-trainee',name:'Coverage inactive trainee'};
  people.forEach(person=>db.staff.push({...person,status:'active',role:'Laboratory Technologist'}));
  db.staff.push({...inactiveTrainee,status:'exited',role:'Laboratory Technologist'});
  db.trainings=[
   {id:'coverage202-two-staff-a',title:'Two-staff training A',start:'2026-12-22',end:'2026-12-23',status:'scheduled',attendees:[people[0].id,people[1].id]},
   {id:'coverage202-one-staff',title:'One-staff training',start:'2026-12-24',end:'2026-12-24',status:'scheduled',attendees:[people[0].id]},
   {id:'coverage202-cancelled',title:'Cancelled two-staff training',start:'2026-12-29',end:'2026-12-29',status:'cancelled',attendees:[people[0].id,people[1].id]},
   {id:'coverage202-one-active-one-exited',title:'One active and one exited trainee',start:'2026-12-30',end:'2026-12-30',status:'scheduled',attendees:[people[0].id,inactiveTrainee.id]}
  ];
  db.workingPlans['2026-12']={primary:{dates,staff:[
   {id:people[0].id,name:people[0].name,codes:['','D','D','D','','','','D']},
   {id:people[1].id,name:people[1].name,codes:['','D','D','','','','','']},
   {id:people[2].id,name:people[2].name,codes:['D','D','D','D','D','D','D','D']},
   {id:people[3].id,name:people[3].name,codes:['D','D','D','D','','','D','D']},
   {id:people[4].id,name:people[4].name,codes:['D','D','','D','','','D','D']},
   {id:people[5].id,name:people[5].name,codes:['D','','','','','','','']},
   {id:inactiveTrainee.id,name:inactiveTrainee.name,codes:['','','','','','','','D']}
  ],meta:{}},versions:[]};
  db.workingPlans['2026-11']={primary:{dates:['2026-11-02'],staff:[{name:'A',codes:['D']},{name:'B',codes:['D']}],meta:{}},versions:[]};
  const before=JSON.stringify({workingPlans:db.workingPlans,staff:db.staff,trainings:db.trainings}),pending=S.pendingChanges();
  /* Repaint even when December is already selected; the plans above were seeded directly. */
  doc.querySelector('[data-nav="0"]').click();await wait(10);
  let guard=0;while(!doc.querySelector('[data-nav="0"]').textContent.includes('Dec')&&guard++<15){doc.querySelector('[data-nav="1"]').click();await wait(10);}
  const review=doc.querySelector('[data-coverage-review]');assert(review);
  assert.match(review.textContent,/4 days under-covered/);
  assert.match(review.textContent,/23 Dec 2026 — 2 of 3 day staff/);
  assert.match(review.textContent,/24 Dec 2026 — 3 of 4 day staff/);
  assert.match(review.textContent,/29 Dec 2026 — 3 of 4 day staff/);
  assert.match(review.textContent,/30 Dec 2026 — 3 of 4 day staff/);
  assert.doesNotMatch(review.textContent,/21 Dec 2026 —/);
  assert.doesNotMatch(review.textContent,/22 Dec 2026 —/);
  assert.doesNotMatch(review.textContent,/26 Dec 2026 —/);
  assert.doesNotMatch(review.textContent,/28 Dec 2026 —/);
  assert.match(review.textContent,/Night coverage is checked separately: 8 dates/);
  assert.match(review.textContent,/November 2026: 1 ordinary weekdays · average 2.0 day staff · 1 below the day threshold · 1 with exactly 2/);
  assert.match(review.textContent,/exactly two unique active staff are scheduled for training/);
  const dayCell=iso=>doc.querySelector('.cal tfoot tr:nth-child(1) td[data-date="'+iso+'"]');
  assert.equal(dayCell('2026-12-22').textContent,'3');assert.match(dayCell('2026-12-22').dataset.tip,/3 of 3 required/);
  assert(!dayCell('2026-12-22').classList.contains('low'),'three remaining day staff meet the adjusted threshold for two trainees');
  assert.equal(dayCell('2026-12-23').textContent,'2');assert.match(dayCell('2026-12-23').dataset.tip,/2 of 3 required/);
  assert(dayCell('2026-12-23').classList.contains('low'),'two remaining day staff are under-covered with two trainees');
  assert(dayCell('2026-12-24').classList.contains('low'),'one trainee does not activate the two-staff adjustment');
  assert(dayCell('2026-12-29').classList.contains('low'),'a cancelled two-staff training does not activate the adjustment');
  assert.equal(dayCell('2026-12-30').textContent,'3');assert.match(dayCell('2026-12-30').dataset.tip,/3 of 4 required/);
  assert(dayCell('2026-12-30').classList.contains('low'),'one active plus one exited attendee is not two active training attendees');
  const holidayDay=dayCell('2026-12-28');
  assert.equal(holidayDay.textContent,'1','one day worker is sufficient for a weekday public holiday minimum');assert(!holidayDay.classList.contains('low'),'one public-holiday day worker is not flagged as understaffed');
  assert(doc.querySelector('.cal thead [data-date="2026-12-28"].holiday'),'the one-person minimum assertion covers an observed weekday public holiday, not just a weekend');
  assert(doc.querySelector('.cal thead [data-date="2026-12-26"].missing-night'),'a plan date without any N or DN duty is marked missing night cover');
  assert(doc.querySelector('.cal tfoot tr:nth-child(2) td[data-date="2026-12-26"].missing-night[data-missing-night="true"]'),'the night footer marks zero assigned night staff');
  assert(doc.querySelector('.cov-grid .cov-cell[data-tip*="2026-12-26"].missing-night'),'the coverage summary also gives zero-night dates the red exception style');
  assert.equal(JSON.stringify({workingPlans:db.workingPlans,staff:db.staff,trainings:db.trainings}),before);assert.equal(S.pendingChanges(),pending);
  console.log('roster-coverage202: training-adjusted weekday thresholds, dates, holidays, unique staff, separate nights, comparison and no writes passed');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
