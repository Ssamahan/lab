/* ============================================================================
   LAB SYSTEMS · SIGNED-OUT LANDING — public shell, no register data
   Sign-in is explicit. Unauthenticated visitors never open the register,
   and this page does not read staff, sample, report, or settings data.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU; const L={}; window.LS=window.LS||{}; LS.landing=L;
const CLICKS_CREST=5, GAP=1500;

/* ——— Counting taps ————————————————————————————
   Buttons already fire click on Enter and Space, so a keyboard user reaches the
   same screen by pressing the same control the required number of times. */
function gesture(el,need,fn){
  if(!el) return;
  let n=0,last=0;
  el.addEventListener('click',()=>{
    const now=Date.now();
    if(now-last>GAP) n=0;
    last=now; n++;
    if(n<need) return;
    n=0; fn();
  });
  /* A <button> already turns Enter and Space into a click, so keyboard users count
     the same way — no second handler, which would count every press twice. */
}

/* ——— Public shell: no register values, directory, or account settings ——— */
function fill(){
  U.$$('[data-land-icon]').forEach(e=>{
    const k=e.dataset.landIcon;
    if(k && !e.innerHTML.trim()) e.innerHTML=U.ic(k,18);
  });
  U.$$('[data-land-phone-row],[data-land-email-row]').forEach(row=>{row.hidden=true;});
  U.$$('[data-land-phone],[data-land-email],[data-land-staff],[data-land-centres],[data-land-tests]')
    .forEach(node=>{node.textContent='';});
  return true;
}

/* ——— Screens ————————————————————————————————— */
L.show=function(){
  const land=document.getElementById('landing');
  if(!land) return;
  const auth=document.getElementById('auth'); if(auth) auth.hidden=true;
  const app=document.getElementById('app'); if(app) app.hidden=true;
  land.hidden=false;
  const signed=!!(LS.auth&&LS.auth.user&&!(LS.auth.isVisitor&&LS.auth.isVisitor()));
  const back=document.getElementById('landConsole');
  if(back){
    back.hidden=!signed;
    back.textContent='Back to the console';
  }
  fill();
  try{ window.scrollTo({top:0,behavior:'instant'}); }catch(e){ try{window.scrollTo(0,0);}catch(_){} }
};

L.signIn=function(){
  const land=document.getElementById('landing'); if(land) land.hidden=true;
  const app=document.getElementById('app'); if(app) app.hidden=true;
  const screen=document.getElementById('auth');
  if(!screen){ return; }
  screen.hidden=false;
  LS.auth.mount(()=>{
    const l=document.getElementById('landing'); if(l) l.hidden=true;
    LS.shell.afterAuth();
  });
  setTimeout(()=>{
    const u=document.getElementById('authUser');
    const p=document.getElementById('authPass');
    if(p&&p.value) p.value='';
    if(u&&!u.value) u.focus({preventScroll:true});
  },120);
};

/* Backward-compatible call target for older links/tabs. It is never a data route. */
L.enterAsVisitor=function(){
  if(!LS.auth||!LS.auth.user||(LS.auth.isVisitor&&LS.auth.isVisitor()))L.show();
  return Promise.resolve({ok:false,reason:'Sign in with an authorised account to open the register.'});
};

L.backToConsole=function(){
  if(LS.auth&&LS.auth.user&&!(LS.auth.isVisitor&&LS.auth.isVisitor())){ LS.shell.afterAuth(); return; }
  L.signIn();
};

/* ——— Wiring ————————————————————————————————— */
L.init=function(){
  gesture(document.getElementById('landBrand'),CLICKS_CREST,()=>L.signIn());
  const profile=document.getElementById('landProfile');
  if(profile) profile.onclick=()=>L.signIn();

  const back=document.getElementById('landConsole');
  if(back) back.onclick=()=>L.backToConsole();
  const signIn=document.getElementById('landSignIn');
  if(signIn) signIn.onclick=()=>L.signIn();
  const authBack=document.getElementById('authBack');
  if(authBack) authBack.onclick=()=>L.show();

  U.$$('[data-land-go]').forEach(b=>{
    b.onclick=()=>{
      const el=document.getElementById(b.dataset.landGo);
      if(el) el.scrollIntoView({behavior:'smooth',block:'start'});
    };
  });

  /* In the console the same crest opens the public page after five clicks. */
  gesture(document.querySelector('.rail-brand'),CLICKS_CREST,()=>L.show());
  fill();
};

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',L.init);
else L.init();
L.gesture=gesture;
})();
