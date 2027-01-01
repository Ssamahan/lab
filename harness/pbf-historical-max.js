/* The denominator for a legacy visit may be reconstructed only from a saved
   same-period sheet with the exact question IDs. Other legacy paths retain the
   current-bank fallback but are identified as provisional; a visit with no sheet
   is never turned into a zero-question scorecard. */
'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const click=el=>el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click',{bubbles:true,cancelable:true}));

(async()=>{
  const {w,dom,go}=await boot('#/pbf');
  try{
    const S=w.LS.store, P=w.LS.modules.pbf, d=w.document;
    S.sync&&S.sync.stopLive&&S.sync.stopLive();
    P.questions(); // finish one-time bank setup before this isolated fixture replaces it

    const savedMax={q2:2,q3:3,q5:2,q7:5,q8:3,q17:2,q18:2,q6cv82zbq:3.5,qrtx0mtow:2.5};
    const qids=Object.keys(savedMax), answers={
      q2:2,q3:3,q5:2,q7:5,q8:2,q17:2,q18:2,q6cv82zbq:3,qrtx0mtow:2
    };
    const currentMax={q2:2,q3:25,q5:2,q7:5,q8:2,q17:25,q18:2,q6cv82zbq:2,qrtx0mtow:2};
    assert.equal(Object.values(savedMax).reduce((a,b)=>a+b,0),25,'fixture sheet totals 25 marks');
    assert.equal(Object.values(currentMax).reduce((a,b)=>a+b,0),67,'fixture current bank totals 67 marks');

    const bankIds=qids.concat(['historical-extra','conflict-q1','conflict-q2']);
    const db=S.db(), domain=(db.pbfDomains||[])[0]?.key||'quality';
    db.pbfQuestions=bankIds.map((id,i)=>({id,domain,text:'Historical test question '+id,
      max:currentMax[id]||(id==='historical-extra'?4:9),order:(i+1)*10,active:true}));
    const legacy=(id,hcName,quarter,fy,marks,extra)=>({
      id,hcName,quarter,fy,date:'2026-10-21',assessor:'Synthetic assessor',
      answers:Object.assign({},marks,extra?{'historical-extra':1}:{}),pending:false
    });
    const matchingPeer={
      id:'saved-q1-sheet',hcName:'Trace Sheet Peer HC',quarter:'Q1',fy:'2026/2027',date:'2026-10-28',
      answers:Object.assign({},savedMax),qids:qids.slice(),qmax:Object.assign({},savedMax),pending:false
    };
    const conflictIds=['conflict-q1','conflict-q2'];
    const conflictPeerA={id:'conflict-sheet-a',hcName:'Trace Conflict Peer A HC',quarter:'Q1',fy:'2026/2027',
      answers:{'conflict-q1':2,'conflict-q2':3},qids:conflictIds.slice(),qmax:{'conflict-q1':2,'conflict-q2':3}};
    const conflictPeerB={id:'conflict-sheet-b',hcName:'Trace Conflict Peer B HC',quarter:'Q1',fy:'2026/2027',
      answers:{'conflict-q1':4,'conflict-q2':3},qids:conflictIds.slice(),qmax:{'conflict-q1':4,'conflict-q2':3}};
    const conflict=legacy('trace-conflict','Trace Conflicting Sheet HC','Q1','2026/2027',{'conflict-q1':1,'conflict-q2':2});
    const crossQuarter=legacy('trace-cross-quarter','Trace Cross Quarter HC','Q2','2026/2027',answers);
    const crossYear=legacy('trace-cross-year','Trace Cross FY HC','Q1','2025/2026',answers);
    const differentSheet=legacy('trace-different-sheet','Trace Different Sheet HC','Q1','2026/2027',answers,true);
    const noSheet=legacy('trace-no-sheet','Trace No Sheet HC','Q1','2026/2027',{});
    const match=legacy('trace-match','Trace Match HC','Q1','2026/2027',answers);
    const noPeriodPeer={id:'saved-no-period-sheet',hcName:'Trace No Period Peer HC',
      answers:Object.assign({},savedMax),qids:qids.slice(),qmax:Object.assign({},savedMax),pending:false};
    const noPeriod={id:'trace-no-period',hcName:'Trace No Period HC',answers:Object.assign({},answers),pending:false};
    db.pbfVisits=(db.pbfVisits||[]).concat([matchingPeer,conflictPeerA,conflictPeerB,noPeriodPeer,conflict,match,crossQuarter,crossYear,differentSheet,noSheet,noPeriod]);
    const sourceBefore=Object.fromEntries([match,crossQuarter,crossYear,differentSheet,noSheet,noPeriod,conflict].map(v=>[v.id,JSON.stringify(v.answers)]));
    const peerBefore=JSON.stringify(matchingPeer.qmax);
    const bankBefore=JSON.stringify(db.pbfQuestions.map(q=>[q.id,q.max]));

    const matching=P.marks(match);
    assert.equal(matching.complete,true,'legacy visit still has all of its recorded answers');
    assert.equal(matching.scorable,true,'an exact same-period saved sheet resolves its denominator');
    assert.equal(matching.provenance,'matching-sheet','the source is reported as the matched sheet, not as authenticated marks');
    assert.equal(matching.got,23,'the source answers are preserved and summed on their saved maxima');
    assert.equal(matching.max,25,'the historical sheet denominator is used instead of the 67-mark current bank');
    assert.equal(matching.pct,92,'23 of the saved 25 sheet marks computes to 92 percent');

    for(const v of [crossQuarter,crossYear]){
      const marks=P.marks(v);
      assert.equal(marks.provenance,'current-bank','a different quarter or FY does not borrow the Q1 FY 2026/2027 snapshot');
      assert.equal(marks.max,67,'the nonmatching period does not receive the 25-mark peer denominator');
      assert.notEqual(marks.pct,92,'a cross-period peer cannot make this legacy visit look like the matched-sheet result');
    }
    const unknownPeriod=P.marks(noPeriod);
    assert.equal(unknownPeriod.provenance,'current-bank','a sheet without an explicit FY and quarter cannot establish a matching period');
    assert.equal(unknownPeriod.max,67,'missing period metadata does not inherit a historical denominator');
    const different=P.marks(differentSheet);
    assert.equal(different.provenance,'current-bank','a different question-ID set does not borrow the saved sheet');
    assert.equal(different.max,71,'an extra answer ID prevents an exact-set match');
    assert.notEqual(different.max,25,'the different sheet does not inherit the peer denominator');

    const conflicted=P.marks(conflict);
    assert.equal(conflicted.complete,true,'the conflict fixture retains all recorded answers');
    assert.equal(conflicted.scorable,false,'disagreeing saved snapshots do not silently fall back to current maxima');
    assert.equal(conflicted.provenance,'unresolved','conflicting maxima are exposed as unresolved');
    assert.equal(conflicted.max,3,'only the question with agreeing snapshots contributes to the unresolved subtotal');
    assert.equal(conflicted.pct,null,'a conflicting historical denominator produces no percentage');

    const empty=P.marks(noSheet);
    assert.equal(empty.complete,false,'no-sheet visit is not treated as a complete scorecard');
    assert.equal(empty.scorable,false,'no-sheet visit has no denominator to score');
    assert.equal(empty.pct,null,'no-sheet visit never receives a fabricated zero index');
    assert.equal(empty.total,0,'no-sheet visit remains question-count unavailable');

    await go('#/pbf');
    const matchRow=d.querySelector('tr[data-pbf-row="trace-match"]');
    assert(matchRow&&/92%/.test(matchRow.textContent),'the matched historical denominator reaches the scorecard table');
    assert(/Index reconstructed/.test(matchRow.textContent),'the table distinguishes reconstructed denominator provenance');
    for(const id of ['trace-cross-quarter','trace-cross-year','trace-different-sheet']){
      const row=d.querySelector('tr[data-pbf-row="'+id+'"]');
      assert(row&&/Provisional index/.test(row.textContent),'nonmatching legacy index is visibly provisional: '+id);
    }
    const conflictRow=d.querySelector('tr[data-pbf-row="trace-conflict"]');
    assert(conflictRow&&/sheet maxima unavailable/.test(conflictRow.textContent),'conflicting maxima stay visibly unscored');
    const emptyRow=d.querySelector('tr[data-pbf-row="trace-no-sheet"]');
    assert(emptyRow&&/marks pending/.test(emptyRow.textContent),'no-sheet visit remains pending');
    assert(!/0\s*\/\s*0/.test(emptyRow.textContent),'no-sheet row does not show a fabricated denominator');

    const open=d.querySelector('[data-open="trace-match"]');
    assert(open,'matched centre has a detail action');
    click(open);
    const detail=d.querySelector('.drawer');
    assert(detail&&/does not authenticate the recorded answer marks/i.test(detail.textContent),'detail explains that a reconstructed denominator does not authenticate marks');
    const q3row=[...detail.querySelectorAll('.list-row')].find(row=>/Historical test question q3/.test(row.textContent));
    assert(q3row&&/max 3 marks/.test(q3row.textContent),'question detail uses the saved sheet maximum, not the current bank maximum of 25');
    const closeDetail=detail.querySelector('[data-close]'); if(closeDetail) click(closeDetail);
    await new Promise(resolve=>setTimeout(resolve,180));
    P.visitModal('trace-match');
    await new Promise(resolve=>setTimeout(resolve,180));
    const modal=d.querySelector('.modal');
    const q3input=modal&&modal.querySelector('[data-q="q3"]');
    const q6input=modal&&modal.querySelector('[data-q="q6cv82zbq"]');
    assert(q3input&&q3input.max==='3','editing uses the historical q3 maximum, not the current bank maximum');
    assert(q6input&&q6input.max==='3.5','editing preserves the saved half-mark maximum when the bank is lower');
    const closeModal=modal&&modal.querySelector('[data-close]'); if(closeModal) click(closeModal);

    for(const [id,v] of [match,crossQuarter,crossYear,differentSheet,noSheet,conflict].map(v=>[v.id,v]))
      assert.equal(JSON.stringify(v.answers),sourceBefore[id],'scoring leaves source answers untouched: '+id);
    assert.equal(JSON.stringify(matchingPeer.qmax),peerBefore,'scoring leaves the saved sheet snapshot untouched');
    assert.equal(JSON.stringify(db.pbfQuestions.map(q=>[q.id,q.max])),bankBefore,'scoring does not rewrite the current question bank');
    console.log('pbf-historical-max: saved-sheet denominator, provenance, period/set isolation, no-sheet handling and source preservation passed');
  }finally{
    await new Promise(resolve=>setTimeout(resolve,100));
    dom.window.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
