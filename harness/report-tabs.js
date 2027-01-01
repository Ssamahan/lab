/* v6.9.213 — monthly reports come from the district workbook's tabs, discovered by
   name, read tolerantly, validated per tab, and placed in a reporting window that
   knows the 5th-of-next-month deadline in Africa/Kigali. Synthetic sheets only. */
const {boot,ok,done}=require('./env');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {buildSnapshot}=require('../scripts/report-source-build.cjs');
  const {mergeSnapshots,validSnapshot}=require('../scripts/report-source-merge.cjs');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const row=(cells,sourceRow)=>{const a=[];for(const [c,v] of Object.entries(cells))a[+c]=v;if(sourceRow){a._sourceRow=sourceRow;a._formulas={};}return a;};
/* the district HMIS layout: four block headings on one row, the identification
   fields at F12/F13, the results heading, then figure rows in the side-by-side blocks */
function tab(name,{month,year,population,header=true,results=true,figures=true}={}){
  const rows=[];
  if(population!==undefined) rows.push(row({0:'2. Catchment Area Population',1:population},14));
  if(header) rows.push(row({10:'I. Laboratory',22:'4. Urine',35:'6. Blood',46:'VIII. Blood Supply'}));
  if(results) rows.push(row({12:'Exams',15:'Positive',16:'Negative',17:'<5yrs',18:'5+yrs'}));
  if(month||year){rows.push(row({4:'5. Year',5:year||'2026/2027'},12));rows.push(row({4:'6. Month',5:month||''},13));}
  if(figures){
    rows.push(row({10:'1. Blood Smears Plasmodium',15:2,16:86,17:51,18:37}));
    rows.push(row({10:'3. Stool Samples Total',16:268}));
    rows.push(row({35:'Na+',39:0,40:251,41:251}));
    rows.push(row({35:'A+',46:2,47:16,48:16,49:14,50:0,51:2,52:2}));
  }
  return {name,rows};
}
(async()=>{
  const {w,go}=await boot('#/dash');
  await go('#/reports');
  const R=w.LS.modules.reports.__read, W=w.LS.modules.reports.__window;
  /* ——— tab names in every form the district might write them ——— */
  ok(R.monthFromName('Nov 26')==='2026-11','“Nov 26” is November 2026');
  ok(R.monthFromName('Nov 2026')==='2026-11','“Nov 2026”');
  ok(R.monthFromName('November 2026')==='2026-11','“November 2026”');
  ok(R.monthFromName('2026-11')==='2026-11','“2026-11”');
  ok(R.monthFromName('11/2026')==='2026-11','“11/2026”');
  ok(R.monthFromName('2026/11')==='2026-11','“2026/11”');
  ok(R.monthFromName('11-2026')==='2026-11'&&R.monthFromName('2026.11')==='2026-11','numeric month with “-” and “.”');
  ok(R.monthFromName('  NOV   2026 ')==='2026-11','any case, any spacing');
  ok(R.monthFromName('nov_26')==='2026-11'&&R.monthFromName('Nov-26')==='2026-11','“nov_26” and “Nov-26”');
  ok(R.monthFromName('Dec 26')==='2026-12'&&R.monthFromName('Jan 27')==='2027-01'&&R.monthFromName('Feb 27')==='2027-02','Dec 26, Jan 27, Feb 27');
  ok(R.monthFromName('Summary')===''&&R.monthFromName('Data')===''&&R.monthFromName('')==='','a tab that is not a month says nothing');
  ok(R.monthFromName('11/26')==='','“11/26” is ambiguous and is not guessed');
  ok(R.monthFromName('June 25')==='2025-06'&&R.monthFromName('Sept 24 ')==='2024-09','the exact workbook tab names “June 25” and “Sept 24 ” resolve');
  const identifiedNov=tab('Nov 26',{month:'November',year:'2026/2027',population:115897});
  const novIdentity=R.monthIdentity('Nov 26',identifiedNov.rows);
  ok(novIdentity.month==='2026-11'&&novIdentity.source==='identification'&&!novIdentity.disagreement&&novIdentity.yearCell==='F12'&&novIdentity.monthCell==='F13','November 2026 comes from the internal report fields and retains F12/F13 provenance');
  const exactSep=buildSnapshot([tab('Sept 24 ',{month:'September',year:'2024/2025',population:110745})],R);
  ok(exactSep.months['2024-09'].meta.workbookTab==='Sept 24 '&&exactSep.months['2024-09'].population.tab==='Sept 24 ','snapshot and population provenance preserve the source tab’s trailing space');
  ok(R.monthFromRows(tab('x',{month:'December',year:'2026/2027'}).rows)==='2026-12','the sheet’s own “6. Month | December” with “2026/2027” is December 2026');
  ok(R.monthFromRows(tab('x',{month:'January',year:'2026/2027'}).rows)==='2027-01','“6. Month | January” in financial year 2026/2027 is January 2027');
  const disagreement=buildSnapshot([tab('Nov 26',{month:'December',year:'2026/2027',population:115897})],R);
  ok(disagreement.months['2026-12']&&disagreement.months['2026-11']===undefined&&disagreement.issues.some(issue=>issue.kind==='month-disagreement'&&issue.reportMonth==='2026-12'&&issue.tabMonth==='2026-11')&&disagreement.months['2026-12'].meta.sourceStatus==='partial','identification wins over a conflicting tab name and the disagreement is retained for review');
  const carriedPopulation=buildSnapshot([
    tab('Aug 24',{month:'August',year:'2024/2025',population:null}),
    tab('Nov 24',{month:'November',year:'2024/2025',population:110745}),
    tab('Dec 24',{month:'December',year:'2024/2025',population:null})
  ],R);
  ok(carriedPopulation.months['2024-08'].population.status==='missing'&&carriedPopulation.months['2024-08'].population.sourceCell==='B14','an early blank cell remains explicitly missing with B14 provenance');
  ok(carriedPopulation.months['2024-11'].population.status==='stated'&&carriedPopulation.months['2024-11'].population.value===110745&&carriedPopulation.months['2024-11'].population.sourceCell==='B14'&&carriedPopulation.months['2024-11'].population.tab==='Nov 24','a stated population retains value, source cell and original tab');
  ok(carriedPopulation.months['2024-12'].population.status==='carried'&&carriedPopulation.months['2024-12'].population.sourceMonth==='2024-11'&&carriedPopulation.months['2024-12'].meta.catchment===110745,'a later blank carries the last stated figure with its source month');
  const januaryFallback=buildSnapshot([
    tab('Dec 24',{month:'December',year:'2024/2025',population:110745}),
    tab('Jan 25',{month:'January',year:'2024/2025',population:'unreadable'}),
    tab('Feb 25',{month:'February',year:'2024/2025',population:'110,745'}),
    tab('Mar 25',{month:'March',year:'2024/2025',population:null})
  ],R);
  ok(januaryFallback.months['2025-01'].population.status==='carried'&&januaryFallback.months['2025-01'].population.value===110745&&
    januaryFallback.months['2025-01'].population.sourceMonth==='2025-02'&&januaryFallback.months['2025-01'].population.tab==='Feb 25'&&
    januaryFallback.months['2025-01'].population.sourceCell==='B14','an unreadable January population falls back to a readable February figure in the same year with exact provenance');
  ok(januaryFallback.months['2025-03'].population.status==='carried'&&januaryFallback.months['2025-03'].population.sourceMonth==='2025-02',
    'later same-year blanks continue to carry the last stated workbook figure');
  const januaryWithoutYearFigure=buildSnapshot([tab('Dec 24',{population:110745}),tab('Jan 25',{population:null})],R);
  ok(januaryWithoutYearFigure.months['2025-01'].population.status==='missing'&&januaryWithoutYearFigure.months['2025-01'].meta.catchment===undefined,
    'a January with no same-year population stays missing instead of inheriting the prior December');
  ok(validSnapshot(januaryFallback),'the aggregate publisher schema accepts January provenance carried forward from its own year');
  const noCrossYearPopulation=R.resolvePopulationRecords([
    {name:'Dec 24',key:'2024-12',match:{population:{value:110745,sourceCell:'B14'}}},
    {name:'Jan 25',key:'2025-01',match:{population:{value:null,sourceCell:'B14'}}}
  ]);
  ok(noCrossYearPopulation[1].population.status==='missing','January does not borrow the previous December when February–December of its own year provide no figure');
  const resolverLookAhead=R.resolvePopulationRecords([
    {name:'Feb 25',key:'2025-02',match:{population:{value:110745,sourceCell:'B14'}}},
    {name:'Jan 25',key:'2025-01',match:{population:{value:null,sourceCell:'B14'}}}
  ]).find(item=>item.key==='2025-01');
  ok(resolverLookAhead.population.status==='carried'&&resolverLookAhead.population.value===110745&&resolverLookAhead.population.sourceMonth==='2025-02',
    'the in-app workbook import resolver also looks forward from missing January to same-year sheets');
  const warningItems=R.resolvePopulationRecords([
    {name:'Dec 24',key:'2024-12',match:{population:{value:110745,sourceCell:'B14'}}},
    {name:'Jan 25',key:'2025-01',match:{population:{value:113292,sourceCell:'B14'}}},
    {name:'Feb 25',key:'2025-02',match:{population:{value:114000,sourceCell:'B14'}}}
  ]);
  const populationWarnings=R.populationWarningsForItems(warningItems);
  ok(populationWarnings.length===1&&populationWarnings[0].key==='2025-02'&&populationWarnings[0].sameYear&&populationWarnings[0].outsideJanuary,'an annual January increase is allowed while a within-year month-to-month increase is flagged');
  const sourceCellPopulation=R.populationFromRows([
    row({0:'Catchment population',1:''},14),row({0:'Catchment population',1:110745},15)
  ]);
  ok(sourceCellPopulation.value===110745&&sourceCellPopulation.sourceCell==='B15','population provenance points to the cell that supplied the accepted figure, not an earlier blank label');
  const changingPopulation=buildSnapshot([
    tab('Jan 25',{month:'January',year:'2024/2025',population:110745}),
    tab('Feb 25',{month:'February',year:'2024/2025',population:110746})
  ],R);
  ok(changingPopulation.issues.some(issue=>issue.kind==='population-change'&&issue.monthKey==='2025-02'&&issue.previousCell==='B14'&&issue.sourceCell==='B14')&&
    changingPopulation.months['2025-02'].meta.populationChangeCount===1&&changingPopulation.months['2025-02'].meta.sourceStatus==='partial'&&validSnapshot(changingPopulation),
    'a within-year population change retains both cell references and marks the aggregate for review');
  const annualPopulationChange=buildSnapshot([
    tab('Dec 24',{month:'December',year:'2024/2025',population:110745}),
    tab('Jan 25',{month:'January',year:'2024/2025',population:113292})
  ],R);
  ok(!annualPopulationChange.issues.some(issue=>issue.kind==='population-change'),'an annual January population update is not treated as a within-year anomaly');
  /* ——— the whole workbook: every tab discovered, sorted across the year rollover ——— */
  const reader=w.LS.modules.reports.__read;
  const novSourceRows=[
    row({10:'I. Laboratory',22:'4. Urine',35:'6. Blood',46:'VIII. Blood Supply'},8),
    row({35:'8 Other Lab Tests',40:'Positive',41:'Negative'},19),
    row({10:'1.1 Blood Smears Plasmodium Falciparum',15:1,16:' ',17:0,18:1},14),
    row({10:'1.2 Blood Smears Plasmodium Malariae',15:0,16:' ',17:0,18:0},15),
    row({10:'1.3 Blood Smears Plasmodium Vivax',15:0,16:' ',17:0,18:0},16),
    row({10:'1.4 Blood Smears Plasmodium Knowlesi',15:0,16:' ',17:0,18:0},17),
    row({35:'6.8 Amylase',40:0,41:31,42:31},20),
    row({12:'3.1 Ascaris',15:2,16:0,17:1},22),
    row({12:'3.2 Trichuris',15:0,16:0,17:0},23),
    row({12:'3.3 Ankylostoma',15:0,16:0,17:0},24),
    row({12:'3.4 Schistosoma in stool',15:0,16:0,17:0},25),
    row({12:'3.5 Taenia Solium & Saginata',15:0},27),
    row({12:'3.6 Entamoeba Histolytica',15:50},28),
    row({12:'3.7 Giardia Lamblia/Intestinalis',15:6},29),
    row({12:'3.8 Enterobius Vermicularis',15:0},30),
    row({12:'3.9 Strongyloides Stericolaris',15:0},31),
    row({12:'3.10 Trichomonas intestinalis',15:4},32),
    row({12:'3.11 Other parasites in stool',15:45},33),
    row({35:'6.4 Full Blood Count',40:0,41:1,42:1364},50),
    row({35:'serum amylase',40:0,41:31,42:31},73)
  ];
  const novParsed=reader.matchSheet(novSourceRows);
  ok(novParsed.unclear===15&&novParsed.unclearRows.length===15,
    'the parser retains the workbook review count: four malaria, four age-split totals needing derivation, and seven partial stool rows');
  const completeAgeReview=novParsed.unclearRows.find(item=>item.sourceCell==='M22');
  const partialAgeReview=novParsed.unclearRows.find(item=>item.sourceCell==='M27');
  const partialStoolLine=w.LS.store.reportLines().find(line=>line.no==='3.5');
  ok(completeAgeReview&&completeAgeReview.figures[0].derivedFrom.join(' + ')==='P22 + Q22 + R22'&&completeAgeReview.figures[0].value===3&&
    partialAgeReview&&partialAgeReview.figures[1].cell==='P27'&&partialAgeReview.figures[1].value===0&&
    partialAgeReview.figures[2].cell==='Q27'&&partialAgeReview.figures[2].value===null&&
    partialStoolLine&&novParsed.values[partialStoolLine.id].a0===0&&!Object.prototype.hasOwnProperty.call(novParsed.values[partialStoolLine.id],'pos'),
    'row review distinguishes a derived total from missing age cells and keeps the recorded zero in its age column');
  ok(novParsed.unclearRows.some(item=>item.sourceCell==='K14'&&item.figures.some(cell=>cell.cell==='Q14'&&cell.value===null)),
    'the malaria review item identifies the missing Q14 source cell without turning it into zero');
  ok(novParsed.unmatched.length===1&&novParsed.unmatched[0].label==='serum amylase'&&novParsed.unmatched[0].sourceCell==='AJ73'&&
    JSON.stringify(novParsed.unmatched[0].nums)===JSON.stringify([0,31])&&novParsed.unmatched[0].figures[0].cell==='AO73'&&
    novParsed.unmatched[0].figures[2].cell==='AQ73'&&novParsed.unmatched[0].figures[2].value===31,
    'the unmapped serum-amylase row retains its AJ73 label, AO73/AP73 figures and AQ73 workbook total');
  ok(novParsed.values.x64.total===1364&&novParsed.unmatched.length===1,
    'mapped examination totals stay in the imported values map beside the separate unmapped list');
  const snap=buildSnapshot([tab('Nov 26',{population:115897}),tab('Dec 26',{population:115897}),tab('Jan 27',{population:117000}),tab('Feb 27',{population:117000})],reader,{fetchedAt:'2026-12-09T10:00:00.000Z'});
  ok(JSON.stringify(Object.keys(snap.months))===JSON.stringify(['2026-11','2026-12','2027-01','2027-02']),'four tabs become four months in chronological order across the year rollover');
  ok(JSON.stringify(snap.tabs)===JSON.stringify(['month:2026-11','month:2026-12','month:2027-01','month:2027-02'])&&snap.issues.length===0&&snap.fetchedAt==='2026-12-09T10:00:00.000Z','the read records safe month references, no issues, and when it happened');
  ok(snap.months['2027-02'].meta.tab==='month:2027-02'&&snap.months['2027-02'].values.m1.pos===2,'each month stores only its canonical month reference and figures');
  ok(snap.months['2027-01'].meta.catchment===117000&&snap.months['2026-11'].meta.catchment===115897,'the aggregate snapshot retains only the labelled catchment population');
  ok(reader.matchSheet(tab('Jan 27',{population:'117,000'}).rows).catchment===117000,'the report reader accepts a formatted integer population');
  ok(reader.matchSheet(tab('Jan 27',{population:-1}).rows).catchment===null&&reader.matchSheet(tab('Jan 27',{population:'117, 000'}).rows).catchment===null&&reader.catchmentPopulation([row({0:'2. Catchment Area Population',1:117000}),row({0:'Catchment population',1:118000})])===null&&reader.catchmentPopulation([row({0:'2. Catchment Area Population',2:117000})])===null,'negative, mixed-format, conflicting or non-adjacent population figures are not guessed');
  ok(snap.privacy.status==='screened'&&snap.privacy.rawCellsIncluded===false&&snap.quality.status==='complete','synthetic month tabs pass the automated screen without retaining cells');
  const numeric=buildSnapshot([tab('11/2026')],reader);
  ok(numeric.months['2026-11']&&numeric.months['2026-11'].meta.tab==='month:2026-11','a numeric tab name is stored only as November 2026');
  /* ——— one bad tab never blocks the rest, and is named with what it lacks ——— */
  const emptyTab=tab('Feb 27',{header:false,results:false,figures:false});
  const withEmpty=buildSnapshot([tab('Nov 26'),emptyTab],reader);
  ok(withEmpty.months['2026-11']&&withEmpty.issues.length===1&&withEmpty.issues[0].kind==='empty-tab'&&withEmpty.issues[0].tab==='month:2027-02','an empty month tab is reported by safe month reference and the other tab is still read');
  const malformed=tab('Dec 26',{header:false,results:false});
  const withBad=buildSnapshot([tab('Nov 26'),malformed],reader);
  ok(withBad.months['2026-11']&&withBad.issues.length===1&&withBad.issues[0].tab==='month:2026-12'&&withBad.issues[0].kind==='missing-schema','a malformed tab is reported by safe month reference');
  ok(withBad.issues[0].message==='Required monthly report headings are missing.','the issue message contains no workbook cell text');
  ok(JSON.stringify(withBad.issues[0].missing.slice().sort())===JSON.stringify(['4. Urine','6. Blood','I. Laboratory','VIII. Blood Supply','the results heading “Exams · Positive · Negative”'].sort()),'missing items are listed from the fixed schema vocabulary');
  const unnamed=buildSnapshot([tab('Nov 26'),tab('Sheet1',{header:true,results:true,figures:true})],reader);
  ok(unnamed.issues.length===1&&unnamed.issues[0].tab==='sheet-02'&&unnamed.issues[0].kind==='unrecognized-tab'&&unnamed.issues[0].missing.join()==='tab name with month and year,5. Year,6. Month','an unrecognized tab is reported without copying its sheet name');
  const dataSheet=buildSnapshot([tab('Nov 26'),tab('Data',{header:true,results:true,figures:true})],reader);
  ok(dataSheet.issues.length===0&&dataSheet.months['2026-11']&&dataSheet.tabs.includes('sheet-02'),'the non-report Data worksheet is ignored without suppressing identification from other tabs');
  const namedOnly=buildSnapshot([tab('Oct 26',{month:'',year:''})],reader);
  ok(namedOnly.months['2026-10'],'a month in the tab name is recognized without “6. Month” cells');
  assert.throws(()=>buildSnapshot([malformed],reader),/No readable monthly report tabs/);
  ok(true,'a workbook with nothing readable fails loudly instead of publishing nothing');
  /* ——— the merge keeps what the read saw ——— */
  const merged=mergeSnapshots(snap,withBad);
  ok(merged.fetchedAt===withBad.fetchedAt&&merged.issues.length===1&&merged.tabs.length===2,'merging a new read carries its time, its tabs and its issues');
  /* ——— the reporting window, in Africa/Kigali (UTC+2, no daylight saving) ——— */
  const dl=W.reportDeadline('2026-11');
  ok(dl&&dl.toISOString()==='2026-12-05T21:59:59.999Z','November 2026 is due by 23:59:59.999 on 5 December in Kigali (21:59:59.999Z)');
  const late=Date.parse('2026-12-05T21:59:59.000Z'), over=Date.parse('2026-12-05T22:00:00.000Z');
  ok(W.reportWindowState('2026-11',late,{sourceChecked:true})==='awaiting','one second before midnight on the 5th in Kigali the month is still awaiting');
  ok(W.reportWindowState('2026-11',over,{sourceChecked:true})==='not_reported','at 00:00 on the 6th in Kigali (22:00Z on the 5th) it is not reported');
  ok(W.reportWindowState('2026-11',over,{sourceChecked:false})==='unchecked','past the deadline without the workbook copy on this device it asks to check instead of claiming “not reported”');
  ok(W.reportWindowState('2026-11',over,{hasData:true})==='recorded','a month with data is recorded whenever it arrived');
  ok(W.reportWindowState('2026-11',over,{hasData:true,sourceChecked:false})==='recorded','recorded even without a private session');
  const awaitingText=W.WINDOW_TEXT.awaiting('2026-12');
  ok(awaitingText[0]==='Awaiting report'&&awaitingText[2]==='Due 5 Jan 2027','the awaiting chip keeps a short state label and traces its due date',JSON.stringify(awaitingText));
  ok(W.reportWindowState('2026-11',late,{hasData:true,needsReview:true})==='needs_review'&&
    W.reportWindowState('2026-11',late,{draft:true})==='draft','recorded, review-required, and empty draft months have distinct states');
  {
    const S=w.LS.store,original={months:S.reportMonths,month:S.reportMonth,source:S.reportMonthSource};
    S.reportMonths=()=>['2099-01'];S.reportMonth=()=>({month:'2099-01',meta:{},values:{},blood:{}});S.reportMonthSource=()=> 'local';
    const draftInfo=W.reportMonthWindowInfo('2099-01',Date.parse('2098-12-01T00:00:00Z'),false);
    S.reportMonths=()=>[];S.reportMonthSource=()=> 'missing';
    const absentInfo=W.reportMonthWindowInfo('2099-01',Date.parse('2098-12-01T00:00:00Z'),false);
    S.reportMonths=original.months;S.reportMonth=original.month;S.reportMonthSource=original.source;
    ok(draftInfo.state==='draft'&&absentInfo.state==='awaiting','an explicitly opened empty month is Draft while an unopened future month is Awaiting report');
  }
  ok(W.WINDOW_TEXT.recorded[0]==='Recorded'&&W.WINDOW_TEXT.needs_review[0]==='Needs review'&&
    W.WINDOW_TEXT.draft[0]==='Draft','month status chips use the four requested labels');
  ok(W.monthAdd('2026-12',1)==='2027-01'&&W.monthAdd('2027-01',-12)==='2026-01','month arithmetic crosses the year rollover');
  /* ——— the app: no hardcoded month, source months in order, the window on screen ——— */
  const S=w.LS.store;
  ok(!S.db().reporting.months['2026-10'],'no month is transcribed into the register by the app itself');
  ok(!S.setReportSource(snap.months,{'Feb 27':[['private cell'] ]})&&!S.hasReportSource(),'the browser store rejects any raw worksheet-cell payload');
  const badCounts=JSON.parse(JSON.stringify(snap.months));badCounts['2026-11'].meta.unclearCount=-1;
  ok(!S.setReportSource(badCounts,{})&&!S.hasReportSource(),'the browser store rejects negative unclear-row metadata');
  const missingCount=JSON.parse(JSON.stringify(snap.months));delete missingCount['2026-11'].meta.unclearCount;
  ok(!S.setReportSource(missingCount,{})&&!S.hasReportSource(),'the browser store rejects source metadata without an unclear-row count');
  const badPopulation=JSON.parse(JSON.stringify(snap.months));badPopulation['2027-01'].meta.catchment='117000';
  ok(!S.setReportSource(badPopulation,{})&&!S.hasReportSource(),'the browser store rejects non-integer population metadata');
  w.LS.privateNames.connected=()=>true;
  const mismatchedPopulation=JSON.parse(JSON.stringify(snap.months));mismatchedPopulation['2027-01'].meta.catchment=117001;
  const mismatchedAccepted=S.setReportSource(mismatchedPopulation,{});
  ok(mismatchedAccepted&&S.reportMonth('2027-01').meta.catchment===117000,
    'the browser store treats the stored population record as authoritative over a conflicting compatibility catchment',
    JSON.stringify({mismatchedAccepted,month:S.reportMonth('2027-01'),population:S.reportPopulation('2027-01')}));
  S.clearReportSource();
  const inconsistent=JSON.parse(JSON.stringify(snap.months));inconsistent['2026-11'].meta.unclearCount=2;
  ok(!S.setReportSource(inconsistent,{})&&!S.hasReportSource(),'the browser store rejects an unclear month marked complete');
  w.LS.privateNames.connected=()=>true;
  const storedJanuaryFallback=S.setReportSource(januaryFallback.months,{}),savedJanuaryPopulation=S.reportPopulation('2025-01');
  ok(storedJanuaryFallback&&savedJanuaryPopulation.value===110745&&savedJanuaryPopulation.sourceMonth==='2025-02',
    'the protected workbook store accepts a valid forward carry only for January in its own year',JSON.stringify({storedJanuaryFallback,hasSource:S.hasReportSource(),sourceMonth:S.reportMonthSource('2025-01'),reportMonth:S.reportMonth('2025-01'),savedJanuaryPopulation,month:januaryFallback.months['2025-01']}));
  S.clearReportSource();
  w.LS.privateNames.connected=()=>true;
  const manualSource=JSON.parse(JSON.stringify(snap.months['2026-11']));
  manualSource.meta.monthIdentitySource='manual';manualSource.meta.sourceStatus='partial';
  ok(S.setReportSource({'2026-11':manualSource},{})&&S.reportMonth('2026-11').meta.monthIdentitySource==='manual',
    'the browser store accepts manual month provenance only as review-required source metadata');
  S.clearReportSource();
  const legacyProtected=JSON.parse(JSON.stringify(snap.months['2026-11']));
  delete legacyProtected.population;delete legacyProtected.meta.catchment;
  const cloudPopulation=JSON.parse(JSON.stringify(snap.months['2026-11']));
  ok(S.setReportSource({'2026-11':legacyProtected},{})&&S.setReportVaultSource({'2026-11':cloudPopulation})&&
    S.reportPopulation('2026-11').value===115897&&S.reportPopulation('2026-11').sourceCell==='B14'&&S.reportPopulation('2026-11').tab==='Nov 26',
    'when an older protected month lacks population metadata, the report recovers its provenance from the cloud copy');
  const explicitBlank=JSON.parse(JSON.stringify(legacyProtected));
  explicitBlank.population={value:null,sourceCell:'B14',tab:'Nov 26',status:'missing'};
  ok(S.setReportSource({'2026-11':explicitBlank},{})&&S.reportPopulation('2026-11').status==='missing'&&
    S.reportMonth('2026-11').meta.catchment===undefined,'an explicit missing population remains authoritative over a stale cloud value');
  w.LS.privateNames.connected=()=>false;
  const sourceReportRoot=w.document.querySelector('#page')||w.document;
  await w.LS.modules.reports.render(sourceReportRoot,{month:'2026-11'});
  let sourcePopulationInput=sourceReportRoot.querySelector('[data-population-input]');
  ok(sourcePopulationInput&&sourceReportRoot.querySelector('.rep-in[data-line]')?.readOnly&&
    S.reportMonthSource('2026-11')==='protected',
    'a verified manual-population control remains available for a protected blank while workbook figures stay read-only');
  if(sourcePopulationInput){
    sourcePopulationInput.value='118000';sourceReportRoot.querySelector('[data-save-population]').click();
    await new Promise(resolve=>setTimeout(resolve,60));
  }
  ok(S.reportPopulation('2026-11').value===118000&&S.reportPopulation('2026-11').tab==='Manual entry'&&
    S.reportPopulation('2026-11').sourceCell===null&&S.reportMonth('2026-11').meta.catchment===118000&&
    S.reportMonthSource('2026-11')==='protected',
    'the report UI saves a local manual figure over an explicit workbook blank without claiming a workbook cell or changing the source');
  sourceReportRoot.querySelector('[data-clear-population]')?.click();
  await new Promise(resolve=>setTimeout(resolve,60));
  ok(S.reportPopulation('2026-11').status==='missing'&&S.reportMonth('2026-11').meta.catchment===undefined&&
    S.reportMonthSource('2026-11')==='protected',
    'clearing the local manual override restores the protected workbook blank');
  S.clearReportSource();S.clearReportVaultSource();
  w.LS.sync.stopLive();
  w.LS.auth.user={id:'u1',name:'Kelvin SAMAHANI',role:'Admin'};
  /* without a private session the protected copy never reaches the device — the
     real P.connected() also clears it whenever it finds no session */
  w.LS.privateNames.connected=()=>false;
  await go('#/reports'); await new Promise(r=>setTimeout(r,60));
  ok(!S.hasReportSource(),'without a private session the protected copy is not held');
  let page=w.document.querySelector('#page')||w.document;
  ok(page.querySelector('[data-report-signin]')&&!page.querySelector('[data-report-refresh]'),'without a private session the header offers “Load district workbook”, not a refresh that cannot work');
  ok(/sign in to the private project/.test(page.querySelector('[data-report-fetched]').textContent),'the screen says where its months come from and what loads the rest');
  let chips=Array.from(page.querySelectorAll('[data-report-window] [data-month]'));
  const currentKey=new Date(Date.now()+2*3600*1000).toISOString().slice(0,7);
  ok(chips.length>=12&&chips[0].dataset.month===chips.map(chip=>chip.dataset.month).sort().at(-1),'the window starts with the newest available month on the left');
  const currentChip=chips.find(chip=>chip.dataset.month===currentKey);
  ok(currentChip&&currentChip.dataset.state==='awaiting'&&/Awaiting report/.test(currentChip.textContent),'the current month is awaiting, not missing');
  ok(chips.filter(c=>c.dataset.state==='not_reported').length===0,'no month is called “not reported” while the workbook copy is not on this device');
  ok(chips.some(c=>c.dataset.state==='unchecked'&&/Check source/.test(c.textContent)),'months past their deadline ask for the workbook copy instead of claiming “not reported”');
  /* with a session the copy loads on open, and the same place offers a refresh */
  w.LS.privateNames.connected=()=>true;
  const reviewedMonths=JSON.parse(JSON.stringify(snap.months));
  reviewedMonths['2026-11'].meta.sourceStatus='partial';
  reviewedMonths['2026-11'].meta.unclearCount=2;
  reviewedMonths['2026-11'].sourceReview.push({kind:'population-conflict',originalValue:115896,incomingValue:115897,
    originalSourceCell:'B14',incomingSourceCell:'B14',originalTab:'Nov 25',incomingTab:'Nov 26'});
  w.LS.privateNames.loadReportSource=async()=>{S.setReportSource(reviewedMonths,{});return 4;};
  w.LS.privateNames.reportMeta=()=>({fetchedAt:'2026-12-09T10:00:00.000Z',created_at:'2026-12-09T10:00:00.000Z',tabs:snap.tabs,issues:[]});
  await go('#/dash'); await go('#/reports'); await new Promise(r=>setTimeout(r,120));
  page=w.document.querySelector('#page')||w.document;
  const refresh=page.querySelector('[data-report-refresh]');
  ok(refresh&&/Refresh data/.test(refresh.textContent),'with a private session the header offers “Refresh data”');
  ok(/read from Drive/.test(page.querySelector('[data-report-fetched]').textContent),'the screen says when the workbook copy was read from Drive');
  ok(JSON.stringify(S.reportMonths().filter(k=>k>='2026-11'))===JSON.stringify(['2027-02','2027-01','2026-12','2026-11']),'the month list comes from the workbook copy in order, newest first',JSON.stringify(S.reportMonths()));
  const select=page.querySelector('#repMonth');
  ok(select&&JSON.stringify(Array.from(select.options).map(o=>o.value).filter(k=>k>='2026-11'))===JSON.stringify(['2027-02','2027-01','2026-12','2026-11']),'the Return-for list offers the workbook months, newest first');
  chips=Array.from(page.querySelectorAll('[data-report-window] [data-month]'));
  ok(chips.some(c=>c.dataset.month==='2026-11'&&c.dataset.state==='needs_review')&&chips.some(c=>c.dataset.month==='2026-12'&&c.dataset.state==='recorded'),'the partial workbook month is Needs review while a complete workbook month is Recorded');
  ok(page.querySelector('[role="tablist"][aria-label="Monthly report views"]')&&
    Array.from(page.querySelectorAll('.rep-tab[role="tab"]')).map(button=>button.textContent.trim()).includes('The return')&&
    page.querySelector('#rep-tab-return[aria-selected="true"]'),'report views use visible labels and accessible tab state');
  const imported=reader.matchSheet(tab('Jan 28',{month:'January',year:'2027/2028',population:120000}).rows);
  const importedPopulation={value:imported.population.value,sourceCell:imported.population.sourceCell,tab:'Jan 28',status:'stated'};
  ok(S.reportImportMonth('2028-01',imported.values,{meta:{catchment:imported.catchment,workbookTab:'Jan 28',monthIdentitySource:'identification',yearCell:'F12',monthCell:'F13'},population:importedPopulation,blood:imported.blood})&&S.reportMonth('2028-01').meta.catchment===120000&&S.reportPopulation('2028-01').sourceCell==='B14'&&S.reportPopulation('2028-01').tab==='Jan 28','app import retains a stated population together with its B14 and tab provenance');
  const reviewPopulation={value:115897,sourceCell:'B14',tab:'Nov 26',status:'stated'};
  ok(S.reportImportMonth('2028-04',novParsed.values,{meta:{source:'District workbook · sheet “Nov 26”',workbookTab:'Nov 26',sourceStatus:'partial',
      sourceWarningCount:0,unmappedCount:novParsed.unmatched.length,unclearCount:novParsed.unclear},population:reviewPopulation,blood:novParsed.blood,unclearRows:novParsed.unclearRows})&&
    S.reportMonth('2028-04').unclearRows.length===15&&S.reportMonth('2028-04').meta.unclearCount===15,
    'a local workbook import retains the incomplete-row count and cell-level review details');
  S.reportStashUnmatched('2028-04',novParsed.unmatched);
  ok(S.reportUnmatched('2028-04').length===1&&S.reportUnmatched('2028-04')[0].figures[2].cell==='AQ73',
    'unmapped row labels and source-cell evidence remain separate until manually placed');
  const olderRecord={month:'2028-02',meta:{catchment:'120,000'},values:{},blood:{},notes:''};
  S.commit(db=>{db.reporting.months['2028-02']=olderRecord;},{action:'report.legacy.population',entity:'reporting'});
  ok(S.reportPopulation('2028-02').value===120000&&S.reportPopulation('2028-02').status==='stated'&&S.reportPopulation('2028-02').sourceCell===null,'legacy locally stored population values without source-cell provenance remain readable');
  await w.LS.modules.reports.render(page,{month:'2028-02'});
  const legacyPopulationCard=page.querySelector('.rep-pop-card');
  ok(legacyPopulationCard?.querySelector('.rep-pop-provenance')?.textContent==='Recorded locally'&&
    legacyPopulationCard.querySelector('.rep-pop-source code')?.textContent==='Not recorded'&&
    !legacyPopulationCard.querySelector('[data-population-manual]'),
    'legacy local population without source evidence is not falsely relabeled as a verified manual entry');
  const restoreReportMonth=page.querySelector('#repMonth');restoreReportMonth.value='2026-11';
  restoreReportMonth.dispatchEvent(new w.Event('change',{bubbles:true}));
  chips=Array.from(page.querySelectorAll('[data-report-window] [data-month]'));
  const unidentified=tab('Sheet1',{population:null}),identity=reader.monthIdentity('Sheet1',unidentified.rows);
  const manualItem=reader.resolvePopulationRecords([{name:'Sheet1',guess:identity.month,key:'2028-03',manualMonthOverride:true,identity,match:reader.matchSheet(unidentified.rows)}])[0];
  const manualMonthSource=manualItem.manualMonthOverride||identity.source==='missing'?'manual':identity.source==='identification'?'identification':'tab-name';
  ok(identity.source==='missing'&&manualItem.population.status==='missing'&&
    S.reportImportMonth('2028-03',manualItem.match.values,{meta:{workbookTab:'Sheet1',monthIdentitySource:manualMonthSource,yearCell:null,monthCell:null,tabMonth:null},population:manualItem.population,blood:manualItem.match.blood})&&
    S.reportMonth('2028-03').meta.monthIdentitySource==='manual'&&S.reportPopulation('2028-03').status==='missing'&&S.reportPopulation('2028-03').tab==='Sheet1',
    'a manually chosen month with unresolved identity is saved with manual provenance and an explicit missing population');
  ok(S.reportImportMonth('2028-13',manualItem.match.values,{})===false,'month import rejects an invalid manually entered month number');
  const nov=chips.find(c=>c.dataset.month==='2026-11'); nov.click();
  ok(page.querySelector('[data-report-window] [data-month].on')&&page.querySelector('[data-report-window] [data-month].on').dataset.month==='2026-11','tapping a chip opens that month');
  ok(page.querySelector('[data-report-status]')?.dataset.reportStatus==='needs_review'&&
    page.querySelector('[data-report-status]').textContent.includes('Needs review'),'the selected-month status chip matches its unresolved source review');
  const populationCard=page.querySelector('.rep-pop-card');
  ok(populationCard&&populationCard.querySelector('[data-population-source-cell]')?.textContent==='B14'&&
    populationCard.textContent.includes('Nov 26'),'the population card shows the workbook cell and source tab beside its real figure');
  const compactView=page.querySelector('[data-return-sections]'),showAll=page.querySelector('[data-toggle-examinations]');
  const expectedRows=S.reportSummary('2026-11').sections.reduce((sum,section)=>sum+section.rows.filter(row=>!row.band).length,0);
  ok(compactView?.dataset.view==='compact'&&showAll?.textContent.includes('Show all examinations')&&
    page.querySelector('[data-examination-summary]')?.textContent.includes('Section totals include every line'),
    'the return starts compact while explaining that its totals include all form lines',JSON.stringify({view:compactView?.dataset.view,button:showAll?.textContent,summary:page.querySelector('[data-examination-summary]')?.textContent}));
  showAll.click();
  ok(page.querySelector('[data-return-sections]')?.dataset.view==='all'&&
    page.querySelectorAll('[data-return-sections] .rep-row').length>=expectedRows&&
    page.querySelector('[data-toggle-examinations]')?.textContent.includes('Show fewer examinations'),
    'Show all examinations expands the complete source-ordered form',JSON.stringify({view:page.querySelector('[data-return-sections]')?.dataset.view,rows:page.querySelectorAll('[data-return-sections] .rep-row').length,expectedRows,button:page.querySelector('[data-toggle-examinations]')?.textContent}));
  page.querySelector('[data-toggle-examinations]').click();
  const unclearNotice=page.querySelector('.rep-card [role="status"]');
  ok(unclearNotice&&unclearNotice.textContent.includes('2 rows have fewer figures than the form expects'),'the read-only month view explains parser-reported unclear rows');
  page.querySelector('[data-tab="analysis"]').click(); await new Promise(r=>setTimeout(r,90));
  const novHistory=page.querySelector('.rep-hist tbody tr[data-month="2026-11"]');
  ok(novHistory&&novHistory.querySelector('.rep-source-badge')?.textContent==='Workbook'&&novHistory.cells[5].textContent.includes('115,897')&&novHistory.cells[6].textContent!=='—'&&novHistory.cells[7].textContent!=='—','monthly history labels the protected source and calculates per-1,000 rates from the month population');
  ok(page.querySelector('.rep-hist thead')?.textContent.includes('Population used')&&page.querySelector('.rep-hist thead')?.textContent.includes('Positives / 1,000'),'monthly history names its denominator and both per-1,000 rates');
  const annualPopulation=page.querySelector('[data-population-year="2027"]');
  ok(annualPopulation&&annualPopulation.cells[1].textContent.includes('117,000')&&annualPopulation.cells[2].textContent.includes('+1,103')&&annualPopulation.cells[3].textContent.includes('+0.95%')&&annualPopulation.cells[4].textContent.includes('Jan 27')&&annualPopulation.cells[4].textContent.includes('B14'),'annual history compares first stated calendar-year values and keeps source tab/cell provenance');
  ok(page.querySelector('.rep-data-health')&&/changed between workbook reads/.test(page.querySelector('.rep-data-health').textContent),'population data health renders missing, carried, month changes, identity decisions, and same-month source conflicts');
  const monthSelect=page.querySelector('#repMonth');monthSelect.value='2028-04';monthSelect.dispatchEvent(new w.Event('change'));
  page.querySelector('[data-tab="return"]').click();
  const localReview=page.querySelector('[data-report-review]'),sourceDetails=page.querySelector('[data-review-source-rows]');
  ok(localReview&&localReview.textContent.includes('15 rows have fewer figures')&&sourceDetails&&sourceDetails.textContent.includes('K14')&&
    sourceDetails.textContent.includes('Q14')&&sourceDetails.textContent.includes('not recorded / not numeric')&&
    sourceDetails.textContent.includes('positives (derived from age groups) = 3 from P22 + Q22 + R22'),
    'the imported month review shows source cells, true blanks, and age-derived positive totals');
  page.querySelector('[data-tab="analysis"]').click();await new Promise(r=>setTimeout(r,50));
  const unmatchedCard=page.querySelector('.rep-map');
  ok(unmatchedCard&&unmatchedCard.textContent.includes('AJ73')&&unmatchedCard.textContent.includes('AO73')&&unmatchedCard.textContent.includes('AQ73')&&page.querySelector('[data-map-rows]'),
    'the analysis mapping card keeps the unmapped label, figure cells and workbook total visible');
  page.querySelector('[data-map-rows]').click();await new Promise(r=>setTimeout(r,30));
  let mapModal=w.document.querySelector('#layer .modal');
  ok(mapModal&&mapModal.textContent.includes('Label cell AJ73')&&mapModal.textContent.includes('AQ73')&&mapModal.querySelector('[data-add-new]'),
    'the mapping dialog exposes source cells and an Add new option');
  mapModal.querySelector('[data-add-new]').click();await new Promise(r=>setTimeout(r,220));
  let addModal=w.document.querySelector('#layer .modal');
  ok(addModal&&addModal.textContent.includes('AO73')&&addModal.textContent.includes('AP73')&&addModal.textContent.includes('AQ73'),
    'the new-line form carries every unmapped source-cell reference');
  addModal.querySelector('#newUnmatchedLabel').value='Serum amylase check';
  addModal.querySelector('[data-save]').click();await new Promise(r=>setTimeout(r,230));
  const addedLine=S.reportLines().find(line=>line.label==='Serum amylase check');
  ok(addedLine&&S.reportMonth('2028-04').values[addedLine.id].pos===0&&S.reportMonth('2028-04').values[addedLine.id].neg===31&&
    S.reportUnmatched('2028-04').length===0,'confirming Add new places the figures locally and removes only that unmapped row');
  page.querySelector('#repMonth').value='2028-03';page.querySelector('#repMonth').dispatchEvent(new w.Event('change',{bubbles:true}));
  page.querySelector('[data-tab="return"]').click();await new Promise(resolve=>setTimeout(resolve,60));
  const manualPopulationInput=page.querySelector('[data-population-input]');
  ok(manualPopulationInput&&page.querySelector('[data-population-manual]').textContent.includes('verified catchment population'),
    'a missing workbook population exposes a verified manual-entry field in the monthly report');
  manualPopulationInput.value='123456';page.querySelector('[data-save-population]').click();await new Promise(resolve=>setTimeout(resolve,80));
  ok(S.reportPopulation('2028-03').value===123456&&S.reportPopulation('2028-03').tab==='Manual entry'&&
    S.reportMonth('2028-03').meta.catchment===123456,'the report UI saves a manual population value and labels its provenance');
  page.querySelector('[data-clear-population]').click();await new Promise(resolve=>setTimeout(resolve,80));
  ok(S.reportPopulation('2028-03').status==='missing','clearing a manual entry restores the explicit missing state instead of inventing a replacement');
  w.LS.privateNames.connected=()=>false;
  S.clearReportSource();
  /* ——— stale copies: the service worker and the browser must not cache the sheet data ——— */
  const listeners={};const self={location:{origin:'https://example.test'},addEventListener:(t,fn)=>{listeners[t]=fn;}};
  vm.runInNewContext(read('sw.js'),{self,URL,console,Request,Response,AbortController,setTimeout,clearTimeout,fetch:async()=>({ok:false}),caches:{open:async()=>({match:async()=>null,put:async()=>{}})}});
  let handled=false;listeners.fetch({request:{url:'https://xakoyknvkktpcmyecoxx.supabase.co/rest/v1/rpc/private_report_workbook',method:'POST',headers:new Headers(),mode:'cors'},respondWith:()=>{handled=true;}});
  ok(!handled,'the service worker never handles the private workbook request');
  ok(/cache:'no-store'/.test(read('assets/js/core/private-names.js')),'the private workbook request bypasses the browser cache');
  done('report-tabs');
})().catch(e=>{console.error(e);process.exit(1)});
