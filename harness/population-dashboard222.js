/* Annual catchment history on the Command Center: synthetic reports only. */
const assert=require('node:assert/strict');
const {boot,ok,done}=require('./env');

function sourceMonth(key,population){
  const meta={source:'District monthly workbook',tab:'month:'+key,sourceStatus:'ok',rowCount:1,
    sourceWarningCount:0,unmappedCount:0,unclearCount:0};
  if(population!==undefined) meta.catchment=population;
  return {month:key,meta,values:{},blood:{},sourceReview:[]};
}
function localMonth(key,population){
  return {month:key,meta:population===undefined?{}:{catchment:population},values:{},blood:{},notes:''};
}

(async()=>{
  const {w,dom,errors}=await boot('#/dash');
  try{
    const S=w.LS.store,P=w.LS.privateNames,M=w.LS.modules.dash,root=w.document.getElementById('page');
    w.LS.sync.stopLive();
    const oldConnected=P.connected,oldLoad=P.loadReportSource;
    P.connected=()=>true;
    S.commit(db=>{
      db.reporting=db.reporting||{lines:[],months:{}};
      db.reporting.months={
        '2026-10':localMonth('2026-10',115897),
        '2028-01':localMonth('2028-01','108,000')
      };
    },{action:'test.population.history',entity:'reporting'});
    S.clearPending();
    const localBefore=JSON.stringify(S.db().reporting.months);
    const source={
      '2023-01':sourceMonth('2023-01'),
      '2024-01':sourceMonth('2024-01',100000),
      '2025-01':sourceMonth('2025-01',102000),
      '2027-01':sourceMonth('2027-01',106000)
    };
    let loadCalls=0;
    P.loadReportSource=async()=>{loadCalls++;return S.setReportSource(source,{})?Object.keys(source).length:0;};

    M.render(root,{});
    const localHistory=M.catchmentHistory();
    assert.equal(JSON.stringify(localHistory.map(row=>[row.year,row.population,row.hasJanuaryReport])),JSON.stringify([
      [2026,null,false],[2027,null,false],[2028,108000,true]
    ]));
    ok(localHistory[0].population===null&&localHistory[2].population===108000,
      'other months bound the year range but never supply an annual value; formatted January values are parsed');
    ok(root.querySelector('[data-population-card]').textContent.includes('108,000')&&
      root.querySelector('[data-population-card]').textContent.includes('No consecutive January population baseline is available for 2027'),
      'a missing consecutive baseline is explicitly unavailable, not zero');

    await new Promise(r=>setTimeout(r,160));
    ok(loadCalls===1&&S.hasReportSource(),'the connected dashboard loads the protected workbook source itself');
    const history=M.catchmentHistory();
    assert.equal(JSON.stringify(history.map(x=>[x.year,x.population,x.change,x.pct,x.hasJanuaryReport])),JSON.stringify([
      [2023,null,null,null,true],[2024,100000,null,null,true],[2025,102000,2000,2,true],
      [2026,null,null,null,false],[2027,106000,null,null,true],[2028,108000,2000,1.9,true]
    ]));
    const card=root.querySelector('[data-population-card]');
    ok(card.querySelector('.cc-pop-chart svg[aria-label="Catchment population reported in January"]')&&
      card.querySelectorAll('.cc-pop-chart .path-line').length===2,
      'the January-only chart breaks its line at missing years instead of connecting or plotting zero');
    ok(card.textContent.includes('+2,000')&&card.textContent.includes('+1.9% vs Jan 2027')&&
      card.textContent.includes('Not recorded')&&card.textContent.includes('No January report loaded'),
      'the table preserves missing population values and absent years as distinct states');
    const rows=Array.from(card.querySelectorAll('.cc-pop-table tbody tr'));
    const gapRow=rows.find(row=>row.querySelector('th').textContent==='Jan 2027');
    ok(gapRow&&gapRow.querySelectorAll('td')[0].textContent==='106,000'&&gapRow.querySelectorAll('td')[1].textContent==='Not available',
      'change is unavailable when the consecutive prior-year January baseline is missing');
    ok(card.querySelector('[data-catchment-source-note]').textContent.includes('Protected workbook included'),
      'the card identifies that its protected source has loaded');
    ok(!card.textContent.includes('115,897'),
      'a non-January population is not mistaken for the annual baseline');
    ok(S.reportMonth('2024-01').meta.catchment===100000&&
      JSON.stringify(S.db().reporting.months)===localBefore&&S.pendingChanges()===0,
      'protected source history remains a read-only view and is not added to the shared register');

    S.reportMeta('2029-01','catchment','110000');
    await new Promise(r=>setTimeout(r,30));
    const finalHistory=M.catchmentHistory();
    ok(finalHistory[finalHistory.length-1].year===2029&&
      root.querySelector('[data-population-card]').textContent.includes('110,000')&&
      root.querySelector('[data-population-card]').textContent.includes('+2,000'),
      'a newly recorded January population refreshes the dashboard history immediately');
    S.commit(db=>{db.reporting.months['2029-01'].population={value:110000,sourceCell:'B14',tab:'Dec 28',status:'carried',sourceMonth:'2028-12'};},
      {action:'test.population.carried.january',entity:'reporting'});
    M.render(root,{});await new Promise(r=>setTimeout(r,80));
    const carriedHistory=M.catchmentHistory(),carriedRow=Array.from(root.querySelectorAll('.cc-pop-table tbody tr')).find(row=>row.querySelector('th').textContent==='Jan 2029');
    ok(carriedHistory[carriedHistory.length-1].population===null&&carriedHistory[carriedHistory.length-1].populationStatus==='carried'&&
      carriedRow&&carriedRow.querySelectorAll('td')[0].textContent.includes('Carried from 2028-12')&&carriedRow.querySelectorAll('td')[0].textContent.includes('not annual baseline'),
      'a January value carried from December is labelled and excluded as an independent annual population observation');

    S.clearReportSource();P.connected=()=>false;
    S.commit(db=>{db.reporting.months={
      '2025-01':localMonth('2025-01'),'2026-01':localMonth('2026-01')
    };},{action:'test.population.cloud-fixture',entity:'reporting'});
    const cloud={
      '2025-01':sourceMonth('2025-01'),
      '2026-01':sourceMonth('2026-01')
    };
    cloud['2025-01'].population={value:113292,status:'stated',tab:'Jan 25',cell:'B14'};
    cloud['2026-01'].population={value:115897,status:'stated',tab:'Jan 26',cell:'B14'};
    ok(S.setReportVaultSource(cloud),'synthetic official monthly rows with population provenance are accepted');
    M.render(root,{});
    const cloudHistory=M.catchmentHistory(),latest=cloudHistory[cloudHistory.length-1],cloudCard=root.querySelector('[data-population-card]');
    ok(latest.population===115897&&latest.change===2605&&latest.pct===2.3&&
      cloudCard.textContent.includes('113,292')&&cloudCard.textContent.includes('115,897')&&
      cloudCard.textContent.includes('+2,605')&&cloudCard.textContent.includes('+2.3% vs Jan 2025'),
      'the dashboard uses population values from read-only online report rows for the annual baseline');
    ok(cloudCard.querySelector('[data-catchment-source-note]').textContent==='Official monthly report rows loaded · read only.',
      'the source footer identifies the loaded online report rows instead of claiming the protected workbook is absent');
    ok(!errors.length,'no app errors',errors.join(' | '));
    P.connected=oldConnected;P.loadReportSource=oldLoad;
    done('population-dashboard222');
  }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exit(1)});
