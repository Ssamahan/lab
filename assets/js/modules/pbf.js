/* ============================================================================
   MODULE · PBF EVALUATION — performance-based financing for health centres
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store, SY=LS.sync;
const M={}; LS.modules.pbf=M;
let rootEl=null, sort='total', q='';
/* Domains are data, not constants: the district decides how many there are, what
   they are called and how they should read on the report. They live in
   db.pbfDomains so a domain can be renamed, re-weighted, added or removed without
   a code change, and every question is allocated to one of them by hand. */
const SEED_DOMAINS=[
  {key:'quality',label:'Quality management',weight:20},
  {key:'tat',label:'Turnaround & referral',weight:20},
  {key:'stock',label:'Commodity security',weight:15},
  {key:'data',label:'Data quality & reporting',weight:15},
  {key:'hr',label:'Staffing & competency',weight:15},
  {key:'infra',label:'Infrastructure & safety',weight:15}
];
function domains(){
  const db=S.db();
  if(!db.pbfDomains||!db.pbfDomains.length) db.pbfDomains=SEED_DOMAINS.map(d=>Object.assign({},d));
  return db.pbfDomains;
}
function domainById(k){ return domains().find(d=>d.key===k); }
function domainLabel(k){ const d=domainById(k); return d?d.label:k; }
/* The percentage is printed inside the index chart, not only in the tooltip. */
function bandColor(v){
  return v==null?'var(--text-faint)':v>=90?'var(--idx-g2)':v>=80?'var(--idx-g1)':v>=75?'var(--idx-r1)':'var(--idx-r2)';
}
/* ——— Assessors ————————————————————————————————
   The district PBF assessor is the person using the console (Kelvin by default);
   any other lab staff member can be picked from the roster, or typed in once and
   kept. Compliance is measured against the date the visit was planned for. */
function assessorNames(){
  const db=S.db();
  const out=[LS.auth.user.name||'Kelvin'];
  (S.activeStaff?S.activeStaff():[]).forEach(p=>{ if(p.name) out.push(p.name); });
  (db.pbfAssessors||[]).forEach(n=>out.push(n));
  schedule().forEach(sc=>{ if(sc.assessor && !/district pbf team/i.test(sc.assessor)) out.push(sc.assessor); });
  (db.pbfVisits||[]).forEach(v=>{ if(v.assessor) out.push(v.assessor); });
  return U.uniq(out.filter(Boolean));
}
function addAssessor(name){
  name=String(name||'').trim(); if(!name) return;
  if(assessorNames().indexOf(name)>=0) return;
  S.commit(d=>{ d.pbfAssessors=d.pbfAssessors||[]; if(d.pbfAssessors.indexOf(name)<0) d.pbfAssessors.push(name); },
    {action:'pbf.assessor.add',entity:'pbf',detail:name});
}
/* Planned vs actual. A slot is compliant when the visit happened on or before the
   planned date; late by n days otherwise; missed when the planned date has passed
   with no visit and no explicit “not visited” confirmation to excuse it. */
/* Why a planned visit was late, or was not made. The district separates what the
   assessor controls from what the administration controls: a missing vehicle is
   not an assessor's failure, and the compliance figure has to say so. */
const DELAY_REASONS={
  '':{label:'— not stated —',admin:false},
  fault:{label:'Assessor’s side (own schedule, workload, fault)',admin:false},
  vehicle:{label:'No vehicle available',admin:true},
  fuel:{label:'No fuel / transport budget',admin:true},
  funds:{label:'Facilitation funds not released',admin:true},
  weather:{label:'Roads impassable (rain, landslide)',admin:true},
  other:{label:'Other — explained in the note',admin:true}
};
function reasonOf(v){ return DELAY_REASONS[v]||DELAY_REASONS['']; }
function slotCompliance(sc){
  const visits=(S.db().pbfVisits||[]).filter(v=>v.hcName===sc.hcName && (!sc.quarter || v.quarter===sc.quarter));
  const visit=sc.visitId?visits.find(v=>v.id===sc.visitId):null;
  const actual=visit?String(visit.date).slice(0,10):(sc.visitedAt?String(sc.visitedAt).slice(0,10):null);
  const planned=sc.plannedDate?String(sc.plannedDate).slice(0,10):null;
  const assessor=visit?(visit.assessor||sc.assessor||''):(sc.assessor||'');
  const why=reasonOf(sc.delayReason);
  if(actual&&planned){
    const late=Math.round((new Date(actual)-new Date(planned))/86400000);
    /* A visit made late for an administrative reason is still late, but the
       district counts it apart from the assessor's own record. */
    if(late>0) return {state:why.admin?'lateAdmin':'late',late:Math.max(0,late),planned,actual,assessor,sc,visit,why};
    return {state:'onTime',late:0,planned,actual,assessor,sc,visit,why};
  }
  if(actual) return {state:'onTime',late:0,planned,actual,assessor,sc,visit,why};
  if(sc.status==='notVisited') return {state:why.admin?'excused':'missed',late:0,planned,actual:null,assessor,sc,visit,why};
  if(planned && planned<U.todayISO()) return {state:why.admin?'excused':'missed',late:0,planned,actual:null,assessor,sc,visit,why};
  return {state:'upcoming',late:0,planned,actual:null,assessor,sc,visit,why};
}
function complianceSummary(){
  const all=schedule().map(slotCompliance);
  const onTime=all.filter(x=>x.state==='onTime').length;
  const late=all.filter(x=>x.state==='late').length;
  const lateAdmin=all.filter(x=>x.state==='lateAdmin').length;
  const missed=all.filter(x=>x.state==='missed').length;
  const upcoming=all.filter(x=>x.state==='upcoming').length;
  const excused=all.filter(x=>x.state==='excused').length;
  /* Compliance counts only what the assessor controlled: on-time visits over
     on-time + late-by-fault + missed-by-fault. Administration holds are reported
     beside it and never folded into the percentage. */
  const done=onTime+late+missed;
  const pct=done?Math.round(onTime/done*100):null;
  const by={};
  all.forEach(x=>{ const k=x.assessor||'Unassigned';
    const b=by[k]=by[k]||{name:k,onTime:0,late:0,lateAdmin:0,missed:0,upcoming:0,excused:0,done:0,lateDays:0};
    b[x.state]=(b[x.state]||0)+1;
    if(x.state==='onTime'||x.state==='late'){ b.done++; b.lateDays+=x.late; } });
  const people=Object.keys(by).map(k=>{ const b=by[k];
    b.judged=b.onTime+b.late+b.missed;
    b.pct=b.judged?Math.round(b.onTime/b.judged*100):null; return b; })
    .sort((a,b)=>(b.done-a.done)||((b.pct==null?-1:b.pct)-(a.pct==null?-1:a.pct)));
  return {all,onTime,late,lateAdmin,missed,upcoming,excused,pct,done,people};
}


/* ——— Question-level evaluation ————————————————————— */
const DEFAULT_QUESTIONS=[
  ['quality','Quality control charts completed and reviewed daily'],
  ['quality','EQA/PT panels analysed and results returned on time'],
  ['quality','Non-conformances logged with corrective action'],
  ['tat','Referred samples dispatched within 24 hours'],
  ['tat','Turnaround time monitored against the test menu targets'],
  ['tat','Rejection and re-draw rate reviewed monthly'],
  ['stock','Stock cards match physical counts'],
  ['stock','No stock-out of tracer commodities in the quarter'],
  ['data','Register complete: no missing patient or result fields'],
  ['data','Monthly HMIS/lab report submitted by the 5th'],
  ['data','Results traceable to specimen and requester'],
  ['hr','Duty roster published and followed'],
  ['hr','Every staff member has a current competency file'],
  ['hr','Safety briefing and PEP protocol known by all staff'],
  ['infra','Equipment maintenance log up to date'],
  ['infra','Waste segregation and sharps disposal correct'],
  ['infra','Water, power and bench space adequate for the workload']
];
/* The questionnaire is worth 25 marks in total, and the marks are not spread
   evenly across the nine questions — the chain-of-custody and register items are
   worth more than a document check. Each question carries its own maximum, so a
   question can be re-weighted without touching the others. */
const Q_MARKS_25=[5,3,3.5,2,2,2,3,2.5,2];
const Q_MARK_DEFAULT=2;          /* a new question starts at 2 of the 25 marks */
const Q_MAX_DEFAULT=25;          /* legacy constant used by the 6.6 migration only */
/* Marks are shown as written on the form: 5, 3.5, 2.5 — never 3.5000000001. */
function fmtMarks(v){ const n=Math.round((+v||0)*10)/10; return String(n); }
function totalMarks(qs){ return Math.round(U.sum(qs||questions(),q=>+q.max||0)*10)/10; }

function questions(){
  const db=S.db();
  if(!db.pbfQuestions){
    db.pbfQuestions=DEFAULT_QUESTIONS.map(([domain,text],i)=>({id:'q'+(i+1),domain,text,max:Q_MAX_DEFAULT,active:true}));
  }
  /* One-time migration: the bank used to be uniform 5-mark questions and carried
     a cold-chain indicator that this console no longer evaluates. Marks are
     rescaled to 25 per question so every stored percentage is preserved. */
  if(!db.meta.pbfQ66){
    db.meta.pbfQ66=true;
    (db.pbfQuestions||[]).forEach(q=>{
      const m=+q.max||5;
      if(m!==Q_MAX_DEFAULT){
        const f=Q_MAX_DEFAULT/m;
        (db.pbfVisits||[]).forEach(v=>{ if(v.answers&&v.answers[q.id]!=null) v.answers[q.id]=Math.round(v.answers[q.id]*f); });
        q.max=Q_MAX_DEFAULT;
      }
      if(/cold chain|temperature log/i.test(q.text)) q.deleted=true;
    });
    try{ S.save(); }catch(e){}
  }
  /* The questionnaire has an order of its own. It is stored as `order` on each
     question so a question can be dragged into the position it has on the paper
     form, and the numbering you see in the console is the same numbering the
     assessor writes on the sheet. */
  if(!db.meta.pbfQ692){
    db.meta.pbfQ692=true;
    const seeded=(db.pbfQuestions||[]).length===DEFAULT_QUESTIONS.length
      && (db.pbfQuestions||[]).every((x,i)=>x.id==='q'+(i+1));
    if(seeded){
      /* The paper questionnaire carried by the district has nine questions. The
         eight that are not on it are retired, not deleted — they can be restored
         from the bank at any time. */
      const KEEP=['q1','q2','q4','q5','q7','q8','q9','q13','q16'];
      (db.pbfQuestions||[]).forEach(q=>{ if(KEEP.indexOf(q.id)<0) q.deleted=true; });
    }
    try{ S.save(); }catch(e){}
  }
  /* One-time: the district questionnaire is out of 25 marks, split
     5 · 3 · 3.5 · 2 · 2 · 2 · 3 · 2.5 · 2. Marks are applied in questionnaire
     order and stored on the question, so moving a question carries its marks with
     it. Marks already recorded on the old 25-per-question scale are rescaled so
     every stored percentage is unchanged. */
  if(!db.meta.pbfMarks694){
    db.meta.pbfMarks694=true;
    const ordered=(db.pbfQuestions||[]).filter(q=>!q.deleted)
      .map((q,i)=>({q,o:q.order==null?(i+1)*10:+q.order})).sort((a,b)=>a.o-b.o).map(x=>x.q);
    ordered.slice(0,Q_MARKS_25.length).forEach((q,i)=>{
      const from=+q.max||1, to=Q_MARKS_25[i];
      if(from===to) return;
      const f=to/from;
      (db.pbfVisits||[]).forEach(v=>{
        if(!v.answers||v.answers[q.id]==null) return;
        v.answers[q.id]=Math.round(v.answers[q.id]*f*2)/2;
      });
      q.max=to;
    });
    try{ S.save(); }catch(e){}
  }
  const list=(db.pbfQuestions||[]).filter(q=>!q.deleted);
  list.forEach((q,i)=>{ if(q.order==null) q.order=(i+1)*10; });
  return list.sort((a,b)=>(+a.order||0)-(+b.order||0));
}
function retiredQuestions(){ return (S.db().pbfQuestions||[]).filter(q=>q.deleted); }
/* The number printed beside a question — its position on the questionnaire. */
function questionNumber(id){ const i=questions().findIndex(q=>q.id===id); return i<0?null:i+1; }
/* Drag-and-drop: put `dragId` immediately before or after `targetId`, then
   renumber the whole bank 10, 20, 30 … so the list always starts at 1. */
function dropQuestion(dragId,targetId,after){
  if(!guardQuestions()||dragId===targetId) return;
  const list=questions().filter(q=>q.id!==dragId);
  const moving=questions().find(q=>q.id===dragId);
  if(!moving) return;
  const at=list.findIndex(q=>q.id===targetId);
  if(at<0) return;
  list.splice(at+(after?1:0),0,moving);
  const order={}; list.forEach((q,k)=>{ order[q.id]=(k+1)*10; });
  S.commit(d=>{ (d.pbfQuestions||[]).forEach(q=>{ if(order[q.id]) q.order=order[q.id]; }); },
    {action:'pbf.question.reorder',entity:'pbf',entityId:dragId,detail:'moved to position '+(list.findIndex(q=>q.id===dragId)+1)});
  LS.shell.refresh();
}
function reorderQuestion(id,dir){
  if(!guardQuestions()) return;
  const list=questions().slice();
  const i=list.findIndex(q=>q.id===id); const j=i+dir;
  if(i<0||j<0||j>=list.length) return;
  const a=list[i], b=list[j]; list[i]=b; list[j]=a;
  const order={}; list.forEach((q,k)=>{ order[q.id]=(k+1)*10; });
  S.commit(d=>{ (d.pbfQuestions||[]).forEach(q=>{ if(order[q.id]) q.order=order[q.id]; }); },
    {action:'pbf.question.reorder',entity:'pbf',entityId:id,detail:(a.text||'').slice(0,50)+' ⇄ '+(b.text||'').slice(0,50)});
  LS.shell.refresh();
}
function qById(id){ return questions().find(q=>q.id===id); }
function domainQuestions(k){ return questions().filter(q=>q.domain===k); }

/* ——— Domains, weights and percentages ————————————————
   A domain exists only while it holds questions. A domain whose questions have
   all been deleted disappears from the scorecard, the heatmap and every report,
   and its weight is shared out across the domains that remain — so the columns
   on screen are always exactly the domains that are being scored. */
function liveDomains(){ return domains().filter(d=>domainQuestions(d.key).length>0); }
/* Weights are printed as whole percentages that add up to exactly 100 (largest
   remainder), so the header of a scorecard can never read 29+29+21+22 = 101. */
function domainWeights(){
  const live=liveDomains();
  const declared=U.sum(live,d=>+d.weight||0)||1;
  const raw=live.map(d=>({k:d.key,pct:(+d.weight||0)/declared*100}));
  const out={};
  domains().forEach(d=>{ out[d.key]=0; });
  if(!raw.length) return out;
  const floors=raw.map(x=>({k:x.k,base:Math.floor(x.pct),rem:x.pct-Math.floor(x.pct)}));
  let left=Math.round(raw.reduce((a,x)=>a+x.pct,0))-floors.reduce((a,x)=>a+x.base,0);
  floors.slice().sort((a,b)=>b.rem-a.rem).forEach(x=>{ if(left>0){ x.base++; left--; } });
  floors.forEach(x=>{ out[x.k]=x.base; });
  return out;
}
/* The same weights, unrounded — used for the arithmetic, never for display. */
function rawWeights(){
  const live=liveDomains(); const declared=U.sum(live,d=>+d.weight||0)||1; const out={};
  domains().forEach(d=>{ out[d.key]=0; });
  live.forEach(d=>{ out[d.key]=(+d.weight||0)/declared; });
  return out;
}
/* How much of the index a domain is actually worth, stated in marks rather than in
   the report weights: the share of all available marks that sits in that domain. */
function domainMarks(k){
  const qs=domainQuestions(k);
  return {count:qs.length, max:U.sum(qs,q=>+q.max||0)};
}
function declaredWeightTotal(){ return U.sum(domains(),d=>+d.weight||0); }
/* ——— A visit is scored on the sheet it was marked against ——————————
   The questionnaire changes between quarters, so new visits save both their question
   IDs (`qids`) and per-question maxima (`qmax`). Legacy visits can borrow maxima only
   from a saved sheet with the same FY, quarter and exact question IDs. Older records
   with no matching snapshot keep the historical current-bank fallback, which is
   exposed as provisional rather than presented as a verified historical denominator.
   A question added later is never counted against a visit that does not list it. */
function bankById(id){ return (S.db().pbfQuestions||[]).find(q=>q.id===id)||null; }
function liveQuestionIds(){ return questions().map(q=>q.id); }
/* The sheet a visit was marked on. Older visits predate qids: their sheet is the
   questions they hold marks for — the only statement the record makes about itself. */
function sheetOf(visit){
  if(visit&&Array.isArray(visit.qids)&&visit.qids.length) return visit.qids.slice();
  const a=(visit&&visit.answers)||{};
  return Object.keys(a).filter(k=>a[k]!=null&&a[k]!=='');
}
function sameVisitPeriod(a,b){
  const period=v=>{
    const fy=String(v&&v.fy||'').trim().toUpperCase().replace(/^FY\s*/,'').replace(/\s+/g,'');
    const quarter=String(v&&v.quarter||'').trim().toUpperCase();
    return fy&&/^Q[1-4]$/.test(quarter)?fy+'|'+quarter:null;
  };
  const left=period(a),right=period(b);
  return !!left&&left===right;
}
function sameQuestionSet(a,b){
  const aa=sheetOf(a).map(String).sort(), bb=sheetOf(b).map(String).sort();
  return aa.length>0&&aa.length===bb.length
    &&new Set(aa).size===aa.length&&new Set(bb).size===bb.length
    &&aa.every((id,i)=>id===bb[i]);
}
/* A legacy visit has no qmax, so today's editable bank is not evidence of the
   maximum used when it was marked. A same-period visit with the exact same saved
   question IDs can supply that historical maximum, but only when every matching
   snapshot is complete and agrees. */
function positiveMax(value){
  const n=+value;
  return Number.isFinite(n)&&n>0?n:0;
}
function matchingSheetMax(visit,id){
  const peers=(S.db().pbfVisits||[]).filter(other=>other&&other!==visit
    &&(!visit.id||other.id!==visit.id)
    &&sameVisitPeriod(other,visit)&&Array.isArray(other.qids)&&other.qids.length
    &&other.qmax&&sameQuestionSet(visit,other));
  if(!peers.length) return {found:false,max:null};
  const maxima=peers.map(other=>{
    const values=other.qids.map(qid=>positiveMax(other.qmax[qid]));
    if(values.some(value=>!value)) return null;
    return positiveMax(other.qmax[id])||null;
  });
  if(maxima.some(value=>!value)) return {found:true,max:null};
  return {found:true,max:maxima.every(value=>value===maxima[0])?maxima[0]:null};
}
/* Prefer the visit's own maximum, then an agreeing snapshot from an exact,
   same-period sheet. Legacy records with no such provenance retain the historical
   current-bank fallback; that source is reported as provisional to callers. */
function maxInfoOnSheet(visit,id){
  const snapshot=positiveMax(visit&&visit.qmax&&visit.qmax[id]);
  if(snapshot) return {max:snapshot,source:'visit'};
  const inSheet=!!(visit&&sheetOf(visit).indexOf(id)>=0);
  if(inSheet){
    const matched=matchingSheetMax(visit,id);
    if(matched.found) return matched.max
      ?{max:matched.max,source:'matching-sheet'}:{max:0,source:'unresolved'};
  }
  const q=bankById(id), bank=positiveMax(q&&q.max);
  return bank?{max:bank,source:'current-bank'}:{max:0,source:'unresolved'};
}
function maxOnSheet(visit,id){ return maxInfoOnSheet(visit,id).max; }
function scorecardOf(visit){
  const sheet=sheetOf(visit);
  const a=(visit&&visit.answers)||{};
  const marked=id=>a[id]!=null&&a[id]!=='';
  const answered=sheet.filter(marked).length;
  return {answered, total:sheet.length, complete:sheet.length>0&&answered===sheet.length,
    missing:sheet.filter(id=>!marked(id)).map(id=>bankById(id)||{id,text:'(question since removed)'})};
}
/* ——— Marks, domain percentages and the index ————————————————
   Each question uses the maximum resolved for that visit, not a blanket maximum or
   necessarily today’s value. A domain's percentage is its own marks earned over its
   own marks available — a health centre can score 60 % on a domain without that
   domain being worth 60 % of anything. The index is the whole scorecard's marks
   earned over the resolved marks available, converted to 100. The domain weights are
   the wording of the report; they never move the index. */
function domainMarksFor(visit,k){
  const sheet=sheetOf(visit), a=(visit&&visit.answers)||{};
  let got=0,max=0,answered=0,count=0,maxResolved=true;
  sheet.forEach(id=>{
    const q=bankById(id);
    if(!q){ maxResolved=false; return; }
    if(q.domain!==k) return;
    const v=a[id]; if(v!=null&&v!=='') answered++;
    const m=maxOnSheet(visit,id);
    if(!(m>0)){ maxResolved=false; return; }
    count++; max+=m;
    if(v==null||v==='') return;
    got+=U.clamp(+v,0,m);
  });
  const scorable=maxResolved&&count>0;
  return {got,max,answered,count,complete:scorable&&answered===count,scorable,
    pct:scorable?Math.round(got/max*100):null};
}
function visitScore(visit){
  const scores={};
  domains().forEach(d=>{ const m=domainMarksFor(visit,d.key); scores[d.key]=m.complete?m.pct:null; });
  return scores;
}
/* The index: marks earned across every question in use, out of the marks those
   questions are worth, ×100. No weights, no renormalising. */
function visitMarks(visit){
  const sheet=sheetOf(visit), a=(visit&&visit.answers)||{};
  let got=0,max=0,answered=0,maxResolved=sheet.length>0;
  const sources={visit:0,'matching-sheet':0,'current-bank':0,unresolved:sheet.length?0:1};
  sheet.forEach(id=>{
    const v=a[id]; if(v!=null&&v!=='') answered++;
    const info=maxInfoOnSheet(visit,id), m=info.max;
    sources[info.source]=(sources[info.source]||0)+1;
    if(!(m>0)){ maxResolved=false; return; }
    max+=m;
    if(v==null||v==='') return;
    got+=U.clamp(+v,0,m);
  });
  const onForm=liveQuestionIds();
  const addedSince=onForm.filter(id=>sheet.indexOf(id)<0);
  const droppedSince=sheet.filter(id=>{ const q=bankById(id); return !q||q.deleted; });
  const complete=sheet.length>0&&answered===sheet.length;
  const scorable=maxResolved&&max>0;
  const provenance=sources.unresolved?'unresolved'
    :sources['current-bank']?(sources.visit||sources['matching-sheet']?'mixed':'current-bank')
      :sources['matching-sheet']?'matching-sheet':sources.visit?'visit':'unresolved';
  return {got,max,answered,total:sheet.length,complete,scorable,provenance,sources,
    pct:scorable?Math.round(got/max*100):null,
    sheet,addedSince,droppedSince,onCurrentForm:addedSince.length===0};
}
function visitTotal(v){ const m=visitMarks(v); return m.complete&&m.scorable?m.pct:null; }
function visitIndexLabel(v){
  const m=visitMarks(v);
  return m.complete?(m.scorable?m.pct+'%':'index unavailable'):'marks pending';
}
function visitsFor(name){
  return (S.db().pbfVisits||[]).filter(v=>v.hcName===name).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
/* ——— Visit schedule & visit state ————————————————————
   A centre is "not yet visited" while its scheduled visit is still ahead of us
   (the quarter is running). "Not visited" is a separate, explicit statement the
   user makes — it is never inferred from a missing scorecard. */
function schedule(){ return S.db().pbfSchedule||[]; }
function latestSchedule(name){
  return schedule().filter(s=>s.hcName===name)
    .sort((a,b)=>String(b.plannedDate||'').localeCompare(String(a.plannedDate||'')))[0]||null;
}
function activeQuarter(){
  const vs=(S.db().pbfVisits||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  if(vs.length) return {quarter:vs[0].quarter||'Q1', fy:vs[0].fy||U.fyLabel()};
  return {quarter:'Q1', fy:U.fyLabel()};
}
function quarterOpen(sc){
  if(!sc) return false;
  if(sc.status==='visited') return false;
  if(sc.status==='notVisited') return false;
  return !sc.plannedDate || String(sc.plannedDate).slice(0,10)>=U.todayISO();
}
function centreState(name){
  const vs=visitsFor(name), last=vs[0], sc=latestSchedule(name);
  if(sc && sc.status==='notVisited' && (!last || String(sc.quarter||'')>=String(last.quarter||'')))
    return {key:'not-visited',label:'Not visited',detail:'confirmed '+U.fmtDate(sc.confirmedAt||sc.plannedDate)+(sc.reason?' · '+sc.reason:''),pill:'rose',schedule:sc};
  if(last){
    const card=scorecardOf(last);
    if(card.complete){
      const marks=visitMarks(last), date=U.fmtDate(last.date)+' · '+(last.quarter||'');
      if(!marks.scorable) return {key:'unscored',label:'Index unavailable',
        detail:'the saved question maxima are unavailable; no percentage is inferred · '+date,pill:'amber',schedule:sc,visit:last};
      if(marks.provenance==='matching-sheet') return {key:'reconstructed',label:'Index reconstructed',
        detail:'maxima matched to a same-period saved sheet with identical question IDs · '+date,pill:'amber',schedule:sc,visit:last};
      if(marks.provenance==='current-bank'||marks.provenance==='mixed') return {key:'provisional',label:'Provisional index',
        detail:'one or more maxima use the current question bank, not a verified historical sheet · '+date,pill:'amber',schedule:sc,visit:last};
      return {key:'visited',label:'Visited',detail:date,pill:'teal',schedule:sc,visit:last};
    }
    const detail=card.total
      ?'marks pending · '+card.answered+' of '+card.total+' questions marked'
      :'marks pending · scorecard question details are unavailable in this visit record';
    return {key:'pending',label:'Visited',detail:detail+((last.date)?' · '+U.fmtDate(last.date):''),pill:'amber',schedule:sc,visit:last};
  }
  if(sc) return {key:'due',label:'Not yet visited',detail:'scheduled '+U.fmtDate(sc.plannedDate)+' · '+(sc.quarter||'')+(sc.fy?' '+sc.fy:''),pill:'blue',schedule:sc};
  return {key:'due',label:'Not yet visited',detail:'no supervision recorded this quarter',pill:'blue',schedule:null};
}
function statusLine(r){
  const st=r.state||{key:'due',label:'Not yet visited',detail:''};
  if(st.key==='visited'){
    const m=r.visit?visitMarks(r.visit):null;
    /* Flag questions added after the visit without implying the old visit was rescored. */
    const since=m&&m.addedSince.length?(' · '+m.addedSince.length+' question'+(m.addedSince.length===1?'':'s')+' added since'):'';
    return (r.assessor||'District PBF team')+' · '+U.fmtDate(r.submitted)+since;
  }
  return st.label+' · '+st.detail;
}

/* PBF scores health centres. Ruli DH is the hospital laboratory that does the
   assessing — it is not a centre under assessment, so it never appears in the
   index, the scorecards, the plan or the visit form. */
const isPbfCentre=name=>!/^\s*ruli\s*dh\b/i.test(String(name||''));
function pbfCentres(){
  return U.uniq(S.db().catalog.healthCenters.map(h=>h.name)
    .concat((S.db().pbfVisits||[]).map(v=>v.hcName))).filter(isPbfCentre);
}
function list(){
  const names=pbfCentres();
  return names.map((name,i)=>{
    const vs=visitsFor(name);
    const state=centreState(name);
    /* A centre has a mark only when a visit carries one. There is no second source:
       a generated or half-entered scorecard is never shown in the place of a visit
       the assessor actually made. */
    const complete=vs.find(v=>scorecardOf(v).complete);
    if(!vs.length){
      return {id:'hc-'+i,name,scores:{},prior:null,submitted:null,assessor:'',visits:0,state};
    }
    void complete;
    const latest=vs[0];
    const prev=vs.slice(1).find(v=>scorecardOf(v).complete);
    const marks=visitMarks(latest);
    const dm={}; domains().forEach(d=>{ dm[d.key]=domainMarksFor(latest,d.key); });
    return {id:latest.id,name,scores:visitScore(latest),marks,dm,prior:prev?visitTotal(prev):null,
      submitted:latest.date,assessor:latest.assessor||'District PBF team',quarter:latest.quarter,fy:latest.fy,
      visit:latest,visits:vs.length,status:'draft',state};
  });
}
/* The index is the whole scorecard's marks earned over the marks available, out of
   100. Nothing is weighted: the nine questions carry 25 marks, so 25/25 is full marks and the
   district index is a plain percentage of everything that was marked. */
function total(row){
  if(!row) return null;
  if(row.marks) return row.marks.complete&&row.marks.scorable?row.marks.pct:null;
  if(row.answers){ const marks=visitMarks(row); return marks.complete&&marks.scorable?marks.pct:null; }
  return null;
}
/* ——— Bands ————————————————————————————————
   One colour language for the index everywhere: 90 % and above is the deepest
   green, 80–89 green, 75–79 light red, below 75 blood red. */
function bandOf(v){
  if(v==null) return 'slate';
  if(v>=90) return 'g2';
  if(v>=80) return 'g1';
  if(v>=75) return 'r1';
  return 'r2';
}
function bandRgb(v){ return {g2:'23,196,139',g1:'46,158,119',r1:'226,154,162',r2:'163,33,46'}[bandOf(v)]||'120,130,150'; }
const sc=v=>v==null?'—':v+'%';
function tone(v){ return v==null?'slate':bandOf(v); }
function delta(r){ const t=total(r); if(t==null) return null; return r.prior==null?0:t-r.prior; }
function stats(){
  const rows=list();
  const scored=rows.filter(r=>total(r)!=null);
  const sorted=scored.slice().sort((a,b)=>total(b)-total(a));
  return {avg:scored.length?Math.round(U.avg(scored.map(total))):null, top:sorted[0], bottom:sorted[sorted.length-1],
    below:scored.filter(r=>total(r)<80).length, improved:scored.filter(r=>delta(r)>0).length,
    scored:scored.length, pending:rows.length-scored.length, rows};
}
function kpis(){
  const s=stats(), known=!!s.scored;
  const spark=vals=>C.spark(vals,{color:'var(--gold)'});
  const card=(o,missing)=>{
    let html=UI.stat(o);
    if(missing) html=html.replace('data-count="0"','data-count-missing="1"');
    return html;
  };
  const values=s.rows.filter(r=>total(r)!=null).map(total);
  return '<div class="grid-12 stagger" style="margin-bottom:16px">'
   +'<div class="c3">'+card({label:'District average',value:known?s.avg:0,unit:known?'%':'',icon:'chart-line',formatted:known?String(s.avg):'—',note:known?s.scored+' of '+s.rows.length+' centres with a scorecard':'No complete scorecard is available for this period',spark:known?spark(values):null},!known)+'</div>'
   +'<div class="c3">'+card({label:'Leading centre',value:s.top?total(s.top):0,unit:s.top?'%':'',icon:'award',formatted:s.top?String(total(s.top)):'—',note:s.top?s.top.name:'No complete scorecard yet',spark:known?spark(values):null},!s.top)+'</div>'
   +'<div class="c3">'+card({label:'Below the green band',value:known?s.below:0,icon:'alert-triangle',formatted:known?String(s.below):'—',note:known?(s.below?'Support plan required':'Every scored centre is green'):'No complete scorecard is available to assess',spark:known?spark([s.below]):null},!known)+'</div>'
   +'<div class="c3">'+UI.stat({label:'Centres without a complete scorecard',value:s.pending,icon:'clipboard-list',formatted:String(s.pending),note:s.pending?'Includes centres with no recorded visit and recorded visits awaiting a complete scorecard':'Every centre has a complete scorecard',spark:spark([s.pending])})+'</div></div>'
   +'<div class="pbf-method-note" role="note">'
     +'<span class="pill '+(s.scored?'teal':'slate')+'">'+UI.ic('calculator',12)+'Index method</span>'
     +'<b>Marks earned ÷ marks available × 100</b>'
     +'<span class="xs faint">'+questions().length+' questions · '+liveDomains().length+' domains in use</span>'
     +'<details><summary>How it is scored</summary><p>The current sheet has '+questions().length+' questions worth '+fmtMarks(totalMarks())+' marks. Each domain reports its own percentage of its own marks; report-composition weights are separate and total 100%. A centre receives an index only after every question on that visit’s sheet is marked.</p></details>'
     +'</div>';
}
/* Visits whose scorecard is not finished. They are the reason a centre is absent
   from the index, so the count is a button that opens them, one Evaluate each. */
function awaitingVisits(){
  return (S.db().pbfVisits||[]).filter(v=>!visitMarks(v).complete)
    .sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
function awaitingDrawer(){
  const list=awaitingVisits();
  UI.drawer({title:'Awaiting marks',eyebrow:'PBF evaluation',wide:true,
    sub:list.length+' supervision'+(list.length===1?'':'s')+' on record without a complete scorecard — a centre enters the index only once every question carries a mark.',
    body:(list.length? list.map(v=>{
      const m=visitMarks(v), card=scorecardOf(v);
      const progress=card.total?card.answered+' of '+card.total+' questions marked'
        :'Question-sheet details unavailable in this visit record';
      const progressBadge=card.total
        ?'<span class="pill amber mono">'+Math.round(card.answered/card.total*100)+'% marked</span>'
        :'<span class="pill slate">Question count unavailable</span>';
      return '<div class="list-row" style="padding:9px 0"><div class="lr-main">'
        +'<div class="lr-title">'+U.esc(v.hcName)+' <span class="xs faint">· '+U.esc(v.quarter||'—')+(v.fy?' '+U.esc(v.fy):'')+'</span></div>'
        +'<div class="lr-sub">'+(v.date?U.fmtDate(v.date)+' · ':'')+U.esc(v.assessor||'Unassessed')+' · '+progress
        +(m.answered?' · '+fmtMarks(m.got)+' of '+fmtMarks(m.max)+' marks so far':'')+'</div></div>'
        +'<div class="row gap-sm">'+progressBadge
        +'<button class="btn xs primary" data-evaluate="'+v.id+'">'+UI.ic('pencil',12)+'Evaluate</button></div></div>';
    }).join('')
    :'<p class="xs faint">Every recorded visit has a complete scorecard.</p>'),
    foot:'<button class="btn" data-close>Close</button><button class="btn primary" data-new-visit>'+UI.ic('plus',15)+'Record visit</button>',
    onMount:(panel)=>{
      panel.querySelectorAll('[data-evaluate]').forEach(b=>b.onclick=()=>{ UI.closeAll(); visitModal(b.dataset.evaluate); });
      const nv=panel.querySelector('[data-new-visit]'); if(nv) nv.onclick=()=>{ UI.closeAll(); visitModal(null); };
    }});
}
/* ——— "There are no scores on this screen" ————————————————
   A device that was reset, restored from an old snapshot or set up afresh carries the
   supervision visits but not the marks in them, and the shared copy is where the marks
   survive. Rather than leaving a screen full of dashes with no explanation, the page
   says what it is missing and offers the one press that brings it back — without
   replacing anything else on the device. */
function noMarksCard(){
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return '';
  if(SY.pbfMarks&&SY.pbfMarks()>0) return '';
  const visits=(S.db().pbfVisits||[]).length;
  const conf=!!(SY.configured&&SY.configured());
  return '<div id="pbfRecover">'+UI.card({title:'No PBF marks on this device',
    sub:visits?('the '+visits+' supervision visit'+(visits===1?'':'s')+' stored here carry no marks'):'no supervision has been marked here yet',
    icon:'database',
    body:'<div class="small muted" style="line-height:1.6">A score needs marks, and the marks recorded at a supervision live in the register this device holds. '
      +'If the visits were marked on another device — or this one was reset, restored from an older backup or set up again — the shared copy still has them, and they can be brought back here on their own. Nothing else on this device is replaced.</div>'
      +'<div class="row gap-sm wrap" style="margin-top:12px">'
        +(conf?'<button class="btn primary sm" data-pbf-recover>'+UI.ic('download',13)+' Bring the marks back</button>'
              +'<button class="btn sm" data-pbf-compare>'+UI.ic('refresh-cw',13)+' Check the shared copy</button>'
             :'<button class="btn sm" data-pbf-sync>'+UI.ic('key-round',13)+' Open data &amp; sync</button>')
        +'<button class="btn sm" data-new-visit>'+UI.ic('plus',13)+' Record a visit</button>'
      +'</div>'
      +'<div id="pbfRecoverMsg" class="hint" style="margin-top:10px">'
        +(conf?'Nothing is changed until one of these is pressed.':'This device has no shared copy configured, so the marks can only be entered here.')+'</div>',
    foot:'<span>Marks are never estimated — a centre is scored only from marks that were given</span><span class="mono">'+((S.db().pbfVisits||[]).filter(v=>scorecardOf(v).total>0).length)+' marked visits</span>'})+'</div>';
}
function hero(){
  const s=stats();
  const rows=s.rows.filter(r=>total(r)!=null).sort((x,y)=>total(y)-total(x));
  const waiting=awaitingVisits();
  /* The strip carries its own numbers so the export can be drawn from them: an
     image of the index should look like the index, not like a traced screenshot. */
  const model=encodeURIComponent(JSON.stringify({type:'columns',title:'Quarterly index',
    subtitle:'Marks earned over marks available · '+rows.length+' centre'+(rows.length===1?'':'s')+' ranked',
    max:100, floor:90, floorLabel:'Target 90 % · below 80 is green, 75–79 light red, under 75 blood red',
    /* A movement exists only where a previous scorecard exists to move from; on a
       centre's first quarter the rank stands alone — no placeholder word under it. */
    items:rows.map((r,i)=>({name:r.name.replace(' HC',''),pct:total(r),band:bandOf(total(r)),rank:i+1,
      move:r.prior!=null?((total(r)-r.prior)>=0?'+':'')+(total(r)-r.prior):null}))}));
  return UI.card({title:'Quarterly index',sub:'Marks earned over the available marks on each visit’s saved sheet · changing today’s question bank does not rescore an old visit',icon:'building-2',
    tools:(waiting.length
      ?'<button class="chip gold" data-awaiting title="Open the visits still waiting for marks">'+UI.ic('file-text',12)+waiting.length+' awaiting marks'+UI.ic('chevron-right',11)+'</button>'
      :'<span class="chip slate">'+UI.ic('check-check',12)+'every visit scored</span>'),
    body:(rows.length?'<div class="pbf-strip" data-chart-model="'+model+'">'+rows.map((r,i)=>{
      const t=total(r), d=delta(r)||0;
      return '<div class="pbf-col" data-pbf="'+r.id+'" title="'+U.esc(r.name)+' · '+t+'%'+(r.marks?' · '+fmtMarks(r.marks.got)+' of '+fmtMarks(r.marks.max)+' marks':' · no marks yet')+'">'
        +'<div class="pbf-pct idx-text '+bandOf(t)+'">'+t+'<span>%</span></div>'
        /* a pixel height inside a fixed plot band: a percentage of an auto-height
           column would collapse the bar and leave the label outside the strip */
        +'<div class="pbf-bar" style="height:'+Math.round(U.clamp(t,4,100)/100*118)+'px"><span class="pbf-fill '+bandOf(t)+'"></span></div>'
        +'<div class="pbf-rank mono">#'+(i+1)+'</div><div class="pbf-name">'+U.esc(r.name.replace(' HC',''))+'</div>'
        /* A movement is only printed when there is a previous scorecard to move
           from — never a bare 0, and never a placeholder word under the name. */
        +(r.prior!=null
          ?'<div class="mono xs" style="color:var(--'+(d>0?'pos':d<0?'crit':'text-faint')+'">'+(d>0?'+':'')+d+'</div>'
          /* keep the row height so every name and rank shares one baseline, but say
             nothing: a first scorecard has no movement to report */
          :'<div class="mono xs" aria-hidden="true" style="visibility:hidden">&nbsp;</div>')+'</div>';
    }).join('')+'</div>':'<div class="chart-empty">No centre has a complete scorecard yet — record a visit to start the index</div>')
    +'<div class="pbf-axis"><span class="xs faint">0 % · no marks earned</span><span class="xs faint">90 %+ greenest · 80–89 green · 75–79 light red · below 75 blood red</span><span class="xs faint">100 % · full marks on each visit’s saved sheet</span></div>'});
}
function rowData(){
  return list().filter(r=>!q||r.name.toLowerCase().indexOf(q)>=0).slice().sort((a,b)=>{
    if(sort==='name') return a.name.localeCompare(b.name);
    const ta=total(a), tb=total(b);
    if(ta==null&&tb==null) return a.name.localeCompare(b.name);
    if(ta==null) return 1; if(tb==null) return -1;
    if(sort==='delta') return (delta(b)||0)-(delta(a)||0);
    return tb-ta;
  });
}
function centreRowHTML(r){
  const t=total(r), d=delta(r);
  return '<tr data-pbf-row="'+r.id+'" style="cursor:pointer">'
    +'<td><div class="primary-cell"><b>'+U.esc(r.name)+'</b><small>'+U.esc(statusLine(r))+'</small></div></td>'
    +liveDomains().map(domain=>{ const v=r.scores?r.scores[domain.key]:null; const m=r.dm?r.dm[domain.key]:null;
      return '<td class="num" title="'+U.esc(domain.label)+(m?' · '+fmtMarks(m.got)+' of '+fmtMarks(m.max)+' marks':'')+'"><span class="idx-chip '+bandOf(v)+'">'+(v==null?'—':v)+'</span></td>'; }).join('')
    +'<td>'+(t!=null?'<span class="pill '+tone(t)+'">'+t+'%</span>'
      :r.state&&r.state.key==='pending'?'<span class="pill amber">marks pending</span>'
      :r.state&&r.state.key==='unscored'?'<span class="pill amber">sheet maxima unavailable</span>'
      :'<span class="pill blue">not yet visited</span>')+'</td>'
    +'<td class="num xs faint">'+(r.prior==null?'—':r.prior)+'</td>'
    +'<td class="mono xs" style="color:var(--'+(d==null?'text-faint':d>0?'pos':d<0?'crit':'text-faint')+')">'+(d==null?'—':(d>0?'+':'')+d)+'</td>'
    +'<td><button class="icon-btn" style="width:26px;height:26px" data-open="'+r.id+'">'+UI.ic('chevron-right',14)+'</button></td></tr>';
}
function rowsHTML(){
  const rows=rowData(), colspan=liveDomains().length+5;
  if(!rows.length) return '<tr><td colspan="'+colspan+'"><div style="padding:26px 8px">'+UI.empty({art:'search',title:'No health centre matches',body:'Try a shorter search term.'})+'</div></td></tr>';
  const unvisited=rows.filter(r=>!r.visits&&r.state&&r.state.key==='due');
  const visible=rows.filter(r=>unvisited.indexOf(r)<0);
  let html=visible.map(centreRowHTML).join('');
  if(unvisited.length){
    html+='<tr class="pbf-unvisited-summary"><td colspan="'+colspan+'"><details class="pbf-unvisited-list"'+(q?' open':'')+'>'
      +'<summary><span><b>Not yet visited</b><small>'+unvisited.length+' centre'+(unvisited.length===1?'':'s')+' without a recorded supervision</small></span>'
      +'<span class="pill blue">'+unvisited.length+'</span></summary>'
      +'<div class="pbf-unvisited-items">'+unvisited.map(r=>'<button type="button" class="pbf-unvisited-row" data-pbf-row="'+r.id+'">'
        +'<span><b>'+U.esc(r.name)+'</b><small>'+U.esc(r.state.detail||'No supervision recorded')+'</small></span>'
        +'<span class="pill blue">Open centre</span></button>').join('')+'</div></details></td></tr>';
  }
  return html;
}
function table(){
  const w=domainWeights();
  return '<div class="card table-card"><div class="toolbar"><div class="searchbox">'+UI.ic('search',15)+'<input class="input" id="pbfSearch" placeholder="Search health centre…" value="'+U.esc(q)+'"></div>'
   +'<span class="grow"></span>'
   +'<div class="seg">'+[['total','Score'],['delta','Momentum'],['name','Name']].map(([k,l])=>'<button class="'+(sort===k?'on':'')+'" data-sort="'+k+'">'+l+'</button>').join('')+'</div></div>'
   +'<div class="dt-scroll"><table class="dt"><thead><tr><th>Health centre</th>'+liveDomains().map(d=>'<th class="num" title="'+U.esc(d.label)+'">'+U.esc(d.label.split(' ')[0])+'<span class="xs faint" style="display:block;font-weight:400">'+w[d.key]+'% weight</span></th>').join('')+'<th>Index</th><th>Prev</th><th>Δ</th><th></th></tr></thead>'
   +'<tbody id="pbfBody">'+rowsHTML()+'</tbody></table></div>'
   +'<div class="card-foot"><span>A centre carries an index only when a recorded visit has every question on its sheet marked. Each visit is scored on the questions it was marked on, so adding a question to the form never blanks an old score — the sheet it was assessed against is kept with the visit.</span><span class="mono" id="pbfCount">'+rowData().length+' of '+list().length+' centres</span></div></div>';
}
function matrix(){
  const rows=list().slice().sort((a,b)=>{ const ta=total(a), tb=total(b); if(ta==null&&tb==null) return a.name.localeCompare(b.name); if(ta==null) return 1; if(tb==null) return -1; return tb-ta; });
  const w=domainWeights();
  return UI.card({title:'Domain heatmap',sub:'Every cell is a recorded scorecard — a blank cell is a centre whose marks are not in yet',icon:'layout-grid',body:
    '<div style="overflow-x:auto"><table class="pbf-heat"><thead><tr><th></th>'+liveDomains().map(d=>'<th>'+U.esc(d.label.split(' ')[0])+'<span class="w">'+w[d.key]+'%</span></th>').join('')+'<th>Index</th></tr></thead><tbody>'
    +rows.map(r=>'<tr><td class="pbf-hc">'+U.esc(r.name)+'</td>'+liveDomains().map(d=>{
        const v=r.scores?r.scores[d.key]:null, m=r.dm?r.dm[d.key]:null;
        const scope=m&&m.max>0?fmtMarks(m.got)+'/'+fmtMarks(m.max)+' marks'
          :!r.visit?'no visit recorded'
            :r.marks&&r.marks.max>0?'no questions from this domain on this visit':'question-sheet details unavailable';
        const tip=U.esc(d.label)+' · '+U.esc(scope)+(v==null?'': ' · '+v+'%');
        if(v==null) return '<td><span class="heat-tile empty" data-tip="'+tip+'" style="--a:0.04;--tone:120,130,150">—</span></td>';
        return '<td><span class="heat-tile" data-tip="'+tip+'" style="--a:'+((v/100)*0.9+0.06).toFixed(2)+';--tone:'+bandRgb(v)+'">'+v+'</span></td>';
      }).join('')+'<td><b class="mono '+(total(r)==null?'':'idx-text '+bandOf(total(r)))+'">'+(total(r)==null?'—':total(r))+'</b></td></tr>').join('')
    +'</tbody></table></div><div class="card-foot"><span>Cell intensity maps the score. Bands: 90 %+ deep green, 80–89 green, 75–79 light red, below 75 blood red. A dash means that domain has no marks recorded for the centre.</span><span class="mono">'+liveDomains().length+' domains · '+questions().length+' questions</span></div>'});
}
function recommendationBlock(visit){
  if(!visit) return '';
  const rec=visit.recommendations||'';
  const prev=visit.previous||null;
  return '<div class="section-head"><h2>Recommendations</h2></div>'
   +'<div class="card pad" style="background:var(--surface-inset)">'
   +'<div class="eyebrow">Given at this visit</div>'
   +'<div class="small" style="margin-top:4px;line-height:1.6">'+(rec?U.esc(rec):'<span class="faint">No recommendation recorded.</span>')+'</div>'
   +(prev?'<div class="thread" style="margin:10px 0"></div><div class="eyebrow">Previous recommendation'+(prev.quarter?' · '+U.esc(prev.quarter):'')+'</div>'
     +'<div class="small" style="margin-top:4px;line-height:1.6">'+U.esc(prev.text||'—')+'</div>'
     +'<div style="margin-top:6px"><span class="pill '+(prev.addressed==='Yes'?'teal':prev.addressed==='Partly'?'amber':'rose')+'">Addressed: '+U.esc(prev.addressed||'not stated')+'</span>'
     +(prev.note?' <span class="xs faint">'+U.esc(prev.note)+'</span>':'')+'</div>'
     :'<div class="xs faint" style="margin-top:8px">First recorded supervision — there are no earlier recommendations to check.</div>')
   +'</div>';
}
function indexProvenanceNote(marks){
  if(!marks) return 'Index provenance is unavailable.';
  if(marks.provenance==='matching-sheet')
    return 'The denominator is reconstructed from a same-period saved visit with an identical question-ID set. This supports the sheet maximums but does not authenticate the recorded answer marks.';
  if(marks.provenance==='current-bank'||marks.provenance==='mixed')
    return 'At least one denominator uses current question-bank maxima because no usable historical maximum was found. Treat this index as provisional; the current bank may differ from the visit’s sheet, and the answer marks are not independently authenticated.';
  if(marks.provenance==='unresolved')
    return 'At least one question maximum cannot be resolved from this visit, an exact same-period sheet, or the current bank. No complete index is calculated; the saved answers are retained.';
  return 'The denominator uses this visit’s saved question maxima. The recorded answer marks are not independently authenticated by this report.';
}
function savedQuestionRows(visit){
  const answers=(visit&&visit.answers)||{};
  return sheetOf(visit).map((id,index)=>{
    const q=bankById(id), max=maxOnSheet(visit,id), value=answers[id];
    const marked=value!=null&&value!=='';
    const pct=marked&&max>0?Math.round(U.clamp(+value,0,max)/max*100):null;
    const ok=pct!=null&&pct>=S.PBF_MIN;
    const score=!marked?'blank':max>0
      ?fmtMarks(value)+'/'+fmtMarks(max)+' · '+pct+'%'
      :fmtMarks(value)+' · maximum unavailable';
    const toneClass=!marked||max<=0?'slate':ok?'teal':+value>=max*0.5?'amber':'rose';
    return '<div class="list-row" style="padding:6px 0"><span class="q-no mono" style="margin-right:8px">'+(index+1)+'</span><div class="lr-main">'
      +'<div class="lr-title" style="font-size:11.6px">'+U.esc(q&&q.text||'(question text unavailable)')+'</div>'
      +'<div class="lr-sub">'+U.esc(q?domainLabel(q.domain):'Domain unavailable')+' · '+(max>0?'max '+fmtMarks(max)+' marks':'maximum unavailable')+'</div></div>'
      +'<span class="pill '+toneClass+' mono">'+score+'</span></div>';
  }).join('');
}
function drawer(id){
  const r=list().find(x=>x.id===id); if(!r) return;
  const t=total(r), d=delta(r);
  const w=domainWeights();
  const st=r.state||centreState(r.name);
  const card=r.visit?scorecardOf(r.visit):{complete:false,answered:0,total:0,missing:[]};
  const cardText=!r.visit?'No visit is recorded; a scorecard is not available.'
    :card.total?card.total+' question IDs are recorded for this visit'
      :'Question-sheet details are unavailable in this visit record; question counts and an index are not inferred.';
  const completeness=!r.visit
    ?'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px"><div class="row between"><span class="small">Scorecard status</span><span class="pill blue">No visit recorded</span></div><div class="xs faint" style="margin-top:6px">A scorecard is not available until a visit is recorded.</div></div>'
    :card.total
      ?'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px"><div class="row between"><span class="small">Scorecard completeness</span><span class="pill '+(card.complete?'teal':'amber')+'">'+card.answered+' / '+card.total+' marked</span></div>'
        +UI.meter(card.answered/card.total*100,card.complete?'teal':'amber')
        +(card.complete?'':'<div class="xs faint" style="margin-top:6px">'+card.missing.length+' question'+(card.missing.length===1?'':'s')+' still blank — open the visit and mark them all to calculate the index.</div>')
        +'</div>'
      :'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px"><div class="row between"><span class="small">Scorecard status</span><span class="pill slate">Question details unavailable</span></div><div class="xs faint" style="margin-top:6px">This visit record does not provide a markable question count. No completeness percentage is shown.</div></div>';
  const maxWarning=r.visit&&r.marks
    ?'<div class="hint" style="margin-bottom:14px">'+U.esc(indexProvenanceNote(r.marks))+'</div>'
    :'';
  const questionHeader=!r.visit?'no visit recorded':card.total?card.answered+' of '+card.total+' questions':'question-sheet details unavailable';
  UI.drawer({title:r.name,eyebrow:'PBF evaluation · '+(r.quarter||'Q1')+' '+U.fyLabel(),
    sub:(st.key==='visited'?'Assessed '+U.fmtDate(r.submitted):st.label+' · '+st.detail)+' · '+U.esc(r.assessor||'District PBF team'),wide:true,body:
    '<div class="row gap-lg" style="align-items:center;margin-bottom:16px">'+(t==null?C.ring(0,{size:104,stroke:8,color:'var(--text-faint)',label:'—'}):C.ring(t,{size:104,stroke:8,color:bandColor(t)}))
    +'<div><div class="row gap-sm">'+(t==null?'<span class="pill amber">Index not calculated</span>':'<span class="pill '+tone(t)+'">Index '+t+'%</span>')
    +(r.prior!=null?'<span class="pill slate">Previous '+r.prior+'%</span>':'')
    +(d!=null?'<span class="delta '+(d<0?'down':'')+'">'+UI.ic(d>=0?'arrow-up':'arrow-down',10)+(d>0?'+':'')+d+' pts</span>':'')+'</div>'
    +'<div class="xs faint" style="margin-top:8px;max-width:380px">'+cardText+' · '+(r.marks&&r.marks.scorable?fmtMarks(r.marks.got)+' of '+fmtMarks(r.marks.max)+' marks recorded':'No verified index is available from this record')+'. The index is marks earned ÷ marks available ×100 — the only place the weights appear is the report wording. A partial scorecard is never ranked.</div></div></div>'
    +completeness+maxWarning
    +(function(){ if(!r.visit) return ''; const m=visitMarks(r.visit);
      let out='';
      /* A legacy visit with no question IDs or marks does not establish which sheet
         was used. Do not call every current question "added since" for that record. */
      if(m.sheet.length&&m.addedSince.length) out+='<div class="xs faint" style="margin-top:6px">'+m.addedSince.length+' question'+(m.addedSince.length===1?' has':'s have')+' been added to the form since this visit and '+(m.addedSince.length===1?'is':'are')+' not scored against it. '+m.sheet.length+' questions were recorded on the sheet that was marked.</div>';
      if(m.sheet.length&&m.droppedSince.length) out+='<div class="xs faint" style="margin-top:6px">'+m.droppedSince.length+' question'+(m.droppedSince.length===1?'':'s')+' from this visit '+(m.droppedSince.length===1?'is':'are')+' no longer on the form; '+(m.droppedSince.length===1?'its mark still counts':'their marks still count')+' in this score.</div>';
      return out; })()+'</div>'
    +liveDomains().map(d=>{ const v=r.scores?r.scores[d.key]:null; const m=r.dm?r.dm[d.key]:null;
      const markNote=m&&m.max>0?fmtMarks(m.got)+'/'+fmtMarks(m.max)+' marks'
        :!r.visit?'no visit recorded'
          :card.total===0?'question-sheet details unavailable'
            :r.marks&&r.marks.max>0?'no questions from this domain on this visit':'domain mark details unavailable';
      return '<div style="margin-bottom:14px"><div class="row between" style="margin-bottom:5px"><span class="small">'+U.esc(d.label)+' <span class="xs faint">· '+w[d.key]+'% of index weight · '+U.esc(markNote)+'</span></span>'
      +'<span class="mono small idx-text '+bandOf(v)+'">'+(v==null?'—':v+'%')+'</span></div>'
      +(v==null?'<div class="xs faint" role="note">No complete domain percentage is available for this visit.</div>'
        :UI.meter(v,v>=80?'teal':'rose'))+'</div>'; }).join('')
    +'<div class="section-head"><h2>Verification evidence</h2></div>'
    +'<div class="hint" role="note">This visit record does not store separate register-reconciliation, stock-card-audit, staff-interview or district-sign-off evidence. No verification date or status is inferred from the visit date.</div>'
    +recommendationBlock(r.visit)
    +'<div class="section-head"><h2>Questions evaluated</h2><span class="more">'+questionHeader+'</span></div>'
    +(r.visit&&card.total?savedQuestionRows(r.visit):!r.visit?'<p class="xs faint">No question-level visit has been logged for this centre yet.</p>'
        :'<p class="xs faint">Question-sheet details are unavailable in this saved visit. Current questions are not shown as if they were part of it.</p>')
    +'<div class="section-head"><h2>Visit history</h2><span class="more">'+(r.visits||0)+' visit'+(r.visits===1?'':'s')+'</span></div>'
    +(visitsFor(r.name).length?visitsFor(r.name).map(v=>{ const vt=visitTotal(v);
        return '<div class="list-row" data-visit="'+v.id+'" style="cursor:pointer"><div class="lr-main"><div class="lr-title" style="font-size:11.6px">'+U.esc(v.quarter||'')+' · '+U.fmtDate(v.date)+'</div><div class="lr-sub">'+U.esc(v.assessor||'')+(v.recommendations?' · '+U.esc(v.recommendations.slice(0,60)):'')+'</div></div>'
        +'<span class="pill '+tone(vt)+' mono">'+visitIndexLabel(v)+'</span></div>'; }).join(''):'<p class="xs faint">No visits logged.</p>')
    +'<div class="hint" style="margin-top:12px">Adding a visit never overwrites an earlier one — the quarterly history stays intact.</div>',
    foot:'<button class="btn" data-close>Close</button>'
      +(r.visit?'<button class="btn" data-edit>'+UI.ic('sliders',15)+(card.complete?'Adjust marks':'Enter marks')+'</button>':'')
      +'<button class="btn" data-new-visit>'+UI.ic('plus',15)+'Record visit</button><button class="btn primary" data-print>'+UI.ic('printer',15)+'Print scorecard</button>',
    onMount:(panel,close)=>{
      const ed=panel.querySelector('[data-edit]'); if(ed) ed.onclick=()=>{ close(); visitModal(r.visit.id); };
      panel.querySelector('[data-new-visit]').onclick=()=>{ close(); visitModal(null,r.name); };
      panel.querySelectorAll('[data-visit]').forEach(el=>el.onclick=()=>{ close(); visitModal(el.dataset.visit); });
      panel.querySelector('[data-print]').onclick=()=>printCentre(r);
    }});
}

/* ——— Baseline ——— from the aggregate Q1 scorecard ————— */
/* ——— Baseline ————————————————————————————————————
   The question-level marks that shipped with 6.6 were generated from the old
   aggregate scorecard. They are not evidence, so they are dropped. The district
   has confirmed four supervision visits (Coko, Minazi, Rwankuba, Muhondo) — those
   stay as visits with their scorecard still to be entered; every other centre
   reads "not yet visited". */
const BASELINE_VISITED=['Coko HC','Minazi HC','Rwankuba HC','Muhondo HC'];
function normaliseAssessors(){
  const db=S.db(); const me=(LS.auth.user&&LS.auth.user.name)||'Kelvin';
  const fix=o=>{ if(!o.assessor||/district pbf team/i.test(o.assessor)) o.assessor=me; };
  (db.pbfSchedule||[]).forEach(fix); (db.pbfVisits||[]).forEach(fix);
}
function ensureSeeded(){
  const db=S.db();
  /* One-time: the seeded plan and the confirmed visits carried a placeholder
     assessor (“District PBF team”). There is a real person behind it — whoever is
     signed in — so the compliance figures start from a name the district knows. */
  if(db.meta&&!db.meta.pbfAssessor692){ db.meta.pbfAssessor692=true; normaliseAssessors(); try{ S.save(); }catch(e){} }
  /* The four supervision visits the district confirmed are written once, and the
     test is the register itself — is the centre there or not — rather than a flag
     set before the write. A flag set first loses the write when two renders race,
     which is how a fresh device ended up with no visits at all. */
  const known=(db.pbfVisits||[]).map(v=>v.hcName);
  const missing=BASELINE_VISITED.filter(n=>known.indexOf(n)<0);
  if(!missing.length){ ensureSchedule(); return; }
  const me=(LS.auth.user&&LS.auth.user.name)||'Kelvin';
  S.commit(d=>{
    d.pbfVisits=d.pbfVisits||[];
    d.pbfSchedule=d.pbfSchedule||[];
    BASELINE_VISITED.forEach(name=>{
      if(d.pbfVisits.some(v=>v.hcName===name)) return;
      const v={id:U.uid('pbfv'),hcName:name,quarter:'Q1',fy:U.fyLabel(),date:'',assessor:me,answers:{},
        note:'Supervision visit recorded — question marks still to be entered',pending:true,confirmed:true};
      d.pbfVisits.push(v);
      if(!d.pbfSchedule.some(x=>x.hcName===name&&x.quarter===v.quarter))
        d.pbfSchedule.push({id:U.uid('pbfs'),hcName:name,quarter:v.quarter,fy:v.fy,plannedDate:'',status:'visited',visitId:v.id,visitedAt:'',assessor:me});
    });
    d.meta.pbfRealV67=true; d.meta.pbfVisitsSeeded=true; d.meta.pbfScheduleSeeded=true;
  },{action:'pbf.baseline',entity:'pbf',detail:'Question-level marks reset · '+BASELINE_VISITED.length+' recorded visits, '+(pbfCentres().length-BASELINE_VISITED.length)+' centres not yet visited'});
  ensureSchedule();
}
/* Planned supervision is entered by the user; nothing is scheduled on their behalf. */
function ensureSchedule(){
  const db=S.db();
  if(!db.pbfSchedule) db.pbfSchedule=[];
  db.meta.pbfScheduleSeeded=true;
}
function previousVisitFor(hcName, skipId){
  const current=skipId?(S.db().pbfVisits||[]).find(v=>v.id===skipId):null;
  const vs=visitsFor(hcName).filter(v=>v.id!==skipId && v.date);
  const before=current&&current.date?vs.filter(v=>String(v.date)<String(current.date)):vs;
  return before[0]||null;
}
function visitModal(id,presetCentre,presetQuarter,presetDate){
  if(!LS.auth.guard('edit')) return;
  const db=S.db();
  const v=id?(db.pbfVisits||[]).find(x=>x.id===id):null;
  const assessors=assessorNames();
  const presetSlot=presetCentre&&presetQuarter?schedule().find(sc=>sc.hcName===presetCentre&&sc.quarter===presetQuarter):null;
  const plannedFor=presetSlot&&presetSlot.plannedDate?String(presetSlot.plannedDate).slice(0,10):null;
  const centres=pbfCentres();
  const qs=questions();
  const answers=v?(v.answers||{}):{};
  const section=k=>domainQuestions(k).map(q=>{
    const val=answers[q.id];
    const info=v?maxInfoOnSheet(v,q.id):{max:positiveMax(q.max),source:'current-bank'};
    const max=info.max, inputMax=max||positiveMax(q.max)||Q_MARK_DEFAULT;
    const shownMax=max>0?'max '+fmtMarks(max)+' marks':'historical maximum unavailable';
    const pct=val==null||!(max>0)?'—':Math.round(U.clamp(+val,0,max)/max*100)+'%';
    return '<div class="row between gap-sm" style="padding:5px 0;border-bottom:1px solid var(--border)"><span class="q-no mono" style="margin-right:6px">'+questionNumber(q.id)+'</span><span class="small grow" style="max-width:65%">'+U.esc(q.text)+'<span class="xs faint"> · '+shownMax+'</span></span>'
      +'<span class="row gap-sm"><input class="input mono" data-q="'+q.id+'" type="number" min="0" max="'+inputMax+'" step="0.5" value="'+(val==null?'':val)+'" style="width:64px" placeholder="—" aria-label="'+U.esc(q.text)+'"><span class="xs faint">/'+(max>0?fmtMarks(max):'—')+'</span><span class="pill slate mono" data-qpct="'+q.id+'">'+pct+'</span></span></div>';
  }).join('');
  UI.modal({title:v?'Edit PBF visit':'Record PBF visit',
    sub:'Every question must carry a mark — a supervision only counts once the scorecard is complete.',width:'min(800px,100%)',
    body:'<div class="form-grid">'
      +'<div class="field"><label>Health centre</label><select class="select" id="pvCentre">'+centres.map(c=>'<option'+((v?v.hcName===c:presetCentre===c)?' selected':'')+'>'+U.esc(c)+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Quarter</label><input class="input mono" id="pvQuarter" value="'+U.esc(v?v.quarter:(presetQuarter||'Q1'))+'"></div>'
      +'<div class="field"><label>Visit date</label><input class="input" type="date" id="pvDate" value="'+(v&&v.date?String(v.date).slice(0,10):(presetDate||U.todayISO()))+'">'
        +(plannedFor?'<div class="xs faint" style="margin-top:4px">Planned for '+U.fmtDate(plannedFor)+' — the difference counts against assessor compliance.</div>':'')+'</div>'
      +'<div class="field"><label>Assessor</label><select class="select" id="pvAssessor">'
        +assessors.map(a=>'<option value="'+U.esc(a)+'"'+(((v?v.assessor:assessors[0])===a)?' selected':'')+'>'+U.esc(a)+'</option>').join('')
        +'<option value="__other">＋ Add another staff member…</option></select>'
        +'<input class="input" id="pvAssessorOther" placeholder="Type the assessor’s name" style="margin-top:6px;display:none"></div>'
      +'<div class="field span2"><label>Marks — every question, no blanks</label>'
        +liveDomains().map(d=>'<div style="margin-top:8px"><div class="eyebrow">'+U.esc(d.label)+' · '+domainQuestions(d.key).length+' questions · '+fmtMarks(totalMarks(domainQuestions(d.key)))+' marks</div>'+section(d.key)+'</div>').join('')
        +'<div class="row gap-sm" style="margin-top:10px;flex-wrap:wrap"><span class="pill amber" id="pvPreview">0 / '+qs.length+' marked</span><span class="pill slate" id="pvIndex">Index —</span><button class="btn xs" type="button" data-all-max>'+UI.ic('check-check',12)+'Mark all full</button><button class="btn xs" type="button" data-clear>'+UI.ic('eraser',12)+'Clear marks</button></div>'
      +'</div>'
      +'<div class="field span2" style="margin-top:6px"><label>Recommendations given at this visit</label>'
        +'<textarea class="textarea" id="pvRec" rows="2" placeholder="Two or three actions agreed with the in-charge…">'+U.esc(v?(v.recommendations||''):'')+'</textarea>'
        +'<div class="xs faint" style="margin-top:4px">Keep it short — this is what the next visit will check.</div></div>'
      +'<div class="field span2"><div id="pvPrev"></div></div>'
      +'<div class="field span2"><label>Visit note</label><input class="input" id="pvNote" value="'+U.esc(v?(v.note||''):'')+'" placeholder="Observed gaps, who was present"></div></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save visit</button>',
    onMount:(el,close)=>{
      const aSel=el.querySelector('#pvAssessor'), aOther=el.querySelector('#pvAssessorOther');
      const syncOther=()=>{ aOther.style.display=aSel.value==='__other'?'':'none'; if(aSel.value==='__other') aOther.focus(); };
      aSel.addEventListener('change',syncOther); syncOther();
      const inputs=()=>Array.from(el.querySelectorAll('[data-q]'));
      const snapshotMaxes=()=>{ const m={}; qs.forEach(q=>{ m[q.id]=+q.max||0; }); return m; };
      /* Half marks are real: a 3.5-mark question can be scored 2.5. Anything typed is
         rounded to the nearest half mark and held inside the question's maximum. */
      /* Marks already on the visit for questions that are no longer on the form stay
         with the visit: the assessor cannot re-mark a question that is not printed any
         more, and dropping the answer silently would change an old score. */
      const carried=v&&v.answers?Object.keys(v.answers).filter(id=>v.answers[id]!=null&&v.answers[id]!==''):[];
      const currentAnswers=()=>{ const a={}; inputs().forEach(i=>{
        if(i.value==='') return;
        const original=v&&v.answers?v.answers[i.dataset.q]:null;
        if(original!=null&&original!==''&&Number.isFinite(+original)&&Number.isFinite(+i.value)&&+i.value===+original){
          a[i.dataset.q]=original; return; // a no-op edit must preserve the stored source mark byte-for-byte
        }
        const m=+(i.max||Q_MARK_DEFAULT);
        a[i.dataset.q]=U.clamp(Math.round(+i.value*2)/2,0,m); });
        carried.forEach(id=>{ if(!(id in a)) a[id]=v.answers[id]; });
        return a; };
      const pct=i=>{ const cell=el.querySelector('[data-qpct="'+i.dataset.q+'"]'); if(!cell) return;
        const inputMax=+(i.max||Q_MARK_DEFAULT);
        const scoreMax=v?maxInfoOnSheet(v,i.dataset.q).max:inputMax;
        /* The displayed percentage follows this visit's saved or matched maximum,
           not the edited bank value. Unknown historical maxima stay visibly blank. */
        const mark=i.value===''?null:U.clamp(Math.round(+i.value*2)/2,0,inputMax);
        const scored=mark==null||!(scoreMax>0)?null:U.clamp(mark,0,scoreMax);
        cell.textContent = scored==null?'—':Math.round(scored/scoreMax*100)+'%';
        cell.className='pill '+(scored==null?'slate':'mono')+(scored==null?'':' '+(scored>=scoreMax?'teal':scored>=scoreMax*0.5?'amber':'rose')); };
      /* The form on screen IS the sheet this visit is being marked on, so it is handed
         over explicitly: the preview and the completeness check must never fall back to
         “what has an answer” while someone is still typing. */
      const sheet=qs.map(q=>q.id).concat(carried.filter(id=>qs.every(q=>q.id!==id)));
      const maxes=()=>{
        const out=snapshotMaxes();
        if(v){
          const previous=Object.assign({},v.qmax||{});
          sheetOf(v).forEach(id=>{
            const own=positiveMax(previous[id]);
            if(own){ previous[id]=own; return; }
            const info=maxInfoOnSheet(v,id);
            if(info.source==='matching-sheet') previous[id]=info.max;
            else if(info.source==='unresolved') previous[id]=0;
            else delete previous[id];
            if(info.source==='current-bank'||info.source==='unresolved') delete out[id];
          });
          Object.assign(out,previous); // the visit's saved or matched maxima beat today's bank
        }
        return out;
      };
      const draft=()=>{ const a=currentAnswers(); return {answers:a,qids:sheet,qmax:maxes()}; };
      const preview=()=>{ const a=currentAnswers(); const n=inputs().filter(i=>i.value!=='').length;
        const card=scorecardOf(draft());
        el.querySelector('#pvPreview').textContent=n+' / '+qs.length+' marked';
        el.querySelector('#pvPreview').className='pill '+(card.complete?'teal':'amber');
        const idx=visitMarks(draft());
        el.querySelector('#pvIndex').textContent='Index '+(card.complete&&idx.complete?idx.pct+'% — '+idx.got+' of '+idx.max+' marks':'—'); };
      inputs().forEach(i=>{ i.addEventListener('input',()=>{ pct(i); preview(); }); pct(i); });
      preview();
      const paintPrev=()=>{
        const centre=el.querySelector('#pvCentre').value;
        const prev=previousVisitFor(centre, v?v.id:null);
        const box=el.querySelector('#pvPrev');
        if(!prev){
          box.innerHTML='<div class="card pad" style="background:var(--surface-inset)"><div class="eyebrow">Previous recommendations</div><div class="xs faint" style="margin-top:4px">First recorded supervision for this centre — there is nothing to follow up yet.</div></div>';
          return;
        }
        const rec=prev.recommendations||'';
        const chosen=(v&&v.previous&&v.previous.visitId===prev.id)?v.previous:{};
        box.innerHTML='<div class="card pad" style="background:var(--surface-inset)"><div class="eyebrow">Previous recommendations · '+U.esc(prev.quarter||'')+' '+U.fmtDate(prev.date)+'</div>'
          +'<div class="small" style="margin-top:4px;line-height:1.55">'+(rec?U.esc(rec):'<span class="faint">No recommendation was written last time.</span>')+'</div>'
          +(rec?'<div class="form-grid" style="margin-top:8px"><div class="field"><label>Were they addressed?</label><select class="select" id="pvAddr">'
            +['','Yes','Partly','No'].map(o=>'<option value="'+o+'"'+((chosen.addressed||'')===o?' selected':'')+'>'+(o||'— not checked —')+'</option>').join('')+'</select></div>'
            +'<div class="field"><label>Evidence / note (optional)</label><input class="input" id="pvAddrNote" value="'+U.esc(chosen.note||'')+'" placeholder="What changed since the last visit"></div></div>':'')
          +'</div>';
      };
      paintPrev();
      el.querySelector('#pvCentre').addEventListener('change',paintPrev);
      el.querySelector('[data-all-max]').onclick=()=>{ inputs().forEach(i=>{ i.value=i.max||Q_MARK_DEFAULT; pct(i); }); preview(); };
      el.querySelector('[data-clear]').onclick=()=>{ inputs().forEach(i=>{ i.value=''; pct(i); }); preview(); };
      el.querySelector('[data-save]').onclick=()=>{
        const hcName=el.querySelector('#pvCentre').value;
        const answers=currentAnswers();
        const qids=sheet.slice();
        const qmax=maxes();
        /* A visit edited today may still be scored on questions that have since been
           retired: their marks stay on the sheet so the score does not move. */
        const card=scorecardOf({answers,qids,qmax});
        if(!card.complete){
          const first=card.missing[0];
          const input=first?el.querySelector('[data-q="'+first.id+'"]'):null; if(input) input.focus();
          return UI.toast('Every question needs a mark — '+(card.total-card.answered)+' still blank',{type:'warn'});
        }
        const vSlotId=presetSlot?presetSlot.id:null;
        const prev=previousVisitFor(hcName, v?v.id:null);
        const addrEl=el.querySelector('#pvAddr');
        const rec=el.querySelector('#pvRec').value.trim();
        const rec_previous=prev?{visitId:prev.id,quarter:prev.quarter||'',date:prev.date||'',text:prev.recommendations||'',
          addressed:addrEl?addrEl.value:'',note:(el.querySelector('#pvAddrNote')||{}).value||''}:null;
        const aSel=el.querySelector('#pvAssessor');
        let assessor=aSel.value;
        if(assessor==='__other') assessor=(el.querySelector('#pvAssessorOther').value||'').trim();
        if(!assessor) assessor=LS.auth.user.name;
        if(assessor!=='__other') addAssessor(assessor);
        const rec2={hcName,quarter:el.querySelector('#pvQuarter').value.trim()||'Q1',fy:U.fyLabel(),
          date:el.querySelector('#pvDate').value,assessor,
          answers,qids,qmax,note:el.querySelector('#pvNote').value.trim(),recommendations:rec,previous:rec_previous,pending:false};
        const vid=v?v.id:U.uid('pbfv');
        S.commit(d=>{
          d.pbfVisits=d.pbfVisits||[];
          if(v){ const x=d.pbfVisits.find(y=>y.id===v.id); if(x) Object.assign(x,rec2); }
          else d.pbfVisits.unshift(Object.assign({id:vid},rec2));
          d.pbfSchedule=d.pbfSchedule||[];
          /* If the quarter somehow holds more than one slot for a centre, fill the
             one whose planned date is closest to the visit rather than whichever
             happens to be first. */
          const cands=d.pbfSchedule.filter(x=>x.hcName===hcName && x.quarter===rec2.quarter);
          const dist=x=>x.plannedDate?Math.abs(new Date(x.plannedDate)-new Date(rec2.date)):Infinity;
          const slot=cands.find(x=>x.id===vSlotId)
            || cands.filter(x=>x.status!=='visited').sort((a,b)=>dist(a)-dist(b))[0]
            || cands[0];
          const stampCompliance=x=>{
            const planned=x.plannedDate?String(x.plannedDate).slice(0,10):null;
            if(planned&&rec2.date){
              const late=Math.round((new Date(rec2.date)-new Date(planned))/86400000);
              x.compliance=late<=0?'onTime':'late'; x.lateDays=Math.max(0,late);
            } else { x.compliance='onTime'; x.lateDays=0; }
            x.assessor=rec2.assessor;
          };
          if(slot){ slot.status='visited'; slot.visitId=vid; slot.visitedAt=rec2.date; stampCompliance(slot); }
          else d.pbfSchedule.push({id:U.uid('pbfs'),hcName,quarter:rec2.quarter,fy:rec2.fy,plannedDate:rec2.date,
            status:'visited',visitId:vid,visitedAt:rec2.date,compliance:'onTime',lateDays:0,assessor:rec2.assessor});
        },{action:'pbf.visit.'+(v?'edit':'add'),entity:'pbf',entityId:v?v.id:hcName,detail:hcName+' · '+rec2.quarter+' · index '+visitMarks(rec2).pct+'% · '+qids.length+' questions on the sheet'});
        const cslot=schedule().find(x=>x.hcName===hcName && x.quarter===rec2.quarter);
        const cl=cslot&&cslot.compliance==='late'?' · recorded '+cslot.lateDays+' day'+(cslot.lateDays===1?'':'s')+' late against the plan':cslot&&cslot.compliance==='onTime'?' · on schedule':'';
        close(); LS.shell.refresh(); UI.toast('Visit saved · index '+visitMarks(rec2).pct+'%'+cl,{type:'ok'});
      };
    }});
}
function questionModal(id){
  if(!guardQuestions()) return;
  const q=id?qById(id):null;
  const no=q?questionNumber(q.id):null;
  UI.modal({title:q?'Edit question '+(no||''):'Add evaluation question',
    sub:'Every question belongs to exactly one domain. The index ignores the weights — it is marks earned over marks available.',width:'min(560px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Question</label><textarea class="textarea" id="qbText" rows="2">'+U.esc(q?q.text:'')+'</textarea></div>'
      +'<div class="field"><label>Domain</label><select class="select" id="qbDomain">'+domains().map(d=>{ const n=domainQuestions(d.key).length; return '<option value="'+d.key+'"'+((q?q.domain:(liveDomains()[0]||domains()[0]).key)===d.key?' selected':'')+'>'+U.esc(d.label)+' ('+n+' question'+(n===1?'':'s')+', weight '+d.weight+')</option>'; }).join('')+'</select><div class="xs faint" style="margin-top:4px">Need a new domain? Use <b>Manage domains</b> in the question bank.</div></div>'
      +'<div class="field"><label>Maximum marks</label><input class="input mono" type="number" min="0.5" max="25" step="0.5" id="qbMax" value="'+(q?fmtMarks(q.max):Q_MARK_DEFAULT)+'">'
        +'<div class="xs faint" style="margin-top:4px">The nine questions add up to the 25-mark questionnaire.</div></div></div>'
      +'<div class="hint" style="margin-top:10px">Each question carries its own maximum — the nine questions add up to 25 marks, so 25/25 is 100 % of the questionnaire. A domain reports its own percentage (its marks earned over its marks available); the weights are how the report describes the composition and are renormalised to 100 over the domains that hold questions.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save question</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const text=el.querySelector('#qbText').value.trim();
        if(!text) return UI.toast('Question text required',{type:'warn'});
        const raw=parseFloat(el.querySelector('#qbMax').value);
        const max=U.clamp(Math.round((isFinite(raw)?raw:Q_MARK_DEFAULT)*2)/2,0.5,25);
        const rec={domain:el.querySelector('#qbDomain').value,text,max,active:true};
        S.commit(d=>{ d.pbfQuestions=d.pbfQuestions||questions().slice();
          if(q){ const i=d.pbfQuestions.findIndex(x=>x.id===q.id); if(i>=0) d.pbfQuestions[i]=Object.assign({},d.pbfQuestions[i],rec); }
          else d.pbfQuestions.push(Object.assign({id:U.uid('q')},rec)); },
          {action:'pbf.question.'+(q?'edit':'add'),entity:'pbf',detail:rec.text.slice(0,80)});
        close(); LS.shell.refresh(); UI.toast('Question bank updated',{type:'ok'});
      };
    }});
}
async function deleteQuestions(ids){
  if(!guardQuestions()) return;
  const list=ids.map(id=>qById(id)).filter(Boolean);
  if(!list.length) return;
  const answered=U.sum(list,q=>(S.db().pbfVisits||[]).filter(v=>v.answers&&v.answers[q.id]!=null).length);
  const ok=await UI.confirm({title:'Delete '+list.length+' question'+(list.length===1?'':'s')+'?',
    body:list.slice(0,6).map(q=>'· '+q.text).join('<br>')+(list.length>6?'<br>· and '+(list.length-6)+' more':'')
      +'<div style="margin-top:8px">The domain percentages and the index weights are recalculated from the questions that remain.'+(answered?' Marks already recorded are kept for audit and the questions can be restored.':'')+'</div>',
    confirm:'Delete '+list.length+(list.length===1?' question':' questions'),danger:true});
  if(!ok) return;
  S.commit(d=>{ (d.pbfQuestions||[]).forEach(x=>{
      if(ids.indexOf(x.id)<0) return;
      x.deleted=true; x.deletedAt=U.nowISO(); x.deletedBy=LS.auth.user.name; }); },
    {action:'pbf.question.delete',entity:'pbf',detail:list.length+' question'+(list.length===1?'':'s')+' deleted · '+list.map(q=>q.text.slice(0,32)).join(' | ').slice(0,140)});
  LS.shell.refresh(); UI.toast(list.length+' question'+(list.length===1?'':'s')+' deleted',{type:'ok'});
}
function restoreQuestion(id){
  if(!guardQuestions()) return;
  const q=(S.db().pbfQuestions||[]).find(x=>x.id===id); if(!q) return;
  S.commit(d=>{ const x=(d.pbfQuestions||[]).find(y=>y.id===id);
    if(x){ delete x.deleted; delete x.deletedAt; delete x.deletedBy; x.active=true;
      /* a restored question goes to the end of the questionnaire */
      const max=U.sum((d.pbfQuestions||[]).filter(y=>!y.deleted&&y.id!==id),y=>+y.order||0);
      x.order=(max||0)+10; } },
    {action:'pbf.question.restore',entity:'pbf',entityId:id,detail:q.text.slice(0,80)});
  LS.shell.refresh(); UI.toast('Question restored',{type:'ok'});
}
/* ——— Domain manager ————————————————————————————————
   The domain list is the district's, not the code's. Add, rename, re-weight and
   retire here; every question is allocated to a domain by hand, either from the
   question editor or in bulk from the bank. Weights are kept as written and are
   normalised to 100 for display, so a district can work in points or percentages. */
function domainModal(){
  if(!guardQuestions()) return;
  const rowsHTML=()=>domains().map(d=>{
    const qs=domainQuestions(d.key);
    return '<div class="dom-row" data-dom="'+U.esc(d.key)+'">'
      +'<input class="input" data-dom-label value="'+U.esc(d.label)+'" placeholder="Domain name">'
      +'<input class="input mono" data-dom-weight type="number" min="0" max="100" step="1" value="'+(+d.weight||0)+'" style="width:78px">'
      +'<span class="xs faint" style="min-width:88px">'+qs.length+' q · '+fmtMarks(totalMarks(qs))+' marks</span>'
      +'<button class="icon-btn" data-dom-del="'+U.esc(d.key)+'" title="'+(qs.length?'Move its questions first':'Remove domain')+'"'+(qs.length?' disabled style="opacity:.35"':'')+'>'+UI.ic('trash-2',13)+'</button>'
      +'</div>';
  }).join('');
  UI.modal({title:'Manage domains',sub:'Rename, re-weight, add or retire. Weights are normalised to 100 % of the report; they never change the index arithmetic.',width:'min(660px,100%)',
    body:'<div class="dom-head"><span>Domain</span><span>Weight</span><span>Allocation</span><span></span></div>'
      +'<div id="domList">'+rowsHTML()+'</div>'
      +'<div class="row gap-sm" style="margin-top:10px;flex-wrap:wrap"><input class="input" id="domNew" placeholder="New domain name" style="flex:1;min-width:180px">'
        +'<button class="btn xs" data-dom-add>'+UI.ic('plus',12)+'Add domain</button>'
        +'<button class="btn xs" data-dom-norm>Normalise weights to 100</button></div>'
      +'<div class="row between" style="margin-top:10px"><span class="xs faint" id="domSum"></span><span class="pill slate mono" id="domLive"></span></div>'
      +'<div class="hint" style="margin-top:10px">A domain holding no questions is left out of the scorecard, the heatmap and every report, and its weight is shared across the domains that remain. Allocate questions with “Move to domain” in the bank.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save domains</button>',
    onMount:(el,close)=>{
      const sum=()=>{ const ws=U.$$('[data-dom-weight]',el).map(i=>+i.value||0); const t=U.sum(ws,w=>w)||0;
        const elSum=el.querySelector('#domSum');
        elSum.innerHTML=t===100?'Weights total <b>100</b> — the report reads exactly as written.'
          :'Weights total <b>'+t+'</b>; the report normalises them to 100 over the domains in use.';
        elSum.style.color=t===100?'var(--pos)':'var(--text-faint)';
        el.querySelector('#domLive').textContent=liveDomains().length+' of '+(domains().length)+' domains scored';
      };
      const bind=()=>{ U.$$('[data-dom-weight]',el).forEach(i=>i.addEventListener('input',sum)); sum(); };
      bind();
      el.querySelector('[data-dom-add]').onclick=()=>{
        const label=el.querySelector('#domNew').value.trim();
        if(!label) return UI.toast('Give the domain a name',{type:'warn'});
        S.commit(d=>{ d.pbfDomains=d.pbfDomains||domains().slice();
          const base=label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'domain';
          let key=base, n=2; while(d.pbfDomains.some(x=>x.key===key)) key=base+'-'+(n++);
          d.pbfDomains.push({key,label,weight:0}); },
          {action:'pbf.domain.add',entity:'pbf',detail:label});
        close(); domainModal(); UI.toast('Domain added · allocate questions to it',{type:'ok'});
      };
      el.querySelector('[data-dom-norm]').onclick=()=>{
        const ws=U.$$('[data-dom-weight]',el); const t=U.sum(ws,i=>+i.value||0);
        if(!t) return UI.toast('Set at least one weight first',{type:'warn'});
        /* Largest remainder, so the weights add to exactly 100 and never to 102. */
        const parts=ws.map(i=>({el:i,raw:(+i.value||0)/t*100}));
        parts.forEach(p=>{ p.base=Math.floor(p.raw); p.rem=p.raw-p.base; });
        let left=100-parts.reduce((a,p)=>a+p.base,0);
        parts.slice().sort((a,b)=>b.rem-a.rem).forEach(p=>{ if(left>0){ p.base++; left--; } });
        parts.forEach(p=>{ p.el.value=p.base; }); sum();
      };
      el.querySelectorAll('[data-dom-del]').forEach(b=>b.onclick=async()=>{
        const key=b.dataset.domDel; const d=domainById(key); if(!d) return;
        if(domainQuestions(key).length) return UI.toast('Move its questions to another domain first',{type:'warn'});
        const ok=await UI.confirm({title:'Remove the domain “'+d.label+'”?',
          body:'It holds no questions, so nothing is lost from the scorecards. Weights are normalised over the domains that remain.',
          confirm:'Remove domain',danger:true});
        if(!ok) return;
        S.commit(x=>{ x.pbfDomains=(x.pbfDomains||domains()).filter(y=>y.key!==key); },
          {action:'pbf.domain.remove',entity:'pbf',detail:d.label});
        close(); domainModal();
      });
      el.querySelector('[data-save]').onclick=()=>{
        const map={}; U.$$('[data-dom]',el).forEach(row=>{
          const key=row.dataset.dom; const label=row.querySelector('[data-dom-label]').value.trim();
          const weight=U.clamp(parseInt(row.querySelector('[data-dom-weight]').value,10)||0,0,100);
          if(label) map[key]={label,weight};
        });
        S.commit(d=>{ (d.pbfDomains||domains()).forEach(x=>{ if(map[x.key]){ x.label=map[x.key].label; x.weight=map[x.key].weight; } }); },
          {action:'pbf.domain.edit',entity:'pbf',detail:Object.keys(map).length+' domains updated'});
        close(); LS.shell.refresh(); UI.toast('Domains saved',{type:'ok'});
      };
    }});
}
function moveQuestions(ids,key){
  if(!ids.length||!key) return;
  if(!guardQuestions()) return;
  const d=domainById(key); if(!d) return;
  S.commit(x=>{ (x.pbfQuestions||[]).forEach(q=>{ if(ids.indexOf(q.id)>=0) q.domain=key; }); },
    {action:'pbf.question.move',entity:'pbf',detail:ids.length+' question'+(ids.length===1?'':'s')+' → '+d.label});
  LS.shell.refresh(); UI.toast(ids.length+' question'+(ids.length===1?'':'s')+' moved to '+d.label,{type:'ok'});
}
function canEditQuestions(){ return !!(LS.auth.user&&LS.auth.user.role==='Admin'); }
/* The bank belongs to the Admin. Everyone may read it; only an Admin may change
   a question, its marks, its domain or its position. */
function guardQuestions(){
  if(canEditQuestions()) return true;
  UI.toast('Only an Admin can change the question bank',{type:'warn'});
  return false;
}
function questionBank(){
  const editable=canEditQuestions();
  const qs=questions();
  const w=domainWeights();
  const all=totalMarks(qs);
  /* One flat list in questionnaire order: the number on the left is the number on
     the paper form, the domain is a chip beside it, and the arrows move a question
     up or down until the console reads exactly like the sheet the assessor carries. */
  return UI.card({title:'Question bank',sub:qs.length+' questions, numbered in your questionnaire order',icon:'list-checks',
    tools:(editable
      ?'<span class="pill gold">'+UI.ic('shield-check',11)+'Admin only</span><button class="btn xs" data-manage-domains>'+UI.ic('layers',12)+'Manage domains</button><button class="btn xs" data-add-q>'+UI.ic('plus',12)+'Add question</button>'
      :'<span class="pill slate">'+UI.ic('lock',11)+'Read only · an Admin edits the bank</span>'),
    body:(editable?'<div class="row between gap-sm" style="padding:4px 0 8px;border-bottom:1px solid var(--border);flex-wrap:wrap">'
      +'<label class="row gap-sm" style="cursor:pointer"><input type="checkbox" data-q-all style="accent-color:var(--gold)"><span class="small">Select all '+qs.length+'</span></label>'
      +'<span class="grow"></span>'
      +'<span class="pill slate mono" id="qSelCount">0 selected</span>'
      +'<select class="select" id="qMoveTarget" style="width:auto;min-width:150px;height:30px;font-size:11px">'+domains().map(d=>'<option value="'+d.key+'">Move to: '+U.esc(d.label)+'</option>').join('')+'</select>'
      +'<button class="btn xs" data-move-selected disabled>'+UI.ic('folder-input',12)+'Move</button>'
      +'<button class="btn xs danger" data-del-selected disabled>'+UI.ic('trash-2',12)+'Delete selected</button></div>'
      :'<div class="xs faint" style="padding:2px 0 8px;border-bottom:1px solid var(--border)">The bank is fixed on this screen. Only an Admin can add, reorder, re-weight or retire a question — ask the laboratory manager.</div>')
      +'<div class="q-list">'
      +qs.map((q,i)=>'<div class="q-row" data-q-row="'+q.id+'"'+(editable?' draggable="true"':'')+'>'
        +(editable?'<span class="q-grip" title="Drag to reorder">'+UI.ic('grip-vertical',12)+'</span>'
                  +'<input type="checkbox" data-q-sel="'+q.id+'" style="accent-color:var(--gold)">':'')
        +'<span class="q-no mono">'+(i+1)+'</span>'
        +'<div class="q-text"><div class="q-title">'+U.esc(q.text)+'</div>'
          +'<div class="q-meta"><span class="q-domain">'+U.esc(domainLabel(q.domain))+'</span> · max '+fmtMarks(q.max)+' mark'+(+q.max===1?'':'s')+' · '+Math.round(q.max/Math.max(1,all)*100)+'% of the questionnaire</div></div>'
        +(editable?'<div class="q-acts">'
          +'<button class="icon-btn q-mv" data-q-up="'+q.id+'" title="Move up"'+(i===0?' disabled':'')+'>'+UI.ic('chevron-up',12)+'</button>'
          +'<button class="icon-btn q-mv" data-q-down="'+q.id+'" title="Move down"'+(i===qs.length-1?' disabled':'')+'>'+UI.ic('chevron-down',12)+'</button>'
          +'<button class="icon-btn q-mv" data-edit-q="'+q.id+'" title="Edit">'+UI.ic('pencil',12)+'</button>'
        +'</div>':'')+'</div>').join('')
      +'</div>'
      +'<div class="row between" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);flex-wrap:wrap;gap:6px">'
        +'<span class="xs faint">'+qs.length+' questions · <b>'+fmtMarks(totalMarks(qs))+' marks available</b> · numbered 1–'+qs.length
          +(Math.abs(totalMarks(qs)-25)>0.01?' <span class="pill amber mono" title="The district questionnaire is out of 25 marks">not 25</span>':'')+'</span>'
        +'<span class="row gap-sm wrap">'+liveDomains().map(d=>'<span class="pill slate mono" title="'+U.esc(d.label)+'">'+U.esc(d.label.split(' ')[0])+' '+w[d.key]+'%</span>').join('')+'</span></div>'
      +'<div class="xs faint" style="margin-top:6px">Drag a question by its grip, or use the arrows, to match the order of the paper questionnaire. A domain with no questions is dropped from the scorecards, the heatmap and every report, and its weight is shared across the domains that remain.</div>'
    +(editable&&retiredQuestions().length?'<div class="row between" style="margin-top:8px;flex-wrap:wrap;gap:6px"><span class="xs faint">'+retiredQuestions().length+' retired question'+(retiredQuestions().length===1?'':'s')+' · not scored or numbered</span><span class="row gap-sm wrap">'+retiredQuestions().map(q=>'<button class="btn xs" data-restore-q="'+q.id+'">'+UI.ic('rotate-ccw',11)+U.esc(q.text.slice(0,18))+(q.text.length>18?'…':'')+'</button>').join('')+'</span></div>':'')
    });
}
/* ——— Scheduling ————————————————————————————————— */
function scheduleModal(id,presetDate){
  if(!LS.auth.guard('edit')) return;
  const sc=id?schedule().find(x=>x.id===id):null;
  const q=activeQuarter();
  const centres=pbfCentres();
  UI.modal({title:sc?'Edit scheduled visit':'Schedule a quarterly visit',
    sub:'A scheduled visit can be planned at any point while the quarter is open — including today.',width:'min(560px,100%)',
    body:'<div class="form-grid">'
      +'<div class="field span2"><label>Health centre</label><select class="select" id="psCentre">'+centres.map(c=>'<option'+(sc&&sc.hcName===c?' selected':'')+'>'+U.esc(c)+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Quarter</label><select class="select" id="psQuarter">'+['Q1','Q2','Q3','Q4'].map(x=>'<option'+(x===(sc?sc.quarter:q.quarter)?' selected':'')+'>'+x+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Fiscal year</label><input class="input mono" id="psFy" value="'+U.esc(sc?sc.fy:q.fy)+'"></div>'
      +'<div class="field"><label>Planned visit date</label><input class="input" type="date" id="psDate" value="'+(sc?String(sc.plannedDate).slice(0,10):(presetDate||U.todayISO()))+'"></div>'
      +'<div class="field"><label>Assessor</label><select class="select" id="psAssessor">'+assessorNames().map(a=>'<option value="'+U.esc(a)+'"'+((sc?sc.assessor:LS.auth.user.name)===a?' selected':'')+'>'+U.esc(a)+'</option>').join('')+'</select></div>'
      +'<div class="field span2"><label>If this visit is late or not made — why?</label><select class="select" id="psReason">'
        +Object.keys(DELAY_REASONS).map(k=>'<option value="'+k+'"'+((sc?sc.delayReason||'':'')===k?' selected':'')+'>'+U.esc(DELAY_REASONS[k].label)+'</option>').join('')+'</select>'
        +'<div class="xs faint" style="margin-top:4px">A reason on the administration side (vehicle, fuel, funds, road) keeps the slot out of the assessor’s compliance percentage and shows it as an admin hold.</div></div>'
      +'<div class="field"><label>State</label><select class="select" id="psStatus">'
        +[['scheduled','Planned — still to visit'],['visited','Visited'],['notVisited','Not visited']].map(([k,l])=>'<option value="'+k+'"'+((sc?sc.status:'scheduled')===k?' selected':'')+'>'+l+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Note</label><input class="input" id="psNote" value="'+U.esc(sc?sc.note||'':'')+'" placeholder="Agreed with the in-charge, or why the date moved"></div></div>'
      +'<div class="hint" style="margin-top:10px">Until the visit is recorded the centre reads “not yet visited”. It only reads “not visited” if you record that state here. A date that moves is corrected here too — the compliance figure follows the planned date, so edit it to the M&amp;E schedule rather than leaving last quarter’s date in place.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save schedule</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const rec={hcName:el.querySelector('#psCentre').value,quarter:el.querySelector('#psQuarter').value,
          fy:el.querySelector('#psFy').value.trim()||q.fy,plannedDate:el.querySelector('#psDate').value,
          assessor:el.querySelector('#psAssessor').value.trim()||LS.auth.user.name,note:el.querySelector('#psNote').value.trim(),
          delayReason:el.querySelector('#psReason').value||null};
        const nextState=el.querySelector('#psStatus').value;
        if(nextState==='notVisited'){ rec.status='notVisited'; rec.confirmedAt=U.nowISO(); rec.confirmedBy=LS.auth.user.name; }
        else if(nextState==='visited'){ rec.status=sc&&sc.status==='visited'?'visited':'visited'; }
        else { rec.status='scheduled'; }
        if(!rec.plannedDate) return UI.toast('Pick a planned date',{type:'warn'});
        addAssessor(rec.assessor);
        S.commit(d=>{ d.pbfSchedule=d.pbfSchedule||[];
          if(sc){ const x=d.pbfSchedule.find(y=>y.id===sc.id); if(x) Object.assign(x,rec); }
          else d.pbfSchedule.push(Object.assign({id:U.uid('pbfs'),status:'scheduled'},rec));
        },{action:'pbf.schedule.'+(sc?'edit':'add'),entity:'pbf',entityId:sc?sc.id:rec.hcName,detail:rec.hcName+' · '+rec.quarter+' · '+rec.plannedDate});
        close(); LS.shell.refresh(); UI.toast('Visit scheduled · '+rec.hcName,{type:'ok'});
      };
    }});
}
/* “Not visited” is never a bare statement: the district needs to know whose
   failure it was — the assessor's, or the administration's. */
function confirmNotVisited(id){
  const sc=schedule().find(x=>x.id===id); if(!sc) return;
  if(!LS.auth.guard('edit')) return;
  UI.modal({title:'Record '+sc.hcName+' as not visited',width:'min(520px,100%)',
    sub:sc.quarter+' '+sc.fy+' · planned for '+U.fmtDate(sc.plannedDate),
    body:'<div class="form-grid"><div class="field span2"><label>Why was the visit not made?</label>'
      +'<select class="select" id="nvReason">'+Object.keys(DELAY_REASONS).filter(k=>k).map(k=>'<option value="'+k+'">'+U.esc(DELAY_REASONS[k].label)+'</option>').join('')+'</select>'
      +'<div class="xs faint" style="margin-top:4px">Choosing a reason on the administration side (vehicle, fuel, funds, road) marks the slot as an <b>admin hold</b> — it is not counted against the assessor.</div></div>'
      +'<div class="field span2"><label>Note</label><input class="input" id="nvNote" value="'+U.esc(sc.note||'')+'" placeholder="e.g. vehicle at the district garage, rescheduled for the 14th"></div></div>'
      +'<div class="hint" style="margin-top:10px">Confirm this only once the quarter has closed without a visit. While it is open the centre stays “not yet visited”.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn danger" data-confirm>'+UI.ic('check',15)+'Confirm not visited</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-confirm]').onclick=()=>{
        const reason=el.querySelector('#nvReason').value, note=el.querySelector('#nvNote').value.trim();
        S.commit(d=>{ const x=(d.pbfSchedule||[]).find(y=>y.id===id);
          if(x){ x.status='notVisited'; x.delayReason=reason; x.note=note; x.confirmedAt=U.nowISO(); x.confirmedBy=LS.auth.user.name; } },
          {action:'pbf.schedule.not_visited',entity:'pbf',entityId:id,detail:sc.hcName+' · '+sc.quarter+' '+sc.fy+' · '+DELAY_REASONS[reason].label});
        close(); LS.shell.refresh();
        UI.toast('Recorded as not visited · '+reasonOf(reason).label,{type:'info'});
      };
    }});
}
function undoNotVisited(id){
  const sc=schedule().find(x=>x.id===id); if(!sc) return;
  S.commit(d=>{ const x=(d.pbfSchedule||[]).find(y=>y.id===id);
    if(x){ x.status='scheduled'; delete x.confirmedAt; delete x.confirmedBy; } },
    {action:'pbf.schedule.undo',entity:'pbf',entityId:id,detail:sc.hcName+' back to scheduled'});
  LS.shell.refresh(); UI.toast('Back to scheduled',{type:'info'});
}
/* ——— Supervision calendar ——————————————————————————
   The calendar is the plan; a visit is the result. Planned visits are surfaced in
   the notification centre as upcoming live events, so a supervision never arrives
   unannounced. */
function upcomingSlots(days){
  const today=U.todayISO();
  const horizon=U.addDays(today,days||60);
  return schedule().filter(sc=>sc.status!=='notVisited' && sc.plannedDate && sc.plannedDate>=today && sc.plannedDate<=horizon)
    .sort((a,b)=>String(a.plannedDate).localeCompare(String(b.plannedDate)));
}
/* ——— Month calendar ————————————————————————————————
   The plan is a calendar, so the calendar is the control: tap a day to record the
   visit that happened on it, or to put a visit on that day. A day carries three
   kinds of ink — planned, visited, and missed (a planned date gone by with no
   record). */
let calMonth=null;
function calMonthOf(){ return calMonth||U.todayISO().slice(0,7); }
function dayInk(iso){
  const today=U.todayISO();
  const slots=schedule().filter(sc=>sc.plannedDate&&String(sc.plannedDate).slice(0,10)===iso);
  const visits=(S.db().pbfVisits||[]).filter(v=>v.date&&String(v.date).slice(0,10)===iso);
  const plannedDone=slots.filter(sc=>sc.status==='visited');
  const plannedMissed=slots.filter(sc=>sc.status==='notVisited'||(sc.status==='scheduled'&&iso<today));
  const walkin=visits.filter(v=>!plannedDone.some(sc=>sc.visitId===v.id));
  return {slots,visits,plannedDone,plannedMissed,walkin};
}
function calendarHTML(){
  const [y,m]=calMonthOf().split('-').map(Number);
  const first=new Date(y,m-1,1), startDow=(first.getDay()+6)%7;   // Monday first
  const days=new Date(y,m,0).getDate();
  const today=U.todayISO();
  const cells=[];
  for(let i=0;i<startDow;i++) cells.push('<div class="cal-cell blank"></div>');
  for(let d=1;d<=days;d++){
    const iso=calMonthOf()+'-'+String(d).padStart(2,'0');
    const ink=dayInk(iso);
    const classes=['cal-cell'];
    if(iso===today) classes.push('today');
    if(iso<today) classes.push('past');
    if(iso>today) classes.push('future');
    const dots=(ink.plannedDone.length?'<i class="cal-dot done"></i>':'')
      +((ink.slots.length-ink.plannedDone.length)>0&&iso>=today?'<i class="cal-dot planned"></i>':'')
      +(ink.plannedMissed.length?'<i class="cal-dot missed"></i>':'')
      +(ink.walkin.length?'<i class="cal-dot adhoc"></i>':'');
    const n=ink.slots.length+ink.walkin.length;
    cells.push('<button class="'+classes.join(' ')+'" data-cal-day="'+iso+'" title="'+U.fmtDate(iso)+' · '+(n?n+' visit'+(n===1?'':'s')+' on the plan':'nothing planned')+'">'
      +'<span class="cal-num">'+d+'</span>'+(dots?'<span class="cal-dots">'+dots+'</span>':'')
      +(n>2?'<span class="cal-more">+'+n+'</span>':'')+'</button>');
  }
  while(cells.length%7) cells.push('<div class="cal-cell blank"></div>');
  const total=schedule().filter(sc=>sc.plannedDate&&String(sc.plannedDate).slice(0,7)===calMonthOf()).length;
  return '<div class="cal-head"><button class="icon-btn" data-cal-nav="-1" title="Previous month">'+UI.ic('chevron-left',14)+'</button>'
    +'<span class="cal-title">'+U.MONTHS[m-1]+' '+y+'<span class="xs faint"> · '+total+' planned</span></span>'
    +'<button class="icon-btn" data-cal-nav="1" title="Next month">'+UI.ic('chevron-right',14)+'</button>'
    +'<span class="grow"></span><button class="btn xs" data-cal-today>Today</button></div>'
    +'<div class="cal-grid">'+['M','T','W','T','F','S','S'].map(x=>'<div class="cal-dow">'+x+'</div>').join('')+cells.join('')+'</div>'
    +'<div class="cal-legend"><span class="lg"><i class="cal-dot done"></i>visited as planned</span><span class="lg"><i class="cal-dot planned"></i>planned</span>'
      +'<span class="lg"><i class="cal-dot missed"></i>missed</span><span class="lg"><i class="cal-dot adhoc"></i>unscheduled visit</span><span class="lg faint">Tap a day to record a visit</span></div>';
}
function dayModal(iso){
  if(!LS.auth.guard('edit')) return;
  const ink=dayInk(iso);
  const slotRow=(sc,kind)=>{
    const planned=sc.plannedDate?String(sc.plannedDate).slice(0,10):iso;
    const late=iso>planned?Math.round((new Date(iso)-new Date(planned))/86400000):0;
    return '<div class="list-row" style="padding:7px 0"><div class="lr-main"><div class="lr-title" style="font-size:12px">'+U.esc(sc.hcName)+'</div>'
      +'<div class="lr-sub">'+U.esc(sc.quarter||'')+(sc.fy?' '+U.esc(sc.fy):'')+' · planned '+U.fmtDate(planned)
      +(kind==='visit'?(late>0?' · <b style="color:var(--crit)">'+late+' day'+(late===1?'':'s')+' late</b>':' · on time'):'')
      +' · '+U.esc(sc.assessor||'Unassigned')+'</div></div>'
      +(sc.status==='visited'?'<span class="pill teal">visited</span>'
        :'<button class="btn xs primary" data-day-visit="'+sc.id+'">'+UI.ic('check',12)+'Record today</button>')+'</div>';
  };
  UI.modal({title:U.fmtDate(iso),sub:'Supervision plan for this day — record what happened, or add to the plan.',width:'min(560px,100%)',
    body:(ink.slots.length?'<div class="eyebrow">Planned on the calendar</div>'+ink.slots.map(sc=>slotRow(sc,'visit')).join(''):'<p class="xs faint" style="margin:0 0 8px">Nothing planned for this day.</p>')
      +(ink.walkin.length?'<div class="eyebrow" style="margin-top:10px">Visits recorded on this day outside the plan</div>'
        +ink.walkin.map(v=>'<div class="list-row" style="padding:6px 0"><div class="lr-main"><div class="lr-title" style="font-size:12px">'+U.esc(v.hcName)+'</div><div class="lr-sub">'+U.esc(v.quarter||'')+' · '+U.esc(v.assessor||'')+' · index '+visitIndexLabel(v)+'</div></div><span class="pill slate">unscheduled</span></div>').join(''):'')
      +'<div class="row gap-sm" style="margin-top:12px;flex-wrap:wrap"><button class="btn" data-day-record>'+UI.ic('plus',13)+'Record a visit on this day</button>'
      +'<button class="btn" data-day-schedule>'+UI.ic('calendar-plus',13)+'Plan a visit for this day</button></div>'
      +'<div class="hint" style="margin-top:10px">Recording a visit on a day that already has a plan fills that slot in and stamps the assessor’s compliance — on time, or late by the number of days.</div>',
    foot:'<button class="btn" data-close>Close</button>',
    onMount:(el,close)=>{
      el.querySelectorAll('[data-day-visit]').forEach(b=>b.onclick=()=>{
        const sc=schedule().find(x=>x.id===b.dataset.dayVisit); if(!sc) return;
        close(); visitModal(null,sc.hcName,sc.quarter,iso);
      });
      el.querySelector('[data-day-record]').onclick=()=>{ close(); visitModal(null,null,null,iso); };
      el.querySelector('[data-day-schedule]').onclick=()=>{ close(); scheduleModal(null,iso); };
    }});
}
function complianceCard(){
  const c=complianceSummary();
  const band=c.pct==null?'slate':bandOf(c.pct);
  const reasons={};
  c.all.forEach(x=>{ if(x.state==='lateAdmin'||x.state==='excused'){ const k=x.sc.delayReason||'other'; reasons[k]=(reasons[k]||0)+1; } });
  return UI.card({title:'Assessor compliance',sub:'On-time visits against the visits that were the assessor’s to make — administration holds are named, not counted',icon:'user-check',
    tools:'<span class="pill '+band+' mono">'+(c.pct==null?'no judged visits yet':c.pct+'% on time')+'</span>',
    body:(c.all.length)
      ?'<div class="row" style="gap:14px;align-items:center;margin-bottom:10px">'
        +(c.pct==null?C.ring(0,{size:84,stroke:7,color:'var(--text-faint)',label:'—'})
          :C.ring(c.pct,{size:84,stroke:7,color:bandColor(c.pct)}))
        +'<div class="comp-chips">'
          +[['Visited',c.onTime+c.late+c.lateAdmin,'teal','visited'],['On time',c.onTime,'teal','onTime'],['Late',c.late,'amber','late'],['Missed',c.missed,'rose','missed'],
            ['Admin hold',c.lateAdmin+c.excused,'slate','admin'],['Upcoming',c.upcoming,'blue','upcoming']]
            .map(([l,v,p,k])=>'<button type="button" class="pill '+p+' mono" data-compliance="'+k+'">'+v+' '+l.toLowerCase()+'</button>').join('')
        +'<div class="xs faint" style="margin-top:4px">'+c.done+' visit'+(c.done===1?'':'s')+' judged · '
          +(c.lateAdmin+c.excused)+' held by the administration'
          +(Object.keys(reasons).length?' ('+Object.keys(reasons).map(k=>reasons[k]+' '+reasonOf(k).label.toLowerCase()).join(' · ')+')':'')+'</div></div></div>'
        +'<div class="dt-scroll"><table class="dt"><thead><tr><th>Assessor</th><th class="num">On time</th><th class="num">Late</th><th class="num">Missed</th><th class="num">Admin hold</th><th>Compliance</th></tr></thead><tbody>'
        +c.people.map((p,i)=>'<tr><td class="strong">'+U.esc(p.name)+'</td>'
          +'<td class="num mono"><button class="btn xs" data-compliance="onTime" data-person="'+i+'">'+p.onTime+'</button></td>'
          +'<td class="num mono"><button class="btn xs" data-compliance="late" data-person="'+i+'">'+p.late+'</button>'+(p.lateDays?' <span class="xs faint">(+'+p.lateDays+'d)</span>':'')+'</td>'
          +'<td class="num mono"><button class="btn xs" data-compliance="missed" data-person="'+i+'">'+p.missed+'</button></td>'
          +'<td class="num mono"><button class="btn xs" data-compliance="admin" data-person="'+i+'">'+(p.lateAdmin+p.excused)+'</button></td>'
          +'<td>'+(p.pct==null?'<span class="pill slate">—</span>':'<span class="pill '+bandOf(p.pct)+' mono">'+p.pct+'%</span>')+'</td></tr>').join('')
        +'</tbody></table></div>'
        +'<div class="xs faint" style="margin-top:8px">On time = recorded on or before the planned date. A late or missed visit carrying an administration reason (no vehicle, no fuel, funds not released, impassable road) is shown as an <b>admin hold</b> and is excluded from the percentage. Every plan row has an <b>Edit</b> button, so the dates can be set to the M&amp;E schedule and the reason kept with them.</div>'
      :'<p class="xs faint" style="margin:0">No planned visits yet — plan a quarter and the assessor’s compliance builds itself from the calendar.</p>',
    foot:'<span>Assessor defaults to you; any lab staff member can be picked when recording.</span><span class="mono">'+c.people.length+' assessors</span>'});
}
function complianceDetails(kind,person){
  const labels={visited:'Visited',onTime:'On time',late:'Late',missed:'Missed',admin:'Administration hold',upcoming:'Upcoming'};
  const states={visited:['onTime','late','lateAdmin'],onTime:['onTime'],late:['late'],missed:['missed'],admin:['lateAdmin','excused'],upcoming:['upcoming']};
  if(!states[kind])return;
  const rows=complianceSummary().all.filter(x=>states[kind].includes(x.state)&&(person==null||(x.assessor||'Unassigned')===person)).sort((a,b)=>String(a.planned||'').localeCompare(String(b.planned||'')));
  const stateLabels={onTime:'On time',late:'Late',lateAdmin:'Late · admin hold',excused:'Not visited · admin hold',missed:'Missed',upcoming:'Upcoming'};
  UI.drawer({title:labels[kind]+' visits',sub:person?person:'All assessors',body:rows.length?'<div class="dt-scroll"><table class="dt"><thead><tr><th>Facility</th><th>Planned</th><th>Actual</th><th>Assessor</th><th>Quarter</th><th>Status</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+U.esc(x.sc.hcName||'—')+'</td><td>'+(x.planned?U.fmtDate(x.planned):'Not recorded')+'</td><td>'+(x.actual?U.fmtDate(x.actual):'Not recorded')+'</td><td>'+U.esc(x.assessor||'Unassigned')+'</td><td>'+U.esc([x.sc.quarter,x.sc.fy].filter(Boolean).join(' · ')||'—')+'</td><td>'+U.esc(stateLabels[x.state])+(x.late?' · '+x.late+' days late':'')+((x.state==='lateAdmin'||x.state==='excused')?' · '+U.esc(x.why.label):'')+'</td></tr>').join('')+'</tbody></table></div>':'<p>No planned visits in this category.</p>',foot:'<button class="btn" data-close>Close</button>'});
}
function scheduleCard(){
  const rows=schedule().slice().sort((a,b)=>String(a.quarter||'').localeCompare(String(b.quarter||''))||String(a.plannedDate||'').localeCompare(String(b.plannedDate||'')));
  const pending=rows.filter(r=>r.status==='scheduled').length;
  const ahead=upcomingSlots(90);
  const byMonth={};
  ahead.forEach(sc=>{ const k=String(sc.plannedDate).slice(0,7); (byMonth[k]=byMonth[k]||[]).push(sc); });
  return UI.card({title:'Supervision calendar',sub:'What is planned, and what is still waiting for a record',icon:'calendar-clock',
    tools:'<button class="btn xs" data-plan-quarter>'+UI.ic('calendar-plus',12)+'Plan quarter</button><button class="btn xs" data-schedule>'+UI.ic('plus',12)+'Visit</button>',
    body:'<div class="pbf-supervision-blocks"><div id="pbfCal" class="cal-wrap">'+calendarHTML()+'</div><div class="pbf-supervision-plan">'
      +(ahead.length?'<div class="row wrap gap-sm" style="margin-bottom:10px;margin-top:12px">'+Object.keys(byMonth).sort().map(k=>{
        const [y,m]=k.split('-');
        return '<div class="card pad" style="background:var(--surface-inset);min-width:150px;flex:1"><div class="eyebrow">'+U.MONTHS[+m-1]+' '+y+'</div>'
          +byMonth[k].map(sc=>'<div class="row between" style="margin-top:5px"><span class="small truncate">'+U.esc(sc.hcName)+'</span><span class="mono xs faint">'+U.fmtDateShort(sc.plannedDate)+'</span></div>').join('')+'</div>';
      }).join('')+'</div>':'')
      +(rows.length?'<div class="dt-scroll" style="max-height:360px"><table class="dt"><thead><tr><th>Health centre</th><th>Quarter</th><th>Planned</th><th>State &amp; reason</th><th></th></tr></thead><tbody>'
      +rows.map(sc=>{
        const st=sc.status==='visited'?{label:'Visited',pill:'teal'}
          :sc.status==='notVisited'?{label:'Not visited',pill:'rose'}
          :{label:'Not yet visited',pill:'blue'};
        /* Edit is on every row — planned, visited or closed — because the dates
           come from the M&E schedule and are corrected often. */
        const act='<div class="row gap-sm" style="justify-content:flex-end;flex-wrap:wrap">'
          +(sc.status==='visited'?'<span class="xs faint">'+U.fmtDate(sc.visitedAt||sc.plannedDate)+'</span>'
            :sc.status==='notVisited'?'<button class="btn xs" data-sched-undo="'+sc.id+'">Undo</button>'
            :'<button class="btn xs" data-sched-visit="'+sc.id+'">Record</button><button class="btn xs" data-sched-confirm="'+sc.id+'">Not visited</button>')
          +'<button class="btn xs" data-sched-edit="'+sc.id+'" title="Edit the planned date, assessor or the reason">'+UI.ic('pencil',11)+'Edit</button></div>';
        const why=sc.delayReason?reasonOf(sc.delayReason):null;
        return '<tr><td class="strong">'+U.esc(sc.hcName)+'<div class="xs faint">'+U.esc(sc.assessor||'District PBF team')+'</div></td>'
          +'<td class="mono xs">'+U.esc(sc.quarter||'—')+'<div class="xs faint">'+U.esc(sc.fy||'')+'</div></td>'
          +'<td class="num mono xs">'+(sc.plannedDate?U.fmtDate(sc.plannedDate):'not set')+'</td>'
          +'<td><span class="pill '+st.pill+'">'+st.label+'</span>'
            +(why?'<div class="xs '+(why.admin?'faint':'')+'" style="margin-top:3px;'+(why.admin?'color:var(--text-muted)':'color:var(--warn)')+'">'+U.esc(why.label)+(why.admin?' · admin':'')+'</div>':'')+'</td>'
          +'<td class="num">'+act+'</td></tr>';
      }).join('')+'</tbody></table></div>'
      :'<p class="xs faint" style="margin:0">Nothing planned yet. Record the quarter’s supervision dates — every centre without a visit keeps reading “not yet visited”, never “missed”.</p>')+'</div></div>',
    foot:'<span>Planned visits appear in the notification centre as upcoming live events.</span><span class="mono">'+pending+' planned</span>'});
}
function planQuarterModal(){
  if(!LS.auth.guard('edit')) return;
  const q=activeQuarter();
  const centres=pbfCentres();
  const missing=centres.filter(name=>!schedule().some(sc=>sc.hcName===name && sc.quarter===q.quarter));
  UI.modal({title:'Plan the supervision quarter',sub:q.quarter+' '+q.fy+' · every health centre on one calendar',width:'min(640px,100%)',
    body:'<div class="form-grid">'
      +'<div class="field"><label>Start date</label><input class="input" type="date" id="pqStart" value="'+U.todayISO()+'"></div>'
      +'<div class="field"><label>Visit every</label><select class="select" id="pqEvery">'+[1,2,3,4].map(n=>'<option value="'+n+'">'+n+' week'+(n>1?'s':'')+'</option>').join('')+'</select></div>'
      +'<div class="field"><label>Quarter</label><input class="input mono" id="pqQuarter" value="'+U.esc(q.quarter)+'"></div>'
      +'<div class="field"><label>Fiscal year</label><input class="input mono" id="pqFy" value="'+U.esc(q.fy)+'"></div>'
      +'<div class="field span2"><label>Health centres</label><div style="max-height:220px;overflow:auto;border:1px solid var(--border);border-radius:9px;padding:8px">'
        +centres.map(name=>{ const has=!missing.includes(name);
          return '<label class="row gap-sm" style="padding:3px 0;cursor:pointer"><input type="checkbox" data-pq-centre="'+U.esc(name)+'"'+(has?' disabled':' checked')+'>'
            +'<span class="small grow">'+U.esc(name)+'</span>'+(has?'<span class="xs faint">already planned</span>':'')+'</label>'; }).join('')
        +'</div><div class="xs faint" style="margin-top:6px">Centres already on the '+U.esc(q.quarter)+' calendar are skipped.</div></div></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Add to calendar</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const start=el.querySelector('#pqStart').value;
        if(!start) return UI.toast('Pick a start date',{type:'warn'});
        const step=(parseInt(el.querySelector('#pqEvery').value,10)||1)*7;
        const quarter=el.querySelector('#pqQuarter').value.trim()||q.quarter;
        const fy=el.querySelector('#pqFy').value.trim()||q.fy;
        const picked=U.$$('[data-pq-centre]',el).filter(c=>c.checked&&!c.disabled).map(c=>c.dataset.pqCentre);
        if(!picked.length) return UI.toast('Tick at least one health centre',{type:'warn'});
        S.commit(d=>{
          d.pbfSchedule=d.pbfSchedule||[];
          picked.forEach((name,i)=>d.pbfSchedule.push({id:U.uid('pbfs'),hcName:name,quarter,fy,
            plannedDate:U.addDays(start,i*step),status:'scheduled',assessor:LS.auth.user.name}));
        },{action:'pbf.schedule.plan',entity:'pbf',detail:picked.length+' centres planned for '+quarter+' '+fy});
        close(); LS.shell.refresh(); UI.toast(picked.length+' visits added to the calendar',{type:'ok'});
      };
    }});
}
/* ——— Progress by quarter ————————————————————————————————
   The history is the point of a quarterly evaluation: as Q2, Q3 and Q4 are
   recorded the index should visibly climb. Every chart here is drawn from the
   visits themselves, so a new quarter adds a point the day it is entered. */
let trendTab='district';
const TREND_COLORS=['var(--chart-2)','var(--chart-3)','var(--chart-5)','var(--chart-4)','var(--chart-1)','#8E7CC3','#59A5B8','#C98F5A'];
function qKey(v){ return String(v.fy||'')+'|'+(v.quarter||'Q1'); }
function qLabel(k){ const [fy,q]=k.split('|'); return q+' '+(fy?fy.replace(/\//g,'/'):''); }
function qSort(a,b){
  const [fa,qa]=a.split('|'), [fb,qb]=b.split('|');
  if(fa!==fb) return fa<b?-1:1;
  return (+(qa||'Q1').replace(/\D/g,'')||1)-(+(qb||'Q1').replace(/\D/g,'')||1);
}
/* One observation per centre per quarter: the question-level scorecard where the
   marks are in, otherwise the scorecard the register records at domain level.
   A quarter that was never recorded stays a gap — never a zero. */
function observations(){
  const out=[], seen={};
  (S.db().pbfVisits||[]).forEach(v=>{
    const m=visitMarks(v); if(!m.complete||!m.scorable) return;
    const k=qKey(v); seen[v.hcName+'|'+k]=1;
    const dom={}; liveDomains().forEach(d=>{ dom[d.key]=domainMarksFor(v,d.key).pct; });
    out.push({key:k,pct:m.pct,dom,hc:v.hcName,date:v.date});
  });
  return out;
}
function trendModel(){
  const obs=observations();
  const keys=U.uniq(obs.map(o=>o.key)).sort(qSort);
  const avg=arr=>{ const xs=arr.filter(v=>v!=null); return xs.length?Math.round(U.avg(xs)):null; };
  const at=k=>obs.filter(o=>o.key===k);
  const district=keys.map(k=>avg(at(k).map(o=>o.pct)));
  const doms=liveDomains().map((d,i)=>({name:d.label,color:TREND_COLORS[i%TREND_COLORS.length],
    values:keys.map(k=>avg(at(k).map(o=>o.dom[d.key])))}));
  const names=U.uniq(obs.map(o=>o.hc));
  const centres=names.map((n,i)=>{
    const mine=obs.filter(o=>o.hc===n);
    return {name:n.replace(' HC',''),color:TREND_COLORS[i%TREND_COLORS.length],
      values:keys.map(k=>{ const hit=mine.filter(o=>o.key===k)
        .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
        return hit.length?hit[0].pct:null; })}
  });
  const scored=centres.map(c=>{ const vals=c.values.filter(v=>v!=null); return Object.assign({},c,{first:vals[0],last:vals[vals.length-1],gain:vals.length>1?vals[vals.length-1]-vals[0]:0}); })
    .sort((a,b)=>(b.last==null?-1:b.last)-(a.last==null?-1:a.last));
  return {keys,labels:keys.map(qLabel),district,doms,centres:scored,
    first:district.find(v=>v!=null), last:[].concat(district).reverse().find(v=>v!=null)};
}
function trendChart(){
  const t=trendModel();
  if(!t.keys.length) return '<div class="chart-empty">No complete scorecard yet — the trend starts with the first visit whose marks are all entered.</div>';
  if(trendTab==='centres'){
    return '<div id="pbfTrend" data-labels="'+U.esc(t.labels.join('|'))+'"></div>';
  }
  return '<div id="pbfTrend" data-labels="'+U.esc(t.labels.join('|'))+'"></div>';
}
/* The y-axis opens only as far as the lowest index that was actually recorded. A
   missing quarter is a gap in the line, not a zero, so the chart never reads "0 %"
   for a centre that simply has not been scored yet. */
function trendFloor(t){
  const all=[].concat(t.district);
  t.doms.forEach(d=>d.values.forEach(v=>{ if(v!=null) all.push(v); }));
  t.centres.forEach(c=>c.values.forEach(v=>{ if(v!=null) all.push(v); }));
  if(!all.length) return 0;
  const lo=Math.min.apply(null,all);
  return Math.max(0,Math.floor((lo-5)/5)*5);
}
function paintTrend(root){
  const t=trendModel();
  const el=root.querySelector('#pbfTrend');
  if(!el) return;
  if(!t.keys.length){
    const pending=(S.db().pbfVisits||[]).filter(v=>!visitMarks(v).complete).length;
    el.innerHTML='<div class="chart-empty">No complete scorecard yet — the trend starts with the first visit whose marks are all entered.'
      +(pending?' <span class="xs faint">'+pending+' recorded visit'+(pending===1?' is':'s are')+' waiting for marks.</span>':'')+'</div>';
    return;
  }
  if(trendTab==='district'){
    const series=[{name:'District index',color:'var(--gold-bright)',values:t.district}]
      .concat(t.doms.map(d=>({name:d.name,color:d.color,values:d.values,area:false,dashed:true})))
      .filter(x=>x.values.some(v=>v!=null));
    C.line(el,{series,labels:t.labels,height:250,min:trendFloor(t),max:100,yTicks:4,target:{value:S.PBF_MIN,label:S.PBF_MIN+'% floor'},id:'pbfTrend',tipFmt:v=>v+'%',smooth:false});
  } else {
    const shown=t.centres.filter(c=>c.values.some(v=>v!=null)).slice(0,8);
    if(!shown.length){ el.innerHTML='<div class="chart-empty">No health centre has a complete scorecard in these quarters yet.</div>'; return; }
    C.line(el,{series:shown.map(c=>({name:c.name,color:c.color,values:c.values,area:false})),labels:t.labels,height:250,min:trendFloor(t),max:100,yTicks:4,id:'pbfTrend',tipFmt:v=>v+'%',smooth:false});
  }
}
function trendSide(){
  const t=trendModel();
  if(!t.keys.length) return '';
  const gain=t.keys.length>1&&t.first!=null&&t.last!=null?t.last-t.first:null;
  const rows=t.keys.map((k,i)=>{
    const v=t.district[i], prev=i?t.district[i-1]:null, d=(v!=null&&prev!=null)?v-prev:null;
    return '<div class="list-row" style="padding:5px 0"><div class="lr-main"><div class="lr-title" style="font-size:11px">'+U.esc(t.labels[i])+'</div>'
      +'<div class="lr-sub">'+t.centres.filter(c=>c.values[i]!=null).length+' centre'+(t.centres.filter(c=>c.values[i]!=null).length===1?'':'s')+' scored</div></div>'
      +'<div class="row gap-sm">'+(v==null?'<span class="pill slate mono">—</span>':'<span class="pill '+bandOf(v)+' mono">'+v+'%</span>')
      +(d!=null?'<span class="delta '+(d<0?'down':'')+'" style="min-width:38px">'+UI.ic(d>=0?'arrow-up':'arrow-down',10)+(d>0?'+':'')+d+'</span>':'')+'</div></div>';
  }).join('');
  const movers=(trendTab==='centres'?t.centres.slice().sort((a,b)=>b.gain-a.gain):t.doms.map(d=>{
    const vals=d.values.filter(v=>v!=null); return {name:d.name,first:vals[0],last:vals[vals.length-1],gain:vals.length>1?vals[vals.length-1]-vals[0]:0};
  }).sort((a,b)=>b.gain-a.gain)).filter(x=>x.gain>0).slice(0,3);
  return '<div class="trend-head"><div class="eyebrow">District index this quarter</div>'
    +'<div class="row gap-sm" style="align-items:baseline"><span class="serif" style="font-size:1.7rem;letter-spacing:-.03em;color:var(--text-strong)">'+(t.last==null?'—':t.last+'<span style="font-size:.5em">%</span>')+'</span>'
    +(gain!=null?'<span class="delta '+(gain<0?'down':'')+'">'+UI.ic(gain>=0?'trending-up':'trending-down',12)+(gain>0?'+':'')+gain+' pts since '+U.esc(t.labels[0])+'</span>':'<span class="xs faint">first quarter recorded</span>')+'</div></div>'
    +'<div class="trend-q">'+rows+'</div>'
    +(movers.length?'<div class="trend-movers"><div class="eyebrow" style="margin-bottom:4px">'+(trendTab==='centres'?'Most improved centre':'Most improved domain')+'</div>'
      +movers.map(m=>'<div class="row between" style="padding:3px 0"><span class="xs truncate" style="max-width:62%">'+U.esc(m.name)+'</span><span class="mono xs" style="color:var(--'+(m.gain>0?'pos':'crit')+')">'+(m.gain>0?'+':'')+m.gain+'</span></div>').join('')+'</div>'
      :'<div class="xs faint" style="margin-top:8px">No '+(trendTab==='centres'?'centre':'domain')+' improved against its first recorded quarter yet — the chart shows every point as it was recorded.</div>');
}
function trendCard(){
  const t=trendModel();
  const baseline=t.keys.length===1
    ?'<div class="pbf-trend-baseline" role="note"><b>Baseline only</b><span>One quarter has a complete scorecard. A second recorded quarter is needed to show movement.</span></div>'
    :'';
  return UI.card({title:'Progress by quarter',sub:'Completed scorecards by recorded quarter · performance may rise or fall',icon:'trending-up',
    tools:'<div class="seg">'+[['district','District & domains'],['centres','Health centres']].map(([k,l])=>'<button class="'+(trendTab===k?'on':'')+'" data-trend="'+k+'">'+l+'</button>').join('')+'</div>',
    body:'<div class="trend-grid"><div class="trend-chart">'+trendChart()+baseline
      +'<div class="legend" style="margin-top:6px">'+(trendTab==='district'
        ?'<span class="lg"><span class="sw" style="background:var(--gold-bright)"></span>District index</span>'+t.doms.map(d=>'<span class="lg"><span class="sw" style="background:'+d.color+'"></span>'+U.esc(d.name.split(' ')[0])+'</span>').join('')
        :t.centres.filter(c=>c.values.some(v=>v!=null)).slice(0,8).map(c=>'<span class="lg"><span class="sw" style="background:'+c.color+'"></span>'+U.esc(c.name)+'</span>').join(''))
      +'</div></div><div class="trend-side">'+trendSide()+'</div></div>',
    foot:'<span>'+(t.keys.length?t.keys.length+' quarter'+(t.keys.length===1?'':'s')+' recorded':'nothing recorded yet')+' · a point is added only when a full scorecard is entered · <b>0 % means every question scored zero</b>, not that a centre was skipped — a missing quarter is left as a gap</span><span class="mono">'+questions().length+' questions · '+fmtMarks(totalMarks())+' marks</span>'});
}
function visitLog(){
  const visits=(S.db().pbfVisits||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return UI.card({title:'Quarterly visits',sub:'Every visit is kept — a centre’s marks accumulate over time',icon:'calendar-check',
    tools:'<button class="btn xs" data-new-visit>'+UI.ic('plus',12)+'Record visit</button>',
    body:visits.length?'<div class="dt-scroll" style="max-height:420px"><table class="dt"><thead><tr><th>Health centre</th><th>Quarter</th><th>Visit date</th><th>Assessor</th><th>Index</th><th></th></tr></thead><tbody>'
      +visits.map(v=>'<tr data-open-visit="'+v.id+'" style="cursor:pointer"><td class="strong">'+U.esc(v.hcName)+'</td><td class="mono xs">'+U.esc(v.quarter||'—')+'</td><td class="num">'+U.fmtDate(v.date)+'</td>'
        +'<td class="small">'+U.esc(v.assessor||'—')+'</td><td><span class="pill '+tone(visitTotal(v))+'">'+visitIndexLabel(v)+'</span></td>'
        +'<td><button class="icon-btn" style="width:26px;height:26px" data-open-visit="'+v.id+'">'+UI.ic('chevron-right',14)+'</button></td></tr>').join('')
      +'</tbody></table></div>':'<p class="xs faint">No visits recorded yet.</p>',
    foot:'<span>Visits are quarterly; the latest visit drives the index shown above.</span><span class="mono">'+visits.length+' visits</span>'});
}
function printCentre(r){
  const w=domainWeights();
  const card=r.visit?scorecardOf(r.visit):{complete:false,answered:0,total:questions().length};
  U.printDoc('PBF laboratory evaluation — '+r.name,
    '<table><thead><tr><th>Domain</th><th>Weight</th><th>Questions</th><th>Marks earned</th><th>Domain score</th><th>Weighted</th></tr></thead><tbody>'
    +liveDomains().map(d=>{ const k=d.key; const v=r.scores?r.scores[k]:null; const m=r.dm?r.dm[k]:null;
      return '<tr><td>'+U.esc(d.label)+'</td><td>'+w[k]+'%</td><td>'+domainQuestions(k).length+'</td><td>'+(m?fmtMarks(m.got)+' / '+fmtMarks(m.max):'—')+'</td><td>'+(v==null?'—':v+'%')+'</td><td>'+(v==null?'—':(v*w[k]/100).toFixed(1))+'</td></tr>'; }).join('')
    +'<tr><td colspan="3"><b>Index — marks earned over marks available</b></td><td><b>'+(r.marks&&r.marks.scorable?fmtMarks(r.marks.got)+' / '+fmtMarks(r.marks.max):'—')+'</b></td><td colspan="2"><b>'+(r.visit?visitIndexLabel(r.visit):'no visit recorded')+'</b></td></tr></tbody></table>'
    +'<p style="font-size:8.5px;margin:4px 0">Domain scores are percentages of each domain’s own marks. The index is the whole scorecard’s marks out of the marks available, converted to 100; the weights describe the composition of the report and are not applied to the index.</p>'
    +'<p style="font-size:8.5px;margin:4px 0">'+U.esc(indexProvenanceNote(r.marks))+'</p>'
    +'<p style="font-size:9px;margin:6px 0">Scorecard '+(card.complete?'complete':'incomplete — '+card.answered+' of '+card.total+' questions marked')+'.</p>'
    +(r.visit?'<h3 style="font-size:9px;margin:10px 0 4px">Questions evaluated — '+U.esc(r.visit.quarter||'')+' · '+U.fmtDate(r.visit.date)+'</h3><table><thead><tr><th>#</th><th>Question</th><th>Domain</th><th>Marks</th></tr></thead><tbody>'
      +sheetOf(r.visit).map((qid,qi)=>{ const q=bankById(qid), v=r.visit.answers&&r.visit.answers[qid], max=maxOnSheet(r.visit,qid);
        return '<tr><td style="text-align:center">'+(qi+1)+'</td><td>'+U.esc(q&&q.text||'(question text unavailable)')+'</td><td>'+U.esc(q?domainLabel(q.domain):'—')+'</td><td style="text-align:center">'+(v==null?'—':max>0?fmtMarks(v)+' / '+fmtMarks(max):fmtMarks(v)+' / maximum unavailable')+'</td></tr>'; }).join('')
      +'</tbody></table>':'')
    +(r.visit&&r.visit.recommendations?'<h3 style="font-size:9px;margin:10px 0 4px">Recommendations</h3><p style="font-size:9px">'+U.esc(r.visit.recommendations)+'</p>':'')
    +(r.visit&&r.visit.previous?'<p style="font-size:9px">Previous ('+U.esc(r.visit.previous.quarter||'')+'): '+U.esc(r.visit.previous.text||'—')+' — addressed: '+U.esc(r.visit.previous.addressed||'not stated')+'</p>':'')
    +'<h3 style="font-size:9px;margin:10px 0 4px">Visit history</h3><table><thead><tr><th>Quarter</th><th>Date</th><th>Assessor</th><th>Index</th></tr></thead><tbody>'
    +(visitsFor(r.name).length?visitsFor(r.name).map(v=>'<tr><td>'+U.esc(v.quarter||'')+'</td><td>'+U.fmtDate(v.date)+'</td><td>'+U.esc(v.assessor||'')+'</td><td>'+visitIndexLabel(v)+'</td></tr>').join(''):'<tr><td colspan="4">No visits recorded</td></tr>')
    +'</tbody></table>',
    {meta:'<span>'+(r.submitted?'Assessed '+U.fmtDate(r.submitted):'Not yet visited')+'</span><span>'+U.esc(r.assessor||'District PBF team')+'</span>'});
}
function printDistrict(){
  const rows=list().filter(r=>total(r)!=null).sort((a,b)=>total(b)-total(a));
  const w=domainWeights();
  U.printDoc('District PBF laboratory report — Q1 FY 2026/2027',
    '<p style="font-size:8.5px;margin:4px 0">Denominators use each visit’s saved maxima where available; legacy maxima may be reconstructed from an exact same-period sheet or provisionally fall back to the current question bank. Recorded answer marks are not independently authenticated by this report.</p>'
    +'<table><thead><tr><th>Rank</th><th>Health centre</th>'+liveDomains().map(d=>'<th>'+U.esc(d.label.split(' ')[0])+' ('+w[d.key]+'%)</th>').join('')+'<th>Index</th><th>Prev</th><th>Δ</th></tr></thead><tbody>'
    +rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+U.esc(r.name)+'</td>'+liveDomains().map(d=>'<td>'+(r.scores[d.key]==null?'—':r.scores[d.key])+'</td>').join('')+'<td><b>'+total(r)+'</b></td><td>'+(r.prior==null?'—':r.prior)+'</td><td>'+((delta(r)||0)>0?'+':'')+(delta(r)||0)+'</td></tr>').join('')
    +'<tr><td colspan="2"><b>District average</b></td>'+liveDomains().map(d=>{ const vals=rows.map(r=>r.scores[d.key]).filter(v=>v!=null); return '<td>'+(vals.length?Math.round(U.avg(vals)):'—')+'</td>'; }).join('')+'<td><b>'+(rows.length?Math.round(U.avg(rows.map(total))):'—')+'</b></td><td></td><td></td></tr></tbody></table>',
    {landscape:true,meta:'<span>Gakenke District · PBF laboratory indicators</span><span>'+(list().length-rows.length)+' centres without a complete scorecard</span>'});
}
/* ——— The scorecard arithmetic, readable from outside ————————
   The dashboard, the district report and the test harness all ask the same question
   of a visit: what sheet was it marked on, and what does that sheet say? They ask it
   here rather than re-deriving it, so an index cannot mean two things at once. */
M.marks=visitMarks;          /* earned / available plus maximum provenance      */
M.sheetOf=sheetOf;           /* the questions that visit was marked on           */
M.scorecardOf=scorecardOf;   /* how many of them carry a mark                    */
M.questions=questions;       /* the questionnaire as it stands today             */
M.list=list;                 /* one row per health centre                        */
M.visitModal=visitModal;     /* the form, so a harness can open it directly      */

M.render=function(root,params){
  rootEl=root; sort=params.sort||'total'; q=params.q||'';
  ensureSeeded();
  root.innerHTML='<div class="page-head"><div><h1>PBF evaluation</h1><div class="sub">Performance-based financing. Each visit is scored against its own saved question sheet, and a centre enters the index only when every question on that sheet is marked.</div></div>'
   +'<div class="actions"><a class="btn" href="#/quality">'+UI.ic('shield-check',15)+' Quality</a><button class="btn" data-district>'+UI.ic('printer',15)+' District report</button><button class="btn primary" data-new-visit>'+UI.ic('plus',15)+' Record visit</button></div></div>'
   +noMarksCard()
   +kpis()
   /* The index and the quarter-on-quarter trend answer the same question from two
      sides, so they share a row: neither is left sitting alone above a wide band
      of nothing, and both fit the screen together. */
   +'<div class="grid-12 pbf-pair"><div class="c7">'+hero()+'</div><div class="c5">'+trendCard()+'</div></div>'
   +'<div class="section-head"><h2>Centre scorecards</h2><span class="more">Click any row for the full evaluation</span></div>'
   +table()
   +'<div class="section-head"><h2>Domain comparison</h2><span class="more">'+liveDomains().length+' domains in use · each cell is that domain’s own % <button class="btn xs" data-manage-domains>'+UI.ic('layers',11)+'Manage domains</button></span></div>'
   +matrix()
   /* Plan and visits head to head, both columns the same width, with the
      assessor's compliance underneath reading across both. */
   +'<div class="section-head"><h2>Supervision plan &amp; quarterly visits</h2><span class="more">What was planned on the left, what happened on the right — the compliance arithmetic sits below</span></div>'
   +'<div class="grid-12"><div class="c6">'+scheduleCard()+'</div><div class="c6">'+visitLog()+'</div></div>'
   +'<div style="margin-top:14px">'+complianceCard()+'</div>'
   /* The question bank is the reference, so it comes last — and only an Admin may
      change the questions; everyone else reads them. */
   +'<div class="section-head"><h2>Evaluation questions</h2><span class="more">The questionnaire every visit is scored against</span></div>'
   +questionBank();

  /* the recovery controls on the "no marks" card */
  const recBtn=root.querySelector('[data-pbf-recover]');
  const recMsg=m=>{ const el=root.querySelector('#pbfRecoverMsg'); if(el) el.innerHTML=m; };
  if(recBtn) recBtn.onclick=async()=>{
    recBtn.disabled=true; recMsg('Reading the shared copy…');
    try{
      const res=await SY.recoverPbf();
      if(!res.ok){ recBtn.disabled=false; recMsg(U.esc(res.reason||'The marks could not be brought back')); return; }
      if(!res.added&&!res.filled){
        recBtn.disabled=false;
        recMsg('The shared copy holds no marks this device is missing. Every visit it has is already here with its marks.');
        return;
      }
      UI.toast('Brought back '+res.marksAdded+' marks on '+(res.added+res.filled)+' visit'+((res.added+res.filled)===1?'':'s'),{type:'ok',duration:6000});
      LS.shell.refresh();
    }catch(e){ recBtn.disabled=false; recMsg(U.esc((e&&e.message)||'The shared copy could not be read')); }
  };
  const cmpBtn=root.querySelector('[data-pbf-compare]');
  if(cmpBtn) cmpBtn.onclick=async()=>{
    cmpBtn.disabled=true; recMsg('Reading the shared copy…');
    try{
      const res=await SY.remoteTally();
      cmpBtn.disabled=false;
      if(!res.ok){ recMsg(U.esc(res.reason||'The shared copy could not be read')); return; }
      const t=res.counts||{};
      recMsg('The shared copy holds <b>'+(t.pbfVisits|0)+'</b> PBF visit'+((t.pbfVisits|0)===1?'':'s')+' with <b>'+(t.pbfMarks|0)+'</b> marks'
        +', read '+U.relTime(res.updated_at||U.nowISO())+(res.updated_by?' · written by '+U.esc(res.updated_by):'')
        +'. This device holds <b>'+((S.db().pbfVisits||[]).length)+'</b> visits with <b>'+((SY.pbfMarks&&SY.pbfMarks())||0)+'</b> marks.');
    }catch(e){ cmpBtn.disabled=false; recMsg(U.esc((e&&e.message)||'The shared copy could not be read')); }
  };
  const syncBtn=root.querySelector('[data-pbf-sync]');
  if(syncBtn) syncBtn.onclick=()=>{ LS.shell.go('staff',{tab:'data'}); };

  const open=id=>drawer(id);
  function paintRows(){
    const b=root.querySelector('#pbfBody'); if(!b) return;
    b.innerHTML=rowsHTML();
    b.querySelectorAll('[data-pbf-row],[data-open]').forEach(el=>el.onclick=ev=>{ ev.stopPropagation(); open(el.dataset.pbfRow||el.dataset.open); });
    const c=root.querySelector('#pbfCount'); if(c) c.textContent=rowData().length+' of '+list().length+' centres';
  }
  paintRows();
  const s=root.querySelector('#pbfSearch');
  if(s) s.addEventListener('input',()=>{ q=s.value.toLowerCase().trim(); paintRows(); });
  root.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{
    sort=b.dataset.sort;
    root.querySelectorAll('[data-sort]').forEach(x=>x.classList.toggle('on',x.dataset.sort===sort));
    paintRows();
  });
  root.querySelectorAll('[data-pbf]').forEach(el=>el.onclick=()=>open(el.dataset.pbf));
  root.querySelector('[data-district]').onclick=printDistrict;
  root.querySelectorAll('[data-awaiting]').forEach(b=>b.onclick=awaitingDrawer);
  root.querySelectorAll('[data-new-visit]').forEach(b=>b.onclick=()=>visitModal(null));
  root.querySelectorAll('[data-add-q]').forEach(b=>b.onclick=()=>questionModal(null));
  root.querySelectorAll('[data-manage-domains]').forEach(b=>b.onclick=()=>domainModal());
  root.querySelectorAll('[data-edit-q]').forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); questionModal(b.dataset.editQ); });
  root.querySelectorAll('[data-open-visit]').forEach(el=>el.onclick=ev=>{ ev.stopPropagation(); visitModal(el.dataset.openVisit); });
  root.querySelectorAll('[data-compliance]').forEach(b=>b.onclick=()=>{const people=complianceSummary().people;const person=b.dataset.person==null?null:(people[Number(b.dataset.person)]||{}).name;if(b.dataset.person!=null&&!person)return;complianceDetails(b.dataset.compliance,person);});
  root.querySelectorAll('[data-schedule]').forEach(b=>b.onclick=()=>scheduleModal(null));
  root.querySelectorAll('[data-sched-visit]').forEach(b=>b.onclick=()=>{ const sc=schedule().find(x=>x.id===b.dataset.schedVisit); visitModal(null, sc?sc.hcName:null, sc?sc.quarter:null); });
  root.querySelectorAll('[data-sched-confirm]').forEach(b=>b.onclick=()=>confirmNotVisited(b.dataset.schedConfirm));
  root.querySelectorAll('[data-sched-undo]').forEach(b=>b.onclick=()=>undoNotVisited(b.dataset.schedUndo));
  root.querySelectorAll('[data-plan-quarter]').forEach(b=>b.onclick=()=>planQuarterModal());
  /* calendar month grid */
  const shiftCal=n=>{ const [y,m]=calMonthOf().split('-').map(Number); const d=new Date(y,m-1+n,1);
    calMonth=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); paintCal(); };
  const bindCal=()=>{
    const cal=root.querySelector('#pbfCal'); if(!cal) return;
    cal.querySelectorAll('[data-cal-day]').forEach(b=>b.onclick=()=>dayModal(b.dataset.calDay));
    cal.querySelectorAll('[data-cal-nav]').forEach(b=>b.onclick=()=>shiftCal(+b.dataset.calNav));
    const t=cal.querySelector('[data-cal-today]'); if(t) t.onclick=()=>{ calMonth=U.todayISO().slice(0,7); paintCal(); };
  };
  const paintCal=()=>{ const cal=root.querySelector('#pbfCal'); if(!cal) return; cal.innerHTML=calendarHTML(); bindCal(); };
  bindCal();
  /* quarter trend: drawn after the markup exists, repainted when the tab changes */
  paintTrend(root);
  root.querySelectorAll('[data-trend]').forEach(b=>b.onclick=()=>{
    trendTab=b.dataset.trend;
    root.querySelectorAll('[data-trend]').forEach(x=>x.classList.toggle('on',x.dataset.trend===trendTab));
    LS.shell.refresh();
  });
  root.querySelectorAll('[data-sched-edit]').forEach(b=>b.onclick=()=>scheduleModal(b.dataset.schedEdit));
  /* multi-select question bank */
  const selState=()=>U.$$('[data-q-sel]',root).filter(c=>c.checked).map(c=>c.dataset.qSel);
  const refreshSel=()=>{
    const ids=selState();
    const count=root.querySelector('#qSelCount'); if(count) count.textContent=ids.length+' selected';
    const del=root.querySelector('[data-del-selected]'); if(del) del.disabled=!ids.length;
    const mv=root.querySelector('[data-move-selected]'); if(mv) mv.disabled=!ids.length;
    const mt=root.querySelector('#qMoveTarget'); if(mt) mt.disabled=!ids.length;
    const all=root.querySelector('[data-q-all]'); if(all){ const boxes=U.$$('[data-q-sel]',root); all.checked=boxes.length>0&&ids.length===boxes.length; all.indeterminate=ids.length>0&&ids.length<boxes.length; }
  };
  root.querySelectorAll('[data-q-sel]').forEach(c=>{ c.onclick=ev=>{ ev.stopPropagation(); refreshSel(); }; });
  const allBox=root.querySelector('[data-q-all]');
  if(allBox) allBox.onclick=()=>{ U.$$('[data-q-sel]',root).forEach(c=>{ c.checked=allBox.checked; }); refreshSel(); };
  const delSel=root.querySelector('[data-del-selected]');
  if(delSel) delSel.onclick=()=>deleteQuestions(selState());
  /* order the questionnaire: arrows and drag-and-drop write the same `order` field */
  root.querySelectorAll('[data-q-up]').forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); reorderQuestion(b.dataset.qUp,-1); });
  root.querySelectorAll('[data-q-down]').forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); reorderQuestion(b.dataset.qDown,1); });
  let dragId=null;
  const rows=()=>U.$$('[data-q-row]',root);
  rows().forEach(row=>{
    row.addEventListener('dragstart',ev=>{ dragId=row.dataset.qRow; row.classList.add('dragging'); if(ev.dataTransfer){ ev.dataTransfer.effectAllowed='move'; try{ ev.dataTransfer.setData('text/plain',dragId); }catch(e){} } });
    row.addEventListener('dragend',()=>{ row.classList.remove('dragging'); rows().forEach(r=>r.classList.remove('drop-before','drop-after')); dragId=null; });
    row.addEventListener('dragover',ev=>{ if(!dragId||dragId===row.dataset.qRow) return; ev.preventDefault();
      const r=row.getBoundingClientRect(); const after=(ev.clientY-r.top)>r.height/2;
      rows().forEach(x=>x.classList.remove('drop-before','drop-after'));
      row.classList.add(after?'drop-after':'drop-before'); });
    row.addEventListener('dragleave',()=>row.classList.remove('drop-before','drop-after'));
    row.addEventListener('drop',ev=>{ ev.preventDefault(); if(!dragId||dragId===row.dataset.qRow) return;
      const r=row.getBoundingClientRect(); const after=(ev.clientY-r.top)>r.height/2;
      dropQuestion(dragId,row.dataset.qRow,after); dragId=null; });
  });
  const mvSel=root.querySelector('[data-move-selected]');
  if(mvSel) mvSel.onclick=()=>{ const t=root.querySelector('#qMoveTarget'); moveQuestions(selState(), t?t.value:null); };
  refreshSel();
  root.querySelectorAll('[data-restore-q]').forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); restoreQuestion(b.dataset.restoreQ); });
};
})();
