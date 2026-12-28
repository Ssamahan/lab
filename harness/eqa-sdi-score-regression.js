'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
 const {w,dom,go,errors}=await boot('#/dash');
 try{
  w.LS.sync.stopLive();
  const S=w.LS.store,db=S.db(),doc=w.document;
  /* The latest provider record shown on the user's dashboard: its stored summary
     is 0.9 SD, but the largest analyte z-score is 1.2 and the verdict is Pass. */
  const biochemistry={id:'biochem-q2-2026-27',program:'Biochemistry',code:'Q2 2026/27',
   scoring:'SD',score:'0.9',scorePercent:null,overall:'Pass',delivered:'2026-10-10',reported:'2026-10-13',
   analytes:{ALT:0.5,Glucose:1.2,Creatinine:0.8}};
  const biochemistryOlder={id:'biochem-q4-2025-26',program:'Biochemistry',code:'Q4 2025/2026',
   scoring:'SD',score:'0.9',overall:'Pass',delivered:'2026-05-28',reported:'2026-05-29',analytes:{ALT:1.5,Glucose:0.8}};
  const hematology={id:'hematology-q1-2026-27',program:'Hematology',code:'Q1 2026/27',
   scoring:'SD',score:'0.6',overall:'Pass',delivered:'2026-07-17',reported:'2026-07-20',analytes:{WBC:0.8,HGB:0.5}};
  const hematologyOlder={id:'hematology-q4-2025-26',program:'Hematology',code:'Q4 2025/2026',
   scoring:'SD',score:'0.3',overall:'Pass',delivered:'2026-05-28',reported:'2026-05-29',analytes:{WBC:0.7,HGB:0.2}};
  const hiv={id:'hiv-q2-2026-27',program:'HIV',code:'Q2 2026/27',scoring:'%',scorePercent:98,
   overall:'Pass',delivered:'2026-10-10',reported:'2026-10-12',analytes:{HIV:98}};
  const tb={id:'tb-q2-2026-27',program:'TB',code:'Q2 2026/27',scoring:'%',scorePercent:100,
   overall:'Pass',delivered:'2026-10-10',reported:'2026-10-12',analytes:{'MTB GeneXpert':100}};
  const tbOlder=[
   {id:'tb-q3-2025-26',program:'TB',code:'Q3 2025/26',scoring:'%',scorePercent:100,overall:'Pass',reported:'2026-05-06',analytes:{TB:100}},
   {id:'tb-q1-2025-26',program:'TB',code:'Q1 2025/26',scoring:'%',scorePercent:100,overall:'Pass',reported:'2025-12-16',analytes:{TB:100}},
   {id:'tb-q1-2024-25a',program:'TB',code:'Q1 2024/25',scoring:'%',scorePercent:100,overall:'Pass',reported:'2024-09-16',analytes:{TB:100}},
   {id:'tb-q1-2024-25b',program:'TB',code:'Q1 2024/25',scoring:'%',scorePercent:100,overall:'Pass',reported:'2024-09-16',analytes:{TB:100}}
  ];
  const serology={id:'serology-q1-2026-27',program:'Serology',code:'Q1 2026/27',
   scoring:'SD',score:'0.4',overall:'Pass',delivered:'2026-07-15',reported:'2026-07-18',analytes:{Serology:0.5}};
  const biochemistryPending={id:'biochem-q3-pending',program:'Biochemistry',code:'Q3 2026/27',scoring:'SD',
   stage:'awaiting',delivered:'2026-12-23',reported:null,analytes:{}};
  const hematologyPending={id:'hematology-q3-pending',program:'Hematology',code:'Q3 2026/27',scoring:'SD',
   stage:'awaiting',delivered:'2026-12-23',reported:null,analytes:{}};
  const tbPending={id:'tb-q1-pending',program:'TB',code:'Q1 2026/27',scoring:'%',stage:'awaiting',
   delivered:'2026-09-07',reported:null,analytes:{}};
  db.eqa=[biochemistryPending,hematologyPending,tbPending,biochemistry,biochemistryOlder,
   hematology,hematologyOlder,hiv,tb,...tbOlder,serology];
  const eqaBefore=JSON.stringify(db.eqa);
  await go('#/dash');

  assert.equal(S.eqaScoreOf(biochemistry),100,
   'the latest Biochemistry SDI round is satisfactory at max |z| 1.2; do not map its 0.9 summary linearly to 70.3');
  assert.equal(S.eqaScoreOf({program:'Biochemistry',scoring:'SD',analytes:{A:2,B:-1.5}}),100,'|z| = 2 remains acceptable');
  assert.equal(S.eqaScoreOf({program:'Biochemistry',scoring:'SD',analytes:{A:2.5,B:-1.5}}),50,'2 < max |z| < 3 is the review band');
  assert.equal(S.eqaScoreOf({program:'Biochemistry',scoring:'SD',analytes:{A:3}}),0,'max |z| ≥ 3 is the unsatisfactory band');
  assert.equal(S.eqaScoreOf({program:'TB',scoring:'%',analytes:{A:'98',B:'100'}}),99,'percent-only analyte results remain percentages');
  assert.equal(S.eqaScoreOf({program:'TB',scoring:'%',score:98,analytes:{}}),null,'a percent-labelled summary without percent data is missing, not an SDI score');
  assert.equal(S.eqaScoreOf({program:'Hematology',scoring:'SD',analytes:{WBC:1,MCV:99}}),100,'the existing hematology MCV exclusion remains in force');
  assert.equal(S.eqaScoreOf(tbPending),null,'awaiting results are not scored');

  const latest=S.eqaLatest();
  assert.equal(Object.keys(latest).length,5,'the composite has five schemes with a scored result');
  assert.equal(latest.Biochemistry.id,biochemistry.id,'latest scored Biochemistry uses the report date, not lexicographic quarter-code order');
  assert.equal(latest.Hematology.id,hematology.id,'a newer awaiting Hematology round does not hide the last scored round');
  assert.equal(latest.TB.id,tb.id,'latest scored TB uses the report date, not lexicographic quarter-code order');
  const series=S.eqaSeries('__all');
  assert(!series.some(row=>['biochem-q3-pending','hematology-q3-pending','tb-q1-pending'].includes(row.id)),
   'awaiting rounds do not enter the scored series');
  assert.equal(series[series.length-1].id,biochemistry.id,'the Biochemistry report is the latest scored round by actual report date');
  assert.equal(series[series.length-1].score,100,'the shared dashboard score uses the provider SDI acceptance band');
  const latestCard=doc.querySelector('[data-kpi="eqa"]');
  assert(latestCard,'the dashboard latest-result card is rendered');
  assert.equal(latestCard.querySelector('.cc-kpi-value').textContent,'100%','the latest EQA/PT card no longer displays the computed 70.3%');
  assert.match(latestCard.querySelector('.cc-kpi-note').textContent,/Biochemistry · 2026-10-13 · max \|z\| 1\.2/,
   'the dashboard cites the recorded date and maximum analyte z-score behind the band');

  await go('#/eqa');
  const percent=doc.querySelector('[data-eqa-average="percentage"] [data-count]');
  const composite=doc.querySelector('.kpi .kpi-value [data-count]');
  assert(percent&&Number(percent.dataset.count)===99.7,'the percentage-only average remains 99.7% across six scored rounds');
  assert(composite&&Number(composite.dataset.count)===99.6,'latest-per-scheme composite remains 99.6% across five schemes');
  assert.notEqual(Number(percent.dataset.count),Number(composite.dataset.count),
   'the percentage-only average and latest-per-scheme composite remain distinct measures');
  assert.match(doc.body.textContent,/Maximum \|z\|/,'the raw SDI maximum is labelled as a z-score, not a percentage');
  const maxZKpi=[...doc.querySelectorAll('.kpi')].find(card=>card.querySelector('.kpi-label')?.textContent==='Maximum |z|');
  assert(maxZKpi&&maxZKpi.querySelector('.unit')?.textContent==='SD','the raw maximum is explicitly shown in SD units');
  assert.equal(JSON.stringify(db.eqa),eqaBefore,'viewing and calculating scores does not alter provider records');
  assert.equal(errors.length,0,'no runtime errors: '+errors.join(' | '));
  console.log('eqa-sdi-score-regression: provider SDI bands, report-date latest round, dashboard evidence, distinct averages and composites, and no record writes passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
