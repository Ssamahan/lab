'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM,VirtualConsole}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/core/boot.js'),'utf8');
async function run({existing=false,visitor=false,fail=false}={}){
 const vc=new VirtualConsole();const dom=new JSDOM('<!doctype html><div id="boot"><span id="bootStatus"></span></div><div id="landing" hidden></div><div id="auth" hidden></div><div id="app" hidden></div>',{url:'https://example.test/#/roster',runScripts:'outside-only',virtualConsole:vc});
 const w=dom.window;let routes=0;w.localStorage.setItem('labSystems.v1','saved offline data');w.localStorage.setItem('labSystems.pending.v1','3');
 w.LSU={esc:s=>String(s).replace(/</g,'&lt;')};
 w.LS={store:{init(){if(fail)throw Error('storage problem');}},i18n:{init(){}},sync:{start(){}},auth:{user:null,init(){if(existing)this.user={id:'owner'};}},shell:{ROUTES:{roster:{}},afterAuth(){w.document.getElementById('app').hidden=false;this.route();},route(){routes++;},version(){return 'test';}},landing:{enterAsVisitor(){w.LS.auth.user={visitor:true};w.LS.shell.afterAuth();},show(){w.document.getElementById('landing').hidden=false;},signIn(){w.document.getElementById('auth').hidden=false;}},ui:{toast(){}}};
 w.fetch=async()=>({ok:false});w.eval(source);await new Promise(r=>setTimeout(r,350));
 assert.equal(w.localStorage.getItem('labSystems.v1'),'saved offline data');assert.equal(w.localStorage.getItem('labSystems.pending.v1'),'3');
 if(fail){assert.match(w.document.body.textContent,/not been cleared/);assert(!w.document.body.innerHTML.includes('localStorage.removeItem'));}
 else {assert.equal(routes,1,'deep link must not render twice');assert(w.__lsBooted);if(visitor)assert(w.LS.auth.user.visitor);}
 dom.window.close();
}
(async()=>{await run({existing:true});await run({visitor:true});await run({fail:true});console.log('boot-performance-safety: single route render for signed-in and visitor deep links; boot failure preserves stored work');})().catch(e=>{console.error(e);process.exitCode=1;});
