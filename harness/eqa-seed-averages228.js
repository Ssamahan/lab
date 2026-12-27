'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

(async()=>{
  const {dom,w}=await boot('#/eqa');
  try{
    w.LS.sync.stopLive();
    const S=w.LS.store,d=w.document,eqa=S.db().eqa||[];
    const metric=key=>d.querySelector('[data-eqa-average="'+key+'"]');
    const value=key=>Number(metric(key)?.querySelector('[data-count]')?.dataset.count);
    assert.equal(eqa.length,14,'the factory EQA seed contains seven percentage and seven SD rounds');
    assert.equal(value('percentage'),99.7,'seven percentage rounds reproduce the screenshot mean');
    assert.equal(value('signed-sd'),0.4,'seven signed SD round means reproduce the screenshot mean');
    assert.equal(value('absolute-sd'),0.5,'seven absolute SD round means reproduce the screenshot mean');
    assert(metric('percentage').textContent.includes('7 scored percentage rounds'));
    assert(metric('signed-sd').textContent.includes('7 SD rounds with signed analyte results'));
    assert(metric('absolute-sd').textContent.includes('7 SD rounds with results'));
    assert(d.querySelector('[data-eqa-synthetic]')?.textContent.includes('not provider-reported results'),
      'the dashboard visibly warns that its seed averages include synthetic rounds');
    assert(eqa.every(round=>round.syntheticDemo===true&&round.note==='Synthetic demonstration only; not a provider report.'),
      'each sample row is explicitly marked synthetic, not a real provider report');
    assert.match(w.LS_SEED.meta.provenance,/EQA\/PT rounds in this factory seed are synthetic demonstrations/);
    assert.match(S.settings().provenance,/Factory-seed EQA\/PT rounds are synthetic demonstrations/);
    console.log('eqa-seed-averages228: factory seed shows 99.7%, 0.4 signed SD and 0.5 absolute SD across seven synthetic rounds per metric');
  }finally{
    dom.window.close();
  }
})().catch(e=>{console.error(e);process.exit(1);});
