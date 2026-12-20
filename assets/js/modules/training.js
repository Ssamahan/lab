/* ============================================================================
   MODULE · TRAINING ROSTER — FIFO queue, registry, competency history
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.training=M;
const MIXED_AUDIENCE='managerAndStaff';
let rootEl=null, tab='fifo', q='';

/* In-house sessions held at Ruli DH do not reset a person's place in the queue:
   the FIFO is about who gets the next sponsored seat elsewhere, so only external
   training counts as "training attended". An on-site session is still recorded and
   still appears in the registry — it just is not a turn served. */
const isInHouse=t=>/ruli/i.test(String((t&&t.location)||'')) || /^in-?house$/i.test(String((t&&t.type)||''));
/* A session is worth a turn in the queue when it is intended for the lab team,
   held away from Ruli DH, and runs three days or longer. A session aimed only at one
   post is not a FIFO turn; the mixed manager-and-staff audience is a team session. */
const trainingDays=t=>{
  if(!t||!t.start) return 0;
  const end=t.end||t.start;
  return Math.max(1,U.daysBetween(t.start,end)+1);
};
const postSpecificTraining=t=>!!(t&&t.audience&&t.audience!==MIXED_AUDIENCE);
const countsForFifo=t=>t&&t.labTraining!==false && !postSpecificTraining(t) && !isInHouse(t) && trainingDays(t)>=3;
const MIN_COUNTING_DAYS=3;
/* Attendance is a recorded decision, not inferred from a scheduled date. Legacy
   records without a status retain their historic interpretation after their end. */
const trainingStatus=t=>S.trainingEffectiveStatus(t);
const completedTraining=t=>!!(t&&t.start&&(!trainingStatus(t)||trainingStatus(t)==='completed')&&String(t.end||t.start)<=U.todayISO());
const cancelledTraining=t=>/^(cancelled|canceled|postponed)$/.test(trainingStatus(t));
const upcomingTraining=(t,today)=>{
 const status=trainingStatus(t),date=String(t&&t.start||'');
 return date>(today||U.todayISO())&&(!status||status==='scheduled'||status==='planned');
};
const statusLabel=t=>{
 const status=trainingStatus(t),today=U.todayISO();
 if(status==='completed'&&String(t.end||t.start)>today)return 'Completed — future date; review status';
 if(upcomingTraining(t,today))return 'Upcoming';
 if(!status)return completedTraining(t)?'Historical (status not recorded)':'Scheduled (status not recorded)';
 if(status==='completed'&&/^(scheduled|planned)$/i.test(String(t.status||'')))return 'Completed automatically · verify attendance';
 return status.charAt(0).toUpperCase()+status.slice(1);
};
/* The last session that served a turn — the one the waiting time is measured from. */
const lastNameTraining=id=>{
  const list=S.db().trainings.filter(t=>(t.attendees||[]).includes(id) && countsForFifo(t) && completedTraining(t));
  return list.sort((a,b)=>String(b.end||b.start).localeCompare(String(a.end||a.start)))[0]||null;
};
/* Everything a person has attended, counting or not — the history is complete. */
const allTrainingOf=id=>S.db().trainings.filter(t=>(t.attendees||[]).includes(id) && completedTraining(t))
  .sort((a,b)=>String(b.start).localeCompare(String(a.start)));
/* Waiting time is measured from the last training. A staff member who has never
   been trained waits from their first day of employment — the day is treated as
   the training day — so a new joiner does not jump the queue ahead of colleagues
   who have been waiting for a year. */
/* Waiting is counted in days, from the day the person returned from their last
   counting training — the end of the cycle, not a number in a list. */
function waitingSince(s){
  const last=lastNameTraining(s.id);
  if(last) return last.end||last.start;
  return s.joinDate||null;
}
function waitingDays(s){
  const since=waitingSince(s);
  if(!since) return 999;
  return Math.max(0,U.daysBetween(since,U.todayISO()));
}
/* Certificates are decided per session, never assumed: many sessions are internal
   briefings that issue nothing. `certificateGiven` is the authoritative flag, with
   the old free-text field honoured as a fallback. */
const certGiven=t=>t.certificateGiven!=null ? !!t.certificateGiven : /cert/i.test(String(t.certificate||''));
/* A blank certificate decision means no certificate was issued, not that attendees failed certification. */
const certLabel=t=>certGiven(t)?'Certified':'';
const certPill=t=>certGiven(t)?'<span class="pill teal">'+UI.ic('badge-check',10)+'Certified</span>':'';
const trainerName=t=>String(t&&t.trainer||'').trim();
const trainerSuffix=t=>{const name=trainerName(t);return name?' · Trainer: '+U.esc(name):'';};
function scope(){
  return S.db().trainings.filter(t=>!q || [t.title,t.trainer,t.organizer,t.location,t.facilityName,t.facilityType,t.fieldCatchment,audienceLabel(t),t.start,t.end,(t.fieldCenters||[]).join(' '),(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).join(' ')].join(' ').toLowerCase().indexOf(q.toLowerCase())>=0);
}
function kpis(){
  const db=S.db(),active=S.activeStaff(),today=U.todayISO(),fy=U.fyInfo(today);
  const year=Number(fy.start.slice(0,4));
  const priorStart=(year-1)+'-07-01';
  const priorEnd=(function(){
    const parts=today.split('-').map(Number),year=parts[0]-1,month=parts[1],day=parts[2];
    const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
    return year+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(day,lastDay)).padStart(2,'0');
  })();
  const completed=db.trainings.filter(t=>completedTraining(t)&&/^\d{4}-\d{2}-\d{2}$/.test(String(t.start||'')));
  const inRange=(records,start,end)=>records.filter(t=>String(t.start)>=start&&String(t.start)<=end);
  const current=inRange(completed,fy.start,today),previous=inRange(completed,priorStart,priorEnd);
  const metric={
    sessions:{value:rows=>rows.length,active:rows=>rows.length>0,color:'var(--gold)',singular:'session',plural:'sessions'},
    staff:{value:rows=>U.uniq(rows.flatMap(t=>Array.isArray(t.attendees)?t.attendees:[]).filter(Boolean)).length,
      active:rows=>rows.some(t=>(t.attendees||[]).some(Boolean)),color:'var(--pos)',singular:'staff member',plural:'staff members'},
    certified:{value:rows=>rows.filter(certGiven).length,active:rows=>rows.some(certGiven),color:'var(--gold)',singular:'certified session',plural:'certified sessions'}
  };
  const monthKeys=(function(){
    const d=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-1,1)); d.setUTCMonth(d.getUTCMonth()-11);
    return Array.from({length:12},()=>{const key=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');d.setUTCMonth(d.getUTCMonth()+1);return key;});
  })();
  const monthRecords=monthKeys.map(key=>({key,rows:completed.filter(t=>String(t.start).slice(0,7)===key)}));
  const comparison=(spec)=>{
    const now=spec.value(current),then=spec.value(previous);
    if(!previous.length)return {value:now,delta:null,note:'FY '+fy.label+' to date · no completed training records in the matched period last FY; comparison unavailable.'};
    const change=now-then,pct=then===0?null:Math.round(change/then*100);
    const mark=change>0?'+':'',unit=Math.abs(change)===1?spec.singular:spec.plural;
    return {value:now,delta:pct,note:'FY '+fy.label+' to date · same period last FY: '+U.fmtNum(then)+' → '+U.fmtNum(now)+' ('+mark+U.fmtNum(change)+' '+unit+(pct===null?' · percentage unavailable from zero':(' · '+(pct>0?'+':'')+pct+'%'))+').' };
  };
  const trend=(spec)=>{
    const values=monthRecords.map(x=>spec.value(x.rows));
    const activeMonths=monthRecords.filter(x=>spec.active(x.rows)).length;
    const supported=activeMonths>=2;
    return {spark:supported?C.spark(values,{color:spec.color}):null,
      note:supported?'Monthly completed records · last 12 calendar months; months without a matching record show 0 in this register, not proof that unrecorded training did not occur.'
        :'Monthly trend unavailable · '+(activeMonths?activeMonths+' month has':'no months have')+' matching records in the last 12 calendar months; at least two are needed.'};
  };
  const cards=[
    {key:'sessions',label:'Trainings this FY',icon:'graduation-cap'},
    {key:'staff',label:'Staff trained this FY',icon:'users'},
    {key:'certified',label:'Certified sessions this FY',icon:'award'}
  ].map(item=>{
    const spec=metric[item.key],cmp=comparison(spec),tr=trend(spec);
    const note=cmp.note+' · '+tr.note;
    return '<div class="c3">'+UI.stat({label:item.label,value:cmp.value,icon:item.icon,formatted:'0',delta:cmp.delta,note,spark:tr.spark})+'</div>';
  });
  const waiting=active.map(s=>waitingDays(s));
  const maxWait=waiting.length?Math.min(Math.max.apply(null,waiting),999):0;
  cards.push('<div class="c3">'+UI.stat({label:'FIFO wait (max)',value:maxWait,unit:'days',icon:'hourglass',formatted:'0',note:'Longest current wait among active staff · point-in-time queue snapshot; historical FIFO snapshots are not stored.'})+'</div>');
  return '<div class="grid-12 stagger training-kpis" style="margin-bottom:16px">'+cards.join('')+'</div>';
}
/* A future booking is visible, but it does not spend a FIFO turn before its start
   date. That person stays eligible for an earlier session; only once the planned
   date arrives do we place them at the back while the session is underway. */
const bookedFor=id=>S.db().trainings
  .filter(t=>(t.attendees||[]).includes(id) && !cancelledTraining(t) && !completedTraining(t) && String(t.end||t.start)>=U.todayISO())
  .sort((a,b)=>String(a.start).localeCompare(String(b.start)))[0]||null;
const bookingQueueNote=t=>!countsForFifo(t)?'This booking does not change FIFO order'
  :'Keeps this queue position until the session is recorded completed';
/* Two people who went to the same session are level on days served, so the earlier
   history separates them: the number of days each of them had waited to reach that
   shared session. The one with the fewer days goes first — they were served sooner
   last time, so the next turn is owed to them. */
function previousGap(s, last){
  if(!last) return null;
  const before=S.db().trainings.filter(t=>(t.attendees||[]).includes(s.id) && countsForFifo(t) && completedTraining(t)
    && String(t.start)<String(last.start))
    .sort((a,b)=>String(b.start).localeCompare(String(a.start)))[0];
  const from=before?(before.end||before.start):(s.joinDate||null);
  if(!from) return null;
  return Math.max(0,U.daysBetween(from,last.start));
}
const sessionKey=t=>t?String(t.start)+'|'+String(t.title||''):'';
function fifoData(){
  const all=S.activeStaff().map(s=>{ const last=lastNameTraining(s.id); const days=waitingDays(s);
    const all=allTrainingOf(s.id);
    /* what stopped the last session from serving a turn — said plainly */
    const lastAny=all[0]||null;
    const why=!lastAny?null
      :countsForFifo(lastAny)?null
      :lastAny.labTraining===false?'not intended for lab staff — does not count'
      :postSpecificTraining(lastAny)?'aimed at one post — does not count'
      :isInHouse(lastAny)?'held at Ruli DH — does not count'
      :trainingDays(lastAny)<=2?'only '+trainingDays(lastAny)+' day'+(trainingDays(lastAny)===1?'':'s')+' — does not count'
      :null;
    return {s,last,days,all,lastAny,why,count:all.length,
      counted:all.filter(countsForFifo).length,booked:bookedFor(s.id),gap:previousGap(s,last)}; });
  /* The manager-confirmed order is the starting queue until the register has a
     qualifying completed turn. Keep it by both stable ID and name: imported stores
     may use a different ID for the same staff member. */
  const baseline=[
    ['s5','Patrick ISHIMWE'],['szy5ldejuej','Bernadette MUHAWENIMANA'],
    ['sik67mpn5sy','Jeanne Claudine UWAYISABA'],['s3','Beatrice NGEZEKURE'],
    ['s4','Aurelie YANSONEYE'],['s1','Kelvin SAMAHANI'],
    ['s6','Jean Paul NSENGIYUMVA'],['s9','Dieudonne NIYIDUHABYOSE']
  ];
  const baselineRank=x=>baseline.findIndex(([id,name])=>x.s.id===id
    ||String(x.s.name||'').trim().toLowerCase()===name.toLowerCase());
  const managerOrder=(a,b)=>{
    const ai=baselineRank(a),bi=baselineRank(b);
    if(ai!==bi){ if(ai<0)return 1; if(bi<0)return -1; return ai-bi; }
    return String(a.s.joinDate||'').localeCompare(String(b.s.joinDate||''))
      ||String(a.s.name||'').localeCompare(String(b.s.name||''));
  };
  const hasCompletedTurns=all.some(x=>x.last);
  return all.sort((a,b)=>{
    /* A booking remains a note on the queue, not a turn. Only completed attendance
       moves its attendee; reaching the scheduled start date alone is not enough. */
    if(!hasCompletedTurns)return managerOrder(a,b);
    /* A reconciled turn is newer than imported baseline history; order those turns
       by their completion dates so the most recently served staff wait at the back. */
    const processedA=!!(a.last&&typeof a.last.fifoTurnProcessed==='boolean');
    const processedB=!!(b.last&&typeof b.last.fifoTurnProcessed==='boolean');
    if(processedA!==processedB)return processedA?1:-1;
    if(processedA&&processedB)return String(a.last.end||a.last.start).localeCompare(String(b.last.end||b.last.start))||managerOrder(a,b);
    /* With legacy history on file, longest current wait comes first. A shared last
       session is resolved by the shorter wait each person had before that session. */
    const waitA=(a.last||a.s.joinDate)?a.days:-1,waitB=(b.last||b.s.joinDate)?b.days:-1;
    if(waitA!==waitB)return waitB-waitA;
    const gapA=Number.isFinite(a.gap)?a.gap:Infinity,gapB=Number.isFinite(b.gap)?b.gap:Infinity;
    if(gapA!==gapB)return gapA-gapB;
    return managerOrder(a,b);
  });
}
/* Once an eligible training is completed, any still-future FIFO booking for one
   of its attendees passes to the next active person in the recalculated queue.
   The marker makes this reconciliation idempotent, including when a scheduled
   session becomes completed automatically after its end date. */
function processCompletedFifoTurns(){
  const records=S.db().trainings||[];
  const pending=records.filter(t=>t&&t.fifoTurnProcessed===false);
  if(!pending.length || (LS.auth&&LS.auth.user&&!LS.auth.can('edit')))return [];
  const ready=pending.filter(t=>completedTraining(t)||cancelledTraining(t));
  if(!ready.length)return [];
  const today=U.todayISO(),order=fifoData().map(row=>row.s.id),virtual=new Map(),changes=[],shifted=new Set();
  const sources=ready.filter(t=>completedTraining(t)&&countsForFifo(t))
    .sort((a,b)=>String(a.end||a.start).localeCompare(String(b.end||b.start)));
  sources.forEach(source=>{
    const sourceAttendees=new Set(source.attendees||[]);
    if(!sourceAttendees.size)return;
    const sourceEnd=String(source.end||source.start);
    const targets=records.filter(t=>t&&t.id!==source.id&&countsForFifo(t)&&!cancelledTraining(t)
      &&(!trainingStatus(t)||trainingStatus(t)==='scheduled'||trainingStatus(t)==='planned')
      &&String(t.start||'')>today&&String(t.start||'')>sourceEnd)
      .sort((a,b)=>String(a.start).localeCompare(String(b.start)));
    sourceAttendees.forEach(person=>{
      if(shifted.has(person))return;
      const target=targets.find(t=>(virtual.get(t.id)||t.attendees||[]).includes(person));
      if(!target)return;
      const attendees=(virtual.get(target.id)||target.attendees||[]).slice();
      const occupied=new Set(attendees.filter(id=>id!==person));
      const replacement=order.find(id=>!sourceAttendees.has(id)&&!occupied.has(id));
      if(!replacement)return;
      virtual.set(target.id,attendees.map(id=>id===person?replacement:id));
      shifted.add(person);
      changes.push({sourceId:source.id,targetId:target.id,targetTitle:target.title||'Training',targetStart:target.start,fromId:person,toId:replacement});
    });
  });
  const detail=changes.length?changes.map(change=>{
    const from=(S.staffById(change.fromId)||{}).name||change.fromId;
    const to=(S.staffById(change.toId)||{}).name||change.toId;
    return from+' → '+to+' · '+change.targetTitle+' · '+U.fmtDate(change.targetStart);
  }).join('; '):'Completed FIFO turn checked; no later qualifying booking needed reassignment';
  const committed=S.commit(db=>{
    const list=db.trainings||[];
    ready.forEach(source=>{
      const record=list.find(t=>t.id===source.id);
      if(!record)return;
      if(cancelledTraining(record))delete record.fifoTurnProcessed;
      else record.fifoTurnProcessed=true;
    });
    changes.forEach(change=>{
      const target=list.find(t=>t.id===change.targetId);
      if(!target||!Array.isArray(target.attendees)||!target.attendees.includes(change.fromId)||target.attendees.includes(change.toId))return;
      target.attendees=target.attendees.map(id=>id===change.fromId?change.toId:id);
    });
  },{action:'training.fifo-reassign',entity:'trainings',entityId:ready.map(t=>t.id).join(','),detail});
  if(committed===false)return [];
  if(changes.length)UI.toast('Later planned booking shifted to the next person in FIFO',{type:'ok',duration:8000});
  return changes;
}
function fifoView(){
  const all=fifoData();
  const nextName=all.length?all[0].s.name:'';
  return '<div class="grid-12"><div class="c7">'+UI.card({title:'FIFO training queue',icon:'git-branch',
      tools:'<button class="btn sm" data-flow-download>'+UI.ic('download',13)+'Download flow</button> <button class="btn sm primary" data-schedule>'+UI.ic('plus',13)+'Schedule training</button>',
      body:'<details class="training-fifo-help"><summary>How the FIFO queue works</summary>'
        +'<div class="training-fifo-help-content"><p><b>Rotation.</b> The manager-confirmed order is the starting queue until a qualifying completed turn is on file. After that, the longest current wait leads; staff who shared a session are ordered by the shorter wait they had before it. A new staff member’s wait starts on their join date.</p>'
        +'<p><b>Upcoming sessions.</b> A booking stays visible but does not move anyone in the queue until the session is recorded completed. If an attendee completes an earlier qualifying turn first, a later booking can pass to the next person and the handoff is audited.</p>'
        +'<p><b>What counts.</b> A turn is a lab-team training held externally for at least three days. A completed manager-and-staff session counts for its recorded attendees; a session aimed only at one post, a short or non-lab session, and an in-house session do not change queue order. Scheduled sessions auto-complete after their end date unless held, so verify attendance.</p>'
        +'<p><b>Starting order.</b> Patrick, Bernadette and Claudine lead the manager-confirmed queue. Later qualifying turns update it.</p></div></details>'
        +'<div class="fifo-flow">'+all.map((x,i)=>{ const pct=Math.min(100,x.days/365*100);
        const isNext=i===0;
        return '<div class="list-row'+(isNext?' fifo-next':'')+'">'
        +'<span class="fifo-flow-marker" aria-hidden="true"><i></i></span>'
        +U.avatar(x.s.name,isNext?'sm fifo-ring':'sm')
        +'<div class="lr-main"><div class="lr-title">'+U.esc(x.s.name)+(isNext?' <span class="pill gold" style="font-size:8.5px;padding:1px 6px">next</span>':'')
        +(S.isRolePost(x.s)?' <span class="pill gold" style="font-size:8.5px;padding:1px 6px" title="'+U.esc(S.postOf(x.s))+' — a session aimed at this post is called to them by name">post</span>':'')
        +(x.booked?' <span class="pill teal" style="font-size:8.5px;padding:1px 6px" title="'+U.esc(x.booked.title+' · '+bookingQueueNote(x.booked))+'">booked '+U.fmtDate(x.booked.start)+'</span>':'')+'</div>'
        +'<div class="lr-sub">'+U.esc(S.postOf(x.s)||x.s.role)+' · '+x.count+' session'+(x.count===1?'':'s')+' · '+x.counted+' counted</div>'
        +(x.why?'<div class="xs" style="color:var(--warn);margin-top:2px">last: '+U.esc(x.why)+'</div>':'')+'</div>'
        +'<div style="width:96px"><div class="meter '+(x.days>365?'rose':x.days>240?'amber':'teal')+'"><i style="width:'+Math.min(100,pct)+'%"></i></div><div class="xs faint" style="margin-top:3px">'+(x.last?'returned '+U.fmtDate(x.last.end||x.last.start):(x.s.joinDate?'since '+U.fmtDate(x.s.joinDate):'never'))+'</div></div>'
        +'<span class="mono xs" style="width:56px;text-align:right;color:'+(x.days>365?'var(--crit)':'var(--text-muted)')+'">'+(x.days>=999?'—':x.days+'d')+'</span></div>'; }).join('')+'</div>',
      foot:'<span>Current queue order · next eligible person</span><span class="mono">'+(nextName?'next: '+U.esc(nextName):all.length+' staff')+'</span>'})+'</div>'
   +'<div class="c5"><div class="col" style="gap:14px">'
     +UI.card({title:'Training by year',sub:'Sessions recorded, year by year',icon:'chart-bar',tools:'<a class="more" href="#/training?tab=history" style="color:var(--gold)">History '+UI.ic('arrow-right',12)+'</a>',body:'<div id="trYears"></div>'})
     +UI.card({title:'Upcoming & planned',sub:'Scheduled competency activity',icon:'calendar-days',body:(function(){
        const up=S.db().trainings.filter(t=>t.start>=U.todayISO()&&!cancelledTraining(t)).sort((a,b)=>String(a.start).localeCompare(String(b.start))).slice(0,4);
        return up.length?up.map(t=>'<div class="list-row"><div class="lr-main"><div class="lr-title">'+U.esc(t.title)+'</div><div class="lr-sub">'+U.fmtDate(t.start)+' · '+U.esc(t.organizer||'—')+trainerSuffix(t)+'</div></div><span class="pill gold">'+U.daysBetween(U.todayISO(),t.start)+'d</span></div>').join(''):'<p class="xs faint">No sessions scheduled. Use “Schedule training” to plan the next competency block.</p>';
      })()})
   +'</div></div></div>';
}
/* The flow sheet uses the same letterhead and signatures as the working plan. */
function flowRows(){return fifoData().map(r=>({name:r.s.name,detail:(S.postOf(r.s)||r.s.role||'')+' · '+(r.booked?'Booked '+U.fmtDate(r.booked.start)+' · '+bookingQueueNote(r.booked):r.last?'Returned '+U.fmtDate(r.last.end||r.last.start):r.s.joinDate?'Since '+U.fmtDate(r.s.joinDate):'No training date recorded')}));}
function downloadFlow(){
 UI.modal({title:'Download training flow',sub:'A dated, unsigned queue snapshot with space for review and signatures.',body:'<p class="small">Choose a format. The file contains staff names and should be shared appropriately.</p>',foot:'<button class="btn" data-close>Cancel</button><button class="btn" data-flow-format="svg">SVG</button><button class="btn" data-flow-format="png">PNG</button><button class="btn primary" data-flow-format="pdf">PDF</button>',onMount:(el,close)=>el.querySelectorAll('[data-flow-format]').forEach(b=>b.onclick=async()=>{
  const fmt=b.dataset.flowFormat;b.disabled=true;
  try{await LS.shell.ensureCore('sheets');const svg=LS.sheets.trainingFlowSVG(flowRows(),U.todayISO());let blob;if(fmt==='svg')blob=new Blob([svg],{type:'image/svg+xml'});else if(fmt==='pdf')blob=await LS.sheets.toPDFPages([svg],{portrait:true,scale:2});else blob=await LS.sheets.toPNG(svg,2);if(!blob)throw Error('Image could not be created');U.download('training-flow-'+U.todayISO()+'.'+fmt,blob);close();UI.toast('Training flow downloaded',{type:'ok'});}catch(e){UI.toast('Download failed: '+(e.message||e),{type:'err'});}finally{b.disabled=false;}
 })});
}
function registryView(){
  const list=scope().slice().sort((a,b)=>{
    const aUpcoming=upcomingTraining(a),bUpcoming=upcomingTraining(b);
    if(aUpcoming!==bUpcoming)return aUpcoming?-1:1;
    const aDate=String(a.start||''),bDate=String(b.start||'');
    return aUpcoming?aDate.localeCompare(bDate):bDate.localeCompare(aDate);
  });
  return '<div class="grid-12"><div class="c12"><div class="card table-card"><div class="toolbar"><div class="searchbox">'+UI.ic('search',15)+'<input class="input" id="trSearch" value="'+U.esc(q)+'" placeholder="Search training, year, organizer, trainer, attendee…"></div><span class="grow"></span><button class="btn sm" data-export>'+UI.ic('download',13)+'Export register</button><button class="btn primary sm" data-schedule>'+UI.ic('plus',13)+'Schedule training</button></div>'
   +'<div class="dt-scroll training-registry-scroll"><table class="dt training-registry"><thead><tr><th>Training</th><th>Organizer</th><th class="hide-sm">Location</th><th>Dates</th><th>Attendees</th><th>Certificate</th><th></th></tr></thead><tbody>'
   +list.map(t=>{ const names=(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).filter(Boolean),aud=audienceLabel(t);
      return '<tr data-tr="'+t.id+'"><td><div class="primary-cell"><b>'+U.esc(t.title)+'</b><small>'+U.esc(statusLabel(t))+(t.labTraining===false?' · non-lab · no FIFO turn':'')+(aud?' · aimed at the '+U.esc(aud.toLowerCase()):'')+(t.fromLeave?' · from leave record':'')+trainerSuffix(t)+'</small></div></td>'
      +'<td class="small" data-label="Organizer">'+U.esc(t.organizer||'—')+'</td><td class="small hide-sm truncate" data-label="Location" style="max-width:130px">'+U.esc(t.location||'—')+(t.trainingSetting==='field'?'<br><span class="faint">'+U.esc(t.fieldScope==='all'?'Field · all health centres':'Field · '+(t.fieldCenters||[]).join(', '))+'</span>':t.facilityName?'<br><span class="faint">'+U.esc(t.facilityName)+'</span>':'')+'</td>'
      +'<td class="num" data-label="Dates">'+U.esc(U.fmtDate(t.start))+(t.end&&t.end!==t.start?' – '+U.esc(U.fmtDate(t.end)):'')+'</td>'
      +'<td data-label="Attendees" title="'+U.esc(names.join(', '))+'"><div class="avatar-stack">'+names.slice(0,3).map(n=>U.avatar(n,'sm')).join('')+(names.length>3?'<span class="avatar sm" style="background:var(--surface-3);color:var(--text-muted)">+'+(names.length-3)+'</span>':'')+'</div></td>'
      +'<td data-label="Certificate">'+certPill(t)+'</td>'
      +'<td class="training-actions" style="white-space:nowrap"><button class="icon-btn" style="width:26px;height:26px" data-edit-tr="'+t.id+'" title="Edit this record">'+UI.ic('pencil',13)+'</button>'
      +'<button class="icon-btn" style="width:26px;height:26px;color:var(--crit)" data-del-tr="'+t.id+'" title="Delete this record">'+UI.ic('trash-2',13)+'</button>'
      +'<button class="icon-btn" style="width:26px;height:26px" data-open="'+t.id+'">'+UI.ic('chevron-right',14)+'</button></td></tr>'; }).join('')
   +'</tbody></table></div><div class="card-foot"><span>'+list.length+' of '+S.db().trainings.length+' sessions</span><span class="mono">FIFO queue auto-updates</span></div></div></div></div>';
}
function historyView(){
  /* Every recorded session, newest first, grouped by calendar year — 2011, 2012,
     2019, 2022 and everything since. Nothing is truncated and no period is
     skipped: a year with one record is shown with its one record. */
  const list=scope().filter(completedTraining).slice().sort((a,b)=>String(b.start).localeCompare(String(a.start)));
  const byYear=U.groupBy(list,t=>String(t.start).slice(0,4));
  const years=Object.keys(byYear).sort().reverse();
  return '<div class="grid-12">'
    +'<div class="c6">'+UI.card({title:'Per person',sub:'Sessions attended and turns served',icon:'users',
      body:S.activeStaff().map(x=>{ const all=allTrainingOf(x.id); const counted=all.filter(countsForFifo);
        const first=all.length?all[all.length-1]:null;
        return '<div style="margin-bottom:10px"><div class="row between"><span class="xs truncate">'+U.esc(x.name)+'</span><span class="mono xs faint">'+all.length+' · '+counted.length+'</span></div>'
          +'<div class="xs faint" style="margin-top:2px">'+(first?'first on file '+U.fmtDate(first.start):'no session on file')+(counted.length?' · last counted '+U.fmtDate(counted[0].end||counted[0].start):' · no counting session yet')+'</div></div>'; }).join('')})+'</div>'
    +'<div class="c6">'+UI.card({title:'Trainings by year',sub:'Sessions recorded, year by year',icon:'chart-bar',body:'<div id="trYears"></div>'})+'</div>'
    +'<div class="c12">'
    +UI.card({title:'Competency timeline',sub:list.length+' sessions · every year on file, newest first, laid out in two columns',icon:'history',
      tools:'<button class="btn xs primary" data-history>'+UI.ic('plus',12)+'Record past training</button>',
      body:list.length
        ?'<div class="hist-cols">'+years.map(y=>'<div>'
          +'<div class="row between" style="margin-bottom:6px"><span class="eyebrow">'+y+'</span><span class="xs faint">'+byYear[y].length+' session'+(byYear[y].length===1?'':'s')+'</span></div>'
          +'<div style="position:relative;padding-left:14px;border-left:1px solid var(--border);margin-left:2px">'
          +byYear[y].map(t=>{ const names=(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).filter(Boolean);
            const counts=countsForFifo(t);
            return '<div style="padding:0 0 12px 12px;position:relative">'
              +'<span style="position:absolute;left:-19px;top:5px;width:9px;height:9px;border-radius:50%;background:'+(counts?'var(--gold)':'var(--surface-2)')+';border:1px solid '+(counts?'var(--gold)':'var(--border)')+'"></span>'
              +'<div class="row between" style="align-items:flex-start;gap:10px"><div style="min-width:0"><div class="small strong" style="line-height:1.35">'+U.esc(t.title)+'</div>'
              +'<div class="xs faint" style="margin-top:2px">'+U.esc(t.organizer||'—')+' · '+U.esc(t.location||'—')+trainerSuffix(t)+'</div></div>'
              +'<span class="mono xs faint" style="white-space:nowrap">'+U.fmtDate(t.start)+(t.end&&t.end!==t.start?' – '+U.fmtDate(t.end):'')+'</span></div>'
              +'<div class="row gap-sm wrap" style="margin-top:5px"><span class="pill '+(trainingDays(t)>=3?'teal':'slate')+'">'+trainingDays(t)+' day'+(trainingDays(t)===1?'':'s')+'</span>'
              +(t.labTraining===false?'<span class="pill slate">non-lab · no turn served</span>':isInHouse(t)?'<span class="pill amber">at Ruli DH · no turn served</span>':(counts?'<span class="pill gold">counts</span>':'<span class="pill slate">short · no turn served</span>'))
              +(names.length?'<span class="xs faint">'+U.esc(names.join(', '))+'</span>':'<span class="xs faint">no attendee recorded</span>')
              +'</div></div>';
          }).join('')
          +'</div></div>').join('')+'</div>'
        :UI.empty({art:'history',title:'No sessions on file',body:'Record a past training to build the history — the FIFO queue reads from it.'}),
      foot:'<span>History is complete: every year on file is shown · gold dot = the session served a turn in the queue</span><span class="mono">'+years.length+' years</span>'})
    +'</div></div>';
}
function trainingDrawer(id){
  const t=S.db().trainings.find(x=>x.id===id); if(!t) return;
  const names=(t.attendees||[]).map(a=>S.staffById(a)).filter(Boolean);
  UI.drawer({title:t.title,eyebrow:'Training record',sub:(t.organizer||'Internal')+' · '+U.fmtDate(t.start),body:
    '<div class="row wrap" style="gap:6px;margin-bottom:14px"><span class="pill slate">'+U.esc(statusLabel(t))+'</span>'+certPill(t)+(audienceLabel(t)?'<span class="pill amber">Aimed at '+U.esc(audienceLabel(t))+'</span>':'')+(postSpecificTraining(t)?'<span class="pill slate">post-specific · no FIFO turn</span>':t.labTraining===false?'<span class="pill slate">non-lab · no turn served</span>':isInHouse(t)?'<span class="pill amber">in-house · does not count for FIFO</span>':'')+'<span class="pill slate">'+(t.end&&t.end!==t.start?U.daysBetween(t.start,t.end)+1+' days':'1 day')+'</span><span class="pill gold">'+U.esc(t.location||'—')+'</span></div>'
    +(trainerName(t)?'<div class="card pad" style="margin-bottom:14px"><div class="eyebrow">Trainer</div><div class="small strong">'+U.esc(trainerName(t))+'</div></div>':'')
    +(t.trainingSetting==='field'?'<div class="card pad" style="margin-bottom:14px"><div class="eyebrow">Field-based training</div><div class="small strong">'+U.esc(t.fieldScope==='all'?'All health centres in the catchment':(t.fieldCenters||[]).join(', ')||'Centres not recorded')+'</div><div class="xs faint">'+U.esc(t.fieldCatchment||'Catchment not recorded')+'</div></div>':'')
    +(t.facilityName?'<div class="card pad" style="margin-bottom:14px"><div class="eyebrow">Host facility</div><div class="small strong">'+U.esc(t.facilityName)+'</div><div class="xs faint">'+U.esc(t.facilityType||'Facility')+' · '+U.esc(t.location||'Location not recorded')+'</div><a class="btn sm" style="margin-top:8px" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query='+encodeURIComponent(t.facilityName+' '+(t.location||'')+' Rwanda')+'">Find on Google Maps ↗</a><div class="hint">Confirm the correct result in Google Maps; the name has not been verified automatically.</div></div>':'')
    +'<div class="hint" style="margin-bottom:10px">Funding partner: '+U.esc(t.fundingPartner||'Not recorded')+'</div>'
    +'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px;padding:12px"><div class="row between"><div><div class="small strong">Certificates issued?</div><div class="xs faint">Mark this only when certificates were issued for the session.</div></div>'
    +'<button class="btn sm'+(certGiven(t)?' danger':' primary')+'" data-cert-toggle>'+(certGiven(t)?'Remove certificate status':'Mark certificates issued')+'</button></div></div>'
    +'<div class="card pad" style="background:var(--surface-inset);margin-bottom:14px"><div class="eyebrow">Description</div><p class="small" style="margin-top:4px;line-height:1.6">'+U.esc(t.description||t.note||'No description recorded.')+'</p></div>'
    +'<div class="section-head" style="margin-top:0"><h2>Attendees</h2></div>'
    +(names.length?names.map(s=>'<div class="list-row">'+U.avatar(s.name,'sm')+'<div class="lr-main"><div class="lr-title">'+U.esc(s.name)+'</div><div class="lr-sub">'+U.esc(s.role)+'</div></div>'+(certGiven(t)?'<span class="pill teal">certified</span>':'')+'</div>').join(''):'<p class="xs faint">No attendees recorded.</p>')
    +'<div class="hint" style="margin-top:14px">Linked to leave and revenue trackers automatically when recorded from those registers.</div>',
    foot:'<button class="btn" data-close>Close</button><button class="btn danger" data-del-rec>'+UI.ic('trash-2',15)+'Delete</button><button class="btn" data-edit-rec>'+UI.ic('pencil',15)+'Edit</button><button class="btn" data-print>'+UI.ic('printer',15)+'Certificate list</button>',
    onMount:(panel)=>{ const ct=panel.querySelector('[data-cert-toggle]'); if(ct) ct.onclick=()=>{
        const next=!certGiven(t);
        S.commit(d=>{ const x=d.trainings.find(y=>y.id===t.id); if(x){ x.certificateGiven=next; x.certificate=next?(x.certificate||'Certificate issued'):''; } },
          {action:'training.certificate',entity:'trainings',entityId:t.id,detail:t.title+' · '+(next?'certificates issued':'no certificates')});
        UI.closeAll(); UI.toast(next?'Certificates issued recorded':'Certificate status cleared',{type:next?'ok':'info'}); LS.shell.refresh();
      };
      panel.querySelector('[data-edit-rec]').onclick=()=>{ UI.closeAll(); scheduleModal(t.id); };
      panel.querySelector('[data-del-rec]').onclick=async()=>{
        const ok=await UI.confirm({title:'Delete “'+t.title+'”?',body:'The session leaves the registry and every attendee\u2019s history. The audit trail keeps the record of the deletion.',confirm:'Delete training',danger:true});
        if(!ok) return;
        S.commit(d=>{ d.trainings=(d.trainings||[]).filter(y=>y.id!==t.id); },{action:'training.delete',entity:'trainings',entityId:t.id,detail:t.title+' · '+U.fmtDate(t.start)});
        UI.closeAll(); UI.toast('Training record deleted',{type:'warn'}); LS.shell.refresh();
      };
      panel.querySelector('[data-print]').onclick=()=>{ U.printDoc('Training attendance — '+t.title,'<table><thead><tr><th>#</th><th>Name</th><th>Role</th><th>Signature</th></tr></thead><tbody>'+names.map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+U.esc(s.name)+'</td><td>'+U.esc(s.role)+'</td><td style="width:120px"></td></tr>').join('')+'</tbody></table>',{meta:'<span>'+U.esc(t.organizer||'')+'</span>'+(trainerName(t)?'<span>Trainer: '+U.esc(trainerName(t))+'</span>':'')+'<span>'+U.fmtDate(t.start)+'</span>'}); }; }});
}
/* A session aimed only at one post is not a FIFO turn. A mixed manager-and-staff
   session is a lab-team session, so its recorded attendees serve a turn when the
   ordinary lab / venue / duration criteria are met. */
const AUDIENCE=[['','Everybody on the establishment'],
  ['manager','Laboratory Manager'],[MIXED_AUDIENCE,'Laboratory Manager & other lab staff'],
  ['qualityManager','Lab Quality Manager'],['safetyOfficer','Lab Safety Officer']];
function holderOf(key){ return key?S.activeStaff().find(x=>S.dutyKeyOf(x)===key):null; }
const holderForAudience=key=>holderOf(key===MIXED_AUDIENCE?'manager':key);
const audienceLabel=t=>{
  const key=typeof t==='string'?t:String(t&&t.audience||'');
  if(!key)return '';
  const stored=typeof t==='object'&&t&&String(t.audienceLabel||'').trim();
  return stored||((AUDIENCE.find(a=>a[0]===key)||[])[1]||key);
};
const audienceNote=(key,holder)=>{
  if(key===MIXED_AUDIENCE)return holder
    ?'Mixed session: '+holder.name+' is preselected as the Lab Manager; keep checked only people who actually attended, and tick any other staff who attended. Qualifying completed sessions count for recorded attendees.'
    :'Mixed session: select the Lab Manager and the other staff who actually attended below. Qualifying completed sessions count for recorded attendees.';
  if(key)return holder
    ?'Post-specific session: '+holder.name+' is preselected; keep only actual attendees selected. This session does not count as a FIFO turn.'
    :'Post-specific session; no active holder is assigned. Verify actual attendees; this session does not count as a FIFO turn.';
  return 'Select only staff who actually attended. A booking does not change FIFO order until the session is recorded completed.';
};
function scheduleModal(id, opts){
  if(!LS.auth.guard('edit')) return;
  opts=opts||{};
  const history=!!opts.history && !id;
  const staff=S.activeStaff();
  const everyone=S.db().staff;
  const t=id?S.db().trainings.find(x=>x.id===id):null;
  const att=t?(t.attendees||[]):[];
  /* Organisers are a picklist, and the list grows from the form: choose RBC, WHO
     or whatever was used last time, or add the organiser that is missing. */
  const centres=U.uniq((S.db().catalog.healthCenters||[]).map(h=>String(h.name||'').trim()).filter(n=>n&&!/^ruli\s*dh$/i.test(n)));
  const selected=Array.isArray(t&&t.fieldCenters)?t.fieldCenters:[];
  const extra=selected.filter(n=>!centres.some(c=>c.toLowerCase()===String(n).toLowerCase()));
  const organisers=S.trainingOrganizers();
  const orgNow=t?(t.organizer||''):(organisers[0]||'');
  const currentStatus=t?(String(t.status||'').trim().toLowerCase()|| (completedTraining(t)?'completed':'scheduled')):(history?'completed':'scheduled');
  UI.modal({title:t?'Edit training record':(history?'Record a training already attended':'Schedule training'),width:'min(680px,100%)',
    sub:t?'Correct anything that was entered wrongly — the FIFO queue recalculates from these dates.'
      :history?'For a training that has already taken place — including years back. It joins the history at its real date.'
      :'Schedules a session; it completes automatically after the end date unless held.',
    body:'<div class="form-grid"><div class="field span2"><label>Title</label><input class="input" id="trTitle" value="'+U.esc(t?t.title:'')+'" placeholder="e.g. GeneXpert module maintenance"></div>'
     +'<div class="field"><label>Organizer</label><select class="select" id="trOrg">'
       +organisers.map(o=>'<option value="'+U.esc(o)+'"'+(orgNow===o?' selected':'')+'>'+U.esc(o)+'</option>').join('')
       +'<option value="__new">＋ Add a new organiser…</option></select>'
       +'<input class="input" id="trOrgNew" placeholder="Organiser name" style="margin-top:6px;display:none"></div>'
     +'<div class="field"><label for="trTrainer">Trainer (optional)</label><input class="input" id="trTrainer" value="'+U.esc(t&&t.trainer||'')+'" placeholder="Name of trainer"><div class="xs faint" style="margin-top:4px">Enter the person who delivered the session, if known.</div></div>'
     +'<div class="field"><label for="trFunder">Funding partner (optional)</label><input class="input" id="trFunder" value="'+U.esc(t&&t.fundingPartner||'')+'" placeholder="Who funded this training?"><div class="hint">Enter only if known; the organizer may be different.</div></div>'
     +'<div class="field"><label>Location</label><input class="input" id="trLoc" list="trLocList" value="'+U.esc(t?t.location||'':'Ruli DH')+'">'
       +'<datalist id="trLocList">'+U.uniq(['Ruli DH','Kigali','Musanze','Bugesera District','Huye District','Gakenke District']).map(l=>'<option value="'+U.esc(l)+'">').join('')+'</datalist>'
       +'<div class="xs faint" style="margin-top:4px">Held at Ruli DH or online here? Then it does not serve a turn in the queue.</div></div>'
     +'<div class="field"><label for="trFacilityType">Host facility type</label><select class="select" id="trFacilityType">'+[['','Not recorded'],['Hotel','Hotel'],['Hospital','Hospital'],['Health centre','Health centre'],['District office','District office'],['Sector office','Sector office'],['Meeting room','Meeting room'],['Other','Other']].map(([v,l])=>'<option value="'+U.esc(v)+'"'+((t&&t.facilityType||'')===v?' selected':'')+'>'+U.esc(l)+'</option>').join('')+'</select></div>'
     +'<div class="field"><label for="trFacilityName">Host facility name</label><input class="input" id="trFacilityName" value="'+U.esc(t&&t.facilityName||'')+'" placeholder="e.g. hotel or hospital name"><div class="hint">Optional. Search Google Maps to check the name and location; it opens in a new tab.</div><button type="button" class="btn sm" data-find-facility style="margin-top:6px">Search Google Maps ↗</button></div>'
     +'<div class="field span2"><label for="trSetting">Training setting</label><select class="select" id="trSetting"><option value="standard"'+(!t||t.trainingSetting!=='field'?' selected':'')+'>Single venue / other</option><option value="field"'+(t&&t.trainingSetting==='field'?' selected':'')+'>Field-based · health centre visits</option></select></div>'
     +'<div class="field span2" id="trFieldSection"'+(t&&t.trainingSetting==='field'?'':' hidden')+'><label for="trCatchment">Hospital or catchment area</label><input class="input" id="trCatchment" value="'+U.esc(t&&t.fieldCatchment||'')+'" placeholder="e.g. Ruli District Hospital catchment"><label for="trFieldScope">Health centres covered</label><select class="select" id="trFieldScope"><option value="all"'+(t&&t.fieldScope==='all'?' selected':'')+'>All health centres in the catchment</option><option value="selected"'+(!t||t.fieldScope!=='all'?' selected':'')+'>Select or enter specific centres</option></select><div id="trCenterChoices"><p class="hint">Choose from centres already in this laboratory’s catalog. These suggestions may not apply to other hospitals.</p><div style="display:flex;flex-wrap:wrap;gap:6px">'+centres.map((name,i)=>'<label class="row gap-sm" style="padding:5px 9px;border:1px solid var(--border);border-radius:8px"><input type="checkbox" data-field-center value="'+U.esc(name)+'"'+(selected.some(n=>String(n).toLowerCase()===name.toLowerCase())?' checked':'')+'><span class="xs">'+U.esc(name)+'</span></label>').join('')+'</div><label for="trExtraCenters">Other centres (one name per line)</label><textarea class="textarea" id="trExtraCenters" placeholder="Enter names not listed above">'+U.esc(extra.join('\n'))+'</textarea></div><p class="hint">“All” records the intended coverage, not a verified list of centres. Field setting does not change attendee availability or existing FIFO rules.</p></div>'
     +'<div class="field span2"><label for="trStatus">Status</label><select class="select" id="trStatus">'+[['scheduled','Scheduled'],['completed','Completed'],['cancelled','Cancelled'],['postponed','Postponed']].concat(currentStatus&&!['scheduled','completed','cancelled','postponed'].includes(currentStatus)?[[currentStatus,'Existing: '+currentStatus]]:[]).map(([v,l])=>'<option value="'+v+'"'+(currentStatus===v?' selected':'')+'>'+l+'</option>').join('')+'</select><div class="hint">Scheduled sessions become completed automatically after the end date unless held below. Verify attendance.'+(t&&currentStatus==='completed'&&String(t.end||t.start)>U.todayISO()?' This record is marked completed with a future end date; please review it.':'')+'</div></div>'
     +'<div class="field span2"><label class="row gap-sm"><input type="checkbox" id="trHold"'+(t&&t.holdScheduled?' checked':'')+'> Keep scheduled after end date (manual override)</label></div>'
     +'<div class="field"><label>Start</label><input class="input mono" type="date" id="trStart" value="'+(t?t.start:(history?'':U.addDays(U.todayISO(),7)))+'"></div>'
     +'<div class="field"><label>End</label><input class="input mono" type="date" id="trEnd" value="'+(t?t.end||t.start:(history?'':U.addDays(U.todayISO(),9)))+'"></div>'
     +'<div class="field"><label>Days · calculated</label><input class="input mono" id="trDays" readonly value="'+(t?trainingDays(t):'')+'"><div class="xs faint" style="margin-top:4px">A turn is only served by 3 days or more.</div></div>'
     +'<div class="field span2"><label for="trLabTraining">Intended for laboratory staff?</label><select class="select" id="trLabTraining"><option value="yes"'+(!t||t.labTraining!==false?' selected':'')+'>Yes · laboratory training</option><option value="no"'+(t&&t.labTraining===false?' selected':'')+'>No · non-lab training</option></select><div class="hint">Non-lab training stays in the registry and financial records and makes attendees unavailable on its dates, but does not affect FIFO rotation. Existing records default to laboratory training until changed.</div></div>'
     +'<div class="field span2"><label>Aimed at</label><select class="select" id="trAudience">'
       +AUDIENCE.map(([k,l])=>'<option value="'+k+'"'+((t?(t.audience||''):'')===k?' selected':'')+'>'+U.esc(l)+'</option>').join('')+'</select>'
       +'<div class="xs faint" style="margin-top:4px" id="trAudienceNote">Select only staff who actually attended. A booking does not change FIFO order until the session is recorded completed.</div></div>'
     +'<div class="field span2"><label>Attendees</label><div style="display:flex;flex-wrap:wrap;gap:6px">'
       +everyone.map(s=>'<label class="row gap-sm" style="padding:5px 9px;border:1px solid var(--border);border-radius:8px;cursor:pointer"><input type="checkbox" data-att value="'+s.id+'" style="accent-color:#C9A84C"'+(att.indexOf(s.id)>=0?' checked':'')+'><span class="xs">'+U.esc(s.name)+(s.status!=='active'?' <span class="faint">· left</span>':'')+'</span></label>').join('')+'</div></div>'
     +'<div class="field span2"><label>Description</label><textarea class="textarea" id="trDesc" placeholder="Objectives or competencies covered">'+U.esc(t?(t.description||t.note||''):'')+'</textarea></div>'
     +'<div class="field span2"><label class="row gap-sm" style="cursor:pointer"><input type="checkbox" id="trCert" style="accent-color:#C9A84C"'+(t&&certGiven(t)?' checked':'')+'><span class="small">This session issues certificates</span></label>'
     +'<div class="hint" style="margin-top:4px">Leave unticked when this session does not issue certificates. Sessions held at Ruli DH never advance the FIFO queue.</div></div></div>',
    foot:'<button class="btn" data-close>Cancel</button>'+(t?'<button class="btn danger" data-del>'+UI.ic('trash-2',15)+'Delete</button>':'')+'<button class="btn primary" data-save>'+UI.ic('calendar-check',15)+(t?'Save changes':'Add to registry')+'</button>',
    onMount:(el)=>{
      const orgSel=el.querySelector('#trOrg'), orgNew=el.querySelector('#trOrgNew');
      const setting=el.querySelector('#trSetting'),fieldScope=el.querySelector('#trFieldScope');
      const updateField=()=>{el.querySelector('#trFieldSection').hidden=setting.value!=='field';el.querySelector('#trCenterChoices').hidden=fieldScope.value!=='selected';};
      setting.onchange=updateField;fieldScope.onchange=updateField;updateField();

      el.querySelector('[data-find-facility]').onclick=()=>{ const name=el.querySelector('#trFacilityName').value.trim(); if(!name) return UI.toast('Enter a facility name first',{type:'warn'}); const loc=el.querySelector('#trLoc').value.trim(); window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(name+' '+loc+' Rwanda'),'_blank','noopener,noreferrer'); };
      orgSel.onchange=()=>{ orgNew.style.display=orgSel.value==='__new'?'':'none'; if(orgSel.value==='__new') orgNew.focus(); };
      const recap=()=>{ const a=el.querySelector('#trStart').value, b=el.querySelector('#trEnd').value;
        const n=(a&&b&&b>=a)?U.daysBetween(a,b)+1:(a?1:0);
        el.querySelector('#trDays').value=n?String(n):''; };
      ['#trStart','#trEnd'].forEach(k=>{ const f=el.querySelector(k); f.onchange=recap; f.oninput=recap; });
      recap();
      /* Single-post sessions preselect only the holder. The mixed audience preselects
         the Lab Manager but keeps other manually selected attendees intact. */
      const aud=el.querySelector('#trAudience');
      if(aud){
        const updateAudience=()=>{
          const holder=holderForAudience(aud.value);
          if(aud.value===MIXED_AUDIENCE){
            if(holder) el.querySelectorAll('[data-att]').forEach(cb=>{ if(cb.value===holder.id) cb.checked=true; });
          }else{
            el.querySelectorAll('[data-att]').forEach(cb=>{ cb.checked = holder? cb.value===holder.id : cb.checked; });
          }
          const note=el.querySelector('#trAudienceNote');
          if(note) note.textContent=audienceNote(aud.value,holder);
          const titleEl=el.querySelector('#trTitle');
          if(holder && titleEl && !titleEl.value.trim())
            titleEl.value='Role training · '+((AUDIENCE.find(a=>a[0]===aud.value)||[])[1]||'');
        };
        aud.onchange=updateAudience;
        const note=el.querySelector('#trAudienceNote');
        if(note) note.textContent=audienceNote(aud.value,holderForAudience(aud.value));
      }
      el.querySelector('[data-save]').onclick=()=>{
        const title=el.querySelector('#trTitle').value.trim();
        if(!title) return UI.toast('Give the training a title',{type:'warn'});
        if(!el.querySelector('#trStart').value) return UI.toast('Give the training a start date',{type:'warn'});
        const start=el.querySelector('#trStart').value,end=el.querySelector('#trEnd').value||start,status=el.querySelector('#trStatus').value;
        if(end<start) return UI.toast('The end date cannot be before the start date',{type:'warn'});
        if(status==='completed'&&end>U.todayISO()) return UI.toast('A future training cannot be marked completed yet',{type:'warn'});
        const field=setting.value==='field',scope=fieldScope.value;
        const chosen=U.$$('[data-field-center]:checked',el).map(x=>x.value).concat(el.querySelector('#trExtraCenters').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean));
        const fieldCenters=[];chosen.forEach(name=>{if(!fieldCenters.some(x=>x.toLowerCase()===name.toLowerCase()))fieldCenters.push(name);});
        if(field&&scope==='selected'&&!fieldCenters.length)return UI.toast('Choose or enter at least one health centre',{type:'warn'});
        const attendees=U.$$('[data-att]:checked',el).map(x=>x.value);
        const cert=el.querySelector('#trCert').checked;
        const trainer=el.querySelector('#trTrainer').value.trim();
        const organiser=orgSel.value==='__new'?(orgNew.value||'').trim():orgSel.value;
        if(organiser) S.addTrainingOrganizer(organiser);
        const audKey=el.querySelector('#trAudience')?el.querySelector('#trAudience').value:'';
        const audLabel=(AUDIENCE.find(a=>a[0]===audKey)||[])[1]||'';
        const rec={title,trainer,organizer:organiser,location:el.querySelector('#trLoc').value,
          trainingSetting:field?'field':'standard',fieldScope:field?scope:(t&&t.fieldScope||''),fieldCatchment:field?el.querySelector('#trCatchment').value.trim():(t&&t.fieldCatchment||''),fieldCenters:field&&scope==='selected'?fieldCenters:(t&&Array.isArray(t.fieldCenters)?t.fieldCenters:[]),
          fundingPartner:el.querySelector('#trFunder').value.trim(),
          facilityType:el.querySelector('#trFacilityType').value,facilityName:el.querySelector('#trFacilityName').value.trim(),
          start,end,
          description:el.querySelector('#trDesc').value,attendees,
          audience:audKey,audienceLabel:audKey?audLabel:'',labTraining:el.querySelector('#trLabTraining').value==='yes',
          certificate:cert?'Certificate issued':'',certificateGiven:cert,status,holdScheduled:status==='scheduled'&&el.querySelector('#trHold').checked,completionDate:status==='completed'?((t&&t.completionDate)||end):null};
        const tracksFifoTurn=countsForFifo(rec)&&!cancelledTraining(rec);
        if(t){
          S.commit(d=>{ const x=d.trainings.find(y=>y.id===t.id); if(x){Object.assign(x,rec);if(tracksFifoTurn)x.fifoTurnProcessed=false;else delete x.fifoTurnProcessed;} },
            {action:'training.edit',entity:'trainings',entityId:t.id,detail:title+' · '+attendees.length+' attendees'});
          UI.closeTop(); UI.toast('Training record updated',{type:'ok'}); LS.shell.refresh(); return;
        }
        const created=Object.assign({id:U.uid('tr'),note:''},rec);
        if(tracksFifoTurn)created.fifoTurnProcessed=false;
        S.commit(d=>{ d.trainings.unshift(created); },{action:'training.create',entity:'trainings',entityId:created.id,detail:title+' · '+attendees.length+' attendees'});
        UI.closeTop(); UI.toast(status==='scheduled'?'Training scheduled — not yet completed':'Training added to the registry',{type:'ok'}); LS.shell.refresh();
      };
      const del=el.querySelector('[data-del]');
      if(del) del.onclick=async()=>{
        const ok=await UI.confirm({title:'Delete “'+t.title+'”?',
          body:'The session is removed from the registry and from every attendee’s competency history. The FIFO queue recalculates from the sessions that remain. This is recorded in the audit trail.',
          confirm:'Delete training',danger:true});
        if(!ok) return;
        S.commit(d=>{ d.trainings=(d.trainings||[]).filter(y=>y.id!==t.id); },
          {action:'training.delete',entity:'trainings',entityId:t.id,detail:t.title+' · '+U.fmtDate(t.start)});
        UI.closeTop(); UI.toast('Training record deleted',{type:'warn'}); LS.shell.refresh();
      };
    }});
}

function paint(){
  const host=rootEl.querySelector('#trBody'); if(!host) return;
  host.innerHTML=tab==='fifo'?fifoView():tab==='registry'?registryView():historyView();
  U.$$('[data-tr-tab]',rootEl).forEach(b=>b.classList.toggle('on',b.dataset.trTab===tab));
  UI.animateCounts(host);
  wireBody();
}
function wireBody(){
  const r=rootEl;
  r.querySelectorAll('[data-flow-download]').forEach(b=>b.onclick=downloadFlow);
  r.querySelectorAll('[data-schedule]').forEach(b=>b.onclick=()=>scheduleModal());
  r.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>scheduleModal(null,{history:true}));
  r.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>{
    const rows=[['Title','Trainer','Organizer','Funding partner','Location','Host facility type','Host facility name','Training setting','Catchment','Health centres covered','Start','End','Attendees','Certificate','Intended for lab staff','Audience','Counts for FIFO']].concat(S.db().trainings.map(t=>[t.title,trainerName(t),t.organizer,t.fundingPartner||'',t.location,t.facilityType||'',t.facilityName||'',t.trainingSetting==='field'?'Field-based':'Single venue / other',t.trainingSetting==='field'?t.fieldCatchment||'':'',t.trainingSetting==='field'?(t.fieldScope==='all'?'All health centres':(t.fieldCenters||[]).join('; ')):'',t.start,t.end,(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).join('; '),certLabel(t),t.labTraining===false?'no':'yes',audienceLabel(t),countsForFifo(t)?'yes':'no']));
    U.exportCSV('training-register-'+U.todayISO()+'.csv',rows,{title:'Training registry',actor:LS.auth.user.name}); UI.toast('Training register exported',{type:'ok'});
  });
  r.querySelectorAll('[data-tr]').forEach(tr=>tr.onclick=()=>trainingDrawer(tr.dataset.tr));
  r.querySelectorAll('[data-open]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); trainingDrawer(b.dataset.open); });
  r.querySelectorAll('[data-edit-tr]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); scheduleModal(b.dataset.editTr); });
  r.querySelectorAll('[data-del-tr]').forEach(b=>b.onclick=async e=>{
    e.stopPropagation();
    const t=S.db().trainings.find(x=>x.id===b.dataset.delTr); if(!t) return;
    const ok=await UI.confirm({title:'Delete “'+t.title+'”?',body:'Removed from the registry and from every attendee\u2019s history. '+U.fmtDate(t.start)+' · '+(t.attendees||[]).length+' attendees.',confirm:'Delete training',danger:true});
    if(!ok) return;
    S.commit(d=>{ d.trainings=(d.trainings||[]).filter(y=>y.id!==t.id); },{action:'training.delete',entity:'trainings',entityId:t.id,detail:t.title+' · '+U.fmtDate(t.start)});
    UI.toast('Training record deleted',{type:'warn'}); LS.shell.refresh();
  });
  const search=r.querySelector('#trSearch');
  if(search){ search.addEventListener('input',U.debounce(()=>{ q=search.value; paint(); const s=rootEl.querySelector('#trSearch'); if(s){ s.focus(); s.setSelectionRange(q.length,q.length); } },220)); }
  const drawYears=(el,id)=>{
    if(!el) return;
    const g=U.groupBy(S.db().trainings,t=>String(t.start).slice(0,4));
    const years=Object.keys(g).sort();
    if(!years.length){ el.innerHTML='<div class="chart-empty">No training sessions recorded yet</div>'; return; }
    C.line(el,{id,height:210,series:[{name:'Sessions',color:'var(--gold)',values:years.map(k=>g[k].length)}],labels:years,
      yFmt:v=>Math.round(v),padLeft:30,tipFmt:v=>v+' session'+(v===1?'':'s'),drawMs:900,smooth:false});
  };
  if(tab==='fifo') drawYears(r.querySelector('#trYears'),'trYrMain');
  if(tab==='history') drawYears(r.querySelector('#trYears'),'trYrHist');
}
/* The FIFO queue as the roster draws it — the Command Center reads the same waiting days. */
M.fifoData=fifoData;
M.render=function(root,params){
  processCompletedFifoTurns();
  rootEl=root; tab=params.tab==='map'?'fifo':(params.tab||'fifo'); q=params.q||'';
  root.innerHTML='<div class="page-head"><div><h1>Training roster</h1><div class="sub">Competency is a controlled asset: a FIFO queue that is visibly fair, a registry that survives staff turnover, and certificates on file.</div></div>'
   +'<div class="actions"><button class="btn" data-search-training>'+UI.ic('search',15)+' Search trainings</button><button class="btn" data-export>'+UI.ic('download',15)+' Export</button><button class="btn" data-history>'+UI.ic('history',15)+' Record past training</button><button class="btn primary" data-schedule>'+UI.ic('plus',15)+' Schedule training</button></div></div>'
   +kpis()
   +'<div class="filters" style="margin-bottom:12px">'+[['fifo','FIFO queue'],['registry','Registry'],['history','History']].map(([k,l])=>'<button class="filter-tab '+(tab===k?'on':'')+'" data-tr-tab="'+k+'">'+l+'</button>').join('')+'</div>'
   +'<div id="trBody"></div>';
  U.$$('[data-tr-tab]',root).forEach(b=>b.onclick=()=>{ tab=b.dataset.trTab; paint(); });
  root.querySelector('[data-search-training]').onclick=()=>{ tab='registry'; paint(); const input=root.querySelector('#trSearch'); if(input) input.focus(); };
  paint();
};
})();
