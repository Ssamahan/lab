/* Experimental adapter for the existing sync module. Not loaded by the app.
   It is not a security boundary, a cross-tab lock, or a complete cutover. */
(function(root){
'use strict';
const ASYNC_ENTRIES=Object.freeze([
 'signIn','authSettings','ping','pull','pullBare','push','schemaSQL','visitorRead',
 'refresh','pullLatest','visitorSync','remoteTally','publishAll','replaceFromCloud',
 'diagnose','secureAdminSync','combine','remoteVersion','sync','recoverPbf',
 'vaultPushMonth','vaultPull','vaultPushAll','vaultMerge','vaultDeleteMonth','vaultForget',
 'writeTest','onSession'
]);
const SYNC_ENTRIES=Object.freeze(['applyRemote','pushSoon','schedule','startLive','restart']);
function install(sync,fence){
 if(!sync||!fence||typeof fence.run!=='function'||typeof fence.status!=='function')throw Error('Fence and sync required');
 if(sync._stagedLegacyFence)throw Error('Fence already installed');
 // Validate the complete list before changing anything; partial installation is unsafe.
 for(const name of [...ASYNC_ENTRIES,...SYNC_ENTRIES])if(typeof sync[name]!=='function')throw Error('Missing sync entry: '+name);
 let needsReconciliation=false;
 const originals=new Map();
 for(const name of ASYNC_ENTRIES){
  const fn=sync[name];originals.set(name,fn);
  sync[name]=function(...args){return fence.run(()=>fn.apply(this,args));};
 }
 for(const name of SYNC_ENTRIES){
  const fn=sync[name];originals.set(name,fn);
  sync[name]=function(...args){
   if(fence.status().sealed)throw Object.assign(new Error('Legacy sync is paused for migration'),{code:'legacy_sync_fenced'});
   return fn.apply(this,args);
  };
 }
 Object.defineProperty(sync,'_stagedLegacyFence',{value:true,configurable:true});
 return {
  async sealAndDrain(options){
   // seal synchronously before stopping the timer. Previously started calls remain
   // admitted until they settle; a timeout cannot prove whether a write committed.
   if(fence.status().active>0)needsReconciliation=true;
   const draining=fence.sealAndDrain(options);
   sync.stopLive();
   const result=await draining;
   return Object.assign({},result,{needsReconciliation});
  },
  status:()=>fence.status(),
  // Only for isolated test cleanup after all admitted operations have settled.
  uninstall(){if(fence.status().active)throw Error('Legacy operations still running');for(const [name,fn] of originals)sync[name]=fn;delete sync._stagedLegacyFence;}
 };
}
const api={install,ASYNC_ENTRIES,SYNC_ENTRIES};
if(typeof module==='object'&&module.exports)module.exports=api;else root.LSLegacySyncAdapter=api;
})(typeof window==='undefined'?globalThis:window);
