'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const listeners={};const self={location:{origin:'https://example.test'},addEventListener:(type,fn)=>{listeners[type]=fn;}};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../sw.js'),'utf8'),{self,URL,console,Request,Response,AbortController,setTimeout,clearTimeout,fetch:async()=>({ok:false}),caches:{open:async()=>({match:async()=>undefined}),match:async()=>undefined}});
function check(url,authorization,method='GET'){
 let handled=false;const request={url,method,headers:new Headers(authorization?{Authorization:authorization}:{}),mode:'cors'};
 listeners.fetch({request,respondWith:()=>{handled=true;}});return handled;
}
assert.equal(check('https://example.test/lab/rest/v1/rpc/test','Bearer secret'),false);
assert.equal(check('https://example.test/lab/api/report.json',null),false);
assert.equal(check('https://example.test/lab/auth/v1/user',null),false);
assert.equal(check('https://example.test/lab/assets/data.json','Bearer secret'),false);
assert.equal(check('https://external.test/rest/v1/table',null),false);
assert.equal(check('https://example.test/lab/api/data',null,'POST'),false);
assert.equal(check('https://example.test/lab/assets/app.js?v=1',null),true);
console.log('sw-auth-bypass: authenticated and same-origin API requests bypass cache; public assets retain offline handling');
