/* Read-only comparison for the staged MFA cutover. Never imports, merges, saves,
   publishes, or changes a device's pending queue. No record values are returned. */
(function(root){
'use strict';
function isObject(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function equal(a,b){
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
 if(!isObject(a)||!isObject(b))return false;
 const ak=Object.keys(a),bk=Object.keys(b);
 return ak.length===bk.length&&ak.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k]));
}
function describe(local,remote){
 if(!isObject(local)||!isObject(remote))throw new TypeError('Expected two register documents');
 const sections=[...new Set([...Object.keys(local),...Object.keys(remote)])].sort();
 return {identical:equal(local,remote),sections:sections.map(name=>{
  const hasLocal=Object.prototype.hasOwnProperty.call(local,name),hasRemote=Object.prototype.hasOwnProperty.call(remote,name);
  const l=local[name],r=remote[name];
  return {name,status:!hasLocal?'only_remote':!hasRemote?'only_local':equal(l,r)?'same':'different',
   localCount:Array.isArray(l)?l.length:null,remoteCount:Array.isArray(r)?r.length:null};
 })};
}
/* A three-way proposal requires a known, verified common ancestor; callers must
   establish and retain that separately. Arrays are indivisible: simultaneous
   edits (including reorder and deletion) conflict rather than guessing by ID.
   Conflicts return no draft. This helper performs no write or queue changes. */
function propose(base,local,remote){
 if(!isObject(base)||!isObject(local)||!isObject(remote))throw new TypeError('A known common ancestor and two documents are required');
 const missing=Symbol('missing'),conflicts=[];
 const same=(a,b)=>a===missing||b===missing?a===b:equal(a,b);
 function clone(v){return JSON.parse(JSON.stringify(v));}
 function merge(b,l,r,path){
  if(same(l,r))return l===missing?missing:clone(l);
  if(same(l,b))return r===missing?missing:clone(r);
  if(same(r,b))return l===missing?missing:clone(l);
  if(isObject(b)&&isObject(l)&&isObject(r)){
   const out={};
   for(const key of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){
    const get=(obj)=>Object.prototype.hasOwnProperty.call(obj,key)?obj[key]:missing;
    const v=merge(get(b),get(l),get(r),path.concat(key));
    if(v!==missing)Object.defineProperty(out,key,{value:v,enumerable:true,writable:true,configurable:true});
   }
   return out;
  }
  conflicts.push(path);return missing;
 }
 const draft=merge(base,local,remote,[]);
 return conflicts.length?{ok:false,conflicts}:{ok:true,draft};
}
if(typeof module==='object'&&module.exports)module.exports={describe,propose};else root.LSMfaReconciliation={describe,propose};
})(typeof window==='undefined'?globalThis:window);
