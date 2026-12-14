/* Referred-sample lifecycle: dispatch and actual reception are distinct events;
   the two TAT clocks and the previous compliance KPI keep separate definitions. */
const {boot,ok,done}=require('./env');
const click=el=>el&&el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click',{bubbles:true,cancelable:true}));
const tick=(ms=180)=>new Promise(r=>setTimeout(r,ms));
const localInput=d=>{
  const p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());
};

(async()=>{
  const {w,go}=await boot('#/samples');
  if(w.LS.sync&&w.LS.sync.stopLive) w.LS.sync.stopLive();
  const S=w.LS.store, doc=w.document, now=Date.now();
  const receiptAt=new Date(now-120*60000).toISOString();
  const collectionAt=new Date(now-4*86400000).toISOString();
  const today=w.LSU.todayISO();
  w.eval(`LS.store.commit(d=>{
    d.samples.push({id:'life-dispatch-only',sampleId:'LIFE-001',patientName:'Sample One',patientId:'L001',
      sex:'Female',age:'28',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:'${w.LSU.isoLocal(new Date(now-4*86400000))}',collectionAt:'${collectionAt}',sentDate:null,
      receivedAt:null,resultedAt:null,status:'Collected',priority:'Routine',tatTargetDays:3,collector:'Reception',source:'register',manifestId:null,tests:['Serum Creatinine']});
    d.samples.push({id:'life-status',sampleId:'LIFE-002',patientName:'Sample Two',patientId:'L002',
      sex:'Male',age:'39',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:'${w.LSU.isoLocal(new Date(now-4*86400000))}',collectionAt:'${collectionAt}',sentDate:'${w.LSU.isoLocal(new Date(now-3*86400000))}',
      receivedAt:'${receiptAt}',resultedAt:null,status:'Received',priority:'Routine',tatTargetDays:3,collector:'Reception',source:'register',manifestId:null,tests:['Serum Creatinine']});
    d.samples.push({id:'life-reported-no-reception',sampleId:'LIFE-003',patientName:'Sample Three',patientId:'L003',
      sex:'Female',age:'32',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:LSU.todayISO(),collectionAt:LSU.nowISO(),sentDate:LSU.todayISO(),receivedAt:null,
      resultedAt:LSU.nowISO(),resultDate:LSU.todayISO(),resultValue:'88',status:'Reported',priority:'Routine',tatTargetDays:3,
      collector:'Reception',resultBy:'Laboratory',source:'register',manifestId:null,tests:['Serum Creatinine']});
    d.samples.push({id:'life-reported-zero',sampleId:'LIFE-004',patientName:'Sample Four',patientId:'L004',
      sex:'Female',age:'41',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:LSU.todayISO(),collectionAt:LSU.nowISO(),sentDate:LSU.todayISO(),receivedAt:'${receiptAt}',
      resultedAt:LSU.nowISO(),resultDate:LSU.todayISO(),resultValue:0,status:'Done',priority:'Routine',tatTargetDays:3,
      collector:'Reception',resultBy:'Laboratory',source:'register',manifestId:null,tests:['Serum Creatinine']});
    d.samples.push({id:'life-inflight-testing',sampleId:'LIFE-005',patientName:'Sample Five',patientId:'L005',
      sex:'Female',age:'35',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:LSU.todayISO(),collectionAt:LSU.nowISO(),sentDate:LSU.todayISO(),receivedAt:null,
      resultedAt:null,status:'Testing',priority:'Routine',tatTargetDays:3,collector:'Reception',source:'register',manifestId:null,tests:['Serum Creatinine']});
    d.samples.push({id:'life-inflight-shipped',sampleId:'LIFE-006',patientName:'Sample Six',patientId:'L006',
      sex:'Male',age:'47',test:'Serum Creatinine',testCode:'SC',cat:'General',hospital:'CHUK',healthFacility:'Ruli HC',
      collectionDate:LSU.todayISO(),collectionAt:LSU.nowISO(),sentDate:LSU.todayISO(),receivedAt:null,
      resultedAt:null,status:'Shipped',priority:'Routine',tatTargetDays:3,collector:'Reception',source:'register',manifestId:null,tests:['Serum Creatinine']});
  },{action:'test.sample.lifecycle'});`);

  const dispatch=dbSample('life-dispatch-only');
  const unstarted=S.testingLabTATFor(dispatch);
  ok(!S.receivedEvidence(dispatch)&&!unstarted.started&&unstarted.awaitingReception,
    'collection, no dispatch, and a Collected status do not start Testing-lab TAT');
  ok(unstarted.startFrom==='unknown'&&unstarted.elapsedH===null&&unstarted.dueAt===null&&!unstarted.breached,
    'an unreceived sample has no Testing-lab clock, due date, or breach');
  ok(S.referralTATFor(dispatch).awaitingDispatch,'Referral TAT waits for a dispatch date');
  const statusOnly=S.testingLabTATFor({...dispatch,status:'Received'});
  const dateOnly=S.testingLabTATFor({...dispatch,receivedAt:today,status:'Received'});
  ok(!statusOnly.started&&!dateOnly.started,
    'a Received label or date-only legacy value is not an actual reception timestamp');

  const legacyResult=dbSample('life-reported-no-reception');
  const missingReceiptResult=S.testingLabTATFor(legacyResult);
  ok(missingReceiptResult.done&&!missingReceiptResult.durationAvailable&&missingReceiptResult.elapsedH===null,
    'a report without reception or a saved fallback remains unmeasured for Testing-lab TAT');
  const legacyKpi=S.legacyKpiTATFor(legacyResult);
  ok(legacyKpi.startFrom==='collection'&&legacyKpi.durationAvailable,
    'the previous compliance KPI still falls back to collection time/date');
  ok(S.referralTATFor(legacyResult).durationAvailable,
    'Referral TAT uses the dispatch date even when reception time is unknown');
  const testingRows=S.testingLabTAT(12).find(x=>x.lab==='CHUK');
  const referralRows=S.referralTAT(12).find(x=>x.lab==='CHUK');
  ok(!!testingRows&&testingRows.unmeasuredResulted>=1&&testingRows.timedResulted>=1&&testingRows.compliance!=null,
    'Testing-lab summaries report unknown results separately from measured results');
  ok(!!referralRows&&referralRows.timedResulted>=1&&referralRows.compliance!=null,
    'Referral TAT summaries use dispatch-to-result measurements independently');

  await go('#/samples');
  w.LS.modules.samples.openSample('life-reported-zero'); await tick(220);
  const zeroDrawer=doc.querySelector('.drawer');
  ok(doc.querySelector('#resVal')&&doc.querySelector('#resVal').value==='0',
    'a numeric zero result remains visible as a valid result value');
  ok(zeroDrawer&&Array.from(zeroDrawer.querySelectorAll('.custody-step')).at(-1).classList.contains('done'),
    'legacy completed results show Reported in the lifecycle even when their old status label differs');
  ok(zeroDrawer&&zeroDrawer.textContent.includes('Referral TAT (dispatch to result)')
    &&zeroDrawer.textContent.includes('Testing-lab TAT (reception to result)'),
    'sample detail names both turnaround metrics explicitly');
  click(doc.querySelector('#layer .drawer [data-close]')); await tick(220);

  w.LS.modules.samples.openSample('life-dispatch-only'); await tick(220);
  click(doc.querySelector('[data-add-manifest]')); await tick(220);
  const manifestPick=doc.querySelector('[data-man-pick][value="life-dispatch-only"]');
  ok(!!manifestPick&&manifestPick.checked,'a Collected sample can be added to its referral manifest');
  click(doc.querySelector('[data-gen]')); await tick(320);
  const manifested=dbSample('life-dispatch-only');
  ok(manifested.status==='Shipped'&&manifested.sentDate&&!manifested.receivedAt&&!manifested.testingAt,
    'manifest creation records dispatch without inventing reception or testing timestamps');
  ok(S.referralTATFor(manifested).started&&S.testingLabTATFor(manifested).awaitingReception,
    'dispatch starts Referral TAT but not Testing-lab TAT');
  ok(dbSample('life-inflight-testing').status==='Testing'&&!dbSample('life-inflight-testing').receivedAt
    &&dbSample('life-inflight-shipped').status==='Shipped',
    'manifest generation leaves existing Shipped and Testing records unchanged');
  click(doc.querySelector('#layer .drawer [data-close]')); await tick(220);

  /* A legacy in-flight Testing record with no reception time can still be reported;
     the staff member must save one of the two explicit provenance choices. */
  w.LS.modules.samples.openSample('life-inflight-testing'); await tick(220);
  ok(!!doc.querySelector('[data-tat-fallback="report-date"]')&&!!doc.querySelector('[data-tat-fallback="unknown"]'),
    'result entry offers report-date estimate and Unknown when reception time is absent');
  doc.querySelector('#resVal').value='91';
  doc.querySelector('#resWhen').value=localInput(new Date());
  click(doc.querySelector('[data-save-result]')); await tick(160);
  ok(!dbSample('life-inflight-testing').resultedAt,
    'the result remains unsaved until a missing-reception provenance choice is made');
  click(doc.querySelector('[data-tat-fallback="unknown"]'));
  click(doc.querySelector('[data-save-result]')); await tick(320);
  const unknownSaved=dbSample('life-inflight-testing');
  ok(unknownSaved.status==='Reported'&&unknownSaved.resultValue==='91'&&unknownSaved.tatReceptionFallback==='unknown'
    &&unknownSaved.tatReceptionFallbackBy===w.LS.auth.user.name&&!!unknownSaved.tatReceptionFallbackAt,
    'Unknown is saved with the reporting actor and does not block result entry');
  const unknownTat=S.testingLabTATFor(unknownSaved);
  ok(!unknownTat.durationAvailable&&unknownTat.unknownConfirmed&&S.legacyKpiTATFor(unknownSaved).startFrom==='collection',
    'Unknown stays unmeasured in the new clock while the prior KPI keeps its collection fallback');
  w.LS.modules.samples.openSample('life-inflight-testing'); await tick(220);
  ok(doc.querySelector('.drawer').textContent.includes('Unknown · set by '+w.LS.auth.user.name),
    'the detail view visibly identifies the Unknown choice and who set it');
  click(doc.querySelector('#layer .drawer [data-close]')); await tick(220);

  /* A second in-flight record chooses the explicitly marked report-date estimate. */
  w.LS.modules.samples.openSample('life-inflight-shipped'); await tick(220);
  doc.querySelector('#resVal').value='76';
  doc.querySelector('#resWhen').value=localInput(new Date());
  click(doc.querySelector('[data-tat-fallback="report-date"]'));
  click(doc.querySelector('[data-save-result]')); await tick(320);
  const estimatedSaved=dbSample('life-inflight-shipped');
  const estimatedTat=S.testingLabTATFor(estimatedSaved);
  ok(estimatedSaved.status==='Reported'&&estimatedSaved.tatReceptionFallback==='report-date'
    &&estimatedSaved.tatReceptionFallbackBy===w.LS.auth.user.name&&estimatedTat.durationAvailable
    &&estimatedTat.estimated&&estimatedTat.elapsedH===0,
    'report-date fallback is saved as an estimated zero-hour Testing-lab TAT with its actor');
  w.LS.modules.samples.openSample('life-inflight-shipped'); await tick(220);
  ok(doc.querySelector('.drawer').textContent.includes('Estimated from report date · set by '+w.LS.auth.user.name),
    'the estimated basis and actor stay visible after reporting');
  click(doc.querySelector('#layer .drawer [data-close]')); await tick(220);

  /* Record an actual reception separately and move the new sample into Testing. */
  w.LS.modules.samples.openSample('life-dispatch-only'); await tick(220);
  click(doc.querySelector('[data-edit-rec]')); await tick(220);
  const actualReceipt=localInput(new Date());
  doc.querySelector('#edRecv').value=actualReceipt.slice(0,10);
  doc.querySelector('#edRecvT').value=actualReceipt.slice(11,16);
  doc.querySelector('#edStatus').value='Testing';
  click(doc.querySelector('.modal-scrim [data-save]')); await tick(300);
  const receivedForTest=dbSample('life-dispatch-only');
  ok(receivedForTest.status==='Testing'&&!!receivedForTest.receivedAt&&!!receivedForTest.testingAt&&!!receivedForTest.receivedBy,
    'staff record actual reception and begin testing as separate post-dispatch events');
  w.LS.modules.samples.openSample('life-dispatch-only'); await tick(220);
  doc.querySelector('#resVal').value='91';
  doc.querySelector('#resWhen').value=localInput(new Date());
  click(doc.querySelector('[data-save-result]')); await tick(300);
  const dispatchReported=dbSample('life-dispatch-only');
  ok(dispatchReported.status==='Reported'&&dispatchReported.resultValue==='91'
    &&S.testingLabTATFor(dispatchReported).startFrom==='reception',
    'an actual reception stamp starts Testing-lab TAT and result entry advances to Reported');
  click(doc.querySelector('#layer .drawer [data-close]')); await tick(220);

  w.LS.modules.samples.openSample('life-status'); await tick(220);
  const labels=Array.from(doc.querySelectorAll('.custody-step .cs-t')).map(x=>x.textContent.trim());
  ok(['Collected','Shipped','Received at CHUK','Testing','Tested','Reported'].every((x,i)=>labels[i]===x),
    'the detail timeline follows collected → shipped → received → testing → tested → reported',labels.join(' | '));
  ok(!!doc.querySelector('#resWhen')&&doc.querySelector('#resWhen').type==='datetime-local',
    'result entry lets staff choose a report date and time');

  /* A status change alone cannot bypass the result form. */
  click(doc.querySelector('[data-edit-rec]')); await tick(220);
  const status=doc.querySelector('#edStatus');
  ok(!!status&&Array.from(status.options).some(o=>o.value==='Testing')&&Array.from(status.options).some(o=>o.value==='Reported'),
    'the editable lifecycle distinguishes Testing from Reported');
  status.value='Reported';
  click(doc.querySelector('[data-save]')); await tick(160);
  ok(dbSample('life-status').status==='Received'&&!dbSample('life-status').resultedAt,
    'changing Received directly to Reported is rejected without entered results');
  status.value='Testing';
  click(doc.querySelector('[data-save]')); await tick(300);
  ok(dbSample('life-status').status==='Testing','the received sample can move to Testing');

  /* Enter a value with an operator-chosen report time. */
  w.LS.modules.samples.openSample('life-status'); await tick(220);
  const reportWhen=new Date(Date.now()-30*60000), input=localInput(reportWhen);
  doc.querySelector('#resVal').value='88';
  doc.querySelector('#resWhen').value=input;
  click(doc.querySelector('[data-save-result]')); await tick(320);
  const saved=dbSample('life-status');
  ok(saved.status==='Reported'&&saved.resultValue==='88','entering result values moves status to Reported');
  ok(saved.resultedAt===new Date(input).toISOString()&&saved.resultDate===input.slice(0,10),
    'the selected local report date/time is saved as the result timestamp',saved.resultedAt);
  const elapsed=S.testingLabTATFor(saved);
  ok(elapsed.startFrom==='reception'&&elapsed.durationAvailable&&elapsed.elapsedH>0&&elapsed.elapsedH<2,
    'Testing-lab TAT is measured from actual reception',elapsed.elapsedH);
  const afterReport=S.testingLabTAT(12).find(x=>x.lab==='CHUK');
  ok(!!afterReport&&afterReport.timedResulted>=1&&afterReport.compliance!=null&&afterReport.avgH!=null,
    'reported actual-reception samples contribute to Testing-lab TAT summaries');

  function dbSample(id){ return S.db().samples.find(x=>x.id===id); }
  done('sample-lifecycle');
})().catch(e=>{console.error(e);process.exit(1);});
