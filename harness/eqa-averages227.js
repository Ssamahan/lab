'use strict';
const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go}=await boot('#/dash');w.LS.sync.stopLive();const S=w.LS.store,d=w.document;
 S.commit(db=>{
  db.eqa=[
   {id:'pct-90',program:'TB',code:'Q1 2024/25',scoring:'%',scorePercent:90,analytes:{TB:90}},
   {id:'pct-60',program:'TB',code:'Q2 2024/25',scoring:'%',analytes:{TB:50,MTB:70}},
   {id:'pct-zero',program:'HIV',code:'Q1 2024/25',scoring:'%',scorePercent:0,analytes:{HIV:0}},
   {id:'sd-signed-a',program:'Hematology',code:'Q1 2024/25',scoring:'SD',analytes:{WBC:1,HCT:-2,MCV:99}},
   {id:'sd-signed-b',program:'Hematology',code:'Q2 2024/25',scoring:'SD',analytes:{WBC:-3,RBC:1}},
   {id:'sd-summary',program:'Hematology',code:'Q3 2024/25',scoring:'SD',analytes:{},score:3},
   {id:'pending',program:'Serology',code:'Q1 2024/25',scoring:'SD',stage:'awaiting',analytes:{}},
   {id:'awaiting-percent-value',program:'Serology',code:'Q0 2023/24',scoring:'%',stage:'awaiting',scorePercent:100,analytes:{RPR:100}},
   {id:'awaiting-sd-values',program:'Hematology',code:'Q0 2023/24',scoring:'SD',stage:'awaiting',score:99,analytes:{WBC:-99}}
  ];
 },{action:'test'});
 const saved=JSON.stringify(S.db().eqa);
 await go('#/eqa');
 const pct=d.querySelector('[data-eqa-average="percentage"]');
 const signed=d.querySelector('[data-eqa-average="signed-sd"]');
 const absolute=d.querySelector('[data-eqa-average="absolute-sd"]');
 ok(pct&&signed&&absolute,'all-recorded averages show separate percentage, signed SD and absolute SD figures');
 ok(Number(pct&&pct.querySelector('[data-count]')?.dataset.count)===50&&pct.querySelector('.unit')?.textContent==='%',
   'percentage mean uses the three recorded percentage rounds, includes zero and excludes SD-derived percentages');
 ok(Number(signed&&signed.querySelector('[data-count]')?.dataset.count)===-0.8&&signed.textContent.includes('2 SD rounds'),
   'signed mean averages per-round signed analyte means and excludes score-only and pending rounds');
 ok(Number(absolute&&absolute.querySelector('[data-count]')?.dataset.count)===2.2&&absolute.textContent.includes('3 SD rounds')&&absolute.textContent.includes('1 score-only round'),
   'absolute SD mean includes analyte results and the score-only summary, while excluding pending results');
 const composite=d.querySelector('.kpi .kpi-label');
 ok(composite&&composite.textContent==='Composite score'&&Number(d.querySelector('.kpi .kpi-value [data-count]')?.dataset.count)===20,
   'existing latest-per-scheme composite remains distinct from the all-recorded percentage average');
 ok(Array.from(d.querySelectorAll('.card-title')).some(el=>el.textContent.includes('All-recorded EQA averages')),
   'the new averages are labelled as an all-recorded block');
 ok(!d.querySelector('[data-eqa-synthetic]'),'ordinary recorded rows do not show the synthetic-seed warning');
 ok(JSON.stringify(S.db().eqa)===saved,'calculating and viewing averages does not change saved EQA records');
 S.commit(db=>{db.eqa=[];},{action:'test'});
 await go('#/dash');await go('#/eqa');
 ok(Array.from(d.querySelectorAll('[data-eqa-average] [data-count-missing="1"]')).length===3,
   'empty averages display as missing rather than invented zeroes');
 done('eqa-averages227');
})().catch(e=>{console.error(e);process.exit(1)});
