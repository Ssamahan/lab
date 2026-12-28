/* Production-contract regression: synthetic rows use data.population {value,status,tab,cell}; no live data. */
const {boot,ok,done}=require('./env');
const wait=()=>new Promise(resolve=>setTimeout(resolve,120));
const click=element=>element.dispatchEvent(new element.ownerDocument.defaultView.MouseEvent('click',{bubbles:true}));
function sourceMonth(key,population,values,catchment){
  const meta={source:'District monthly workbook',tab:'month:'+key,sourceStatus:'ok',rowCount:12,
    sourceWarningCount:0,unmappedCount:0,unclearCount:0,workbookTab:population.tab};
  if(catchment!==undefined)meta.catchment=catchment;
  return {month:key,meta,population,values:values||{},blood:{},sourceReview:[]};
}
(async()=>{
  const {w,go,dom,errors}=await boot('#/dash');
  try{
    const S=w.LS.store,d=w.document;
    w.LS.sync.stopLive();
    const workbook={
      '2024-08':sourceMonth('2024-08',{value:null,status:'missing',tab:'Aug 24',cell:'B14'},{m1:{pos:1,neg:2}},123456),
      '2026-09':sourceMonth('2026-09',{value:114000,status:'stated',tab:'Sep 26',cell:'B14'},{m1:{pos:8,neg:92}}),
      /* The old typed/compatibility field intentionally conflicts: the stored per-month record wins. */
      '2026-10':sourceMonth('2026-10',{value:115897,status:'stated',tab:'Oct 26',cell:'B14'},{m1:{pos:10,neg:90}},123456),
      '2026-11':sourceMonth('2026-11',{value:115897,status:'carried',tab:'Oct 26',cell:'B14',sourceMonth:'2026-10'},{m1:{pos:6,neg:94}})
    };
    ok(S.setReportVaultSource(workbook),'vault source accepts data.population cell provenance without requiring meta.catchment');
    const stored=S.reportPopulation('2026-10');
    ok(stored.value===115897&&stored.status==='stated'&&stored.tab==='Oct 26'&&stored.sourceCell==='B14',
      'the report store normalizes data.population value, status, tab and cell');
    ok(S.reportMonth('2026-10').meta.catchment===115897&&S.reportMonth('2024-08').meta.catchment===undefined,
      'stored data.population overrides a conflicting legacy catchment alias, including an explicit missing value');
    await go('#/reports');
    const selector=d.querySelector('#repMonth');
    selector.value='2026-10';selector.dispatchEvent(new w.Event('change',{bubbles:true}));await wait();
    const populationCard=d.querySelector('.rep-pop-card');
    ok(populationCard&&populationCard.dataset.populationStatus==='stated'&&populationCard.dataset.populationValue==='115897'&&
      populationCard.textContent.includes('115,897')&&populationCard.textContent.includes('Oct 26')&&populationCard.textContent.includes('B14'),
      'Monthly Reports population card shows the stored value, status and exact tab/cell provenance');
    click(d.querySelector('[data-tab="analysis"]'));await wait();
    const rates=d.querySelector('tr[data-month="2026-10"]');
    ok(rates&&rates.querySelector('[data-population-status="stated"][data-population-source-cell="B14"]')&&
      rates.querySelectorAll('[data-rate-population-status="stated"][data-rate-population-source-cell="B14"]').length===2&&
      rates.querySelectorAll('[data-rate-population-status="stated"]')[0].textContent.trim()==='0.9'&&
      rates.querySelectorAll('[data-rate-population-status="stated"]')[1].textContent.trim()==='0.1',
      'per-1,000 rates use that month’s stored denominator and carry its provenance in accessible cell labels');
    const populationRows=d.querySelectorAll('[data-population-change-month]');
    const octRow=d.querySelector('[data-population-change-month="2026-10"]');
    const carriedRow=d.querySelector('[data-population-change-month="2026-11"]');
    const missingRow=d.querySelector('[data-population-change-month="2024-08"]');
    ok(populationRows.length===4&&octRow&&octRow.dataset.populationStatus==='stated'&&octRow.dataset.populationValue==='115897'&&
      octRow.dataset.populationSourceCell==='B14'&&octRow.textContent.includes('Oct 26')&&octRow.textContent.includes('B14')&&octRow.textContent.includes('+1,897'),
      'Analysis population-change table lists each stored month with value, status, source and consecutive stated change');
    ok(carriedRow&&carriedRow.dataset.populationStatus==='carried'&&carriedRow.textContent.includes('Carried')&&carriedRow.textContent.includes('2026-10'),
      'carried population stays labelled with its source month rather than appearing as a new stated change');
    ok(missingRow&&missingRow.dataset.populationStatus==='missing'&&missingRow.textContent.includes('No population on file')&&
      missingRow.textContent.includes('Aug 24')&&missingRow.textContent.includes('B14'),
      'missing Analysis population is explicit and retains the blank-cell provenance');
    selector.value='2024-08';selector.dispatchEvent(new w.Event('change',{bubbles:true}));await wait();
    const missingRates=d.querySelector('tr[data-month="2024-08"]');
    ok(missingRates&&missingRates.querySelectorAll('[data-rate-population-status="missing"]').length===2&&
      Array.from(missingRates.querySelectorAll('[data-rate-population-status="missing"]')).every(cell=>cell.textContent.trim()==='No population on file'),
      'both per-1,000 rates say No population on file when the monthly population is missing');
    click(d.querySelector('[data-tab="return"]'));await wait();
    const missingCard=d.querySelector('.rep-pop-card');
    ok(missingCard&&missingCard.textContent.includes('No population on file')&&missingCard.textContent.includes('Aug 24')&&missingCard.textContent.includes('B14'),
      'Monthly Reports population card states No population on file and retains the blank-cell source');
    await w.LS.shell.ensureCore('sheets');
    const storedSvg=w.LS.sheets.reportSheets(S.reportSummary('2026-10')).join('');
    const missingSvg=w.LS.sheets.reportSheets(S.reportSummary('2024-08')).join('');
    ok(storedSvg.includes('115,897')&&!storedSvg.includes('123,456'),
      'report export header uses the stored population instead of the typed catchment alias');
    ok(missingSvg.includes('No population on file'),'report export header names missing population explicitly');
    ok(!errors.length,'no app errors',errors.join(' | '));
    done('population-contract');
  }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exit(1)});
