'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM,VirtualConsole}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/core/boot.js'),'utf8');
async function run({existing=false,legacyVisitor=false,fail=false}={}){
 const vc=new VirtualConsole();
 const dom=new JSDOM('<!doctype html><div id="boot"><span id="bootStatus"></span></div><div id="landing" hidden></div><div id="auth" hidden></div><div id="app" hidden></div>',{
  url:'https://example.test/#/roster',runScripts:'outside-only',virtualConsole:vc
 });
 const w=dom.window;let routes=0,signIns=0,overviews=0;
 w.localStorage.setItem('labSystems.v1','saved offline data');w.localStorage.setItem('labSystems.pending.v1','3');
 w.LSU={esc:s=>String(s).replace(/</g,'&lt;')};
 w.LS={
  store:{init(){if(fail)throw Error('storage problem');}},i18n:{init(){}},sync:{start(){}},
  auth:{user:null,init(){
   if(existing)this.user={id:'owner'};
   else if(legacyVisitor)this.user={id:'u0',visitor:true};
  },isVisitor(){return !!(this.user&&this.user.visitor);}},
  shell:{
   isAuthenticated(){return !!(w.LS.auth.user&&!w.LS.auth.isVisitor());},
   afterAuth(onDrawn){w.document.getElementById('app').hidden=false;this.route();if(onDrawn)onDrawn();},
   route(){routes++;},version(){return 'test';}
  },
  landing:{
   enterAsVisitor(){throw Error('boot must not call legacy visitor entry');},
   show(){overviews++;w.document.getElementById('landing').hidden=false;},
   signIn(){signIns++;w.document.getElementById('auth').hidden=false;}
  },ui:{toast(){}}
 };
 w.fetch=async()=>({ok:false});w.eval(source);await new Promise(resolve=>setTimeout(resolve,350));
 assert.equal(w.localStorage.getItem('labSystems.v1'),'saved offline data');
 assert.equal(w.localStorage.getItem('labSystems.pending.v1'),'3');
 if(fail){
  assert.match(w.document.body.textContent,/not been cleared/);
  assert(!w.document.body.innerHTML.includes('localStorage.removeItem'));
 }else if(existing){
  assert.equal(routes,1,'a verified signed-in deep link is drawn once');
  assert.equal(signIns,0);assert.equal(w.document.getElementById('app').hidden,false);
  assert(w.__lsBooted);
 }else{
  assert.equal(routes,0,'a signed-out deep link never renders a console route');
  assert.equal(signIns,0,'boot does not open the sign-in form without an explicit action');
  assert.equal(overviews,1,'every signed-out deep link resolves to the static landing');
  assert.equal(w.document.getElementById('app').hidden,true);
  assert.equal(w.document.getElementById('auth').hidden,true);
  assert.equal(w.document.getElementById('landing').hidden,false);
  assert(w.__lsBooted);
 }
 dom.window.close();
}
(async()=>{
 await run({existing:true});
 await run();
 await run({legacyVisitor:true});
 await run({fail:true});
 console.log('boot-performance-safety: authenticated deep links render once; signed-out and legacy visitor links show only the static landing; boot failure preserves stored work');
})().catch(error=>{console.error(error);process.exitCode=1;});
