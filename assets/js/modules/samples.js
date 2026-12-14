/* ============================================================================
   MODULE · REFERRED SAMPLES — register wizard, chain of custody, manifest
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.samples=M;
let rootEl=null, st=null, onScroll=null;

/* Only tests that are actually referred. Five bench tests (CBC, Malaria RDT, blood
   slide, fasting glucose, sputum AFB) are never referred anywhere, so they are not
   on this list and cannot be ordered from it. */
const REF={
  'Serum Creatinine':{unit:'µmol/L',lo:53,hi:106,dec:0},
  'ALT (SGPT)':{unit:'U/L',lo:7,hi:45,dec:0},
  'Hemoglobin':{unit:'g/dL',lo:12,hi:17,dec:1},
  'HIV Rapid Test (Determine)':{unit:'',lo:null,hi:null,dec:0},
  'TB Culture':{unit:'',lo:null,hi:null,dec:0}
};
/* Culture and microscopy results are not numbers. They are a call (negative or
   positive) and, when positive, an organism and a susceptibility panel. The drug
   list is the panel the receiving laboratory reports back to us. */
const CULTURE_TESTS={
  'Blood Culture':{drugs:['Ampicillin','Gentamicin','Ceftriaxone','Ciprofloxacin','Meropenem','Vancomycin'],organism:'Staphylococcus aureus'},
  'TB Culture':{drugs:['Rifampicin','Isoniazid','Pyrazinamide','Ethambutol','Streptomycin'],organism:'Mycobacterium tuberculosis'}
};
/* A blood culture is not ordered on its own: Gram Stain and Cytology are done as routine
   with it, on the same specimen, so they join the order and are listed first on the
   manifest — Cytology · Gram Stain · Blood Culture. */
const ROUTINE_WITH={'Blood Culture':['Cytology','Gram Stain']};
const ROUTINE_ORDER=['Cytology','Gram Stain'];
function routineWith(name){ return (ROUTINE_WITH[name]||[]).slice(); }
/* Every test on the order, companions first, then whatever else was ticked. */
function orderedTests(s){
  const list=((s&&s.tests&&s.tests.length?s.tests.slice():[s&&s.test])||[]).filter(Boolean);
  const rank=t=>{ const i=ROUTINE_ORDER.indexOf(t); return i<0?ROUTINE_ORDER.length:i; };
  return list.map((t,i)=>({t,i})).sort((a,b)=>rank(a.t)-rank(b.t)||a.i-b.i).map(x=>x.t);
}
function cultureOf(test){ return CULTURE_TESTS[test]||null; }
function isQualitative(test){ return !!cultureOf(test) || /culture|afb|microscopy/i.test(test||''); }
function hasResultValue(s){ return !!s && s.resultValue!=null && String(s.resultValue).trim()!==''; }
function dateTimeValue(date,time){ return date&&time ? date+'T'+time : ''; }
function parseDateTime(value){
  const raw=value?String(value):'';
  if(!/(?:T| )\d{2}:\d{2}/.test(raw)) return null;
  const d=new Date(raw);
  return Number.isFinite(d.getTime())?d:null;
}
function localDatePart(value){
  if(!value) return '';
  const raw=String(value);
  if(!/(?:T| )\d{2}:\d{2}/.test(raw)) return raw.slice(0,10);
  const d=new Date(raw);
  return Number.isFinite(d.getTime())?U.isoLocal(d):raw.slice(0,10);
}
function localTimePart(value){
  if(!value) return '';
  const raw=String(value);
  if(!/(?:T| )\d{2}:\d{2}/.test(raw)) return '';
  const d=new Date(raw);
  if(!Number.isFinite(d.getTime())) return raw.slice(11,16);
  return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
}
function tatSourceText(s,t,metric){
  if(metric==='referral') return t.started?'Dispatch'+(t.dateOnly?' · date only':''):'No dispatch date recorded';
  if(t.startFrom==='reception') return 'Actual reception'+(s.receivedBy?' · received by '+s.receivedBy:'');
  if(t.estimated) return 'Estimated from report date · set by '+(s.tatReceptionFallbackBy||'staff');
  if(s.tatReceptionFallback==='unknown') return 'Unknown · set by '+(s.tatReceptionFallbackBy||'staff');
  return s.resultedAt?'Unknown · no reception time or choice recorded':'Awaiting actual reception';
}
function tatValueText(t,metric,s){
  if(t.durationAvailable) return Math.round(t.elapsedH)+'h / '+Math.round(t.targetH)+'h target';
  if(t.awaitingDispatch) return 'Awaiting dispatch';
  if(t.awaitingReception) return 'Awaiting reception';
  if(s&&s.resultedAt) return 'Unmeasured';
  return 'Check timestamps';
}
function tatInline(s){
  const referral=S.referralTATFor(s), testing=S.testingLabTATFor(s);
  const line=(label,t,metric)=>'<div class="tat-inline-line"><span>'+label+'</span><b class="mono">'+U.esc(tatValueText(t,metric,s))+'</b>'
    +(t.estimated?'<span class="pill amber">Estimated · '+U.esc(s.tatReceptionFallbackBy||'staff')+'</span>':s.tatReceptionFallback==='unknown'&&metric==='testing'?'<span class="pill slate">Unknown · '+U.esc(s.tatReceptionFallbackBy||'staff')+'</span>':'')
    +'</div>';
  return '<div class="tat-inline">'+line('Referral TAT',referral,'referral')+line('Testing-lab TAT',testing,'testing')+'</div>';
}
function tatDetailCard(title,t,s,metric){
  const tone=!t.durationAvailable?'slate':t.breached?'rose':t.ratio>.8?'amber':'teal';
  const state=!t.durationAvailable?(t.awaitingDispatch?'Not dispatched':t.awaitingReception?'Awaiting reception':s.tatReceptionFallback==='unknown'?'Unknown':s.resultedAt?'Unmeasured':'No clock'):t.breached?'Over target':t.ratio>.8?'At risk':'On track';
  const amount=t.durationAvailable?'<div class="row between" style="margin-top:8px"><span class="xs faint">'+Math.round(t.elapsedH)+'h elapsed</span><span class="xs faint">'+Math.round(t.targetH)+'h target</span></div>'
    :'<div class="hint" style="margin-top:8px">'+U.esc(tatValueText(t,metric,s))+'</div>';
  return '<div class="card" style="margin-bottom:10px"><div class="card-head"><div><div class="card-title">'+title+'</div><div class="card-sub">'+U.esc(tatSourceText(s,t,metric))+'</div></div><span class="pill '+tone+'">'+state+(t.estimated?' · estimated':'')+'</span></div><div class="card-body">'
    +(t.durationAvailable?UI.meter(U.clamp(t.ratio*100,1,100),t.breached?'rose':t.ratio>.8?'amber':'teal',100):'')+amount+'</div></div>';
}
const FILTERS=[
  {k:'all',label:'All samples'},
  {k:'active',label:'Active'},
  {k:'stat',label:'STAT'},
  {k:'overdue',label:'Testing-lab TAT overdue'},
  {k:'rbc',label:'Awaiting RBC'},
  {k:'resulted',label:'Reported'},
  {k:'register',label:'Register data'}
];
function base(){
  if(!st) st={q:'',filter:'all',selected:new Set(),limit:0,sort:'collected',dir:'desc'};
  return st;
}
function filtered(){
  const s=base(), db=S.db();
  let list=db.samples.slice();
  if(s.filter==='active') list=list.filter(x=>!x.resultedAt);
  else if(s.filter==='stat') list=list.filter(x=>x.priority==='STAT'&&!x.resultedAt);
  else if(s.filter==='overdue') list=list.filter(x=>!x.resultedAt&&S.tatFor(x).breached);
  else if(s.filter==='resulted') list=list.filter(x=>!!x.resultedAt);
  else if(s.filter==='rbc') list=list.filter(x=>/NRL|RBC/i.test(x.hospital||''));
  else if(s.filter==='register') list=list.filter(x=>x.source!=='telemetry');
  if(s.q){
    const q=s.q.toLowerCase();
    list=list.filter(x=>[x.sampleId,x.test,x.healthFacility,x.hospital,x.transporter,x.patientId,
      (namesUnlockable()?(S.recordedName(x)||''):'')].join(' ').toLowerCase().indexOf(q)>=0);
  }
  const dir=s.dir==='asc'?1:-1;
  if(s.sort==='collected') list.sort((a,b)=>String(a.collectionAt||a.collectionDate).localeCompare(String(b.collectionAt||b.collectionDate))*dir);
  if(s.sort==='tat') list.sort((a,b)=>(S.tatFor(a).ratio-S.tatFor(b).ratio)*dir);
  if(s.sort==='priority'){ const r=p=>p==='STAT'?0:p==='Follow-up'?1:2; list.sort((a,b)=>(r(a.priority)-r(b.priority))*dir); }
  if(s.sort==='id') list.sort((a,b)=>String(a.sampleId).localeCompare(String(b.sampleId))*dir);
  return list;
}
function datesOf(){
  const d=S.db().samples.map(x=>String(x.collectionDate||x.sentDate||'').slice(0,10)).filter(Boolean).sort();
  return d.length?{oldest:d[0],newest:d[d.length-1]}:{oldest:'',newest:''};
}
function oldestDate(){ return datesOf().oldest; }
function newestDate(){ return datesOf().newest; }
function counts(){
  const db=S.db(); const all=db.samples;
  return {all:all.length, active:all.filter(x=>!x.resultedAt).length, stat:all.filter(x=>x.priority==='STAT'&&!x.resultedAt).length,
    overdue:all.filter(x=>!x.resultedAt&&S.tatFor(x).breached).length, resulted:all.filter(x=>!!x.resultedAt).length,
    rbc:all.filter(x=>/NRL|RBC/i.test(x.hospital||'')).length, register:all.filter(x=>x.source!=='telemetry').length};
}
/* ——— Showing, and recording, the patient names ————————————————
   Two different questions, and they were being answered as one:

     · READING the column — who does this specimen belong to — is the sensitive one.
       It opens for fifteen minutes, every opening is audited, and on a shared bench PC
       it can be set to ask for the password again (Security Center).
     · RECORDING a name — typing what is on the request form — is ordinary work. It used
       to be refused unless the column happened to be open, which is why a name typed at
       registration was silently thrown away. It is always allowed now, for any signed-in
       member of staff, and it always lands in the name store. */
function namesUnlockable(){ return LS.auth.can('patient_names'); }
function nameCell(s){
  if(!namesUnlockable()) return '<span class="xs faint" title="Visible to laboratory staff only">'+U.CONFIDENTIAL+'</span>';
  if(LS.auth.namesOpen()){
    const n=S.patientName(s);
    return n?'<span class="small">'+U.esc(n)+'</span>'
      :'<button class="btn xs" data-name-add="'+U.esc(s.id)+'">'+UI.ic('plus',11)+'Record name</button>';
  }
  return '<span class="xs faint">•••• hidden</span>';
}
function namesButton(){
  if(!namesUnlockable() || (LS.auth.user&&LS.auth.user.id==='u1')) return '';
  const open=LS.auth.namesOpen();
  return '<button class="btn sm" data-names-toggle>'
    +UI.ic(open?'eye-off':'eye',13)+(open?' Hide names':' Show names')+'</button>';
}
/* Private name connection uses a separate real Supabase account, not the local app login. */
function privateNamesModal(){
  const P=LS.privateNames;
  if(!P||!LS.auth.user||LS.auth.user.id!=='u1') return;
  if(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff'){
    UI.modal({title:'Private patient names',width:'min(560px,100%)',
      sub:'Separate private-name sync is deferred from Phase 1.',
      body:'<div class="hint">Private-name sign-in is not available in this build. No private-project email, password, or Auth token will be sent from this browser. Names already saved on this device are left untouched.</div>',
      foot:'<button class="btn" data-close>Close</button>'});
    return;
  }
  const list=P.conflicts();
  const rows=list.map(c=>'<div style="border-top:1px solid var(--border);padding:10px 0">'
    +'<b>Sample '+U.esc(c.sampleId)+'</b>'
    +(c.remote===null?'<p class="small">The shared copy changed during sync. Press Check now to review it.</p>'
      :'<p class="small">On this device: <b>'+U.esc(c.local)+'</b><br>Private copy: <b>'+U.esc(c.remote)+'</b></p>'
      +(c.previous&&c.previous.length?'<p class="small">Earlier device value(s): <b>'+c.previous.map(U.esc).join(' · ')+'</b>. Check the request form before choosing.</p>':'')
      +'<div class="row gap-sm">'+(!P.isMissingName(c.local)?'<button class="btn xs" data-pn-local="'+U.esc(c.id)+'">Use device name</button>':'')
      +(!P.isMissingName(c.remote)?'<button class="btn xs" data-pn-remote="'+U.esc(c.id)+'">Use private copy</button>':'')+'</div>')+'</div>').join('');
  UI.modal({title:'Private patient names',width:'min(650px,100%)',
    sub:'A separate Supabase project for patient names. The register continues using its existing project.',
    body:'<div class="hint" style="margin-bottom:12px">'+U.esc(P.status())+'</div>'
      +(P.connected()?'':'<div class="field"><label>Private project email</label><input class="input" id="pnEmail" type="email" autocomplete="username"></div>'
        +'<div class="field"><label>Private project password</label><input class="input" id="pnPassword" type="password" autocomplete="current-password"></div>'
        +'<p class="xs faint">This is your Supabase Authentication user, not your Supabase dashboard password. The password is not saved. You will sign in again after a reload or session expiry.</p>')
      +(list.length?'<p class="small"><b>Check the request form before choosing a name.</b> Neither version is silently discarded.</p>'+rows:'')
      +'<p class="xs faint">Names stay on this device as well. The ordinary register backup does not include them. The existing register queue is separate.</p>',
    foot:'<button class="btn" data-close>Close</button>'+(P.connected()?'<button class="btn" data-pn-disconnect>Disconnect</button><button class="btn primary" data-pn-sync>Check now</button>':'<button class="btn primary" data-pn-login>Sign in &amp; sync names</button>'),
    onMount:(el,close)=>{
      const run=async(button,fn)=>{button.disabled=true;try{const r=await fn();close();UI.toast(r&&r.conflicts?r.conflicts+' name conflict(s) need review':'Private names checked',{type:r&&r.conflicts?'warn':'ok',duration:7000});LS.shell.refresh();if(r&&r.conflicts)privateNamesModal();}catch(e){UI.toast(e.message||'Private names could not sync',{type:'err',duration:8000});}finally{button.disabled=false;}};
      const login=el.querySelector('[data-pn-login]');if(login)login.onclick=()=>{const email=el.querySelector('#pnEmail').value, field=el.querySelector('#pnPassword'), password=field.value;field.value='';run(login,()=>P.signIn(email,password));};
      const sync=el.querySelector('[data-pn-sync]');if(sync)sync.onclick=()=>run(sync,()=>P.sync());
      const dis=el.querySelector('[data-pn-disconnect]');if(dis)dis.onclick=()=>{P.signOut();close();LS.shell.refresh();};
      el.querySelectorAll('[data-pn-local]').forEach(b=>b.onclick=()=>run(b,()=>P.resolve(b.dataset.pnLocal,'local')));
      el.querySelectorAll('[data-pn-remote]').forEach(b=>b.onclick=()=>run(b,()=>P.resolve(b.dataset.pnRemote,'remote')));
    }});
}
M.privateNamesModal=privateNamesModal;   /* the Reports screen opens the same sign-in */
/* Historical NRL reports are deliberately separate from the public sample register. */
function privateResultsModal(){
  const P=LS.privateNames;
  if(!P||!P.connected()){ UI.toast('Connect private names first to open protected results.',{type:'warn'}); return; }
  UI.modal({title:'Protected NRL results',width:'min(850px,100%)',
    sub:'Historical reports · visible only while your private session is active. Online access required.',
    body:'<div data-private-results role="status">Loading protected results…</div>',
    onMount:async el=>{
      const host=el.querySelector('[data-private-results]');
      const timer=setInterval(()=>{
        if(!el.isConnected){clearInterval(timer);return;}
        if(!P.connected()){host.textContent='Private session ended. Connect again to view results.';clearInterval(timer);}
      },1000);
      try{
        const rows=await P.referralResults();
        if(!el.isConnected||!P.connected()) return;
        host.innerHTML=rows.length?rows.map(x=>{
          const r=x.report, lines=[['Patient',r.patient_name],['Patient identifier',r.patient_id],['Date of birth',r.date_of_birth],['Sex',r.sex],['Specimen',r.specimen],['Test',r.test],['Collected',r.collection_date],['Received by NRL',r.received_date],['Tested',r.tested_date],['Reviewed',r.reviewed_date],['Result',r.result],['Interpretation',r.interpretation],['Source',r.source]];
          return '<article style="border-top:1px solid var(--border);padding:12px 0"><b>Sample '+U.esc(x.sample_id)+'</b>'+lines.filter(v=>v[1]!=null&&v[1]!=='').map(v=>'<div class="small"><b>'+U.esc(v[0])+':</b> '+U.esc(String(v[1]))+'</div>').join('')+'</article>';
        }).join(''):'<p>No protected reports have been imported yet.</p>';
      }catch(e){ if(el.isConnected) host.textContent=e.message||'Protected results could not be loaded.'; }
    }});
}
/* The name of a specimen for anything that has to identify it — the record view, the
   printed manifest, an export. Recorded names come from the device name store and need no
   unlock; a visitor still gets the mask, and where no name was ever recorded the old
   behaviour stands (a dash for staff, Confidential for everyone else). */
function patientNameFor(s){ return S.recordedName(s)||U.ptName(s); }
function openNamesNow(by){
  LS.auth.openNames();
  S.audit({action:'sample.names_open',entity:'samples',
    detail:'Patient names shown to '+by.name+' ('+by.role+') for fifteen minutes'});
  UI.toast('Names shown for fifteen minutes',{type:'ok'});
  LS.shell.refresh();
}
function namesModal(){
  if(!namesUnlockable()) return UI.toast('Patient names are for laboratory staff','warn');
  if(LS.auth.namesOpen()){
    LS.auth.closeNames();
    S.audit({action:'sample.names_hide',entity:'samples',detail:'Patient names hidden again'});
    UI.toast('Names hidden',{type:'ok'}); LS.shell.refresh(); return;
  }
  /* The default: one press. The account is already identified and the session is open;
     asking again is only worth it on a machine other people can walk up to. */
  if(!LS.auth.askNamesPassword()) return openNamesNow(LS.auth.user);
  UI.modal({title:'Show patient names',sub:'This device is set to ask for your password again.',
    body:'<div class="hint" style="margin-bottom:12px">Names are kept apart from the register: they never travel to the shared copy. They will show for fifteen minutes, and each time they are opened the audit trail records it.</div>'
      +'<div class="form-grid"><div class="field"><label>Username</label><input class="input" id="nmUser" value="'+U.esc(LS.auth.user.username||'')+'" readonly style="opacity:.7"></div>'
      +'<div class="field"><label>Password</label><input class="input" id="nmPass" type="password" autocomplete="current-password"></div></div>'
      +'<div class="hint" id="nmErr" style="margin-top:8px;color:var(--crit);display:none"></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-unlock>'+UI.ic('eye',14)+'Show names</button>',
    onMount:(el,close)=>{
      const fail=m=>{ const x=el.querySelector('#nmErr'); x.style.display=''; x.textContent=m; };
      const go=async()=>{
        /* The password check derives PBKDF2 now, so it answers a beat later — the
           modal just waits for the yes or no. */
        const res=await LS.auth.verifyCredentials(LS.auth.user.username,el.querySelector('#nmPass').value);
        if(!res.ok){
          return fail(res.reason+' If you changed your password in Security Center on an older build, it was not being saved — set it once more in Security Center, then try again.');
        }
        close(); openNamesNow(res.user);
      };
      el.querySelector('[data-unlock]').onclick=go;
      el.querySelector('#nmPass').onkeydown=ev=>{ if(ev.key==='Enter') go(); };
      setTimeout(()=>{ const p=el.querySelector('#nmPass'); if(p) p.focus(); },120);
    }});
}
/* ——— Recording the names of orders that have none —————————————
   The names of the past cannot be invented, but they can be typed in one sitting
   instead of one drawer at a time: every order in the current filter that has no name
   gets a line here, and one press saves them all. */
function recordNamesBulk(){
  if(!LS.auth.user||LS.auth.isVisitor()) return UI.toast('Sign in to record patient names','warn');
  const missing=filtered().filter(s=>!S.recordedName(s));
  const list=missing.slice(0,120);
  if(!list.length) return UI.toast('Every order in this list already has a name',{type:'ok'});
  const row=s=>'<div class="row" style="gap:9px;padding:7px 0;border-bottom:1px solid var(--border)">'
    +'<span class="mono xs" style="width:150px;flex:0 0 auto">'+U.esc(s.sampleId)+'</span>'
    +'<span class="xs faint" style="width:150px;flex:0 0 auto">Patient ID: '+U.esc(s.patientId||'not recorded')+'<br>'+U.esc(s.test||'')+'</span>'
    +'<input class="input" data-nm-for="'+U.esc(s.id)+'" placeholder="MUKAMANA Alice" autocomplete="off" style="flex:1;min-width:130px">'
    +'</div>';
  UI.modal({title:'Record patient names',width:'min(720px,100%)',
    sub:list.length+' of '+missing.length+' orders without a name on this filter — match the patient ID to the request form, then save. Save this batch to see the next.',
    body:'<div class="hint" style="margin-bottom:10px">Names are kept separately from the register. Kelvin can connect the private names store to sync them. The normal register export does not include names. They print on the referral manifest.</div>'
      +'<div style="max-height:52vh;overflow:auto">'+list.map(row).join('')+'</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save-all>'+UI.ic('check',14)+'Save names</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save-all]').onclick=()=>{
        let n=0, failed=0;
        el.querySelectorAll('[data-nm-for]').forEach(inp=>{
          const v=(inp.value||'').trim(); if(!v) return;
          if(S.setPatientName(inp.dataset.nmFor,v,{actor:LS.auth.user.name})) n++; else failed++;
        });
        if(failed) return UI.toast(failed+' name(s) could not be saved on this device. Check storage and retry; the form remains open.',{type:'err',duration:8000});
        if(!n) return UI.toast('No name was typed','warn');
        S.audit({action:'sample.name_recorded',entity:'samples',detail:n+' patient name'+(n===1?'':'s')+' recorded'});
        S.save(true); close(); UI.toast(n+' name'+(n===1?'':'s')+' recorded',{type:'ok'});
        LS.shell.refresh();
      };
      setTimeout(()=>{ const f=el.querySelector('[data-nm-for]'); if(f) f.focus(); },120);
    }});
}
function rowHTML(s,sel){
  const pri=s.priority==='STAT'?'stat':s.priority==='Follow-up'?'follow':'routine';
  const label=s.priority==='STAT'?'STAT':s.priority==='Follow-up'?'FLW':'RTN';
  const tatCell=tatInline(s);
  return '<tr class="prio-'+pri+(sel.has(s.id)?' selected':'')+'" data-row="'+s.id+'">'
   +'<td style="width:34px"><span class="checkbox '+(sel.has(s.id)?'on':'')+'" data-check="'+s.id+'">'+UI.ic('check',10)+'</span></td>'
   +'<td style="width:58px"><span class="priority-flag '+pri+'">'+label+'</span></td>'
   +'<td><div class="primary-cell"><b class="mono" style="font-size:11px;letter-spacing:-.01em">'+U.esc(s.sampleId)+'</b>'
      +'<small>'+U.esc(U.ptName(s))
      +(s.patientId?' · PID '+U.esc(s.patientId):'')
      +(s.sex?' · '+U.esc(s.sex):'')
      +(s.dob?' · born '+U.fmtDate(s.dob):(s.age!==''&&s.age!=null?' · '+U.esc(String(s.age))+'y':''))
      +'</small></div></td>'
   +'<td class="hide-sm">'+nameCell(s)+'</td>'
   +'<td><span class="small truncate" style="display:block;max-width:150px">'+U.esc(s.test)+'</span><span class="xs faint mono">'+U.esc(s.testCode||'')+'</span></td>'
   +'<td class="hide-sm"><span class="small truncate" style="display:block;max-width:130px">'+U.esc(s.healthFacility||s.healthCenter||'—')+'</span><span class="xs faint truncate" style="display:block;max-width:130px">'+U.esc(s.hospital||'Ruli DH')+'</span></td>'
   +'<td><span class="pill '+U.statusTone(s.status)+'">'+U.esc(s.status)+'</span></td>'
   +'<td>'+tatCell+'</td>'
   +'<td class="hide-lg">'+(s.flag?'<span class="pill rose">'+U.esc(s.flag)+'</span>':'<span class="xs faint">—</span>')+'</td>'
   +'<td class="hide-sm">'+UI.audit({by:s.collector||'Register',date:s.collectionDate})+(s.editedAt?' <span class="pill amber" data-tip="Edited '+U.fmtDT(s.editedAt)+' by '+U.esc(s.editedBy||'')+'">'+UI.ic('pencil',9)+'</span>':'')+'</td>'
   +'<td style="width:60px"><span class="row" style="gap:2px"><button class="icon-btn row-actions" style="width:26px;height:26px" data-edit="'+s.id+'" aria-label="Edit sample">'+UI.ic('pencil',13)+'</button><button class="icon-btn row-actions" style="width:26px;height:26px" data-open="'+s.id+'" aria-label="Open sample">'+UI.ic('chevron-right',14)+'</button></span></td></tr>';
}
function tableHTML(){
  /* The register is the whole register: every order of every month is drawn, newest first.
     `st.limit` still exists for a very large register, but its default is "everything". */
  const s=base(); const list=filtered(); const shown=(s.limit&&s.limit<list.length)?list.slice(0,s.limit):list; const cnt=counts();
  const rows=shown.map(x=>rowHTML(x,s.selected)).join('');
  const bulk=s.selected.size? '<div class="bulkbar">'+UI.ic('layers',13)+'<b>'+s.selected.size+' selected</b><span class="faint">·</span><button class="btn xs" data-bulk-manifest>Add to manifest</button><button class="btn xs" data-bulk-export>Export selection</button>'+(LS.auth.can('delete')?'<button class="btn xs danger" data-bulk-delete>'+UI.ic('trash-2',12)+' Delete selected</button>':'')+'<button class="btn xs ghost" data-bulk-clear>Clear</button><span class="grow"></span><span class="xs faint">Chain of custody preserved</span></div>':'';
  return '<div class="card table-card">'
   +'<div class="toolbar">'
     +'<div class="searchbox">'+UI.ic('search',15)+'<input class="input" id="smpSearch" placeholder="Search sample ID, patient, facility…" value="'+U.esc(s.q)+'"></div>'
     +'<div class="filters">'+FILTERS.map(f=>'<button class="filter-tab '+(s.filter===f.k?'on':'')+'" data-filter="'+f.k+'">'+f.label+'<span class="cnt">'+cnt[f.k]+'</span></button>').join('')+'</div>'
     +'<span class="grow"></span>'
     +'<div class="row gap-sm">'
     +(namesUnlockable()?'<button class="btn sm" data-names-bulk title="Record the names of orders that have none">'+UI.ic('pencil',13)+' Record names'+(function(){ const miss=S.db().samples.filter(x=>!S.recordedName(x)).length; return miss?(' · '+miss):''; })()+'</button>':'')
       +(LS.privateNames&&LS.auth.user&&LS.auth.user.id==='u1'?'<button class="btn sm" data-private-names title="Sign in to the separate patient name store">Private names</button><button class="btn sm" data-private-results-open>Protected NRL results</button>':'')
       +(LS.privateNames&&LS.auth.user&&LS.auth.user.id==='u1'?'<span class="xs faint" data-private-status>'+U.esc(LS.privateNames.status())+'</span>':'')
       +namesButton()
       +'<button class="btn sm" data-saved>'+UI.ic('book-marked',13)+' Saved views</button>'
       +'<button class="btn sm" data-export>'+UI.ic('download',13)+'<span class="hide-sm">Export</span></button>'
       +'<button class="btn primary sm" data-new>'+UI.ic('plus',14)+'<span class="hide-sm">New sample</span></button>'
     +'</div>'
   +'</div>'
   +bulk
   +'<div class="dt-scroll" id="smpScroll"><table class="dt" id="smpTable">'
   +'<thead><tr><th style="width:34px"></th><th style="width:58px">Pri</th><th data-sort="id" class="sortable"><span class="sort">Sample '+UI.ic('chevron-down',10)+'</span></th><th class="hide-sm">Patient name</th><th>Test</th><th class="hide-sm">Origin → laboratory</th><th>Status</th><th data-sort="tat" class="sortable"><span class="sort">Referral TAT (dispatch → result)<br>Testing-lab TAT (reception → result) '+UI.ic('chevron-down',10)+'</span></th><th class="hide-lg">Flag</th><th class="hide-sm">Audit</th><th></th></tr></thead>'
   +'<tbody id="smpBody">'+(rows||'<tr><td colspan="11">'+UI.empty({art:'samples',title: s.q?'No samples match “'+U.esc(s.q)+'”':'Nothing in this view',body: s.q?'Try a sample ID, patient surname or facility. Filters stay shareable by URL.':'Register a sample to begin the chain of custody. Every registration is stamped to the audit trail.',action:'<button class="btn primary" data-new>'+UI.ic('plus',14)+' Register sample</button>'})+'</td></tr>')+'</tbody></table>'
   +'<div id="smpMore" style="padding:10px 14px;text-align:center">'+(shown.length<list.length?'<button class="btn sm" data-more>Show the remaining '+(list.length-shown.length)+'</button>':'')
     +'<div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><span class="pill slate mono">'+list.length+' order'+(list.length===1?'':'s')+' shown</span>'
       +'<span class="pill slate">all time</span>'
       +'<span class="xs faint">sorted by '+(s.sort==='tat'?'Testing-lab TAT pressure':'newest collection')+'</span></div>'
     +'<div class="xs faint" style="margin-top:6px">'+S.db().samples.length+' referred samples on the register — every order ever recorded on this device or pulled from the shared copy, from '+U.fmtDate(oldestDate())+' to '+U.fmtDate(newestDate())+'. Nothing is generated and nothing is hidden.</div></div>'
   +'</div></div>';
}

/* ——— Referral network: the partner laboratories, editable ———————— */
function labName(l){ return typeof l==='string'?l:(l&&l.name)||''; }
function labs(){ const db=S.db(); return db.catalog.hospitals||[]; }
function retiredLabs(){ return (S.db().catalog.retiredHospitals||[]); }
function restoreLabEntry(id){
  S.commit(d=>{
    const rec=(d.catalog.retiredHospitals||[]).find(x=>x.id===id); if(!rec) return;
    d.catalog.hospitals=d.catalog.hospitals||[];
    d.catalog.hospitals.push({id:rec.id,name:rec.name,type:rec.type||'Hospital'});
    d.catalog.retiredHospitals=(d.catalog.retiredHospitals||[]).filter(x=>x.id!==id);
  },{action:'samples.lab.restore',entity:'catalog',entityId:id,detail:'Laboratory restored to the referral network'});
  UI.toast('Laboratory restored',{type:'ok'}); LS.shell.refresh();
}
function usedLabs(){
  const cnt={};
  S.db().samples.forEach(s=>{ const h=s.hospital||'Ruli DH'; cnt[h]=(cnt[h]||0)+1; });
  return cnt;
}
function referralPanel(){
  const referral=S.referralTAT(12), testing=S.testingLabTAT(12);
  const byReferral=new Map(referral.map(x=>[x.lab,x])), byTesting=new Map(testing.map(x=>[x.lab,x]));
  const labs=Array.from(new Set(referral.concat(testing).map(x=>x.lab)));
  const total=U.sum(referral,r=>r.registered);
  const rate=row=>row&&row.compliance!=null?row.compliance+'% on time · avg '+row.avgH+'h · n='+row.timedResulted
    :row&&row.resulted?'unmeasured':'no report yet';
  const tone=row=>!row||row.compliance==null?'slate':row.compliance>=90?'teal':row.compliance>=70?'amber':'rose';
  return UI.card({title:'Referral network',sub:'Two separate turnaround clocks · receiving laboratories · last 12 months',icon:'truck',
    tools:'<button class="btn xs" data-edit-labs>'+UI.ic('pencil',12)+'Edit</button>',
    body:'<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">'
      +'<span class="pill gold">'+total+' referred</span><span class="pill slate">'+labs.length+' route'+(labs.length===1?'':'s')+'</span></div>'
      +'<div style="display:flex;flex-direction:column;gap:12px">'+labs.map(lab=>{
        const r=byReferral.get(lab), t=byTesting.get(lab), registered=r?r.registered:t.registered;
        const reported=Math.max(r?r.resulted:0,t?t.resulted:0), open=Math.max(r?r.open:0,t?t.open:0);
        return '<div class="network-tat-row"><div class="row between" style="margin-bottom:5px"><span class="small truncate">'+U.esc(lab)+'</span><span class="xs faint">'+registered+' registered · '+reported+' reported'+(open?' · '+open+' open':'')+'</span></div>'
          +'<div class="network-tat-metric"><span>Referral TAT (dispatch to result)</span><span class="pill '+tone(r)+' mono">'+U.esc(rate(r))+'</span></div>'
          +'<div class="network-tat-metric"><span>Testing-lab TAT (reception to result)</span><span class="pill '+tone(t)+' mono">'+U.esc(rate(t))+(t&&t.estimatedResulted?' · '+t.estimatedResulted+' estimated':'')+'</span></div>'
          +'<div class="xs faint">'+(t&&t.unknownResulted?t.unknownResulted+' result(s) have unknown reception basis · ':'')
            +(r&&r.dateOnlyResulted?r.dateOnlyResulted+' dispatch date-only result(s) · ':'')+'Each rate uses only measured reports and each test’s saved target.</div></div>';
      }).join('')
      +(labs.length?'':'<p class="xs faint">No referred sample is on the register yet. Register one and it will appear here.</p>')+'</div>',
    foot:'<button class="btn xs" data-edit-labs>'+UI.ic('settings-2',12)+'Manage laboratories</button><span class="xs faint">Referral TAT starts at dispatch; Testing-lab TAT starts at actual reception unless its saved basis is estimated/unknown.</span>'});
}

/* Dual, explicitly labelled TAT rates by receiving laboratory. */
function tatByLabCard(){
  const referral=S.referralTAT(12), testing=S.testingLabTAT(12);
  const byReferral=new Map(referral.map(x=>[x.lab,x])), byTesting=new Map(testing.map(x=>[x.lab,x]));
  const labs=Array.from(new Set(referral.concat(testing).map(x=>x.lab)));
  const metricCell=(row,kind)=>{
    if(!row||!row.timedResulted) return '<span class="xs faint">'+(row&&row.resulted?'not measurable':'—')+'</span>';
    const tone=row.compliance>=90?'teal':row.compliance>=70?'amber':'rose';
    const detail='avg '+row.avgH+'h · n='+row.timedResulted+(kind==='testing'&&row.estimatedResulted?' · '+row.estimatedResulted+' estimated':'')
      +(kind==='referral'&&row.dateOnlyResulted?' · '+row.dateOnlyResulted+' dispatch date-only':'');
    return '<div class="tat-table-metric"><span class="pill '+tone+' mono">'+row.compliance+'% on time</span><small>'+detail+'</small></div>';
  };
  return UI.card({title:'Referral and testing-lab TAT by receiving laboratory',sub:'Rolling 12 months · reported results only · unmeasured reports stay visible, not scored as zero',icon:'timer',
    tools:'<span class="pill slate">12 months</span>',
    body:'<div class="dt-scroll" style="max-height:none"><table class="dt"><thead><tr><th>Receiving laboratory</th><th class="num">Registered</th><th class="num">Reported</th><th>Referral TAT (dispatch to result)</th><th>Testing-lab TAT (reception to result)</th></tr></thead><tbody>'
      +labs.map(lab=>{
        const r=byReferral.get(lab), t=byTesting.get(lab), registered=r?r.registered:t.registered;
        const reported=Math.max(r?r.resulted:0,t?t.resulted:0);
        return '<tr><td><div class="primary-cell"><b>'+U.esc(lab)+'</b><small>'+reported+' of '+registered+' reported</small></div></td>'
          +'<td class="num">'+registered+'</td><td class="num">'+reported+'</td>'
          +'<td>'+metricCell(r,'referral')+'</td><td>'+metricCell(t,'testing')+'</td></tr>';
      }).join('')
      +(labs.length?'':'<tr><td colspan="5" class="xs faint" style="padding:16px">No referred samples in the last 12 months.</td></tr>')
      +'</tbody></table></div>',
    foot:'<span>Testing-lab TAT estimates are marked and counted separately; Unknown reception choices are excluded from that measured rate.</span><span class="mono">'+U.sum(referral,r=>r.registered)+' referrals</span>'});
}

/* Monthly registered vs reported for referred samples — the honest register, not telemetry. */
function throughputMini(){
  const series=[];
  for(let i=11;i>=0;i--){
    const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()-i);
    const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    const rows=S.referredSamples().filter(x=>String(x.collectionDate||'').slice(0,7)===key);
    series.push({label:U.M3[d.getMonth()],registered:rows.length,resulted:rows.filter(x=>x.resultedAt).length});
  }
  const max=Math.max.apply(null,series.map(x=>Math.max(x.registered,x.resulted)).concat([1]));
  return UI.card({title:'Registered vs reported',sub:'Referred samples only · last 12 months',icon:'chart-line',
    tools:'<span class="pill slate mono">'+U.sum(series,x=>x.registered)+' registered</span>',
    body:series.map(x=>'<div style="margin-bottom:8px"><div class="row between"><span class="xs faint mono">'+x.label+'</span><span class="xs faint">'+x.registered+' / '+x.resulted+'</span></div>'
      +'<div class="row gap-sm" style="margin-top:3px"><div class="grow" style="height:5px;border-radius:99px;background:var(--surface-3)"><div style="height:100%;width:'+Math.round(x.registered/max*100)+'%;background:var(--gold);border-radius:99px"></div></div>'
      +'<div class="grow" style="height:5px;border-radius:99px;background:var(--surface-3)"><div style="height:100%;width:'+Math.round(x.resulted/max*100)+'%;background:var(--teal-400);border-radius:99px"></div></div></div></div>').join(''),
    foot:'<span><b>Registered</b> gold · <b>Reported</b> teal · a gap means the report has not been recorded</span><span class="mono">'+U.sum(series,x=>x.resulted)+' reported</span>'});
}

function retiredBlock(){
  const list=retiredLabs();
  if(!list.length) return '<div class="xs faint">No laboratory has been removed from the network.</div>';
  return '<div class="eyebrow" style="margin-bottom:6px">Removed from the network</div>'
    +list.map(l=>'<div class="list-row" style="padding:5px 0"><div class="lr-main"><div class="lr-title" style="font-size:11.6px">'+U.esc(l.name)+'</div>'
      +'<div class="lr-sub">'+U.esc(l.type||'Hospital')+(l.samples?' · '+l.samples+' sample'+(l.samples===1?'':'s')+' still name it':'')+'</div></div>'
      +'<button class="btn xs" data-lab-restore="'+l.id+'">'+UI.ic('rotate-ccw',11)+'Restore</button></div>').join('');
}
function labEditor(){
  if(!LS.auth.guard('edit')) return;
  const cnt=usedLabs();
  const rowHtml=(l)=>'<div class="row gap-sm" data-lab-row>'
    +'<input type="hidden" data-lab-id value="'+U.esc((l&&l.id)||'')+'">'
    +'<input class="input grow" data-lab-name value="'+U.esc(l?labName(l):'')+'" placeholder="Laboratory name">'
    +'<input class="input mono" data-lab-type value="'+U.esc(l?l.type||'Hospital':'Hospital')+'" placeholder="Type" style="max-width:130px">'
    +'<span class="pill slate mono" data-lab-count>'+((l&&cnt[labName(l)])||0)+'</span>'
    +'<button class="icon-btn" data-lab-del style="width:30px;height:30px" aria-label="Remove">'+UI.ic('trash-2',13)+'</button></div>';
  UI.modal({title:'Referral network',sub:'Rename a laboratory to fix a misspelling — every sample that names it is re-pointed. Routes can be added or removed.',width:'min(680px,100%)',
    body:'<div id="labRows" style="display:flex;flex-direction:column;gap:8px">'+labs().map(rowHtml).join('')+'</div>'
      +'<button class="btn xs" data-lab-add style="margin-top:10px">'+UI.ic('plus',12)+'Add laboratory</button>'
      +'<div class="hint" style="margin-top:10px">Edits apply to the sample register, the referral wizard and every manifest that names the laboratory.</div>'
      +'<div id="labRetired" style="margin-top:14px">'+retiredBlock()+'</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save-labs>'+UI.ic('check',15)+'Save network</button>',
    onMount:(el,close)=>{
      const bindDel=()=>el.querySelectorAll('[data-lab-del]').forEach(b=>b.onclick=()=>b.closest('[data-lab-row]').remove());
      bindDel();
      const bindRestore=()=>el.querySelectorAll('[data-lab-restore]').forEach(b=>b.onclick=()=>{
        const rec=retiredLabs().find(x=>x.id===b.dataset.labRestore); if(!rec) return;
        el.querySelector('#labRows').insertAdjacentHTML('beforeend',rowHtml({id:rec.id,name:rec.name,type:rec.type||'Hospital'}));
        bindDel(); b.closest('.list-row').remove(); UI.toast(rec.name+' queued for restore — save the network',{type:'info'});
      });
      bindRestore();
      el.querySelector('[data-lab-add]').onclick=()=>{
        el.querySelector('#labRows').insertAdjacentHTML('beforeend',rowHtml(null));
        bindDel();
        const rows=el.querySelectorAll('[data-lab-row]');
        const last=rows[rows.length-1]; if(last) last.querySelector('[data-lab-name]').focus();
      };
      el.querySelector('[data-save-labs]').onclick=async()=>{
        const existing={}; labs().forEach(l=>{ existing[l.id]=l; });
        const next=[], renamed={};
        el.querySelectorAll('[data-lab-row]').forEach(row=>{
          const name=row.querySelector('[data-lab-name]').value.trim();
          if(!name) return;
          const id=row.querySelector('[data-lab-id]').value||U.uid('h');
          const type=row.querySelector('[data-lab-type]').value.trim()||'Hospital';
          if(existing[id] && labName(existing[id])!==name) renamed[labName(existing[id])]=name;
          next.push({id,name,type});
        });
        const keptIds=next.map(l=>l.id);
        const removed=Object.keys(existing).filter(id=>keptIds.indexOf(id)<0).map(id=>existing[id]);
        const usedIn={}; S.db().samples.forEach(s=>{ usedIn[s.hospital||'']=(usedIn[s.hospital||'']||0)+1; });
        const inUse=removed.filter(l=>(usedIn[labName(l)]||0)>0);
        if(inUse.length){
          const total=U.sum(inUse,l=>usedIn[labName(l)]);
          const ok=await UI.confirm({title:'Remove '+inUse.length+' laboratory'+(inUse.length===1?'':'ies')+' from the network?',
            body:total+' sample'+(total===1?'':'s')+' still name '+inUse.map(l=>labName(l)).join(', ')+'. Their records keep the name exactly as referred — nothing is rewritten. The laboratory can be restored later from this dialog.',
            confirm:'Remove from network',danger:true});
          if(!ok) return;
        }
        let moved=0;
        S.commit(d=>{
          d.catalog.retiredHospitals=d.catalog.retiredHospitals||[];
          removed.forEach(l=>{
            if(!d.catalog.retiredHospitals.some(x=>x.id===l.id)){
              d.catalog.retiredHospitals.push({id:l.id,name:labName(l),type:l.type||'Hospital',samples:usedIn[labName(l)]||0,at:U.nowISO(),by:LS.auth.user.name});
            }
          });
          d.catalog.retiredHospitals=d.catalog.retiredHospitals.filter(x=>keptIds.indexOf(x.id)<0);
          d.catalog.hospitals=next;
          if(Object.keys(renamed).length){
            d.samples.forEach(s=>{ if(s.hospital&&renamed[s.hospital]){ s.hospital=renamed[s.hospital]; moved++; } });
          }
        },{action:'samples.labs.edit',entity:'catalog',detail:'Referral network updated · '+next.length+' laboratories'+(removed.length?' · '+removed.length+' removed':'')+(moved?' · '+moved+' samples re-pointed':'')});
        close(); LS.shell.refresh();
        UI.toast('Referral network saved'+(removed.length?' · '+removed.length+' removed':'' )+(moved?' · '+moved+' samples re-pointed':''),{type:'ok'});
      };
    }});
}

/* ——— Drawer: sample detail + chain of custody ————— */
/* datetime-local input value in local time, defaulting to "now". */
function releaseStamp(s){
  const d=s&&s.resultedAt?new Date(s.resultedAt):new Date();
  const pad=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
function openSample(id){
  const db=S.db(); const s=db.samples.find(x=>x.id===id); if(!s) return;
  const t=S.testingLabTATFor(s), referralTat=S.referralTATFor(s);
  const ref=REF[s.test]||{unit:'',lo:null,hi:null,dec:1};
  const cult=cultureOf(s.test);
  const hasResult=hasResultValue(s);
  const reported=hasResult&&!!s.resultedAt;
  const tested=hasResult||s.status==='Tested'||reported;
  const received=S.receivedEvidence(s);
  const steps=[
    {k:'Collected',at:s.collectionAt||s.collectionDate,by:s.collector||'Phlebotomy',done:true},
    {k:'Shipped',at:s.sentDate,by:s.transporter||'Courier',done:!!s.sentDate||received},
    {k:'Received at '+(s.hospital||'testing laboratory'),at:received?s.receivedAt:null,by:s.receivedBy||'Sample reception',done:received},
    {k:'Testing',at:s.testingAt,by:s.testingBy||'Laboratory',done:tested,active:s.status==='Testing'},
    {k:'Tested',at:s.testedAt,by:s.resultBy||'Laboratory',done:tested,note:'Result values entered'},
    {k:'Reported',at:s.resultedAt,by:s.resultBy||'Laboratory',done:reported}
  ];
  const current=steps.findIndex(x=>!x.done);
  const body=''
   +'<div class="row wrap" style="gap:6px;margin-bottom:14px"><span class="priority-flag '+(s.priority==='STAT'?'stat':s.priority==='Follow-up'?'follow':'routine')+'">'+U.esc(s.priority)+'</span>'
     +'<span class="pill '+U.statusTone(s.status)+'">'+U.esc(s.status)+'</span>'
     +'<span class="pill slate mono">'+U.esc(s.testCode||'GEN')+'</span>'
     +(s.flag?'<span class="pill rose">'+U.esc(s.flag)+'</span>':'')
     +(s.manifestId?'<span class="pill gold">On manifest</span>':'')+'</div>'
   +'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px">'
     +'<div class="row between" style="margin-bottom:10px"><div><div class="eyebrow">Sample ID</div><div class="mono" style="font-size:15px;color:var(--text-strong);letter-spacing:.02em;margin-top:2px">'+U.esc(s.sampleId)+'</div></div>'+UI.barcode(s.sampleId)+'</div>'
     +'<div class="thread" style="margin:10px 0"></div>'
     +'<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px">'
       +[['Patient',patientNameFor(s)==='—'&&U.canSeeNames()
            ?'<button class="btn xs" data-name-add>'+UI.ic('plus',11)+' Record a name</button>'
            :patientNameFor(s)],['Patient ID',s.patientId||'—'],['Sex',s.sex||'—'],['Date of birth',s.dob?U.fmtDate(s.dob):'—'],['Age',(s.age!==''&&s.age!=null)?(s.age+' yrs'):'—'],['Origin',s.healthFacility||'—'],['Tests',orderedTests(s).join(' · ')],['Receiving lab',s.hospital||'Ruli DH'],['Collected',U.fmtDate(s.collectionDate)],['Received at testing lab',received?U.fmtDT(s.receivedAt):'not yet received'],['Testing-lab TAT basis',tatSourceText(s,t,'testing')],['Target TAT',(s.tatTargetDays!=null?s.tatTargetDays:S.tatTarget(s.test))+' days'+(s.tatManual?' · set by hand':(S.testNamesOf(s).length>1?' · longest of the '+S.testNamesOf(s).length+' tests on it':' · from '+s.test))]].map(([k,v])=>'<div><div class="eyebrow">'+k+'</div><div class="small" style="margin-top:2px"'+(k==='Patient'?' id="ptCell"':'')+'>'+(k==='Patient'?v:U.esc(v))+'</div></div>').join('')
     +'</div></div>'
   +'<div style="margin-bottom:14px">'+tatDetailCard('Referral TAT (dispatch to result)',referralTat,s,'referral')
     +tatDetailCard('Testing-lab TAT (reception to result)',t,s,'testing')+'</div>'
   +'<div class="card" style="margin-bottom:14px"><div class="card-head"><div><div class="card-title">'+UI.ic('git-branch',14,'ic')+'Sample lifecycle</div><div class="card-sub">Collected → shipped → received → testing → tested → reported</div></div></div><div class="card-body"><div class="custody">'
     +steps.map((x,i)=>'<div class="custody-step '+(x.done?'done':(i===current?'current':'pending'))+'"><div class="node">'+UI.ic(x.done?'check':'circle-dot',9)+'</div><div class="cs-t">'+U.esc(x.k)+'</div><div class="cs-m">'+(x.done?(x.at?(String(x.at).length===10?U.fmtDate(x.at):U.fmtDT(x.at))+' · ':(x.note||'Complete')+' · ')+U.esc(x.by):(x.active?'In progress':'Pending'))+'</div></div>').join('')
     +'</div></div></div>'
   +'<div class="card" style="margin-bottom:14px"><div class="card-head"><div><div class="card-title">'+UI.ic('test-tube',14,'ic')+'Result entry</div><div class="card-sub">'+(cult?'Qualitative culture · negative / positive · susceptibility panel':'Reference range '+ (ref.lo!=null?ref.lo+'–'+ref.hi+' '+ref.unit:'qualitative')+' · auto-flagged')+'</div></div></div>'
     +'<div class="card-body">'
       +(s.resultedAt?'<div class="row between" style="padding:10px 12px;border-radius:8px;background:var(--pos-soft);border:1px solid var(--pos-border);margin-bottom:10px"><div><div class="strong" style="font-size:13px">'+U.esc(s.resultValue==null?'Verified':String(s.resultValue))+(s.organism?' · '+U.esc(s.organism):'')+'</div><div class="xs faint">Reported '+U.fmtDT(s.resultedAt)+' · '+U.esc(s.resultBy||'Laboratory')+'</div><div class="xs faint">Testing-lab TAT basis: '+U.esc(tatSourceText(s,S.testingLabTATFor(s),'testing'))+'</div></div><span class="pill teal">Reported</span></div>'
          +(s.ast?'<div class="row wrap gap-sm" style="margin:-4px 0 10px">'+Object.keys(s.ast).map(d=>'<span class="pill '+(s.ast[d]==='R'?'rose':s.ast[d]==='I'?'amber':'teal')+'">'+U.esc(d)+' · '+U.esc(s.ast[d])+'</span>').join('')+'</div>':'')
          +(s.resultComment?'<div class="xs faint" style="margin:-2px 0 10px">Comment · '+U.esc(s.resultComment)+'</div>':'')
          :'')
       +(cult
         ? '<div class="field"><label>Culture call</label><div class="seg" id="resCall" data-draft-choice="result-call">'
             +['Negative','Positive'].map(v=>'<button type="button" class="'+((s.resultStatus||s.resultValue||'Negative')===v?'on':'')+'" data-call="'+v+'">'+v+'</button>').join('')
           +'</div></div>'
           +'<div class="field" style="margin-top:10px"><label>Organism</label><input class="input" id="resOrg" placeholder="'+U.esc(cult.organism)+'" value="'+U.esc(s.organism||'')+'"></div>'
           +'<div id="astWrap" style="margin-top:12px;'+(s.resultStatus==='Positive'?'':'display:none')+'">'
             +'<div class="eyebrow" style="margin-bottom:6px">Antimicrobial susceptibility (AST)</div>'
             +'<div class="dt-scroll"><table class="dt"><thead><tr><th>Drug</th><th>S</th><th>I</th><th>R</th></tr></thead><tbody>'
             +cult.drugs.map(d=>{ const cur=(s.ast||{})[d]||''; return '<tr><td class="small">'+U.esc(d)+'</td>'
               +['S','I','R'].map(k=>'<td><label class="row gap-sm" style="cursor:pointer"><input type="radio" name="ast_'+U.esc(d)+'" data-ast="'+U.esc(d)+'" value="'+k+'"'+(cur===k?' checked':'')+' style="accent-color:#C9A84C"></label></td>').join('')
               +'</tr>'; }).join('')
             +'</tbody></table></div>'
             +'<div class="hint" style="margin-top:6px">S susceptible · I intermediate · R resistant</div>'
           +'</div>'
         : '<div class="form-grid"><div class="field"><label>Result value</label><input class="input mono" id="resVal" placeholder="'+(ref.lo!=null?ref.lo+'–'+ref.hi:'e.g. Positive')+'" value="'+U.esc(s.resultValue==null?'':String(s.resultValue))+'"></div>'
           +'<div class="field"><label>Unit</label><input class="input mono" value="'+U.esc(ref.unit||'qualitative')+'" readonly></div></div>'
           +'<div id="resFlag" class="hint" style="margin-top:8px">Out-of-range values are flagged automatically and require a comment.</div>')
       +'<div class="field" style="margin-top:12px"><label>Reported at · date and time</label><input class="input mono" type="datetime-local" id="resWhen" value="'+releaseStamp(s)+'">'
       +'<div class="hint" style="margin-top:4px">Choose when the results were reported. Referral TAT ends here; Testing-lab TAT starts at actual reception or the explicitly saved fallback below.</div></div>'
       +(!received?'<div class="field" style="margin-top:10px"><label>Testing-lab reception time is unknown</label><div class="seg" data-tat-fallback data-draft-choice="tat-reception-fallback">'
         +'<button type="button" data-tat-fallback="report-date" data-call="report-date" class="'+(s.tatReceptionFallback==='report-date'?'on':'')+'">Use the result report date · estimated</button>'
         +'<button type="button" data-tat-fallback="unknown" data-call="unknown" class="'+(s.tatReceptionFallback==='unknown'?'on':'')+'">Unknown</button></div>'
         +'<div class="hint" style="margin-top:5px">Choose one to save this result. The choice and your name are recorded; neither option blocks result entry.</div></div>':'')
       +'<div class="field" style="margin-top:10px"><label>Comment</label><textarea class="textarea" id="resNote" placeholder="Optional — critical value notification, repeat, dilution…">'+U.esc(s.resultComment||'')+'</textarea></div>'
       +(received&&s.status==='Received'?'<div class="hint" style="margin-top:8px">Move the sample to Testing before entering result values. Saving the values will set it to Reported.</div>':'')
       +'<button class="btn primary sm" data-save-result style="margin-top:10px">'+UI.ic('check',14)+' Save results &amp; report</button>'
     +'</div></div>'
   +'<div class="card pad" style="background:var(--surface-inset)"><div class="row between"><div class="xs faint">Created by '+U.esc(s.collector||'Register')+' · '+U.fmtDate(s.collectionDate)+'</div><div class="xs faint mono">'+U.esc(s.source||'register')+' · '+U.esc(s.id)+'</div></div></div>';
  let resultDraft=null;
  const d=UI.drawer({title:patientNameFor(s),eyebrow:'Sample record',sub:s.sampleId+' · '+s.test,wide:true,body:body,
    onClose:()=>{ if(resultDraft) resultDraft.dispose(); },
    foot:'<button class="btn" data-close>Close</button><button class="btn" data-edit-rec>'+UI.ic('pencil',15)+'Edit record</button>'
      +(s.manifestId?'<button class="btn" data-print-manifest>'+UI.ic('clipboard-list',15)+'View manifest</button>':'<button class="btn" data-add-manifest>'+UI.ic('clipboard-list',15)+'Add to manifest</button>')
      +(s.resultedAt?'':'<button class="btn" data-quick-result>'+UI.ic('check',15)+'Quick result</button>')});
  const panel=d.panel;
  if(LS.formDrafts&&LS.auth.can('edit'))
    resultDraft=LS.formDrafts.attach(panel,'sample.result:'+(LS.auth.user&&LS.auth.user.id||'local')+':'+s.id,{label:'Result entry'});
  const nameBtn=panel.querySelector('[data-name-add]');
  if(nameBtn) nameBtn.onclick=()=>{
    UI.modal({title:'Record the patient name',sub:s.sampleId+' · shown to signed-in staff only',
      body:'<div class="field"><label>Patient name</label><input class="input" id="nmVal" autocomplete="off" placeholder="MUKAMANA Alice"></div>'
        +'<div class="hint" style="margin-top:8px">The name is saved on this device and appears on the printed manifest. The normal register export does not include the name store.</div>',
      foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save-name>Save name</button>',
      onMount:(el,close)=>{
        el.querySelector('[data-save-name]').onclick=()=>{
          const v=(el.querySelector('#nmVal').value||'').trim();
          if(!v) return UI.toast('Type the name first',{type:'warn'});
          /* the name goes to its own store; the register keeps the mask, so nothing
             patient-identifying can travel in the copy that syncs */
          if(!S.setPatientName(s.id,v,{actor:LS.auth.user.name})) return UI.toast('Name could not be saved on this device. Check storage and retry.',{type:'err',duration:8000});
          S.audit({action:'sample.name_recorded',entity:'samples',entityId:s.id,detail:'Patient name recorded for '+s.sampleId});
          close(); UI.toast('Name recorded',{type:'ok'});
          /* the record updates in place — no second drawer stacked on the first */
          const cell=panel.querySelector('#ptCell'); if(cell) cell.textContent=v;
          try{ if(rootEl) paintTable(); }catch(e){}   /* the row behind the drawer updates too */
        };
      }});
  };
  const val=panel.querySelector('#resVal');
  if(val) val.addEventListener('input',()=>{
    const v=parseFloat(val.value); const box=panel.querySelector('#resFlag');
    if(ref.lo==null||isNaN(v)){ box.innerHTML='Out-of-range values are flagged automatically and require a comment.'; box.style.color=''; return; }
    const high=v>ref.hi, low=v<ref.lo;
    box.innerHTML=high?'▲ Above reference range ('+ref.hi+' '+ref.unit+') — will be flagged HIGH':low?'▼ Below reference range ('+ref.lo+' '+ref.unit+') — will be flagged LOW':'Within reference range';
    box.style.color=high||low?'var(--crit)':'var(--pos)';
  });
  // culture call switches the susceptibility panel in and out
  const callBox=panel.querySelector('#resCall');
  if(callBox){
    callBox.querySelectorAll('[data-call]').forEach(b=>b.addEventListener('click',()=>{
      callBox.querySelectorAll('[data-call]').forEach(x=>x.classList.toggle('on',x===b));
      const wrap=panel.querySelector('#astWrap');
      if(wrap) wrap.style.display=b.dataset.call==='Positive'?'':'none';
    }));
  }
  const tatFallbackBox=panel.querySelector('[data-tat-fallback]');
  if(tatFallbackBox) tatFallbackBox.querySelectorAll('[data-tat-fallback]').forEach(b=>b.addEventListener('click',()=>{
    tatFallbackBox.querySelectorAll('[data-tat-fallback]').forEach(x=>x.classList.toggle('on',x===b));
  }));
  panel.querySelector('[data-save-result]')?.addEventListener('click',async()=>{
    if(!LS.auth.guard('edit')) return;
    const hasExistingReport=!!s.resultedAt&&hasResultValue(s);
    const entryStatuses=['Shipped','Received','Testing','Tested','Reported','Pending','Resulting','Resulted','Done','Positive','Negative'];
    if(!entryStatuses.includes(s.status)&&!hasExistingReport)
      return UI.toast('Set the sample to Shipped, Received, or Testing before entering results',{type:'warn'});
    let raw, flag=null, ast=null, organism=null, call=null;
    if(cult){
      const btn=panel.querySelector('#resCall [data-call].on');
      call=btn?btn.dataset.call:'Negative';
      raw=call;
      organism=call==='Positive'?((panel.querySelector('#resOrg')||{}).value||cult.organism||'').trim():null;
      if(call==='Positive'){
        ast={};
        panel.querySelectorAll('[data-ast]:checked').forEach(r=>{ ast[r.dataset.ast]=r.value; });
        if(!Object.keys(ast).length) return UI.toast('Record at least one drug on the susceptibility panel',{type:'warn'});
        flag='POSITIVE';
      }
    } else {
      raw=(panel.querySelector('#resVal')||{}).value||''; raw=raw.trim();
      if(!raw) return UI.toast('Enter a result value first',{type:'warn'});
      const v=parseFloat(raw);
      if(ref.lo!=null&&!isNaN(v)) flag = v>ref.hi?'HIGH':v<ref.lo?'LOW':null;
    }
    /* Use the operator-confirmed report time, not the moment data entry happened. */
    const whenEl=panel.querySelector('#resWhen');
    if(!whenEl||!whenEl.value) return UI.toast('Choose the date and time the results were reported',{type:'warn'});
    const when=parseDateTime(whenEl.value);
    if(!when) return UI.toast('The reported date and time are not valid',{type:'warn'});
    if(when.getTime()>Date.now()+60000) return UI.toast('Results cannot be reported in the future',{type:'warn'});
    const actualReceptionAt=S.receivedEvidence(s)?S.tatStartOf(s).at:null;
    if(actualReceptionAt&&when.getTime()<actualReceptionAt.getTime()) return UI.toast('The report time cannot be before laboratory reception',{type:'warn'});
    const fallbackButton=!actualReceptionAt&&panel.querySelector('[data-tat-fallback] [data-tat-fallback].on');
    const tatFallbackChoice=fallbackButton?fallbackButton.dataset.tatFallback:null;
    if(!actualReceptionAt&&!['report-date','unknown'].includes(tatFallbackChoice))
      return UI.toast('Choose “Use the result report date” or “Unknown” so this missing reception time is recorded, then save the result',{type:'warn'});
    const releasedIso=when.toISOString(), localDate=U.isoLocal(when);
    const late=Math.abs(Date.now()-when.getTime())>12*3600*1000;
    const fallbackSetAt=U.nowISO();
    const fallbackAudit=actualReceptionAt?' · actual testing-lab reception recorded':tatFallbackChoice==='report-date'
      ?' · estimated testing-lab reception from report date; set by '+LS.auth.user.name
      :' · testing-lab reception unknown; set by '+LS.auth.user.name;
    const comment=((panel.querySelector('#resNote')||{}).value||'').trim();
    const committed=S.commit(db2=>{ const x=db2.samples.find(y=>y.id===s.id); if(!x) return;
      x.resultValue=raw; x.flag=flag; x.resultedAt=releasedIso; x.resultDate=localDate;
      x.status='Reported';
      x.resultBy=LS.auth.user.name;
      if(!actualReceptionAt){
        x.tatReceptionFallback=tatFallbackChoice;
        x.tatReceptionFallbackBy=LS.auth.user.name;
        x.tatReceptionFallbackAt=fallbackSetAt;
      }
      if(call){ x.resultStatus=call; }
      if(organism!=null) x.organism=organism;
      if(ast) x.ast=ast;
      if(comment) x.resultComment=comment; else delete x.resultComment;
      if(late){ x.recordedLate=true; x.recordedAt=U.nowISO(); }
      else { delete x.recordedLate; }
    },{action:'sample.result',entity:'samples',entityId:s.id,detail:'Results reported for '+s.sampleId+' on '+localDate+(flag?' · '+flag:'')+' · '+raw+fallbackAudit+(ast?' · AST '+Object.keys(ast).length+' drugs':'')+(late?' · back-dated':'')});
    if(committed===false) return;
    const savedSample=S.db().samples.find(x=>x.id===s.id);
    const expected={status:'Reported',resultValue:raw,flag,resultedAt:releasedIso,resultDate:localDate,resultBy:LS.auth.user.name,resultComment:comment||undefined};
    if(!actualReceptionAt){ expected.tatReceptionFallback=tatFallbackChoice; expected.tatReceptionFallbackBy=LS.auth.user.name; expected.tatReceptionFallbackAt=fallbackSetAt; }
    if(call) expected.resultStatus=call;
    if(organism!=null) expected.organism=organism;
    if(ast) expected.ast=ast;
    const resultMatches=!!savedSample&&Object.keys(expected).every(k=>JSON.stringify(savedSample[k])===JSON.stringify(expected[k]))
      &&(late?!!savedSample.recordedLate&&!!savedSample.recordedAt:!savedSample.recordedLate);
    if(!resultMatches) return UI.toast('The result was not saved. The draft is still available; review it and try again.',{type:'err',duration:8000});
    if(!S.save(true)) return UI.toast('The result could not be saved to this device. The draft is still available; keep this panel open and try again.',{type:'err',duration:8000});
    if(resultDraft&&!(await resultDraft.clear())){
      const saveButton=panel.querySelector('[data-save-result]');
      if(saveButton){ saveButton.disabled=true;saveButton.textContent='Results saved — close panel'; }
      return UI.toast('The result was saved, but this device could not clear its recovery draft. Do not save again; close the panel, then choose “Continue current” if asked.',{type:'warn',duration:12000});
    }
    UI.toast('Results reported'+(flag?' · '+flag:'')+(late?' · back-dated to '+U.fmtDate(localDate):''),{type:'ok'});
    d.close(); LS.shell.refresh();
  });
  panel.querySelector('[data-quick-result]')?.addEventListener('click',()=>{ panel.querySelector('#resVal')?.focus(); panel.querySelector('#resVal')?.scrollIntoView({block:'center',behavior:'smooth'}); });
  panel.querySelector('[data-edit-rec]')?.addEventListener('click',()=>{ d.close(); editSample(s.id); });
  panel.querySelector('[data-add-manifest]')?.addEventListener('click',()=>{ addToManifest([s.id]); });
  panel.querySelector('[data-print-manifest]')?.addEventListener('click',()=>{ const man=S.db().manifests.find(m=>m.id===s.manifestId); if(man) manifestPreviewModal(man); });
}

/* ——— Manual correction of a register record ————————————————— */
function editSample(id){
  const s=S.db().samples.find(x=>x.id===id); if(!s) return;
  if(!LS.auth.guard('edit')) return;
  const opts=(list,cur)=>list.map(v=>'<option value="'+U.esc(v)+'"'+(v===cur?' selected':'')+'>'+U.esc(v)+'</option>').join('');
  const tests=U.uniq(S.tests().map(t=>t.name).concat([s.test]));
  const facilities=U.uniq(['Ruli DH'].concat(S.db().catalog.healthCenters.map(h=>h.name)).concat([s.healthFacility||'Ruli DH']));
  const labs=U.uniq(S.db().catalog.hospitals.map(h=>h.name).concat(['Ruli DH - GeneXpert',s.hospital||''])).filter(Boolean);
  const statuses=['Collected','Shipped','Received','Testing','Reported','Rejected'];
  if(s.status==='Tested') statuses.splice(4,0,'Tested');
  if(s.status&&statuses.indexOf(s.status)<0) statuses.push(s.status);
  UI.modal({title:'Edit sample record',sub:s.sampleId+' · corrections are written to the audit trail with your name.',width:'min(720px,100%)',
    body:'<div class="form-grid">'
      +'<div class="field"><label>Sample ID</label><input class="input mono" id="edSid" value="'+U.esc(s.sampleId)+'"></div>'
      +(U.canSeeNames()
        ? '<div class="field"><label>Patient name</label><input class="input" id="edName" value="'+U.esc(patientNameFor(s))+'"><div class="xs faint" style="margin-top:4px">Stored only on this device. A missing name may be entered from the original request form.</div></div>'
        : '<div class="field"><label>Patient</label><input class="input" id="edName" value="'+U.CONFIDENTIAL+'" readonly></div>')
      +'<div class="field"><label>Patient ID</label><input class="input mono" id="edPid" value="'+U.esc(s.patientId||'')+'"></div>'
      +'<div class="field"><label>Sex</label><select class="select" id="edSex">'+opts(['Female','Male','Other','Unknown'],s.sex||'Unknown')+'</select></div>'
      +'<div class="field"><label>Date of birth</label><input class="input mono" type="date" id="edDob" value="'+U.esc(String(s.dob||'').slice(0,10))+'" max="'+U.todayISO()+'"><div class="xs faint" style="margin-top:4px">Age is calculated from it.</div></div>'
      +'<div class="field"><label>Age · calculated</label><input class="input mono" id="edAge" value="'+U.esc(s.age==null?'':String(s.age))+'" readonly></div>'
      +'<div class="field"><label>Test</label><select class="select" id="edTest">'+opts(tests,s.test)+'</select></div>'
      +'<div class="field"><label>Priority</label><select class="select" id="edPri">'+opts(['Routine','Follow-up','STAT'],s.priority||'Routine')+'</select></div>'
      +'<div class="field"><label>Origin health centre</label><select class="select" id="edFac">'+opts(facilities,s.healthFacility||'')+'</select></div>'
      +'<div class="field"><label>Receiving laboratory</label><select class="select" id="edLab">'+opts(labs,s.hospital||'')+'</select></div>'
      +'<div class="field"><label>Collected on</label><input class="input" type="date" id="edColl" value="'+U.esc(String(s.collectionDate||'').slice(0,10))+'"></div>'
      +'<div class="field"><label>Received by testing laboratory · date</label><input class="input" type="date" id="edRecv" value="'+U.esc(localDatePart(s.receivedAt))+'" max="'+U.todayISO()+'"><div class="xs faint" style="margin-top:4px">This records actual reception for Testing-lab TAT. Leave blank until it arrives; if the time is unknown at reporting, choose an estimated report date or Unknown.</div></div>'
      +'<div class="field"><label>Received by testing laboratory · time</label><input class="input mono" type="time" id="edRecvT" value="'+U.esc(localTimePart(s.receivedAt))+'"></div>'
      +'<div class="field"><label>Shipped / dispatched on</label><input class="input" type="date" id="edSent" value="'+U.esc(String(s.sentDate||'').slice(0,10))+'" max="'+U.todayISO()+'"></div>'
      +'<div class="field"><label>Transporter / courier</label><input class="input" id="edTrans" value="'+U.esc(s.transporter||'')+'"></div>'
      +'<div class="field"><label>Status</label><select class="select" id="edStatus">'+opts(statuses,s.status||'Registered')+'</select></div>'
      +'<div class="field"><label>Target TAT (days) · from the test</label><input class="input mono" type="number" min="0" step="1" id="edTat" value="'+(s.tatTargetDays!=null?s.tatTargetDays:S.tatTarget(s.test))+'"><div class="xs faint" style="margin-top:4px">Set by the test — <span class="mono">'+U.esc(s.test)+'</span> is '+S.tatTarget(s.test)+' days. Change it only for one sample, and say why in the notes; the standard itself is set in Settings → Test menu.</div></div>'
      +'<div class="field"><label>Result value</label><input class="input mono" value="'+U.esc(s.resultValue==null?'—':String(s.resultValue))+'" readonly><div class="xs faint" style="margin-top:4px">Enter or correct result values from the Result entry panel so the report time and status are saved together.</div></div>'
      +'<div class="field span2"><label>Notes</label><textarea class="textarea" id="edNotes" rows="2">'+U.esc(s.notes||'')+'</textarea></div>'
      +'</div><div class="hint" style="margin-top:8px"><b>Referral TAT</b> runs from dispatch to result. <b>Testing-lab TAT</b> runs from actual reception to result; if reception is unknown, Result entry records “Use the result report date” as an estimate or “Unknown” with the staff member who chose it. Existing records are not rewritten; corrections are audited.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save changes</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const g=k=>{ const n=el.querySelector(k); return n?n.value:''; };
        const sampleId=g('#edSid').trim()||s.sampleId;
        if(S.db().samples.some(x=>x.id!==s.id && x.sampleId===sampleId)) return UI.toast('Another sample already uses that ID',{type:'err'});
        const dobV=g('#edDob');
        const sentDate=g('#edSent')||'';
        const recvDate=g('#edRecv')||'', recvTime=g('#edRecvT')||'';
        let receivedAt=null;
        if(recvDate&&!recvTime){
          const legacyDateOnly=s.receivedAt&&String(s.receivedAt).slice(0,10)===recvDate&&!/(?:T| )\d{2}:\d{2}/.test(String(s.receivedAt));
          if(!legacyDateOnly) return UI.toast('Enter both the reception date and time, or clear both',{type:'warn'});
          receivedAt=s.receivedAt; // preserve date-only legacy evidence without treating it as an actual time
        } else if(!recvDate&&recvTime) return UI.toast('Enter both the reception date and time, or clear both',{type:'warn'});
        else receivedAt=dateTimeValue(recvDate,recvTime)||null;
        const receivedStamp=receivedAt?parseDateTime(receivedAt):null;
        if(receivedAt&&!receivedStamp) return UI.toast('The reception date and time are not valid',{type:'warn'});
        if(receivedStamp&&receivedStamp.getTime()>Date.now()+60000) return UI.toast('Reception cannot be recorded in the future',{type:'warn'});
        if(receivedStamp&&sentDate&&receivedStamp.getTime()<new Date(sentDate+'T00:00').getTime()) return UI.toast('Reception cannot be before the dispatch date',{type:'warn'});
        const status=g('#edStatus');
        if(status==='Collected'&&(sentDate||receivedAt)) return UI.toast('This sample has shipment or reception details; choose its later lifecycle status',{type:'warn'});
        if(status==='Shipped'&&(!sentDate||(receivedStamp&&status!==s.status))) return UI.toast('Record a dispatch date and move newly received samples to Received or later',{type:'warn'});
        if(['Received','Testing'].indexOf(status)>=0&&!receivedStamp&&status!==s.status)
          return UI.toast('Record the testing laboratory’s actual reception date and time before moving into Received or Testing',{type:'warn'});
        const reportStamp=s.resultedAt?parseDateTime(s.resultedAt):null;
        if(status==='Reported'&&(!reportStamp||!hasResultValue(s))) return UI.toast('Use Result entry to enter result values and the reported date/time before setting Reported',{type:'warn'});
        if(status==='Reported'&&receivedStamp&&reportStamp.getTime()<receivedStamp.getTime()) return UI.toast('The report time cannot be before laboratory reception',{type:'warn'});
        const enteringTesting=status==='Testing'&&s.status!=='Testing';
        const changes={
          sampleId, patientName:s.patientName||U.CONFIDENTIAL, patientId:g('#edPid').trim(), sex:g('#edSex'),
          dob:dobV, age:(U.ageFromDob(dobV)===''?g('#edAge'):String(U.ageFromDob(dobV))),
          test:g('#edTest'), priority:g('#edPri'), healthFacility:g('#edFac'), hospital:g('#edLab'),
          collectionDate:g('#edColl'), sentDate:sentDate||null, transporter:g('#edTrans').trim(),
          receivedAt,receivedBy:receivedAt?(s.receivedBy||LS.auth.user.name):null,status,notes:g('#edNotes').trim()
        };
        if(enteringTesting){ changes.testingAt=U.nowISO(); changes.testingBy=LS.auth.user.name; }
        /* a name typed on this form goes to its own store, never into the register */
        const typedName=(g('#edName')||'').trim();
        if(typedName && typedName!==U.CONFIDENTIAL && LS.auth.namesOpen()){
          if(!S.setPatientName(s.id,typedName,{actor:LS.auth.user.name})) return UI.toast('Name could not be saved on this device. Check storage and retry.',{type:'err',duration:8000});
          changes.patientName=U.CONFIDENTIAL;
          S.audit({action:'sample.name_recorded',entity:'samples',entityId:s.id,detail:'Patient name recorded for '+sampleId});
        }
        /* The target follows the test unless a person overrides it on this one
           record — and an override is remembered as an override, so a later change
           to the standard does not quietly overwrite a deliberate figure. */
        const derived=S.tatTarget(changes.test);
        const tatRaw=parseFloat(g('#edTat'));
        if(!isNaN(tatRaw)){ changes.tatTargetDays=tatRaw; if(tatRaw!==derived) changes.tatManual=true; }
        const t=S.db().catalog.tests.find(x=>x.name===changes.test);
        changes.testCode=t?t.code:s.testCode; changes.cat=t?t.cat:s.cat;
        if(changes.collectionDate) changes.collectionAt=changes.collectionDate+'T'+(String(s.collectionAt||'T09:00:00').slice(11)||'09:00:00');
        S.commit(db2=>{ const x=db2.samples.find(y=>y.id===s.id); if(!x) return;
          Object.assign(x,changes); x.editedAt=U.nowISO(); x.editedBy=LS.auth.user.name;
        },{action:'sample.edit',entity:'samples',entityId:s.id,detail:'Record edited for '+sampleId});
        close(); LS.shell.refresh(); UI.toast('Sample record updated · audit entry written',{type:'ok'});
      };
    }});
}

/* ——— Manifest ————————————————————————— */
function addToManifest(ids){
  if(!LS.auth.guard('edit')) return;
  const db=S.db();
  const candidates=db.samples.filter(s=>!s.manifestId&&!s.resultedAt&&!['Shipped','Received','Testing','Tested','Reported','Rejected'].includes(s.status)).slice(0,40);
      UI.modal({title:'Add to manifest',sub:'Select samples for the same receiving laboratory. Generating the manifest records dispatch; enter the testing laboratory’s actual reception date and time separately before moving an unreceived sample to Testing. Manifest IDs use the test code and today\'s date.',
    width:'min(680px,100%)',
    body:'<div class="field" style="margin-bottom:12px"><label>Receiving laboratory</label><select class="select" id="manHosp">'+U.uniq(candidates.map(s=>s.hospital||'Ruli DH')).map(h=>'<option>'+U.esc(h)+'</option>').join('')+'</select></div>'
      +'<div style="max-height:280px;overflow:auto;border:1px solid var(--border);border-radius:9px">'+(candidates.length?candidates.map(s=>'<label class="row" style="padding:8px 11px;border-bottom:1px solid var(--border);gap:9px;cursor:pointer"><input type="checkbox" data-man-pick value="'+s.id+'" '+(ids.includes(s.id)?'checked':'')+' style="accent-color:#C9A84C"><span class="grow"><span class="small mono">'+U.esc(s.sampleId)+'</span> <span class="xs faint">'+U.esc(patientNameFor(s))+' · '+U.esc(s.test)+'</span></span><span class="pill slate">'+U.esc(s.healthFacility||'—')+'</span></label>').join(''):'<div class="empty" style="padding:24px"><p class="xs muted">No unmanifested active samples.</p></div>')+'</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-gen>'+UI.ic('clipboard-list',15)+'Generate manifest</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-gen]').onclick=()=>{
        const picks=U.$$('[data-man-pick]:checked',el).map(x=>x.value);
        if(!picks.length) return UI.toast('Select at least one sample',{type:'warn'});
        const hosp=el.querySelector('#manHosp').value;
        /* The manifest carries the code of the samples on it and the day it was made:
           BC2610270001 → blood culture · 27 Oct 2026 · first manifest of that day. */
        const firstPick=S.db().samples.find(x=>x.id===picks[0]);
        const man={id:U.uid('man'),manifestId:'',type:'Referral',title:'Sample Referral Manifest',testingHospital:hosp,createdAt:U.todayISO(),samples:picks,status:'Generated',createdBy:LS.auth.user.name};
        let mid='';
        S.commit(d=>{ mid=S.takeManifestId(firstPick?firstPick.test:'',U.todayISO(),d); man.manifestId=mid;
          /* The courier was chosen when the orders were registered — carry it onto the sheet. */
          man.transportedBy=U.uniq(picks.map(id=>{ const s=d.samples.find(x=>x.id===id); return s&&s.transporter; }).filter(Boolean)).join(', ');
          d.manifests.unshift(man);
          picks.forEach(id=>{ const s=d.samples.find(x=>x.id===id); if(s){
            s.manifestId=man.id;
            if(!s.sentDate) s.sentDate=U.todayISO();
            /* A manifest records dispatch, not arrival at the destination laboratory.
               Only preserve a real reception timestamp; never synthesize one here. */
            if(!S.receivedEvidence(s)){
              if(['Testing','Received','Tested','Reported','Rejected'].indexOf(s.status)<0) s.status='Shipped';
            } else if(['Collected','Shipped','Registered','Pending'].indexOf(s.status)>=0){
              s.status='Received';
            }
          } }); },
          {action:'manifest.create',entity:'manifest',entityId:man.id,detail:picks.length+' samples on manifest '+mid+' → '+hosp+' · marked dispatched; reception recorded separately'});
        close(); UI.toast('Manifest '+mid+' generated · '+picks.length+' samples marked dispatched',{type:'ok',actions:[{label:'View manifest',onClick:()=>manifestPreviewModal(man)}]});
        if(st) st.tab='manifests';
        paintView(); syncURL(); LS.shell.refresh();
      };
    }});
}
/* ——— The manifest document ————————————————————————
   Restored to the layout the department settled on in the first week of October:
   both coats in the header over a gold rule, the ID above its barcode in a pale band,
   a full table (No · Sample ID · Health facility · Patient · Patient ID · DOB · Sex ·
   Test · Collection date · Barcode) and the three signature lines underneath. */
function manifestSamples(man){
  const db=S.db();
  return (man.samples||[]).map(id=>db.samples.find(s=>s.id===id)).filter(Boolean);
}
function manifestDocHTML(man,opts){
  opts=opts||{};
  const db=S.db(); const st=db.settings||{};
  const samples=manifestSamples(man);
  const logoRuli='assets/ruli-hospital-192-centered.png';
  const logoRw='assets/rwanda-coat-192-centered.png';
  const rule='#C9A84C', navy='#0B1C3D';
  const head='<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 6px 12px;border-bottom:3px solid '+rule+';margin-bottom:12px">'
    +'<div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:104px">'
      +'<img src="'+logoRw+'" alt="" style="width:96px;height:96px;object-fit:contain">'
      +'<span style="font-size:10px;font-weight:700;text-align:center;color:'+navy+'">Republic of Rwanda</span></div>'
    +'<div style="flex:1;text-align:center">'
      +'<div style="font-family:Georgia,serif;font-size:20px;font-weight:600;color:'+navy+';letter-spacing:.01em">'+U.esc(man.title||'Sample Referral Manifest')+'</div>'
      +'<div style="font-size:11px;font-weight:600;color:#444;margin-top:4px">Testing Hospital: '+U.esc(man.testingHospital||'')+'</div>'
      +'<div style="font-size:9.5px;color:#666;margin-top:3px;letter-spacing:.1em;text-transform:uppercase">'+U.esc(st.hospital||'Ruli District Hospital')+' · '+U.esc(st.dept||'Laboratory Department')+'</div></div>'
    +'<div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:104px">'
      +'<img src="'+logoRuli+'" alt="" style="width:96px;height:96px;object-fit:contain">'
      +'<span style="font-size:10px;font-weight:700;text-align:center;color:'+navy+'">'+U.esc(st.hospital||'Ruli District Hospital')+'</span></div>'
    +'</div>';
  const band='<div style="display:flex;align-items:center;justify-content:center;gap:26px;flex-wrap:wrap;margin-bottom:12px;padding:10px 12px;background:#F7F8FC;border:1px solid #e6e9f1;border-radius:8px">'
    +'<span style="font-weight:800;font-size:13px;letter-spacing:.06em;font-family:ui-monospace,Menlo,monospace;color:#111">'+U.esc(man.manifestId)+'</span>'
    +UI.barcodeSVG(man.manifestId)
    +'</div>';
  const th='background:#C4C4C4;color:#111;font-weight:700;font-size:8.5px;text-transform:uppercase;letter-spacing:.04em;padding:5px 5px;border:1px solid #9a9a9a;text-align:left';
  const td='padding:4px 5px;border:1px solid #c9c9c9;font-size:8.6px;vertical-align:top';
  const rows=samples.map((x,i)=>'<tr>'
    +'<td style="'+td+'">'+(i+1)+'</td>'
    +'<td style="'+td+';font-weight:700;font-family:ui-monospace,Menlo,monospace;white-space:nowrap">'+U.esc(x.sampleId)+'</td>'
    +'<td style="'+td+'">'+U.esc([x.healthFacility||'',x.district||'Gakenke'].filter(Boolean).join(', '))+'</td>'
    /* The manifest is the document a specimen travels with: it has to identify the
       patient or the reference laboratory cannot match the sample to the request. So it
       carries the recorded name whether or not the register column is open. Where no
       name has been recorded it says so rather than printing the mask. */
    +'<td style="'+td+'"><b>'+U.esc(S.recordedName(x)||'—')+'</b></td>'
    +'<td style="'+td+'">'+U.esc(x.patientId||'—')+'</td>'
    +'<td style="'+td+'">'+U.esc(x.dob?U.fmtDate(x.dob):'—')+'</td>'
    +'<td style="'+td+'">'+U.esc(x.sex||'—')+'</td>'
    +'<td style="'+td+'">'+orderedTests(x).map(t=>'<div style="white-space:nowrap">'+U.esc(t)+'</div>').join('')+'</td>'
    +'<td style="'+td+';white-space:nowrap">'+U.esc(x.collectionDate?U.fmtDate(x.collectionDate):'—')+'</td>'
    +'<td style="'+td+';text-align:center">'+UI.barcodeSVG(x.sampleId,{height:24})+'</td></tr>').join('');
  const table='<table style="width:100%;border-collapse:collapse;table-layout:auto">'
    +'<thead><tr>'+['No','Sample ID','Health facility','Patient name','Patient ID','DOB','Sex','Tests','Collection date','Barcode'].map(h=>'<th style="'+th+'">'+h+'</th>').join('')+'</tr></thead>'
    +'<tbody>'+(rows||'<tr><td colspan="10" style="'+td+';text-align:center;color:#888">No samples on this manifest.</td></tr>')+'</tbody></table>';
  /* Who carried it is already known: the transporter was chosen when the order was
     registered, so the manifest reads it back instead of leaving a blank.
     Only the date of reception is asked for — the generation and transport dates are the
     register's business, not the driver's — and the three signatories keep a full,
     aligned signature area each. */
  const couriers=U.uniq(samples.map(x=>x.transporter).filter(Boolean));
  const transportedBy=man.transportedBy||couriers.join(', ')||'';
  /* One line, three signatories: who generated it, who carried it and who receives it at the
     reference laboratory — no dates, the register holds those. */
  const labStyle='font-size:8px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#6b7a99;margin-right:7px';
  const nameStyle='font-size:10.5px;font-weight:600;color:'+navy+';white-space:nowrap';
  const sigGroup=(label,name)=>'<span style="display:inline-flex;align-items:baseline;white-space:nowrap">'
    +'<span style="'+labStyle+'">'+label+'</span><span style="'+nameStyle+'">'+name+'</span></span>';
  const sig='<div class="manifest-sig" style="display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex-wrap:nowrap;margin-top:20px;padding-top:12px;border-top:1px solid #e6e9f1">'
    +sigGroup('Generated By',U.esc(man.createdBy||(LS.auth.user&&LS.auth.user.name)||'&nbsp;'))
    +sigGroup('Transported By',transportedBy?U.esc(transportedBy):'<span style="display:inline-block;min-width:130px">&nbsp;</span>')
    +'<span style="display:inline-flex;align-items:baseline;white-space:nowrap">'
      +'<span style="'+labStyle+'">Received By (at '+U.esc(man.testingHospital||'')+')</span>'
      +'<span style="display:inline-block;min-width:150px;border-bottom:1px solid #cfd4dd;height:14px"></span></span>'
    +'</div>';
  /* The footer, the way it has always read — centred, and on paper it sits in the bottom margin. */
  const foot='<div class="manifest-foot" style="margin-top:12px;padding-top:6px;text-align:center;font-size:9px;color:#6b7a99;letter-spacing:.02em">'
    +'Specimen Manifest Generated On: '+U.fmtDate(man.createdAt||U.todayISO())+' &nbsp;|&nbsp; Samples: '+samples.length+' &nbsp;|&nbsp; Page 1/1</div>';
  return '<div class="manifest-doc" id="manDoc" style="background:#fff;color:#111;padding:18px;border-radius:8px">'+head+band+table+sig+foot+'</div>';
}
/* Print: the very node on screen when the preview is open (so what is printed cannot drift
   from what is seen), otherwise a freshly built sheet. A4 landscape, own stylesheet. */
function printManifest(man,node){
  const css='@page{size:A4 landscape;margin:12mm 12mm 18mm}'
    +'html,body{background:#fff}'
    +'body{font-family:"Trebuchet MS",Segoe UI,Inter,sans-serif;color:#111;margin:0;font-size:10px;line-height:1.45;'
    +'-webkit-print-color-adjust:exact;print-color-adjust:exact}'
    +'table{width:100%;border-collapse:collapse}img{display:block}svg{overflow:visible}'
    +'.manifest-doc{padding:0!important;border-radius:0!important}'
    /* the footer sits in the paper margin, on every page, not inside the sheet */
    +'.manifest-foot{position:fixed;left:0;right:0;bottom:0;margin:0!important;padding:4px 0 0;'
      +'text-align:center;border-top:1px solid #d8dde7;background:#fff;font-size:8px;color:#8a93a6}'
    +'.manifest-sig{page-break-inside:avoid;break-inside:avoid;max-width:none!important}';
  const sheet=node&&node.outerHTML?node.outerHTML:manifestDocHTML(man);
  U.print('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Sample Referral Manifest — '+U.esc(man.manifestId)+'</title>'
    +'<style>'+css+'</style></head><body>'+sheet+'</body></html>');
}
function manifestPreviewModal(man){
  const samples=manifestSamples(man);
  UI.modal({title:'Manifest '+man.manifestId,
    sub:U.fmtDate(man.createdAt)+' · '+samples.length+' sample'+(samples.length===1?'':'s')+' · '+U.esc(man.testingHospital||''),
    width:'min(1080px,100%)',
    body:'<div class="manifest-preview-body" style="max-height:70vh;overflow:auto;border:1px solid var(--border);border-radius:10px">'+manifestDocHTML(man)+'</div>',
    foot:'<button class="btn" data-close>Close</button>'
      +'<button class="btn" data-copy-man>'+UI.ic('copy',15)+'Copy data</button>'
      +'<button class="btn primary" data-print-man>'+UI.ic('printer',15)+'Print / PDF</button>',
    onMount:(el)=>{
      /* While this sheet is open the *page* is printable too: the print stylesheet hides the
         console and leaves the sheet alone, so Ctrl+P, Share → Print and the button all agree. */
      document.body.classList.add('manifest-open');
      try{
        const watch=new MutationObserver(()=>{ if(!document.querySelector('#manDoc')){ document.body.classList.remove('manifest-open'); watch.disconnect(); } });
        watch.observe(document.getElementById('layer')||document.body,{childList:true,subtree:true});
      }catch(e){}
      el.querySelector('[data-print-man]').onclick=()=>printManifest(man,el.querySelector('#manDoc'));
      el.querySelector('[data-copy-man]').onclick=async()=>{
        const ok=await U.copy(U.toCSV([['No','Sample ID','Health facility','Patient','Patient ID','DOB','Sex','Test','Collection date']]
          .concat(samples.map((x,i)=>[i+1,x.sampleId,[x.healthFacility||'',x.district||''].filter(Boolean).join(', '),patientNameFor(x),x.patientId||'',x.dob||'',x.sex||'',x.test,x.collectionDate||'']))));
        UI.toast(ok?'Manifest copied as CSV':'Copy failed',{type:ok?'ok':'err'});
      };
    }});
}

/* ——— The manifests that have been generated —————————————
   The tab that went missing: every manifest ever generated, newest first, with what
   is on it and what can be done to it. */
function manifestCard(man){
  const samples=manifestSamples(man);
  const gone=(man.samples||[]).length-samples.length;
  const canDelete=LS.auth.can('delete');
  return '<div class="card pad" data-man-card="'+man.id+'" style="break-inside:avoid">'
    +'<div class="row between" style="align-items:flex-start;gap:10px">'
      +'<div style="min-width:0"><div class="mono" style="font-size:13.5px;font-weight:700;color:var(--text-strong);letter-spacing:.02em">'+U.esc(man.manifestId)+'</div>'
      +'<div class="xs faint truncate" style="margin-top:3px">'+U.esc(man.title||'Sample Referral Manifest')+'</div></div>'
      +'<span class="pill gold">'+samples.length+' sample'+(samples.length===1?'':'s')+'</span>'
    +'</div>'
    +'<div class="thread" style="margin:11px 0"></div>'
    +'<div class="row between"><span class="xs faint">To</span><span class="small truncate" style="max-width:62%">'+U.esc(man.testingHospital||'—')+'</span></div>'
    +'<div class="row between" style="margin-top:5px"><span class="xs faint">Generated</span><span class="xs">'+U.fmtDate(man.createdAt||'')+(man.createdBy?' · '+U.esc(man.createdBy):'')+'</span></div>'
    +'<div class="row between" style="margin-top:5px"><span class="xs faint">Tests on it</span><span class="xs truncate" style="max-width:62%">'+U.esc(U.uniq([].concat.apply([],samples.map(orderedTests))).join(' · ')||'—')+'</span></div>'
    +(gone?'<div class="xs" style="margin-top:6px;color:var(--warn)">'+gone+' sample'+(gone===1?'':'s')+' on this manifest were deleted from the register.</div>':'')
    +'<div class="row gap-xs wrap" style="margin-top:12px">'
      +'<button class="btn xs primary" data-man-view="'+man.id+'">'+UI.ic('eye',12)+' View</button>'
      +'<button class="btn xs" data-man-print="'+man.id+'">'+UI.ic('printer',12)+' Print / PDF</button>'
      +(canDelete?'<span class="grow"></span><button class="btn xs danger" data-man-del="'+man.id+'" title="Delete this manifest">'+UI.ic('trash-2',12)+' Delete</button>':'')
    +'</div></div>';
}
function manifestsHTML(){
  const list=(S.db().manifests||[]).slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  return '<div class="toolbar">'
      +'<span class="chip gold"><b>'+list.length+'</b> manifest'+(list.length===1?'':'s')+'</span>'
      +'<span class="xs faint">Newest first · every generated manifest stays on this device and in the shared copy</span>'
      +'<span class="grow"></span>'
      +'<button class="btn sm" data-man-export>'+UI.ic('download',13)+'Export list</button>'
      +'<button class="btn primary sm" data-man-new>'+UI.ic('clipboard-list',14)+' Generate manifest</button>'
    +'</div>'
    +(list.length?'<div class="grid-12 stagger" style="row-gap:12px">'+list.map(m=>'<div class="c6">'+manifestCard(m)+'</div>').join('')+'</div>'
      :'<div class="card pad">'+UI.empty({art:'clipboard-list',title:'No manifests yet',body:'A manifest is created from registered samples travelling to the same receiving laboratory. Its ID is built from the test code and the day it is made.',action:'<button class="btn primary" data-man-new>'+UI.ic('plus',14)+' Generate manifest</button>'})+'</div>');
}
function findManifest(id){ return (S.db().manifests||[]).find(m=>m.id===id); }
function exportManifestList(){
  const list=(S.db().manifests||[]).slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  if(!list.length) return UI.toast('No manifests to export yet',{type:'warn'});
  const rows=[['Manifest ID','Title','Receiving laboratory','Samples','Patient names','Tests','Generated','Generated by']]
    .concat(list.map(m=>{ const sm=manifestSamples(m);
      return [m.manifestId,m.title||'Sample Referral Manifest',m.testingHospital||'',sm.length,
        U.uniq(sm.map(x=>patientNameFor(x))).filter(n=>n&&n!==U.CONFIDENTIAL).join(', ')||U.CONFIDENTIAL,U.uniq(sm.map(x=>x.test)).join(' · '),U.fmtDate(m.createdAt||''),m.createdBy||'']; }));
  U.exportCSV('manifests-'+U.todayISO()+'.csv',rows,{title:'Generated manifests',actor:LS.auth.user.name});
  UI.toast(list.length+' manifests exported',{type:'ok'});
}
function wireManifests(){
  const r=rootEl; if(!r) return;
  r.querySelectorAll('[data-man-new]').forEach(b=>b.onclick=()=>addToManifest([]));
  r.querySelectorAll('[data-man-export]').forEach(b=>b.onclick=exportManifestList);
  r.querySelectorAll('[data-man-view]').forEach(b=>b.onclick=()=>{ const m=findManifest(b.dataset.manView); if(m) manifestPreviewModal(m); });
  r.querySelectorAll('[data-man-print]').forEach(b=>b.onclick=()=>{ const m=findManifest(b.dataset.manPrint); if(m) printManifest(m); });
  r.querySelectorAll('[data-man-del]').forEach(b=>b.onclick=()=>deleteManifest(b.dataset.manDel));
}
function deleteManifest(id){
  const man=(S.db().manifests||[]).find(m=>m.id===id); if(!man) return;
  if(!LS.auth.guard('delete')) return;
  UI.confirm({title:'Delete manifest '+man.manifestId+'?',danger:true,confirm:'Delete manifest',
    body:'The manifest is removed. The '+manifestSamples(man).length+' sample'+(manifestSamples(man).length===1?'':'s')+' on it stay in the register — only the manifest goes.'}).then(ok=>{
    if(!ok) return;
    S.commit(d=>{ d.manifests=(d.manifests||[]).filter(m=>m.id!==id);
      (d.samples||[]).forEach(x=>{ if(x.manifestId===id) x.manifestId=null; }); },
      {action:'manifest.delete',entity:'manifest',entityId:id,detail:'Deleted manifest '+man.manifestId});
    UI.toast('Manifest '+man.manifestId+' deleted',{type:'ok'});
    paintView();
  });
}

/* ——— Deleting orders ——————————————————————————————
   Duplicates are a fact of a register typed at a bench. Selection plus one press, with
   an Undo in the toast and the sample removed from any manifest it sat on. */
function deleteSamples(ids){
  ids=(ids||[]).filter(Boolean);
  if(!ids.length) return;
  if(!LS.auth.guard('delete')) return;
  const db=S.db();
  const victims=ids.map(id=>db.samples.find(s=>s.id===id)).filter(Boolean);
  if(!victims.length) return;
  const onManifest=victims.filter(x=>x.manifestId);
  const listed=victims.slice(0,8).map(x=>'<span class="mono xs">'+U.esc(x.sampleId)+'</span>').join(' · ')
    +(victims.length>8?' <span class="xs faint">and '+(victims.length-8)+' more</span>':'');
  UI.confirm({title:'Delete '+victims.length+' order'+(victims.length===1?'':'s')+'?',danger:true,
    confirm:'Delete '+victims.length,
    body:'<p class="small" style="line-height:1.7">'+listed+'</p>'
      +(onManifest.length?'<p class="small" style="margin-top:8px;line-height:1.7;color:var(--warn)">'+onManifest.length+' of them are on a manifest. They will be taken off it; the manifest itself stays.</p>':'')
      +'<p class="small" style="margin-top:8px;line-height:1.7">This removes them from the register on this device and from the shared copy at the next sync. The audit trail keeps the fact that they were deleted, and <b>Undo</b> stays in the corner for a moment.</p>'
  }).then(ok=>{
    if(!ok) return;
    const snapshot=victims.map(x=>JSON.parse(JSON.stringify(x)));
    const links=victims.filter(x=>x.manifestId).map(x=>({id:x.id,manifestId:x.manifestId,status:x.status}));
    let returned=0;
    S.commit(d=>{
      d.samples=d.samples.filter(x=>ids.indexOf(x.id)<0);
      (d.manifests||[]).forEach(m=>{ m.samples=(m.samples||[]).filter(x=>ids.indexOf(x)<0); });
      /* the bottle the order drew goes back on the shelf */
      ids.forEach(id=>{ returned+=S.restoreBottle(d,id); });
    },{action:'samples.delete',entity:'samples',detail:'Deleted '+victims.length+' order'+(victims.length===1?'':'s')+': '+snapshot.map(x=>x.sampleId).join(', ')+(returned?' · '+returned+' bottle(s) returned to stock':'')});
    st.selected.clear();
    paintView();
    UI.toast(victims.length+' order'+(victims.length===1?'':'s')+' deleted',{type:'ok',duration:9000,
      actions:[{label:'Undo',onClick:()=>{
        S.commit(d=>{
          snapshot.forEach(x=>{ if(!d.samples.some(y=>y.id===x.id)) d.samples.push(x); });
          links.forEach(l=>{ const m=(d.manifests||[]).find(y=>y.id===l.manifestId); if(m&&m.samples.indexOf(l.id)<0) m.samples.push(l.id); });
          /* the bottle drawn by that order is drawn again */
          snapshot.forEach(x=>S.drawBottle(d,x));
        },{action:'samples.delete.undo',entity:'samples',detail:'Restored '+snapshot.length+' order'+(snapshot.length===1?'':'s')});
        UI.toast('Restored '+snapshot.length+' order'+(snapshot.length===1?'':'s'),{type:'ok'});
        paintView();
      }}]});
  });
}

/* ——— Register wizard ————————————————— */
function newWizard(){
  if(!LS.auth.guard('edit')) return;
  const db=S.db();
  const tests=S.tests();
  /* The laboratory that sends these specimens is the hospital's own: Ruli DH comes first
     and is the default. Health centres stay on the list for specimens collected there. */
  const hcs=U.uniq(['Ruli DH'].concat(db.catalog.healthCenters.map(h=>h.name)));
  const hospitals=db.catalog.hospitals.map(h=>h.name).concat(['Ruli DH - GeneXpert']);
  const state={step:1,patient:{name:'',pid:'',sex:'Female',dob:'',age:''},tests:[],priority:'Routine',origin:'Ruli DH',hospital:hospitals[0],transporter:'',notes:'',sampleId:'',
    sentDate:'',recvDate:'',recvTime:''};
  /* What the target will be, stated before the sample is created. The number comes
     from the test itself — blood culture seven days, a viral haemorrhagic fever three
     — so the person registering never types it and two samples of one examination
     never disagree. Several tests on one sample: the longest of them. */
  const chosenTests=()=>state.tests.map(id=>tests.find(t=>t.id===id)).filter(Boolean);
  const wizardTargetLine=()=>{
    const list=chosenTests();
    if(!list.length) return '<div class="xs faint" style="margin-top:8px">Pick a test and its target turnaround appears here — the target is saved with the sample.</div>';
    const target=S.tatTargetForTests(list.map(t=>t.name));
    return '<div class="xs" style="margin-top:8px;color:var(--text-muted)">Target TAT <b class="mono">'+target+' days</b> — saved with the sample, from the test'+(list.length>1?' — the longest of the '+list.length+' examinations on this sample':'')+'.</div>';
  };
  const selectionTargets=()=>{
    const list=chosenTests();
    if(!list.length) return '';
    return '<div class="row gap-sm" style="margin-top:6px;flex-wrap:wrap">'+list.map(t=>
      '<span class="pill slate mono" style="font-size:9.5px">'+U.esc(t.code||'')+' · '+S.tatTarget(t.name)+'d</span>').join('')+'</div>';
  };
  /* The preview must read like the real thing: test code, month, next number. */
  const firstTestName=()=>{ const t=tests.find(x=>x.id===state.tests[0]); return t?t.name:''; };
  const previewId=()=>S.sampleId(firstTestName()||(tests[0]&&tests[0].name),U.todayISO());
  const stepHTML=()=>{
    if(state.step===1) return '<div class="wizard-step">'
      +'<div class="form-grid">'
      +'<div class="field span2"><label>Patient name</label><input class="input" id="wName" value="'+U.esc(state.patient.name===U.CONFIDENTIAL?'':state.patient.name)+'" placeholder="MUKAMANA Alice" autocomplete="off"><div class="xs faint" style="margin-top:4px">Saved on this device and printed on the referral manifest. Private-name server sync is deferred in this build. Kelvin sees it while signed in; other permitted staff can use Show names.</div></div>'
      +'<div class="field"><label>Patient / insurance ID</label><input class="input mono" id="wPid" value="'+U.esc(state.patient.pid)+'" placeholder="430129"></div>'
      +'<div class="field"><label>Sex</label><select class="select" id="wSex">'+['Female','Male'].map(x=>'<option '+(state.patient.sex===x?'selected':'')+'>'+x+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Date of birth</label><input class="input mono" type="date" id="wDob" value="'+U.esc(state.patient.dob)+'" max="'+U.todayISO()+'"><div class="xs faint" style="margin-top:4px">The age below is calculated from it.</div></div>'
      +'<div class="field"><label>Age · calculated</label><input class="input mono" id="wAge" value="'+U.esc(state.patient.age)+'" placeholder="from the date of birth" readonly><div class="xs faint" style="margin-top:4px">Leave the date blank to type an age instead.</div></div>'
      +'<div class="field"><label>Priority</label><select class="select" id="wPri">'+['Routine','STAT','Follow-up'].map(x=>'<option '+(state.priority===x?'selected':'')+'>'+x+'</option>').join('')+'</select></div></div>'
      +'<div class="hint" style="margin-top:10px">The sample ID is built from the test you choose: <span class="mono">R+code+MMYY+number</span>. STAT samples are pinned to the top of the worklist and excluded from batching.</div></div>';
    if(state.step===2) return '<div class="wizard-step">'
      +'<div class="field" style="margin-bottom:10px"><label>Search test menu</label><div class="searchbox">'+UI.ic('search',14)+'<input class="input" id="wTestSearch" placeholder="Blood culture, TB culture, viral load…"></div></div>'
      +'<div id="wTestList" style="max-height:300px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:6px">'
      +tests.map(t=>'<button class="choice '+(state.tests.includes(t.id)?'on':'')+'" data-test="'+t.id+'" data-name="'+U.esc(t.name.toLowerCase())+'"><span class="cmark">'+UI.ic('check',9)+'</span><span class="grow"><span class="ct">'+U.esc(t.name)+'</span><span class="cs" style="display:block">'+U.esc(t.cat)+' · TAT '+S.tatTarget(t.name)+'d · '+U.esc(t.code)+'</span></span></button>').join('')
      +'</div><div class="row between" style="margin-top:10px"><span class="hint" id="wTestCount">'+state.tests.length+' selected</span><span class="hint">Barcode generated on save</span></div>'
      +'<div id="wTarget">'+wizardTargetLine()+selectionTargets()+'</div>'
      +'<div class="hint" id="wRoutine" style="display:none;margin-top:6px">Blood culture carries <b>Cytology</b> and <b>Gram Stain</b> as routine — the manifest lists them first.</div></div>';
    return '<div class="wizard-step">'
      +'<div class="card pad" style="background:var(--surface-inset);margin-bottom:12px"><div class="row between"><div><div class="eyebrow">Auto-generated sample ID</div><div class="mono" style="font-size:14px;color:var(--text-strong);margin-top:3px">'+previewId()+'</div></div>'+UI.barcode(previewId())+'</div></div>'
      +'<div class="form-grid"><div class="field"><label>Originating health facility</label><select class="select" id="wOrigin">'+hcs.map(h=>'<option '+(state.origin===h?'selected':'')+'>'+U.esc(h)+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Receiving laboratory</label><select class="select" id="wHosp">'+hospitals.map(h=>'<option '+(state.hospital===h?'selected':'')+'>'+U.esc(h)+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Transporter</label><select class="select" id="wTrans"><option value="">— assign later —</option>'+S.activeStaff().map(s=>'<option '+(state.transporter===s.name?'selected':'')+'>'+U.esc(s.name)+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Collection date</label><input class="input mono" value="'+U.todayISO()+'" readonly></div>'
      +'<div class="field"><label>Shipped / dispatched on</label><input class="input mono" type="date" id="wSent" value="'+U.esc(state.sentDate)+'" max="'+U.todayISO()+'"><div class="xs faint" style="margin-top:4px">Starts Referral TAT (dispatch to result), not Testing-lab TAT.</div></div>'
      +'<div class="field"><label>Received by testing laboratory · date</label><input class="input mono" type="date" id="wRecv" value="'+U.esc(state.recvDate)+'" max="'+U.todayISO()+'"><div class="xs faint" style="margin-top:4px">Testing-lab TAT starts at the actual reception date and time.</div></div>'
      +'<div class="field"><label>Received by testing laboratory · time</label><input class="input mono" type="time" id="wRecvT" value="'+U.esc(state.recvTime)+'"><div class="xs faint" style="margin-top:4px">Leave both fields blank until arrival; it is expected within four hours after logging.</div></div>'
      +'<div class="field span2"><label>Notes for receiving laboratory</label><textarea class="textarea" id="wNote" placeholder="Triple packaging, cold chain, clinical context…">'+U.esc(state.notes)+'</textarea></div></div>'
      +'<div class="card pad" style="margin-top:12px;background:rgba(201,168,76,.05);border-color:var(--border-gold)"><div class="row gap-sm" style="flex-wrap:wrap"><span class="pill gold">'+state.tests.length+' test'+(state.tests.length===1?'':'s')+'</span><span class="pill '+ (state.priority==='STAT'?'rose':'slate')+'">'+U.esc(state.priority)+'</span><span class="pill slate">'+U.esc(state.origin)+' → '+U.esc(state.hospital)+'</span></div>'
      +wizardTargetLine()+selectionTargets()+'</div>';
  };
  const m=UI.modal({title:'Register a referred sample',sub:'Three steps · keyboard navigable · Enter advances, Esc closes.',width:'min(620px,100%)',
    body:'<div class="row between" style="margin-bottom:14px"><div class="step-dots"><span class="step-dot on"></span><span class="step-dot"></span><span class="step-dot"></span></div><span class="xs faint" id="wStepLbl">Step 1 of 3 · Patient</span></div><div id="wBody">'+stepHTML()+'</div>',
    foot:'<button class="btn ghost" data-wback hidden>'+UI.ic('arrow-left',14)+'Back</button><span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-wnext>Continue '+UI.ic('arrow-right',14)+'</button>',
    onMount:(el,close)=>{
      const body=el.querySelector('#wBody'), next=el.querySelector('[data-wnext]'), back=el.querySelector('[data-wback]');
      const syncDots=()=>{ U.$$('.step-dot',el).forEach((d,i)=>d.classList.toggle('on',i<state.step)); el.querySelector('#wStepLbl').textContent='Step '+state.step+' of 3 · '+['Patient','Tests','Routing'][state.step-1]; back.hidden=state.step===1; next.innerHTML=state.step===3?'Create sample '+UI.ic('check',14):'Continue '+UI.ic('arrow-right',14); };
      const capture=()=>{
        if(state.step===1){
          const nm=el.querySelector('#wName');
          state.patient.name=(nm?(nm.value||'').trim():'')||U.CONFIDENTIAL;
          state.patient.pid=(el.querySelector('#wPid')||{}).value||'';
          state.patient.sex=(el.querySelector('#wSex')||{}).value||'Female';
          state.patient.dob=(el.querySelector('#wDob')||{}).value||'';
          const calc=U.ageFromDob(state.patient.dob);
          state.patient.age=(calc===''?((el.querySelector('#wAge')||{}).value||''):String(calc));
          state.priority=(el.querySelector('#wPri')||{}).value||'Routine';
        }
        else if(state.step===3){ state.origin=(el.querySelector('#wOrigin')||{}).value||''; state.hospital=(el.querySelector('#wHosp')||{}).value||''; state.transporter=(el.querySelector('#wTrans')||{}).value||''; state.notes=(el.querySelector('#wNote')||{}).value||'';
          state.sentDate=(el.querySelector('#wSent')||{}).value||''; state.recvDate=(el.querySelector('#wRecv')||{}).value||''; state.recvTime=(el.querySelector('#wRecvT')||{}).value||''; }
      };
      const paint=()=>{ body.innerHTML=stepHTML(); syncDots(); wireStep(); };
      const wireStep=()=>{
        if(state.step===1){
          /* Typing or picking a date of birth fills the age at once; clearing it
             hands the field back so an age can be typed instead. */
          const dob=body.querySelector('#wDob'), age=body.querySelector('#wAge');
          if(dob&&age){
            const sync=()=>{
              const a=U.ageFromDob(dob.value);
              if(a===''){ age.readOnly=false; if(!age.value) age.value=state.patient.age||''; }
              else { age.readOnly=true; age.value=String(a); }
            };
            dob.addEventListener('input',sync);
            dob.addEventListener('change',sync);
            sync();
          }
        }
        if(state.step===2){
          const companionIds=name=>routineWith(name).map(n=>{ const c=tests.find(x=>x.name===n); return c&&c.id; }).filter(Boolean);
          const paintRoutine=()=>{
            const bc=tests.find(t=>t.name==='Blood Culture');
            const on=!!bc&&state.tests.includes(bc.id);
            const note=body.querySelector('#wRoutine');
            if(note) note.style.display=on?'':'none';
            body.querySelectorAll('[data-test]').forEach(b=>{
              b.classList.toggle('on',state.tests.includes(b.dataset.test));
              const auto=bc&&b.dataset.test!==bc.id&&companionIds('Blood Culture').indexOf(b.dataset.test)>=0&&on;
              b.classList.toggle('routine',!!auto);
            });
            body.querySelector('#wTestCount').textContent=state.tests.length+' selected'+(on?' · Cytology and Gram Stain added as routine':'');
            /* the target is stated as the tests are chosen, never typed */
            const tgt=body.querySelector('#wTarget');
            if(tgt) tgt.innerHTML=wizardTargetLine()+selectionTargets();
          };
          body.querySelectorAll('[data-test]').forEach(b=>b.onclick=()=>{
            const id=b.dataset.test; const t=tests.find(x=>x.id===id); if(!t) return;
            if(state.tests.includes(id)){
              state.tests=state.tests.filter(x=>x!==id);
              /* dropping the culture drops the routine pair with it */
              if(t.name==='Blood Culture') state.tests=state.tests.filter(x=>companionIds('Blood Culture').indexOf(x)<0);
            } else {
              state.tests.push(id);
              companionIds(t.name).forEach(cid=>{ if(!state.tests.includes(cid)) state.tests.push(cid); });
            }
            paintRoutine();
          });
          paintRoutine();
          const search=body.querySelector('#wTestSearch');
          search.addEventListener('input',()=>{ const q=search.value.toLowerCase(); body.querySelectorAll('[data-test]').forEach(b=>{ b.style.display=(b.dataset.name+' '+b.textContent).toLowerCase().indexOf(q)>=0?'':'none'; }); });
        }
      };
      const advance=()=>{
        capture();
        if(state.step===1 && String(state.patient.pid||'').trim().length<1) return UI.toast('Enter the patient / insurance ID to continue',{type:'warn'});
        if(state.step===2 && !state.tests.length) return UI.toast('Select at least one test',{type:'warn'});
        if(state.step===3){
          if((state.recvDate&&!state.recvTime)||(!state.recvDate&&state.recvTime)) return UI.toast('Enter both the reception date and time, or leave both blank',{type:'warn'});
          const receivedStamp=state.recvDate?parseDateTime(dateTimeValue(state.recvDate,state.recvTime)):null;
          if(state.recvDate&&!receivedStamp) return UI.toast('The reception date and time are not valid',{type:'warn'});
          if(receivedStamp&&receivedStamp.getTime()>Date.now()+60000) return UI.toast('Reception cannot be recorded in the future',{type:'warn'});
          if(receivedStamp&&state.sentDate&&receivedStamp.getTime()<new Date(state.sentDate+'T00:00').getTime()) return UI.toast('Reception cannot be before the dispatch date',{type:'warn'});
        }
        if(state.step<3){ state.step++; paint(); }
        else {
          const testObjs=state.tests.map(id=>tests.find(t=>t.id===id)).filter(Boolean);
          const ordered=orderedTests({tests:testObjs.map(t=>t.name)});
          const first=testObjs.find(t=>t.name==='Blood Culture')||testObjs[0];
          const today=U.todayISO();
          /* The register row always carries the mask. The name the clerk typed goes to the
             device name store after the commit, never into a record that syncs. */
          const sample={id:U.uid('sm'),sampleId:'',patientName:U.CONFIDENTIAL,patientId:state.patient.pid,
            dob:state.patient.dob||'',age:state.patient.age||'',
            sex:state.patient.sex,
            test:first.name,testCode:first.code,cat:first.cat,hospital:state.hospital,healthFacility:state.origin,district:'Gakenke',
            collectionDate:today,collectionAt:U.nowISO(),sentDate:state.sentDate||null,
            /* Registration records collection. Shipment and reception are separate
               events; only an actual reception date/time starts the TAT clock. */
            receivedAt:state.recvDate?dateTimeValue(state.recvDate,state.recvTime):null,
            receivedBy:state.recvDate?LS.auth.user.name:null,
            resultedAt:null,status:state.recvDate?'Received':state.sentDate?'Shipped':'Collected',
            priority:state.priority,
            /* The target is saved WITH the sample, from the tests it carries — it is a
               property of the examination, not something a clerk types. Several tests:
               the longest of them, because the sample is not back until the last one is. */
            tatTargetDays:S.tatTargetForTests(testObjs.map(t=>t.name)),notes:state.notes,transporter:state.transporter,
            collector:LS.auth.user.name,source:'register',manifestId:null,tests:ordered};
          /* Save the name before creating the sample: if device storage fails, leave
             the form open rather than silently dropping what the clerk typed. */
          if(state.patient.name && state.patient.name!==U.CONFIDENTIAL && !S.setPatientName(sample.id,state.patient.name,{actor:LS.auth.user.name}))
            return UI.toast('Name could not be saved on this device. Check storage and retry.',{type:'err',duration:8000});
          /* The ID is taken inside the commit, from the test chosen and this month. */
          let sid='', drawn=null;
          S.commit(d=>{ sid=S.takeSampleId(first.name,today,d); sample.sampleId=sid; d.samples.push(sample);
            /* a blood culture takes one bottle off the shelf — and only a blood culture */
            drawn=S.drawBottle(d,sample); },
            {action:'sample.register',entity:'samples',entityId:sample.id,
             detail:'Registered '+sid+' · '+first.name+' · '+state.priority+' → '+state.hospital+(drawn?' · 1 '+(drawn.ageGroup||'')+' bottle drawn':'')});
          /* The name the clerk typed is kept in the name store, whether or not the column
             happens to be open. The sample itself carries the mask. */
          if(state.patient.name && state.patient.name!==U.CONFIDENTIAL){
            S.audit({action:'sample.name_recorded',entity:'samples',entityId:sample.id,detail:'Patient name recorded at registration for '+sample.sampleId});
            S.save(true);
          }
          close();
          UI.toast('Sample '+sid+' registered · barcode ready'+(drawn?' · 1 '+(drawn.ageGroup||'')+' bottle drawn':''),
            {type:'ok',actions:[{label:'Open record',onClick:()=>openSample(sample.id)}]});
          LS.shell.refresh();
        }
      };
      next.onclick=advance; back.onclick=()=>{ capture(); state.step=Math.max(1,state.step-1); paint(); };
      el.addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.tagName!=='TEXTAREA'){ e.preventDefault(); advance(); } });
      syncDots(); wireStep();
      setTimeout(()=>{ const f=el.querySelector('#wName')||el.querySelector('#wPid'); if(f) f.focus(); },80);
    }});
}

/* ——— saved views ——————————————————————— */
function savedViews(){
  const db=S.db();
  const rows=db.savedViews.filter(v=>v.module==='samples').map(v=>'<div class="list-row"><div class="lr-main"><div class="lr-title">'+U.esc(v.name)+'</div><div class="lr-sub">'+U.esc(v.owner)+' · shareable by URL</div></div><button class="btn xs" data-apply="'+v.id+'">Apply</button><button class="icon-btn" style="width:24px;height:24px" data-del="'+v.id+'">'+UI.ic('trash-2',12)+'</button></div>').join('');
  UI.drawer({title:'Saved views',eyebrow:'Filters',body:(rows||UI.empty({art:'search',title:'No saved views',body:'Save the current filter as a named view — it becomes a shareable URL.'}))
    +'<div class="thread" style="margin:12px 0"></div><button class="btn wide" data-save-view>'+UI.ic('plus',14)+'Save current filter as view</button>',
    foot:'<button class="btn" data-close>Close</button>',
    onMount:(panel,close)=>{
      panel.querySelectorAll('[data-apply]').forEach(b=>b.onclick=()=>{ const v=db.savedViews.find(x=>x.id===b.dataset.apply); if(!v) return; st.filter=v.filter.priority==='STAT'?'stat':v.filter.hospital==='NRL'?'rbc':'all'; close(); paintTable(); });
      panel.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ S.commit(d=>{ d.savedViews=d.savedViews.filter(x=>x.id!==b.dataset.del); },{action:'view.delete',entity:'savedViews',entityId:b.dataset.del}); close(); UI.toast('View removed',{type:'ok'}); });
      panel.querySelector('[data-save-view]').onclick=()=>{ UI.modal({title:'Save this view',body:'<div class="field"><label>View name</label><input class="input" id="svName" placeholder="e.g. My STAT samples"></div><div class="hint" style="margin-top:8px">Saved views are shareable by URL and persist on this device.</div>',foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save view</button>',onMount:(el,cl)=>{ el.querySelector('[data-save]').onclick=()=>{ const name=el.querySelector('#svName').value.trim()||'Untitled view'; S.commit(d=>{ d.savedViews.push({id:U.uid('sv'),name,module:'samples',filter:{view:st.filter},owner:LS.auth.user.name}); },{action:'view.save',entity:'savedViews',detail:'Saved view: '+name}); cl(); close(); UI.toast('View saved',{type:'ok'}); }; }}); };
    }});
}

/* ——— painting ————————————————————————— */
function paintTable(){
  const host=rootEl.querySelector('#smpTableWrap'); if(!host) return;
  host.innerHTML=tableHTML(); wire();
}
function wire(){
  const r=rootEl;
  const search=r.querySelector('#smpSearch');
  if(search){ const deb=U.debounce(()=>{ st.q=search.value; paintTableKeepFocus(); },180); search.addEventListener('input',deb); }
  r.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{ st.filter=b.dataset.filter; st.selected.clear(); syncURL(); paintTable(); });
  r.querySelectorAll('[data-new]').forEach(b=>b.onclick=newWizard);
  r.querySelectorAll('[data-saved]').forEach(b=>b.onclick=savedViews);
  r.querySelectorAll('[data-export]').forEach(b=>b.onclick=exportCSV);
  const pn=r.querySelector('[data-private-names]'); if(pn) pn.onclick=privateNamesModal;
  const pr=r.querySelector('[data-private-results-open]'); if(pr) pr.onclick=privateResultsModal;
  const nt=r.querySelector('[data-names-toggle]'); if(nt) nt.onclick=namesModal;
  const nb=r.querySelector('[data-names-bulk]'); if(nb) nb.onclick=recordNamesBulk;
  r.querySelectorAll('[data-name-add]').forEach(b=>b.onclick=ev=>{
    ev.stopPropagation();
    const rec=(S.db().samples||[]).find(x=>x.id===b.dataset.nameAdd); if(!rec) return;
    UI.modal({title:'Record the patient name',sub:rec.sampleId+' · kept apart from the register',
      body:'<div class="field"><label>Patient name</label><input class="input" id="nmVal" autocomplete="off" placeholder="MUKAMANA Alice"></div>'
        +'<div class="hint" style="margin-top:8px">The name is stored on this device in its own store and is never included in the register that syncs or in any export.</div>',
      foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save-name>Save name</button>',
      onMount:(el2,close2)=>{
        el2.querySelector('[data-save-name]').onclick=()=>{
          const v=(el2.querySelector('#nmVal').value||'').trim();
          if(!v) return UI.toast('Type the name first',{type:'warn'});
          if(!S.setPatientName(rec.id,v,{actor:LS.auth.user.name})) return UI.toast('Name could not be saved on this device. Check storage and retry.',{type:'err',duration:8000});
          S.audit({action:'sample.name_recorded',entity:'samples',entityId:rec.id,detail:'Patient name recorded'});
          close2(); UI.toast('Name recorded',{type:'ok'}); LS.shell.refresh();
        };
      }});
  });
  r.querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>{ st.limit=0; paintTable(); });
  r.querySelectorAll('[data-sort]').forEach(th=>th.onclick=()=>{ const k=th.dataset.sort; if(st.sort===k) st.dir=st.dir==='asc'?'desc':'asc'; else { st.sort=k; st.dir='desc'; } paintTable(); });
  r.querySelectorAll('[data-open]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); openSample(b.dataset.open); });
  r.querySelectorAll('[data-edit]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); editSample(b.dataset.edit); });
  r.querySelectorAll('[data-row]').forEach(tr=>tr.onclick=e=>{ if(e.target.closest('[data-check]')) return; openSample(tr.dataset.row); });
  r.querySelectorAll('[data-check]').forEach(cb=>cb.onclick=e=>{ e.stopPropagation(); const id=cb.dataset.check; if(st.selected.has(id)) st.selected.delete(id); else st.selected.add(id); paintTable(); });
  r.querySelectorAll('[data-bulk-clear]').forEach(b=>b.onclick=()=>{ st.selected.clear(); paintTable(); });
  r.querySelectorAll('[data-bulk-delete]').forEach(b=>b.onclick=()=>deleteSamples(Array.from(st.selected)));
  r.querySelectorAll('[data-bulk-manifest]').forEach(b=>b.onclick=()=>addToManifest(Array.from(st.selected)));
  r.querySelectorAll('[data-bulk-export]').forEach(b=>b.onclick=()=>{ const rows=[['Sample ID','Patient','Test','Origin','Hospital','Priority','Status','Collected']].concat(S.db().samples.filter(s=>st.selected.has(s.id)).map(s=>[s.sampleId,patientNameFor(s),orderedTests(s).join(' · '),s.healthFacility,s.hospital,s.priority,s.status,s.collectionDate])); U.exportCSV('samples-selection-'+U.todayISO()+'.csv',rows,{title:'Referred samples — selection',actor:LS.auth.user.name}); UI.toast(rows.length-1+' samples exported',{type:'ok'}); });
  // infinite scroll
  const scroll=r.querySelector('#smpScroll');
  if(scroll){ onScroll=U.throttle(()=>{ if(!st.limit) return; if(scroll.scrollTop+scroll.clientHeight>scroll.scrollHeight-120){ const list=filtered(); if(st.limit<list.length){ st.limit=0; const keep=scroll.scrollTop; paintTable(); const ns=rootEl.querySelector('#smpScroll'); if(ns) ns.scrollTop=keep; } } },300); scroll.addEventListener('scroll',onScroll); }
}
function paintTableKeepFocus(){
  const v=st.q; paintTable();
  const s=rootEl.querySelector('#smpSearch'); if(s){ s.value=v; s.focus(); s.setSelectionRange(v.length,v.length); }
}
function syncURL(){
  try{ const qs=[]; if(st.filter&&st.filter!=='all') qs.push('filter='+st.filter); if(st.tab==='manifests') qs.push('tab=manifests'); history.replaceState(null,'','#/samples'+(qs.length?'?'+qs.join('&'):'')); }catch(e){}
}
function exportCSV(){
  const list=filtered();
  const rows=[['Sample ID','Patient','Patient ID','Sex','Test','Category','Priority','Status','Origin facility','Receiving lab','Collected','TAT target used by both clocks (d)','Referral TAT (dispatch to result, h)','Testing-lab TAT (reception to result, h)','Testing-lab TAT basis','TAT basis set by','Result','Flag','Collector']]
    .concat(list.map(s=>{
      const referral=S.referralTATFor(s), testing=S.testingLabTATFor(s);
      const basis=testing.startFrom==='reception'?'Actual reception':testing.estimated?'Estimated from result report date':s.tatReceptionFallback==='unknown'?'Unknown':testing.done?'Unknown · no choice recorded':'Awaiting reception';
      return [s.sampleId,patientNameFor(s),s.patientId,s.sex,orderedTests(s).join(' · '),s.cat,s.priority,s.status,s.healthFacility,s.hospital,s.collectionDate,s.tatTargetDays,
        referral.durationAvailable?Math.round(referral.elapsedH):'',testing.durationAvailable?Math.round(testing.elapsedH):'',basis,
        s.tatReceptionFallbackBy||s.receivedBy||'',s.resultValue==null?'':s.resultValue,s.flag||'',s.collector||''];
    }));
  U.exportCSV('referred-samples-'+U.todayISO()+'.csv',rows,{title:'Referred samples register',actor:LS.auth.user.name});
  UI.toast(list.length+' samples exported with letterhead metadata',{type:'ok'});
}

/* ——— Two views over the same register: the orders, and the manifests ————— */
function viewTabsHTML(){
  const tab=(st&&st.tab)==='manifests'?'manifests':'samples';
  const cnt=counts();
  const mk=(k,label,n)=>'<button class="filter-tab '+(tab===k?'on':'')+'" data-tab="'+k+'">'+label+'<span class="cnt">'+n+'</span></button>';
  return '<div class="filters" id="smpTabs" style="margin-bottom:12px">'
    +mk('samples','Samples',cnt.register)
    +mk('manifests','Manifests',(S.db().manifests||[]).length)
    +'</div>';
}
function pressureChart(scope){
  if(!scope) return;
  const host=scope.querySelector('#smpPressure'); if(!host) return;
  const active=S.db().samples.filter(s=>!s.resultedAt).map(s=>S.tatFor(s));
  const timed=active.filter(t=>t.started&&Number.isFinite(t.ratio)&&t.ratio>=0);
  const buckets=[['> 100% (breached)',timed.filter(t=>t.ratio>1).length,'rose'],['80–100% (at risk)',timed.filter(t=>t.ratio>.8&&t.ratio<=1).length,'amber'],['40–80%',timed.filter(t=>t.ratio>.4&&t.ratio<=.8).length,'gold'],['< 40%',timed.filter(t=>t.ratio<=.4).length,'teal']];
  C.hbars(host,{items:buckets.map(([label,value,tone])=>({label,value,display:value+'',tone}))});
  // This chart is painted after the page reveal pass, so its rows need revealing here.
  host.querySelectorAll('.reveal').forEach(el=>el.classList.add('in'));
  const unclassified=active.length-timed.length;
  if(unclassified) host.insertAdjacentHTML('beforeend','<p class="xs faint" style="margin-top:8px">'+unclassified+' active sample'+(unclassified===1?'':'s')+' not yet in the Testing-lab TAT (reception to result) pressure bands: awaiting actual reception or missing a valid clock.</p>');
}
/* The phone must show what the machine shows. This chip is the answer to "is this the
   latest?" — it names the last read and pulls the shared copy on a press. */
function freshnessChip(){
  const SY=LS.sync;
  if(!SY||!SY.configured||!SY.configured()) return '<span class="pill slate" data-tip="This device has no shared copy — everything here is local.">'+UI.ic('hard-drive',11)+' Local device</span>';
  const f=(SY.freshness&&SY.freshness())||{text:'not synced yet'};
  const tone=(f.ms==null)?'amber':(f.ms>120000?'amber':'teal');
  return '<button class="btn sm" data-refresh title="Read the shared copy now">'+UI.ic('refresh-cw',13)
    +' <span style="color:var(--text-muted)">'+(f.known?'Updated '+U.esc(f.text):'Not synced yet')+'</span></button>';
}
function wireFreshness(){
  const b=rootEl&&rootEl.querySelector('[data-refresh]'); if(!b) return;
  b.onclick=async()=>{
    if(!LS.sync||!LS.sync.refresh) return;
    b.disabled=true; const label=b.innerHTML;
    b.innerHTML=UI.ic('refresh-cw',13)+' <span style="color:var(--text-muted)">Reading…</span>';
    /* an explicit press means "give me what the other device has", so it is a pull, not a
       comparison — the local copy is kept as a restore point */
    try{
      const res=(LS.sync.pullLatest?await LS.sync.pullLatest():await LS.sync.refresh({loud:true}));
      if(res&&res.ok){
        const n=res.after&&res.after.samples;
        UI.toast(res.action==='pulled'
          ? 'Showing the shared register'+(typeof n==='number'?' · '+n+' orders':'')
          : 'Already up to date',{type:'ok'});
      } else if(res&&res.reason){ UI.toast(res.reason,{type:'warn'}); }
    }catch(e){ UI.toast('Could not read the shared copy',{type:'err'}); }
    b.disabled=false; b.innerHTML=label;
    paintView();
  };
}
/* Opening a data screen on a device that has been asleep for a while asks once. */
function catchUp(){
  const SY=LS.sync;
  if(!SY||!SY.configured||!SY.configured()||!SY.refresh) return;
  const f=SY.freshness?SY.freshness():{ms:null};
  if(f.ms==null||f.ms>20000) setTimeout(()=>{ SY.refresh().then(()=>{ try{ paintView(); }catch(e){} }).catch(()=>{}); },250);
}
function paintView(){
  if(!rootEl) return;
  const host=rootEl.querySelector('#smpView'); if(!host) return;
  const tab=(st&&st.tab)==='manifests'?'manifests':'samples';
  const tabs=rootEl.querySelector('#smpTabs'); if(tabs) tabs.outerHTML=viewTabsHTML();
  const head=rootEl.querySelector('#smpHeadActions');
  if(head) head.innerHTML = freshnessChip()
    +(tab==='manifests'
      ? '<button class="btn" data-man-export>'+UI.ic('download',15)+' Export list</button><button class="btn primary magnetic" data-man-new>'+UI.ic('clipboard-list',15)+' Generate manifest</button>'
      : '<button class="btn" data-export>'+UI.ic('download',15)+' Export</button><button class="btn" data-saved>'+UI.ic('book-marked',15)+' Saved views</button><button class="btn primary magnetic" data-new>'+UI.ic('plus',15)+' Register sample</button>');
  wireFreshness();
  if(tab==='manifests'){
    host.innerHTML=manifestsHTML();
    wireManifests();
  } else {
    /* The register is the screen, so it takes the full width and the fold: a
       table squeezed into eight of twelve columns pushed the last fields off the
       edge while a third of the page stayed empty underneath. The three small
       cards sit under it, side by side, and the TAT table joins them at the foot
       instead of leaving a lone narrow column of nothing. */
    host.innerHTML='<div id="smpTableWrap">'+tableHTML()+'</div>'
     +'<div class="grid-12" style="margin-top:14px">'
       +'<div class="c4">'+referralPanel()+'</div>'
       +'<div class="c4">'+UI.card({title:'Testing-lab TAT pressure',sub:'Active samples · reception to result target consumed',icon:'gauge',body:'<div id="smpPressure"></div>'})+'</div>'
       +'<div class="c4">'+throughputMini()+'</div>'
     +'</div>'
     +'<div style="margin-top:14px">'+tatByLabCard()+'</div>';
    pressureChart(host);
    host.querySelectorAll('[data-edit-labs]').forEach(b=>b.onclick=labEditor);
    wire();
  }
  rootEl.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
    if(st.tab===b.dataset.tab) return;
    st.tab=b.dataset.tab; st.selected.clear(); syncURL(); paintView();
  });
  renderHeadMeta();
}
/* The subtitle follows the tab: the count in the header must describe what is on screen. */
function renderHeadMeta(){
  if(!rootEl) return;
  const sub=rootEl.querySelector('.page-head .sub'); if(!sub) return;
  const cnt=counts();
  sub.textContent=(st&&st.tab)==='manifests'
    ? 'Every manifest generated from this register, newest first. Open one to view, print or export the sheet you would hand the driver. '+((S.db().manifests||[]).length)+' on this device.'
    : 'Chain of custody you can feel — every registration, handoff and result is signed. '+cnt.active+' active samples, '+cnt.overdue+' past target.';
}

M.render=function(root,params){
  rootEl=root; st={q:params.q||'',filter:params.filter||'all',selected:new Set(),limit:0,sort:'collected',dir:'desc',tab:params.tab==='manifests'?'manifests':'samples'};
  root.innerHTML='<div class="page-head"><div><h1>Referred samples</h1><div class="sub"></div></div><div class="actions" id="smpHeadActions"></div></div>'
   +viewTabsHTML()
   +'<div id="smpView"></div>';
  paintView();
  catchUp();
  if(M._nsHandler) document.removeEventListener('ls:new-sample',M._nsHandler);
  M._nsHandler=()=>newWizard();
  document.addEventListener('ls:new-sample',M._nsHandler);
  if(params.new) setTimeout(newWizard,120);
  if(params.manifest) setTimeout(()=>addToManifest([]),120);
  if(params.id) setTimeout(()=>openSample(params.id),120);
  if(params.tab||params.filter) syncURL();
};
M.paintView=paintView;
M.openSample=openSample;
M.newSample=newWizard;
})();
