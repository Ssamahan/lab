/* ============================================================================
   MODULE · TRAINING ROSTER — FIFO queue, registry, competency history
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.training=M;
const MIXED_AUDIENCE='managerAndStaff';
let rootEl=null, tab='fifo', q='';

/* Training held at Ruli or another hospital is in-house for FIFO purposes. It is
   kept in the registry, but never adds qualifying days or changes waiting time. */
const isInHouse=t=>/ruli/i.test(String((t&&t.location)||''))
  ||/^in-?house$/i.test(String((t&&t.type)||''))
  ||/\bhospital\b/i.test(String((t&&t.location)||''))
  ||/\bhospital\b/i.test(String((t&&t.facilityType)||''))
  ||/\bhospital\b/i.test(String((t&&t.facilityName)||''));
const trainingDays=t=>{
  if(!t||!t.start) return 0;
  const end=t.end||t.start;
  return Math.max(1,U.daysBetween(t.start,end)+1);
};
/* An external quarterly meeting is CPD even if its audience is recorded as
   manager-only; lab-profession and hospital exclusions still apply below. */
const quarterlyCpdMeeting=t=>!isInHouse(t)
  &&/\bquarterly\b[\s\S]*\bmeeting\b|\bmeeting\b[\s\S]*\bquarterly\b/i.test(String(t&&t.title||''));
const postSpecificTraining=t=>!!(t&&t.audience&&t.audience!==MIXED_AUDIENCE&&!quarterlyCpdMeeting(t));
const MIN_COUNTING_DAYS=3;
const FIFO_BASELINE=[
  ['s5','Patrick ISHIMWE'],['szy5ldejuej','Bernadette MUHAWENIMANA'],
  ['sik67mpn5sy','Jeanne Claudine UWAYISABA'],['s3','Beatrice NGEZEKURE'],
  ['s4','Aurelie YANSONEYE'],['s1','Kelvin SAMAHANI'],
  ['s6','Jean Paul NSENGIYUMVA'],['s9','Dieudonne NIYIDUHABYOSE']
];
const trainingNameKey=name=>String(name||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const trainingPersonKey=id=>{
  const staff=id&&typeof id==='object'?id:S.staffById(id),name=trainingNameKey(staff&&staff.name);
  if(name)return 'name:'+name;
  const value=staff&&staff.id!=null?staff.id:id;
  return 'id:'+String(value==null?'':value);
};
/* Two active register IDs can refer to one person. Keep every same-name ID for
   attendance history, while rendering and ordering one representative per person. */
const trainingPersonIds=id=>{
  const staff=id&&typeof id==='object'?id:S.staffById(id),name=trainingNameKey(staff&&staff.name);
  const ids=name?(S.db().staff||[]).filter(other=>trainingNameKey(other.name)===name)
    .map(other=>String(other.id==null?'':other.id)).filter(Boolean):[];
  const value=staff&&staff.id!=null?staff.id:id;
  if(value!=null&&String(value))ids.push(String(value));
  return Array.from(new Set(ids));
};
const attendedByTrainingPerson=(t,id)=>{
  if(!Array.isArray(t&&t.attendees))return false;
  const ids=new Set(trainingPersonIds(id));
  return t.attendees.some(attendee=>ids.has(String(attendee)));
};
const activeTrainingStaff=()=>{
  const active=S.activeStaff(),groups=new Map(),unique=active.slice(0,0);
  active.forEach(staff=>{
    const name=trainingNameKey(staff.name),key=name?'name:'+name:trainingPersonKey(staff.id);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(staff);
  });
  groups.forEach(staff=>{
    const name=trainingNameKey(staff[0]&&staff[0].name);
    const preferred=FIFO_BASELINE.find(([,personName])=>trainingNameKey(personName)===name);
    const preferredStaff=preferred&&staff.find(person=>String(person.id)===preferred[0]);
    if(preferredStaff){unique.push(preferredStaff);return;}
    const completeness=person=>['joinDate','role','duty','post','pattern','status']
      .reduce((score,field)=>score+(String(person[field]||'').trim()?1:0),0);
    unique.push(staff.slice().sort((a,b)=>completeness(b)-completeness(a)
      ||String(a.id||'').localeCompare(String(b.id||'')))[0]);
  });
  return unique;
};
/* The register's lab/non-lab flag identifies the target profession. Also protect
   mixed attendee lists: a data-manager attendee is not given lab-FIFO credit just
   because they were recorded on a laboratory session. Empty legacy roles retain the
   stored lab-training decision rather than losing historic credit. */
const isLabProfession=staff=>{
  if(!staff) return true;
  const role=String(staff.role||'').trim(),duty=String(staff.duty||'').trim();
  if(/\bdata\s+managers?\b/i.test(role)) return false;
  if(/^(manager|qualityManager|safetyOfficer)$/.test(duty)) return true;
  if(!role) return true;
  return /\blab(?:oratory)?\b|laborator|technolog|technician|biomedical scientist/i.test(role);
};
const countsForFifo=(t,id)=>!!(t&&t.start&&t.labTraining!==false&&!postSpecificTraining(t)
  &&!isInHouse(t)&&trainingDays(t)>0&&(id==null||isLabProfession(S.staffById(id))));
/* Attendance is a recorded decision, not inferred from a future booking. Legacy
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
const fifoDate=t=>String(t&&((t.end||t.start))||'');
const fifoChronology=(a,b)=>fifoDate(a).localeCompare(fifoDate(b))
  ||String(a.start||'').localeCompare(String(b.start||''))||String(a.id||'').localeCompare(String(b.id||''));
const fifoSessionText=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
const fifoSessionKey=t=>{
  const title=fifoSessionText(t&&t.title);
  if(!title)return 'id:'+String(t&&t.id||'');
  return [String(t.start||''),String(t.end||t.start||''),title,fifoSessionText(t.location)].join('|');
};
/* Imported duplicates with the same attendee, title, dates and venue are one
   FIFO session even if casing or optional venue metadata differs. */
const completedFifoTrainingOf=id=>{
  const seen=new Set();
  return S.db().trainings
    .filter(t=>attendedByTrainingPerson(t,id)&&countsForFifo(t,id)&&completedTraining(t))
    .slice().sort(fifoChronology).filter(t=>{
      const key=fifoSessionKey(t);
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
};
/* Short eligible sessions bank toward one turn. A turn is served on the session
   that reaches three cumulative qualifying days; the bank then starts a new cycle. */
function fifoTurnHistory(id){
  const records=completedFifoTrainingOf(id),turns=[];
  let accumulatedDays=0;
  records.forEach(t=>{
    const days=trainingDays(t);
    if(days>=MIN_COUNTING_DAYS){turns.push(t);accumulatedDays=0;return;}
    accumulatedDays+=days;
    if(accumulatedDays>=MIN_COUNTING_DAYS){turns.push(t);accumulatedDays=0;}
  });
  return {records,turns,remainingDays:accumulatedDays};
}
function completedFifoDaysBefore(id,date,excludeId){
  let accumulatedDays=0;
  completedFifoTrainingOf(id).forEach(t=>{
    if(t.id===excludeId||fifoDate(t)>String(date||'')) return;
    const days=trainingDays(t);
    if(days>=MIN_COUNTING_DAYS) accumulatedDays=0;
    else{
      accumulatedDays+=days;
      if(accumulatedDays>=MIN_COUNTING_DAYS) accumulatedDays=0;
    }
  });
  return accumulatedDays;
}
const trainingWouldServeTurn=(id,t)=>countsForFifo(t,id)
  &&(trainingDays(t)>=MIN_COUNTING_DAYS
    ||completedFifoDaysBefore(id,String(t.start||''),t.id)+trainingDays(t)>=MIN_COUNTING_DAYS);
const attendanceDayReached=t=>{
  const status=trainingStatus(t),today=U.todayISO();
  return !!(t&&t.start&&!completedTraining(t)&&!cancelledTraining(t)
    &&(!status||status==='scheduled'||status==='planned')
    &&String(t.start)<=today&&String(t.end||t.start)>=today);
};
const activeQualifyingBookingFor=id=>S.db().trainings
  .filter(t=>attendedByTrainingPerson(t,id)&&attendanceDayReached(t)&&trainingWouldServeTurn(id,t))
  .sort((a,b)=>String(a.start).localeCompare(String(b.start))||fifoChronology(a,b))[0]||null;
/* The last session that actually served a turn — short-session credit alone does
   not reset the wait, and another profession's training never enters the bank. */
const lastNameTraining=id=>{
  const turns=fifoTurnHistory(id).turns;
  return turns[turns.length-1]||null;
};
/* Everything a person has attended, counting or not — the history is complete. */
const allTrainingOf=id=>S.db().trainings.filter(t=>attendedByTrainingPerson(t,id)&&completedTraining(t))
  .sort((a,b)=>String(b.start).localeCompare(String(a.start)));
/* The year-by-year report uses the full completed registry, not only FIFO-eligible
   courses. Each gap runs from one session's end to the next session's start and is
   assigned to the year of that later session. */
function trainingWaitGapData(){
  const byPerson=new Map(),yearsSeen=new Set();
  (S.db().trainings||[]).forEach(t=>{
    const start=String(t&&t.start||'');
    if(!completedTraining(t)||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(start)||!Array.isArray(t.attendees))return;
    const attendees=new Map();
    t.attendees.forEach(id=>{
      const key=trainingPersonKey(id);
      if(!key||key==='id:')return;
      const staff=id&&typeof id==='object'?id:S.staffById(id),fallback=id&&typeof id==='object'?(id.name||id.id):id;
      if(!attendees.has(key))attendees.set(key,String(staff&&staff.name||fallback||'Unidentified attendee'));
    });
    if(!attendees.size)return;
    yearsSeen.add(start.slice(0,4));
    const sessionKey=fifoSessionKey(t);
    attendees.forEach((name,key)=>{
      if(!byPerson.has(key))byPerson.set(key,{key,name,sessions:[],seen:new Set()});
      const person=byPerson.get(key);
      if(person.seen.has(sessionKey))return;
      person.seen.add(sessionKey);person.sessions.push(t);
    });
  });
  const gaps=[];
  byPerson.forEach(person=>{
    const sessions=person.sessions.slice().sort(fifoChronology);
    for(let i=1;i<sessions.length;i++){
      const previous=sessions[i-1],next=sessions[i],previousEnd=String(previous.end||previous.start||'');
      if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(previousEnd)||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(next.start||'')))continue;
      gaps.push({year:String(next.start).slice(0,4),key:person.key,name:person.name,days:Math.max(0,U.daysBetween(previousEnd,next.start)),previous,next});
    }
  });
  const mean=values=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;
  const median=values=>{
    if(!values.length)return null;
    const sorted=values.slice().sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
    return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
  };
  const personYears=[];
  yearsSeen.forEach(year=>{
    const yearGaps=gaps.filter(gap=>gap.year===year),byPersonYear=new Map();
    yearGaps.forEach(gap=>{
      if(!byPersonYear.has(gap.key))byPersonYear.set(gap.key,{year,key:gap.key,name:gap.name,gaps:[]});
      byPersonYear.get(gap.key).gaps.push(gap);
    });
    byPersonYear.forEach(person=>{
      const values=person.gaps.map(gap=>gap.days);
      personYears.push({year:person.year,key:person.key,name:person.name,count:values.length,
        average:mean(values),median:median(values),shortest:Math.min(...values),longest:Math.max(...values)});
    });
  });
  personYears.sort((a,b)=>a.year.localeCompare(b.year)||a.name.localeCompare(b.name));
  const yearly=Array.from(yearsSeen).sort().map(year=>{
    const intervals=gaps.filter(gap=>gap.year===year),people=personYears.filter(person=>person.year===year);
    const lowest=people.length?Math.min(...people.map(person=>person.average)):null;
    const highest=people.length?Math.max(...people.map(person=>person.average)):null;
    const values=intervals.map(gap=>gap.days);
    return {year,count:intervals.length,people:people.length,average:mean(values),median:median(values),
      leastAverage:lowest,leastNames:people.filter(person=>person.average===lowest).map(person=>person.name),
      longestAverage:highest,longestNames:people.filter(person=>person.average===highest).map(person=>person.name),
      shortest:intervals.length?intervals.reduce((best,gap)=>gap.days<best.days?gap:best):null,
      longest:intervals.length?intervals.reduce((best,gap)=>gap.days>best.days?gap:best):null};
  });
  return {years:yearly.map(row=>row.year),gaps,personYears,yearly};
}
/* Waiting time starts when the attendee returns from the last completed FIFO turn.
   A booking or an in-progress session does not reset the clock before completion. */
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
  const db=S.db(),active=activeTrainingStaff(),today=U.todayISO(),fy=U.fyInfo(today);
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
    staff:{value:rows=>new Set(rows.flatMap(t=>Array.isArray(t.attendees)?t.attendees:[])
        .filter(Boolean).map(trainingPersonKey)).size,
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
  cards.push('<div class="c3">'+UI.stat({label:'FIFO wait (max)',value:maxWait,unit:'days',icon:'hourglass',formatted:'0',note:'Longest current wait among active staff since the last completed qualifying external FIFO turn; in-house, non-lab and post-specific sessions do not reset it. This is a point-in-time queue snapshot; historical FIFO snapshots are not stored.'})+'</div>');
  return '<div class="grid-12 stagger training-kpis" style="margin-bottom:16px">'+cards.join('')+'</div>';
}
/* A future booking is visible but does not change the queue until its attendance
   day. If that training completes the attendee's cumulative qualifying-day threshold,
   they move to the back while the session is underway. */
const bookedFor=id=>S.db().trainings
  .filter(t=>attendedByTrainingPerson(t,id)&&!cancelledTraining(t)&&!completedTraining(t)
    &&String(t.end||t.start)>=U.todayISO())
  .sort((a,b)=>String(a.start).localeCompare(String(b.start)))[0]||null;
const bookingQueueNote=(t,id)=>{
  const future=String(t.start||'')>U.todayISO();
  if(!countsForFifo(t,id))return !countsForFifo(t)
    ?'This booking does not affect lab FIFO order or waiting time'
    :'This attendee is outside the laboratory profession; no lab FIFO or waiting-time effect';
  if(trainingWouldServeTurn(id,t))return future
    ?'Keeps this position until the attendance day, then moves to the back'
    :'Attendance day reached; this cumulative FIFO turn moves the attendee to the back';
  const bank=completedFifoDaysBefore(id,String(t.start||''),t.id),next=bank+trainingDays(t);
  const note='Adds '+trainingDays(t)+' qualifying day'+(trainingDays(t)===1?'':'s')+'; '+next+' of '+MIN_COUNTING_DAYS+' cumulative days, so no turn yet';
  return future?'Keeps this position until the attendance day; '+note:note;
};
/* Two people who served a turn in the same session are level on days served, so
   the earlier history separates them by the wait they had before that session. */
function previousGap(s,last){
  if(!last)return null;
  const turns=fifoTurnHistory(s.id).turns,index=turns.indexOf(last);
  const before=index>0?turns[index-1]:null;
  const from=before?(before.end||before.start):(s.joinDate||null);
  if(!from)return null;
  return Math.max(0,U.daysBetween(from,last.start));
}
function fifoData(){
  const today=U.todayISO(),fyStart=String(U.fyInfo(today).start||today.slice(0,4)+'-07-01');
  const all=activeTrainingStaff().map(s=>{
    const history=fifoTurnHistory(s.id),last=history.turns[history.turns.length-1]||null,days=waitingDays(s);
    const servedThisFY=history.turns.some(t=>fifoDate(t)>=fyStart&&fifoDate(t)<=today);
    const trainings=allTrainingOf(s.id),lastAny=trainings[0]||null;
    const lastAnyServedTurn=!!(lastAny&&history.turns.some(t=>t.id===lastAny.id));
    const why=!lastAny?null
      :lastAny.labTraining===false?'aimed at another profession — does not count or affect waiting time'
      :postSpecificTraining(lastAny)?'aimed at one post — does not count'
      :isInHouse(lastAny)?'held at a hospital — does not count or affect waiting time'
      :countsForFifo(lastAny)&&!isLabProfession(s)?'attendee profession does not match laboratory training — no FIFO or waiting-time effect'
      :countsForFifo(lastAny,s.id)&&!lastAnyServedTurn
        ?trainingDays(lastAny)+' day'+(trainingDays(lastAny)===1?'':'s')+' · '+history.remainingDays+' qualifying day'+(history.remainingDays===1?'':'s')+' banked; no FIFO turn yet'
      :null;
    return {s,last,days,all:trainings,lastAny,why,count:trainings.length,servedThisFY,
      counted:history.turns.length,booked:bookedFor(s.id),activeQualifyingBooking:activeQualifyingBookingFor(s.id),
      gap:previousGap(s,last)};
  });
  /* The manager-confirmed order is the starting queue until the register has a
     qualifying completed turn. Keep it by both stable ID and name: imported stores
     may use a different ID for the same staff member. */
  const baselineRank=x=>FIFO_BASELINE.findIndex(([id,name])=>x.s.id===id
    ||String(x.s.name||'').trim().toLowerCase()===name.toLowerCase());
  const managerOrder=(a,b)=>{
    const ai=baselineRank(a),bi=baselineRank(b);
    if(ai!==bi){ if(ai<0)return 1; if(bi<0)return -1; return ai-bi; }
    return String(a.s.joinDate||'').localeCompare(String(b.s.joinDate||''))
      ||String(a.s.name||'').localeCompare(String(b.s.name||''));
  };
  const hasCompletedTurns=all.some(x=>x.last);
  const completedOrder=(a,b)=>{
    if(!hasCompletedTurns)return managerOrder(a,b);
    /* Reconciled turns are newer than imported baseline history; ordering them by
       turn date keeps the latest-served staff at the back. */
    const processedA=!!(a.last&&typeof a.last.fifoTurnProcessed==='boolean');
    const processedB=!!(b.last&&typeof b.last.fifoTurnProcessed==='boolean');
    if(processedA!==processedB)return processedA?1:-1;
    if(processedA&&processedB)return fifoDate(a.last).localeCompare(fifoDate(b.last))||managerOrder(a,b);
    /* Legacy turn history uses longest current wait first; people who shared a turn
       are separated by the shorter wait they had before that shared session. */
    const waitA=(a.last||a.s.joinDate)?a.days:-1,waitB=(b.last||b.s.joinDate)?b.days:-1;
    if(waitA!==waitB)return waitB-waitA;
    const gapA=Number.isFinite(a.gap)?a.gap:Infinity,gapB=Number.isFinite(b.gap)?b.gap:Infinity;
    if(gapA!==gapB)return gapA-gapB;
    return managerOrder(a,b);
  };
  return all.sort((a,b)=>{
    const activeA=!!a.activeQualifyingBooking,activeB=!!b.activeQualifyingBooking;
    if(activeA!==activeB)return activeA?1:-1;
    if(activeA&&activeB)return String(a.activeQualifyingBooking.start).localeCompare(String(b.activeQualifyingBooking.start))
      ||managerOrder(a,b);
    /* At the start of a new FY, unserved staff are considered before people who
       already completed a qualifying FIFO turn in that FY; wait ordering applies
       within each group. This keeps new joiners from waiting behind FY attendees. */
    if(a.servedThisFY!==b.servedThisFY)return a.servedThisFY?1:-1;
    return completedOrder(a,b);
  });
}
/* When a completed session completes somebody's cumulative FIFO threshold, any
   later planned turn they hold can pass to the next eligible lab-profession attendee.
   Markers make the reconciliation idempotent; short sessions are marked once too,
   but they do not reassign a booking unless they actually complete a turn. */
function processCompletedFifoTurns(){
  const records=S.db().trainings||[];
  const pending=records.filter(t=>t&&t.fifoTurnProcessed===false);
  if(!pending.length || (LS.auth&&LS.auth.user&&!LS.auth.can('edit')))return [];
  const ready=pending.filter(t=>completedTraining(t)||cancelledTraining(t));
  if(!ready.length)return [];
  const today=U.todayISO(),order=fifoData().map(row=>row.s.id),virtual=new Map(),changes=[],shifted=new Set();
  const sources=ready.filter(t=>completedTraining(t)&&countsForFifo(t))
    .sort((a,b)=>fifoDate(a).localeCompare(fifoDate(b)));
  sources.forEach(source=>{
    const sourceAttendees=new Map();
    (source.attendees||[]).forEach(person=>{
      if(!fifoTurnHistory(person).turns.some(t=>t.id===source.id))return;
      const key=trainingPersonKey(person);
      if(!sourceAttendees.has(key))sourceAttendees.set(key,person);
    });
    if(!sourceAttendees.size)return;
    const sourceKeys=new Set(sourceAttendees.keys()),sourceEnd=String(source.end||source.start);
    const targets=records.filter(t=>t&&t.id!==source.id&&countsForFifo(t)&&!cancelledTraining(t)
      &&(!trainingStatus(t)||trainingStatus(t)==='scheduled'||trainingStatus(t)==='planned')
      &&String(t.start||'')>today&&String(t.start||'')>sourceEnd)
      .sort((a,b)=>String(a.start).localeCompare(String(b.start)));
    sourceAttendees.forEach((person,personKey)=>{
      if(shifted.has(personKey))return;
      const target=targets.find(t=>(virtual.get(t.id)||t.attendees||[]).some(id=>trainingPersonKey(id)===personKey)
        &&trainingWouldServeTurn(person,t));
      if(!target)return;
      const attendees=(virtual.get(target.id)||target.attendees||[]).slice();
      const occupied=new Set(attendees.filter(id=>trainingPersonKey(id)!==personKey).map(trainingPersonKey));
      const replacement=order.find(id=>!sourceKeys.has(trainingPersonKey(id))
        &&!occupied.has(trainingPersonKey(id))&&countsForFifo(target,id));
      if(!replacement)return;
      const firstMatch=attendees.findIndex(id=>trainingPersonKey(id)===personKey);
      if(firstMatch<0)return;
      const nextAttendees=attendees.filter((id,index)=>trainingPersonKey(id)!==personKey||index===firstMatch)
        .map(id=>trainingPersonKey(id)===personKey?replacement:id);
      virtual.set(target.id,nextAttendees);
      shifted.add(personKey);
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
      const fromKey=trainingPersonKey(change.fromId),toKey=trainingPersonKey(change.toId);
      if(!target||!Array.isArray(target.attendees)||!target.attendees.some(id=>trainingPersonKey(id)===fromKey)
        ||target.attendees.some(id=>trainingPersonKey(id)===toKey))return;
      const firstMatch=target.attendees.findIndex(id=>trainingPersonKey(id)===fromKey);
      if(firstMatch<0)return;
      target.attendees=target.attendees.filter((id,index)=>trainingPersonKey(id)!==fromKey||index===firstMatch)
        .map(id=>trainingPersonKey(id)===fromKey?change.toId:id);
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
        +'<div class="training-fifo-help-content"><p><b>Rotation.</b> The manager-confirmed order is the starting queue until a FIFO turn is on file. In each fiscal year, staff who have not yet served a qualifying turn that year are considered before staff who already have; within each group, the longest current wait leads. Staff who shared a turn are ordered by the shorter wait they had before it. A new staff member’s wait starts on their join date.</p>'
        +'<p><b>Upcoming sessions.</b> A planned booking does not change anyone’s position before its attendance day. When that day arrives, an attendee moves to the back only if the training completes their three-day cumulative threshold. A completed earlier turn can reassign a later qualifying booking; the handoff is audited.</p>'
        +'<p><b>What counts.</b> External laboratory-profession training adds days toward a three-day FIFO turn. A short session alone does not move anyone; qualifying short sessions accumulate, and the session that brings the total to at least three days serves the turn. A session aimed at another profession (such as data managers), one aimed only at a single post, and training held at a hospital do not add days or alter waiting time. A turn resets the accumulated days. Scheduled sessions auto-complete after their end date unless held, so verify attendance.</p>'
        +'<p><b>Starting order.</b> Patrick, Bernadette and Claudine lead the manager-confirmed starting queue. New fiscal-year turns move attendees behind those not yet served in that year.</p></div></details>'
        +'<div class="fifo-flow">'+all.map((x,i)=>{ const pct=Math.min(100,x.days/365*100);
        const isNext=i===0;
        const waitOrigin=x.last?'last return '+U.fmtDate(x.last.end||x.last.start)
          :x.s.joinDate?'join date '+U.fmtDate(x.s.joinDate):'no prior date';
        const waitLabel=x.activeQualifyingBooking?'turn in progress · wait from '+waitOrigin
          :x.last?'returned '+U.fmtDate(x.last.end||x.last.start)
          :x.s.joinDate?'since '+U.fmtDate(x.s.joinDate):'never';
        return '<div class="list-row'+(isNext?' fifo-next':'')+'">'
        +'<span class="fifo-flow-marker" aria-hidden="true"><i></i></span>'
        +U.avatar(x.s.name,isNext?'sm fifo-ring':'sm')
        +'<div class="lr-main"><div class="lr-title">'+U.esc(x.s.name)+(isNext?' <span class="pill gold" style="font-size:8.5px;padding:1px 6px">next</span>':'')
        +(S.isRolePost(x.s)?' <span class="pill gold" style="font-size:8.5px;padding:1px 6px" title="'+U.esc(S.postOf(x.s))+' — a session aimed at this post is called to them by name">post</span>':'')
        +(x.booked?' <span class="pill teal" style="font-size:8.5px;padding:1px 6px" title="'+U.esc(x.booked.title+' · '+bookingQueueNote(x.booked,x.s.id))+'">booked '+U.fmtDate(x.booked.start)+'</span>':'')+'</div>'
        +'<div class="lr-sub">'+U.esc(S.postOf(x.s)||x.s.role)+' · '+x.count+' session'+(x.count===1?'':'s')+' · '+x.counted+' FIFO turn'+(x.counted===1?'':'s')+'</div>'
        +(x.why?'<div class="xs" style="color:var(--warn);margin-top:2px">last: '+U.esc(x.why)+'</div>':'')+'</div>'
        +'<div style="width:96px"><div class="meter '+(x.days>365?'rose':x.days>240?'amber':'teal')+'"><i style="width:'+Math.min(100,pct)+'%"></i></div><div class="xs faint" style="margin-top:3px">'+waitLabel+'</div></div>'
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
function flowRows(){return fifoData().map(r=>({name:r.s.name,detail:(S.postOf(r.s)||r.s.role||'')+' · '+(r.activeQualifyingBooking?'Turn in progress from '+U.fmtDate(r.activeQualifyingBooking.start):r.booked?'Booked '+U.fmtDate(r.booked.start)+' · '+bookingQueueNote(r.booked,r.s.id):r.last?'Returned '+U.fmtDate(r.last.end||r.last.start):r.s.joinDate?'Since '+U.fmtDate(r.s.joinDate):'No training date recorded')}));}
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
      return '<tr data-tr="'+t.id+'"><td><div class="primary-cell"><b>'+U.esc(t.title)+'</b><small>'+U.esc(statusLabel(t))+(t.labTraining===false?' · non-lab · no turn served · no FIFO or waiting-time effect':'')+(aud?' · aimed at the '+U.esc(aud.toLowerCase()):'')+(t.fromLeave?' · from leave record':'')+trainerSuffix(t)+'</small></div></td>'
      +'<td class="small" data-label="Organizer">'+U.esc(t.organizer||'—')+'</td><td class="small hide-sm truncate" data-label="Location" style="max-width:130px">'+U.esc(t.location||'—')+(t.trainingSetting==='field'?'<br><span class="faint">'+U.esc(t.fieldScope==='all'?'Field · all health centres':'Field · '+(t.fieldCenters||[]).join(', '))+'</span>':t.facilityName?'<br><span class="faint">'+U.esc(t.facilityName)+'</span>':'')+'</td>'
      +'<td class="num" data-label="Dates">'+U.esc(U.fmtDate(t.start))+(t.end&&t.end!==t.start?' – '+U.esc(U.fmtDate(t.end)):'')+'</td>'
      +'<td data-label="Attendees" title="'+U.esc(names.join(', '))+'"><div class="avatar-stack">'+names.slice(0,3).map(n=>U.avatar(n,'sm')).join('')+(names.length>3?'<span class="avatar sm" style="background:var(--surface-3);color:var(--text-muted)">+'+(names.length-3)+'</span>':'')+'</div></td>'
      +'<td data-label="Certificate">'+certPill(t)+'</td>'
      +'<td class="training-actions" style="white-space:nowrap"><button class="icon-btn" style="width:26px;height:26px" data-edit-tr="'+t.id+'" title="Edit this record">'+UI.ic('pencil',13)+'</button>'
      +'<button class="icon-btn" style="width:26px;height:26px;color:var(--crit)" data-del-tr="'+t.id+'" title="Delete this record">'+UI.ic('trash-2',13)+'</button>'
      +'<button class="icon-btn" style="width:26px;height:26px" data-open="'+t.id+'">'+UI.ic('chevron-right',14)+'</button></td></tr>'; }).join('')
   +'</tbody></table></div><div class="card-foot"><span>'+list.length+' of '+S.db().trainings.length+' sessions</span><span class="mono">FIFO queue auto-updates</span></div></div></div></div>';
}
const waitGapDays=value=>value==null?'—':(Number.isInteger(value)?String(value):value.toFixed(1))+'d';
function trainingWaitAnalysisCard(){
  const analysis=trainingWaitGapData();
  const averageRows=analysis.yearly.map(row=>{
    const least=row.leastNames.length?row.leastNames.map(U.esc).join(', ')+' · '+waitGapDays(row.leastAverage):'—';
    const most=row.longestNames.length?row.longestNames.map(U.esc).join(', ')+' · '+waitGapDays(row.longestAverage):'—';
    const shortest=row.shortest?U.esc(row.shortest.name)+' · '+waitGapDays(row.shortest.days):'—';
    const longest=row.longest?U.esc(row.longest.name)+' · '+waitGapDays(row.longest.days):'—';
    return '<tr><th scope="row">'+row.year+'</th><td class="num">'+row.count+'</td><td class="num">'+row.people+'</td>'
      +'<td>'+least+'</td><td>'+most+'</td><td class="num">'+waitGapDays(row.average)+' / '+waitGapDays(row.median)+'</td>'
      +'<td>'+shortest+'</td><td>'+longest+'</td></tr>';
  }).join('');
  const detailRows=analysis.personYears.map(row=>'<tr><td>'+row.year+'</td><th scope="row">'+U.esc(row.name)+'</th><td class="num">'+row.count+'</td>'
    +'<td class="num">'+waitGapDays(row.average)+'</td><td class="num">'+waitGapDays(row.shortest)+'</td><td class="num">'+waitGapDays(row.longest)+'</td></tr>').join('');
  const body=analysis.years.length
    ?'<div class="hint">Each interval is the calendar-day gap from one attendee’s completed session end to their next session start. It is grouped under the year of the later session; earlier registry history is used to calculate gaps that cross into a new year.</div>'
      +'<div class="dt-scroll training-wait-summary"><table class="dt"><thead><tr><th>Year</th><th>Gaps</th><th>People</th><th>Least average gap · staff</th><th>Longest average gap · staff</th><th>Mean / median gap</th><th>Shortest interval</th><th>Longest interval</th></tr></thead><tbody>'+averageRows+'</tbody></table></div>'
      +(detailRows?'<details class="training-wait-details" style="margin-top:10px"><summary class="small">Per-person annual details</summary><div class="dt-scroll" style="margin-top:8px"><table class="dt"><thead><tr><th>Year</th><th>Staff</th><th>Gaps</th><th>Mean</th><th>Shortest</th><th>Longest</th></tr></thead><tbody>'+detailRows+'</tbody></table></div></details>':'')
    :'<div class="hint">No completed registry sessions with attendee records are available for gap analysis.</div>';
  return '<div data-training-wait-analysis>'+UI.card({title:'Waiting time between trainings',sub:'Year-by-year gaps between consecutive completed registry sessions',icon:'hourglass',body,
    foot:'All registered training types and venues are included here; cancelled and future sessions are not. This analysis does not change FIFO eligibility or the current FIFO wait clock.'
      +'<span class="mono">'+analysis.gaps.length+' interval'+(analysis.gaps.length===1?'':'s')+'</span>'})+'</div>';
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
      body:activeTrainingStaff().map(x=>{ const all=allTrainingOf(x.id),counted=fifoTurnHistory(x.id).turns;
        const first=all.length?all[all.length-1]:null,last=counted.length?counted[counted.length-1]:null;
        return '<div style="margin-bottom:10px"><div class="row between"><span class="xs truncate">'+U.esc(x.name)+'</span><span class="mono xs faint">'+all.length+' · '+counted.length+'</span></div>'
          +'<div class="xs faint" style="margin-top:2px">'+(first?'first on file '+U.fmtDate(first.start):'no session on file')+(last?' · last FIFO turn '+U.fmtDate(last.end||last.start):' · no FIFO turn yet')+'</div></div>'; }).join('')})+'</div>'
    +'<div class="c6">'+UI.card({title:'Trainings by year',sub:'Sessions recorded, year by year',icon:'chart-bar',body:'<div id="trYears"></div>'})+'</div>'
    +'<div class="c12">'+trainingWaitAnalysisCard()+'</div>'
    +'<div class="c12">'
    +UI.card({title:'Competency timeline',sub:list.length+' sessions · every year on file, newest first, laid out in two columns',icon:'history',
      tools:'<button class="btn xs primary" data-history>'+UI.ic('plus',12)+'Record past training</button>',
      body:list.length
        ?'<div class="hist-cols">'+years.map(y=>'<div>'
          +'<div class="row between" style="margin-bottom:6px"><span class="eyebrow">'+y+'</span><span class="xs faint">'+byYear[y].length+' session'+(byYear[y].length===1?'':'s')+'</span></div>'
          +'<div style="position:relative;padding-left:14px;border-left:1px solid var(--border);margin-left:2px">'
          +byYear[y].map(t=>{ const names=(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).filter(Boolean);
            const eligible=countsForFifo(t),hasLabAttendee=(t.attendees||[]).some(id=>isLabProfession(S.staffById(id)));
            const turnServed=(t.attendees||[]).some(id=>fifoTurnHistory(id).turns.some(turn=>turn.id===t.id
              ||fifoSessionKey(turn)===fifoSessionKey(t)));
            return '<div style="padding:0 0 12px 12px;position:relative">'
              +'<span style="position:absolute;left:-19px;top:5px;width:9px;height:9px;border-radius:50%;background:'+(turnServed?'var(--gold)':'var(--surface-2)')+';border:1px solid '+(turnServed?'var(--gold)':'var(--border)')+'"></span>'
              +'<div class="row between" style="align-items:flex-start;gap:10px"><div style="min-width:0"><div class="small strong" style="line-height:1.35">'+U.esc(t.title)+'</div>'
              +'<div class="xs faint" style="margin-top:2px">'+U.esc(t.organizer||'—')+' · '+U.esc(t.location||'—')+trainerSuffix(t)+'</div></div>'
              +'<span class="mono xs faint" style="white-space:nowrap">'+U.fmtDate(t.start)+(t.end&&t.end!==t.start?' – '+U.fmtDate(t.end):'')+'</span></div>'
              +'<div class="row gap-sm wrap" style="margin-top:5px"><span class="pill '+(eligible?'teal':'slate')+'">'+trainingDays(t)+' day'+(trainingDays(t)===1?'':'s')+'</span>'
              +(t.labTraining===false?'<span class="pill slate">non-lab · no turn served · no waiting-time effect</span>'
                :postSpecificTraining(t)?'<span class="pill slate">aimed at one post · no FIFO turn</span>'
                :isInHouse(t)?'<span class="pill amber">in-hospital · no FIFO or waiting-time effect</span>'
                :!hasLabAttendee?'<span class="pill slate">no matching lab-profession attendee</span>'
                :turnServed?'<span class="pill gold">FIFO turn served</span>'
                :'<span class="pill teal">qualifying-day credit · no turn on this session</span>')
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
    '<div class="row wrap" style="gap:6px;margin-bottom:14px"><span class="pill slate">'+U.esc(statusLabel(t))+'</span>'+certPill(t)+(audienceLabel(t)?'<span class="pill amber">Aimed at '+U.esc(audienceLabel(t))+'</span>':'')+(postSpecificTraining(t)?'<span class="pill slate">post-specific · no FIFO turn</span>':t.labTraining===false?'<span class="pill slate">other profession · no FIFO or waiting-time effect</span>':isInHouse(t)?'<span class="pill amber">in-hospital · no FIFO or waiting-time effect</span>':'')+'<span class="pill slate">'+(t.end&&t.end!==t.start?U.daysBetween(t.start,t.end)+1+' days':'1 day')+'</span><span class="pill gold">'+U.esc(t.location||'—')+'</span></div>'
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
/* A session aimed only at one post is not normally a FIFO turn. External quarterly
   meetings are CPD; a lab-profession attendee can receive credit. Hospital/in-house
   venues and other-profession training remain excluded. */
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
    ?'Mixed session: '+holder.name+' is preselected as the Lab Manager; keep checked only people who actually attended, and tick any other staff who attended. External qualifying days accumulate toward a three-day FIFO turn.'
    :'Mixed session: select the Lab Manager and the other staff who actually attended below. External qualifying days accumulate toward a three-day FIFO turn.';
  if(key)return holder
    ?'Post-specific session: '+holder.name+' is preselected; keep only actual attendees selected. One-post sessions do not add FIFO days; external quarterly meetings count as CPD for lab-profession attendees.'
    :'Post-specific session; no active holder is assigned. Verify actual attendees. One-post sessions do not add FIFO days; external quarterly meetings count as CPD for lab-profession attendees.';
  return 'Select only staff who actually attended. External quarterly meetings count as CPD for lab-profession attendees. A planned booking keeps its attendee in place until the attendance day; a qualifying cumulative turn moves them back then.';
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
       +'<div class="xs faint" style="margin-top:4px">Training held at Ruli DH or another hospital does not add FIFO days.</div></div>'
     +'<div class="field"><label for="trFacilityType">Host facility type</label><select class="select" id="trFacilityType">'+[['','Not recorded'],['Hotel','Hotel'],['Hospital','Hospital'],['Health centre','Health centre'],['District office','District office'],['Sector office','Sector office'],['Meeting room','Meeting room'],['Other','Other']].map(([v,l])=>'<option value="'+U.esc(v)+'"'+((t&&t.facilityType||'')===v?' selected':'')+'>'+U.esc(l)+'</option>').join('')+'</select></div>'
     +'<div class="field"><label for="trFacilityName">Host facility name</label><input class="input" id="trFacilityName" value="'+U.esc(t&&t.facilityName||'')+'" placeholder="e.g. hotel or hospital name"><div class="hint">Optional. Search Google Maps to check the name and location; it opens in a new tab.</div><button type="button" class="btn sm" data-find-facility style="margin-top:6px">Search Google Maps ↗</button></div>'
     +'<div class="field span2"><label for="trSetting">Training setting</label><select class="select" id="trSetting"><option value="standard"'+(!t||t.trainingSetting!=='field'?' selected':'')+'>Single venue / other</option><option value="field"'+(t&&t.trainingSetting==='field'?' selected':'')+'>Field-based · health centre visits</option></select></div>'
     +'<div class="field span2" id="trFieldSection"'+(t&&t.trainingSetting==='field'?'':' hidden')+'><label for="trCatchment">Hospital or catchment area</label><input class="input" id="trCatchment" value="'+U.esc(t&&t.fieldCatchment||'')+'" placeholder="e.g. Ruli District Hospital catchment"><label for="trFieldScope">Health centres covered</label><select class="select" id="trFieldScope"><option value="all"'+(t&&t.fieldScope==='all'?' selected':'')+'>All health centres in the catchment</option><option value="selected"'+(!t||t.fieldScope!=='all'?' selected':'')+'>Select or enter specific centres</option></select><div id="trCenterChoices"><p class="hint">Choose from centres already in this laboratory’s catalog. These suggestions may not apply to other hospitals.</p><div style="display:flex;flex-wrap:wrap;gap:6px">'+centres.map((name,i)=>'<label class="row gap-sm" style="padding:5px 9px;border:1px solid var(--border);border-radius:8px"><input type="checkbox" data-field-center value="'+U.esc(name)+'"'+(selected.some(n=>String(n).toLowerCase()===name.toLowerCase())?' checked':'')+'><span class="xs">'+U.esc(name)+'</span></label>').join('')+'</div><label for="trExtraCenters">Other centres (one name per line)</label><textarea class="textarea" id="trExtraCenters" placeholder="Enter names not listed above">'+U.esc(extra.join('\n'))+'</textarea></div><p class="hint">“All” records the intended coverage, not a verified list of centres. Field setting does not change attendee availability or existing FIFO rules.</p></div>'
     +'<div class="field span2"><label for="trStatus">Status</label><select class="select" id="trStatus">'+[['scheduled','Scheduled'],['completed','Completed'],['cancelled','Cancelled'],['postponed','Postponed']].concat(currentStatus&&!['scheduled','completed','cancelled','postponed'].includes(currentStatus)?[[currentStatus,'Existing: '+currentStatus]]:[]).map(([v,l])=>'<option value="'+v+'"'+(currentStatus===v?' selected':'')+'>'+l+'</option>').join('')+'</select><div class="hint">Scheduled sessions become completed automatically after the end date unless held below. Verify attendance.'+(t&&currentStatus==='completed'&&String(t.end||t.start)>U.todayISO()?' This record is marked completed with a future end date; please review it.':'')+'</div></div>'
     +'<div class="field span2"><label class="row gap-sm"><input type="checkbox" id="trHold"'+(t&&t.holdScheduled?' checked':'')+'> Keep scheduled after end date (manual override)</label></div>'
     +'<div class="field"><label>Start</label><input class="input mono" type="date" id="trStart" value="'+(t?t.start:(history?'':U.addDays(U.todayISO(),7)))+'"></div>'
     +'<div class="field"><label>End</label><input class="input mono" type="date" id="trEnd" value="'+(t?t.end||t.start:(history?'':U.addDays(U.todayISO(),9)))+'"></div>'
     +'<div class="field"><label>Days · calculated</label><input class="input mono" id="trDays" readonly value="'+(t?trainingDays(t):'')+'"><div class="xs faint" style="margin-top:4px">Qualifying short sessions accumulate. A FIFO turn is served after 3 cumulative days; the count resets on a turn.</div></div>'
     +'<div class="field span2"><label for="trLabTraining">Intended for laboratory staff?</label><select class="select" id="trLabTraining"><option value="yes"'+(!t||t.labTraining!==false?' selected':'')+'>Yes · laboratory training</option><option value="no"'+(t&&t.labTraining===false?' selected':'')+'>No · other profession</option></select><div class="hint">Training for another profession (for example, data managers) stays in the registry and financial records but adds no lab FIFO days and does not change attendee waiting time. Only laboratory-profession attendees receive lab FIFO credit. Existing records default to laboratory training until changed.</div></div>'
     +'<div class="field span2"><label>Aimed at</label><select class="select" id="trAudience">'
       +AUDIENCE.map(([k,l])=>'<option value="'+k+'"'+((t?(t.audience||''):'')===k?' selected':'')+'>'+U.esc(l)+'</option>').join('')+'</select>'
       +'<div class="xs faint" style="margin-top:4px" id="trAudienceNote">Select only staff who actually attended. A planned booking keeps the attendee in place until the attendance day.</div></div>'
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
        const tracksFifoDays=countsForFifo(rec)&&!cancelledTraining(rec);
        if(t){
          S.commit(d=>{ const x=d.trainings.find(y=>y.id===t.id); if(x){Object.assign(x,rec);if(tracksFifoDays)x.fifoTurnProcessed=false;else delete x.fifoTurnProcessed;} },
            {action:'training.edit',entity:'trainings',entityId:t.id,detail:title+' · '+attendees.length+' attendees'});
          UI.closeTop(); UI.toast('Training record updated',{type:'ok'}); LS.shell.refresh(); return;
        }
        const created=Object.assign({id:U.uid('tr'),note:''},rec);
        if(tracksFifoDays)created.fifoTurnProcessed=false;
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
    const rows=[['Title','Trainer','Organizer','Funding partner','Location','Host facility type','Host facility name','Training setting','Catchment','Health centres covered','Start','End','Attendees','Certificate','Intended for lab staff','Audience','Eligible FIFO day credit']].concat(S.db().trainings.map(t=>[t.title,trainerName(t),t.organizer,t.fundingPartner||'',t.location,t.facilityType||'',t.facilityName||'',t.trainingSetting==='field'?'Field-based':'Single venue / other',t.trainingSetting==='field'?t.fieldCatchment||'':'',t.trainingSetting==='field'?(t.fieldScope==='all'?'All health centres':(t.fieldCenters||[]).join('; ')):'',t.start,t.end,(t.attendees||[]).map(a=>(S.staffById(a)||{}).name).join('; '),certLabel(t),t.labTraining===false?'no':'yes',audienceLabel(t),countsForFifo(t)?'yes':'no']));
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
M.waitGapData=trainingWaitGapData;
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
