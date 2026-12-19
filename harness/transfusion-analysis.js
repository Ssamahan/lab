/* Blood-transfusion analysis stays tied to recorded Section VIII fields.
   Blank group cells remain unknown; only complete totals are compared or trended. */
const {boot,ok,done}=require('./env');
(async()=>{
  const {w,go,errors}=await boot('#/dash');
  const S=w.LS.store,d=w.document;
  const tick=n=>new Promise(resolve=>setTimeout(resolve,n||180));
  const groups=S.REPORT_GROUPS.slice();
  const fullMonth=({open,req,recv,used,expired,returned})=>Object.fromEntries(groups.map(group=>[
    group,{open,req,recv,used,expired,returned}
  ]));
  S.clearPending();
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    db.reporting.months['2026-07']={month:'2026-07',meta:{},values:{},blood:fullMonth({open:10,req:5,recv:2,used:1,expired:0,returned:0}),notes:''};
    db.reporting.months['2026-08']={month:'2026-08',meta:{},values:{},blood:{
      'A-':{open:0,req:1,recv:2,used:1,expired:0,returned:0},
      'A+':{open:0,req:0,recv:0,used:0,expired:0,returned:0}
    },notes:''};
    db.reporting.months['2026-09']={month:'2026-09',meta:{},values:{},blood:fullMonth({open:10,req:4,recv:4,used:2,expired:0,returned:0}),notes:''};
    db.reporting.months['2026-10']={month:'2026-10',meta:{},values:{},blood:{
      'B+':{open:0,req:0,recv:0,used:4,expired:0,returned:0}
    },notes:''};
  },{action:'test.transfusion-seed'});
  S.clearPending();

  const complete=S.reportSummary('2026-07');
  ok(complete.bloodTotals.recv===16&&complete.bloodTotals.used===8&&complete.bloodTotals.end===88,
    'complete eight-group inputs produce full monthly totals');
  const partial=S.reportSummary('2026-08'),partialUsed=partial.bloodMetrics.used;
  ok(partial.bloodTotals.recv===null&&partial.bloodTotals.end===null,
    'partial summaries keep complete-total fields missing');
  ok(partial.blood['AB-'].used===null&&partial.blood['AB-'].end===null,
    'unrecorded groups and their closing balances stay unknown');
  ok(partial.blood['A+'].used===0&&partialUsed.known===2&&partialUsed.value===1&&!partialUsed.complete,
    'recorded zero remains visible and a partial sum names its two covered groups',JSON.stringify(partialUsed));
  const partialSeries=S.reportSeries().find(month=>month.key==='2026-08');
  ok(partialSeries.bloodRecv===null&&partialSeries.bloodUsed===null&&partialSeries.bloodEnd===null,
    'partial totals do not become zero-valued points in the monthly trend');
  await w.LS.shell.ensureCore('sheets');
  const partialPrint=w.LS.sheets.reportSheets(partial).join('');
  ok(partialPrint.includes('Recorded subtotal')&&partialPrint.includes('2/8 groups')&&partialPrint.includes('Blank groups remain missing'),
    'print output labels blood subtotals and the group coverage');
  ok(!partialPrint.includes('—'),'blank blood groups stay blank in the printed return');

  const shortfall=S.reportBloodReading('2026-10').groups.find(row=>row.group==='B+');
  ok(shortfall.end===0&&shortfall.shortfall===4,
    'a derived negative balance is clamped at zero and its shortfall is retained',JSON.stringify(shortfall));
  const carry=S.reportBloodCarryForward('2026-10'),carryB=carry.groups.find(row=>row.group==='B+'),carryAMetric=carry.groups.find(row=>row.group==='A-');
  ok(carry.previousKey==='2026-09'&&carryB.expectedOpening===12&&carryB.opening===0&&carryB.variance===-12,
    'the selected month checks each opening against the previous month closing');
  ok(carryAMetric.status==='opening-missing'&&carryAMetric.expectedOpening===12,
    'a known prior closing names the expected opening without filling a blank');
  ok(S.reportBloodCarryForward('2026-11').groups.find(row=>row.group==='B+').status==='prior-shortfall',
    'a shortfall-clamped zero is not treated as a verified carry-forward balance');
  ok(S.reportBloodCarryForward('2026-07').groups.every(row=>row.status==='no-previous-return'),
    'the first recorded month has no invented previous closing balance');

  await go('#/transfusion?month=2026-09'); await tick(250);
  const root=d.querySelector('#pageInner')||d.querySelector('#page');
  ok(!!root.querySelector('.transfusion-page-head')&&root.querySelector('.transfusion-page-head h1').textContent==='Blood Transfusion',
    'Blood Transfusion opens as its own screen');
  ok(!!d.querySelector('.nav-item[data-tab="transfusion"]'),'the screen is reachable from Operations navigation');
  ok(root.querySelector('#transfusionMonth').value==='2026-09','the route month parameter selects the requested return');
  ok(/48\/48 fields/.test(root.querySelector('.transfusion-status').textContent),
    'complete month coverage is stated against the eight-group return');
  ok(!!root.querySelector('#transfusionTrend svg'),'two complete monthly returns produce a trend');
  ok(root.querySelector('.transfusion-ratio-row b').textContent==='100%',
    'a supply ratio is calculated from complete recorded group figures');
  const comparison=root.querySelector('[data-comparison="recv"]');
  ok(comparison&&/32/.test(comparison.cells[1].textContent)&&/subtotal · 2\/8 groups/.test(comparison.cells[2].textContent),
    'comparisons show the recorded month and label the prior month subtotal',comparison&&comparison.textContent.replace(/\s+/g,' '));
  ok(comparison&&/—/.test(comparison.cells[3].textContent),
    'a change is withheld when either period is incomplete');
  const carryA=root.querySelector('[data-carry-forward="A-"]');
  ok(carryA&&carryA.dataset.carryForwardState==='mismatch'&&carryA.cells[1].textContent.includes('1')&&carryA.cells[2].textContent.includes('10')&&carryA.cells[3].textContent.includes('+9'),
    'the screen compares prior closing with the current opening by group');
  ok(root.querySelector('.transfusion-carry-forward').textContent.includes('does not overwrite either month'),
    'carry-forward review is read-only and keeps source figures unchanged');
  ok(root.querySelector('.transfusion-ledger-grid .card-foot a[href="#/reports?month=2026-09"]'),
    'the ledger links back to the source Monthly Report');

  root.querySelector('#transfusionMonth').value='2026-08';
  root.querySelector('#transfusionMonth').dispatchEvent(new w.Event('change',{bubbles:true})); await tick(120);
  const partialComparison=root.querySelector('[data-comparison="recv"]');
  ok(partialComparison&&/2 subtotal · 2\/8 groups/.test(partialComparison.cells[1].textContent),
    'the selected partial month shows its amount with explicit coverage');
  const zeroCell=root.querySelector('.transfusion-ledger-table [data-blood-group="A+"][data-blood-field="used"]');
  ok(zeroCell&&zeroCell.textContent==='0','the ledger prints a typed zero, not a dash');
  ok(root.querySelector('.transfusion-ledger-table [data-blood-group="AB-"][data-blood-field="used"]')?.textContent==='—',
    'the ledger prints a dash for a blank group, not a zero');
  ok(/A typed 0 is a recorded figure\. A blank is missing\./.test(root.textContent),
    'the screen explains the zero-versus-blank rule');

  root.querySelector('#transfusionMonth').value='2026-10';
  root.querySelector('#transfusionMonth').dispatchEvent(new w.Event('change',{bubbles:true})); await tick(120);
  const shortfallRow=root.querySelector('.transfusion-ledger-table tr.transfusion-shortfall');
  const closingCell=shortfallRow&&shortfallRow.querySelector('[data-blood-field="end"]');
  ok(shortfallRow&&closingCell&&closingCell.textContent==='0†'&&/4 packs/.test(closingCell.title),
    'the ledger flags an outflow shortfall instead of asserting a physical zero');
  const expectedOpening=root.querySelector('[data-carry-forward="A-"]');
  ok(expectedOpening&&expectedOpening.dataset.carryForwardState==='opening-missing'&&/Expected 12/.test(expectedOpening.cells[3].textContent),
    'a blank new-month opening shows the prior closing as its expected carry-forward');
  const badPrior=S.reportBloodCarryForward('2026-11').groups.find(row=>row.group==='B+');
  ok(badPrior.status==='prior-shortfall'&&badPrior.expectedOpening===null,
    'a shortfall-affected closing is withheld as a future opening balance');

  S.commit(db=>{
    db.reporting.months['2026-11']={month:'2026-11',meta:{},values:{},blood:fullMonth({open:10,req:5,recv:2,used:1,expired:0,returned:0}),notes:''};
    db.reporting.months['2026-12']={month:'2026-12',meta:{},values:{},blood:{'A-':{open:false},'AB+':{open:1.5},'A+':{open:'  '}},notes:''};
  },{action:'test.transfusion-invalid-opening'});
  S.clearPending();
  const invalidCarry=S.reportBloodCarryForward('2026-12'),invalidA=invalidCarry.groups.find(row=>row.group==='A-');
  ok(invalidA.status==='opening-invalid'&&invalidA.expectedOpening===11&&invalidCarry.summary.invalidOpenings===2,
    'nonblank invalid and fractional openings are identified rather than treated as blanks');
  const applied=S.reportBloodCarryForwardApply('2026-12'),invalidStored=S.reportMonth('2026-12').blood;
  ok(applied.ok&&applied.groups.includes('A+')&&!applied.groups.includes('A-')&&!applied.groups.includes('AB+')&&invalidStored['A+'].open===11,
    'carry-forward fills whitespace-only blanks but never overwrites invalid nonblank openings');
  ok(!errors.length,'the route and analysis render without runtime errors',errors.join(' | '));
  done('transfusion-analysis');
})().catch(error=>{console.error(error);process.exit(1)});
