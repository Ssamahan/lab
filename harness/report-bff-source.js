/* Regression: the server-backed production build must show an official workbook
   month without copying it into the shared register. The November workbook row is
   partial (one unmapped, fifteen unclear), while the current register contains only
   an empty November draft. */
'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
 const {w,dom,go}=await boot('#/dash',{authProvider:'supabase-bff'});
 try{
  const S=w.LS.store,SY=w.LS.sync,calls=[];
  SY.stopLive();S.clearPending();
  S.commit(db=>{
   db.reporting=db.reporting||{lines:[],months:{}};
   db.reporting.months['2026-10']={month:'2026-10',meta:{},values:{x64:{total:1234},m1:{pos:2,neg:11}},blood:{},notes:'October stays as recorded'};
   db.reporting.months['2026-11']={month:'2026-11',meta:{},values:{},blood:{},notes:''};
  },{action:'test.seed',entity:'reporting'});
  S.clearPending();
  const savedNov=JSON.stringify(S.reportLocalMonth('2026-11'));
  const savedOct=JSON.stringify(S.reportLocalMonth('2026-10'));
  const pending=S.pendingChanges();
  const workbookNov={
   month:'2026-11',
   meta:{source:'District monthly workbook',tab:'month:2026-11',sourceStatus:'partial',
    rowCount:77,sourceWarningCount:0,unmappedCount:1,unclearCount:15},
   values:{m1:{pos:1,neg:92,a0:63,a1:30},s1:{total:280},x64:{total:1364},oK:{pos:0,neg:226}},
   blood:{},sourceReview:[]
  };
  const workbookOct={
   month:'2026-10',
   meta:{source:'District monthly workbook',tab:'month:2026-10',workbookTab:'Oct 26',
    sourceStatus:'ok',rowCount:77,sourceWarningCount:0,unmappedCount:0,unclearCount:0,catchment:115897},
   population:{value:115897,sourceCell:'B14',tab:'Oct 26',status:'stated'},
   values:{x64:{total:1400},m1:{pos:3,neg:14}},blood:{},sourceReview:[]
  };
  w.LS.auth.user={id:'server-kelvin',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};
  w.LS.authAdapter.hasServerSession=()=>true;
  w.LSBff={rest:async(path,options)=>{
   calls.push({path,options});
   return {ok:true,status:200,json:async()=>[
    {ym:'2026-10',data:workbookOct,updated_at:'2026-12-01T00:00:00Z'},
    {ym:'2026-11',data:workbookNov,updated_at:'2026-12-10T19:05:40Z'}
   ]};
  }};

  await SY.vaultMerge();
  assert.equal(calls.length,1,'the report source is fetched through the same-origin BFF');
  assert.equal(calls[0].path,'lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100');
  assert.equal(S.reportMonthSource('2026-11'),'cloud','the November month resolves to the official cloud row');
  const november=S.reportMonth('2026-11');
  assert.equal(november.values.x64.total,1364,'mapped imported values are shown, not the empty local draft');
  assert.equal(november.values.m1.pos,1,'the partial review state does not suppress matched positives');
  assert.equal(november.values.m1.neg,92,'the partial review state does not suppress matched negatives');
  assert.equal(november.values.s1.total,280,'mapped stool totals remain visible');
  assert.equal(S.reportPopulation('2026-11').status,'missing',
   'the current official aggregate omits population metadata; the read-only view does not invent a denominator');
  assert.equal(november.meta.sourceStatus,'partial','the incomplete source stays marked for review');
  assert.equal(november.meta.unmappedCount,1);
  assert.equal(november.meta.unclearCount,15);
  assert.ok(november._sourceView==='workbook-copy'&&november._sourceViewLocalState==='blank',
   'the read-only official figures are overlaid on the blank local month');

  await go('#/reports');
  const page=w.document.querySelector('#page')||w.document;
  const select=page.querySelector('#repMonth');
  assert.ok(select,'report month selector is rendered');
  select.value='2026-11';select.dispatchEvent(new w.Event('change'));
  assert.equal(page.querySelector('[data-line="x64"][data-field="total"]')?.value,'1364',
   'the form displays the imported November count');
  assert.equal(page.querySelector('[data-report-status]')?.dataset.reportStatus,'needs_review',
   'the partial official month is labelled Needs review rather than draft or complete');
  const novemberChip=page.querySelector('[data-report-window] [data-month="2026-11"]');
  assert.equal(novemberChip?.dataset.state,'needs_review',
   'the month strip carries the official aggregate review state through the read-only BFF overlay');
  assert.equal(page.querySelector('[data-population-status]')?.dataset.populationStatus,'missing',
   'the report leaves its population denominator missing when the official aggregate omitted it');
  assert.equal(page.querySelector('[data-population-source-cell]'),null,
   'the report does not invent a workbook source cell absent from aggregate metadata');
  assert.ok(page.querySelector('.rep-pop-card')?.textContent.includes('metadata is not included'),
   'the population card explains why the official aggregate has no denominator');
  const sourceReview=page.querySelector('[data-report-review]');
  assert.ok(sourceReview&&sourceReview.textContent.includes('15 rows have fewer figures')&&
   sourceReview.textContent.includes('1 unmapped aggregate row')&&
   sourceReview.textContent.includes('does not include row labels or source-cell references'),
   'partial source figures remain visible with review counts and a clear aggregate-only mapping limitation');
  assert.ok(page.querySelector('[data-report-cloud-refresh]')&&!page.querySelector('[data-vault-save]')&&
   !page.querySelector('[data-vault-pull]'),
   'Admin gets the same-origin refresh action, not the legacy direct-REST write or fetch controls');

  assert.equal(JSON.stringify(S.reportLocalMonth('2026-11')),savedNov,
   'loading a workbook row never writes over the saved blank local draft');
  assert.equal(JSON.stringify(S.reportLocalMonth('2026-10')),savedOct,
   'loading November does not alter October');
  assert.equal(S.pendingChanges(),pending,'a read-only report refresh does not queue a shared-register write');
  assert.equal(S.reportMonth('2026-10').values.x64.total,1234,
   'the October value on the device remains authoritative');
  console.log('report-bff-source: read-only workbook overlay, partial values, month state, population and unchanged local months passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
