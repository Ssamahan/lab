'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

(async()=>{
  const {dom,w,go}=await boot('#/dash');
  try{
    w.LS.sync.stopLive();
    const S=w.LS.store, downloads=[];
    S.commit(db=>{
      db.eqa=[{
        id:'eqa-export-zero',program:'HIV',code:'Q1 2026/27',stage:'scored',scoring:'%',
        score:0,scorePercent:0,overall:'Fail',delivered:'2026-07-01',tested:'2026-07-03',
        scorePublished:'2026-07-10',analytes:{HIV:0},syntheticDemo:true,note:'Synthetic demonstration only; not a provider report.'
      }];
    },{action:'test.eqa.export'});
    const oldExport=w.LSU.exportCSV;
    w.LSU.exportCSV=(...args)=>downloads.push(args);

    for(const [route,expectedTab] of [['#/eqa','scorecard'],['#/eqa?tab=sd','sd'],['#/eqa?tab=cqi','cqi']]){
      await go(route);
      assert.equal(w.document.querySelector('[data-eqa-tab].on')?.dataset.eqaTab,expectedTab,
        'the requested EQA/PT tab should be active at '+route);
      const button=w.document.querySelector('#app [data-export]');
      assert(button,'the header export action is present on '+expectedTab);
      assert.equal(typeof button.onclick,'function','the header export action is wired on '+expectedTab);
      button.click();
      assert.equal(downloads.length,expectedTab==='scorecard'?1:expectedTab==='sd'?2:3,
        'the header export works on '+expectedTab);
      const [name,rows,meta]=downloads.at(-1);
      assert.match(name,/^eqa-pt-scores-.*\.csv$/);
      assert.equal(rows[1][0],'HIV');
      assert.equal(rows[1][1],'Q1 2026/27');
      assert.equal(rows[1][10],0,'a recorded zero percent must remain zero in the CSV');
      assert.equal(rows[0][rows[0].length-2],'Data provenance');
      assert.equal(rows[1][rows[1].length-2],'Synthetic demo — not provider-reported');
      assert.equal(rows[1][rows[1].length-1],'Synthetic demonstration only; not a provider report.');
      assert.equal(meta.title,'EQA / PT scorecard');
    }
    w.LSU.exportCSV=oldExport;
    console.log('eqa-export-ui228: header CSV export works from scorecard, direct SD-trends and CQI routes; zero scores are retained');
  }finally{
    dom.window.close();
  }
})().catch(e=>{console.error(e);process.exit(1);});
