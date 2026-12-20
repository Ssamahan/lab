/* A legacy/incomplete PBF visit has no questionnaire snapshot. Present its
   unknown count as unavailable; do not infer current questions or a zero score. */
'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  const {w,dom,go}=await boot('#/pbf');
  try{
    const d=w.document,S=w.LS.store;
    S.sync&&S.sync.stopLive&&S.sync.stopLive();
    const names=['Coko HC','Minazi HC','Rwankuba HC','Muhondo HC'];
    const db=S.db();
    db.catalog.healthCenters=names.concat(['Synthetic Unvisited HC']).map(name=>({name}));
    db.pbfVisits=names.map((hcName,i)=>({id:'synthetic-pbf-'+i,hcName,quarter:'Q1',fy:'2026/2027',date:'',assessor:'Synthetic Assessor',answers:{},pending:true,confirmed:true}));
    db.pbfSchedule=[];
    db.meta.pbfAssessor692=true;
    db.meta.pbfVisitsSeeded=true;
    db.meta.pbfScheduleSeeded=true;
    const before=JSON.stringify(db.pbfVisits);
    await go('#/pbf');

    const average=[...d.querySelectorAll('.kpi')].find(x=>/District average/.test(x.textContent));
    const leading=[...d.querySelectorAll('.kpi')].find(x=>/Leading centre/.test(x.textContent));
    const band=[...d.querySelectorAll('.kpi')].find(x=>/Below the green band/.test(x.textContent));
    const pending=[...d.querySelectorAll('.kpi')].find(x=>/Centres without a complete scorecard/.test(x.textContent));
    for(const [label,kpi] of [['district average',average],['leading centre',leading],['below-band count',band]]){
      assert(kpi, label+' KPI is rendered');
      assert.equal(kpi.querySelector('[data-count-missing="1"]')?.textContent,'—',label+' is shown as unavailable when no score exists');
      assert(!kpi.querySelector('[data-count]'),label+' does not animate missing data to zero');
      assert(!/%/.test(kpi.querySelector('.kpi-value').textContent),label+' does not imply a zero-percent score');
    }
    assert.equal(pending.querySelector('[data-count]')?.getAttribute('data-count'),'5','the count of centres without a scorecard remains a real count');
    assert.match(pending.textContent,/no recorded visit|awaiting a complete scorecard/i,'count scope is explained');

    const visitRow=d.querySelector('tr[data-pbf-row="synthetic-pbf-0"]');
    assert(visitRow&&/marks pending/.test(visitRow.textContent),'recorded visits remain visible as pending');
    assert(/question details are unavailable/i.test(visitRow.textContent),'the table avoids a fabricated 0-of-0 denominator');
    assert(!/0 of 0|0\s*\/\s*0/.test(visitRow.textContent),'the table never describes a missing sheet as a zero-question scorecard');
    assert.equal(d.querySelectorAll('.pbf-unvisited-row').length,1,'the centre without a visit remains in the existing collapsed unvisited group');

    d.querySelector('[data-open="synthetic-pbf-0"]').click();
    const detail=d.querySelector('.drawer');
    assert(detail&&/Question-sheet details are unavailable in this visit record/.test(detail.textContent),'visit detail explains that the question sheet is unavailable');
    assert(/No completeness percentage is shown/.test(detail.textContent),'visit detail avoids a fabricated completeness percentage');
    assert(!/0 of 0|0\s*\/\s*0|0% marked/.test(detail.textContent),'visit detail does not render a false denominator or progress percentage');
    assert.equal(detail.querySelectorAll('.meter').length,0,'unavailable domain percentages do not appear as empty zero-value meters');
    assert(/does not store separate.*evidence/i.test(detail.textContent),'the visit detail explains that the register has no verification-evidence fields');
    assert(!/Register reconciliation|Stock card audit|Staff interviews|District verification|Physical count matched|PBF team sign-off/.test(detail.textContent),
      'the visit detail does not invent verification events or approval states');
    assert(/Current questions are not shown as if they were part of it/.test(detail.textContent),'current questions are not presented as historical answers');

    w.LS.ui.closeAll();
    await new Promise(resolve=>setTimeout(resolve,240));
    d.querySelector('[data-awaiting]').click();
    const awaiting=[...d.querySelectorAll('.drawer')].find(x=>/Awaiting marks/.test(x.textContent));
    assert(awaiting&&/Question-sheet details unavailable in this visit record/.test(awaiting.textContent),'awaiting-marks view uses the same unavailable state');
    assert(!/0 of 0|0\s*\/\s*0|0% marked/.test(awaiting.textContent),'awaiting-marks view does not invent question progress');
    assert.equal(JSON.stringify(S.db().pbfVisits),before,'read-only PBF presentation does not rewrite visit records');

    const validQuestions=(S.db().pbfQuestions||[]).filter(q=>!q.deleted);
    assert(validQuestions.length>0,'the synthetic scored-visit check uses the existing active question bank');
    const scoredVisit=S.db().pbfVisits[0];
    scoredVisit.qids=validQuestions.map(q=>q.id);
    scoredVisit.qmax=Object.fromEntries(validQuestions.map(q=>[q.id,q.max]));
    scoredVisit.answers=Object.fromEntries(validQuestions.map(q=>[q.id,q.max]));
    scoredVisit.date='2026-10-01';
    scoredVisit.submitted='2026-10-01';
    w.LS.ui.closeAll();
    await new Promise(resolve=>setTimeout(resolve,240));
    await go('#/pbf');
    d.querySelector('[data-open="synthetic-pbf-0"]').click();
    const scoredDetail=d.querySelector('.drawer');
    assert(scoredDetail&&/Index 100%/.test(scoredDetail.textContent),'a complete synthetic scorecard still renders its existing index');
    assert(scoredDetail.querySelectorAll('.meter').length>0,'known domain scores retain their existing meter presentation');
    assert(!/30 Sep 2026|29 Sep 2026|Physical count matched|District verification/.test(scoredDetail.textContent),
      'a recorded visit date does not synthesize verification dates, findings or sign-off');
    console.log('pbf-no-sheet: unavailable legacy scorecard, valid scored visit and no-record side effects passed');
  }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
