'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {w,dom}=await boot('#/roster');
 try{
  w.LS.sync.stopLive();const S=w.LS.store,doc=w.document,db=S.db();
  const dates=['2026-12-21','2026-12-22','2026-12-26','2026-12-28'];
  db.workingPlans['2026-12']={primary:{dates,staff:[{name:'Kelvin',codes:['D','D','D','D']},{name:'A',codes:['D','D','','']},{name:'B',codes:['D','D','','']},{name:'C',codes:['D','','','']},{name:'C',codes:['D','','','']}],meta:{}},versions:[]};
  db.workingPlans['2026-11']={primary:{dates:['2026-11-02'],staff:[{name:'A',codes:['D']},{name:'B',codes:['D']}],meta:{}},versions:[]};
  const before=JSON.stringify(db.workingPlans),pending=S.pendingChanges();
  /* Repaint even when December is already selected; the plans above were seeded directly. */
  doc.querySelector('[data-nav="0"]').click();await wait(10);
  let guard=0;while(!doc.querySelector('[data-nav="0"]').textContent.includes('Dec')&&guard++<15){doc.querySelector('[data-nav="1"]').click();await wait(10);}
  const review=doc.querySelector('[data-coverage-review]');assert(review);assert.match(review.textContent,/1 day under-covered/);assert.match(review.textContent,/22 Dec 2026 — 3 of 4/);assert.doesNotMatch(review.textContent,/21 Dec 2026 —/);assert.doesNotMatch(review.textContent,/26 Dec 2026 —/);assert.doesNotMatch(review.textContent,/28 Dec 2026 —/);assert.match(review.textContent,/Night coverage is checked separately: 4 dates/);assert.match(review.textContent,/November 2026: 1 ordinary weekdays · average 2.0 day staff · 1 below 4 · 1 with exactly 2/);
  const holidayDay=doc.querySelector('.cal tfoot tr:nth-child(1) td[data-date="2026-12-28"]');
  assert.equal(holidayDay.textContent,'1','one day worker is sufficient for a weekday public holiday minimum');assert(!holidayDay.classList.contains('low'),'one public-holiday day worker is not flagged as understaffed');
  assert(doc.querySelector('.cal thead [data-date="2026-12-28"].holiday'),'the one-person minimum assertion covers an observed weekday public holiday, not just a weekend');
  assert(doc.querySelector('.cal thead [data-date="2026-12-26"].missing-night'),'a plan date without any N or DN duty is marked missing night cover');
  assert(doc.querySelector('.cal tfoot tr:nth-child(2) td[data-date="2026-12-26"].missing-night[data-missing-night="true"]'),'the night footer marks zero assigned night staff');
  assert(doc.querySelector('.cov-grid .cov-cell[data-tip*="2026-12-26"].missing-night'),'the coverage summary also gives zero-night dates the red exception style');
  assert.equal(JSON.stringify(db.workingPlans),before);assert.equal(S.pendingChanges(),pending);
  console.log('roster-coverage202: day thresholds, dates, holidays, unique staff, separate nights, comparison and no writes passed');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
