'use strict';
const {boot,ok,done}=require('./env');
(async()=>{
 const {w,errors}=await boot('#/staff'),S=w.LS.store,SY=w.LS.sync;
 const before=JSON.stringify(S.db()),pending=S.pendingChanges(),orig=S.restorePoint,push=SY.push;
 let pushed=0;S.restorePoint=()=>{throw Error('restore unavailable');};SY.push=async()=>{pushed++;};
 let err='';try{await SY.combine({data:{staff:[{id:'other'}]},revision:3});}catch(e){err=e.message;}
 ok(/restore unavailable/.test(err),'combine refuses to proceed without a restore point');
 ok(JSON.stringify(S.db())===before&&S.pendingChanges()===pending&&pushed===0,'combine leaves register and queue intact and sends nothing');
 const recovered=await SY.recoverPbf({data:{pbfVisits:[{id:'remote',answers:{question:1}}],pbfQuestions:[]},revision:3});
 ok(!recovered.ok&&/restore unavailable/.test(recovered.reason),'PBF recovery reports failed backup');
 ok(JSON.stringify(S.db())===before&&S.pendingChanges()===pending,'PBF recovery preserves original and pending queue');
 S.restorePoint=orig;SY.push=push;
 const deleteL6={id:'au-del-l6',ts:'2026-12-27T07:38:11.310Z',action:'leave.plan.remove',entity:'leave',entityId:'l6',detail:'Removed leave plan 2026-12-14 → 2027-01-12'};
 const local={leaves:[{id:'lyjybd1p2',note:'kept local row'}],audit:[deleteL6]};
 const remote={leaves:[{id:'l6',note:'stale deleted row'},{id:'lyjybd1p2',note:'remote overlap'},{id:'l-other'}],audit:[]};
 const merged=SY.mergeDoc(local,remote);
 ok(!merged.leaves.some(row=>row.id==='l6'),'a leave removal audit beats a stale cloud row with the same id');
 ok(merged.leaves.some(row=>row.id==='lyjybd1p2'),'a different overlapping leave id is not treated as deleted');
 ok(merged.leaves.some(row=>row.id==='l-other'),'unrelated remote leave records are still merged');
 ok(merged.leaves.find(row=>row.id==='lyjybd1p2').note==='kept local row','local values still win for a shared surviving row');
 ok(merged.audit.some(row=>row.id==='au-del-l6'),'the source deletion audit is retained in the merged register');
 ok(local.leaves.length===1&&remote.leaves.length===3,'tombstone reconciliation does not mutate either input copy');
 const deleteL18={id:'au-del-l18',ts:'2026-10-27T12:46:58.983Z',action:'leave.plan.remove',entity:'leave',entityId:'l18'};
 const remoteTombstone=SY.mergeDoc({leaves:[{id:'l18'},{id:'l7'}],audit:[]},{leaves:[{id:'l18'}],audit:[deleteL18]});
 ok(!remoteTombstone.leaves.some(row=>row.id==='l18')&&remoteTombstone.leaves.some(row=>row.id==='l7'),
   'a deletion recorded only by the remote side also wins without dropping other leaves');
 ok(remoteTombstone.audit.some(row=>row.id==='au-del-l18'),'remote-only deletion evidence is kept');
 const editOnly=SY.mergeDoc({leaves:[{id:'l6'}],audit:[{id:'au-edit',action:'leave.plan.edit',entity:'leave',entityId:'l6'}]},
   {leaves:[],audit:[]});
 ok(editOnly.leaves.some(row=>row.id==='l6'),'an edit audit is not mistaken for a deletion tombstone');
 const reconciled=SY.mergeDoc({leaves:[{id:'l6'}],audit:[{id:'au-reconcile',action:'sync.leave.delete.reconcile',entity:'leave',entityId:'l6'}]},
   {leaves:[{id:'l6'}],audit:[]});
 ok(!reconciled.leaves.some(row=>row.id==='l6'),'a repair marker remains a tombstone after older audit entries roll off');
 S.db().leaves=(S.db().leaves||[]).filter(row=>row.id!=='leave-delete-test'&&row.id!=='leave-keep-test')
   .concat([{id:'leave-delete-test',staffId:'s1',type:'AL',from:'2026-11-01',to:'2026-11-30'},
     {id:'leave-keep-test',staffId:'s3',type:'AL',from:'2026-12-14',to:'2027-01-12'}]);
 S.db().audit=(S.db().audit||[]).filter(row=>row.entityId!=='leave-delete-test')
   .concat([{id:'au-delete-test',action:'leave.plan.remove',entity:'leave',entityId:'leave-delete-test',ts:'2026-12-27T07:38:11.310Z'}]);
 S.save(true);S.clearPending();
 const oldFetch=w.fetch;let published=null;
 w.fetch=async(url,options)=>{
   if(String(url).indexOf('/rest/v1/lab_registers')<0) throw Error('Unexpected test request '+url);
   published=JSON.parse(options.body)[0];
   return {ok:true,status:201,json:async()=>[{revision:297,updated_at:'2026-12-28T05:00:00.000Z'}],
     text:async()=>'',clone(){return {text:async()=>''};}};
 };
 try{ await SY.push({allowPristine:true}); }finally{ w.fetch=oldFetch; }
 ok(!S.db().leaves.some(row=>row.id==='leave-delete-test'),'publishing sanitizes a local row contradicted by its deletion audit');
 ok(S.db().leaves.some(row=>row.id==='leave-keep-test'),'local cleanup preserves unrelated overlapping leave records');
 ok(published&&!published.data.leaves.some(row=>row.id==='leave-delete-test'),'the corrected data, not the stale row, is sent to the cloud');
 ok(published&&published.data.audit.some(row=>row.action==='sync.leave.delete.reconcile'&&row.entityId==='leave-delete-test'),
   'the correction is itself recorded as a durable deletion marker');
 ok(S.pendingChanges()===0,'a successful corrected publish clears the pending-write counter');
 S.db().leaves=(S.db().leaves||[]).filter(row=>row.id!=='leave-combine-delete')
   .concat([{id:'leave-combine-delete',staffId:'s1',type:'AL',from:'2026-11-01',to:'2026-11-30'}]);
 S.db().audit=(S.db().audit||[]).concat([{id:'au-combine-delete',action:'leave.plan.remove',entity:'leave',entityId:'leave-combine-delete',ts:'2026-12-27T08:00:00.000Z'}]);
 S.save(true);S.clearPending();
 const realPush=SY.push;SY.push=async()=>({revision:298});
 let combined;
 try{ combined=await SY.combine({data:{leaves:[{id:'leave-combine-delete',type:'AL'}],audit:[]},revision:297}); }
 finally{ SY.push=realPush; }
 ok(combined&&combined.ok&&!S.db().leaves.some(row=>row.id==='leave-combine-delete'),
   'combining offline work also excludes a row marked deleted on either copy');
 ok(S.db().audit.some(row=>row.action==='sync.leave.delete.reconcile'&&row.entityId==='leave-combine-delete'),
   'the combined register gets a fresh durable marker for that removed id');
 const pullDelete={id:'leave-pull-delete-test',staffId:'s1',type:'AL',from:'2026-11-01',to:'2026-11-30'};
 S.db().leaves=(S.db().leaves||[]).filter(row=>row.id!=='leave-pull-delete-test'&&row.id!=='leave-pull-keep-test');
 S.db().audit=(S.db().audit||[]).filter(row=>row.entityId!=='leave-pull-delete-test')
   .concat([{id:'au-pull-delete',action:'leave.plan.remove',entity:'leave',entityId:'leave-pull-delete-test',ts:'2026-12-27T09:00:00.000Z'}]);
 S.save(true);S.clearPending();
 const remoteData=JSON.parse(JSON.stringify(S.db()));
 remoteData.leaves=(remoteData.leaves||[]).concat([pullDelete,{id:'leave-pull-keep-test',staffId:'s3',type:'AL',from:'2026-12-14',to:'2027-01-12'}]);
 remoteData.audit=(remoteData.audit||[]).filter(row=>row.entityId!=='leave-pull-delete-test');
 const pullFetch=w.fetch;w.fetch=async(url)=>{
   if(String(url).indexOf('/rest/v1/lab_registers?')<0) throw Error('Unexpected test request '+url);
   return {ok:true,status:200,json:async()=>[{id:'ruli-dh',revision:299,updated_at:'2026-12-28T06:00:00.000Z',updated_by:'test device',client_id:'dev-test',data:remoteData}],
     text:async()=>'',clone(){return {text:async()=>''};}};
 };
 let pullResult;
 try{ pullResult=await SY.pullLatest(); }finally{ w.fetch=pullFetch; }
 ok(pullResult&&pullResult.ok,'a remote pull with local deletion intent completes',JSON.stringify(pullResult));
 ok(!S.db().leaves.some(row=>row.id==='leave-pull-delete-test')&&S.db().leaves.some(row=>row.id==='leave-pull-keep-test'),
   'pull removes only the audited ID and keeps another leave row');
 ok(S.db().audit.some(row=>row.action==='leave.plan.remove'&&row.entityId==='leave-pull-delete-test')
   &&S.db().audit.some(row=>row.action==='sync.leave.delete.reconcile'&&row.entityId==='leave-pull-delete-test'),
   'pull carries forward the original tombstone and records a fresh repair marker');
 ok(S.pendingChanges()>0,'the corrected pull remains queued for publication');
 ok(!errors.length,'no runtime errors',errors.join(' | '));done('sync-snapshot-safety');
})().catch(e=>{console.error(e);process.exit(1)});
