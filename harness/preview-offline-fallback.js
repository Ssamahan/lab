'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const handlers={};const shell={match:async req=>String(req)==='./index.html'?{kind:'shell'}:undefined,put:async()=>{}};
const ctx={URL,Response:{error:()=>({kind:'error'})},fetch:async()=>{throw Error('offline');},caches:{open:async()=>shell,match:async()=>undefined},self:{location:{origin:'https://example.org'},addEventListener:(name,cb)=>{handlers[name]=cb;}}};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'..','sw.js'),'utf8'),ctx);
async function navigate(path){let result;handlers.fetch({request:{method:'GET',mode:'navigate',headers:{has:()=>false},url:'https://example.org/'+path},preloadResponse:Promise.resolve(null),respondWith:p=>{result=p;}});return result;}
(async()=>{assert.equal((await navigate('sysadmin-preview.html')).kind,'error');assert.equal((await navigate('index.html')).kind,'shell');console.log('preview-offline-fallback: isolated login never turns into full app when uncached and offline');})().catch(e=>{console.error(e);process.exitCode=1;});
