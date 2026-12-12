/* Quota-safe restore points: old snapshots are archived before sync, and a failed
   local replacement leaves the existing register and queue untouched. */
const {boot,ok,done}=require('./env');
const {IDBFactory}=require('fake-indexeddb');
(async()=>{
 const {w,go,errors}=await boot('#/staff',{seed(window){window.indexedDB=new IDBFactory();}});
 const S=w.LS.store,SY=w.LS.sync; SY.stopLive();
 const key='labSystems.restore.legacy-fixture';
 const legacy={at:'2026-01-02T03:04:05.000Z',db:JSON.parse(JSON.stringify(S.db()))};
 w.localStorage.setItem(key,JSON.stringify(legacy));
 const proto=Object.getPrototypeOf(w.localStorage),orig=proto.setItem;
 let quotaHit=false, registerWrites=0;
 proto.setItem=function(k,v){
   if(k===S.STORAGE_KEY){registerWrites++;if(w.localStorage.getItem(key)!==null){quotaHit=true;throw new Error('quota');}}
   return orig.call(this,k,v);
 };
 const remote=JSON.parse(JSON.stringify(S.db()));
 remote.settings.labName='Shared fixture copy';
 await SY.applyRemote({data:remote,revision:91,updated_at:'2026-10-20T00:00:00.000Z',updated_by:'fixture'});
 proto.setItem=orig;
 ok(!quotaHit&&registerWrites>0,'legacy restore points are archived before the live-register write that would exceed quota');
 ok(w.localStorage.getItem(key)===null,'legacy backup moved out of the quota-limited localStorage only after verification');
 const old=await S.restorePointData(key);
 ok(old.db.settings.labName===legacy.db.settings.labName,'the archived legacy restore point remains readable');
 ok(S.settings().labName==='Shared fixture copy','sync succeeds after verified migration frees localStorage');
 const points=await S.restorePoints();
 ok(points.some(point=>point.key===key&&point.storage==='backup database')&&points.length>=2,'the old snapshot and pre-pull recovery point remain listed');
 await go('#/security');
 await new Promise(resolve=>setTimeout(resolve,100));
 ok(Array.from(w.document.querySelectorAll('[data-restore]')).some(button=>button.dataset.restore===key),'the security center can offer the archived restore point');

 const before=JSON.stringify(S.db()),stored=w.localStorage.getItem(S.STORAGE_KEY),pending=S.pendingChanges();
 const rejected=JSON.parse(before); rejected.settings.labName='Must not replace';
 proto.setItem=function(k,v){if(k===S.STORAGE_KEY)throw new Error('quota');return orig.call(this,k,v);};
 let failure='';try{await SY.applyRemote({data:rejected,revision:92,updated_at:'2026-10-20T00:01:00.000Z'});}catch(e){failure=e.message;}
 proto.setItem=orig;
 ok(/could not save it/.test(failure),'a still-full local store reports that the pull was not applied');
 ok(JSON.stringify(S.db())===before&&w.localStorage.getItem(S.STORAGE_KEY)===stored,'failed local persistence rolls back in-memory state and keeps the stored copy');
 ok(S.pendingChanges()===pending,'a failed pull does not clear pending local changes');
 ok(!errors.length,'no runtime errors',errors.join(' | '));
 done('restore-points');
})().catch(e=>{console.error(e);process.exit(1);});
