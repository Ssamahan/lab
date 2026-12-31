/* Synthetic regression for cross-device leave / Working Plan reconciliation.
   No Supabase request or live register row is used. */
const {boot,ok,done}=require('./env');
const clone=x=>JSON.parse(JSON.stringify(x));
const shiftPlan=code=>({primary:{dates:['2031-05-13'],staff:[{id:'synthetic-staff-1',name:'Synthetic Staff',codes:[code]}],meta:{label:'Synthetic test month'}},versions:[]});
const addMs=(iso,ms)=>new Date(Date.parse(iso)+ms).toISOString();
const entry=(id,ts,action)=>({id,ts,actor:'Synthetic',role:'Admin',action,entity:'workingPlans',entityId:'2031-05',detail:'Synthetic test edit'});

(async()=>{
  const {w}=await boot('#/dash');
  const S=w.LS.store,SY=w.LS.sync,U=w.LSU;
  SY.stopLive(); SY.startLive=()=>{};
  const configured=SY.configured;
  SY.configured=()=>false;             // suppress scheduled transport while edits are synthetic
  S.clearPending();

  const key='2031-05';
  S.commit(d=>{ d.audit=[]; d.workingPlans[key]=shiftPlan('D'); },
    {action:'roster.generate',entity:'workingPlans',entityId:key,detail:'Synthetic shared baseline'});
  const baseline=clone(S.db());
  const common=baseline.audit.find(a=>a.action==='roster.generate'&&a.entity==='workingPlans'&&a.entityId===key);
  ok(!!common,'baseline has an identifiable shared audit event');
  S.clearPending();

  /* One-sided edits are only auto-selected when the audit histories overlap on a
     baseline and the shared version's matching audit is fresh. */
  const localBase=clone(baseline),remoteEdit=clone(baseline);
  remoteEdit.workingPlans[key]=shiftPlan('AL');
  const cloudEdit=entry('remote-plan-edit',addMs(common.ts,60000),'roster.assign');
  remoteEdit.audit.unshift(cloudEdit);
  const remoteWins=[];
  const remoteMerged=SY.mergeDoc(localBase,remoteEdit,remoteWins,{remoteUpdatedAt:cloudEdit.ts});
  ok(remoteWins.length===0,'a single fresh shared-plan edit has no merge conflict',JSON.stringify(remoteWins));
  ok(remoteMerged.workingPlans[key].primary.staff[0].codes[0]==='AL','the one-sided shared edit is retained');

  const localEdit=clone(baseline),remoteBase=clone(baseline);
  localEdit.workingPlans[key]=shiftPlan('N');
  const deviceEdit=entry('local-plan-edit',addMs(common.ts,60000),'roster.assign');
  localEdit.audit.unshift(deviceEdit);
  const localWins=[];
  const localMerged=SY.mergeDoc(localEdit,remoteBase,localWins,{remoteUpdatedAt:common.ts});
  ok(localWins.length===0,'a single fresh local-plan edit has no merge conflict',JSON.stringify(localWins));
  ok(localMerged.workingPlans[key].primary.staff[0].codes[0]==='N','the one-sided local edit is retained');

  const localBoth=clone(baseline),remoteBoth=clone(baseline);
  localBoth.workingPlans[key]=shiftPlan('N');
  localBoth.audit.unshift(entry('local-plan-edit-both',addMs(common.ts,60000),'roster.assign'));
  remoteBoth.workingPlans[key]=shiftPlan('AL');
  const remoteBothEdit=entry('remote-plan-edit-both',addMs(common.ts,120000),'roster.assign');
  remoteBoth.audit.unshift(remoteBothEdit);
  const bothConflicts=[];
  SY.mergeDoc(localBoth,remoteBoth,bothConflicts,{remoteUpdatedAt:remoteBothEdit.ts});
  ok(bothConflicts.some(c=>c.entity==='workingPlans'&&c.id===key&&c.reason==='both_changed'),
    'independent edits to the same month are flagged, not silently ranked');
  let unsafeReturned=false,unsafeError=null;
  try{ SY.mergeDoc(localBoth,remoteBoth); unsafeReturned=true; }catch(e){ unsafeError=e; }
  ok(!unsafeReturned&&Array.isArray(unsafeError&&unsafeError.mergeConflicts),
    'the merge helper fails closed if a caller omits conflict tracking');

  const leaveId='synthetic-leave-sync';
  S.commit(d=>{ d.leaves=(d.leaves||[]).concat([{id:leaveId,staffId:'synthetic-staff-1',type:'AL',from:'2031-05-01',to:'2031-05-10',
    backOn:'2031-05-11',status:'Planned',plannedAt:common.ts}]); },
    {action:'leave.plan.add',entity:'leave',entityId:leaveId,detail:'Synthetic leave baseline'});
  const leaveBase=clone(S.db());
  const commonLeave=leaveBase.audit.find(a=>a.action==='leave.plan.add'&&a.entityId===leaveId);
  const remoteLeave=clone(leaveBase);
  remoteLeave.leaves.find(row=>row.id===leaveId).to='2031-05-12';
  remoteLeave.leaves.find(row=>row.id===leaveId).backOn='2031-05-13';
  const remoteLeaveEdit=entry('remote-leave-edit',addMs(commonLeave.ts,60000),'leave.plan.edit');
  remoteLeaveEdit.entity='leave'; remoteLeaveEdit.entityId=leaveId;
  remoteLeave.audit.unshift(remoteLeaveEdit);
  const leaveConflicts=[];
  const leaveMerged=SY.mergeDoc(leaveBase,remoteLeave,leaveConflicts,{remoteUpdatedAt:remoteLeaveEdit.ts});
  ok(leaveConflicts.length===0,'a fresh one-sided leave edit is recognized from its leave audit',JSON.stringify(leaveConflicts));
  ok(leaveMerged.leaves.find(row=>row.id===leaveId).to==='2031-05-12','the shared leave end date is retained');

  const localLeaveBoth=clone(leaveBase),remoteLeaveBoth=clone(leaveBase);
  localLeaveBoth.leaves.find(row=>row.id===leaveId).to='2031-05-11';
  localLeaveBoth.audit.unshift(Object.assign(entry('local-leave-edit',addMs(commonLeave.ts,60000),'leave.plan.edit'),{entity:'leave',entityId:leaveId}));
  remoteLeaveBoth.leaves.find(row=>row.id===leaveId).to='2031-05-12';
  const leaveBothEdit=Object.assign(entry('remote-leave-edit-both',addMs(commonLeave.ts,120000),'leave.plan.edit'),{entity:'leave',entityId:leaveId});
  remoteLeaveBoth.audit.unshift(leaveBothEdit);
  const leaveBothConflicts=[];
  SY.mergeDoc(localLeaveBoth,remoteLeaveBoth,leaveBothConflicts,{remoteUpdatedAt:leaveBothEdit.ts});
  ok(leaveBothConflicts.some(c=>c.entity==='leaves'&&c.id===leaveId&&c.reason==='both_changed'),
    'independent edits to the same leave block are flagged');

  S.clearPending();
  const fullBaseline=clone(S.db());
  /* Reproduce the dangerous shape: the shared row was written days after its last
     audit for this month, carrying a different code but no matching edit entry. The
     combiner must stop before restore-point creation, import, or publish. */
  S.commit(d=>{ d.workingPlans[key].primary.staff[0].codes[0]='N'; },
    {action:'roster.assign',entity:'workingPlans',entityId:key,detail:'Synthetic local unsent edit'});
  const localBefore=JSON.stringify(S.db()),pendingBefore=S.pendingChanges();
  const staleShared=clone(fullBaseline);
  staleShared.workingPlans[key]=shiftPlan('AL');
  const staleUpdatedAt=addMs(common.ts,5*24*60*60*1000);
  w.localStorage.setItem('labSystems.syncState.v1',JSON.stringify({lastRevision:306,remoteRevision:306,
    lastRemoteAt:common.ts,lastPullAt:common.ts,lastPushAt:common.ts}));
  let transportCalls=0,posts=0,publishedData=null;
  let servedDoc=staleShared,servedRevision=307,servedAt=staleUpdatedAt;
  w.fetch=async(url,opts)=>{
    transportCalls++;
    if(opts&&opts.method==='POST'){
      posts++; publishedData=JSON.parse(opts.body)[0].data;
      return {ok:true,status:201,json:async()=>[{revision:servedRevision+1,updated_at:addMs(servedAt,1000)}],text:async()=>''};
    }
    const select=(/select=([^&]+)/.exec(String(url))||[])[1]||'';
    const row={id:'synthetic-register',revision:servedRevision,updated_at:servedAt,client_id:'synthetic-device',updated_by:'Synthetic device'};
    if(decodeURIComponent(select).includes('data')) row.data=servedDoc;
    return {ok:true,status:200,json:async()=>[row],text:async()=>JSON.stringify([row])};
  };
  SY.configured=()=>true;
  const blocked=await SY.sync({auto:true,quiet:true});
  ok(blocked.ok===false&&blocked.mergeConflict===true&&blocked.action==='merge-blocked',
    'automatic sync blocks the stale-audit overlap instead of reporting success',JSON.stringify(blocked));
  ok(JSON.stringify(S.db())===localBefore,'the local register is untouched when reconciliation is blocked');
  ok(S.pendingChanges()===pendingBefore&&pendingBefore>0,'the local edit remains queued');
  ok(transportCalls===2&&posts===0,'sync read the version and row but did not publish',transportCalls+' reads / '+posts+' writes');
  ok(SY.state().gaveUp===true&&/No automatic merge/.test(SY.state().lastError||''),
    'sync state asks for a manual decision and stops blind retries',SY.state().lastError);
  const manualPending= S.pendingChanges(),manualBefore=JSON.stringify(S.db());
  const manualPromise=SY.retryNow({quiet:true});
  await new Promise(resolve=>setTimeout(resolve,120));
  const manualModal=w.document.querySelector('.modal-scrim [role="dialog"]');
  const keepButton=manualModal&&manualModal.querySelector('[data-keep]');
  ok(!!keepButton,'a manual retry offers an explicit local/shared decision');
  if(keepButton) keepButton.click();
  const kept=await manualPromise;
  ok(kept.ok===false&&kept.kept===true,'choosing decide later leaves sync unresolved without selecting a copy',JSON.stringify(kept));
  ok(JSON.stringify(S.db())===manualBefore&&S.pendingChanges()===manualPending,
    'decide later preserves both the local register and its pending queue');
  ok(posts===0,'the manual defer action also does not publish',String(posts));
  await new Promise(resolve=>setTimeout(resolve,200));
  const chooseRemotePromise=SY.retryNow({quiet:true});
  await new Promise(resolve=>setTimeout(resolve,120));
  const remoteModal=w.document.querySelector('.modal-scrim [role="dialog"]');
  const remoteButton=remoteModal&&remoteModal.querySelector('[data-remote]');
  ok(!!remoteButton,'the same manual prompt can explicitly select the shared copy');
  if(remoteButton) remoteButton.click();
  const choseRemote=await chooseRemotePromise;
  ok(choseRemote.ok===true&&choseRemote.action==='pulled','the explicit shared-copy choice completes as a pull',JSON.stringify(choseRemote));
  ok(S.db().workingPlans[key].primary.staff[0].codes[0]==='AL'&&S.pendingChanges()===0,
    'only after that choice does the synthetic device take the shared plan');
  ok(posts===0,'pulling the explicitly chosen shared copy still does not publish',String(posts));

  await new Promise(resolve=>setTimeout(resolve,200));
  SY.configured=()=>false;
  S.commit(d=>{ d.workingPlans[key].primary.staff[0].codes[0]='N'; },
    {action:'roster.assign',entity:'workingPlans',entityId:key,detail:'Synthetic explicit local choice'});
  SY.configured=()=>true;
  servedDoc=clone(staleShared); servedRevision=308; servedAt=addMs(staleUpdatedAt,60000);
  const chooseLocalPromise=SY.retryNow({quiet:true});
  await new Promise(resolve=>setTimeout(resolve,120));
  const localModal=w.document.querySelector('.modal-scrim [role="dialog"]');
  const localButton=localModal&&localModal.querySelector('[data-local]');
  ok(!!localButton,'the manual prompt offers an explicit publish-this-device choice');
  if(localButton) localButton.click();
  const choseLocal=await chooseLocalPromise;
  ok(choseLocal.ok===true&&choseLocal.action==='pushed','the explicit local-copy choice completes as a publish',JSON.stringify(choseLocal));
  ok(posts===1&&publishedData&&publishedData.workingPlans[key].primary.staff[0].codes[0]==='N',
    'only after that choice is the local synthetic plan published',posts+' write(s)');
  ok(S.pendingChanges()===0,'the explicitly published synthetic edit leaves no queued work');

  SY.configured=configured;
  SY.stopLive();
  done('sync-plan-merge');
})().catch(e=>{ console.error(e&&e.stack||e); process.exit(1); });
