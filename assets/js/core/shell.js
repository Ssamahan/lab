/* ============================================================================
   LAB SYSTEMS · SHELL — navigation, routing, command palette, chrome
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU; const UI=LS.ui; const S=LS.store; const SH={}; LS.shell=SH;
const APP_VERSION='6.9.292';
window.LS.modules = window.LS.modules || {};

const ICON={
  dash:'layout-dashboard', samples:'flask-conical', stock:'package', training:'graduation-cap', revenue:'wallet',
  reports:'clipboard-list', transfusion:'droplet', roster:'calendar-days', leave:'calendar-clock', eqa:'target', pbf:'award', quality:'shield-check',
  equipment:'microscope', staff:'users', security:'lock', design:'palette', roadmap:'rocket'
};
const ROUTES={
  dash:{title:'Command Center',sub:'Live laboratory operations · Ruli District Hospital',group:'Operations',section:'overview',aliases:'home dashboard overview today',icon:ICON.dash,file:'dash'},
  samples:{title:'Referred Samples',sub:'Register · chain of custody · manifest · TAT',group:'Operations',section:'laboratory-operations',aliases:'sample specimens referral referrals accessioning',icon:ICON.samples,file:'samples'},
  stock:{title:'Stock & Supplies',sub:'Consumables · lots · expiry · forecasts',group:'Operations',section:'laboratory-operations',aliases:'inventory reagents consumables supplies',icon:ICON.stock,file:'stock'},
  reports:{title:'Monthly Reports',sub:'HMIS return · the form, the analysis, the export',group:'Operations',section:'laboratory-operations',aliases:'HMIS monthly return reports',icon:ICON.reports,file:'report'},
  transfusion:{title:'Blood Transfusion',sub:'Blood-bank returns · eight groups · receipts, use, losses & reconciliation',group:'Operations',section:'laboratory-operations',aliases:'blood bank transfusion receipts reconciliation',icon:ICON.transfusion,file:'transfusion'},
  training:{title:'Training Roster',sub:'FIFO queue · registry · competency history',group:'People',section:'workforce-scheduling',aliases:'training learning education FIFO competency',icon:ICON.training,file:'training'},
  revenue:{title:'Training Revenue',sub:'Expenses · reimbursements · balance',group:'People',section:'finance',aliases:'finance expenses travel reimbursements',icon:ICON.revenue,file:'revenue',permission:'revenue'},
  roster:{title:'Working Plan',sub:'Shift grid · coverage · fairness',group:'Scheduling',section:'workforce-scheduling',aliases:'schedule shifts duty roster working plan',icon:ICON.roster,file:'roster'},
  leave:{title:'Leave & Timeline',sub:'Annual & authorised leave · plans · forecast',group:'Scheduling',section:'workforce-scheduling',aliases:'leave absence timeline annual authorised',icon:ICON.leave,file:'leave'},
  eqa:{title:'EQA / PT Scores',sub:'Proficiency testing · z-scores · CAPA',group:'Quality',section:'quality-performance',aliases:'external quality assessment proficiency testing PT',icon:ICON.eqa,file:'eqa'},
  pbf:{title:'PBF Evaluation',sub:'Health-centre performance-based financing scores',group:'Quality',section:'quality-performance',aliases:'performance based financing health centres',icon:ICON.pbf,file:'pbf'},
  quality:{title:'Quality & Compliance',sub:'SOPs · incidents · QC',group:'Quality',section:'quality-performance',aliases:'quality control SOP incident compliance',icon:ICON.quality,file:'quality'},
  equipment:{title:'Equipment',sub:'Uptime · preventive & curative maintenance · supplier response',group:'Quality',section:'laboratory-operations',aliases:'facilities maintenance uptime',icon:ICON.equipment,file:'equipment'},
  staff:{title:'Staff & Settings',sub:'Registry · roles · branding · data',group:'Admin',section:'administration',aliases:'staff people settings',icon:ICON.staff,file:'staff'},
  security:{title:'Security Center',sub:'Sessions · 2FA · audit trail · residency',group:'Admin',section:'administration',aliases:'security access audit backups restore',icon:ICON.security,file:'security',permission:'security'},
  design:{title:'Design System',sub:'Tokens · components · motion specification',group:'Admin',section:'development',aliases:'design tokens components developer',icon:ICON.design,file:'design',permission:'settings'},
  roadmap:{title:'Premium Roadmap',sub:'The 100 upgrades behind Lab Systems v6',group:'Admin',section:'development',aliases:'roadmap development planning',icon:ICON.roadmap,file:'roadmap',permission:'settings'}
};
const NAV_GROUPS=[
  {id:'overview',key:'nav.overview',label:'Overview'},
  {id:'laboratory-operations',key:'nav.labops',label:'Laboratory Operations'},
  {id:'workforce-scheduling',key:'nav.workforce',label:'Workforce & Scheduling'},
  {id:'quality-performance',key:'nav.qualityperformance',label:'Quality & Performance'},
  {id:'finance',key:'nav.finance',label:'Finance'},
  {id:'administration',key:'nav.administration',label:'Administration'},
  {id:'development',key:'nav.development',label:'Development only'}
];
const RECENT_ROUTES_KEY='labSystems.navRecent.v1';
function navSection(id){return NAV_GROUPS.find(x=>x.id===id)||null;}
function sectionTitle(id){const g=navSection(id);return g?LS.i18n.t(g.key,g.label):'';}
function recentRoutes(){
  try{
    const stored=JSON.parse(localStorage.getItem(RECENT_ROUTES_KEY)||'[]');
    return Array.isArray(stored)?stored.filter((id,i)=>ROUTES[id]&&stored.indexOf(id)===i&&(!ROUTES[id].permission||LS.auth.can(ROUTES[id].permission))).slice(0,5):[];
  }catch(e){return [];}
}
function rememberRoute(id){
  if(!ROUTES[id]||(ROUTES[id].permission&&!LS.auth.can(ROUTES[id].permission))) return;
  const next=[id].concat(recentRoutes().filter(k=>k!==id)).slice(0,5);
  try{localStorage.setItem(RECENT_ROUTES_KEY,JSON.stringify(next));}catch(e){}
}
SH.ROUTES=ROUTES;
SH.loadModule=loadModule;   /* the Command Center lazily reads the training and PBF readers */
/* The build this page is running — read by the update watch in boot.js so a tab
   left open can say, by name, when a newer one is live. */
SH.version=()=>APP_VERSION;
const loaded={};
const moduleLoading={};
let routeSequence=0;

/* ——— Route parsing ——————————————————————— */
function parse(){
  const h=location.hash.replace(/^#\/?/,'');
  const [path,q]=h.split('?');
  const id=(path||'dash').split('/')[0]||'dash';
  const params={};
  (q||'').split('&').filter(Boolean).forEach(kv=>{ const [k,v]=kv.split('='); params[decodeURIComponent(k)]=decodeURIComponent(v||''); });
  return {id:ROUTES[id]?id:'dash', params};
}
SH.params=()=>parse().params;
SH.current=()=>parse().id;

/* ——— Module loading (code-split per route) ——————— */
/* ——— Code that only some screens need ————————————————————————
   Two files do nothing until a document is exported or a spreadsheet is imported:
   sheets.js (91 KB — the sheet layout engine behind PNG/PDF/XLSX) and xlsxread.js.
   Putting them in the boot list meant every visit on every phone downloaded and parsed
   97 KB for work it would never do. They are fetched when a screen that needs them is
   opened, once per visit, and the promise is remembered so two taps cost one download. */
const CORE_LAZY={
  sheets:'assets/js/core/sheets.js',
  xlsx:'assets/js/core/xlsxread.js',
  trainingMaps:'assets/js/core/training-maps.js'
};
const coreLoading={};
SH.ensureCore=function(kind){
  const file=CORE_LAZY[kind];
  if(!file) return Promise.resolve();
  if(kind==='sheets'&&window.LS&&LS.sheets) return Promise.resolve();
  if(kind==='xlsx'&&window.LSXLSX) return Promise.resolve();
  if(coreLoading[kind]) return coreLoading[kind];
  coreLoading[kind]=new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    let settled=false;
    const end=fn=>{ if(settled) return; settled=true; clearTimeout(timer); fn(); };
    /* Whatever asks for this is optional work — an import, an export — and must never be
       left waiting for a request that never completes. */
    const timer=setTimeout(()=>{ try{ sc.remove(); }catch(e){} delete coreLoading[kind];
      end(()=>reject(new Error('That code did not arrive within 20 seconds — check the connection and try again.'))); },20000);
    sc.src=file+'?v='+encodeURIComponent(APP_VERSION);
    sc.async=true;
    sc.onload=()=>end(resolve);
    sc.onerror=()=>{ delete coreLoading[kind]; end(()=>reject(new Error('That code could not be loaded — check the connection and try again.'))); };
    document.head.appendChild(sc);
  });
  return coreLoading[kind];
};
/* Downloading one screen's own code is a network step of its own, and it can stall
   without ever failing: the request sits open, no error fires, and the skeleton stays
   for ever with nothing said. Twenty seconds of a *pending* request is not fast, so it
   is turned into a sentence — and the script tag is removed, so pressing Retry really
   does ask again instead of waiting on the same stuck request. */
const MODULE_WAIT=20000;
function loadModule(id){
  const r=ROUTES[id];
  if(loaded[id]) return Promise.resolve();
  if(moduleLoading[id]) return moduleLoading[id];
  const pending=new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    let settled=false;
    const give=(msg,ok)=>{
      if(settled) return; settled=true;
      clearTimeout(timer);
      if(ok){ resolve(); return; }
      try{ sc.remove(); }catch(e){}
      reject(new Error(msg));
    };
    const wait=Number(SH.moduleWaitMs)||MODULE_WAIT;
    const timer=setTimeout(()=>give('The code for '+r.title+' did not arrive within '+(Math.round(wait/100)/10)+' seconds. '
      +'That screen loads its own file, and the request never completed — usually a connection that dropped, '
      +'or a network that blocks the file. The register on this device is untouched; press Retry.',false),wait);
    /* The version is part of the URL: after a deploy a cached module can never be served
       in place of the one that goes with this shell. */
    sc.src='assets/js/modules/'+r.file+'.js?v='+encodeURIComponent(APP_VERSION);
    sc.async=true;
    sc.onload=()=>{ if(settled) return; loaded[id]=true; give('',true); };
    sc.onerror=()=>give('The file that draws '+r.title+' could not be loaded. '
      +'Nothing in the register is affected: the screen is code, not data. Check the connection and press Retry.',false);
    document.head.appendChild(sc);
  });
  moduleLoading[id]=pending;
  pending.then(()=>{ if(moduleLoading[id]===pending) delete moduleLoading[id]; },
    ()=>{ if(moduleLoading[id]===pending) delete moduleLoading[id]; });
  return pending;
}
/* A module whose file failed to execute stays "loaded" even though it registered nothing,
   which would make Retry fail the same way for ever. Retry drops it first. */
function reloadModule(id){ delete loaded[id]; }

/* ——— Render nav ————————————————————————— */
function navHTML(){
  let h='';
  NAV_GROUPS.forEach(g=>{
    const items=Object.keys(ROUTES).filter(k=>ROUTES[k].section===g.id && (!ROUTES[k].permission||LS.auth.can(ROUTES[k].permission)));
    if(!items.length) return;
    const label=sectionTitle(g.id);
    h+='<div class="nav-group" data-nav-group="'+g.id+'"><div class="nav-group-label" data-i18n="'+g.key+'">'+U.esc(label)+'</div>';
    items.forEach(k=>{
      const r=ROUTES[k];
      h+='<button class="nav-item" data-tab="'+k+'" data-tip="'+U.esc(r.title)+'" data-tip-meta="'+U.esc(label)+'">'+U.ic(r.icon,18)
       +'<span class="lbl" data-i18n="nav.'+k+'">'+LS.i18n.t('nav.'+k, r.title)+'</span>'
       +'<span class="n-count" data-count-for="'+k+'" hidden></span></button>';
    });
    h+='</div>';
  });
  return h;
}
function updateBadges(){
  try{
    const st=S.sampleStats();
    const set=(k,n)=>{ U.$$('[data-count-for="'+k+'"]').forEach(e=>{ if(n>0){ e.hidden=false; e.textContent=n>99?'99+':n; } else e.hidden=true; }); };
    set('samples', st.active);
    set('stock', S.stockOverview().filter(x=>x.low).length);
    set('leave', S.db().leaves.filter(l=>l.status==='Pending').length);
    set('quality', S.realIncidents().filter(i=>i.status!=='Closed').length);
  }catch(e){}
}
function activeNav(id){
  U.$$('.nav-item').forEach(b=>{
    const on=b.dataset.tab===id;
    b.classList.toggle('active',on);
    if(on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  U.$$('.bnav-item').forEach(b=>{
    const on=b.dataset.tab===id;
    b.classList.toggle('active',on);
    if(on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
}

/* ——— Chrome ————————————————————————————— */
SH.build=function(){
  const navEl=document.getElementById('navItems');
  if(navEl) navEl.innerHTML=navHTML();
  const bn=document.getElementById('bottomNav');
  if(bn){
    /* Keep the primary destinations legible at a glance. The icon is a quick visual
       cue; the short visible label means nobody has to guess what an unfamiliar
       symbol opens. The last button lifts the full module list over the page. */
    /* The five working groups, each opening its home screen; a group whose screens a role
       may not open is left out here, exactly as it is in the rail and the More sheet. */
    const items=[['dash','Operations','layout-dashboard'],['roster','Scheduling','calendar-days'],['quality','Quality','shield-check'],['training','People','users'],['pbf','PBF','target']]
      .filter(([k])=>ROUTES[k]&&(!ROUTES[k].permission||LS.auth.can(ROUTES[k].permission)));
    bn.innerHTML=items.map(([k,tt,ic])=>'<button class="bnav-item" data-tab="'+k+'" title="'+tt+'" aria-label="'+tt+'">'+U.ic(ic,20)+'<span class="lbl" aria-hidden="true">'+tt+'</span></button>').join('')
      +'<button class="bnav-item" data-more="1" title="All modules" aria-label="More — all modules">'+U.ic('chevron-up',20)+'<span class="lbl" aria-hidden="true">More</span></button>';
  }
  LS.auth.renderUserChip();
  paintVisitorBar();
  startClock();
  updateBadges();
  applyTheme();
  applyDensity();
  applyRoleClass();
  wireGlobal();
  updateNet();
};

/* ——— Visitor view —————————————————————————
   A visitor reads the register and may export what they read. The strip names the
   view they are in, not the modules they do not have — a visitor is never told what
   sits behind the wall, only that this is the wall. */
function paintVisitorBar(){
  const bar=document.getElementById('visitorBar'); if(!bar) return;
  const on=!!(LS.auth.isVisitor&&LS.auth.isVisitor());
  bar.hidden=!on;
  if(!on) return;
  const si=document.getElementById('vbSignIn');
  if(si) si.onclick=()=>{ if(LS.landing) LS.landing.signIn(); };
  const ov=document.getElementById('vbOverview');
  if(ov) ov.onclick=()=>{ if(LS.landing) LS.landing.show(); };
  const who=document.getElementById('vbWho');
  if(who) who.textContent='Visitor · read only';
  const rf=document.getElementById('vbRefresh');
  if(rf) rf.onclick=async()=>{
    if(rf.disabled) return;
    rf.disabled=true; SH.visitorStatus('Reading the shared register…','');
    try{
      const res=await LS.sync.visitorRead();
      SH.visitorStatus(res.ok?('Shared register · '+(res.after?res.after.pbfMarks:0)+' PBF marks · read '+U.relTime(res.updated_at||U.nowISO())+(res.plain?' · read with the shared key':'')):'Could not read: '+res.reason, res.ok?'live':'bad');
      if(res.ok) SH.route({keepScroll:true});
    }finally{ rf.disabled=false; }
  };
  SH.visitorStatus();
}

/* One line in the strip, so a visitor knows whether what they are reading is the
   register or just the sample copy saved in this browser. */
SH.visitorStatus=function(text,tone){
  const el=document.getElementById('vbStatus');
  if(!el) return;
  if(text!==undefined){
    el.textContent=text;
    el.className='vb-status '+(tone||'');
    el.dataset.msg=text;
    return;
  }
  if(el.dataset.msg) return;               /* already explained by the last read */
  if(!LS.sync||!LS.sync.visitorReady||!LS.sync.visitorReady()){
    el.textContent='Sample copy on this browser'; el.className='vb-status';
    return;
  }
  el.textContent='Reading the shared register…'; el.className='vb-status';
}

/* Reviewers and viewers get the record, not the essay. Long explanatory copy
   under a page title is for the people who administer the console. */
function applyRoleClass(){
  const limited=!LS.auth.can('edit');
  const app=document.querySelector('.app');
  if(app) app.classList.toggle('role-limited',limited);
  document.documentElement.classList.toggle('role-limited',limited);
}

/* ——— Rail label flyout ————————————————————————————
   While the rail is minimised the module names live in a small fixed chip that
   follows the pointer, because the nav itself scrolls and would clip them. */
let railTip=null, railTipTimer=null;
function railTipEl(){
  if(!railTip){ railTip=U.el('<div class="rail-tip" role="tooltip"></div>'); document.body.appendChild(railTip); }
  return railTip;
}
function showRailTip(item){
  if(!document.querySelector('.app.rail-mini')) return;
  const r=item.getBoundingClientRect();
  const tip=railTipEl();
  const title=item.dataset.tip||'';
  const meta=item.dataset.tipMeta||'';
  tip.innerHTML=U.esc(title)+(meta?'<small>'+U.esc(meta)+'</small>':'');
  tip.style.left=Math.round(r.right+10)+'px';
  tip.style.top=Math.round(r.top+r.height/2)+'px';
  clearTimeout(railTipTimer);
  requestAnimationFrame(()=>tip.classList.add('on'));
}
function hideRailTip(){
  if(!railTip) return;
  clearTimeout(railTipTimer);
  railTipTimer=setTimeout(()=>railTip&&railTip.classList.remove('on'),60);
}
SH._railTip={show:showRailTip,hide:hideRailTip};
function startClock(){
  const t=document.getElementById('clockTime'), d=document.getElementById('clockDate');
  const tick=()=>{
    const now=new Date();
    if(t) t.textContent=now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Africa/Kigali'});
    if(d) d.textContent=now.toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',month:'short',timeZone:'Africa/Kigali'})+' · Kigali';
    const fy=document.getElementById('fyChip'); if(fy) fy.textContent='FY '+U.fyLabel();
  };
  tick(); clearInterval(SH._clock); SH._clock=setInterval(tick,1000);
}
/* 'auto' resolves against the operating system, light unless the device actually
   asks for dark. The synchronous theme-bootstrap script applies the same rule before
   CSS paints, so the console and opening splash do not flash dark on a light device. */
function resolvedTheme(){
  const t=S.settings().theme;
  if(t==='ink'||t==='porcelain') return t;
  try{ return window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'ink':'porcelain'; }
  catch(e){ return 'porcelain'; }
}
let systemThemeMedia=null;
function watchSystemTheme(){
  if(systemThemeMedia||!window.matchMedia) return;
  try{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const changed=()=>{ if((S.settings().theme||'auto')==='auto') applyTheme(); };
    if(media.addEventListener) media.addEventListener('change',changed);
    else if(media.addListener) media.addListener(changed);
    systemThemeMedia={media,changed};
  }catch(e){}
}
function applyTheme(){
  const preference=S.settings().theme||'auto';
  const theme=resolvedTheme();
  try{ if(['auto','ink','porcelain'].includes(preference)) window.localStorage.setItem('labSystems.theme.v1',preference); }catch(e){}
  watchSystemTheme();
  document.documentElement.setAttribute('data-theme',theme);
  U.$$('[data-theme-label]').forEach(e=>e.textContent=theme==='ink'?'Ink':'Porcelain');
  U.$$('[data-theme-icon]').forEach(e=>e.innerHTML=U.ic(theme==='ink'?'moon':'sun',15));
  U.$$('[data-theme-label]').forEach(e=>e.textContent=(S.settings().theme==='auto'?'Auto · ':'')+(theme==='ink'?'Ink':'Porcelain'));
  /* Both theme-color hints follow the resolved application theme. The bootstrap
     script sets the matching system color before first paint; explicit choices update
     the browser chrome here as well. */
  U.$$('meta[name="theme-color"]').forEach(m=>{
    m.content=theme==='ink'?'#0B101C':'#FAFAF9';
  });
}
SH.applyTheme=applyTheme;
SH.resolvedTheme=resolvedTheme;
function applyDensity(){
  const d=S.settings().density||'comfortable';
  document.documentElement.setAttribute('data-density',d);
  U.$$('[data-density-label]').forEach(e=>e.textContent=d==='compact'?'Compact':'Comfortable');
}
SH.toggleTheme=function(){
  const cur=resolvedTheme();
  S.settings().theme = cur==='ink'?'porcelain':'ink';
  S.db().meta.themeChosen=true;
  S.save(); applyTheme(); UI.toast('Theme: '+(resolvedTheme()==='ink'?'Ink':'Porcelain'),{type:'info'});
};
SH.toggleDensity=function(){
  S.settings().density = S.settings().density==='compact'?'comfortable':'compact';
  S.save(); applyDensity(); UI.toast('Density: '+(S.settings().density==='compact'?'Compact — more rows per screen':'Comfortable'),{type:'info'});
};

/* ——— Router ——————————————————————————— */
/* ——— Patience, measured in time the tab was actually awake ————————————
   This used to be a plain 25-second timer from the moment a route began, and when it
   expired the panel was replaced by "This panel could not render". That measured the
   wall clock, not the work: a laptop that was shut, a tab Chrome froze to save memory,
   a phone that came back from the lock screen, or a backgrounded tab that was not
   drawing anything all made the clock run out while the module had done nothing wrong —
   and the one thing the user could see was an error card over a screen that had, in
   fact, rendered. So the clock now counts only seconds in which the page was visible
   and ticking; a gap longer than a few seconds means the machine slept or the tab was
   frozen and is forgiven rather than blamed. When the budget really does run out the
   screen is not destroyed — a notice appears above it, the skeleton keeps waiting, and
   the moment the module arrives the notice removes itself. */
const RENDER_BUDGET=25000, GUARD_TICK=1000, WAKE_GAP=4000, COUNT_CAP=2000;
let guardTimer=null;
function guardHost(){
  let el=document.getElementById('routeGuard');
  if(el) return el;
  el=document.createElement('div');
  el.id='routeGuard'; el.className='route-guard'; el.setAttribute('role','status');
  el.setAttribute('aria-live','polite');
  (document.getElementById('content')||document.body).appendChild(el);
  return el;
}
function endGuard(t){
  if(t&&t.done) return;
  // A stale route must not cancel the current route's guard.
  if(t && SH._guard!==t){ t.done=true; return; }
  if(t) t.done=true;
  if(guardTimer){ clearInterval(guardTimer); guardTimer=null; }
  const el=document.getElementById('routeGuard'); if(el) el.remove();
  if(SH._guard===t) SH._guard=null;
}
function guardNotice(t){
  const el=guardHost();
  const secs=Math.round(t.visibleMs/1000);
  const hidden=Math.round(t.hiddenMs/1000);
  el.innerHTML='<div class="rg-ic">'+U.ic('hourglass',16)+'</div>'
    +'<div class="rg-main"><div class="rg-title">Still drawing '+U.esc(ROUTES[t.id]?ROUTES[t.id].title:t.id)+'</div>'
    +'<div class="rg-sub">Nothing is lost — the register is on this device and no record is half-written. '
    +'A screen that has not appeared after '+secs+' seconds is nearly always waiting on something outside the app: '
    +(hidden>3?'this tab was in the background or the machine was asleep for about '+hidden+' seconds of that, so the screen was never being drawn. ':'')
    +'a frozen tab, a sleeping computer, or a connection that dropped while the screen\'s own file was downloading.</div>'
    +'<div class="rg-act"><button class="btn xs" data-rg-wait>Keep waiting</button>'
    +'<button class="btn xs" data-rg-reload>'+U.ic('refresh-cw',12)+'Reload</button>'
    +'<button class="btn xs" data-rg-home>'+U.ic('layout-dashboard',12)+'Command Center</button>'
    +'<button class="btn xs" data-rg-diag>'+U.ic('copy',12)+'Copy diagnostics</button></div></div>';
  const q=s=>el.querySelector(s);
  if(q('[data-rg-wait]')) q('[data-rg-wait]').onclick=()=>{ el.remove(); };
  if(q('[data-rg-reload]')) q('[data-rg-reload]').onclick=()=>location.reload();
  if(q('[data-rg-home]')) q('[data-rg-home]').onclick=()=>{ endGuard(t); SH.go('dash'); };
  if(q('[data-rg-diag]')) q('[data-rg-diag]').onclick=async()=>{
    const ok=await U.copy('Lab Systems v'+APP_VERSION+'\nroute: '+t.id
      +'\nvisible: '+secs+'s · hidden/asleep: '+hidden+'s · module load: '+(t.loadMs==null?'pending':t.loadMs+'ms')
      +'\nUA: '+navigator.userAgent+'\ntime: '+new Date().toISOString());
    UI.toast(ok?'Diagnostics copied to clipboard':'Copy failed',{type:ok?'ok':'err'});
  };
}
function beginGuard(id,page){
  endGuard(SH._guard);
  const t={id,page,visibleMs:0,hiddenMs:0,loadMs:null,fired:false,done:false,
    last:Date.now(),started:Date.now()};
  SH._guard=t;
  const step=()=>{
    if(t.done) return;
    const now=Date.now();
    const gap=now-t.last;
    t.last=now;
    if(document.hidden){ t.hiddenMs+=Math.max(0,gap); return; }
    /* A gap far longer than the tick means the timer did not run for that long: the
       machine slept or the tab was frozen. Time that never happened is not spent. */
    if(gap>WAKE_GAP){ t.hiddenMs+=gap; return; }
    t.visibleMs+=Math.min(gap,COUNT_CAP);
    /* Fires while this route is still the current one and its module has not returned —
       whether it is still fetching, or drawing, or waiting on something that never came. */
    if(t.visibleMs>=RENDER_BUDGET && !t.fired && !t.done && page.dataset.route===id){
      t.fired=true;
      guardNotice(t);
    }
  };
  t.tick=step;
  guardTimer=setInterval(step,GUARD_TICK);
  return t;
}
/* A hidden tab is not a slow screen: when it comes back, the clock restarts from now,
   so the minutes spent in the background are never charged to the module. */
document.addEventListener('visibilitychange',()=>{
  const t=SH._guard;
  if(!t||t.done) return;
  t.last=Date.now();
});
SH._patience=()=>(SH._guard?{visibleMs:SH._guard.visibleMs,hiddenMs:SH._guard.hiddenMs,fired:SH._guard.fired,id:SH._guard.id}:null);

let screenRefreshPending=false,screenRefreshHash=null;
function editableForRefresh(el){
  if(!el) return false;
  const tag=(el.tagName||'').toLowerCase();
  return tag==='input'||tag==='textarea'||tag==='select'||el.isContentEditable;
}
function deferScreenRefresh(){
  if(screenRefreshPending) return;
  screenRefreshPending=true;
  try{ screenRefreshHash=location.hash; }catch(e){ screenRefreshHash=null; }
}
function clearScreenRefresh(){ screenRefreshPending=false; screenRefreshHash=null; }
function flushScreenRefresh(){
  if(!screenRefreshPending||document.body.classList.contains('modal-open')||editableForRefresh(document.activeElement)) return;
  try{ if(screenRefreshHash!==null&&location.hash!==screenRefreshHash){ clearScreenRefresh(); return; } }catch(e){}
  clearScreenRefresh();
  SH.route({keepScroll:true});
}
document.addEventListener('focusout',()=>{
  if(screenRefreshPending) setTimeout(flushScreenRefresh,60);
},true);
document.addEventListener('ls:layerchange',()=>{
  if(screenRefreshPending&&!document.body.classList.contains('modal-open')) setTimeout(flushScreenRefresh,180);
});

SH.route=async function(opts){
  clearScreenRefresh();
  const sequence=++routeSequence;
  endGuard(SH._guard);
  const {id,params}=parse();
  const r=ROUTES[id];
  const changed=SH._lastId && SH._lastId!==id;
  SH._lastId=id;
  if(changed){ try{ LS.ui.closeAll(); }catch(e){} }
  activeNav(id);
  const crumb=document.getElementById('crumbGroup'), title=document.getElementById('pageTitle');
  if(crumb) crumb.textContent=sectionTitle(r.section)||r.group;
  if(title) title.textContent=r.title;
  document.title=r.title+' · Lab Systems — Ruli District Hospital';
  const page=document.getElementById('page');
  if(!page) return;
  page.dataset.route=id;
  /* The shared-shell queue chip is redundant on the Command Center, which has its
     own detailed sync status and retry action. Refresh it after the route is known so
     it returns immediately when the user leaves the dashboard. */
  try{ paintSyncChip(); }catch(e){}
  // permission gate
  if(r.permission && !LS.auth.can(r.permission)){
    const visitor=!!(LS.auth.isVisitor&&LS.auth.isVisitor()), user=LS.auth.user;
    const body=visitor?'This area is not open to the visitor view. Sign in with your own account to open '+r.title+'.'
      :user?'Your role ('+user.role+') does not have access to '+r.title+'. The Lab Manager can grant access in Security Center.'
      :'Your server-backed sign-in is no longer active. Sign in again to continue; local records and queued changes remain on this device.';
    const action=visitor?'<button class="btn" data-go="dash">'+U.ic('arrow-left',15)+' Back to Command Center</button><button class="btn primary" data-visitor-signin>'+U.ic('key-round',15)+' Sign in</button>'
      :user?'<button class="btn" data-go="dash">'+U.ic('arrow-left',15)+' Back to Command Center</button>'
      :'<button class="btn primary" data-session-signin>'+U.ic('key-round',15)+' Sign in again</button>';
    page.innerHTML='<div class="page"><div class="card pad" style="max-width:560px;margin:6vh auto">'+UI.empty({art:'lock',title:user||visitor?'Restricted module':'Sign-in required',body,action})+'</div></div>';
    const g=page.querySelector('[data-go]'); if(g) g.onclick=()=>SH.go('dash');
    const vs=page.querySelector('[data-visitor-signin]'); if(vs) vs.onclick=()=>{ if(LS.landing) LS.landing.signIn(); };
    const ss=page.querySelector('[data-session-signin]'); if(ss) ss.onclick=()=>{ if(LS.landing) LS.landing.signIn(); };
    return;
  }
  // A navigation always closes any open drawer or modal. Leaving a layer open
  // used to keep the body scroll-locked, which is what made scrolling feel broken.
  try{ UI.closeAll(); }catch(e){}
  page.innerHTML='<div class="page">'+UI.skel(3,'kpi')+'<div style="height:16px"></div>'+UI.skel(1,'table')+'</div>';
  const guard=beginGuard(id,page);
  if(document.body.classList.contains('rail-open')) document.body.classList.remove('rail-open');
  document.querySelector('.app')?.classList.remove('rail-open');
  try{
    const tLoad=Date.now();
    /* Nothing is fetched *before* the screen's own file any more. 6.9.109 made thirteen
       screens wait for the 91 KB export engine first; when that request hung, the screen
       showed an empty skeleton for ever, and on a slow link it turned one download into
       two in a row. The engine ships with the shell again, so this is simply the module. */
    await loadModule(id);
    guard.loadMs=Date.now()-tLoad;
    /* A navigation that started while this one was still fetching owns the screen now:
       writing here would paint the old screen over the new one. */
    if(sequence!==routeSequence){ endGuard(guard); return; }
    const mod=LS.modules[id];
    if(!mod||!mod.render) throw new Error('Module not registered');
    page.innerHTML='<div class="page" id="pageInner"></div>';
    const root=page.querySelector('#pageInner');
    const tRender=Date.now();
    await mod.render(root, params);
    if(sequence!==routeSequence){ endGuard(guard); return; }
    guard.renderMs=Date.now()-tRender;
    endGuard(guard);
    SH.timings[id]={loadMs:guard.loadMs, renderMs:guard.renderMs, at:new Date().toISOString()};
    UI.animateCounts(root); UI.observeReveals(root);
    /* tables size to their content, everywhere, on every route */
    try{ U.fitTables(root); setTimeout(()=>U.fitTables(root),240); }catch(e){}
    wireChartExports(root);
    wireCardExports(root);
    /* Charts drawn after the first paint (trends, dashboard plots, tab switches)
       still get their export buttons without the module having to ask. */
    watchCharts(root);
    // scroll restore / top
    if(!opts||!opts.keepScroll) window.scrollTo({top:0,behavior:U.reduced()?'auto':'smooth'});
  }catch(err){
    endGuard(guard);
    if(sequence!==routeSequence) return;
    console.error('Route error',id,err);
    SH.fail(err,id,page);
  }
  updateBadges();
  try{ localStorage.setItem('labSystems.lastTab.v1',id); }catch(e){}
  rememberRoute(id); // Persist route IDs only; never persist a palette query or record value.
  if(window.innerWidth>980) document.getElementById('content')?.focus({preventScroll:true});
};
SH.go=function(id,params){
  const q=params?('?'+Object.keys(params).map(k=>k+'='+encodeURIComponent(params[k])).join('&')):'';
  const target='#/'+id+q;
  if(location.hash===target) SH.route(); else location.hash=target;
};
SH.refresh=function(){
  if(document.body.classList.contains('modal-open')||editableForRefresh(document.activeElement)){ deferScreenRefresh(); return; }
  clearScreenRefresh();
  SH.route({keepScroll:true});
};
/* What each screen cost the last time it was drawn. Cheap to keep, and the only honest
   way to answer "is it slow, or did the tab stop?" after the fact. */
SH.timings={};
SH.fail=function(err,id,host){
  const box=host||document.getElementById('page');
  if(!box) return;
  const tm=SH.timings[id];
  const pat=SH._patience();
  const diag='Lab Systems v'+APP_VERSION+'\nroute: '+id
    +'\nUA: '+navigator.userAgent+'\ntime: '+new Date().toISOString()
    +(tm?'\nlast draw: '+tm.loadMs+'ms to load · '+tm.renderMs+'ms to render':'')
    +(pat?'\npatience: '+Math.round(pat.visibleMs/1000)+'s visible · '+Math.round(pat.hiddenMs/1000)+'s hidden':'')
    +'\nerror: '+(err&&err.stack||err&&err.message||err);
  box.innerHTML='<div class="page"><div class="card pad" style="max-width:620px;margin:5vh auto">'
   +'<div class="row" style="gap:12px;margin-bottom:10px"><div class="kpi-ic" style="width:36px;height:36px;color:var(--crit);background:var(--crit-soft);border-color:var(--crit-border)">'+U.ic('alert-triangle',18)+'</div>'
   +'<div><div class="serif" style="font-size:1.2rem;color:var(--text-strong)">This panel could not render</div><div class="xs faint">Your data is safe — nothing was written.</div></div></div>'
   +'<p class="small" style="line-height:1.6;margin-bottom:10px;color:var(--text)">'+U.esc((err&&err.message)||'The screen stopped before it finished drawing.')+'</p>'
   +'<p class="small muted" style="line-height:1.6;margin-bottom:14px">Everything you recorded is saved. Retry the panel, or continue to the Command Center — and if it repeats, copy the diagnostics for the lab systems administrator.</p>'
   +'<div class="row wrap"><button class="btn primary" data-retry>'+U.ic('refresh-cw',15)+' Retry</button>'
   +'<button class="btn" data-home>'+U.ic('layout-dashboard',15)+' Command Center</button>'
   +'<button class="btn" data-diag>'+U.ic('copy',15)+' Copy diagnostics</button></div></div></div>';
  const q=s=>box.querySelector(s);
  /* Retry must re-fetch the screen's file: a module that failed to execute stays
     "loaded" in memory and would fail again in exactly the same way. */
  if(q('[data-retry]')) q('[data-retry]').onclick=()=>{ reloadModule(id); SH.route(); };
  if(q('[data-home]')) q('[data-home]').onclick=()=>SH.go('dash');
  if(q('[data-diag]')) q('[data-diag]').onclick=async()=>{ const ok=await U.copy(diag); UI.toast(ok?'Diagnostics copied to clipboard':'Copy failed',{type:ok?'ok':'err'}); };
};

/* Every chart carries a PNG / SVG export. PNG renders at 3× for sharing on a
   phone screen; SVG stays vector for print. */
function wireChartExports(root){
  /* Every card owns the download control now (see wireCardExports), so a chart
     sitting inside a card does not also get its own pair of buttons. Charts that
     live outside a card — a bare plot dropped into a page — still get them here. */
  U.$$('.chart-wrap, [data-chart], .pbf-strip, .pbf-heat, .score-ring',root).forEach(w=>{
    if(w.closest('.card')) return;
    if(w.closest('.chart-export')) return;
    if(w.querySelector('.chart-export')) return;
    if(w.classList.contains('score-ring') && w.parentElement.querySelector('.chart-export')) return;
    if(!w.querySelector('svg') && !w.__chartCfg && !w.getAttribute('data-chart')) return;
    const bar=document.createElement('div');
    bar.className='chart-export';
    const name=(w.closest('.card')&&w.closest('.card').querySelector('.card-title')?w.closest('.card').querySelector('.card-title').textContent.trim():'')||w.getAttribute('data-chart')||'chart';
    bar.innerHTML='<button type="button" data-export-png title="Download PNG (HD · 3×)">PNG</button><button type="button" data-export-svg title="Download SVG (vector)">SVG</button>';
    w.appendChild(bar);
    bar.querySelector('[data-export-png]').onclick=async(e)=>{
      e.stopPropagation();
      const ok=await U.exportChartPNG(w,{name:name});
      UI.toast(ok?'Chart saved as PNG · 3× resolution':'PNG export is not available in this browser',{type:ok?'ok':'warn'});
    };
    bar.querySelector('[data-export-svg]').onclick=(e)=>{
      e.stopPropagation();
      const ok=U.exportChartSVG(w,{name:name});
      UI.toast(ok?'Chart saved as SVG · vector':'Nothing to export here',{type:ok?'ok':'warn'});
    };
  });
}
/* Every card carries one download control, whatever it holds: a chart becomes a
   PNG or a vector SVG, a table becomes CSV (and also PNG/SVG when a chart sits
   beside it). That is what makes "every chart has a download" true by
   construction rather than by remembering to wire each one. */
const CE_CHARTS='.chart-wrap, [data-chart], .pbf-strip, .pbf-heat, .score-ring, svg.chart-svg, .chart-svg, svg.spark';
function cardHost(card){
  const chart=card.querySelector(CE_CHARTS);
  if(chart) return chart;
  const table=card.querySelector('table');
  if(table) return table;                       /* a table exports as an image too */
  return card.querySelector('.card-body')||card;
}
function cardRows(card){
  const table=card.querySelector('table');
  if(!table) return null;
  const rows=[];
  U.$$('tr',table).forEach(tr=>{
    const cells=U.$$('th,td',tr).map(td=>td.textContent.replace(/\s+/g,' ').trim());
    if(cells.length) rows.push(cells);
  });
  return rows.length?rows:null;
}
function slug(t){ return String(t||'card').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'card'; }
function closeMenus(except){
  U.$$('.ce-menu.on').forEach(m=>{ if(m!==except) m.classList.remove('on'); });
}
function wireCardExports(root){
  const scope=root||document.getElementById('page')||document;
  U.$$('.card',scope).forEach(card=>{
    /* A card that repaints its own body keeps its identity, so the presence of the
       control is the test — not a flag, which would survive the repaint and leave
       the card without buttons. */
    if(card.querySelector('.ce')) return;
    const hasChart=!!card.querySelector(CE_CHARTS);
    const rows=cardRows(card);
    if(!hasChart && !rows) return;
    const title=card.querySelector('.card-title')?card.querySelector('.card-title').textContent.trim():'';
    let tools=card.querySelector('.card-head .card-tool') || card.querySelector('.toolbar');
    if(!tools){
      const head=card.querySelector('.card-head');
      if(head){ tools=document.createElement('div'); tools.className='card-tool'; head.appendChild(tools); }
    }
    const wrap=document.createElement('div'); wrap.className='ce';
    if(!tools) wrap.classList.add('ce-float');
    const compact=!title && !tools;
    if(compact) wrap.classList.add('ce-compact');
    wrap.innerHTML='<button type="button" class="ce-btn" title="Download this card" aria-label="Export this card">'
      +U.ic('download',12)+(compact?'':'<span>Export</span>'+U.ic('chevron-down',10))+'</button>'
      +'<div class="ce-menu" role="menu">'
      /* A chart exports as an image; a table exports as an image *and* as data. */
      +'<button type="button" data-ce="png">'+U.ic('image',12)+'PNG image<span class="k">3×</span></button>'
      +'<button type="button" data-ce="svg">'+U.ic('pen-tool',12)+'SVG vector</button>'
      +(rows?'<button type="button" data-ce="csv">'+U.ic('table',12)+'CSV table<span class="k">'+Math.max(0,rows.length-1)+' rows</span></button>':'')
      +'</div>';
    if(tools) tools.appendChild(wrap); else card.appendChild(wrap);
    const btn=wrap.querySelector('.ce-btn'), menu=wrap.querySelector('.ce-menu');
    btn.onclick=e=>{
      e.stopPropagation();
      const open=menu.classList.contains('on');
      closeMenus();
      if(!open) menu.classList.add('on');
    };
    const host=cardHost(card), name=title||'card';
    const png=menu.querySelector('[data-ce="png"]');
    if(png) png.onclick=async(e)=>{ e.stopPropagation(); menu.classList.remove('on');
      const ok=await U.exportChartPNG(host,{name:name,scale:3});
      UI.toast(ok?'Saved as PNG · 3× resolution':'This card could not be rendered as an image',{type:ok?'ok':'warn'});
    };
    const svg=menu.querySelector('[data-ce="svg"]');
    if(svg) svg.onclick=(e)=>{ e.stopPropagation(); menu.classList.remove('on');
      const ok=U.exportChartSVG(host,{name:name});
      UI.toast(ok?'Saved as SVG · vector':'This card could not be exported as a vector',{type:ok?'ok':'warn'});
    };
    const csv=menu.querySelector('[data-ce="csv"]');
    if(csv) csv.onclick=(e)=>{ e.stopPropagation(); menu.classList.remove('on');
      const data=cardRows(card);
      if(!data) return UI.toast('No table in this card',{type:'warn'});
      U.exportCSV(slug(name)+'-'+U.todayISO(),data,{title:name,actor:(LS.auth.user&&LS.auth.user.name)||''});
      UI.toast('Table saved as CSV',{type:'ok'});
    };
  });
}
if(typeof document!=='undefined'){
  document.addEventListener('click',()=>closeMenus(),true);
}
let chartObserver=null, chartRaf=0;
function watchCharts(root){
  if(chartObserver) chartObserver.disconnect();
  if(typeof MutationObserver!=='function'||!root) return;
  chartObserver=new MutationObserver(()=>{
    if(chartRaf) return;
    chartRaf=requestAnimationFrame(()=>{ chartRaf=0;
      const page=document.getElementById('page')||root;
      try{ wireChartExports(page); }catch(e){}
      try{ wireCardExports(page); }catch(e){}
    });
  });
  chartObserver.observe(root,{childList:true,subtree:true});
}
SH.watchCharts=watchCharts;
SH.wireChartExports=wireChartExports;
SH.wireCardExports=wireCardExports;

/* ——— Command palette ——————————————————— */
let paletteOpen=false, paletteIdx=0, paletteItems=[];
function commandItems(){
  const items=[];
  recentRoutes().forEach(k=>{
    const r=ROUTES[k];
    items.push({group:'Recent destinations',label:r.title,meta:sectionTitle(r.section),icon:r.icon,aliases:r.aliases||'',run:()=>SH.go(k)});
  });
  Object.keys(ROUTES).forEach(k=>{
    const r=ROUTES[k]; if(r.permission&&!LS.auth.can(r.permission)) return;
    items.push({group:'Modules',label:r.title,meta:sectionTitle(r.section)||r.group,aliases:[r.aliases||'',r.sub||''].join(' '),icon:r.icon,run:()=>SH.go(k)});
  });
  if(LS.auth.can('edit')){
    items.push({group:'Actions',label:'Register a new sample',meta:'N',icon:'flask-conical',run:()=>{ SH.go('samples'); setTimeout(()=>document.dispatchEvent(new CustomEvent('ls:new-sample')),400); }});
  }
  if(LS.auth.can('export')){
    items.push({group:'Actions',label:'Export register JSON',meta:'Unencrypted · register only',icon:'database',run:async()=>{
      const ok=await UI.confirm({title:'Export register JSON?',
        body:'<p class="small">This is an unencrypted JSON export of the register stored by Lab Systems on this device. It excludes the separately stored private names and separate device records; those are not included in this file. Store the file securely. Exporting does not change or sync the register.</p>',
        confirm:'Download JSON'});
      if(!ok) return;
      U.download('lab-systems-register-'+U.todayISO()+'.json',S.exportJSON(),'application/json');
      UI.toast('Register JSON exported',{type:'ok'});
    }});
  }
  items.push({group:'Actions',label:(S.settings().theme==='ink'?'Switch to Porcelain (light)':'Switch to Ink (dark)'),meta:'T',icon:'sun',run:SH.toggleTheme});
  items.push({group:'Actions',label:'Toggle density (Comfortable / Compact)',meta:'[',icon:'rows-3',run:SH.toggleDensity});
  items.push({group:'Actions',label:'Notification center',meta:'',icon:'bell',run:()=>openNotifs()});
  items.push({group:'Actions',label:'Keyboard shortcuts',meta:'?',icon:'keyboard',run:()=>SH.shortcuts()});
  if(LS.auth.can('settings')){
    if(LS.sync&&LS.sync.configured&&LS.sync.configured()) items.push({group:'Actions',label:'Sync the shared register now',meta:'',icon:'refresh-cw',run:async()=>{
      const res=await LS.sync.sync();
      UI.toast(res.ok?'Sync complete · '+res.action:(res.reason||'Sync did not finish'),{type:res.ok?'ok':'warn',duration:6000});
    }});
    items.push({group:'Actions',label:'What changed in v'+APP_VERSION,meta:'',icon:'sparkles',run:()=>{ UI.closeAll(); SH.releaseNotes(); }});
    items.push({group:'Actions',label:'Install Lab Systems on this device',meta:'',icon:'download',run:()=>SH.install()});
  }
  items.push({group:'Actions',label:LS.auth.isVisitor()?'Leave visitor view':'Sign out',meta:'',icon:'log-out',run:()=>SH.logout()});
  /* Search contains only route and action metadata. Records remain searchable only
     inside their existing module; the typed query is held in memory and never saved. */
  return items;
}
SH._commandItems=commandItems;
function openPalette(){
  if(paletteOpen) return;
  paletteOpen=true;
  const returnFocus=document.activeElement;
  const all=commandItems();
  const wrap=U.el('<div class="palette-scrim"><div class="palette" role="dialog" aria-modal="true" aria-label="Module and action search"><div class="palette-input">'+U.ic('search',18)+'<input id="palInput" type="search" role="combobox" aria-controls="palList" aria-expanded="true" aria-autocomplete="list" placeholder="Search modules and actions…" autocomplete="off" autocapitalize="none" spellcheck="false"><span class="kbd">ESC</span></div><div class="palette-list" id="palList" role="listbox" aria-label="Navigation and action results"></div><div class="palette-foot"><span class="k"><span class="kbd">↑</span><span class="kbd">↓</span> navigate</span><span class="k"><span class="kbd">↵</span> open</span><span class="k"><span class="kbd">⌘K</span> close</span><span style="margin-left:auto">Modules &amp; actions only · record searches stay in their modules</span></div></div></div>');
  document.body.appendChild(wrap);
  const input=wrap.querySelector('#palInput'), list=wrap.querySelector('#palList');
  const close=()=>{
    if(!paletteOpen) return;
    paletteOpen=false; wrap.remove();
    if(SH._closePalette===close) SH._closePalette=null;
    if(returnFocus&&returnFocus.isConnected&&typeof returnFocus.focus==='function')
      returnFocus.focus({preventScroll:true});
  };
  const render=(q)=>{
    q=(q||'').toLowerCase().trim();
    const filtered=all.filter(i=>!q|| (i.label+' '+i.group+' '+(i.meta||'')+' '+(i.aliases||'')).toLowerCase().indexOf(q)>=0).slice(0,40);
    paletteItems=filtered; paletteIdx=0;
    const groups=U.groupBy(filtered,i=>i.group);
    if(!filtered.length){
      list.innerHTML='<div class="empty" style="padding:26px">'+UI.illus('search')+'<p class="xs muted">No module or action matches “'+U.esc(q)+'”. Search records inside their authorized module.</p></div>';
      input.removeAttribute('aria-activedescendant'); return;
    }
    list.innerHTML=Object.keys(groups).map(g=>'<div class="palette-group">'+U.esc(g)+'</div>'+groups[g].map(i=>{
      const idx=filtered.indexOf(i);
      return '<button id="pal-opt-'+idx+'" class="palette-item" role="option" aria-selected="false" tabindex="-1" data-pi="'+idx+'">'+U.ic(i.icon||'chevron-right',15,'pic')+'<span>'+U.esc(i.label)+'</span>'+(i.meta?'<span class="meta">'+U.esc(i.meta)+'</span>':'')+'</button>';
    }).join('')).join('');
    mark();
  };
  const mark=()=>{
    U.$$('.palette-item',list).forEach(b=>{
      const on=+b.dataset.pi===paletteIdx;
      b.classList.toggle('on',on); b.setAttribute('aria-selected',on?'true':'false');
    });
    const active=list.querySelector('#pal-opt-'+paletteIdx);
    if(active) input.setAttribute('aria-activedescendant',active.id); else input.removeAttribute('aria-activedescendant');
  };
  const run=(i)=>{ const it=paletteItems[i]; if(!it) return; close(); setTimeout(()=>it.run(),20); };
  input.addEventListener('input',()=>render(input.value));
  input.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'&&paletteItems.length){ e.preventDefault(); paletteIdx=Math.min(paletteItems.length-1,paletteIdx+1); mark(); U.$('.palette-item.on',list)?.scrollIntoView({block:'nearest'}); }
    else if(e.key==='ArrowUp'&&paletteItems.length){ e.preventDefault(); paletteIdx=Math.max(0,paletteIdx-1); mark(); U.$('.palette-item.on',list)?.scrollIntoView({block:'nearest'}); }
    else if(e.key==='Home'&&paletteItems.length){ e.preventDefault(); paletteIdx=0; mark(); }
    else if(e.key==='End'&&paletteItems.length){ e.preventDefault(); paletteIdx=paletteItems.length-1; mark(); }
    else if(e.key==='Enter'){ e.preventDefault(); run(paletteIdx); }
  });
  wrap.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();close();}
  });
  list.addEventListener('click',e=>{ const b=e.target.closest('[data-pi]'); if(b) run(+b.dataset.pi); });
  wrap.addEventListener('mousedown',e=>{ if(e.target===wrap) close(); });
  render('');
  setTimeout(()=>{if(paletteOpen&&input.isConnected)input.focus();},40);
  SH._closePalette=close;
}
function shortcutMeta(){
  return [['⌘K / Ctrl K','Open command palette'],['/','Focus search in current module'],['N','Register new sample'],['G then D','Go to Command Center'],['G then S','Go to Referred Samples'],['G then R','Go to Working Plan'],['G then Q','Go to EQA'],['T','Toggle Ink / Porcelain theme'],['[','Toggle density'],['?','This shortcuts sheet'],['Esc','Close drawer / palette']];
}
SH.releaseNotes=function(){
  const rows=[
    [APP_VERSION,'Weekly roster reliability','Apply reserve cover only to the exact Laboratory Manager role, correct the known legacy quality-manager flag, keep Biochemistry and Serology split from four core staff, and remember the selected week across revisits.','current'],
    ['6.9.291','Blood transfusion figures restored to staged reports','Keep Section VIII blood-group data through aggregate sanitization; show corrected immutable candidates first, with blood-group coverage, read-only previews and Admin source review before insert-only publication.','prev'],
    ['6.9.280','Training audiences & FIFO attendance','Add Lab Manager plus staff as a training audience; keep queue positions until a session is completed, and count completed mixed-group attendance.','prev'],
    ['6.9.270','Clearer weekly roster exports','Keep Swap allocations visible; identify red holiday columns by holiday name and date.','prev'],
    ['6.9.269','Whole-set, multi-day swaps','Exchange every service allocation between two staff on selected weekdays; Auto-allocate rules are unchanged.','prev'],
    ['6.9.268','Staff allocation editing','Contextual staff swaps and a premium name-and-shift picker with concise Day and Night labels.','prev'],
    ['6.9.267','Weekly roster editing','Responsive service assignments, attributed admin overrides and direct station swaps; automatic allocation rules are unchanged.','prev'],
    ['6.9.266','Blood Transfusion & training rotation','Completeness-aware blood-bank reconciliation and reporting, with evidence-based training KPIs and a FIFO queue ordered by waiting time.','prev'],
    ['6.1','Register depth','12-month throughput, weekly service roster, editable sample/equipment records, past maintenance, EQA round entry, question-level PBF visits and custom training expenses.','prev'],
    ['6.0','Flagship console','New shell, 15 modules, Ink/Porcelain themes, command palette, Kigali clock, security center, design system and this roadmap.','prev'],
    ['5.3','Register depth','Referred-sample manifest printing, stock lot drill-down, leave Gantt, PBF draft scores.','prev'],
    ['5.0','Quality layer','ISO 15189 checklist, SOP register, incident log, EQA z-scores with traffic lights.','prev'],
    ['4.0','Foundation','Offline-first register, staff roster generator, revenue tracker, PWA install.','prev']
  ];
  UI.modal({title:'What changed',sub:'Lab Systems release notes · Ruli District Hospital laboratory',width:'min(620px,100%)',
    body:'<div class="custody">'+rows.map(([v,t,d,s])=>
      '<div class="custody-item'+(s==='current'?'':' pending')+'"><span class="custody-dot"></span><div class="custody-body">'
      +'<div class="custody-title"><span class="mono" style="color:var(--gold-bright)">v'+v+'</span> · '+U.esc(t)+'</div>'
      +'<div class="custody-meta">'+U.esc(d)+'</div></div></div>').join('')+'</div>'
      +'<div class="hint" style="margin-top:12px">Every release keeps the same local register — no migration step is ever required by the user.</div>',
    foot:'<button class="btn" data-close>Close</button><button class="btn primary" data-release-roadmap>'+UI.ic('rocket',15)+' Open roadmap</button>',
    onMount:(el,close)=>{ const b=el.querySelector('[data-release-roadmap]'); if(b) b.onclick=()=>{ close(); setTimeout(()=>SH.go('roadmap'),180); }; }});
};
SH.shortcuts=function(){
  UI.modal({title:'Keyboard shortcuts',sub:'Built for the bench — one hand, no mouse.',width:'min(560px,100%)',
    body:'<div class="stack">'+shortcutMeta().map(([k,v])=>'<div class="row between" style="padding:7px 0;border-bottom:1px solid var(--border)"><span class="small">'+U.esc(v)+'</span><span class="row gap-sm">'+k.split(' then ').map(x=>'<span class="kbd" style="height:20px;min-width:22px">'+U.esc(x)+'</span>').join('<span class="faint xs">then</span>')+'</span></div>').join('')+'</div>',
    foot:'<button class="btn primary" data-close>Got it</button>'});
};

/* ——— Notifications ——————————————————— */
function openNotifs(){
  const items=S.notifications();
  const body='<div class="row between" style="margin-bottom:10px"><span class="xs faint">'+items.length+' live signals · grouped &amp; actionable</span><button class="btn xs" data-readall>Mark all read</button></div>'
   + (items.length?'<div>'+items.map(n=>'<div class="notif '+(n.read?'read':'')+'">'+(n.read?'<div class="nun"></div>':'<div class="nun"></div>')
      +'<div class="nb"><div class="nt">'+U.esc(n.title)+'</div><div class="nm2">'+U.esc(n.detail)+' · '+U.relTime(n.ts)+'</div>'
      +'<div style="margin-top:5px"><button class="btn xs" data-nhref="'+U.esc(n.href)+'" data-nid="'+U.esc(n.id)+'">Open '+U.ic('arrow-right',12)+'</button></div></div></div>').join('')+'</div>'
     :UI.empty({art:'award',title:'Inbox zero',body:'No outstanding operational signals. New alerts arrive here first.'}));
  const d=UI.drawer({title:'Notification center',eyebrow:'Signal desk',wide:false,body:body,foot:'<button class="btn" data-close>Close</button>'});
  d.panel.querySelector('[data-readall]')?.addEventListener('click',()=>{ S.markNotifsRead(S.notifications().map(n=>n.id)); U.$$('.notif',d.panel).forEach(x=>x.classList.add('read')); UI.toast('All notifications marked read',{type:'ok'}); });
  d.panel.addEventListener('click',e=>{ const b=e.target.closest('[data-nhref]'); if(!b) return; S.markNotifsRead([b.dataset.nid]); location.hash=b.dataset.nhref; UI.closeAll(); });
}

/* ——— User menu ——————————————— */
function openUserMenu(){
  const u=LS.auth.user;
  const adminLinks=[['security','Security Center','Sessions, 2FA & audit','security'],
                    ['staff','Staff & Settings','Branding, data & backups','staff'],
                    ['design','Design System','Tokens & motion spec','settings'],
                    ['roadmap','Premium Roadmap','The 100 upgrades','settings']]
    .filter(([r,t,sb,p])=>LS.auth.can(p));
  const body='<div class="row" style="gap:12px;padding-bottom:14px;border-bottom:1px solid var(--border)">'+U.avatar(u.name,'lg')
    +'<div class="grow"><div class="strong" style="font-size:14px">'+U.esc(u.name)+'</div><div class="xs faint">'+U.esc(u.title)+'</div><div style="margin-top:4px">'+UI.roleBadge(u.role)+'</div></div></div>'
    +'<div class="stack" style="margin-top:10px">'
    +adminLinks.map(([r,t,s])=>'<button class="choice" data-go="'+r+'" style="justify-content:space-between"><span><span class="ct">'+t+'</span><span class="cs" style="display:block">'+s+'</span></span>'+U.ic('chevron-right',14)+'</button>').join('')
    +'</div>'
    +'<div class="row between" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><span class="xs faint">Appearance</span>'
    +'<div class="seg"><button data-theme-toggle class="on" style="display:flex;align-items:center;gap:5px"><span data-theme-icon>'+U.ic(S.settings().theme==='ink'?'moon':'sun',13)+'</span><span data-theme-label>'+(S.settings().theme==='ink'?'Ink':'Porcelain')+'</span></button></div></div>'
    +'<div class="row between" style="margin-top:8px"><span class="xs faint">Density</span><button class="btn xs" data-density-toggle><span data-density-label>'+((S.settings().density==='compact')?'Compact':'Comfortable')+'</span></button></div>'
    +'<div class="row between" style="margin-top:8px"><span class="xs faint">Language</span><select class="select" id="langSel" style="width:auto;height:30px;font-size:11.5px">'+LS.i18n.languages.map(l=>'<option value="'+l.code+'" '+(LS.i18n.lang===l.code?'selected':'')+'>'+l.native+'</option>').join('')+'</select></div>'
    +'<div class="row between" style="margin-top:8px"><span class="xs faint">Install app</span><button class="btn xs" data-install>'+U.ic('smartphone',13)+' Install</button></div>'
    +'<div class="row between" style="margin-top:8px"><span class="xs faint">Console build</span><span class="mono xs">v'+APP_VERSION+'</span></div>'
    +'<button class="btn xs wide" style="margin-top:10px" data-overview>'+U.ic('globe',13)+' Public overview page</button>'
    +'<button class="btn xs wide" style="margin-top:10px" data-force-refresh>'+UI.ic('refresh-cw',13)+' Force update — clear cache & reload</button>'
    +'<div class="hint" style="margin-top:6px">Use this if a fix does not appear: it clears the offline cache for the app shell, keeps every record on this device, and reloads the newest build.</div>';
  const d=UI.drawer({title:'Account',eyebrow:'Signed in',body:body,foot:'<button class="btn danger" data-logout>'+U.ic('log-out',15)+(LS.auth.isVisitor()?' Leave visitor view':' Sign out')+'</button><button class="btn" data-close>Close</button>'});
  d.panel.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{ UI.closeAll(); SH.go(b.dataset.go); });
  d.panel.querySelector('[data-theme-toggle]').onclick=e=>{ SH.toggleTheme(); const b=e.currentTarget; b.querySelector('[data-theme-icon]').innerHTML=U.ic(S.settings().theme==='ink'?'moon':'sun',13); b.querySelector('[data-theme-label]').textContent=S.settings().theme==='ink'?'Ink':'Porcelain'; };
  d.panel.querySelector('[data-density-toggle]').onclick=e=>{ SH.toggleDensity(); e.currentTarget.querySelector('[data-density-label]').textContent=S.settings().density==='compact'?'Compact':'Comfortable'; };
  d.panel.querySelector('#langSel').onchange=e=>{ LS.i18n.set(e.target.value); U.$$('#navItems .nav-item').forEach(b=>{ const k=b.dataset.tab; const lbl=b.querySelector('.lbl'); if(lbl) lbl.textContent=LS.i18n.t('nav.'+k,ROUTES[k].title); }); U.$$('.nav-group-label').forEach(el=>{ const g=el.dataset.i18n; if(g) el.textContent=LS.i18n.t(g); }); UI.toast('Language set to '+e.target.selectedOptions[0].text,{type:'ok'}); };
  const ov=d.panel.querySelector('[data-overview]');
  if(ov) ov.onclick=()=>{ UI.closeAll(); if(LS.landing) LS.landing.show(); };
  d.panel.querySelector('[data-install]').onclick=()=>SH.install();
  const fr=d.panel.querySelector('[data-force-refresh]');
  if(fr) fr.onclick=()=>SH.forceRefresh();
  d.panel.querySelector('[data-logout]').onclick=()=>{ UI.closeAll(); SH.logout(); };
}
/* Hard refresh: drop the app-shell cache, keep the register, reload from network. */
SH.forceRefresh=async function(){
  UI.toast('Clearing the offline cache…',{type:'info',duration:1600});
  try{
    if(window.caches){ const keys=await caches.keys(); await Promise.all(keys.map(k=>caches.delete(k))); }
    if(navigator.serviceWorker && navigator.serviceWorker.getRegistrations){
      const regs=await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r=>r.unregister()));
    }
  }catch(e){}
  /* Reload with a cache-busting query: GitHub Pages keeps index.html in the HTTP
     cache for ten minutes, which is exactly what made a new build look missing. */
  setTimeout(()=>{
    try{ const u=new URL(location.href); u.searchParams.set('v',String(Date.now())); location.replace(u.toString()); }
    catch(e){ location.reload(); }
  },700);
};
function watchLogoutResult(result){
  Promise.resolve(result).then(out=>{
    if(out&&out.ok===false)UI.toast('Signed out on this device, but the server could not confirm session revocation. Stay with this device and retry sign-out when the service is reachable.',{type:'warn',duration:10000});
  }).catch(()=>UI.toast('Signed out on this device, but server session revocation could not be confirmed.',{type:'warn',duration:10000}));
}
SH.logout=async function(){
  if(LS.auth.isVisitor&&LS.auth.isVisitor()){
    const result=LS.auth.logout();
    document.getElementById('app').hidden=true;
    if(LS.landing) LS.landing.show();
    watchLogoutResult(result);
    return;
  }
  const ok=await UI.confirm({title:'Sign out of Lab Systems?',body:'Your local register stays on this device. Unsaved screen state is cleared.',confirm:'Sign out',danger:true});
  if(!ok) return;
  const result=LS.auth.logout();
  document.getElementById('app').hidden=true;
  /* Signed out, the device returns to the sign-in page; the public overview is one
     tap away from it. (A visitor, above, returns to the overview instead.) */
  if(LS.landing) LS.landing.signIn();
  else { document.getElementById('auth').hidden=false; LS.auth.mount(afterAuth); }
  watchLogoutResult(result);
};

/* ——— Status bar ————————————————————— */
/* ——— The queue chip ————————————————————————————
   "I typed it on the phone and the computer knows nothing about it" has one honest
   answer only if the phone says what it still owes. This chip is that answer: nothing
   while everything is published, otherwise the number of changes waiting, or the reason
   the last attempt failed — and one press to send them now instead of waiting. */
function paintSyncChip(){
  const chip=document.getElementById('syncChip');
  if(!chip) return;
  const page=document.getElementById('page');
  if(page&&page.dataset.route==='dash'){
    chip.hidden=true; chip.classList.remove('on');
    return;
  }
  const SY=window.LS&&LS.sync;
  if(!SY||!SY.configured||!SY.configured()){ chip.hidden=true; chip.classList.remove('on'); return; }
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()){ chip.hidden=true; chip.classList.remove('on'); return; }
  let info=null;
  try{ info=SY.pendingInfo?SY.pendingInfo():null; }catch(e){}
  const badge=SY.badge?SY.badge():null;
  if(!info){ chip.hidden=true; chip.classList.remove('on'); return; }
  /* Shown while work is owed, while a sync runs, and while it has failed: a device that
     gave up must say so on the chip, with Retry now, instead of going quiet. */
  const failed=!!(badge&&badge.tone==='failed');
  if(!info.waiting&&!failed){ chip.hidden=true; chip.classList.remove('on'); return; }
  const txt=chip.querySelector('#syncChipText');
  chip.hidden=false; chip.classList.add('on');
  if(badge&&badge.tone==='failed'){
    const secL=()=>badge.lastSyncedAt?('Last synced '+U.relTime(badge.lastSyncedAt)+'.'):'Nothing has been exchanged with the shared copy from this device yet.';
    chip.classList.add('bad'); chip.classList.remove('ok'); chip.classList.remove('warn');
    if(txt) txt.textContent=badge.gaveUp?'Sync failed · Retry now':(badge.retryIn?('Sync failed · retrying in '+Math.max(1,Math.ceil(badge.retryIn/1000))+' s'):'Sync failed · retrying now');
    chip.title=(badge.cause||'The last sync attempt failed.')+'\n'+secL()+'\nPress to retry now.';
    return;
  }

  /* Three facts, kept apart on purpose:
       · what this device still owes        → the count
       · when this device last asked        → 'checked'
       · when the shared copy last changed  → 'the cloud's own date', with who wrote it
     Printing only the last *successful send* is what produced "Synced 30 Oct 2026" on a
     computer that had in fact been checking every two seconds for a week. */
  const sec=ms=>ms==null?'':(ms<60000?Math.max(1,Math.round(ms/1000))+' s ago'
    :(ms<3600000?Math.round(ms/60000)+' m ago':U.relTime(new Date(Date.now()-ms).toISOString())));
  const shared=SY.sharedAge?SY.sharedAge():{known:false};
  const sharedWho=shared.known?(shared.mine?'by this device':(shared.by?'by '+shared.by:'by another device')):'';
  const sharedLine=shared.known?('The shared copy was last changed '+U.relTime(shared.at)+' '+sharedWho+'.'):'The shared copy holds nothing yet.';
  const checkedLine=info.checkedAgo==null?'This device has not checked the shared copy yet.':('This device checked '+sec(info.checkedAgo)+'.');
  const staleCheck=info.checkedAgo==null||info.checkedAgo>180000;
  const staleShared=shared.known&&shared.days>3;

  let tone='ok', say='', tip='';
  if(info.waiting){
    const n=info.count;
    if(info.lastError){ tone='bad';
      say=n+' waiting · '+(info.retryIn>0?'retrying in '+Math.max(1,Math.ceil(info.retryIn/1000))+' s':(info.running?'retrying now…':(!info.live?'auto-retry off':'retry due')));
      tip='The last sync attempt failed: '+info.lastError+'.\n'
        +'The '+n+' change'+(n===1?' is':'s are')+' safe on this device and will go by itself when the shared copy accepts them.\nPress to try now.';
    } else {
      tone='warn';
      say=n+' waiting · '+(info.retryIn>0?('retrying in '+Math.max(1,Math.round(info.retryIn/1000))+' s'):'sending…');
      tip=n+' change'+(n===1?'':'s')+' on this device '+(n===1?'is':'are')+' not in the shared copy yet.\n'+checkedLine+'\nPress to send now.';
    }
  } else if(info.lastError){
    tone='bad';
    say='Last sync failed';
    tip='The last attempt failed: '+info.lastError+'\nNothing is lost — this device holds the register.\n'+checkedLine+'\n'+sharedLine+'\nPress to try again.';
  } else if(staleCheck){
    tone='warn';
    say=info.checkedAgo==null?'Not checked yet':'Not checking · last '+(info.checkedAgo>86400000?U.relTime(info.lastCheckAt):sec(info.checkedAgo));
    tip='The background check has not run recently, so this device does not know what the shared copy holds.\n'+sharedLine+'\nPress to check now.';
  } else if(staleShared){
    tone='warn';
    say='No change in cloud · '+Math.round(shared.days)+' d';
    tip=checkedLine+'\nThis device is checking normally and is level with the shared copy.\n'
      +'But nothing has been published to the shared copy for '+Math.round(shared.days)+' days — '+sharedLine+'\n'
      +'If another device recorded something in that time, it has not reached the cloud: open that device and look at its sync button.';
  } else {
    tone='ok';
    say='Up to date · checked '+sec(info.checkedAgo);
    tip='No register changes are currently queued on this device. A successful read does not test write permission or private-name sync.\n'+checkedLine+'\n'+sharedLine+'\nPress to check for changes from another device now.';
  }
  chip.classList.toggle('bad',tone==='bad');
  chip.classList.toggle('ok',tone==='ok');
  chip.classList.toggle('warn',tone==='warn');
  if(txt) txt.textContent=say;
  chip.title=tip;

  /* A failing device used to be silent — the queue simply never emptied and nothing said
     why. After a few failed attempts it says it once, out loud, and then leaves the chip
     to keep the count. */
  try{
    if(info.lastError&&info.failCount>=3){
      const sig=info.lastError+'|'+info.failCount;
      if(sig!==paintSyncChip.lastAlert){
        paintSyncChip.lastAlert=sig;
        const n=info.count||0;
        UI.toast('This device cannot reach the shared copy. '+(n
          ? n+' change'+(n===1?' stays':'s stay')+' safe on this device and will send when it is reachable again. '
          : 'It is showing what it last received. ')+info.lastError, {type:'err', duration:12000});
      }
    }
  }catch(e){}
}
function updateNet(){
  const online=navigator.onLine;
  try{ paintSyncChip(); }catch(e){}
  /* When a shared register is configured the pill reports sync, not just the cable. */
  const live=(window.LS&&LS.sync&&LS.sync.configured&&LS.sync.configured())?LS.sync.liveLabel():null;
  U.$$('[data-net]').forEach(e=>{
    e.innerHTML = !online ? U.ic('wifi-off',12)+' <b style="color:var(--warn)">Offline — queued</b>'
      : live ? U.ic('wifi',12)+' <b>'+U.esc(live.text)+'</b>'
      : U.ic('wifi',12)+' <b>Synced</b>';
  });
  const dot=document.getElementById('sysDot'); if(dot) dot.style.color=online?'var(--pos)':'var(--warn)';
  const txt=document.getElementById('sysText'); if(txt) txt.textContent=online?'All systems operational':'Offline · local-first';
  U.$$('[data-offline-banner]').forEach(e=>e.hidden=online);
}
if(window.LS&&LS.sync&&LS.sync.onChange) LS.sync.onChange(()=>{ try{ updateNet(); }catch(e){} });
/* The queue changes on every commit and every attempt, so the chip is repainted on the
   same events the rest of the chrome listens to — and once a second while something is
   waiting, because that is what makes "retrying in 8s" count down instead of lie. */
window.addEventListener('ls:changed',()=>{ try{ paintSyncChip(); }catch(e){} });
window.addEventListener('ls:saved',()=>{ try{ paintSyncChip(); }catch(e){} });
setInterval(()=>{ try{
  const chip=document.getElementById('syncChip');
  if(chip&&!chip.hidden) paintSyncChip();
}catch(e){} },1000);
window.addEventListener('online',()=>{ updateNet(); UI.toast('Connection restored — syncing local changes',{type:'ok'}); });
window.addEventListener('offline',()=>{ updateNet(); UI.toast('Offline. Every action still saves locally and queues for sync.',{type:'warn',duration:6000}); });

/* ——— Global wiring ——————————————————— */
window.addEventListener('hashchange',()=>{ SH.route(); });
function wireGlobal(){
  document.addEventListener('click',e=>{
    const nav=e.target.closest('[data-tab]');
    if(nav){ const id=nav.dataset.tab; if(ROUTES[id]) SH.go(id); if(nav.classList.contains('bnav-item')) document.querySelector('.app')?.classList.remove('rail-open'); return; }
    const syncNow=e.target.closest('[data-sync-now]');
    if(syncNow){ e.preventDefault(); SH.syncNow(); return; }
    const go=e.target.closest('[data-go]'); if(go){ SH.go(go.dataset.go); return; }
    if(e.target.closest('[data-more]')){ openMoreSheet(); return; }
    if(e.target.closest('[data-rail-close]')){ document.querySelector('.app')?.classList.remove('rail-open'); return; }
    if(e.target.closest('#railToggle')){
      const app=document.querySelector('.app'); if(!app) return;
      const mini=app.classList.toggle('rail-mini');
      try{ localStorage.setItem('labSystems.navMini.v1',mini?'1':'0'); }catch(_){}
      const tg=document.getElementById('railToggle');
      if(tg){ tg.title=mini?'Expand navigation':'Collapse navigation'; tg.setAttribute('aria-label',tg.title); tg.classList.toggle('is-mini',mini); }
      hideRailTip();
      return;
    }
    if(e.target.closest('#cmdkTrigger')){ openPalette(); return; }
    if(e.target.closest('#notifBtn')){ openNotifs(); return; }
    if(e.target.closest('#userBtn')||e.target.closest('#railUser')){ openUserMenu(); return; }
    if(e.target.closest('#themeBtn')){ SH.toggleTheme(); return; }
    if(e.target.closest('#shortcutsBtn')){ SH.shortcuts(); return; }
    if(e.target.closest('[data-keyboard-help]')){ SH.shortcuts(); return; }
    if(e.target.closest('#installBtn')){ SH.install(); return; }
    if(e.target.closest('[data-whatsnew]')||e.target.closest('#whatsNew')){ UI.closeAll(); SH.releaseNotes(); return; }
    if(e.target.closest('#helpBtn')){ SH.shortcuts(); return; }
  });
  // rail collapse restore
  try{ if(localStorage.getItem('labSystems.navMini.v1')==='1'){
    document.querySelector('.app')?.classList.add('rail-mini');
    const tg=document.getElementById('railToggle');
    if(tg){ tg.title='Expand navigation'; tg.setAttribute('aria-label',tg.title); tg.classList.add('is-mini'); }
  } }catch(e){}
  // module labels while minimised
  document.addEventListener('mouseover',e=>{
    const item=e.target.closest('.nav-item');
    if(item && document.querySelector('.app.rail-mini')) showRailTip(item); else hideRailTip();
  });
  document.addEventListener('mouseout',e=>{ if(e.target.closest('.nav-item')) hideRailTip(); });
  document.addEventListener('focusin',e=>{ const item=e.target.closest('.nav-item'); if(item) showRailTip(item); else hideRailTip(); });
  document.addEventListener('focusout',e=>{ if(e.target.closest('.nav-item')) hideRailTip(); });
  document.addEventListener('click',e=>{ if(e.target.closest('.nav-item')) hideRailTip(); });
  window.addEventListener('scroll',hideRailTip,{passive:true});

  /* Immersive reading: the header steps out of the way on the way down and comes
     straight back on the way up, so the page owns the screen but navigation is
     never more than a small upward flick away. It also returns at the top. */
  let lastY=window.scrollY||0, ticking=false;
  const onScroll=()=>{
    if(ticking) return; ticking=true;
    requestAnimationFrame(()=>{
      const y=window.scrollY||0, bar=document.getElementById('topbar');
      const bnav=document.querySelector('.bottomnav');
      const doc=document.documentElement;
      const atEnd=y+window.innerHeight>=(doc.scrollHeight||0)-12;
      const down=y>lastY+4, up=y<lastY-4;
      if(bar){
        if(down && y>76 && !document.body.classList.contains('palette-open')) bar.classList.add('is-hidden');
        else if(up || y<=76) bar.classList.remove('is-hidden');
      }
      /* The bar follows the same rule — down with the page, back on an upward
         flick — and it always returns at the very bottom, where the next thing a
         thumb wants is the next screen, not another half-line of text. */
      if(bnav){
        if(down && y>76 && !atEnd && !document.body.classList.contains('palette-open')) bnav.classList.add('is-hidden');
        else if(up || y<=76 || atEnd) bnav.classList.remove('is-hidden');
      }
      lastY=y; ticking=false;
    });
  };
  window.addEventListener('scroll',onScroll,{passive:true});
  // keyboard
  let gPending=0;
  document.addEventListener('keydown',e=>{
    const tag=(e.target.tagName||'').toLowerCase();
    const typing=/input|textarea|select/.test(tag)||e.target.isContentEditable;
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){ e.preventDefault(); paletteOpen?SH._closePalette&&SH._closePalette():openPalette(); return; }
    if(typing||e.metaKey||e.ctrlKey||e.altKey) return;
    if(e.key==='/'){ e.preventDefault(); const s=document.querySelector('.toolbar .searchbox input, #page .searchbox input'); if(s) s.focus(); else openPalette(); return; }
    if(e.key==='?'){ e.preventDefault(); SH.shortcuts(); return; }
    if(e.key==='t'||e.key==='T'){ SH.toggleTheme(); return; }
    if(e.key==='['){ SH.toggleDensity(); return; }
    if(e.key==='n'||e.key==='N'){ e.preventDefault(); if(SH.current()!=='samples'){ SH.go('samples'); setTimeout(()=>document.dispatchEvent(new CustomEvent('ls:new-sample')),600); } else document.dispatchEvent(new CustomEvent('ls:new-sample')); return; }
    if(e.key==='g'||e.key==='G'){ gPending=Date.now(); return; }
    if(gPending && Date.now()-gPending<1200){
      const map={d:'dash',s:'samples',r:'roster',q:'eqa',l:'leave',t:'stock',e:'equipment',p:'pbf',u:'staff'};
      const to=map[e.key.toLowerCase()];
      if(to){ e.preventDefault(); gPending=0; SH.go(to); }
    }
  });
  // data change refresh badge
  window.addEventListener('ls:saved',()=>{ const el=document.getElementById('saveState'); if(el){ el.textContent='Saved '+U.fmtTime(); } updateBadges(); });
  window.addEventListener('ls:changed',(e)=>{
    updateBadges();
    const reason=String(e.detail||'');
    // A remote import emits ls:changed before sync requests its redraw. Skip this
    // event while a dialog is open; sync will queue the refresh after importing.
    if(reason!=='session'&&reason!=='training.fifo-reassign'&&!/^report(?:\.|$)/.test(reason)
      &&!document.body.classList.contains('modal-open')) SH.refresh();
  });
  // pull-to-refresh (mobile)
  let startY=null, pulling=false;
  document.addEventListener('touchstart',e=>{ if(window.scrollY<=0) startY=e.touches[0].clientY; },{passive:true});
  document.addEventListener('touchmove',e=>{ if(startY==null) return; const dy=e.touches[0].clientY-startY;
    if(dy>70&&!pulling){ pulling=true; const p=document.getElementById('ptr'); if(p) p.classList.add('on'); } },{passive:true});
  document.addEventListener('touchend',()=>{ if(pulling){ const p=document.getElementById('ptr'); setTimeout(()=>p&&p.classList.remove('on'),500); setTimeout(()=>SH.refresh(),600); } startY=null; pulling=false; });
  // install prompt
  window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); SH._installEvent=e; });
}
/* Send now, and say what happened in a sentence — never a silent spinner. */
SH.syncNow=async function(){
  const SY=window.LS&&LS.sync;
  if(!SY||!SY.configured||!SY.configured()) return UI.toast('Cloud sync is off on this device',{type:'warn'});
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return UI.toast('This is a read-only visitor view',{type:'warn'});
  if(navigator.onLine===false){ UI.toast('This device is offline — the changes stay queued and go by themselves when the connection returns',{type:'warn',duration:6500}); return; }
  /* A press is a person's decision: the count of failed attempts starts again. */
  UI.toast('Sending changes to the shared copy…',{type:'info',duration:1500});
  let run;
  if(SY.retryNow) run=SY.retryNow();
  else { try{ SY.setState({nextTryAt:null,failCount:0,gaveUp:false,netDown:false}); }catch(e){} run=SY.sync({auto:false,quiet:false}); }
  const res=await run.catch(e=>({ok:false,reason:e.message}));
  paintSyncChip();
  if(res&&res.ok){
    const info=SY.pendingInfo?SY.pendingInfo():{count:0};
    UI.toast(info.count?info.count+' change'+(info.count===1?'':'s')+' are still waiting':'Everything on this device is in the shared copy',{type:info.count?'warn':'ok',duration:5000});
  } else {
    UI.toast((res&&res.reason)||'The shared copy did not accept the changes',{type:'err',duration:8000});
  }
  return res;
};
SH.install=async function(){
  if(SH._installEvent){ SH._installEvent.prompt(); const r=await SH._installEvent.userChoice; if(r.outcome==='accepted'){ UI.toast('Lab Systems installed — works offline from your home screen',{type:'ok'}); } SH._installEvent=null; }
  else if(window.matchMedia('(display-mode: standalone)').matches){ UI.toast('Already running as an installed app',{type:'info'}); }
  else { UI.modal({title:'Install Lab Systems',sub:'On Android Chrome or Edge, use the browser menu → “Add to Home screen”. On iPhone Safari, tap Share → “Add to Home Screen”. Once installed the console launches full-screen and works offline.',body:'<div class="card pad" style="background:var(--surface-inset)"><div class="row gap-sm">'+U.ic('smartphone',16)+'<span class="small">Offline-first PWA · local register · optional cloud sync</span></div></div>',foot:'<button class="btn primary" data-close>Got it</button>'}); }
};
function openMoreSheet(){
  const top=['dash','roster','quality','training','pbf'];
  const available=Object.keys(ROUTES).filter(k=>top.indexOf(k)<0&&(!ROUTES[k].permission||LS.auth.can(ROUTES[k].permission)));
  const groups=NAV_GROUPS.map(g=>{
    const members=available.filter(k=>ROUTES[k].section===g.id);
    if(!members.length) return '';
    return '<section class="more-module-group" data-more-group="'+g.id+'"><h3 class="more-module-heading">'+U.esc(sectionTitle(g.id))+'</h3><div class="stack">'
      +members.map(k=>{
        const r=ROUTES[k], search=[r.title,r.sub,r.aliases||'',sectionTitle(r.section)].join(' ');
        return '<button class="choice" data-tab="'+k+'" data-module-search="'+U.esc(search.toLowerCase())+'">'+U.ic(r.icon,16)+'<span><span class="ct">'+U.esc(r.title)+'</span><span class="cs" style="display:block">'+U.esc(r.sub)+'</span></span></button>';
      }).join('')+'</div></section>';
  }).join('');
  const d=UI.drawer({title:'All modules',eyebrow:'Navigate',body:'<div class="module-directory">'
    +'<label class="more-module-label" for="moreModuleSearch">Search modules</label><div class="searchbox"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input class="input" id="moreModuleSearch" type="search" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Module name or alias"></div>'
    +'<p class="hint">This directory searches module names and descriptions only. Search records inside their authorized module.</p>'
    +'<p id="moreModuleEmpty" class="hint" role="status" hidden>No matching module.</p>'+groups
    +'<div class="thread" style="margin:6px 0"></div>'
    +'<button class="choice" data-keyboard-help>'+U.ic('keyboard',16)+'<span><span class="ct">Keyboard shortcuts</span></span></button>'
    +'<button class="choice" data-install>'+U.ic('smartphone',16)+'<span><span class="ct">Install app</span></span></button></div>',
    foot:'<button class="btn" data-close>Close</button>'});
  const input=d.panel.querySelector('#moreModuleSearch'), empty=d.panel.querySelector('#moreModuleEmpty');
  input.addEventListener('input',()=>{
    const q=input.value.toLowerCase().trim(); let visible=0;
    d.panel.querySelectorAll('[data-module-search]').forEach(item=>{
      const show=!q||item.dataset.moduleSearch.indexOf(q)>=0;
      item.hidden=!show; if(show) visible++;
    });
    d.panel.querySelectorAll('[data-more-group]').forEach(group=>{
      group.hidden=!group.querySelector('[data-module-search]:not([hidden])');
    });
    empty.hidden=visible>0;
  });
}

/* ——— Boot into shell ————————————————— */
/* ——— Shared-device idle lock ——————————————————————————————
   The names gate already re-asks for a password after fifteen minutes; an unattended
   console should do the same for everything else. Roles that share bench PCs default
   to a ten-minute lock, Admin and Manager default off, and Security Center can set
   either way. Locking is not signing out: the register stays exactly where it was,
   and the account resumes with its own password. */
let idleLast=Date.now(), idleLocked=false, idleTimer=null;
function idleLockMinutes(){
  try{
    const u=LS.auth&&LS.auth.user; if(!u||u.visitor) return 0;
    const s=S.settings();
    if(s.security&&typeof s.security.idleLockMin==='number') return s.security.idleLockMin;
    return ['Technologist','Viewer','Reviewer'].indexOf(u.role)>=0?10:0;
  }catch(e){ return 0; }
}
function idleLockConsole(){
  if(idleLocked) return;
  idleLocked=true;
  const u=LS.auth&&LS.auth.user; if(!u) return;
  const serverAuth=!!(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff');
  const wrap=U.el('<div class="palette-scrim" id="idleLock" role="dialog" aria-modal="true" aria-label="Console locked"><div class="card pad" style="width:min(360px,92vw);text-align:center">'
    +'<div style="display:flex;justify-content:center;margin-bottom:10px;color:var(--gold)">'+U.ic('security',30)+'</div>'
    +'<h2 style="margin:0 0 4px">Console locked</h2>'
    +'<p class="xs muted" style="margin:0 0 14px">'+U.esc(u.name)+' · idle too long on a shared screen</p>'
    +'<div class="field"><input class="input mono" id="idlePass" type="password" placeholder="'+(serverAuth?'Server account password':'Account password')+'" autocomplete="current-password"></div>'
    +'<div class="xs rose" id="idleErr" hidden style="margin-top:8px"></div>'
    +'<div class="row" style="gap:8px;margin-top:14px;justify-content:center">'
    +'<button class="btn primary" id="idleUnlock" type="button">Unlock</button>'
    +'<button class="btn" id="idleOut" type="button">Sign out</button></div></div></div>');
  document.body.appendChild(wrap);
  const pass=wrap.querySelector('#idlePass'), err=wrap.querySelector('#idleErr');
  const unlock=async()=>{
    err.hidden=true;
    const remember=!!(LS.auth.session&&LS.auth.session.persist);
    const res=serverAuth&&LS.authAdapter
      ?await LS.authAdapter.signIn(u.username,pass.value,{remember})
      :await LS.auth.verifyCredentials(u.username,pass.value);
    if(!res.ok){ err.textContent=res.reason||'Incorrect password.'; err.hidden=false; pass.value=''; pass.focus(); return; }
    idleLocked=false; idleLast=Date.now(); wrap.remove();
    if(serverAuth){ try{LS.auth.renderUserChip();SH.refresh();}catch(e){} }
    try{ LS.ui.toast('Console unlocked',{type:'ok'}); }catch(e){}
  };
  wrap.querySelector('#idleUnlock').onclick=unlock;
  pass.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); unlock(); } });
  wrap.querySelector('#idleOut').onclick=()=>{
    idleLocked=false; wrap.remove();
    const result=LS.auth.logout();
    const app=document.getElementById('app'); if(app)app.hidden=true;
    if(LS.landing)LS.landing.signIn();
    else{const screen=document.getElementById('auth');if(screen)screen.hidden=false;LS.auth.mount(afterAuth);}
    watchLogoutResult(result);
  };
  setTimeout(()=>pass.focus(),120);
}
function startIdleWatch(){
  clearInterval(idleTimer);
  ['pointermove','keydown','click','touchstart'].forEach(ev=>{
    window.addEventListener(ev,()=>{ idleLast=Date.now(); },{passive:true,capture:true});
  });
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) idleLast=Date.now(); });
  idleTimer=setInterval(()=>{
    if(idleLocked) return;
    const min=idleLockMinutes();
    if(!min) return;
    if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return;
    if(Date.now()-idleLast>min*60000) idleLockConsole();
  },15000);
}
SH.idleLockMinutes=idleLockMinutes;
SH.lock=idleLockConsole;
SH.setIdleLock=function(min){
  if(!LS.auth.can('security')&&!LS.auth.can('settings')) return {ok:false, reason:'Only an Admin can change this.'};
  const value=Math.max(0,Math.min(120,Number(min)||0));
  S.commit(d=>{ d.settings.security=d.settings.security||{}; d.settings.security.idleLockMin=value; },
    {action:'security.idle_policy',entity:'settings',detail:'Idle lock '+(value?value+' minutes':'off')});
  return {ok:true, minutes:value};
};
/* The console surfaces (modules.css, command-center.css) are requested without blocking
   the first screens (css-late.js). The signed-in console is drawn only once they are
   applied, and if that loader did not run at all, they are requested here first. The
   wait is a microtask on any normal load: both files are long since in by sign-in. */
function lateCssFiles(){
  const anchor=document.querySelector('link[data-css-anchor]');
  const m=/[?&]v=([^&]+)/.exec((anchor&&anchor.href)||location.href);
  const suffix=m&&m[1]?'?v='+m[1]:'';
  return ['assets/css/modules.css'+suffix,'assets/css/command-center.css'+suffix].map(href=>new Promise(resolve=>{
    const link=document.createElement('link'); link.rel='stylesheet'; link.href=href; link.setAttribute('data-css-late','1');
    /* No timer: a sheet that never arrives is a file that did not load, and boot.js
       says so (the recovery panel) rather than drawing an unstyled console. */
    link.addEventListener('load',resolve,{once:true}); link.addEventListener('error',resolve,{once:true});
    if(anchor&&anchor.parentNode) anchor.parentNode.insertBefore(link,anchor); else (document.head||document.documentElement).appendChild(link);
  }));
}
/* onDrawn, when given, runs once the console is on screen — boot.js lifts the splash then. */
function afterAuth(onDrawn){
  const ready=window.LS_cssReady;
  const drawn=()=>drawConsole(onDrawn);
  if(ready&&typeof ready.then==='function'&&!ready.done){ ready.then(drawn,drawn); return; }
  if(!ready&&document.querySelector('link[data-css-anchor]')){ Promise.all(lateCssFiles()).then(drawn,drawn); return; }
  drawn();
}
function drawConsole(onDrawn){
  document.getElementById('auth').hidden=true;
  document.getElementById('app').hidden=false;
  LS.auth.renderUserChip();
  SH.build();
  SH.route();
  /* The session decides what the live loop may do (a visitor only reads), so it is
     rebuilt here rather than left as it was at boot. */
  if(LS.sync&&LS.sync.restart) LS.sync.restart();
  /* Sign-in is the moment the live register has to be here: pull it, bring in the
     months kept online, and start the loop — not "in a moment, if a timer fires". */
  if(LS.sync&&LS.sync.onSession&&LS.sync.configured&&LS.sync.configured()){
    setTimeout(()=>{ LS.sync.onSession().catch(()=>{}); },250);
  }
  startIdleWatch();
  if(typeof onDrawn==='function') onDrawn();
}
SH.afterAuth=afterAuth;
SH.openPalette=openPalette;
SH.updateNet=updateNet;
SH.updateBadges=updateBadges;
})();
