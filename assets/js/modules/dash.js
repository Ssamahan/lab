/* ============================================================================
   MODULE · COMMAND CENTER
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.dash=M;
let timers=[];
let catchmentSourcePromise=null, catchmentSourceAttemptAt=0, catchmentSourceError='', catchmentRoot=null;
const CATCHMENT_SOURCE_CHECK_MS=5*60*1000;
function clearTimers(){ timers.forEach(t=>{ if(t&&typeof t.clear==='function') t.clear(); else { clearInterval(t); clearTimeout(t); } }); timers=[]; }

function trend(values){
  /* A percentage over an empty denominator is a lie the register did not tell:
     "+100%" on a worklist that was zero last week reads like a malfunction. When the
     earlier half of the window has no recorded activity, say nothing instead. */
  if(values.length<4) return null;
  const half=Math.floor(values.length/2);
  const a=U.avg(values.slice(0,half)), b=U.avg(values.slice(half));
  if(!a) return null;
  return Math.round((b-a)/a*1000)/10;
}

/* ——— Command Center blocks ————————————————————————————————
   Everything below is read from the device's register at the moment it is drawn. A
   block without records says so and offers the screen that would create them; a
   block that cannot be read offers a retry; offline, every block says when the data
   it shows was last written. Nothing is estimated to fill a card. */
const esc=U.esc;
const TODAY=()=>U.todayISO();
function hhmm(iso){ try{ return new Date(iso).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Africa/Kigali'}); }catch(e){ return ''; } }
function ago(iso){ if(!iso) return ''; try{ return U.relTime(iso); }catch(e){ return ''; } }
function latest(list,field){ const d=list.map(x=>x&&x[field]).filter(Boolean).sort(); return d.length?d[d.length-1]:null; }
function canEdit(){ return !!(LS.auth&&LS.auth.can&&LS.auth.can('edit')); }
function roleLabel(){ const u=LS.auth&&LS.auth.user; return u?(u.visitor?'Visitor · read only':(u.role||'')):''; }
function greeting(hour){ return hour<12?'Good morning':hour<17?'Good afternoon':'Good evening'; }

/* The time the register on this device was last written or brought up to date — what
   an offline block quotes. */
function dataAsOf(){
  const SY=LS.sync;
  try{
    if(SY&&SY.state){ const st=SY.state(); const at=[st.lastPullAt,st.lastPushAt].filter(Boolean).sort().pop(); if(at) return at; }
    const db=S.db(); const meta=db.meta||{};
    if(meta.savedAt) return meta.savedAt;
  }catch(e){}
  return M._renderedAt||null;
}
/* Always in the markup, hidden while online, so losing the network never shifts a block
   into place late — the strip simply appears above them. */
function offlineStrip(){
  return '<div class="cc-offline" role="status" data-cc-offline'+(navigator.onLine===false?'':' hidden')+'>You\'re offline'+offlineTime()+'. Everything you record is kept on this device and syncs when the network returns.</div>';
}
function offlineTime(){ const at=dataAsOf(); return at?' · showing data from '+esc(hhmm(at)):''; }

function block(id,title,opts){
  opts=opts||{};
  return '<section class="cc-block" data-block="'+id+'" aria-labelledby="ccb-'+id+'">'
   +'<div class="cc-block-head"><div><h2 id="ccb-'+id+'">'+esc(title)+'</h2>'+(opts.sub?'<p class="cc-sub">'+opts.sub+'</p>':'')+'</div>'
   +(opts.tools?'<div class="cc-tools">'+opts.tools+'</div>':'')+'</div>'
   +'<div class="cc-block-body" data-block-body="'+id+'"><div class="cc-skeleton '+(opts.skeletonClass||'')+'" data-block-skeleton="'+id+'" aria-hidden="true">'+(opts.skeleton||'<span></span><span></span><span></span>')+'</div>'
   +'<span class="sr-only" role="status" aria-live="polite">Loading '+esc(title.toLowerCase())+'</span></div>'
   +'<div class="cc-state" data-block-state="'+id+'" hidden></div>'
   +'</section>';
}
function setBody(root,id,html){
  const body=root.querySelector('[data-block-body="'+id+'"]'); if(!body) return;
  body.innerHTML=html; body.hidden=false;
  const st=root.querySelector('[data-block-state="'+id+'"]'); if(st) st.hidden=true;
  root.querySelector('[data-block="'+id+'"]').setAttribute('data-state','ready');
}
function setState(root,id,state,opts){
  opts=opts||{};
  const host=root.querySelector('[data-block="'+id+'"]'); if(!host) return;
  host.setAttribute('data-state',state);
  const body=root.querySelector('[data-block-body="'+id+'"]'), box=root.querySelector('[data-block-state="'+id+'"]');
  if(body) body.hidden=state!=='ready';
  if(!box) return;
  if(state==='empty') box.innerHTML='<div class="cc-empty">'+UI.ic(opts.icon||'inbox',18)+'<div><b>'+esc(opts.title||'No data yet')+'</b>'+(opts.body?'<span>'+opts.body+'</span>':'')+'</div>'+(opts.action?'<a class="btn sm" href="'+opts.action.href+'">'+esc(opts.action.label)+'</a>':'')+'</div>';
  else if(state==='error') box.innerHTML='<div class="cc-error" role="alert">'+UI.ic('alert-triangle',18)+'<div><b>'+esc(opts.title||'This block could not be read')+'</b><span>Your records are safe — nothing was written.</span></div><button class="btn sm" type="button" data-retry-block="'+id+'">Retry</button></div>';
  else box.innerHTML='';
  box.hidden=state==='ready'||state==='skeleton';
}
/* Draws one block through its reader; a reader that throws becomes a retryable error. */
function draw(root,id,reader){
  try{ const out=reader(); if(out&&out.empty) setState(root,id,'empty',out.empty); else setBody(root,id,out&&out.html!==undefined?out.html:out||''); }
  catch(e){ if(window.console&&console.warn) console.warn('[Command Center] block '+id,e); setState(root,id,'error'); }
}

/* ——— Header: greeting, date, Kigali clock, sync badge, search ————— */
function header(){
  const u=LS.auth&&LS.auth.user||{};
  const first=(u.name||'').split(' ')[0]||'there';
  const hour=kigaliHour();
  const d=new Date();
  const date=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'Africa/Kigali'});
  return '<header class="cc-header" aria-labelledby="cc-title">'
   +'<div class="cc-head-text"><p class="cc-eyebrow">Command Center'+(roleLabel()?' · '+esc(roleLabel()):'')+'</p>'
   +'<h1 id="cc-title">'+greeting(hour)+', '+esc(first)+'</h1>'
   +'<p class="cc-date"><span data-cc-date>'+esc(date)+'</span> · <time data-cc-clock>—:—</time> <small>Africa/Kigali</small></p></div>'
   +'<div class="cc-head-actions"><span class="cc-sync" data-cc-sync data-tone="local" role="status" aria-live="polite"><span class="cc-dot" aria-hidden="true"></span><span data-cc-sync-label>On this device</span></span>'
   +'<button type="button" class="cc-search" data-cc-search title="Search modules and actions" aria-describedby="ccSearchDescription"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Search modules</span><kbd>Ctrl K</kbd></button><span class="sr-only" id="ccSearchDescription">Search authorized module actions only; record searches stay inside each module.</span></div>'
   +'</header>';
}
/* One badge, the same words everywhere. A failure stays red until the retry succeeds,
   so the Command Center does not flash between its error and syncing colours. */
function syncBadge(){
  const SY=LS.sync;
  if(!SY||!SY.badge) return navigator.onLine===false?{tone:'offline',label:'Offline'}:{tone:'local',label:'On this device'};
  try{ return SY.badge(); }catch(e){ return {tone:'local',label:'Not synced yet'}; }
}
function paintSync(root){
  const el=root.querySelector('[data-cc-sync]'); if(!el) return;
  const b=syncBadge();
  const unresolvedError=!!(b.cause&&b.tone==='syncing');
  const tone=unresolvedError?'failed':String(b.tone||'local');
  const label=unresolvedError?'Failed':b.label;
  if(el.getAttribute('data-tone')!==tone) el.setAttribute('data-tone',tone);
  const title=b.cause||('Shared copy: '+b.label);
  if(el.title!==title) el.title=title;
  const l=el.querySelector('[data-cc-sync-label]'); if(l&&l.textContent!==label) l.textContent=label;
  let retry=el.parentElement.querySelector('[data-cc-retry]');
  if(tone==='failed'||tone==='offline'){
    if(!retry){ retry=document.createElement('button'); retry.type='button'; retry.className='cc-retry'; retry.setAttribute('data-cc-retry',''); retry.textContent='Retry now';
      retry.onclick=()=>{ if(LS.sync&&LS.sync.retryNow) LS.sync.retryNow(); };
      el.insertAdjacentElement('afterend',retry); }
    if(retry.hidden) retry.hidden=false;
  } else if(retry&&!retry.hidden) retry.hidden=true;
}
function paintClock(root){
  const c=root.querySelector('[data-cc-clock]'); if(!c) return;
  const now=new Date();
  const time=now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Africa/Kigali'});
  if(c.textContent!==time){
    c.textContent=time;
    const minute=new Date(now); minute.setSeconds(0,0);
    c.setAttribute('datetime',minute.toISOString());
  }
  const d=root.querySelector('[data-cc-date]');
  const date=now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'Africa/Kigali'});
  if(d&&d.textContent!==date) d.textContent=date;
}

/* ——— Needs attention ———————————————————————————————— */
function attention(){
  const today=TODAY();
  const stats=S.sampleStats();
  const expiring=S.stockOverview().filter(x=>x.expiring).length;
  const eqaRows=S.db().eqa||[];
  const failed=eqaRows.filter(e=>e.stage==='reported'&&typeof e.score==='number'&&e.score<S.EQA_MIN).length;
  const awaiting=eqaRows.filter(e=>e.stage==='awaiting').length;
  const ncPastDue=S.realIncidents().filter(i=>i.status!=='Closed'&&i.due&&String(i.due)<today).length;
  const pmDue=S.db().equipment.filter(e=>e.role!=='backup'&&e.nextPM&&U.daysBetween(today,e.nextPM)<=30).length;
  const chips=[
    {key:'samples',label:'Referred samples past target',count:stats.overdue,href:'#/samples?filter=overdue',tone:'danger'},
    {key:'stock',label:'Lots expiring within 30 days',count:expiring,href:'#/stock?tab=lots',tone:'warn'},
    {key:'eqa',label:'EQA/PT failed or awaiting report',count:failed+awaiting,href:'#/eqa',tone:'danger'},
    {key:'nc',label:'Non-conformances past due',count:ncPastDue,href:'#/quality?tab=incidents',tone:'danger'},
    {key:'equip',label:'Equipment service due',count:pmDue,href:'#/equipment?tab=pm',tone:'warn'}
  ];
  const live=chips.filter(c=>c.count>0);
  const body=live.length
    ?'<nav class="cc-chips" aria-label="Items that need attention">'+live.map(c=>'<a class="cc-chip" data-attention="'+c.key+'" data-tone="'+c.tone+'" href="'+c.href+'"><b>'+c.count+'</b><span>'+esc(c.label)+'</span><span class="cc-chip-arrow" aria-hidden="true">→</span></a>').join('')+'</nav>'
    :'<div class="cc-allclear" data-allclear role="status"><span class="cc-allclear-mark" aria-hidden="true">✓</span><div><b>All clear</b><span>Nothing on the register is past its target or due for service.</span></div></div>';
  return {html:body};
}

/* ——— KPI cards ————————————————————————————————— */
/* A trend is printed only when two periods exist; a card with no records says so. */
function pctChange(prev,cur){ if(prev==null||cur==null||!isFinite(prev)||!isFinite(cur)||prev===0) return null; return Math.round((cur-prev)/prev*1000)/10; }
function trendText(delta,goodWhenUp,label){
  if(delta==null) return '';
  const up=delta>0, flat=Math.abs(delta)<0.05;
  const good=flat?null:(goodWhenUp?up:!up);
  return '<span class="cc-trend" data-tone="'+(flat?'flat':good===null?'neutral':good?'ok':'bad')+'">'+(flat?'':up?'▲ ':'▼ ')+Math.abs(delta)+'% <small>'+(label||'vs last month')+'</small></span>';
}
function kpiCard(c){
  const hasValue=c.value!=null;
  return '<a class="cc-kpi" data-kpi="'+c.key+'" href="'+c.href+'" data-tone="'+(hasValue?c.tone:'none')+'">'
   +'<span class="cc-kpi-title">'+esc(c.title)+'</span>'
   +(hasValue?'<span class="cc-kpi-value">'+c.value+(c.unit?'<small>'+esc(c.unit)+'</small>':'')+'</span>'
     +(c.trend||'')+(c.note?'<span class="cc-kpi-note">'+c.note+'</span>':'')
     +(c.updatedAt?'<span class="cc-kpi-updated" data-stamp="'+esc(c.updatedAt)+'">Updated '+esc(ago(c.updatedAt))+'</span>':'')
    :'<span class="cc-kpi-empty">No data yet</span><span class="cc-kpi-action">'+esc(c.emptyLabel||'Open')+'</span>')
   +'<span class="cc-kpi-open" aria-hidden="true">→</span></a>';
}
function pendingCard(key,title,href,ready,draw){
  return ready?draw():'<a class="cc-kpi cc-kpi-loading" data-kpi="'+key+'" href="'+href+'" data-tone="none" data-pending="'+key+'" aria-busy="true"><span class="cc-kpi-title">'+esc(title)+'</span><span class="cc-kpi-empty"><span class="cc-skeleton" aria-hidden="true"><span></span><span></span></span><span class="sr-only" role="status">Loading '+esc(title.toLowerCase())+'</span></span></a>';
}
/* Loads the readers a pending card needs, then redraws the KPI grid once. */
function resolvePending(root){
  const list=M._pending||[]; M._pending=[];
  if(!list.length||!LS.shell||!LS.shell.loadModule) return;
  const loads=list.map(id=>LS.shell.loadModule(id).catch(()=>null));
  Promise.all(loads).then(()=>{ if(document.body.contains(root)&&root.querySelector('[data-block-body="kpis"] [data-pending]')) draw(root,'kpis',()=>({html:kpis()})); });
}
function kpis(){
  const today=TODAY(), db=S.db();
  const stats=S.sampleStats();
  const thr=S.monthlyThroughput(12);
  const m=thr.length>=2?thr.slice(-2):null;
  const referralsTrend=m?pctChange(m[0].registered,m[1].registered):null;
  const stock=S.stockOverview();
  const atRisk=stock.filter(x=>x.low||x.expiring);
  const low=stock.filter(x=>x.low).length, expiring=stock.filter(x=>x.expiring).length;
  const eqaRows=S.eqaSeries('__all');
  const latestEqa=eqaRows.length?eqaRows.reduce((a,b)=>String(a.at||a.code)>=String(b.at||b.code)?a:b):null;
  const eqaTrend=eqaRows.length>=2?pctChange(eqaRows[eqaRows.length-2].score,eqaRows[eqaRows.length-1].score):null;
  const latestEqaRaw=latestEqa&&(db.eqa||[]).find(e=>e.id===latestEqa.id);
  const latestEqaZ=latestEqaRaw&&latestEqaRaw.scoring==='SD'
    ?Object.entries(latestEqaRaw.analytes||{}).filter(([name,value])=>
      !(String(latestEqaRaw.program||'').trim().toLowerCase()==='hematology'&&String(name).trim().toLowerCase()==='mcv')
      &&value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value))).map(([,value])=>Math.abs(Number(value))):[];
  const latestEqaMaxZ=latestEqaZ.length?Math.max.apply(null,latestEqaZ):null;
  const latestEqaNote=latestEqa?esc(latestEqa.program)+' · '+esc(String(latestEqa.at||'').slice(0,10))
    +(latestEqaMaxZ==null?'':' · max |z| '+latestEqaMaxZ.toFixed(1)):'';
  const open=S.realIncidents().filter(i=>i.status!=='Closed');
  const thisMonth=today.slice(0,7), lastMonth=(()=>{ const d=new Date(today+'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()-1); return d.toISOString().slice(0,7); })();
  const openedNow=open.filter(i=>String(i.opened||'').startsWith(thisMonth)).length+0;
  const closedNow=db.incidents.filter(i=>i.status==='Closed'&&String(i.opened||'').startsWith(thisMonth)).length;
  const openedPrev=db.incidents.filter(i=>String(i.opened||'').startsWith(lastMonth)).length;
  const ncTrend=db.incidents.some(i=>String(i.opened||'').startsWith(lastMonth))||openedNow+closedNow>0?pctChange(openedPrev,openedNow+closedNow):null;
  /* The training and PBF readers live in their own modules, which load on demand; until
     one is here its card says it is loading rather than inventing a figure. */
  M._pending=[];
  const train=LS.modules.training&&LS.modules.training.fifoData?LS.modules.training.fifoData():null;
  if(!train) M._pending.push('training');
  const competencyDue=train?train.filter(x=>x.days>365).length:0;
  const pbf=LS.modules.pbf&&LS.modules.pbf.list?LS.modules.pbf.list():null;
  if(!pbf) M._pending.push('pbf');
  const pbfMarked=(pbf||[]).filter(r=>r.visit&&LS.modules.pbf.marks(r.visit).complete).map(r=>({pct:LS.modules.pbf.marks(r.visit).pct,at:r.submitted||r.visit.date,prior:r.prior}));
  const pbfIndex=pbf&&pbfMarked.length?Math.round(U.avg(pbfMarked.map(r=>r.pct))*10)/10:null;
  const pbfPrior=pbfMarked.filter(r=>r.prior!=null);
  const pbfTrend=pbf&&pbfPrior.length?pctChange(U.avg(pbfPrior.map(r=>r.prior)),U.avg(pbfPrior.map(r=>r.pct))):null;
  const referred=S.referredSamples();
  const cards=[
    kpiCard({key:'transit',title:'Referred samples in transit',href:'#/samples?filter=active',value:referred.length?String(stats.active):null,tone:stats.overdue?'danger':'ok',unit:stats.active===1?'sample':'samples',
      trend:trendText(referralsTrend,true),note:referred.length?(stats.overdue?stats.overdue+' past target':'None past target'):'',
      updatedAt:latest(referred,'collectionAt'),emptyLabel:'Register a sample'}),
    kpiCard({key:'stock',title:'Stock at risk',href:'#/stock',value:stock.length?String(atRisk.length):null,tone:atRisk.length?(low?'danger':'warn'):'ok',unit:atRisk.length===1?'item':'items',
      trend:'',note:stock.length?(low?low+' low'+(expiring?' · '+expiring+' expiring':''):(expiring?expiring+' expiring':'All above thresholds')):'',
      updatedAt:latest(db.lots||db.consumables||[],'updatedAt'),emptyLabel:'Open stock'}),
    kpiCard({key:'eqa',title:'Latest EQA/PT result',href:'#/eqa',value:latestEqa?String(Math.round(latestEqa.score*10)/10):null,tone:latestEqa?(latestEqa.score>=S.EQA_MIN?'ok':'danger'):'none',unit:latestEqa?'%':'',
      trend:latestEqa?trendText(eqaTrend,true,'vs previous round'):'',note:latestEqaNote,
      updatedAt:latestEqa&&latestEqa.at,emptyLabel:'Record a round'}),
    kpiCard({key:'nc',title:'Open non-conformances',href:'#/quality?tab=incidents',value:db.incidents.length?String(open.length):null,tone:open.some(i=>i.due&&String(i.due)<today)?'danger':open.length?'warn':'ok',unit:open.length===1?'record':'records',
      trend:trendText(ncTrend,false),note:open.length?open.filter(i=>i.due&&String(i.due)<today).length+' past due':'None open',
      updatedAt:latest(db.incidents,'opened'),emptyLabel:'Open quality'}),
    pendingCard('competency','Staff competency due','#/training',train,function(){
      return kpiCard({key:'competency',title:'Staff competency due',href:'#/training',value:train.length?String(competencyDue):null,tone:competencyDue?'warn':'ok',unit:competencyDue===1?'person':'people',
        trend:'',note:train.length?(competencyDue?'waiting over a year in the FIFO queue':'Nobody waiting over a year'):'',
        updatedAt:latest(db.trainings||[],'end'),emptyLabel:'Open training'});}),
    pendingCard('pbf','PBF index','#/pbf',pbf,function(){
      return kpiCard({key:'pbf',title:'PBF index',href:'#/pbf',value:pbfIndex!=null?String(pbfIndex):null,tone:pbfIndex==null?'none':pbfIndex>=80?'ok':pbfIndex>=60?'warn':'danger',unit:pbfIndex!=null?'%':'',
        trend:pbfTrend!=null?trendText(pbfTrend,true,'vs previous visit'):'',note:pbfMarked.length?(pbfMarked.length+' of '+pbf.length+' centres with a marked visit'):'',
        updatedAt:latest(pbfMarked,'at'),emptyLabel:'Open PBF'});})
  ];
  return '<div class="cc-kpis">'+cards.join('')+'</div>';
}

/* ——— Today ————————————————————————————————————— */
function todayPanel(){
  const iso=TODAY(), db=S.db();
  const staff=S.activeStaff();
  const hasPlan=S.planCovers(iso);
  const states=staff.map(s=>({s,st:S.shiftState(s,iso)}));
  const onDuty=states.filter(x=>['day','night','daynight'].includes(x.st.kind));
  const posts={}; onDuty.forEach(x=>{ const p=S.postOf(x.s)||x.s.role||'Unassigned'; posts[p]=(posts[p]||0)+1; });
  const postRows=Object.keys(posts).sort((a,b)=>posts[b]-posts[a]||a.localeCompare(b));
  const nights=states.filter(x=>x.st.kind==='night'||x.st.kind==='daynight').map(x=>x.s.name).sort();
  const trainings=(db.trainings||[]).filter(t=>t.start&&t.start<=iso&&iso<=(t.end||t.start)&&!/^(cancelled|canceled|postponed)$/i.test(String(S.trainingEffectiveStatus(t)||'')));
  const visits=(db.pbfSchedule||[]).filter(v=>v.plannedDate===iso&&v.status==='scheduled');
  const pm=(db.equipment||[]).filter(e=>e.role!=='backup'&&e.nextPM&&e.nextPM<=iso);
  const scheduled=[].concat(
    trainings.map(t=>({icon:'graduation-cap',text:esc(t.title)+(t.attendees&&t.attendees.length?' · '+t.attendees.length+' attending':''),href:'#/training'})),
    visits.map(v=>({icon:'calendar-check',text:'PBF supervision · '+esc(v.hcName||v.hc||''),href:'#/pbf'})),
    pm.map(e=>({icon:'wrench',text:'PM due · '+esc(e.name),href:'#/equipment?tab=pm'}))
  );
  const roster=postRows.length
    ?'<ul class="cc-posts" aria-label="On duty by post">'+postRows.map(p=>'<li><span>'+esc(p)+'</span><b>'+posts[p]+'</b></li>').join('')+'</ul>'
    :'<p class="cc-muted">Nobody is on today\'s plan.</p>';
  const nightHtml=nights.length?'<ul class="cc-names" aria-label="On night duty">'+nights.map(n=>'<li>'+U.avatar(n,'sm')+esc(n)+'</li>').join('')+'</ul>':'<p class="cc-muted">No night duty recorded for tonight.</p>';
  const schedHtml=scheduled.length?'<ul class="cc-sched" aria-label="Scheduled today">'+scheduled.map(x=>'<li><a href="'+x.href+'"><span class="cc-sched-ic">'+U.ic(x.icon,14)+'</span>'+x.text+'</a></li>').join('')+'</ul>'
    :'<p class="cc-muted">Nothing scheduled on the register for today.</p>';
  return '<p class="cc-today-source">'+esc(U.fmtDate(iso))+' · '+esc(U.DOWL[U.dow(iso)])+' · '+(hasPlan?'from the working plan':'no working plan covers today — contract pattern shown')+'</p>'
   +'<div class="cc-today"><div class="cc-today-col"><h3>On duty by post <span class="cc-count">'+onDuty.length+'</span></h3>'+roster+'</div>'
   +'<div class="cc-today-col"><h3>Night duty <span class="cc-count">'+nights.length+'</span></h3>'+nightHtml+'</div>'
   +'<div class="cc-today-col cc-today-wide"><h3>Scheduled today <span class="cc-count">'+scheduled.length+'</span></h3>'+schedHtml+'</div></div>';
}

/* ——— Referral network ——————————————————————————————— */
function referralNetwork(){
  const samples=S.referredSamples();
  const by={};
  samples.forEach(s=>{ const k=s.healthFacility||s.hospital||'Unspecified'; (by[k]=by[k]||[]).push(s); });
  const rows=Object.keys(by).map(k=>{
    const list=by[k]; const resulted=list.filter(s=>s.resultedAt).length;
    const last=latest(list,'collectionAt')||latest(list,'receivedAt')||latest(list,'resultedAt');
    const share=resulted/list.length;
    const badge=!list.length?['Awaiting','info']:share>=0.9?['On track','ok']:share>=0.6?['Watch','warn']:['At risk','danger'];
    return {name:k,sent:list.length,last,badge};
  }).sort((a,b)=>b.sent-a.sent||a.name.localeCompare(b.name));
  const table=rows.length
    ?'<table class="cc-table" aria-label="Referral network"><thead><tr><th scope="col">Health centre</th><th scope="col" class="num">Samples sent</th><th scope="col">Last movement</th><th scope="col">Status</th></tr></thead><tbody>'
      +rows.slice(0,6).map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td class="num">'+r.sent+'</td><td>'+(r.last?esc(U.fmtDateShort(String(r.last).slice(0,10)))+' · '+esc(hhmm(r.last)):'—')+'</td><td><span class="cc-badge" data-tone="'+r.badge[1]+'">'+r.badge[0]+'</span></td></tr>').join('')+'</tbody></table>'
      +(rows.length>6?'<p class="cc-muted">+'+(rows.length-6)+' more centres on the register</p>':'')
    :'';
  return {html:table,empty:table?null:{icon:'truck',title:'No referred sample yet',body:'Samples appear here as they are registered with their health centre.',action:{href:'#/samples?new=1',label:'Register a sample'}}};
}

/* January is the annual anchor. If a January report is absent, a later official
   workbook month may serve as that year's baseline only when every stated same-year
   workbook-provenanced value agrees. This is a display-only fallback: blank monthly
   source cells stay missing, and no report rows are rewritten. */
function populationSourceTab(value){
  const raw=String(value==null?'':value),trimmed=raw.trim();
  return (raw.length!==raw.trimStart().length?'[leading space] ':'')+trimmed+(raw.length!==raw.trimEnd().length?' [trailing space]':'');
}
function populationHistoryLabel(row){
  if(!row.annualFallback) return 'Jan '+row.year;
  const months=(row.annualFallbackSourceMonths||[]).map(key=>{
    const month=Number(String(key).slice(5,7));
    return month>=1&&month<=12?['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][month-1]:'';
  }).filter(Boolean);
  return row.year+' ('+(months.length?months.join('/'):'later month')+' source)';
}
function populationSourceProvenance(row){
  if(row.annualFallback&&Array.isArray(row.annualFallbackSources)&&row.annualFallbackSources.length){
    return row.annualFallbackSources.map(source=>[
      source.tab?populationSourceTab(source.tab):populationHistoryLabel({year:row.year,annualFallback:true,annualFallbackSourceMonths:[source.month]}),
      source.sourceCell
    ].filter(Boolean).join(' · ')).join('; ');
  }
  return [row.populationTab?populationSourceTab(row.populationTab):'',row.populationCell].filter(Boolean).join(' · ');
}
function populationValue(value){
  if(value==null||String(value).trim()==='') return null;
  if(typeof value==='number') return Number.isSafeInteger(value)&&value>=0&&value<=1000000000?value:null;
  const raw=String(value).trim().replace(/\u00a0/g,' ');
  const grouped=/^\d{1,3}(?:,\d{3})+$/.test(raw)||/^\d{1,3}(?: \d{3})+$/.test(raw);
  const digits=/^\d+$/.test(raw)?raw:grouped?raw.replace(/[ ,]/g,''):'';
  if(!digits) return null;
  const n=Number(digits);
  return Number.isSafeInteger(n)&&n>=0&&n<=1000000000?n:null;
}
function catchmentHistory(){
  const byYear=Object.create(null), years=[],monthsByYear=Object.create(null);
  S.reportMonths().forEach(key=>{
    const match=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
    if(!match) return;
    const year=Number(match[1]); years.push(year);
    (monthsByYear[year]||(monthsByYear[year]=[])).push(key);
    if(match[2]!=='01') return;
    const month=S.reportMonth(key),population=S.reportPopulation?S.reportPopulation(key):{value:month&&month.meta&&month.meta.catchment,status:'stated'};
    const value=populationValue(population&&population.value);
    byYear[year]={year,key,population:population&&population.status!=='carried'?value:null,
      hasJanuaryReport:true,populationStatus:population&&population.status||'missing',
      populationSourceMonth:population&&population.sourceMonth||null,
      populationTab:population&&population.tab||null,populationCell:population&&population.sourceCell||null,
      populationOrigin:S.reportMonthSource?S.reportMonthSource(key):'local',annualFallback:false,
      annualFallbackSourceMonth:null,annualFallbackSourceMonths:[],annualFallbackSources:[]};
  });
  Object.keys(monthsByYear).forEach(yearText=>{
    const year=Number(yearText);
    if(Object.hasOwn(byYear,year)) return;
    const observed=monthsByYear[year].filter(key=>key.slice(5,7)!=='01').sort().map(key=>{
      const month=S.reportMonth(key),population=S.reportPopulation?S.reportPopulation(key):null;
      return {key,population,value:populationValue(population&&population.value),
        origin:S.reportMonthSource?S.reportMonthSource(key):'local'};
    }).filter(item=>item.origin==='cloud'||item.origin==='protected');
    const unverifiableStated=observed.some(item=>item.value!==null&&item.population&&item.population.status==='stated'
      &&(!item.population.tab||!item.population.sourceCell));
    if(unverifiableStated) return;
    const stated=observed.filter(item=>item.value!==null&&item.population&&item.population.status==='stated'
      &&!!item.population.tab&&!!item.population.sourceCell);
    if(!stated.length||new Set(stated.map(item=>item.value)).size!==1) return;
    const sources=stated.map(item=>({month:item.key,tab:item.population.tab,sourceCell:item.population.sourceCell,origin:item.origin}));
    const source=sources[0];
    byYear[year]={year,key:null,population:stated[0].value,hasJanuaryReport:false,populationStatus:'stated',
      populationSourceMonth:null,populationTab:source.tab,populationCell:source.sourceCell,
      populationOrigin:source.origin,annualFallback:true,annualFallbackSourceMonth:source.month,
      annualFallbackSourceMonths:sources.map(item=>item.month),annualFallbackSources:sources};
  });
  if(!years.length) return [];
  const first=Math.min.apply(null,years),last=Math.max.apply(null,years);
  const rows=Array.from({length:last-first+1},(_,i)=>{
    const year=first+i;
    return byYear[year]||{year,key:null,population:null,hasJanuaryReport:false,populationStatus:'missing',
      populationSourceMonth:null,populationTab:null,populationCell:null,populationOrigin:'missing',
      annualFallback:false,annualFallbackSourceMonth:null,annualFallbackSourceMonths:[],annualFallbackSources:[]};
  });
  const indexed=new Map(rows.filter(row=>row.population!==null).map(row=>[row.year,row]));
  return rows.map(row=>{
    const previous=indexed.get(row.year-1)||null;
    const change=row.population!==null&&previous?row.population-previous.population:null;
    const pct=previous&&previous.population>0&&change!==null?Math.round(change/previous.population*1000)/10:null;
    return Object.assign({},row,{previousYear:previous?previous.year:null,change,pct});
  });
}
function signed(value){ return (value>0?'+':value<0?'−':'')+U.fmtNum(Math.abs(value)); }
function catchmentSourceNote(){
  const vaultMonths=S.reportVaultSourceMonths?S.reportVaultSourceMonths():[];
  if(vaultMonths.length) return 'Official monthly report rows loaded · read only.';
  const P=LS.privateNames; let connected=false;
  try{ connected=!!(P&&P.connected&&P.connected()); }catch(e){}
  if(!connected) return 'Protected workbook not loaded · showing reports on this device.';
  if(catchmentSourcePromise) return 'Checking the protected workbook · read only.';
  if(catchmentSourceError) return 'Protected workbook unavailable · showing reports on this device.';
  return S.hasReportSource&&S.hasReportSource()?'Protected workbook included · read only.':'Protected workbook history has not loaded yet.';
}
function catchmentBody(){
  const rows=catchmentHistory();
  if(!rows.length){
    const detail=S.reportMonths().some(key=>/^\d{4}-\d{2}$/.test(key))
      ?'Monthly reports are on file, but no annual population value is available. January is preferred; a later-month fallback requires consistent stated workbook values from that year.'
      :'No annual population source is on file yet. January is preferred when a report becomes available.';
    return '<div class="cc-pop-empty"><span class="cc-pop-empty-icon">'+UI.ic('users',18)+'</span><div><b>No annual population history yet</b><p>'+esc(detail)+'</p><a class="cc-more" href="#/reports">Open monthly reports →</a></div></div>';
  }
  const current=rows[rows.length-1], previousYear=current.year-1;
  let change;
  if(current.change===null){
    let reason;
    if(current.population===null) reason=current.populationStatus==='carried'
      ?'A figure carried from '+(current.populationSourceMonth||'an earlier month')+' is not treated as an independent annual baseline.'
      :current.hasJanuaryReport
        ?'No catchment population was recorded in Jan '+current.year+'.'
        :'No January report is loaded for '+current.year+', and no consistent later-month workbook baseline is available.';
    else{
      const previous=rows.find(row=>row.year===previousYear);
      reason=previous&&previous.hasJanuaryReport
        ?'No catchment population is on file for '+populationHistoryLabel(previous)+'.'
        :previous
          ?'No annual population value is available for '+previousYear+'.'
          :'No consecutive annual population baseline is available for '+previousYear+'.';
    }
    change='<b>Not available</b><small>'+esc(reason)+'</small>';
  }else{
    const previous=rows.find(row=>row.year===current.previousYear);
    const comparison=populationHistoryLabel(previous||{year:current.previousYear,annualFallback:false});
    change='<b>'+signed(current.change)+'</b><small>'+(current.pct===null?'Absolute change vs ':signed(current.pct)+'% vs ')+comparison+'</small>';
  }
  const table=rows.map(row=>{
    const population=row.population===null
      ?row.populationStatus==='carried'?'Carried from '+(row.populationSourceMonth||'an earlier month')+' · not annual baseline'
        :row.hasJanuaryReport?'Not recorded':'No January report; no consistent later source'
      :U.fmtNum(row.population);
    const sourceDetails=populationSourceProvenance(row);
    const provenance=sourceDetails||(row.populationStatus==='carried'
      ?'Prior month · '+(row.populationSourceMonth||'source not recorded')
      :row.population!==null?row.populationOrigin==='protected'?'Workbook · tab/cell not recorded'
        :row.populationOrigin==='cloud'?'Cloud · tab/cell not recorded':'Local entry'
      :'—');
    const delta=row.change===null?'Not available':signed(row.change)+(row.pct===null?'':' · '+signed(row.pct)+'%');
    return '<tr><th scope="row">'+esc(populationHistoryLabel(row))+'</th><td class="num">'+population+'</td><td class="num">'+delta+'</td><td>'+esc(provenance)+'</td></tr>';
  }).join('');
  const currentPopulation=current.population===null
    ?current.populationStatus==='carried'?'Carried · not an annual baseline':'Not recorded'
    :U.fmtNum(current.population);
  const currentCaption=current.population===null
    ?(current.hasJanuaryReport?'January report · ':'Annual population · ')+current.year
    :'people · '+current.year;
  const currentSourceDetails=current.annualFallback&&current.annualFallbackSources.length
    ?current.annualFallbackSources.map(source=>[
      source.tab?'Tab '+populationSourceTab(source.tab):'',source.sourceCell?'Cell '+source.sourceCell:''
    ].filter(Boolean).join(' · ')).join('; ')
    :'';
  const currentSource=currentSourceDetails||(current.populationTab||current.populationCell
    ?[current.populationTab?'Tab '+populationSourceTab(current.populationTab):'',current.populationCell?'Cell '+current.populationCell:''].filter(Boolean).join(' · ')
    :current.populationStatus==='carried'
      ?'Carried · '+(current.populationSourceMonth||'source month not recorded')
      :current.hasJanuaryReport
        ?current.populationOrigin==='cloud'?'Source cell not included in official aggregate':'Source cell not recorded'
        :'No January report on file');
  const chart=rows.some(row=>row.population!==null)
    ?'<div class="cc-pop-chart" data-catchment-chart></div>'
    :'<div class="chart-empty">No annual population values are available to chart.</div>';
  return '<div class="cc-pop-overview"><div class="cc-pop-stat cc-pop-current" data-population-current><span>Most recent annual population</span><b>'+currentPopulation+'</b><small>'+currentCaption+'</small>'
    +'<small class="cc-pop-source" data-population-source'+(current.populationCell?' data-population-source-cell="'+esc(current.populationCell)+'"':'')+'>'+esc(currentSource)+'</small></div>'
    +'<div class="cc-pop-stat cc-pop-change"><span>Change from prior year</span>'+change+'</div></div>'
    +chart
    +'<div class="dt-scroll"><table class="cc-table cc-pop-table" aria-label="Annual catchment population by year"><thead><tr><th scope="col">Year / source</th><th scope="col" class="num">Population</th><th scope="col" class="num">Change</th><th scope="col">Source tab / cell</th></tr></thead><tbody>'+table+'</tbody></table></div>'
    +'<p class="cc-pop-caption">January is preferred. If no January report exists, a year is included only when all stated later-month workbook values agree; each contributing source tab and cell is listed. Change is shown only for consecutive years with stated annual values. Carried, blank, conflicting, and missing values are not treated as zero.</p>';
}
function drawCatchmentChart(root){
  const host=root&&root.querySelector('[data-catchment-chart]'); if(!host) return;
  const rows=catchmentHistory();
  const observations=rows.filter(row=>row.population!==null);
  if(!observations.length){ host.innerHTML='<div class="chart-empty">No annual population values are available to chart.</div>'; return; }
  const first=rows[0].year,last=rows[rows.length-1].year;
  const years=Array.from({length:last-first+1},(_,i)=>first+i);
  const byYear=new Map(observations.map(row=>[row.year,row.population]));
  const values=years.map(year=>byYear.has(year)?byYear.get(year):null);
  const lo=Math.min.apply(null,observations.map(row=>row.population)), hi=Math.max.apply(null,observations.map(row=>row.population));
  const padding=Math.max(1,Math.round((hi-lo)*0.18),Math.round(hi*0.01));
  C.line(host,{id:'catchment-population',height:170,labels:years.map(String),min:Math.max(0,lo-padding),max:hi+padding,zeroBase:false,smooth:false,
    aria:'Annual catchment population; January-first with consistent later-month fallback',yFmt:v=>U.fmtNum(Math.round(v)),tipFmt:v=>U.fmtNum(v)+' people',
    series:[{name:'Catchment population',color:'var(--accent)',area:false,values}]});
}
function paintCatchment(root){
  if(!root||!document.body.contains(root)) return;
  const host=root.querySelector('[data-catchment-content]'); if(!host) return;
  host.innerHTML=catchmentBody(); drawCatchmentChart(host);
  const note=root.querySelector('[data-catchment-source-note]'); if(note) note.textContent=catchmentSourceNote();
  layoutDash(root);
}
function catchmentCard(){
  return UI.card({title:'Catchment population',sub:'January-first annual history with consistent later-month fallback',icon:'users',
    tools:'<a class="more" href="#/reports">Monthly reports '+UI.ic('arrow-right',12)+'</a>',
    body:'<div data-catchment-content>'+catchmentBody()+'</div>',
    foot:'<span data-catchment-source-note>'+esc(catchmentSourceNote())+'</span><span>January preferred · source months shown</span>'});
}
function maybeLoadCatchmentSource(root,force){
  const P=LS.privateNames;
  if(!P||!P.connected||!P.loadReportSource) return Promise.resolve(false);
  let connected=false; try{ connected=!!P.connected(); }catch(e){}
  if(!connected) return Promise.resolve(false);
  if(catchmentSourcePromise) return catchmentSourcePromise;
  const now=Date.now();
  if(!force&&S.hasReportSource&&S.hasReportSource()&&!catchmentSourceAttemptAt){ catchmentSourceAttemptAt=now; return Promise.resolve(true); }
  if(!force&&catchmentSourceAttemptAt&&now-catchmentSourceAttemptAt<CATCHMENT_SOURCE_CHECK_MS) return Promise.resolve(false);
  catchmentSourceAttemptAt=now; catchmentSourceError='';
  catchmentSourcePromise=Promise.resolve().then(()=>P.loadReportSource()).then(()=>true)
    .catch(e=>{ catchmentSourceError=e&&e.message?e.message:'Protected workbook history could not be checked'; return false; })
    .finally(()=>{
      catchmentSourcePromise=null;
      const target=document.body.contains(root)?root:(catchmentRoot&&document.body.contains(catchmentRoot)?catchmentRoot:null);
      if(target) paintCatchment(target);
    });
  return catchmentSourcePromise;
}
M.catchmentHistory=catchmentHistory;

/* ——— Quick actions ———————————————————————————————— */
function quickActions(){
  if(!canEdit()) return '<div class="cc-quick cc-quick-readonly"><a class="btn" href="#/samples">Open the register</a><a class="btn" href="#/reports">Monthly report</a></div>';
  const acts=[['referral','New referral','#/samples?new=1','flask-conical'],['receive','Receive sample','#/samples','inbox'],['stock','Log stock','#/stock','package'],['nc','Add NC','#/quality?tab=incidents','shield-alert']];
  return '<nav class="cc-quick" aria-label="Quick actions">'+acts.map(a=>'<a class="cc-quick-btn" data-quick="'+a[0]+'" href="'+a[2]+'">'+U.ic(a[3],18)+'<span>'+a[1]+'</span></a>').join('')+'</nav>';
}

function throughputCard(){
  const thr=S.monthlyThroughput(12);
  const reg=U.sum(thr,d=>d.registered), res=U.sum(thr,d=>d.resulted);
  const cats=S.throughputCats();
  return UI.card({title:'Throughput — registered vs resulted',sub:'Past 12 months · monthly buckets, all referral routes',icon:'chart-line',cls:'gold',
    tools:'<span class="pill teal mono">'+reg+' registered · 12 mo</span>',
    body:'<div class="legend" style="margin-bottom:6px"><span class="lg"><span class="sw" style="background:var(--gold)"></span>Registered</span><span class="lg"><span class="sw" style="background:var(--chart-2)"></span>Resulted</span></div>'
      +'<div id="thrChart"></div>'
      +'<div class="row wrap gap-sm" style="margin-top:10px">'+cats.map(c=>'<span class="chip">'+U.esc(c)+'</span>').join('')+'</div>',
    foot:'<span>Monthly buckets — TB culture and viral load report months after registration, so a slow assay shows as a gap between the two lines</span><span class="mono">'+thr[thr.length-1].registered+' this month</span>'});
}

function eqaCard(){
  const progs=S.eqaPrograms();
  const rows=S.eqaSeries('__all');
  const mean=rows.length?Math.round(U.avg(rows.map(x=>x.score))*10)/10:null;
  return UI.card({title:'EQA performance',sub:'External quality assessment · minimum acceptable '+S.EQA_MIN+'%',icon:'award',
    tools:'<select class="select" id="eqaProgram" aria-label="EQA program" style="height:28px;font-size:11px;width:auto"><option value="__all" selected>All PTs</option>'
      +progs.map(p=>'<option value="'+U.esc(p)+'">'+U.esc(p)+'</option>').join('')+'</select>',
    body:'<div id="eqaChart"></div>'
      +'<div class="legend" style="margin-top:8px"><span class="lg"><span class="sw" style="background:var(--gold)"></span>PT score</span>'
      +'<span class="lg"><span class="sw sq" style="background:var(--pos-soft)"></span>≥ '+S.EQA_MIN+' % acceptable</span>'
      +'<span class="lg" style="margin-left:auto;color:var(--text-faint)">'+(rows.length?rows.length+' round'+(rows.length===1?'':'s')+' scored':'No scored round yet')+'</span></div>',
    foot:'<span>'+(rows.length?'Mean '+mean+'% across '+rows.length+' scored rounds · '+progs.length+' scheme'+(progs.length===1?'':'s')+' represented':'Scores appear as soon as a PT round is reported')+'</span><a class="more" href="#/eqa" style="color:var(--gold)">EQA workspace '+UI.ic('arrow-right',12)+'</a>'});
}

/* Category always comes from the referral catalogue, never from a roster or from
   a stale field on an old record: the test name is looked up in
   catalog.tests and the category is whatever the referral module says it is. */
function referralCat(name){
  const t=(S.db().catalog.tests||[]).find(x=>x.name===name);
  return (t&&t.cat)||'Referral';
}
function tatCard(){
  /* Only referred samples count: in-house bench work is not a referral, so it has
     no place in a referral turnaround card. */
  const samples=S.referredSamples().filter(s=>s.resultedAt);
  const byCat=U.groupBy(samples,s=>referralCat(s.test));
  const items=Object.keys(byCat).map(cat=>{
    const list=byCat[cat];
    const tat=U.avg(list.map(s=>S.tatFor(s).elapsedH));
    const target=U.avg(list.map(s=>S.tatFor(s).targetH));
    return {label:cat,value:Math.round(tat),display:Math.round(tat)+'h',suffix:'avg',target:Math.round(target),tone: tat>target?'amber':'teal', n:list.length};
  }).sort((a,b)=>b.value-a.value).slice(0,7);
  return UI.card({title:'Turnaround by test category',sub:'Referred samples only · category from the referral catalogue',icon:'timer',
    body:'<div id="tatBars"></div>',
    foot:'<span>Target marker shown per category</span><span class="mono">n='+samples.length+'</span>'});
}

function equipmentCard(){
  const eq=S.db().equipment.filter(e=>e.role!=='backup');
  const tone=s=>s==='operational'?'teal':s==='maintenance'?'amber':s==='warning'?'amber':'rose';
  return UI.card({title:'Equipment readiness',sub:'Uptime · next preventive maintenance',icon:'microscope',
    tools:'<a class="more" href="#/equipment" style="color:var(--gold)">All '+eq.length+' '+UI.ic('arrow-right',12)+'</a>',
    body:'<div style="display:flex;flex-direction:column;gap:9px">'+eq.slice(0,4).map(e=>{
      const due=e.nextPM? U.daysBetween(U.todayISO(),e.nextPM):null;
      const oc=(e.services||[]).find(x=>x.shippedOn&&!x.returnedOn);
      const up=(e.uptime==null?100:Number(e.uptime));
      return '<div class="list-row"><div class="fic" style="width:26px;height:26px;border-radius:7px;background:var(--surface-3);display:flex;align-items:center;justify-content:center;color:var(--'+(tone(e.status)==='teal'?'pos':'warn')+')">'+UI.ic('activity',13)+'</div>'
       +'<div class="lr-main"><div class="lr-title truncate">'+U.esc(e.name)+'</div><div class="lr-sub">'+up.toFixed(1)+'% uptime · '+U.esc(e.location)+'</div></div>'
       +'<div style="text-align:right"><span class="pill '+(oc?'rose':tone(e.status))+'">'+(oc?'off site':U.esc(e.status))+'</span><div class="xs '+(due==null?'faint':due<0?'':due<20?'':'faint')+'" style="margin-top:3px;color:'+(due==null?'var(--text-faint)':due<0?'var(--crit)':due<20?'var(--warn)':'var(--text-faint)')+'">'+(due==null?'no PM set':due<0?'overdue':'PM in '+due+'d')+'</div></div></div>';
    }).join('')+'</div>'});
}

function feedCard(){
  return UI.card({title:'Live activity',sub:'Registered and resulted, side by side',icon:'radio',
    tools:'<span class="pill teal"><span class="dot live"></span> live</span>',
    body:'<div class="feed feed-fill" id="liveFeed">'+S.feed().map(f=>'<div class="feed-item"><div class="fic '+f.tone+'">'+UI.ic(f.icon,12)+'</div><div class="grow" style="min-width:0"><div class="ftxt">'+f.text+'</div></div><time>'+U.relTime(f.ts)+'</time></div>').join('')+'</div>'});
}

/* Shift language: no times on the card. During daylight a person on the day
   shift is simply "On day duty"; someone whose night block is tonight is
   "Coming for a night". After 17:00 the night crew reads "On night duty".
   Night first, then the day shift, then authorised leave and people at home. */
function kigaliHour(){ return +new Date().toLocaleString('en-GB',{hour:'2-digit',hour12:false,timeZone:'Africa/Kigali'}); }
function dutyLabel(state,hour,isNight){
  if(state.kind==='leave') return {label:state.label,tone:'amber',rank:3};
  if(state.kind==='training') return {label:'In training',tone:'gold',rank:2};
  if(state.kind==='secondcall') return {label:'Second call · at home',tone:'amber',rank:4};
  if(state.kind==='off') return {label:'At home',tone:'slate',rank:4};
  if(state.kind==='exited') return {label:'Exited',tone:'slate',rank:5};
  const night=state.kind==='night'||state.kind==='daynight';
  if(night) return isNight?{label:'On night duty',tone:'blue',rank:0}:{label:'Coming for a night',tone:'blue',rank:0};
  if(isNight) return {label:'On day duty · back tomorrow',tone:'teal',rank:2};
  return {label:'On day duty',tone:'teal',rank:1};
}
function dutyCard(){
  const iso=U.todayISO();
  const hour=kigaliHour();
  const isNight=hour>=17||hour<8;
  const rows=S.activeStaff().map(s=>{
    let state=S.shiftState(s,iso);
    /* A guessed day off is not evidence: when no working plan covers today the
       contract pattern cannot say someone is at home, so they read as on duty. When
       the plan does cover today it is evidence, and a blank cell on it means the
       person is at home — never day cover. */
    if(state.kind==='off'&&state.source==='pattern'&&!S.planCovers(iso)) state={code:'D',kind:'day',label:'On day duty',tone:'teal',source:'pattern'};
    return {staff:s,state,sh:Object.assign({kind:state.kind},dutyLabel(state,hour,isNight))};
  });
  rows.sort((a,b)=>a.sh.rank-b.sh.rank || a.staff.name.localeCompare(b.staff.name));
  const working=rows.filter(r=>r.sh.rank<=2);
  const away=rows.filter(r=>r.sh.rank>=3);
  const nights=rows.filter(r=>r.sh.label.indexOf('night')>=0).length;
  const source=S.planCovers(iso)?'Working plan':'Contract pattern';
  const row=r=>'<div class="duty-card" data-duty-kind="'+r.state.kind+'">'+U.avatar(r.staff.name,'sm')
    +'<div style="min-width:0;flex:1"><div class="nm truncate">'+U.esc(r.staff.name)+'</div><div class="rl truncate">'+U.esc(r.staff.role)+'</div></div>'
    +'<span class="pill '+r.sh.tone+'"><span class="dot'+(r.sh.rank<=1?' live':'')+'"></span>'+U.esc(r.sh.label)+'</span></div>';
  return UI.card({title:'On duty now',sub:U.fmtDate(iso)+' · '+U.DOWL[U.dow(iso)]+' · '+(isNight?'night':'day')+' · '+source,icon:'users',
    tools:'<a class="more" href="#/roster" style="color:var(--gold)">Roster '+UI.ic('arrow-right',12)+'</a>',
    body:'<div class="row wrap gap-sm" style="margin-bottom:10px">'
      +'<span class="pill teal">'+working.length+' on duty</span>'
      +'<span class="pill blue">'+nights+' on nights</span>'
      +'<span class="pill slate">'+away.length+' away</span>'
      +'</div>'
      +'<div class="on-duty duty-fill" style="align-items:stretch">'+working.map(row).join('')
      +(away.length?'<div class="thread" style="margin:4px 0"></div>'+away.map(row).join(''):'')+'</div>',
    foot:'<span>Night shift is 17:00–08:00 the next day; the day crew is 08:00–17:00.</span><span class="mono">'+working.length+' of '+rows.length+' on duty</span>'});
}

function worklistCard(){
  const active=S.db().samples.filter(s=>!s.resultedAt).sort((a,b)=>{
    const rank=p=>p==='STAT'?0:p==='Follow-up'?1:2;
    return rank(a.priority)-rank(b.priority) || String(a.collectionAt).localeCompare(String(b.collectionAt));
  }).slice(0,6);
  const rows=active.map(s=>{
    const t=S.tatFor(s); const pct=U.clamp(t.ratio*100,2,100);
    const tone=t.breached?'rose':t.ratio>.8?'amber':'teal';
    return '<tr class="prio-'+(s.priority==='STAT'?'stat':s.priority==='Follow-up'?'follow':'routine')+'">'
     +'<td><span class="priority-flag '+(s.priority==='STAT'?'stat':s.priority==='Follow-up'?'follow':'routine')+'">'+(s.priority==='STAT'?'STAT':s.priority==='Follow-up'?'FLW':'RTN')+'</span></td>'
     +'<td><div class="primary-cell"><b class="mono" style="font-size:11.5px">'+U.esc(s.sampleId)+'</b><small>'+U.esc(U.ptName(s))+'</small></div></td>'
     +'<td class="truncate" style="max-width:150px"><span class="small">'+U.esc(s.test)+'</span></td>'
     +'<td><div style="width:78px"><div class="meter '+tone+'"><i style="width:'+pct+'%"></i></div><div class="xs faint" style="margin-top:3px">'+(t.breached?'<span style="color:var(--crit)">breached</span>':Math.round(t.remainingH)+'h left')+'</div></div></td>'
     +'<td><span class="pill '+U.statusTone(s.status)+'">'+U.esc(s.status)+'</span></td>'
     +'<td class="num">'+U.fmtDateShort(s.collectionDate)+'</td></tr>';
  }).join('');
  return '<div class="card table-card"><div class="card-head"><div><div class="card-title">'+UI.ic('clipboard-list',14,'ic')+'Priority worklist</div><div class="card-sub">STAT first, then oldest by collection time</div></div><div class="card-tool"><a class="btn sm" href="#/samples">Open queue '+UI.ic('arrow-right',13)+'</a></div></div>'
   +'<div class="dt-scroll" role="region" aria-label="Priority worklist; scroll horizontally for all columns" tabindex="0"><table class="dt"><thead><tr><th style="width:56px">Pri</th><th>Sample</th><th>Test</th><th>TAT window</th><th>Status</th><th>Collected</th></tr></thead><tbody>'+(rows||'<tr><td colspan="6">'+UI.empty({art:'samples',title:'Worklist clear',body:'Every sample has a result. Register the next referral to begin.'})+'</td></tr>')+'</tbody></table></div></div>';
}

function onboardingCard(){
  const ob=S.settings().onboarding;
  if(ob.dismissed) return '';
  const items=[['importStaff','Import the staff register','6 active staff linked to roles'],['configureTests','Configure the test menu & TAT targets','20 tests · 3 referral routes'],['inviteUsers','Invite the quality officer and bench team','Role-scoped accounts'],['baselineQC','Set baseline QC & Westgard rules','5 analytes · level 2 controls']];
  const done=items.filter(i=>ob[i[0]]).length, pct=Math.round(done/items.length*100);
  return UI.card({title:'Finish setting up',sub:done+' of '+items.length+' complete',icon:'sparkles',cls:'gold',
    body:'<div class="ob-prog"><i style="width:'+pct+'%"></i></div><div style="margin-top:6px">'+items.map(([k,t,s])=>'<div class="ob-item '+(ob[k]?'done':'')+'"><div class="obx">'+UI.ic(ob[k]?'check':'circle-dot',11)+'</div><div class="grow"><div class="obt">'+U.esc(t)+'</div><div class="xs faint">'+U.esc(s)+'</div></div>'+(ob[k]?'':'<button class="btn xs" data-ob="'+k+'">Do it</button>')+'</div>').join('')+'</div>',
    foot:'<button class="btn xs ghost" data-ob-dismiss>Dismiss checklist</button><span class="xs faint">'+pct+'%</span>'});
}

function trustFooter(){
  if(!LS.auth.can('edit')) return '';
  return '<div class="row between wrap" style="margin-top:26px;padding-top:16px;border-top:1px solid var(--border);gap:14px">'
   +'<div class="row wrap" style="gap:7px">'
    +['ISO 15189 aligned','GDPR','HIPAA-ready','Rwanda data residency','AES-256 at rest'].map(t=>'<span class="trust-badge" style="border-color:var(--border);color:var(--text-faint);background:var(--surface-inset)">'+UI.ic('badge-check',11)+U.esc(t)+'</span>').join('')
   +'</div>'
   +'<div class="row gap-sm xs faint"><span>Powered by</span><span style="font-family:var(--font-display);color:var(--text-muted);letter-spacing:-.02em;font-size:12px">Lab <b>Systems</b></span><span>· © 2026 Ruli DH</span></div></div>';
}

/* ——— Masonry layout ————————————————————————————————
   Cards are laid into as many columns as the screen can carry and packed into the
   first free slot, so the page ends level instead of leaving a column of nothing.
   Heights are measured after the cards are in place, then converted into a row
   span on an 8 px row grid; the gap between cards is part of the span. */
let dashOnResize=null, dashRaf=0, dashObserver=null, dashFlowObserver=null, dashWidth=0;
function layoutDash(root){
  const flow=root&&root.querySelector('#dashFlow'); if(!flow) return;
  const cards=Array.prototype.slice.call(flow.children).filter(el=>el.classList.contains('dash-card'));
  if(!cards.length) return;
  const width=flow.clientWidth||root.clientWidth||window.innerWidth||1100;
  dashWidth=width;
  /* Three columns need ~430 px each to stay readable; below 880 px one column is
     the honest layout, not a squeezed pair. */
  const cols=width>=1320?3:width>=880?2:1;
  flow.style.setProperty('--dash-cols',String(cols));
  flow.dataset.cols=String(cols);
  const unit=8, gap=16;
  // 1. column spans first, so every card is measured at its final width
  cards.forEach(card=>{
    const pref=card.getAttribute('data-span')||'';
    /* 'wide' takes two columns; 'half' takes half the row — a short register and the
       activity list hold about that much, and stretching them across a wide screen
       leaves the card looking empty. 'full' is only for a genuinely wide chart. */
    const span=pref==='full'?cols:pref==='half'?Math.max(1,Math.round(cols/2)):pref==='wide'?Math.min(cols,2):1;
    card.style.gridColumn='span '+span;
    card.style.gridRowEnd='auto';
  });
  // 2. one read pass (no thrash), then one write pass
  const heights=cards.map(c=>c.getBoundingClientRect().height||c.offsetHeight||320);
  cards.forEach((card,i)=>{
    const rows=Math.max(2,Math.ceil((heights[i]+gap)/unit));
    card.style.gridRowEnd='span '+rows;
  });
  flow.dataset.height=String(Math.max.apply(null,heights));
}
function watchDashLayout(root){
  if(dashOnResize) window.removeEventListener('resize',dashOnResize);
  dashOnResize=()=>{
    cancelAnimationFrame(dashRaf);
    dashRaf=requestAnimationFrame(()=>{ if(document.body.contains(root)) layoutDash(root); });
  };
  window.addEventListener('resize',dashOnResize);
  // fonts and the first chart paint can change heights after render
  setTimeout(()=>{ if(document.body.contains(root)) layoutDash(root); },180);
  setTimeout(()=>{ if(document.body.contains(root)) layoutDash(root); },900);
  /* If a card grows afterwards — a chart redrawn, a list expanded — re-pack, so the
     row span never falls behind the content and lets cards overlap. */
  if(window.ResizeObserver){
    if(dashObserver) dashObserver.disconnect();
    dashObserver=new window.ResizeObserver(()=>{
      cancelAnimationFrame(dashRaf);
      dashRaf=requestAnimationFrame(()=>{ if(document.body.contains(root)) layoutDash(root); });
    });
    const flow=root.querySelector('#dashFlow');
    if(flow) Array.prototype.forEach.call(flow.children,c=>dashObserver.observe(c));
    /* The content column changes width without a window resize — collapsing the
       rail, turning a module off, opening a drawer — and the packed rows were
       measured at the old width. Watching the flow itself means the cards re-pack
       instead of leaving a column of nothing behind. */
    if(dashFlowObserver) dashFlowObserver.disconnect();
    dashFlowObserver=new window.ResizeObserver(entries=>{
      const w=entries[0]&&entries[0].contentRect?entries[0].contentRect.width:0;
      if(!w || Math.abs(w-dashWidth)<8) return;   // a re-pack must not re-trigger itself
      cancelAnimationFrame(dashRaf);
      dashRaf=requestAnimationFrame(()=>{ if(document.body.contains(root)) layoutDash(root); });
    });
    if(flow) dashFlowObserver.observe(flow);
  }
}
M.layout=layoutDash;

/* ——— Screen ————————————————————————————————————— */
function wireLive(root){
  paintClock(root); paintSync(root);
  timers.push(setInterval(()=>{ if(document.body.contains(root)) paintClock(root); },1000));
  /* Status paints are event-driven; a per-second poll made retries flash in the header. */
  const repaintSync=()=>{ if(document.body.contains(root)) paintSync(root); };
  window.addEventListener('ls:changed',repaintSync); window.addEventListener('ls:saved',repaintSync);
  timers.push({clear(){ window.removeEventListener('ls:changed',repaintSync); window.removeEventListener('ls:saved',repaintSync); }});
  const online=()=>{ if(!document.body.contains(root)) return; paintSync(root); const o=root.querySelector('[data-cc-offline]'); if(o){ o.hidden=navigator.onLine!==false; o.innerHTML='You\'re offline'+offlineTime()+'. Everything you record is kept on this device and syncs when the network returns.'; } root.querySelectorAll('.cc-block').forEach(b=>b.setAttribute('data-offline',navigator.onLine===false?'true':'false')); };
  window.addEventListener('online',online); window.addEventListener('offline',online);
  timers.push({clear(){ window.removeEventListener('online',online); window.removeEventListener('offline',online); }});
  const SY=LS.sync;
  if(SY&&SY.onChange){ const off=SY.onChange(()=>{ if(document.body.contains(root)){ paintSync(root); paintStamps(root); } }); timers.push({clear(){ off(); }}); }
  if(LS.store&&LS.store.subscribe){ const off=LS.store.subscribe(reason=>{
    if(!document.body.contains(root)) return;
    paintStamps(root);
    reason=String(reason||'');
    if(/^report(?:\.|$)/.test(reason)||['import','reset','tab'].includes(reason)){
      if(reason==='report.source'){ catchmentSourceAttemptAt=Date.now(); catchmentSourceError=''; }
      paintCatchment(root);
    }
  }); timers.push({clear(){ off(); }}); }
  const privateSession=()=>{ if(document.body.contains(root)){ catchmentSourceAttemptAt=0; catchmentSourceError=''; paintCatchment(root); maybeLoadCatchmentSource(root,true); } };
  window.addEventListener('ls:private-session',privateSession);
  timers.push({clear(){ window.removeEventListener('ls:private-session',privateSession); }});
  timers.push(setInterval(()=>{ if(document.body.contains(root)) maybeLoadCatchmentSource(root); },60000));
}
/* "Updated … ago" captions follow the clock; they never move the layout. */
function paintStamps(root){ root.querySelectorAll('[data-stamp]').forEach(el=>{ const text='Updated '+ago(el.getAttribute('data-stamp')); if(el.textContent!==text) el.textContent=text; }); }
M.render=function(root,params){
  catchmentRoot=root;
  clearTimers();
  if(dashOnResize){ window.removeEventListener('resize',dashOnResize); dashOnResize=null; }
  M._renderedAt=new Date().toISOString();
  const db=S.db();
  /* Blocks arrive with skeletons, then fill in the next frame so a slow first paint
     shows structure instead of a blank page. Every reader runs inside draw(), so a
     failing block becomes a retry instead of a broken screen. */
  root.innerHTML=header()+offlineStrip()
   +'<section class="cc-block cc-block-strip" data-block="attention" aria-labelledby="ccb-attention"><div class="cc-block-head"><div><h2 id="ccb-attention">Needs attention</h2></div></div>'
   +'<div class="cc-block-body" data-block-body="attention"><div class="cc-skeleton cc-skeleton-chips" aria-hidden="true"><span></span><span></span><span></span></div><span class="sr-only" role="status" aria-live="polite">Loading attention items</span></div><div class="cc-state" data-block-state="attention" hidden></div></section>'
   +block('kpis','Laboratory status',{sub:'Counts from recorded records only',skeletonClass:'cc-skeleton-kpis',skeleton:'<span></span><span></span><span></span><span></span><span></span><span></span>'})
   +'<div class="cc-two">'+block('today','Today',{tools:'<a class="cc-more" href="#/roster">Working plan →</a>',skeletonClass:'cc-skeleton-today',skeleton:'<span></span><span></span><span></span><span></span><span></span>'})
   +block('network','Referral network',{tools:'<a class="cc-more" href="#/samples">All samples →</a>',skeletonClass:'cc-skeleton-table',skeleton:'<span></span><span></span><span></span><span></span><span></span>'})+'</div>'
   +quickActions()
   +'<div class="dash-flow" id="dashFlow">'
     +'<div class="dash-card" data-span="half">'+throughputCard()+'</div>'
     +'<div class="dash-card">'+dutyCard()+'</div>'
     +'<div class="dash-card">'+tatCard()+'</div>'
     +'<div class="dash-card">'+eqaCard()+'</div>'
     +'<div class="dash-card">'+equipmentCard()+'</div>'
     +'<div class="dash-card" data-span="half" data-population-card>'+catchmentCard()+'</div>'
     +'<div class="dash-card" data-span="half">'+worklistCard()+'</div>'
     +'<div class="dash-card" data-span="wide" id="feedCol">'+feedCard()+'</div>'
   +'</div>'
   +(onboardingCard()?'<div style="margin-top:16px" id="obCol">'+onboardingCard()+'</div>':'')
   +trustFooter();
  root.setAttribute('data-route','dash');
  root.querySelectorAll('.cc-block').forEach(b=>b.setAttribute('data-offline',navigator.onLine===false?'true':'false'));
  const fill=()=>{
    if(!document.body.contains(root)) return;
    draw(root,'attention',attention);
    draw(root,'kpis',()=>({html:kpis()}));
    draw(root,'today',()=>({html:todayPanel()}));
    draw(root,'network',referralNetwork);
    paintStamps(root);
    resolvePending(root);
  };
  if(window.requestAnimationFrame) window.requestAnimationFrame(fill); else timers.push(setTimeout(fill,0));
  // chart + action wiring for the detail cards
  const thr=S.monthlyThroughput(12);
  C.line(root.querySelector('#thrChart'),{id:'thr',height:180,series:[
    {name:'Registered',color:'var(--gold)',area:false,values:thr.map(d=>d.registered)},
    {name:'Resulted',color:'var(--chart-2)',area:false,values:thr.map(d=>d.resulted)}
  ],labels:thr.map(d=>d.label),tipFmt:v=>U.fmtNum(v)+' samples',extraTip:i=>'<div class="tr"><span class="k">STAT</span><span class="v">'+thr[i].stat+'</span></div><div class="tr"><span class="k">Gap</span><span class="v">'+(thr[i].registered-thr[i].resulted)+'</span></div>'});
  C.hbars(root.querySelector('#tatBars'),{items:(function(){
    const samples=S.referredSamples().filter(s=>s.resultedAt);
    const byCat=U.groupBy(samples,s=>referralCat(s.test));
    return Object.keys(byCat).map(cat=>{ const list=byCat[cat]; const tat=U.avg(list.map(s=>S.tatFor(s).elapsedH)); const target=U.avg(list.map(s=>S.tatFor(s).targetH));
      return {label:cat,value:Math.round(tat),display:Math.round(tat)+'h',suffix:'avg',target:Math.round(target),tone:tat>target?'amber':'teal'}; }).sort((a,b)=>b.value-a.value).slice(0,7);
  })()});
  const eqaSel=root.querySelector('#eqaProgram');
  const drawEqa=(prog)=>{
    const rows=S.eqaSeries(prog||'__all');
    const host=root.querySelector('#eqaChart'); if(!host) return;
    if(!rows.length){ host.innerHTML='<div class="chart-empty">No PT round has been scored yet. Record a round in the EQA workspace and its score appears here.</div>'; return; }
    C.line(host,{id:'eqa',height:236,labels:rows.map(x=>x.code),yFmt:v=>Math.round(v)+'%',
      series:[{name:'PT score',color:'var(--accent)',values:rows.map(x=>x.score)}],
      bands:[{from:0,to:S.EQA_MIN,color:'rgba(226,109,109,.08)'}],
      min:0,max:100,target:{value:S.EQA_MIN,label:S.EQA_MIN+' % minimum'},
      tipFmt:v=>v+'%',extraTip:i=>'<div class="tr"><span class="k">Scheme</span><span class="v">'+U.esc(rows[i].program)+'</span></div><div class="tr"><span class="k">Reported</span><span class="v">'+U.fmtDate(String(rows[i].at||'').slice(0,10))+'</span></div>'});
  };
  if(eqaSel){ eqaSel.value='__all'; eqaSel.onchange=()=>drawEqa(eqaSel.value); }
  drawEqa('__all');
  const search=root.querySelector('[data-cc-search]'); if(search) search.onclick=()=>{ if(LS.shell&&LS.shell.openPalette) LS.shell.openPalette(); };
  /* Retry is delegated: the buttons are created when a block fills, after this function
     has returned, so a direct handler would miss them. */
  if(!root.dataset.ccRetryWired){ root.dataset.ccRetryWired='1'; root.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-retry-block]'); if(!b) return; setState(root,b.dataset.retryBlock,'skeleton'); fill(); }); }
  // onboarding actions
  U.$$('[data-ob]',root).forEach(b=>b.onclick=()=>{
    S.commit(d=>{ d.settings.onboarding[b.dataset.ob]=true; },{action:'onboarding.step',entity:'settings',detail:'Completed setup step: '+b.dataset.ob});
    UI.toast('Setup step completed',{type:'ok'}); LS.shell.refresh();
  });
  const dis=root.querySelector('[data-ob-dismiss]'); if(dis) dis.onclick=()=>{ S.commit(d=>{ d.settings.onboarding.dismissed=true; },{action:'onboarding.dismiss',entity:'settings'}); LS.shell.refresh(); };

  drawCatchmentChart(root);
  layoutDash(root);
  watchDashLayout(root);
  wireLive(root);
  maybeLoadCatchmentSource(root);
};
M._clear=clearTimers;
})();
