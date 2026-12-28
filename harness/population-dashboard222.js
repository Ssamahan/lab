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
function officialPopulationMonth(key,value,tab){
  const month=sourceMonth(key);
  month.population=value===null
    ?{value:null,sourceCell:'B14',tab,status:'missing'}
    :{value,sourceCell:'B14',tab,status:'stated'};
  if(value!==null)month.meta.catchment=value;
  return month;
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
      '2024-11':officialPopulationMonth('2024-11',100000,'Nov 24'),
      '2024-12':officialPopulationMonth('2024-12',100000,'Dec 24'),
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
      'unverified non-January local values do not supply an annual fallback; formatted January values are parsed');
    ok(root.querySelector('[data-population-card]').textContent.includes('108,000')&&
      root.querySelector('[data-population-card]').textContent.includes('No annual population value is available for 2027'),
      'a missing consecutive baseline is explicitly unavailable, not zero');

    await new Promise(r=>setTimeout(r,160));
    ok(loadCalls===1&&S.hasReportSource(),'the connected dashboard loads the protected workbook source itself');
    const history=M.catchmentHistory();
    assert.equal(JSON.stringify(history.map(x=>[x.year,x.population,x.change,x.pct,x.hasJanuaryReport])),JSON.stringify([
      [2023,null,null,null,true],[2024,100000,null,null,true],[2025,102000,2000,2,true],
      [2026,null,null,null,false],[2027,106000,null,null,true],[2028,108000,2000,1.9,true]
    ]));
    const januaryPreferred=history.find(row=>row.year===2024);
    ok(januaryPreferred.population===100000&&januaryPreferred.hasJanuaryReport&&!januaryPreferred.annualFallback,
      'a stated January baseline remains the annual anchor when later-month source rows also exist');
    const card=root.querySelector('[data-population-card]');
    ok(card.querySelector('.cc-pop-chart svg[aria-label="Annual catchment population; January-first with consistent later-month fallback"]')&&
      card.querySelectorAll('.cc-pop-chart .path-line').length===2,
      'the annual chart breaks its line at years with no usable baseline instead of connecting or plotting zero');
    ok(card.textContent.includes('+2,000')&&card.textContent.includes('+1.9% vs Jan 2027')&&
      card.textContent.includes('Not recorded')&&card.textContent.includes('No January report; no consistent later source'),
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
      '2024-08':officialPopulationMonth('2024-08',null,'Aug 24'),
      '2024-09':officialPopulationMonth('2024-09',null,'Sep 24'),
      '2024-10':officialPopulationMonth('2024-10',null,'Oct 24'),
      '2024-11':officialPopulationMonth('2024-11',110745,'Nov 24'),
      '2024-12':officialPopulationMonth('2024-12',110745,'Dec 24'),
      '2025-01':sourceMonth('2025-01'),
      '2026-01':sourceMonth('2026-01')
    };
    cloud['2025-01'].population={value:113292,status:'stated',tab:'Jan 25',cell:'B14'};
    cloud['2026-01'].population={value:115897,status:'stated',tab:'Jan 26',cell:'B14'};
    const cloudLocalBefore=JSON.stringify(S.db().reporting.months),cloudPendingBefore=S.pendingChanges();
    ok(S.setReportVaultSource(cloud),'synthetic official monthly rows with population provenance are accepted');
    M.render(root,{});
    const cloudHistory=M.catchmentHistory(),late2024=cloudHistory.find(row=>row.year===2024),year2025=cloudHistory.find(row=>row.year===2025),
      latest=cloudHistory[cloudHistory.length-1],cloudCard=root.querySelector('[data-population-card]');
    const fallbackRow=Array.from(cloudCard.querySelectorAll('.cc-pop-table tbody tr')).find(row=>row.querySelector('th').textContent==='2024 (Nov/Dec source)');
    const nextYearRow=Array.from(cloudCard.querySelectorAll('.cc-pop-table tbody tr')).find(row=>row.querySelector('th').textContent==='Jan 2025');
    ok(late2024&&!late2024.hasJanuaryReport&&late2024.population===110745&&late2024.annualFallback===true&&
      late2024.annualFallbackSourceMonths.join(',')==='2024-11,2024-12'&&late2024.populationOrigin==='cloud',
      'matching stated November and December workbook values supply a read-only 2024 annual fallback when January is absent');
    ok(fallbackRow&&fallbackRow.querySelectorAll('td')[0].textContent==='110,745'&&
      fallbackRow.querySelectorAll('td')[2].textContent==='Nov 24 · B14; Dec 24 · B14'&&
      year2025.change===2547&&year2025.pct===2.3&&nextYearRow&&nextYearRow.querySelectorAll('td')[1].textContent.includes('+2,547'),
      'the 2024 row names both late-year source tabs and the 2025 change compares against that annual fallback');
    ok(latest.population===115897&&latest.change===2605&&latest.pct===2.3&&
      cloudCard.textContent.includes('113,292')&&cloudCard.textContent.includes('115,897')&&
      cloudCard.textContent.includes('+2,605')&&cloudCard.textContent.includes('+2.3% vs Jan 2025')&&
      S.reportPopulation('2024-08').value===null&&S.reportPopulation('2024-08').status==='missing'&&
      S.reportPopulation('2024-09').status==='missing'&&S.reportPopulation('2024-10').status==='missing'&&
      JSON.stringify(S.db().reporting.months)===cloudLocalBefore&&S.pendingChanges()===cloudPendingBefore,
      'the 2025 and 2026 January figures remain intact and blank 2024 months stay missing in the read-only view');
    cloud['2024-12'].population.value=110746;cloud['2024-12'].meta.catchment=110746;
    ok(S.setReportVaultSource(cloud)&&M.catchmentHistory().find(row=>row.year===2024).population===null,
      'conflicting stated later-month values do not qualify for the annual fallback');
    cloud['2024-12'].population.value=110745;cloud['2024-12'].meta.catchment=110745;
    const novemberPopulation=cloud['2024-11'].population;
    delete cloud['2024-11'].population;
    ok(S.setReportVaultSource(cloud)&&M.catchmentHistory().find(row=>row.year===2024).population===null,
      'a later-month value without explicit tab-and-cell provenance cannot qualify as an annual fallback');
    cloud['2024-11'].population=novemberPopulation;
    ok(S.setReportVaultSource(cloud),'the consistent official source fixture can be restored');
    M.render(root,{});
    ok(root.querySelector('[data-population-card]').textContent.includes('2024 (Nov/Dec source)'),
      'the dashboard never labels the later-year fallback as a January report');
    ok(cloudCard.querySelector('[data-catchment-source-note]').textContent==='Official monthly report rows loaded · read only.',
      'the source footer identifies the loaded online report rows instead of claiming the protected workbook is absent');
    ok(!errors.length,'no app errors',errors.join(' | '));
    P.connected=oldConnected;P.loadReportSource=oldLoad;
    done('population-dashboard222');
  }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exit(1)});
