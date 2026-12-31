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
 const deleteSynthetic={id:'au-delete-synthetic',ts:'2031-05-27T07:38:11.310Z',action:'leave.plan.remove',entity:'leave',entityId:'synthetic-deleted-leave',detail:'Removed synthetic leave row'};
 const commonLeave={id:'au-common-synthetic',ts:'2031-05-20T07:38:11.310Z',action:'leave.plan.add',entity:'leave',entityId:'synthetic-surviving-leave'};
 const localLeaveEdit={id:'au-edit-synthetic',ts:'2031-05-27T07:40:11.310Z',action:'leave.plan.edit',entity:'leave',entityId:'synthetic-surviving-leave'};
 const local={leaves:[{id:'synthetic-surviving-leave',note:'kept local row'}],audit:[deleteSynthetic,localLeaveEdit,commonLeave]};
 const remote={leaves:[{id:'synthetic-deleted-leave',note:'stale deleted row'},{id:'synthetic-surviving-leave',note:'remote overlap'},{id:'synthetic-other-leave'}],audit:[commonLeave]};
 const merged=SY.mergeDoc(local,remote,[],{remoteUpdatedAt:commonLeave.ts});
 ok(!merged.leaves.some(row=>row.id==='synthetic-deleted-leave'),'a leave removal audit beats a stale cloud row with the same id');
 ok(merged.leaves.some(row=>row.id==='synthetic-surviving-leave'),'a different overlapping leave id is not treated as deleted');
 ok(merged.leaves.some(row=>row.id==='synthetic-other-leave'),'unrelated remote leave records are still merged');
 ok(merged.leaves.find(row=>row.id==='synthetic-surviving-leave').note==='kept local row','local values still win for a shared surviving row');
 ok(merged.audit.some(row=>row.id==='au-delete-synthetic'),'the source deletion audit is retained in the merged register');
 ok(local.leaves.length===1&&remote.leaves.length===3,'tombstone reconciliation does not mutate either input copy');
 const remoteDelete={id:'au-delete-remote-synthetic',ts:'2031-05-27T12:46:58.983Z',action:'leave.plan.remove',entity:'leave',entityId:'synthetic-remote-deleted-leave'};
 const remoteTombstone=SY.mergeDoc({leaves:[{id:'synthetic-remote-deleted-leave'},{id:'synthetic-other-leave'}],audit:[]},
   {leaves:[{id:'synthetic-remote-deleted-leave'}],audit:[remoteDelete]});
 ok(!remoteTombstone.leaves.some(row=>row.id==='synthetic-remote-deleted-leave')&&remoteTombstone.leaves.some(row=>row.id==='synthetic-other-leave'),
   'a deletion recorded only by the remote side also wins without dropping other leaves');
 ok(remoteTombstone.audit.some(row=>row.id==='au-delete-remote-synthetic'),'remote-only deletion evidence is kept');
 const editOnly=SY.mergeDoc({leaves:[{id:'synthetic-edited-leave'}],audit:[{id:'au-edit',action:'leave.plan.edit',entity:'leave',entityId:'synthetic-edited-leave'}]},
   {leaves:[],audit:[]});
 ok(editOnly.leaves.some(row=>row.id==='synthetic-edited-leave'),'an edit audit is not mistaken for a deletion tombstone');
 const reconciled=SY.mergeDoc({leaves:[{id:'synthetic-edited-leave'}],audit:[{id:'au-reconcile',action:'sync.leave.delete.reconcile',entity:'leave',entityId:'synthetic-edited-leave'}]},
   {leaves:[{id:'synthetic-edited-leave'}],audit:[]});
 ok(!reconciled.leaves.some(row=>row.id==='synthetic-edited-leave'),'a repair marker remains a tombstone after older audit entries roll off');
 S.db().leaves=(S.db().leaves||[]).filter(row=>row.id!=='leave-delete-test'&&row.id!=='leave-keep-test')
   .concat([{id:'leave-delete-test',staffId:'synthetic-staff-1',type:'AL',from:'2031-05-01',to:'2031-05-30'},
     {id:'leave-keep-test',staffId:'synthetic-staff-1',type:'AL',from:'2031-05-14',to:'2031-05-25'}]);
 S.db().audit=(S.db().audit||[]).filter(row=>row.entityId!=='leave-delete-test')
   .concat([{id:'au-delete-test',action:'leave.plan.remove',entity:'leave',entityId:'leave-delete-test',ts:'2031-05-27T07:38:11.310Z'}]);
 S.save(true);S.clearPending();
 const oldFetch=w.fetch;let published=null;
 w.fetch=async(url,options)=>{
   if(String(url).indexOf('/rest/v1/lab_registers')<0) throw Error('Unexpected test request '+url);
   published=JSON.parse(options.body)[0];
   return {ok:true,status:201,json:async()=>[{revision:297,updated_at:'2031-05-28T05:00:00.000Z'}],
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
   .concat([{id:'leave-combine-delete',staffId:'synthetic-staff-1',type:'AL',from:'2031-05-01',to:'2031-05-30'}]);
 S.db().audit=(S.db().audit||[]).concat([{id:'au-combine-delete',action:'leave.plan.remove',entity:'leave',entityId:'leave-combine-delete',ts:'2031-05-27T08:00:00.000Z'}]);
 S.save(true);S.clearPending();
 const realPush=SY.push;SY.push=async()=>({revision:298});
 let combined;
 try{ combined=await SY.combine({data:{leaves:[{id:'leave-combine-delete',type:'AL'}],audit:[]},revision:297}); }
 finally{ SY.push=realPush; }
 ok(combined&&combined.ok&&!S.db().leaves.some(row=>row.id==='leave-combine-delete'),
   'combining offline work also excludes a row marked deleted on either copy');
 ok(S.db().audit.some(row=>row.action==='sync.leave.delete.reconcile'&&row.entityId==='leave-combine-delete'),
   'the combined register gets a fresh durable marker for that removed id');
 const pullDelete={id:'leave-pull-delete-test',staffId:'synthetic-staff-1',type:'AL',from:'2031-05-01',to:'2031-05-30'};
 S.db().leaves=(S.db().leaves||[]).filter(row=>row.id!=='leave-pull-delete-test'&&row.id!=='leave-pull-keep-test');
 S.db().audit=(S.db().audit||[]).filter(row=>row.entityId!=='leave-pull-delete-test')
   .concat([{id:'au-pull-delete',action:'leave.plan.remove',entity:'leave',entityId:'leave-pull-delete-test',ts:'2031-05-27T09:00:00.000Z'}]);
 S.save(true);S.clearPending();
 const remoteData=JSON.parse(JSON.stringify(S.db()));
 remoteData.leaves=(remoteData.leaves||[]).concat([pullDelete,{id:'leave-pull-keep-test',staffId:'synthetic-staff-1',type:'AL',from:'2031-05-14',to:'2031-05-25'}]);
 remoteData.audit=(remoteData.audit||[]).filter(row=>row.entityId!=='leave-pull-delete-test');
 const pullFetch=w.fetch;w.fetch=async(url)=>{
   if(String(url).indexOf('/rest/v1/lab_registers?')<0) throw Error('Unexpected test request '+url);
   return {ok:true,status:200,json:async()=>[{id:'synthetic-register',revision:299,updated_at:'2031-05-28T06:00:00.000Z',updated_by:'synthetic test device',client_id:'dev-test',data:remoteData}],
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
