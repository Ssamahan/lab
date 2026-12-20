'use strict';
/* Date-only regression fixtures are deliberately historical and deterministic.
   The ordinary current-date smoke below always freezes to the actual test start,
   while operational dates and zone-less wall times are interpreted in Kigali. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {boot}=require('./env');
const TZ='Africa/Kigali';
const actualRunStartUtc=new Date().toISOString();
function dateInKigali(value){
  const parts={};
  new Intl.DateTimeFormat('en-GB',{timeZone:TZ,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(new Date(value)).forEach(x=>{if(x.type!=='literal')parts[x.type]=x.value;});
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function dateLongInKigali(value){
  return new Intl.DateTimeFormat('en-GB',{timeZone:TZ,weekday:'long',day:'numeric',month:'long'}).format(new Date(value));
}
(async()=>{
  const {w,dom,go}=await boot('#/dash',{now:actualRunStartUtc});
  try{
    const U=w.LSU,S=w.LS.store,doc=w.document,db=S.db(),today=dateInKigali(actualRunStartUtc);
    S.sync&&S.sync.stopLive&&S.sync.stopLive();
    assert.equal(U.todayISO(),today,'todayISO follows the actual execution instant in Africa/Kigali');
    assert.equal(U.monthKey(),today.slice(0,7),'the current month follows the Kigali operational date');
    assert.equal(doc.querySelector('[data-cc-date]').textContent,dateLongInKigali(actualRunStartUtc),
      'the Command Center header displays today in Kigali');
    assert.equal(U.nowISO(),new w.Date(actualRunStartUtc).toISOString(),'audit/sync instants remain UTC ISO timestamps');
    assert.match(U.nowISO(),/Z$/,'UTC audit/sync timestamps retain their UTC designator');

    // Boundary cases are named fixed fixtures, not replacements for the live clock.
    const boundaries=[
      ['2026-12-20T21:59:59.999Z','2026-12-20'],
      ['2026-12-20T22:00:00.000Z','2026-12-21'],
      ['2026-01-31T21:59:59.999Z','2026-01-31'],
      ['2026-01-31T22:00:00.000Z','2026-02-01'],
      ['2026-12-31T21:59:59.999Z','2026-12-31'],
      ['2026-12-31T22:00:00.000Z','2027-01-01'],
      ['2028-02-28T22:00:00.000Z','2028-02-29'],
      ['2028-02-29T22:00:00.000Z','2028-03-01']
    ];
    boundaries.forEach(([instant,expected])=>assert.equal(U.kigaliISO(new w.Date(instant)),expected,
      instant+' converts to the expected Kigali calendar date'));
    assert.equal(U.addDays('2026-01-31',1),'2026-02-01','date-only addition crosses month end');
    assert.equal(U.addDays('2026-12-31',1),'2027-01-01','date-only addition crosses year end');
    assert.equal(U.addDays('2028-02-28',1),'2028-02-29','date-only addition includes leap day');
    assert.equal(U.addDays('2028-02-29',1),'2028-03-01','date-only addition leaves leap February');
    assert.equal(U.monthRange('2028-02').length,29,'the leap-year February range has 29 dates');
    assert.equal(U.fmtDT('2026-12-20T23:10'),'20 Dec · 23:10','zone-less operational timestamps format as Kigali wall time');
    assert.equal(U.parseKigaliDateTime('2026-12-20T23:10').toISOString(),'2026-12-20T21:10:00.000Z',
      'datetime-local wall time converts to its correct UTC instant');
    assert.equal(U.kigaliDateTimeLocal(U.parseKigaliDateTime('2026-12-20T23:10')),'2026-12-20T23:10',
      'Kigali datetime-local formatting and parsing round-trip');
    assert.equal(S.tatStartOf({receivedAt:'2026-12-20T23:10'}).at.toISOString(),'2026-12-20T21:10:00.000Z',
      'a zone-less reception stamp is treated as Kigali wall time by the TAT clock');
    assert.equal(S.tatFor({receivedAt:'2026-12-20T23:10',resultedAt:'2026-12-21T00:10:00.000Z',tatTargetDays:1}).elapsedH,3,
      'TAT elapsed hours use Kigali reception time and preserve the existing duration calculation');
    assert(Number.isNaN(U.parseKigaliDateTime('2026-02-30T10:00').getTime()),'invalid wall dates are rejected');

    const currentMonth=U.monthKey();
    assert.equal(S.monthlyThroughput(12).at(-1).key,currentMonth,'monthly report throughput ends in the current Kigali month');
    assert.equal(S.referralTATSeries(null,12).at(-1).key,currentMonth,'referral trend ends in the current Kigali month');

    const originalActive=S.activeStaff;
    const duty={id:'clock-duty',name:'Synthetic Duty QA',status:'active',role:'Synthetic QA',post:'QA',pattern:'dayonly',joinDate:today};
    const onLeave={id:'clock-leave-today',name:'Synthetic Leave Today',status:'active',role:'Synthetic QA',post:'QA',pattern:'dayonly',joinDate:today};
    const futureLeave={id:'clock-leave-tomorrow',name:'Synthetic Leave Tomorrow',status:'active',role:'Synthetic QA',post:'QA',pattern:'dayonly',joinDate:today};
    const trainee={id:'clock-trainee',name:'Synthetic Trainee',status:'active',role:'Synthetic QA',post:'QA',pattern:'dayonly',joinDate:today};
    const joiner={id:'clock-joiner',name:'Synthetic Joiner',status:'active',role:'Synthetic QA',post:'QA',pattern:'dayonly',joinDate:U.addDays(today,-4)};
    const tomorrow=U.addDays(today,1),yesterday=U.addDays(today,-1);
    const priorLeaveCount=(db.leaves||[]).length;
    db.leaves=db.leaves||[];
    db.leaves.push(
      {id:'clock-leave-record-today',staffId:onLeave.id,type:'AL',from:today,to:tomorrow,status:'Approved'},
      {id:'clock-leave-record-future',staffId:futureLeave.id,type:'AL',from:tomorrow,to:tomorrow,status:'Approved'}
    );
    assert.equal(S.leaveFor(onLeave,today).id,'clock-leave-record-today','leave covering today is active on the Kigali date');
    assert.equal(S.leaveFor(futureLeave,today),null,'leave beginning tomorrow does not activate early');
    S.activeStaff=()=>[onLeave,futureLeave];
    await go('#/leave');
    const offToday=w.LS.modules.leave.offToday();
    assert(offToday.some(row=>row.staff.id===onLeave.id&&row.kind==='leave'),'Today/leave status includes the record covering today');
    assert(!offToday.some(row=>row.staff.id===futureLeave.id&&row.kind==='leave'),'tomorrow-only leave is not shown as leave today');

    const month=today.slice(0,7),plan={label:'Synthetic current-date check',dates:[today],staff:[
      {id:duty.id,name:duty.name,codes:['D']},{id:onLeave.id,name:onLeave.name,codes:['OFF']},
      {id:futureLeave.id,name:futureLeave.name,codes:['OFF']}
    ],meta:{draft:true,synthetic:true}};
    db.workingPlans[month]={primary:plan,versions:[]};
    S.activeStaff=()=>[duty,onLeave,futureLeave];
    assert(S.planCovers(today),'the synthetic plan covers the Kigali date');
    assert.equal(S.shiftState(duty,today).kind,'day','the saved day-duty code applies to the Kigali date');
    const dashRoot=doc.getElementById('page');
    w.LS.modules.dash.render(dashRoot,{});
    assert(dashRoot.textContent.includes(U.fmtDate(today)),'Today/duty panel labels the plan with the Kigali operational date');
    assert(dashRoot.querySelector('[data-duty-kind="day"]'),'Today/duty panel renders the staff row on day duty');

    // Long synthetic plan projection proves the current marker is date-driven without changing the saved plan.
    const extendedDates=Array.from({length:64},(_,i)=>U.addDays(today,i-31));
    const extendedPlan={label:'Synthetic 64-day clock span',dates:extendedDates,staff:[
      {id:duty.id,name:duty.name,codes:extendedDates.map(()=> 'D')}
    ],meta:{draft:true,synthetic:true}};
    db.workingPlans[month]={primary:extendedPlan,versions:[]};
    const beforeProjection=JSON.stringify(extendedPlan);
    await go('#/roster?month='+month);
    assert.equal(doc.querySelectorAll('.cal-date-heading').length,64,'an extended 64-day working plan remains viewable');
    assert.equal(doc.querySelectorAll('.cal-date-heading.today').length,1,'the extended plan marks exactly the dynamic Kigali date as today');
    assert.equal(doc.querySelector('.cal-date-heading.today').dataset.date,today,'the today marker matches the operational date');
    assert.equal(JSON.stringify(db.workingPlans[month].primary),beforeProjection,'viewing the extended plan does not alter its stored dates or shifts');

    // Training waiting days are computed from the dynamic current date, not a test epoch.
    db.trainings=db.trainings||[];
    db.trainings.push({id:'clock-training-record',title:'Synthetic external course',location:'Partner site',type:'external',
      start:U.addDays(today,-3),end:yesterday,status:'completed',labTraining:true,attendees:[trainee.id]});
    S.activeStaff=()=>[trainee,joiner];
    await go('#/training');
    const fifo=w.LS.modules.training.fifoData();
    assert.equal(fifo.find(row=>row.s.id===trainee.id).days,1,'completed training wait is measured through Kigali yesterday');
    assert.equal(fifo.find(row=>row.s.id===joiner.id).days,4,'untrained wait is measured from the join date to Kigali today');

    // Stock expiry uses date-only lot values against the same operational today.
    const stockItem={id:'clock-stock-item',name:'Synthetic Clock Reagent',unit:'vials',threshold:0,unitCost:0};
    db.catalog.consumables.push(stockItem);
    db.stock.batches.push({id:'clock-stock-lot',cid:stockItem.id,qty:2,expiry:today,received:today});
    const stock=S.stockOverview().find(item=>item.id===stockItem.id);
    assert.equal(stock.nearest.expiry,today,'stock selector keeps the lot expiry date intact');
    assert.equal(U.daysBetween(today,stock.nearest.expiry),0,'a lot expiring today has zero days remaining');
    assert.equal(stock.expiring,true,'stock expiry status is relative to Kigali today');

    // A synthetic referral instant without a stored result-date field falls into the Kigali day/month.
    const syntheticResult={id:'clock-referral-result',sampleId:'SYN-CLOCK',patientName:'Synthetic QA',patientId:'SYN-001',
      sex:'',dob:'',age:'',test:'Synthetic date check',testCode:'SYN',cat:'Synthetic',hospital:'NRL',healthFacility:'Synthetic QA',
      collectionDate:today,collectionAt:today+'T09:00:00',receivedAt:null,sentDate:today,resultedAt:actualRunStartUtc,
      resultDate:null,priority:'Routine',status:'Done',source:'register',resultValue:'Synthetic'};
    db.samples.push(syntheticResult);
    const todayThroughput=S.throughput(1)[0];
    assert.equal(todayThroughput.date,today,'daily reporting window ends on Kigali today');
    assert(todayThroughput.resulted>=1,'result instants with no saved date are grouped by their Kigali calendar date');
    const currentMonthly=S.monthlyThroughput(12).find(row=>row.key===currentMonth);
    assert(currentMonthly&&currentMonthly.resulted>=1,'monthly throughput groups result instants by Kigali month');
    assert(S.feed().some(item=>item.text.includes('SYN-CLOCK')),'the live feed keeps current result instants in the Kigali recent window');

    // Equipment due dates and the current six-month trend are based on the same date.
    db.equipment.push(
      {id:'clock-eq-overdue',name:'Synthetic Clock Analyzer Overdue',role:'analyzer',model:'Synthetic',manufacturer:'Synthetic',serial:'SYN-EQ-1',location:'QA',status:'operational',uptime:100,lastPM:yesterday,nextPM:yesterday,pmIntervalDays:180,services:[],downtime:[]},
      {id:'clock-eq-tomorrow',name:'Synthetic Clock Analyzer Tomorrow',role:'analyzer',model:'Synthetic',manufacturer:'Synthetic',serial:'SYN-EQ-2',location:'QA',status:'operational',uptime:100,lastPM:today,nextPM:tomorrow,pmIntervalDays:180,services:[],downtime:[]}
    );
    await go('#/equipment');
    const equipmentText=doc.getElementById('page').textContent;
    assert.match(equipmentText,/Synthetic Clock Analyzer Overdue[\s\S]*?overdue/i,'equipment marks a date before Kigali today as overdue');
    assert.match(equipmentText,/Synthetic Clock Analyzer Tomorrow[\s\S]*?in 1d/i,'equipment reports tomorrow relative to Kigali today');
    assert(equipmentText.includes(U.M3[+today.slice(5,7)-1]),'equipment trend labels include the current Kigali month');

    // Reports retain their existing selected period; fallback behavior follows the live month.
    const savedMonths=S.reportMonths().slice(),selected=savedMonths[0]||currentMonth;
    await go('#/reports?month='+selected);
    assert.equal(w.LS.modules.reports.month(),selected,'opening reports preserves a selected/saved reporting period');
    const originalReportMonths=S.reportMonths;
    S.reportMonths=()=>[];
    w.LS.modules.reports.render(doc.getElementById('page'),{});
    assert.equal(w.LS.modules.reports.month(),currentMonth,'an empty report register defaults to the current Kigali month');
    S.reportMonths=originalReportMonths;

    // Export metadata shows Kigali civil time; audit/sync timestamps above remain UTC.
    const originalDownload=U.download;let exported=null;
    U.download=(name,data,mime)=>{exported={name,text:String(data),mime};};
    const filename='synthetic-clock-'+today+'.csv';
    U.exportCSV(filename,[['Synthetic QA','current date']],{title:'Synthetic clock verification',actor:'Synthetic QA'});
    U.download=originalDownload;
    assert(exported&&exported.name===filename,'document export filename uses the dynamic Kigali date');
    const expectedGenerated=new w.Date(actualRunStartUtc).toLocaleString('en-GB',{timeZone:TZ});
    assert(exported.text.includes(expectedGenerated),'exported document timestamp is the actual instant displayed in Kigali');

    // The currently selected month does not change during the read-only date checks.
    assert.deepEqual(S.reportMonths(),savedMonths,'date checks leave reporting periods and records unchanged');

    // Legacy sample upgrades attribute instant results in Kigali and parse a date-only result as Kigali wall time.
    const migrationDb=JSON.parse(JSON.stringify(S.db()));
    migrationDb.samples.push(
      {id:'clock-legacy-instant',sampleId:'SYN-LEGACY-INSTANT',test:'Synthetic',resultDate:null,resultedAt:'2026-12-20T22:30:00.000Z'},
      {id:'clock-legacy-date-only',sampleId:'SYN-LEGACY-DATE',test:'Synthetic',resultDate:'2026-12-20',resultedAt:null}
    );
    assert(S.importJSON(migrationDb),'synthetic legacy register imports through the normalizer');
    const migrated=S.db().samples;
    assert.equal(migrated.find(s=>s.id==='clock-legacy-instant').resultDate,'2026-12-21',
      'legacy result-date migration attributes an instant using the Kigali calendar date');
    assert.equal(migrated.find(s=>s.id==='clock-legacy-date-only').resultedAt,'2026-12-20T15:00:00.000Z',
      'legacy date-only result timestamps are interpreted as 17:00 Kigali, not device-local time');
    db.leaves.splice(priorLeaveCount,2);
    S.activeStaff=originalActive;
    console.log('kigali-clock: dynamic current date, Kigali boundaries, legacy result-date migration, reception/TAT wall-time parsing, long plans, dashboard/duty, training, stock, leave, equipment, reports, UTC timestamps and generated CSV passed');
  }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}

  const boundary={now:'2026-01-31T22:00:00.000Z'};
  const check=await boot('#/dash',boundary);
  try{
    assert.equal(check.w.LSU.todayISO(),'2026-02-01','the frozen UTC instant at 22:00 becomes the next Kigali day');
    assert.equal(check.w.LSU.monthKey(),'2026-02','the frozen UTC instant crosses into the next Kigali month');
    assert.equal(check.w.document.querySelector('[data-cc-date]').textContent,dateLongInKigali(boundary.now),
      'the dashboard header crosses Kigali midnight without relying on the device timezone');
    const savedReportMonths=check.w.LS.store.reportMonths;
    check.w.LS.store.reportMonths=()=>[];
    await check.go('#/reports');
    assert.equal(check.w.LS.modules.reports.month(),'2026-02','empty-report fallback crosses the Kigali month boundary');
    check.w.LS.store.reportMonths=savedReportMonths;
  }finally{await new Promise(resolve=>setTimeout(resolve,100));check.dom.window.close();}
  if(process.env.WRITE_CLOCK_CHECKPOINT==='1'){
    const runFinishedAtUtc=new Date().toISOString();
    const qaSource=fs.readFileSync(path.join(__dirname,'browser-modernization-qa.cjs'),'utf8');
    const fixtureClock=qaSource.match(/const FIXTURE_CLOCK_UTC='([^']+)'/);
    if(!fixtureClock) throw new Error('The historical visual-QA fixture clock was not found.');
    const repo=path.resolve(__dirname,'..');
    const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim();
    const sourceBranch=execFileSync('git',['branch','--show-current'],{cwd:repo,encoding:'utf8'}).trim();
    const sourceWorktreeModified=!!execFileSync('git',['status','--porcelain'],{cwd:repo,encoding:'utf8'}).trim();
    const checkpoint={runStartedAtUtc:actualRunStartUtc,runFinishedAtUtc,
      kigaliOperationalDate:dateInKigali(runFinishedAtUtc),kigaliOperationalDateAtStart:dateInKigali(actualRunStartUtc),
      fixtureDate:fixtureClock[1].slice(0,10),applicationVersion:require('../package.json').version,
      sourceReference:'git:'+sourceBranch+'@'+sourceCommit,sourceWorktreeModified,
      sourceFiles:['assets/js/core/utils.js','assets/js/core/store.js',
        'assets/js/modules/samples.js','assets/js/modules/equipment.js','assets/js/modules/stock.js','assets/js/modules/report.js','harness/kigali-clock.js']};
    const output=path.resolve(process.env.LAB_CLOCK_CHECKPOINT_OUT||path.resolve(__dirname,'../docs/modernization/visual-evidence/clock-correction-checkpoint.json'));
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(checkpoint,null,2));
    console.log('clock-correction-checkpoint: '+path.relative(path.resolve(__dirname,'..'),output));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
