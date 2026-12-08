/* Staged migration evidence. Never stores records, passwords, tokens or OTPs.
   This is not a cross-tab lock and is not connected to production startup. */
(function(root){
'use strict';
const KEY='labSystems.mfaCutoverMarker.v1';
function createMarker(storage,clock=()=>Date.now()){
 if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')throw Error('Storage required');
 const error=code=>Object.assign(new Error(code),{code});
 function read(){
  let raw;try{raw=storage.getItem(KEY);}catch(_){throw error('marker_unavailable');}
  if(raw===null)return null;
  try{
   const v=JSON.parse(raw);
   if(!v||v.version!==1||v.phase!=='review_required'||!Number.isSafeInteger(v.pending)||v.pending<0||!Number.isSafeInteger(v.active)||v.active<0||!(v.revision===null||Number.isSafeInteger(v.revision)&&v.revision>0)||!Number.isSafeInteger(v.startedAt)||v.startedAt<0)throw Error('invalid');
   return v;
  }catch(_){throw error('marker_invalid');}
 }
 function begin({pending,active,revision}){
  if(read()!==null)throw error('marker_exists');
  if(!Number.isSafeInteger(pending)||pending<0||!Number.isSafeInteger(active)||active<0||!(revision===null||Number.isSafeInteger(revision)&&revision>0))throw error('invalid_evidence');
  const marker={version:1,phase:'review_required',pending,active,revision,startedAt:clock()};
  if(!Number.isSafeInteger(marker.startedAt)||marker.startedAt<0)throw error('invalid_evidence');
  const encoded=JSON.stringify(marker);
  try{storage.setItem(KEY,encoded);if(storage.getItem(KEY)!==encoded)throw Error('verification');}catch(_){throw error('marker_unavailable');}
  return marker;
 }
 return {read,begin};
}
// Fencing is synchronous even if evidence cannot be written. The held fence is
// never reopened here; callers must not proceed when writing evidence fails.
async function beginTransition(adapter,marker,evidence,options){
 const active=adapter.status().active;
 const drain=adapter.sealAndDrain(options);
 let record;
 try{record=marker.begin(Object.assign({},evidence,{active}));}
 catch(e){void drain.catch(()=>{});throw e;}
 const result=await drain;
 return {marker:record,drain:result,needsReview:true};
}
const api={KEY,createMarker,beginTransition};
if(typeof module==='object'&&module.exports)module.exports=api;else root.LSCutoverMarker=api;
})(typeof window==='undefined'?globalThis:window);
