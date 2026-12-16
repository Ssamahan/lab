'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
 const {w,dom}=await boot('#/pbf');
 try{
  const S=w.LS.store,SY=w.LS.sync,P=w.LS.modules.pbf,U=w.LSU;
  SY.stopLive();
  const questions=P.questions().filter(q=>!q.deleted),answers={};
  questions.forEach(q=>{answers[q.id]=+q.max||1;});
  const ids=questions.map(q=>q.id),name='Rushashi HC',quarter='Q2',fy='2026/2027';
  const visit={id:'pbf-visit-sync-test',hcName:name,quarter,fy,date:'2026-12-15',assessor:'Test assessor',
   answers,qids:ids,pending:false};
  const schedule={id:'pbf-schedule-sync-test',hcName:name,quarter,fy,plannedDate:'2026-12-15',confirmedAt:'2026-12-16',
   status:'visited',visitId:visit.id,visitedAt:visit.date};
  const remote=JSON.parse(JSON.stringify(S.db()));
  remote.pbfVisits=[visit];remote.pbfSchedule=[schedule];
  const local=JSON.parse(JSON.stringify(remote));
  local.pbfVisits=[Object.assign({},visit,{answers:{},pending:true})];
  local.pbfSchedule=[Object.assign({},schedule,{status:'notVisited',visitId:null,visitedAt:null})];

  const merged=SY.mergeDoc(local,remote);
  assert.equal(merged.pbfVisits.length,1,'a stale placeholder is reconciled with the shared evaluation');
  assert.equal(merged.pbfVisits[0].pending,false);
  assert.deepEqual(Object.keys(merged.pbfVisits[0].answers).sort(),Array.from(ids).sort(),'the marked answers are retained');
  assert.equal(merged.pbfSchedule.length,1,'the matching slot is reconciled rather than duplicated');
  assert.equal(merged.pbfSchedule[0].status,'visited');
  assert.equal(merged.pbfSchedule[0].visitId,visit.id);

  const tally=SY.tally(merged);
  assert.equal(tally.pbfSchedule,1);assert.equal(tally.pbfSchedulesVisited,1);assert.equal(tally.pbfSchedulesNotVisited,0);
  await SY.applyRemote({data:merged,revision:22,updated_at:'2026-12-16T07:39:47Z',updated_by:'test'});
  let row=P.list().find(r=>r.name===name);
  assert(row&&row.state.key==='visited','the applied record displays the evaluation on the PBF screen');

  /* A stale unvisited plan for the exact same date must not mask its visit, while a
     genuinely later plan in the same quarter still remains unvisited. */
  SY.setState({appliedCounts:SY.tally(merged),lastRevision:22});
  S.commit(d=>{d.pbfSchedule[0].status='notVisited';d.pbfSchedule[0].visitId=null;d.pbfSchedule[0].visitedAt=null;},
   {action:'test.pbf-stale-plan',entity:'pbf'});
  const stale=SY.losses();
  assert(stale.parts.pbfSchedulesVisited>0,'sync parity notices a schedule status that regressed without a row-count change');
  row=P.list().find(r=>r.name===name);
  assert(row&&row.state.key==='visited','a same-day not-visited slot cannot hide a recorded evaluation');
  S.commit(d=>{d.pbfSchedule.push({id:'pbf-schedule-later-test',hcName:name,quarter,fy,
   plannedDate:'2026-12-20',status:'notVisited',confirmedAt:'2026-12-20'});});
  row=P.list().find(r=>r.name===name);
  assert(row&&row.state.key==='not-visited','a newer scheduled slot is not mistaken for the earlier visit');

  /* Upgrade a device whose old sync baseline counted visits but not plan-slot status.
     Even when the revision is unchanged, the next quiet poll must verify the schedule. */
  const cloudDoc=JSON.parse(JSON.stringify(S.db())),remoteAt='2026-12-16T07:39:47Z';
  cloudDoc.pbfVisits=(cloudDoc.pbfVisits||[]).filter(v=>v.hcName!==name).concat([JSON.parse(JSON.stringify(visit))]);
  cloudDoc.pbfSchedule=(cloudDoc.pbfSchedule||[]).filter(s=>s.hcName!==name).concat([JSON.parse(JSON.stringify(schedule))]);
  const oldCounts=SY.tally(cloudDoc);
  delete oldCounts.pbfSchedule;delete oldCounts.pbfSchedulesVisited;
  delete oldCounts.pbfSchedulesNotVisited;delete oldCounts.pbfSchedulesPending;
  S.clearPending();
  SY.setState({lastRevision:22,lastRemoteAt:remoteAt,lastPullAt:remoteAt,lastPushAt:remoteAt,appliedCounts:oldCounts});
  const calls=[];
  w.fetch=async(url,opts)=>{
   const colsMatch=/select=([^&]+)/.exec(String(url)),cols=colsMatch?decodeURIComponent(colsMatch[1]):'';
   calls.push({url:String(url),method:opts&&opts.method||'GET'});
   const record={id:'ruli-dh',revision:22,updated_at:remoteAt,client_id:'remote-device',updated_by:'Remote'};
   if(cols.includes('data'))record.data=cloudDoc;
   return {ok:true,status:200,json:async()=>[record],text:async()=>JSON.stringify([record])};
  };
  const restored=await SY.sync({auto:true,quiet:true});
  assert(restored.ok&&restored.action==='restored','an older device baseline forces one safe parity refresh');
  assert.equal(P.list().find(r=>r.name===name).state.key,'visited','the fresh shared plan state is applied');
  assert(SY.state().appliedCounts.pbfSchedulesVisited>0,'the new baseline includes visited plan slots');
  assert.equal(calls.filter(c=>c.method==='POST').length,0,'a parity refresh reads; it never writes');
  dom.window.close();
  console.log('pbf-sync-reconcile: shared PBF visit/schedule merge, tally and state rendering passed');
 }catch(e){dom.window.close();throw e;}
})().catch(e=>{console.error(e);process.exitCode=1;});
