'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const handlers={};let resetCached=false;
const shell={match:async req=>{
 if(req==='./index.html')return {kind:'shell'};
 if(resetCached&&req&&req.url==='https://example.org/reset.html')return {kind:'reset'};
 return undefined;
},put:async()=>{}};
const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
const core=source.slice(source.indexOf('const CORE = ['),source.indexOf('const LATER = ['));
assert(core.includes("'./reset.html'"),'the standalone repair page is part of the shell cache');
const ctx={URL,Response:{error:()=>({kind:'error'}),redirect:(url,status)=>({kind:'redirect',url,status})},fetch:async()=>{throw Error('offline');},caches:{open:async()=>shell,match:async()=>undefined},self:{location:{origin:'https://example.org'},addEventListener:(name,cb)=>{handlers[name]=cb;}}};
vm.runInNewContext(source,ctx);
async function navigate(path){
 let result;
 handlers.fetch({request:{method:'GET',mode:'navigate',headers:{has:()=>false},url:'https://example.org/'+path},preloadResponse:Promise.resolve(null),respondWith:p=>{result=p;}});
 return result;
}
(async()=>{
 const visitor=await navigate('visitor-view.html');
 assert.equal(visitor.kind,'redirect','the retired visitor page does not fall back to the private app, even offline');
 assert.equal(visitor.url,'https://example.org/#/signin');
 for(const file of ['sysadmin-preview.html','email-login.html','staff-access.html','staff-catalog.html','staff-password-reset.html','invite.html'])
  assert.equal((await navigate(file)).kind,'error',file+' never falls back to the full app shell');
 assert.equal((await navigate('reset.html')).kind,'error','a missing offline repair page does not silently become the app shell');
 resetCached=true;
 assert.equal((await navigate('reset.html')).kind,'reset','the precached standalone repair page remains available offline');
 assert.equal((await navigate('index.html')).kind,'shell');
 console.log('preview-offline-fallback: retired auth pages stay isolated and the standalone reset utility uses its own precache, never the full-app fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});
