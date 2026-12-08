const {boot,ok,done}=require('./env');
(async()=>{
 const {w,errors,go}=await boot('#/staff'),S=w.LS.store,d=w.document;
 await go('#/security');
 const key=S.restorePoint();ok(!!w.localStorage.getItem(key),'restore point is actually stored');
 const proto=Object.getPrototypeOf(w.localStorage),orig=proto.setItem;
 proto.setItem=function(k,v){if(k.startsWith('labSystems.restore.'))throw new Error('quota');return orig.call(this,k,v);};
 let failed=false;try{S.restorePoint();}catch(e){failed=/Could not save/.test(e.message);}
 ok(failed,'snapshot failure is reported instead of claiming success');
 const text=d.querySelector('#secBody').textContent;
 ok(text.includes('not encrypted by this app')&&text.includes('Legacy server paths'),'security limitations shown');
 ok(text.includes('plain JSON')&&!text.includes('Encrypted snapshots'),'export and snapshot encryption are described accurately');
 d.querySelector('[data-sec-tab="sessions"]').click();
 ok(!d.querySelector('[data-revoke-all]')&&!d.querySelector('[data-revoke]'),'local session records cannot falsely revoke server sessions');
 proto.setItem=orig;ok(!errors.length,'no runtime errors',errors.join(' | '));done('snapshot-safety');
})().catch(e=>{console.error(e);process.exit(1)});
