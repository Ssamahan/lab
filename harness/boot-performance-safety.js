'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM,VirtualConsole}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/core/boot.js'),'utf8');
function checkShellChrome(){
 const dom=new JSDOM(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'));
 const d=dom.window.document;
 assert.equal(d.querySelector('#boot .boot-thread'),null,'the duplicate moving-line loader is removed');
 assert.equal(d.querySelectorAll('#boot .boot-skeleton i').length,3,'the three-bar loader remains');
 const version=d.querySelector('#topbar .app-version');
 assert(version,'the signed-in shell exposes its version in the top bar');
 assert.equal(version.textContent.trim(),'v6.9.274','the visible top-bar version matches this release');
 assert(!version.classList.contains('hide-sm'),'the version remains visible on small screens');
 dom.window.close();
}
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
(async()=>{checkShellChrome();await run({existing:true});await run({visitor:true});await run({fail:true});console.log('boot-performance-safety: one three-bar loader, visible release version, single route render, and stored-work safety are verified');})().catch(e=>{console.error(e);process.exitCode=1;});
