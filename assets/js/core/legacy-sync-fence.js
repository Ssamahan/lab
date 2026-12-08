/* Staged per-page admission and drain fence. Not an authorization boundary and
   not wired into the production console. Every legacy entry point must be wrapped
   before the first operation starts; other tabs/devices require separate fencing. */
(function(root){
'use strict';
function createFence(){
 let sealed=false,active=0,drainWaiters=[];
 const error=()=>Object.assign(new Error('Legacy sync is paused for migration'),{code:'legacy_sync_fenced'});
 function notify(){if(active===0){const pending=drainWaiters;drainWaiters=[];pending.forEach(resolve=>resolve());}}
 return {
  // Invoke synchronously so a fence requested on the next turn cannot slip
  // between admission and the start of the operation.
  async run(operation){
   if(sealed)throw error();
   if(typeof operation!=='function')throw new TypeError('operation required');
   active++;
   try{return await operation();}finally{active--;notify();}
  },
  // Closing admission happens before returning the promise. A timeout or a caller
  // abandoning the wait does not reopen admission or cancel an in-flight write.
  async sealAndDrain({timeoutMs=30000}={}){
   sealed=true;
   if(active===0)return {drained:true};
   let listener,timeout;
   const settled=new Promise(resolve=>{listener=resolve;drainWaiters.push(resolve);});
   const deadline=new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),Math.max(0,timeoutMs));});
   const drained=await Promise.race([settled.then(()=>true),deadline]);
   clearTimeout(timeout);
   if(!drained)drainWaiters=drainWaiters.filter(fn=>fn!==listener);
   return {drained,remaining:active};
  },
  // Deliberately refuse to reopen while any admitted call is still running.
  reopen(){if(active!==0)throw error();sealed=false;},
  status(){return {sealed,active};}
 };
}
if(typeof module==='object'&&module.exports)module.exports={createFence};else root.LSLegacySyncFence={createFence};
})(typeof window==='undefined'?globalThis:window);
