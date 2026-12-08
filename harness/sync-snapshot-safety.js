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
 S.restorePoint=orig;SY.push=push;ok(!errors.length,'no runtime errors',errors.join(' | '));done('sync-snapshot-safety');
})().catch(e=>{console.error(e);process.exit(1)});
