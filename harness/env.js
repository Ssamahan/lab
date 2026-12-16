/* Boot the real app in jsdom and hand back a window we can drive.
   Usage:  cd harness && npm i && node sheet.js */
const fs=require('fs'), path=require('path');
const {JSDOM, ResourceLoader, VirtualConsole}=require('jsdom');
const ROOT=path.resolve(__dirname,'..');

class Loader extends ResourceLoader{
  fetch(url){
    const clean=url.replace(/^https?:\/\/[^/]+\//,'').replace(/^\/?lab\//,'').split('?')[0];
    const f=path.join(ROOT, clean);
    return Promise.resolve(fs.existsSync(f)?fs.readFileSync(f):Buffer.from(''));
  }
}
async function boot(hash, opts){
  opts=opts||{};
  const errors=[]; const vc=new VirtualConsole();
  vc.on('jsdomError',e=>{ if(!/Not implemented: (navigation|window.scrollTo|window.scroll|window.open)/.test(e.message)) errors.push('jsdom: '+e.message); });
  vc.on('error',(...a)=>errors.push('console.error: '+a.join(' ')));
  let html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
  const provider=opts.authProvider||'local';
  html=html.replace(/(<meta name="lab-auth-provider" content=")[^"]+("\s*>)/,
    (_,before,after)=>before+String(provider).replace(/[&"<>]/g,'')+after);
  const dom=new JSDOM(html,{
    url:'http://localhost/'+(hash||''), runScripts:'dangerously', resources:new Loader(),
    pretendToBeVisual:true, virtualConsole:vc,
    beforeParse(window){
      if(provider==='supabase-bff')window.fetch=async()=>({ok:false,status:401,
        json:async()=>({ok:false,error:'signed_out'}),text:async()=>'{"ok":false,"error":"signed_out"}'});
      if(opts.seed) opts.seed(window);
    } });
  const w=dom.window;
  /* jsdom's visual RAF interval can have a callback queued as close() tears down the
     document. Cancel outstanding frames first so a late callback cannot touch the
     already-closed window (especially under the full serial harness load). */
  if(w.requestAnimationFrame&&w.cancelAnimationFrame){
    const nativeRAF=w.requestAnimationFrame.bind(w),nativeCancelRAF=w.cancelAnimationFrame.bind(w),pendingFrames=new Set();
    w.requestAnimationFrame=callback=>{
      let id;
      id=nativeRAF(time=>{pendingFrames.delete(id);callback(time);});
      pendingFrames.add(id);
      return id;
    };
    w.cancelAnimationFrame=id=>{pendingFrames.delete(id);nativeCancelRAF(id);};
    const nativeClose=w.close.bind(w);
    w.close=()=>{for(const id of pendingFrames)nativeCancelRAF(id);pendingFrames.clear();nativeClose();};
  }
  w.matchMedia=w.matchMedia||(()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
  w.ResizeObserver=w.ResizeObserver||class{observe(){} unobserve(){} disconnect(){}};
  await new Promise(r=>setTimeout(r,700));
  const ready=()=>w.LSU&&w.LS&&w.LS.auth&&w.LS.shell&&w.document.querySelector(
    '#app h1, #app .page-head h1, #auth:not([hidden]), #landing:not([hidden])');
  for(let i=0;i<120 && !ready();i++) await new Promise(r=>setTimeout(r,100));
  if(!ready()) throw new Error('app did not boot: '+errors.join(' | '));
  /* Most suites exercise the local console, not the sign-in form. A BFF fixture must
     remain signed out until the test explicitly stubs a verified server session. */
  if(provider==='local'){
    w.eval("LS.auth.user={id:'u1',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};");
    ['auth','landing'].forEach(id=>{const e=w.document.getElementById(id); if(e) e.hidden=true;});
    w.LS.shell.afterAuth();
    await new Promise(r=>setTimeout(r,250));
    /* The export engine (sheets.js) is fetched on demand since 6.9.211; suites that read
       LS.sheets directly are testing its output, not the loader, so hand it to them. */
    if(w.LS.shell&&w.LS.shell.ensureCore&&!(w.LS&&w.LS.sheets)){ try{ await w.LS.shell.ensureCore('sheets'); }catch(e){} }
  }
  return {dom,w,errors,go:async(h)=>{
    w.location.hash=h;
    const app=w.document.getElementById('app');
    if(app&&app.hidden&&w.LS.shell.isAuthenticated&&w.LS.shell.isAuthenticated())w.LS.shell.afterAuth();
    else w.LS.shell.route();
    await new Promise(r=>setTimeout(r,350));
  }};
}
let pass=0, fail=0; const fails=[];
function ok(cond,label,extra){ if(cond){ pass++; console.log('  ✓ '+label); } else { fail++; fails.push(label); console.log('  ✗ '+label+(extra!==undefined?'  → '+extra:'')); } }
function done(name){ console.log('\n'+name+': '+pass+' passed, '+fail+' failed'+(fail?'\n  failed: '+fails.join(' | '):'')); process.exit(fail?1:0); }
module.exports={boot,ok,done};
