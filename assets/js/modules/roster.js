/* ============================================================================
   MODULE · WORKING PLAN — calendar grid, drag-to-assign, coverage, fairness
   ========================================================================== */
(function(){
'use strict';
/* The export engine (sheets.js) is not in the first load: a screen that prints or exports
   asks the shell for it (ensureCore('sheets')) and resolves it once it is there. */
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
let SH=null;
/* True when the export engine is present at the point of use, as it is after any
   ensureCore('sheets') call. Callers await it in print/export functions. */
function sheetsReady(){ if(!SH&&window.LS&&LS.sheets) SH=LS.sheets; return !!SH; }
/* Resolves the engine, or null after saying why it could not be fetched (a failed fetch is
   announced by the shell with a sentence; here it is put on screen and the export is skipped). */
function ensureSheets(){ return LS.shell.ensureCore('sheets').then(()=>{ SH=SH||LS.sheets; return SH; },e=>{ UI.toast((e&&e.message)||'The export engine could not be loaded — check the connection and try again.',{type:'err',duration:7000}); return null; }); }
const M={}; LS.modules.roster=M;
let rootEl=null, mk=null, view='grid', drag=null, suppressClick=false, wk=null;
/* Presentation-only projections of the selected saved plan. These filters are held
   in memory and never write to the schedule or persist a staff/search value. */
let gridProjection='full', projectionMonth='', projectionWeek='', projectionDate='', projectionStaff='';
/* The letters on the sheet. Leave and absence use the department's standard
   abbreviations: AL annual · ML maternal · PL paternal · SL sick · CL circumstantial ·
   AA authorised · H public holiday · WD work desertion / unauthorised absence. */
const CODES=[['2C','Second call · at home, close to hospital'],['D','Day · 08:00–17:00'],['N','Night · 17:00–08:00 next day'],['DN','Day + night'],
  ['OFF','At home (not on shift) · the days a night block is repaid'],
  ['UO','UO · Unattended off'],['RBW','Off duty · rest before work'],['TR','Training'],
  ['AL','AL · Annual leave'],['ML','ML · Maternal leave'],['PL','PL · Paternal leave'],
  ['SL','SL · Sick leave'],['CL','CL · Circumstantial leave'],['AA','AA · Authorised leave'],
  ['H','H · Public holiday'],['WD','WD · Work desertion (unauthorised absence)'],
  ['MS','Ms · Mentorship — outbreaks surveillance and HIV service delivery'],['BE','Before employment']];

function plan(){ const e=S.db().workingPlans[mk||U.monthKey()]; return e&&e.primary?e.primary:null; }
function ensurePlan(){ return plan(); }
function planState(p){
  if(!p) return {label:'No plan for '+U.monthLabel(mk),tone:'rose',official:false};
  const official=p.meta&&p.meta.official;
  if(official) return {label:'Official · '+U.monthLabel(mk),tone:'gold',official:true};
  if(p.meta&&p.meta.transcribed) return {label:'Transcribed · '+U.monthLabel(mk),tone:'teal',official:false,transcribed:true};
  if(p.meta&&p.meta.generated) return {label:'Draft · '+U.monthLabel(mk),tone:'amber',official:false};
  return {label:'Edited plan · '+U.monthLabel(mk),tone:'teal',official:false};
}
function monthKeyOf(){ return mk||U.monthKey(); }
const ROSTER_ROUTE_STATE_KEY='labSystems.workingPlanRoute.v1';
const ROSTER_VIEWS=['grid','sheet','week','services','fairness','swaps'];
function validMonthKey(value){ return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value||'')); }
function validWeekStart(value){
  const iso=String(value||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const date=U.parseISO(iso);
  return !isNaN(date.getTime())&&U.isoLocal(date)===iso&&S.weekStart(iso)===iso;
}
/* Keep the selected month, tab and week in non-sensitive route state and this
   tab's session storage: the URL survives reloads, while the session copy is a
   fallback if another screen or an older WebView strips the query. */
function rememberedRouteState(){
  try{
    const saved=JSON.parse(window.sessionStorage.getItem(ROSTER_ROUTE_STATE_KEY)||'null');
    if(saved&&typeof saved==='object') return {
      month:validMonthKey(saved.month)?saved.month:'',
      tab:ROSTER_VIEWS.includes(saved.tab)?saved.tab:'',
      week:validWeekStart(saved.week)?saved.week:''
    };
  }catch(e){}
  return {month:'',tab:'',week:''};
}
function rememberRouteState(){
  if(!rootEl||!window.location) return;
  const month=monthKeyOf(), tab=ROSTER_VIEWS.includes(view)?view:'grid', week=weekStart();
  try{ window.sessionStorage.setItem(ROSTER_ROUTE_STATE_KEY,JSON.stringify({month,tab,week})); }catch(e){}
  const target='#/roster?month='+encodeURIComponent(month)+'&tab='+encodeURIComponent(tab)+'&week='+encodeURIComponent(week);
  if(window.location.hash===target) return;
  let updated=false;
  try{
    if(window.history&&window.history.replaceState){
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search+target);
      updated=window.location.hash===target;
    }
  }catch(e){}
  /* A hash fallback still preserves the selected month on older embedded browsers.
     It can trigger one extra route, but the canonical query above prevents a loop. */
  if(!updated){ try{ window.location.hash=target; }catch(e){} }
}
const codeOf=(p,si,di)=> (p&&p.staff[si]&&p.staff[si].codes[di])||'';
/* Rows are read in the department's roster order — the manager, the two who hold a
   post, the bench, and the weekend technologist last — while the index carried
   alongside each row still points at the stored row, so an edit lands on the
   right person whatever order the plan was stored in. */
function rowOrder(p){
  const seen={};
  return (p&&p.staff||[]).map((s,si)=>({s,si}))
    /* a name is one row on the finished sheet, whatever the stored plan holds */
    .filter(({s})=>{ const k=String(s.name||'').trim().toLowerCase();
      if(!k||seen[k]) return false; seen[k]=1; return true; })
    .sort((a,b)=>{
    const A=(a.s.id!=null&&S.staffById(a.s.id))||S.staffByName(a.s.name)||{};
    const B=(b.s.id!=null&&S.staffById(b.s.id))||S.staffByName(b.s.name)||{};
    return S.rosterRank(A)-S.rosterRank(B) || a.si-b.si;
  });
}
/* The service requisition — the Monday request for the week's lab commodities —
   sits against the name that signs it, which is the manager unless he is away. */
function requisition(){
  try{ return S.requisitionOfficer(mk||U.monthKey()); }catch(e){ return null; }
}
function reqBadge(name){
  const r=requisition(); if(!r||r.name!==name) return '';
  return '<span class="pill gold req-pill" style="font-size:9.5px;margin-top:4px;display:inline-flex;white-space:nowrap"'
    +' data-tip="'+U.esc(r.acting?('Acting for '+r.forName+' — the service requisition is his while the manager is on leave'):'Requests the laboratory\u2019s commodities from the main pharmacy every Monday, for the whole week')+'">'
    +UI.ic('clipboard-list',11)+(r.acting?' Service requisition · acting':' Service requisition')+'</span>';
}

function coverage(p){
  const out={};
  (p?p.dates:[]).forEach((iso,di)=>{
    let day=0,night=0; const seen=new Set();
    (p.staff||[]).forEach(s=>{
      const name=String(s.name||'').trim(), key=name.toLowerCase();
      if(!key||seen.has(key)) return; seen.add(key);
      const c=(s.codes||[])[di];
      /* Approved leave is overlaid on the grid, even if the stored shift remains. */
      if(S.leaveCodeFor(name,iso)||S.trainingFor(name,iso)) return;
      if(c==='D'||c==='DN') day++;
      if(c==='N'||c==='DN') night++;
    });
    out[iso]={day,night};
  });
  return out;
}
/* Day staffing is a departmental minimum, not an instruction to rewrite shifts.
   Night coverage remains a separate existing requirement. */
function req(){ const s=S.settings(); return {day:4,night:s.coverWeekdayNight||1,wkDay:1,wkNight:s.coverWeekendNight||1}; }
function isRest(iso){ return U.dow(iso)>=5 || !!displayHoliday(iso); }
/* Count unique active staff attendees across non-deleted, non-cancelled training
   records covering this date. The date range and cancellation rules match S.trainingFor,
   which removes those attendees from the day-duty count above. */
function trainingAttendeeCount(iso){
  const activeIds=new Set(S.activeStaff().map(st=>String(st.id||'').trim()).filter(Boolean));
  const attendees=new Set();
  (S.db().trainings||[]).forEach(t=>{
    if(!t||t.deleted||/^(cancelled|canceled|postponed)$/.test(S.trainingEffectiveStatus(t))
      ||!t.start||iso<t.start||iso>String(t.end||t.start)) return;
    (Array.isArray(t.attendees)?t.attendees:[]).forEach(id=>{
      const key=String(id==null?'':id).trim(); if(key&&activeIds.has(key)) attendees.add(key);
    });
  });
  return attendees.size;
}
/* One day-duty staff member is sufficient on a weekend or public holiday. On an
   ordinary weekday with exactly two unique active training attendees, count the date
   as under-covered only when two or fewer staff remain on day duty (three is enough). */
function required(iso){
  const r=req();
  if(isRest(iso)) return {day:r.wkDay,night:r.wkNight};
  return {day:trainingAttendeeCount(iso)===2?3:r.day,night:r.night};
}

/* ——— rest owed after nights ————————————————————————————————
   Every night worked is paid back with a day at home, counted from the morning
   after the last night of a block. A repayment that lands on a weekend or a
   public holiday is not written on the plan — the sheet stays clean — but it is
   counted here, so the debt is visible and nobody quietly loses a rest day.
   Read straight off the stored cells, so a plan hand-edited or transcribed shows
   the same statement as a generated one. */
function compOffs(p){
  if(!p||!p.dates) return [];
  const out=[];
  p.staff.forEach(row=>{
    let nights=0, written=0, withheld=0, pending=0;
    const days=[], weekendDays=[];
    let i=0;
    while(i<p.dates.length){
      const c=row.codes[i]||'';
      if(c!=='N'&&c!=='DN'){ i++; continue; }
      let e=i;
      while(e<p.dates.length && ((row.codes[e]||'')==='N'||(row.codes[e]||'')==='DN')) e++;
      const len=e-i, last=e-1;
      nights+=len;
      let owed=len, j=last+1;
      while(owed>0 && j<p.dates.length){
        const iso=p.dates[j], cj=row.codes[j]||'';
        if(isRest(iso)){ withheld++; weekendDays.push(iso); owed--; j++; continue; }
        if(cj==='OFF'){ written++; days.push(iso); owed--; j++; continue; }
        break;
      }
      pending+=owed;
      i=e;
    }
    if(nights) out.push({name:row.name, nights, owed:nights, written, withheld, pending, days, weekendDays});
  });
  return out.sort((a,b)=>b.owed-a.owed||a.name.localeCompare(b.name));
}
/* A newly assigned night creates a rest debt. Fill only an ordinary date whose
   saved cell is blank and is not covered by the leave or training registers. An
   existing OFF can satisfy a debt; any other assignment is a hard stop. Rest dates
   consume the owed day without writing OFF, keeping weekends and public holidays clean. */
function autoFillPostNightOffs(p,triggers){
  const changed=[];
  if(!p||!Array.isArray(p.dates)||!Array.isArray(p.staff))return changed;
  const seen=new Set(),isNight=code=>code==='N'||code==='DN';
  (triggers||[]).forEach(trigger=>{
    const si=trigger&&Number(trigger.si),di=trigger&&Number(trigger.di),row=p.staff[si];
    if(!row||!Array.isArray(row.codes)||!isNight(row.codes[di]))return;
    let first=di,last=di;
    while(first>0&&isNight(row.codes[first-1]))first--;
    while(last+1<p.dates.length&&isNight(row.codes[last+1]))last++;
    const block=si+':'+first+':'+last;
    if(seen.has(block))return;
    seen.add(block);
    let owed=last-first+1;
    for(let cursor=last+1;owed>0&&cursor<p.dates.length;cursor++){
      const iso=p.dates[cursor],code=row.codes[cursor]||'';
      if(isRest(iso)){owed--;continue;}
      if(S.leaveCodeFor(row.name,iso)||S.trainingFor(row.name,iso))break;
      if(code==='OFF'){owed--;continue;}
      if(code)break;
      row.codes[cursor]='OFF';
      changed.push({si,di:cursor,name:row.name,date:iso});
      owed--;
    }
  });
  return changed;
}
function postNightOffNote(changes){
  const count=(changes||[]).length;
  return count?' · '+count+' post-night OFF day'+(count===1?'':'s')+' filled':'';
}
function compOffCard(p){
  const rows=compOffs(p);
  if(!rows.length) return '';
  const tot=rows.reduce((t,r)=>({owed:t.owed+r.owed, written:t.written+r.written, withheld:t.withheld+r.withheld}),{owed:0,written:0,withheld:0});
  return '<div style="margin-top:14px">'+UI.card({title:'Rest owed after nights',sub:'One night worked is one day at home, counted from the morning after the last night',icon:'moon',body:
    '<div class="dt-scroll" style="max-height:none"><table class="dt"><thead><tr><th>Staff</th><th>Nights worked</th><th>Offs owed</th><th>On the plan</th><th>Not written</th><th>Dates</th></tr></thead><tbody>'
    +rows.map(r=>'<tr><td><div class="row gap-sm">'+U.avatar(r.name,'sm')+'<span class="small">'+U.esc(r.name)+'</span></div></td>'
      +'<td class="num">'+r.nights+'</td><td class="num"><b>'+r.owed+'</b></td>'
      +'<td class="num">'+r.written+(r.pending?'<span class="xs faint"> +'+r.pending+' later</span>':'')+'</td>'
      +'<td class="num">'+(r.withheld?r.withheld:'—')+'</td>'
      +'<td class="xs">'+(r.days.concat(r.weekendDays).sort().map(d=>U.fmtDateShort(d)+(r.weekendDays.indexOf(d)>=0?'<span class="faint"> (weekend)</span>':'')).join(' · ')||'—')+'</td></tr>').join('')
    +'</tbody></table></div>'
    +'<div class="card-foot"><span>'+tot.owed+' offs owed · '+tot.written+' written on the plan'
      +(tot.withheld?' · '+tot.withheld+' landing on a weekend or public holiday, recorded and not written so the plan stays clean':'')+'. A night block is repaid after its last night.</span></div>'})+'</div>';
}
/* ——— the history of the month ————————————————————————————
   Every regeneration archives the grid it replaces. That archive was reachable
   only by digging, so a month regenerated by mistake had to be retrieved by hand.
   It is a table now: what each version was, how long it ran, and one button to put
   it back. The version in force is archived in turn, so a restore is never a
   one-way door. */
function compareVersion(i){
  const key=monthKeyOf(),entry=S.db().workingPlans&&S.db().workingPlans[key],archived=entry&&(entry.versions||[])[i],active=entry&&entry.primary;
  if(!archived||!active)return UI.toast('The saved schedule changed; reopen history to compare it.',{type:'warn'});
  const oldDates=archived.dates||[],newDates=active.dates||[],oldSet=new Set(oldDates),newSet=new Set(newDates),changes=[];
  oldDates.filter(d=>!newSet.has(d)).forEach(date=>changes.push({record:'Planning period',date,old:'Included',current:'Not included'}));
  newDates.filter(d=>!oldSet.has(d)).forEach(date=>changes.push({record:'Planning period',date,old:'Not included',current:'Included'}));
  const rowKey=s=>s&&s.id!=null?'id:'+String(s.id):'name:'+String(s&&s.name||'').trim().toLowerCase();
  const oldRows=new Map((archived.staff||[]).map(s=>[rowKey(s),s])),newRows=new Map((active.staff||[]).map(s=>[rowKey(s),s]));
  const ids=new Set([...oldRows.keys(),...newRows.keys()]);
  ids.forEach(id=>{
    const before=oldRows.get(id),after=newRows.get(id),name=(after||before||{}).name||id;
    if(!before){changes.push({record:name,date:'—',old:'Not on archived plan',current:'Added to active plan'});return;}
    if(!after){changes.push({record:name,date:'—',old:'On archived plan',current:'Removed from active plan'});return;}
    const oldCodeAt=new Map(oldDates.map((date,di)=>[date,(before.codes||[])[di]||'']));
    const newCodeAt=new Map(newDates.map((date,di)=>[date,(after.codes||[])[di]||'']));
    Array.from(new Set([...oldDates,...newDates])).sort().forEach(date=>{
      const oldHas=oldSet.has(date),newHas=newSet.has(date);
      const oldCode=oldCodeAt.get(date)||'',newCode=newCodeAt.get(date)||'';
      if(oldHas&&newHas&&oldCode!==newCode)
        changes.push({record:name,date,old:oldCode||'Blank',current:newCode||'Blank'});
      else if(oldHas&&!newHas&&oldCode)
        changes.push({record:name,date,old:oldCode,current:'Outside active period'});
      else if(!oldHas&&newHas&&newCode)
        changes.push({record:name,date,old:'Outside archived period',current:newCode});
    });
  });
  const mOld=archived.meta||{},mNew=active.meta||{};
  const rows=changes.map(x=>'<tr><th scope="row">'+U.esc(x.record)+'</th><td>'+U.esc(x.date==='—'?x.date:U.fmtDate(x.date))+'</td><td>'+U.esc(x.old)+'</td><td>'+U.esc(x.current)+'</td></tr>').join('');
  const body='<div class="hint">Read-only comparison · Archived entry '+(i+1)+' ('+U.esc(mOld.label||mOld.period||'stored version')+') versus the active saved schedule ('+U.esc(mNew.label||mNew.period||'current version')+'). This preview does not restore, edit, publish or regenerate either schedule.</div>'
    +'<p class="small"><b>'+changes.length+'</b> recorded difference'+(changes.length===1?'':'s')+' · '+oldDates.length+' archived dates versus '+newDates.length+' active dates.</p>'
    +(changes.length?'<div class="dt-scroll schedule-comparison"><table class="dt"><thead><tr><th>Staff / field</th><th>Date</th><th>Archived value</th><th>Active saved value</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<div class="hint">No date, staff-row or shift-code differences were found in the saved copies.</div>');
  UI.modal({title:'Compare saved schedules',sub:'No schedule changes will be made.',body,width:'min(920px,96vw)',foot:'<button class="btn" data-close>Close comparison</button>'});
}
function historyCard(){
  const key=monthKeyOf();
  const e=S.db().workingPlans&&S.db().workingPlans[key];
  const vers=(e&&e.versions)||[];
  if(!vers.length) return '';
  const state=v=>{ const m=v.meta||{};
    return m.official?'<span class="pill teal">Published</span>'
      :m.transcribed?'<span class="pill slate">Transcribed</span>'
      :m.generated?'<span class="pill slate">Draft</span>'
      :'<span class="pill slate">Edited</span>'; };
  const rows=vers.map((v,i)=>({v,i})).reverse().map(({v,i})=>{
    const m=v.meta||{};
    return '<div class="plan-history-item"><div class="small strong">'+U.esc(m.label||m.period||('Version '+(i+1)))+'</div>'
      +'<div class="xs faint">Archived '+(m.date?U.fmtDate(m.date):'—')+' · '+((v.dates||[]).length||'—')+' days</div>'
      +'<div class="row between">'+state(v)+'<span class="row" style="gap:5px"><button class="btn xs" data-compare="'+i+'" aria-label="Compare '+U.esc(m.label||m.period||('version '+(i+1)))+' with the active saved schedule">Compare</button><button class="btn xs" data-restore="'+i+'">'+UI.ic('rotate-cw',12)+'Restore</button></span></div></div>';
  }).join('');
  return '<div style="margin-top:14px">'+UI.card({title:'Plan history',sub:U.monthLabel(key)+' · every version this month has carried, newest first',icon:'clock',body:
    '<div class="plan-history-grid">'+rows+'</div>'
    +'<div class="card-foot"><span>Restoring puts a version back as the plan in force; the one it replaces is archived first, so a mistake can always be undone.</span><span class="mono">'+vers.length+' version'+(vers.length===1?'':'s')+'</span></div>'})+'</div>';
}
async function restoreVersion(i){
  if(!LS.auth.guard('edit')) return;
  const key=monthKeyOf();
  const e=S.db().workingPlans&&S.db().workingPlans[key];
  const v=e&&(e.versions||[])[i];
  if(!v) return;
  const ok=await UI.confirm({title:'Restore this version of '+U.monthLabel(key)+'?',
    body:'<p class="small" style="line-height:1.7">It goes back as the plan in force: '+((v.dates||[]).length)+' days · '
      +U.esc((v.meta&&v.meta.label)||'archived version')+'.</p>'
      +'<p class="small" style="margin-top:8px;line-height:1.7">The grid in force now is archived in turn, so this is never a one-way door.</p>',
    confirm:'Restore version'});
  if(!ok) return;
  S.commit(d=>{
    const x=d.workingPlans[key]; if(!x) return;
    const cur=x.primary;
    const kept=(x.versions||[]).filter((_,k)=>k!==i);
    x.versions=kept.concat(cur?[JSON.parse(JSON.stringify(cur))]:[]);
    x.primary=JSON.parse(JSON.stringify(v));
  },{action:'roster.restore',entity:'workingPlans',entityId:key,
     detail:'Restored an archived version of '+U.monthLabel(key)+' ('+((v.dates||[]).length)+' days)'});
  paint(); UI.toast('Version restored · the grid it replaced is in the history',{type:'ok'});
}
function fairness(p){
  const out={};
  (p?p.staff:[]).forEach(s=>{
    let nights=0,weekends=0,holidays=0,days=0,leave=0;
    (p.dates||[]).forEach((iso,di)=>{
      const c=s.codes[di]; const dow=U.dow(iso);
      if(c==='N'||c==='DN') nights += c==='DN'?2:1;
      if(dow>=5 && ['D','N','DN'].includes(c)) weekends++;
      if(S.holiday(iso) && ['D','N','DN'].includes(c)) holidays++;
      if(c==='D'||c==='DN') days++;
      if(S.isLeaveCode(c)) leave++;
    });
    out[s.name]={nights,weekends,holidays,days,leave};
  });
  return out;
}

function header(){
  const p=plan();
  const st=planState(p);
  const label=U.monthLabel(mk||U.monthKey());
  const range=p&&p.dates&&p.dates.length?U.fmtDate(p.dates[0])+' – '+U.fmtDate(p.dates[p.dates.length-1])+' · '+p.dates.length+' scheduled dates':'No saved schedule for this period';
  const tabs=[['sheet','Official sheet'],['grid','Shift grid'],['week','Weekly roster'],['services','Lab services'],['fairness','Fairness'],['swaps','Swap requests']];
  return '<div class="page-head"><div><h1>Working plan</h1><div class="sub">Staff shifts and coverage · '+U.esc(range)+'</div>'
   +'<div class="row wrap gap-sm" style="margin-top:8px"><span class="pill '+st.tone+'">'+UI.ic(st.official?'lock':'file-text',11)+U.esc(st.label)+'</span>'
   +'</div></div>'
   +'<div class="actions">'
     +'<div class="seg" style="margin-right:4px"><button data-nav="-1" aria-label="Previous planning period">'+UI.ic('chevron-left',14)+'</button><button data-nav="0" title="Selected planning period" aria-label="Selected planning period: '+U.esc(label)+'" style="font-family:var(--font-mono);font-size:11px;min-width:92px">'+U.esc(label)+'</button><button data-nav="1" aria-label="Next planning period">'+UI.ic('chevron-right',14)+'</button></div>'
     +'<button class="btn" data-nav="0" title="Show the plan month containing today">Today</button>'
     +'<details class="roster-more"><summary class="btn">More actions</summary><div class="roster-more-actions">'
     +(p?'<button class="btn" data-revision>Revision details</button>':'')
     +(p&&!(p.meta&&p.meta.official)?'<button class="btn" data-publish>'+UI.ic('badge-check',15)+' Publish plan</button>':'')
     +'<button class="btn" data-leavefill>'+UI.ic('calendar-check',15)+' Fill the leaves</button>'
     +'<button class="btn" data-generate title="Explicitly generate a draft for the selected period; the current saved version is archived first">'+UI.ic('sparkles',15)+' Generate draft…</button>'
     +'<button class="btn" data-patterns>'+UI.ic('layers',15)+' Patterns</button>'
     +'<button class="btn" data-print>'+UI.ic('printer',15)+' Print roster</button>'
     +'</div></details>'
     +'<button class="btn primary" data-sheet>'+UI.ic('file-down',15)+' Export sheet</button>'
   +'</div></div>'
   +'<div class="filters plan-view-tabs" role="tablist" aria-label="Working plan views" style="margin-bottom:12px">'+tabs.map(([k,l])=>'<button role="tab" aria-selected="'+(view===k?'true':'false')+'" class="filter-tab '+(view===k?'on':'')+'" data-view="'+k+'">'+l+'</button>').join('')+'</div>';
}
/* Read-only reference for the two planning years. Dates and substitute days can
   change by official notice. Islamic holidays are intentionally not guessed. */
const RW_HOLIDAYS={
 '2026':[
  ['01-01','New Year’s Day'],['01-02','Day after New Year'],['02-01','National Heroes’ Day'],['02-02','Heroes’ Day observed'],['03-20','Eid al-Fitr (tentative)'],
  ['04-03','Good Friday'],['04-06','Easter Monday'],['04-07','Genocide against the Tutsi Memorial Day'],['05-01','Labour Day'],['05-27','Eid al-Adha (tentative)'],
  ['07-01','Independence Day'],['07-04','Liberation Day'],['07-06','Liberation Day observed'],['08-07','Umuganura Day'],
  ['08-15','Assumption Day'],['08-17','Assumption Day observed'],['12-25','Christmas Day'],['12-26','Boxing Day'],['12-28','Boxing Day observed']
 ],
 '2027':[
  ['01-01','New Year’s Day'],['01-02','Day after New Year'],['01-04','Day after New Year observed'],['02-01','National Heroes’ Day'],
  ['03-26','Good Friday'],['03-29','Easter Monday'],['04-07','Genocide against the Tutsi Memorial Day'],['05-01','Labour Day'],['05-03','Labour Day observed'],
  ['07-01','Independence Day'],['07-04','Liberation Day'],['07-05','Liberation Day observed'],['08-06','Umuganura Day'],
  ['08-15','Assumption Day'],['08-16','Assumption Day observed'],['12-25','Christmas Day'],['12-26','Boxing Day'],['12-27','Christmas and Boxing Day observed']
 ]
};
/* The reference calendar is visual guidance, not an automatic roster mutation. */
function displayHoliday(iso){
 const local=S.holiday(iso); if(local) return local;
 const rows=RW_HOLIDAYS[String(iso).slice(0,4)]||[];
 const row=rows.find(item=>item[0]===String(iso).slice(5));
 return row?{date:iso,name:row[1]+(/tentative/.test(row[1])?' · verify official notice':' · reference date')}:null;
}
function holidayReview(){
 const year=String(mk||U.monthKey()).slice(0,4),ref=RW_HOLIDAYS[year],p=plan();
 const dates=ref?ref.map(([date,name])=>({date:year+'-'+date,name,source:'reference'})):[];
 (S.db().holidays||[]).forEach(h=>{if(!h||typeof h.date!=='string'||h.date.slice(0,4)!==year)return;const existing=dates.find(x=>x.date===h.date);if(existing){existing.local=true;if(h.name&&h.name!==existing.name)existing.localName=h.name;}else dates.push({date:h.date,name:h.name||'Public holiday',source:'local',local:true});});
 const chosen=dates.filter(x=>x.date.slice(0,7)===(mk||U.monthKey())).sort((a,b)=>a.date.localeCompare(b.date));
 const rows=chosen.map(h=>{const index=p?p.dates.indexOf(h.date):-1;const shifts=index>=0?p.staff.filter(st=>['D','N','DN'].includes((st.codes||[])[index])).map(st=>U.esc(st.name)+' ('+U.esc(st.codes[index])+')'):[];
  return '<tr><td>'+U.esc(U.fmtDate(h.date))+'</td><td>'+U.esc(h.name)+(h.localName?' · local: '+U.esc(h.localName):'')+' <span class="xs faint">'+(h.source==='local'?'locally entered':(/tentative/.test(h.name)||year==='2027'&&/observed/.test(h.name))?'verify official notice':'reference')+'</span></td><td>'+(p?(index<0?'Date not in this plan':shifts.length?shifts.join(' · '):'No D, N or DN shift recorded'):'No working plan on this browser')+'</td></tr>';}).join('');
 return '<section class="card pad" data-holiday-review style="margin-bottom:14px"><h2>Public holidays · '+U.esc(U.monthLabel(mk||U.monthKey()))+'</h2><p class="hint">Reference dates and shifts already written in this browser’s plan. Read-only: no shifts or holiday settings are changed. Observed days are calculated and must be checked against current official notices. Eid dates are tentative when shown; unannounced Eid dates and one-off holidays are not predicted. Locally entered holidays also appear. <a href="https://www.southafrica.embassy.gov.rw/about-rwanda/holidays-in-rwanda.html" target="_blank" rel="noopener noreferrer">Rwanda holiday rules</a> · <a href="https://rse.rw/public-holidays" target="_blank" rel="noopener noreferrer">2026 reference</a>.</p>'
 +(chosen.length?'<div class="dt-scroll"><table class="dt"><thead><tr><th>Date</th><th>Holiday</th><th>Planned work (D / N / DN)</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="hint">'+(ref?'No reference or locally entered holiday in this month.':'No reference calendar is available for this year; locally entered holidays still appear.')+'</p>')+'</section>';
}
function coverageReview(){
 const p=plan(); if(!p) return '';
 const cov=coverage(p), dates=(p.dates||[]), short=dates.filter(d=>cov[d].day<required(d).day), night=dates.filter(d=>cov[d].night<required(d).night);
 const previousMonths=S.planMonths().filter(m=>m<monthKeyOf()).slice(-6); const previous=previousMonths[previousMonths.length-1];
 const stats=(q,month)=>{const c=coverage(q), ds=(q.dates||[]).filter(d=>d.slice(0,7)===month), ordinary=ds.filter(d=>!isRest(d));
   return {days:ds.length,ordinary:ordinary.length,short:ordinary.filter(d=>c[d].day<required(d).day).length,two:ordinary.filter(d=>c[d].day===2).length,avg:ordinary.length?ordinary.reduce((a,d)=>a+c[d].day,0)/ordinary.length:null};};
 const now=stats(p,monthKeyOf()), old=previous?stats(S.planForMonth(previous),previous):null;
 const summary=(x)=>x.ordinary?x.ordinary+' ordinary weekdays · average '+x.avg.toFixed(1)+' day staff · '+x.short+' below the day threshold · '+x.two+' with exactly 2': 'no ordinary weekdays recorded';
 const details=short.length?'<ul>'+short.map(d=>'<li>'+U.esc(U.fmtDate(d))+' — '+cov[d].day+' of '+required(d).day+' day staff'+(displayHoliday(d)?' · '+U.esc(displayHoliday(d).name):U.dow(d)>=5?' · weekend':'')+'</li>').join('')+'</ul>':'<p class="small">No day-duty shortages in the dates covered by this plan.</p>';
 return '<section class="card pad" data-coverage-review style="margin-bottom:14px"><h2>Day coverage and comparison</h2><p class="hint">Ordinary weekdays: normally at least 4 day staff, including the manager when rostered. If exactly two unique active staff are scheduled for training, a weekday counts as under-covered only with 2 or fewer staff remaining on day duty (3 meets the adjusted threshold). Weekends and public holidays: at least 1. D and DN count; UO is unattended off and does not count; approved leave and training attendees are excluded. Blank cells are not counted. Holiday reference dates, including tentative dates, should be verified.</p>'
 +'<details open><summary><b>'+short.length+' day'+(short.length===1?'':'s')+' under-covered — show dates</b></summary>'+details+'</details>'
 +'<p class="small">Night coverage is checked separately: '+night.length+' date'+(night.length===1?'':'s')+' below the existing night requirement'+(night.length?' ('+night.map(d=>U.esc(U.fmtDateShort(d))).join(', ')+')':'')+'.</p>'
 +'<div class="small" data-coverage-comparison><b>Evolution · calendar months only</b><br>'+U.esc(U.monthLabel(monthKeyOf()))+': '+summary(now)+' ('+now.days+' plan dates)'
 +(old?previousMonths.slice().reverse().map(m=>{const x=stats(S.planForMonth(m),m);return '<br>'+U.esc(U.monthLabel(m))+': '+summary(x)+' ('+x.days+' plan dates)';}).join('')+(now.avg!==null&&old.avg!==null?'<br>Average change versus '+U.esc(U.monthLabel(previous))+': '+((now.avg-old.avg)>=0?'+':'')+(now.avg-old.avg).toFixed(1)+' day staff per ordinary weekday.':''):'<br>No earlier stored working plan available for comparison.')
 +'<div class="hint">Up to six earlier stored plans are shown; missing months are not estimated. Only dates present in each stored plan are included; partial plans and blanks can affect the comparison. Overlapping days outside each calendar month are excluded. The same current rules are applied retrospectively, not historical staffing requirements.</div></div></section>';
}
/* Suggestions rotate through actual past 2C assignments and earlier suggestions.
   Only D is convertible: replacing DN would silently remove night cover, and UO
   is an unattended off day. No data are changed until reviewed. */
function secondCallPerson(row){ return S.staffById(row.id)||S.staffByName(row.name)||row; }
function secondCallKey(row){ const st=secondCallPerson(row);return st.id?'id:'+st.id:'name:'+String(st.name||'').trim().toLowerCase(); }
function secondCallExcluded(row){ const st=secondCallPerson(row);return st.id==='s4'||/\baurelie\b/i.test(String(st.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')); }
/* One current primary plan per date: prefer that calendar month's plan; if it
   does not cover the date, use the latest earlier plan carrying it. This captures
   cross-month spillovers without double-counting or resurrecting overridden days. */
function secondCallHistory(before){
 const plans=S.db().workingPlans||{},byDate={};
 Object.keys(plans).sort().forEach(m=>{
  const p=plans[m]&&plans[m].primary;if(!p)return;
  (p.dates||[]).forEach((date,di)=>{
   if(!date||date>=before||m>date.slice(0,7))return;
   const prev=byDate[date],own=m===date.slice(0,7);
   if(!prev||own||(!prev.own&&m>prev.month))byDate[date]={p,di,month:m,own};
  });
 });
 const events=[];Object.keys(byDate).sort().forEach(date=>{
  const x=byDate[date],seen=new Set();
  (x.p.staff||[]).forEach(row=>{
   if((row.codes||[])[x.di]!=='2C')return;
   const key=secondCallKey(row);if(seen.has(key))return;seen.add(key);
   events.push({date,key,name:(secondCallPerson(row).name||row.name),excluded:secondCallExcluded(row)});
  });
 });
 return events;
}
function secondCallSuggestions(p){
 const key=monthKeyOf(),last={},end=U.addDays(key+'-01',32).slice(0,7)+'-01';
 const history=secondCallHistory(end);let nextEvent=0;
 const results=[],cov=coverage(p);
 (p.dates||[]).map((date,di)=>({date,di})).sort((a,b)=>a.date.localeCompare(b.date)).forEach(({date,di})=>{
  while(nextEvent<history.length&&history[nextEvent].date<date){const e=history[nextEvent++];if(!last[e.key]||last[e.key]<e.date)last[e.key]=e.date;}
  if(date.slice(0,7)!==key)return;
  const existing=(p.staff||[]).filter(st=>(st.codes||[])[di]==='2C');
  existing.forEach(st=>{last[secondCallKey(st)]=date;});
  if(date<U.todayISO()||cov[date].day<=5){if(existing.length)results.push({date,existing:existing.map(st=>st.name)});return;}
  const candidates=(p.staff||[]).map((st,si)=>({st,si})).filter(({st})=>{
    if((st.codes||[])[di]!=='D'||S.leaveCodeFor(st.name,date))return false;
    const person=S.staffById(st.id)||S.staffByName(st.name);
    if(!person||person.status!=='active'||secondCallExcluded(st))return false;
    return !(S.db().trainings||[]).some(t=>!t.deleted&&!/^(cancelled|canceled|postponed)$/i.test(t.status||'')&&t.start&&date>=t.start&&date<=String(t.end||t.start)&&person&&(t.attendees||[]).includes(person.id));
  });
  candidates.sort((a,b)=>String(last[secondCallKey(a.st)]||'').localeCompare(String(last[secondCallKey(b.st)]||''))||String(a.st.name).localeCompare(String(b.st.name)));
  if(!candidates.length){results.push({date,unavailable:true});return;}
  const pick=candidates[0];last[secondCallKey(pick.st)]=date;
  results.push({date,si:pick.si,name:pick.st.name,count:cov[date].day});
 });
 return results;
}
function secondCallCard(){
 const p=plan();
 const items=p?secondCallSuggestions(p):[],month=monthKeyOf(),end=U.addDays(month+'-01',32).slice(0,7)+'-01';
 const history=secondCallHistory(end);
 const active=S.activeStaff().filter(st=>!secondCallExcluded(st));
 const rows=active.map(st=>{const turns=history.filter(e=>e.key===secondCallKey(st));return '<li>'+U.esc(st.name)+' · '+turns.length+' recorded'+(turns.length?' · '+turns.map(e=>U.esc(U.fmtDate(e.date))).join(', '):' · none in available plans')+'</li>';}).join('');
 const excluded=history.filter(e=>e.excluded);
 return '<section class="card pad" data-second-call style="margin-bottom:14px"><h2>Second call · 2C</h2><p class="hint">At home but close to the hospital, available as backup; not counted as day staff. Suggestions appear on dates with more than five day staff, including the manager. A D shift is suggested; DN and unattended off (UO) are protected. Everyone including the manager is eligible except Aurelie. The rotation gives priority to the eligible person whose last recorded or earlier proposed 2C is oldest; people with none on file come first. Review each suggestion before saving; you can choose another person in the shift editor. The plan is never changed automatically.</p>'
 +(items.length?'<ul>'+items.map(x=>'<li>'+U.esc(U.fmtDate(x.date))+' · '+(x.existing?'2C assigned: '+x.existing.map(U.esc).join(', '):x.unavailable?'No eligible D shift to suggest':U.esc(x.name)+' suggested · '+x.count+' day staff → '+(x.count-1)+' on site <button class="btn xs" data-second-call-review="'+x.si+'" data-date="'+x.date+'">Review 2C</button>')+'</li>').join('')+'</ul>':'<p class="small">No eligible dates or recorded second calls in this month.</p>')
 +'<details data-second-call-history><summary>2C history and rotation · show staff and dates</summary><ul>'+rows+'</ul>'+(excluded.length?'<p class="hint">Existing excluded assignments retained for review: '+excluded.map(e=>U.esc(e.name)+' · '+U.esc(U.fmtDate(e.date))).join(', ')+'</p>':'')+'<p class="hint">Recorded 2C in current primary plans through this month, including future planned 2C. Suggestions are not saved history until confirmed; unconfirmed past suggestions are not projected. Overlapping dates use the calendar-month plan where present, otherwise the latest earlier covering plan.</p></details>'
 +'<p class="hint">Suggestions cover this calendar month only; dates carried into the next plan are reviewed there. History is limited to plans available on this device. Holidays, leave and training should be verified.</p></section>';
}
async function reviewSecondCall(si,date){
 if(!LS.auth.guard('edit'))return;
 const month=monthKeyOf(),p=plan(),suggestion=p&&secondCallSuggestions(p).find(x=>x.date===date&&x.si===si),di=p?(p.dates||[]).indexOf(date):-1;
 if(!suggestion||di<0)return UI.toast('The plan changed; review the refreshed suggestion.',{type:'warn'});
 const name=suggestion.name,count=suggestion.count;
 const ok=await UI.confirm({title:'Set second call?',body:'<p>'+U.esc(name)+' · '+U.esc(U.fmtDate(date))+'</p><p>Change D to 2C: the person will be at home near the hospital. Day staff on site: '+count+' → '+(count-1)+'. Check service allocations and coverage.</p>',confirm:'Set 2C'});
 if(!ok)return;
 const current=plan(),next=current&&monthKeyOf()===month&&secondCallSuggestions(current).find(x=>x.date===date&&x.si===si&&x.name===name&&x.count===count);
 if(!next||current.dates[di]!==date)return UI.toast('The plan, leave or suggestion changed; review again. Nothing was changed.',{type:'warn'});
 S.commit(d=>{const pl=d.workingPlans[month].primary;pl.staff[si].codes[di]='2C';pl.meta=pl.meta||{};pl.meta.draft=true;pl.meta.edited=U.nowISO();},{action:'roster.second_call',entity:'workingPlans',entityId:month,detail:name+' · '+date+' D → 2C (second call)'});
 paint();UI.toast('Second call saved · review any existing service assignments',{type:'ok'});
}
function legend(){
  return '<div class="row wrap gap-sm" style="margin-bottom:10px"><span class="shift-code D">D</span><span class="xs faint">Day 08:00–17:00</span><span class="shift-code N">N</span><span class="xs faint">Night 17:00–08:00 next day</span><span class="shift-code DN">DN</span><span class="xs faint">Day + night</span><span class="shift-code AL">AL</span><span class="xs faint">Annual leave</span><span class="shift-code TR">TR</span><span class="xs faint">Training</span><span class="shift-code OFF">OFF</span><span class="xs faint">At home</span><span class="shift-code 2C">2C</span><span class="xs faint">Second call · at home nearby</span><span class="missing-night-key"><i aria-hidden="true"></i>No night cover · blood red</span><span style="margin-left:auto" class="xs faint">Holiday columns are rose · weekend columns are neutral · drag a shift or click to edit</span></div>';
}
function gridWeeks(dates){
  return Array.from(new Set((dates||[]).map(iso=>S.weekStart(iso)))).sort();
}
/* These controls are read-only projections over the saved plan. They never call
   generation, allocation, persistence or schedule-edit code. */
function gridProjectionData(p,cov){
  const allDates=(p.dates||[]).map((iso,di)=>({iso,di})), allRows=rowOrder(p);
  const months=Array.from(new Set(allDates.map(x=>x.iso.slice(0,7)))), weeks=gridWeeks(p.dates||[]);
  let dates=allDates, rows=allRows, detail='Complete saved plan';
  if(gridProjection==='month'){
    if(!months.includes(projectionMonth)) projectionMonth=months.includes(monthKeyOf())?monthKeyOf():months[0];
    dates=allDates.filter(x=>x.iso.slice(0,7)===projectionMonth);
    detail=U.monthLabel(projectionMonth)+' · '+dates.length+' saved dates';
  }else if(gridProjection==='week'){
    if(!weeks.includes(projectionWeek)) projectionWeek=weeks.find(w=>U.todayISO()>=w&&U.todayISO()<=U.addDays(w,6))||weeks[0];
    dates=allDates.filter(x=>x.iso>=projectionWeek&&x.iso<=U.addDays(projectionWeek,6));
    detail='Week of '+U.fmtDate(projectionWeek)+' · '+dates.length+' plan dates';
  }else if(gridProjection==='day'){
    if(!p.dates.includes(projectionDate)) projectionDate=p.dates.includes(U.todayISO())?U.todayISO():p.dates[0];
    dates=allDates.filter(x=>x.iso===projectionDate);
    detail=projectionDate?U.fmtDate(projectionDate)+' · one saved date':'No date available';
  }else if(gridProjection==='coverage'){
    dates=allDates.filter(x=>{const c=cov[x.iso],r=required(x.iso);return c&&(c.day<r.day||c.night<r.night);});
    detail=dates.length?dates.length+' dates below an existing coverage requirement':'No dates below the current coverage checks';
  }else if(gridProjection==='mine'){
    const staffId=LS.auth&&LS.auth.user&&LS.auth.user.staffId;
    rows=staffId?allRows.filter(({s})=>{
      /* Older saved plans may omit row IDs. In that case, resolve only an exact
         registered staff-name link; never use an account display name as identity. */
      const rowStaffId=s.id!=null?s.id:(S.staffByName(s.name)||{}).id;
      return rowStaffId!=null&&String(rowStaffId)===String(staffId);
    }):[];
    detail=rows.length?'Matched linked staff record · '+rows[0].s.name
      :staffId?'No saved row matches this account’s linked staff record'
        :'This account has no linked staff record; no name-based match is made';
  }else if(gridProjection==='staff'){
    if(!allRows.some(x=>String(x.si)===String(projectionStaff))) projectionStaff=allRows.length?String(allRows[0].si):'';
    rows=allRows.filter(x=>String(x.si)===String(projectionStaff));
    detail=rows.length?'Staff schedule · '+rows[0].s.name:'No staff row is available';
  }else{
    gridProjection='full';
    detail=p.dates.length+' saved dates · '+allRows.length+' staff rows';
  }
  return {allDates,allRows,dates,rows,months,weeks,detail};
}
function gridProjectionControls(p,d){
  const monthOptions=d.months.map(key=>'<option value="'+U.esc(key)+'" '+(key===projectionMonth?'selected':'')+'>'+U.esc(U.monthLabel(key))+'</option>').join('');
  const weekOptions=d.weeks.map(start=>'<option value="'+U.esc(start)+'" '+(start===projectionWeek?'selected':'')+'>'+U.esc(U.fmtDate(start)+' – '+U.fmtDate(U.addDays(start,6)))+'</option>').join('');
  const dayOptions=d.allDates.map(x=>'<option value="'+U.esc(x.iso)+'" '+(x.iso===projectionDate?'selected':'')+'>'+U.esc(U.fmtDate(x.iso)+' · '+U.DOWL[U.dow(x.iso)])+'</option>').join('');
  const staffOptions=d.allRows.map(x=>'<option value="'+x.si+'" '+(String(x.si)===String(projectionStaff)?'selected':'')+'>'+U.esc(x.s.name)+'</option>').join('');
  const modes=[['full','Full plan'],['month','Month view'],['week','Week view'],['day','Day view'],['mine','My shifts'],['coverage','Coverage exceptions'],['staff','Staff-specific schedule']];
  const modeOptions=modes.map(([key,label])=>'<option value="'+key+'" '+(gridProjection===key?'selected':'')+'>'+label+'</option>').join('');
  const selector=gridProjection==='month'?'<label class="plan-projection-field"><span>Calendar month</span><select class="select" id="gridProjectionMonth" aria-label="Choose calendar month">'+monthOptions+'</select></label>'
    :gridProjection==='week'?'<label class="plan-projection-field"><span>Week range</span><select class="select" id="gridProjectionWeek" aria-label="Choose week">'+weekOptions+'</select></label>'
    :gridProjection==='day'?'<label class="plan-projection-field"><span>Schedule date</span><select class="select" id="gridProjectionDate" aria-label="Choose schedule date">'+dayOptions+'</select></label>'
    :gridProjection==='staff'?'<label class="plan-projection-field"><span>Staff member</span><select class="select" id="gridProjectionStaff" aria-label="Choose staff member">'+staffOptions+'</select></label>':'';
  return '<div class="plan-projection-toolbar"><label class="plan-projection-field"><span>Schedule view</span><select class="select" id="gridProjection" aria-label="Schedule presentation view">'+modeOptions+'</select></label>'
    +selector+'<span class="plan-projection-note" role="status">'+U.esc(d.detail)+' · Presentation only. Cell edits remain subject to existing permissions and validation; confirmed changes save locally, and sync status remains in the shell.</span></div>';
}
function planTrainingNotice(p){
  const dates=(p&&p.dates||[]).filter(Boolean).slice().sort();if(!dates.length)return '';
  const first=dates[0],last=dates[dates.length-1],through=U.addDays(last,14),items=[];
  (S.db().trainings||[]).forEach(t=>{
    if(!t||t.deleted||!t.start||!['scheduled','planned'].includes(S.trainingEffectiveStatus(t)))return;
    const start=String(t.start).slice(0,10),end=String(t.end||t.start).slice(0,10),overlaps=start<=last&&end>=first,nearAfter=start>last&&start<=through;
    if(!overlaps&&!nearAfter)return;
    const names=[...new Set((t.attendees||[]).map(id=>S.staffById(id)).filter(Boolean).map(st=>st.name).filter(Boolean))];
    if(names.length)items.push({start,end,names,overlaps});
  });
  if(!items.length)return '';
  return '<div class="plan-training-note" role="note" data-plan-training-note><b>Scheduled training</b><div class="plan-training-items">'+items.map(item=>{
    const range=U.fmtDate(item.start)+(item.end!==item.start?' – '+U.fmtDate(item.end):'');
    const targetMonth=item.start.slice(0,7),target=S.db().workingPlans[targetMonth],open=!item.overlaps&&targetMonth!==monthKeyOf()&&target&&target.primary
      ?'<button class="btn xs" type="button" data-open-month="'+U.esc(targetMonth)+'">'+UI.ic('calendar-days',12)+'Open '+U.esc(U.monthLabel(targetMonth))+' plan</button>':'';
    return '<div class="plan-training-item"><span><b>'+U.esc(item.names.join(', '))+'</b> · '+U.esc(range)+'. '+(item.overlaps
      ?'Gold TR markers flag training attendance alongside each saved shift code; published duties remain unchanged.'
      :'This session begins just after this plan ends. Open the next plan to see its TR markers; published duties remain unchanged.')+'</span>'+open+'</div>';
  }).join('')+'</div></div>';
}
function gridView(){
  const p=plan();
  if(!p) return '<div class="card pad">'+UI.empty({art:'calendar',title:'No working plan for '+U.monthLabel(mk),
    body:'This month has never been generated or imported, and the console will not invent one — the plan in force is register data. Create a draft from staff patterns and approved leave, or add shifts cell by cell.',
    action:'<div class="row gap-sm" style="justify-content:center;flex-wrap:wrap"><button class="btn primary" data-empty-generate>'+UI.ic('sparkles',15)+' Generate draft</button><button class="btn" data-empty-blank>'+UI.ic('square-pen',15)+' Start a blank month</button></div>'
      +(S.planMonths().filter(k=>k!==mk).length?'<div class="row wrap gap-sm" style="justify-content:center;margin-top:14px"><span class="xs faint">Stored plans:</span>'+S.planMonths().filter(k=>k!==mk).map(k=>'<button class="btn xs" data-open-month="'+k+'">'+U.ic('calendar-days',12)+U.esc(U.monthLabel(k))+'</button>').join('')+'</div>':'')})+'</div>'+secondCallCard();
  const cov=coverage(p), projected=gridProjectionData(p,cov), dates=projected.dates, rows=projected.rows;
  const monthBands=[];
  dates.forEach(x=>{const key=x.iso.slice(0,7),last=monthBands[monthBands.length-1];if(last&&last.key===key)last.count++;else monthBands.push({key,count:1});});
  const monthHead='<tr class="cal-month-row"><th class="staff-cell">Planning period</th>'+monthBands.map(g=>'<th colspan="'+g.count+'" class="cal-month-heading '+(gridProjection==='month'&&g.key===projectionMonth?'selected-month':'')+'">'+U.esc(U.monthLabel(g.key))+'</th>').join('')+'</tr>';
  const dateHead=dates.map((item,i)=>{
    const iso=item.iso,dow=U.dow(iso),today=iso===U.todayISO(),hol=displayHoliday(iso),boundary=i===0||iso.slice(0,7)!==dates[i-1].iso.slice(0,7),selected=gridProjection==='day'&&iso===projectionDate,missingNight=cov[iso].night===0;
    const cls=['cal-date-heading',dow>=5||hol?'wkend':'',hol?'holiday':'',today?'today':'',boundary?'month-boundary':'',selected?'selected-day':'',missingNight?'missing-night':''].filter(Boolean).join(' ');
    const label=[U.DOWL[dow],U.fmtDate(iso),dow>=5?'weekend':'',hol?('public holiday · '+hol.name):'',missingNight?'NO NIGHT COVER · no night-duty staff assigned':'',today?'today':'',selected?'selected date':''].filter(Boolean).join(', ');
    return '<th scope="col" data-plan-day="'+item.di+'" data-date="'+U.esc(iso)+'" class="'+cls+'" '+(missingNight?'data-missing-night="true" ':'')+(hol?'data-tip="'+U.esc(hol.name)+'"':'')+(today?' aria-current="date"':'')+' aria-label="'+U.esc(label)+'" title="'+U.esc(label)+'"><span class="cal-day-name">'+U.DOW1[dow]+'</span><span class="cal-day-number">'+U.parseISO(iso).getDate()+'</span>'+(missingNight?'<span class="missing-night-flag" aria-hidden="true">NO NIGHT</span>':'')+'</th>';
  }).join('');
  const columns='<colgroup><col class="cal-staff-col">'+dates.map(()=>'<col class="cal-day-col">').join('')+'</colgroup>';
  const head='<thead>'+monthHead+'<tr class="cal-date-row"><th class="staff-cell">Staff / day</th>'+dateHead+'</tr></thead>';
  const emptyMessage=!dates.length?'No dates match this presentation view.'
    :gridProjection==='mine'?"No saved row matches this account’s linked staff record. This view does not match by display name."
      :gridProjection==='staff'?'No staff row is available in this plan.':'No staff rows are available in this plan.';
  const body=dates.length&&rows.length?rows.map(({s,si},ri)=>{
    const st=(s.id!=null&&S.staffById(s.id))||S.staffByName(s.name)||{},selectedRow=(gridProjection==='staff'||gridProjection==='mine')?' selected-staff':'';
    return '<tr data-plan-row="'+ri+'" class="'+selectedRow.trim()+'"><td class="staff-cell"><div class="nm pn-wrap" title="'+U.esc(s.name)+'">'+U.nameHTML(s.name)+'</div><div class="rl">'+U.esc(st.role||'')+'</div>'+reqBadge(s.name)+'</td>'
     +dates.map(({iso,di})=>{
        const c=s.codes[di]||'',dow=U.dow(iso),today=iso===U.todayISO(),hol=displayHoliday(iso),boundary=iso.slice(0,7)!==p.dates[Math.max(0,di-1)].slice(0,7),selected=gridProjection==='day'&&iso===projectionDate,missingNight=cov[iso].night===0;
        const lv=S.leaveCodeFor(s.name,iso),show=lv&&!(S.isLeaveCode(c)||c==='TR')?lv:c;
        const training=!lv?S.trainingFor(s.name,iso):null,trainingMarker=!!training&&show!=='TR';
        const shift=CODES.find(x=>x[0]===show),meaning=shift?shift[1]:(show?'Shift '+show:'No shift assigned');
        const trainingText=training?'Scheduled training'+(training.title?' · '+training.title:'')+'; saved plan code '+(c||'blank')+' remains unchanged':'';
        const context=[s.name,U.fmtDate(iso),show||'Blank',meaning,lv?'Leave register overlay; stored plan code is unchanged':'',trainingText,hol?'Public holiday · '+hol.name:'',dow>=5?'Weekend':'',missingNight?'NO NIGHT COVER · no night-duty staff assigned':'',today?'Today':'',selected?'Selected date':''].filter(Boolean).join(' · ');
        const tip=training?trainingText:lv?'Leave register overlay — stored plan unchanged':c==='BE'?'Before employment — joined later this month':missingNight?'NO NIGHT COVER · assign N or DN to provide night duty':'';
        const cls=['day',dow>=5?'wkend':'',today?'today':'',hol?'holiday':'',boundary?'month-boundary':'',selected?'selected-day':'',missingNight?'missing-night':'',c==='OFF'?'off':'',c==='UO'?'uo':'',c==='BE'?'be':'',training?'training-overlay':''].filter(Boolean).join(' ');
        const tabIndex=ri===0&&dates.length&&di===dates[0].di?0:-1;
        return '<td class="'+cls+'" tabindex="'+tabIndex+'" aria-label="'+U.esc(context)+'" title="'+U.esc(context)+'" data-cell="'+si+'-'+di+'" data-si="'+si+'" data-di="'+di+'" data-date="'+U.esc(iso)+'" '+(missingNight?'data-missing-night="true" ':'')+(training?'data-training-overlay="true" ':'')+(c?'draggable="true"':'')+(tip?' data-tip="'+U.esc(tip)+'"':'')+'><span class="shift-code '+U.esc(show)+'" style="pointer-events:none'+(lv?'':';')+'">'+U.esc(show||'·')+'</span>'
          +(trainingMarker?'<span class="plan-training-marker" aria-hidden="true">TR</span>':'')
          +(lv?'<i style="position:absolute;inset:2px;border:1px dashed var(--gold);border-radius:4px;pointer-events:none"></i>':'')+'</td>';
     }).join('')+'</tr>';
  }).join(''):'<tr class="plan-grid-empty"><td colspan="'+Math.max(1,dates.length+1)+'">'+U.esc(emptyMessage)+'</td></tr>';
  const footer='<tfoot><tr class="cov-footer"><td class="staff-cell" style="background:var(--surface-inset);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-faint)">Day cover</td>'
   +dates.map(({iso})=>{ const c=cov[iso], r=required(iso); return '<td class="'+(c.day<r.day?'low':'')+'" data-date="'+U.esc(iso)+'" data-tip="'+c.day+' of '+r.day+' required">'+c.day+'</td>'; }).join('')+'</tr>'
   +'<tr class="cov-footer"><td class="staff-cell" style="background:var(--surface-inset);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-faint)">Night cover</td>'
   +dates.map(({iso})=>{ const c=cov[iso], r=required(iso),missingNight=c.night===0; return '<td class="'+(c.night<r.night?'low ':'')+(missingNight?'missing-night':'')+'" '+(missingNight?'data-missing-night="true" ':'')+'data-date="'+U.esc(iso)+'" data-tip="'+(missingNight?'NO NIGHT COVER · ':'')+c.night+' of '+r.night+' required">'+c.night+'</td>'; }).join('')+'</tr></tfoot>';
  const under=p.dates.filter(iso=>cov[iso].day<required(iso).day);
  /* Keep every saved date in the grid. Wide screens share the available width;
     narrow screens use fixed-width day columns inside the labeled horizontal
     scroller so the cells stay readable and the staff column can remain pinned. */
  const covCell=(iso)=>{
    const c=cov[iso], r=required(iso), dow=U.dow(iso), we=isRest(iso);
    const shortD=c.day<r.day, shortN=c.night<r.night,missingNight=c.night===0;
    return '<div class="cov-cell'+(we?' wkend':'')+(displayHoliday(iso)?' holiday':'')+(shortD?' low':'')+(missingNight?' missing-night':'')+'" '+(missingNight?'data-missing-night="true" ':'')+'data-tip="'+U.esc(iso)+' · day '+c.day+' of '+r.day+' · night '+c.night+' of '+r.night+(missingNight?' · NO NIGHT COVER':'')+'">'
      +'<span class="cd">'+U.parseISO(iso).getDate()+'<em>'+U.DOW1[dow]+'</em></span>'
      +'<span class="cn"><b class="'+(shortD?'crit':'ok')+'">'+c.day+'</b><i>/</i><b class="'+(shortN?'crit':'ok')+'">'+c.night+'</b></span>'
      +'</div>';
  };
  const rangeNote=dates.length?U.fmtDate(dates[0].iso)+' – '+U.fmtDate(dates[dates.length-1].iso):'No dates in this view';
  return '<details class="roster-legend"><summary>Shift key</summary>'+legend()+'</details>'
   +gridProjectionControls(p,projected)
   +planTrainingNotice(p)
   +'<div class="card table-card plan-fit"><div class="plan-scroll-hint" role="note"><span>'+U.esc(rangeNote)+'</span><span>Swipe or scroll sideways · readable day widths · staff names stay pinned</span></div>'
   +'<div class="dt-scroll" role="region" tabindex="0" aria-label="Working plan shift grid, '+U.esc(rangeNote)+'. Use arrow keys to move between cells; swipe or scroll horizontally to see all dates, with staff names pinned."><table class="cal">'+columns+head+'<tbody>'+body+'</tbody>'+footer+'</table></div>'
   +'<div class="card-foot"><span>'+(p.meta&&p.meta.official?'Official published plan — edits are audited':p.meta&&p.meta.transcribed?'Transcribed record of the paper plan — not published':p.meta&&p.meta.generated?'Draft generated from staff patterns':'Edited plan')+' · '+p.dates.length+' scheduled dates'
     +(p.meta&&p.meta.carriedFrom?' · takes over from '+U.fmtDateShort(p.meta.carriedFrom)+' (previous month)':'')
     +' · '+(p.meta&&p.meta.label?U.esc(p.meta.label):'')+(gridProjection!=='full'?' · Table is a filtered preview; coverage and balance below summarize the complete saved plan':'')+'</span><span class="pill '+(under.length?'amber':'teal')+'">'+(under.length?under.length+' days under-covered (day duty)':'Day coverage complete')+'</span></div></div>'
   +'<div class="plan-pair">'
     +UI.card({title:'Coverage',sub:'Complete saved plan · '+p.dates.length+' dates · existing requirements',icon:'gauge',body:function(){
        return '<div class="cov-grid">'+p.dates.map(covCell).join('')+'</div>'
          +'<div class="hint" style="margin-top:10px">Each tile: date · weekday, then day and night staff against their existing requirements. Red marks a day-duty shortage; night shortfalls are shown separately. Selecting a date tile does not change assignments.</div>';
      }()})
     +UI.card({title:'Balance',sub:'Complete saved plan · night · weekend · holiday load, name by name',icon:'scale',body:balanceBody(p)})
   +'</div>'
   +compOffCard(p)+historyCard();
}
/* The balance card under the grid: what each name carries this month, drawn as
   two small bars and a count. An even spread is the rule; a difference is a
   decision the manager can see and defend. */
function balanceBody(p){
  const f=fairness(p), names=Object.keys(f);
  if(!names.length) return '<div class="hint">No rows to weigh yet.</div>';
  const maxN=Math.max.apply(null,names.map(n=>f[n].nights).concat([1]));
  const maxW=Math.max.apply(null,names.map(n=>f[n].weekends).concat([1]));
  return '<div class="bal"><div class="bal-head"><span></span><span>Nights</span><span>Weekend</span><span>Holiday</span></div>'
   +names.map(n=>'<div class="bal-row">'
      +'<span class="bl" title="'+U.esc(n)+'">'+U.nameHTML(n)+'</span>'
      +'<span class="bb" data-tip="'+f[n].nights+' nights"><i style="width:'+Math.round(f[n].nights/maxN*100)+'%"></i></span><b>'+f[n].nights+'</b>'
      +'<span class="bb wk" data-tip="'+f[n].weekends+' weekend days"><i style="width:'+Math.round(f[n].weekends/maxW*100)+'%"></i></span><b>'+f[n].weekends+'</b>'
      +'<span class="bv">'+f[n].holidays+'</span>'
    +'</div>').join('')
   +'</div><div class="hint" style="margin-top:8px">A night counts once a day-and-night is worked; the weekend column counts Saturday and Sunday shifts.</div>';
}

function fairnessView(){
  const p=plan(); if(!p) return '<div class="card pad">'+UI.empty({art:'calendar',title:'No plan to analyse',body:'Fairness is computed from a stored working plan. Create or import '+U.monthLabel(mk)+' first.',action:'<button class="btn primary" data-empty-generate>Generate draft</button>'})+'</div>';
  const f=fairness(p);
  const names=Object.keys(f);
  const maxN=Math.max.apply(null,names.map(n=>f[n].nights).concat([1]));
  return '<div class="grid-12"><div class="c7">'+UI.card({title:'Fairness ledger',sub:'Distribution this month · a controlled, auditable record',icon:'scale',body:
    '<div class="dt-scroll" style="max-height:none"><table class="dt"><thead><tr><th>Staff</th><th>Nights</th><th>Weekend days</th><th>Holidays</th><th>Worked</th><th>Leave</th></tr></thead><tbody>'
    +names.map(n=>'<tr><td><div class="row gap-sm">'+U.avatar(n,'sm')+'<span class="small">'+U.esc(n)+'</span></div></td>'
      +'<td><div class="row gap-sm"><span class="mono xs" style="width:20px">'+f[n].nights+'</span><div style="width:60px">'+UI.meter(f[n].nights/maxN*100,'teal')+'</div></div></td>'
      +'<td class="num">'+f[n].weekends+'</td><td class="num">'+f[n].holidays+'</td><td class="num">'+f[n].days+'</td><td class="num">'+f[n].leave+'</td></tr>').join('')
    +'</tbody></table></div><div class="card-foot"><span>Even distribution is monitored; deviations require a documented reason.</span></div>'})+'</div>'
   +'<div class="c5"><div class="col" style="gap:14px">'+UI.card({title:'Night load',sub:'Sessions per staff member',icon:'moon',body:'<div id="fairNights"></div>'})
     +UI.card({title:'Weekend burden',sub:'Saturday + Sunday worked',icon:'calendar-days',body:'<div id="fairWeekend"></div>'})+'</div></div></div>';
}
function swapsView(){
  const db=S.db();
  db.swaps=db.swaps||[];
  return '<div class="grid-12"><div class="c7">'+UI.card({title:'Shift swap requests',sub:'Manager approval · full audit trail',icon:'arrow-right-left',
    tools:'<button class="btn sm" data-new-swap>'+UI.ic('plus',13)+'Request swap</button>',
    body:db.swaps.length?db.swaps.map(sw=>'<div class="list-row"><div class="lr-main"><div class="lr-title">'+U.esc(sw.from)+' ↔ '+U.esc(sw.to)+'</div><div class="lr-sub">'+U.fmtDate(sw.date)+' · requested by '+U.esc(sw.by)+' · '+U.relTime(sw.at)+'</div></div>'
      +(sw.status==='Approved'?'<span class="pill teal">approved</span>':sw.status==='Declined'?'<span class="pill rose">declined</span>':'<div class="row gap-sm"><button class="btn xs" data-swap-decline="'+sw.id+'">Decline</button><button class="btn xs primary" data-swap-approve="'+sw.id+'">Approve</button></div>')+'</div>').join('')
      :UI.empty({art:'calendar',title:'No swap requests',body:'Staff can request a swap from any shift cell. Requests become an audited approval item.'}),foot:'<span>Approvals notify both staff and update the live roster.</span>'})+'</div>'
   +'<div class="c5">'+UI.card({title:'Collision rules',sub:'Enforced on every drag',icon:'shield-check',body:'<div style="display:flex;flex-direction:column;gap:9px">'
     +[['No two consecutive nights beyond each staff cap','maxConsecN'],['No solo coverage — minimum staffing per shift','coverWeekdayDay'],['Approved leave blocks assignment','leave register'],['Weekend-only contracts respected','student pattern']].map(([t,s])=>'<div class="row gap-sm"><span class="pill teal">auto</span><div><div class="small">'+t+'</div><div class="xs faint">'+s+'</div></div></div>').join('')
     +'</div>'})+'</div></div>';
}

/* ——— Weekly roster: lab services × days, staff allocation ————— */
function weekStart(){ return wk||S.weekStart(U.todayISO()); }
function weekNavLabel(start){
  const end=U.addDays(start,6);
  return U.fmtDateShort(start)+' – '+U.fmtDateShort(end)+' '+U.parseISO(end).getFullYear();
}
function shiftWeek(delta){
  const d=U.parseISO(weekStart()); wk=U.isoLocal(new Date(d.getFullYear(),d.getMonth(),d.getDate()+7*delta));
  rememberRouteState();
  paint();
}
// Keep historical entries intact, but never roster temperature monitoring as a service.
function isTemperatureTask(name){ return /^temperature\s+monitoring$/i.test(String(name||'').trim()); }
function rosterServices(){ return S.services().filter(sv=>!isTemperatureTask(sv.name)); }
function allocationOf(start){ const w=S.db().unitRosters&&S.db().unitRosters[start]; return (w&&w.assignments)||{}; }

/* ——— what the working plan says about a day ————————————————————————————
   The weekly roster reads the working plan of the day's own month, one day at a
   time. A week that turns the month — the week of 26 October runs into
   1 November — therefore reads both plans instead of taking the whole week from
   whichever month happened to be selected above, and it never takes the plan of
   the selected month for a day that belongs to the next one. */
function holidayAt(iso){ return ((S.db().holidays)||[]).find(h=>h.date===iso)||null; }
/* Saturday, Sunday, and a public holiday: the unit runs as one duty, not seven
   benches. U.dow counts Monday as 0, so Saturday is 5 and Sunday 6. */
function weekendish(iso){ return U.dow(iso)>=5 || !!holidayAt(iso); }
function weekendLabel(iso){ const h=holidayAt(iso); return h?(h.name||'Public holiday'):(U.dow(iso)===5?'Saturday':'Sunday'); }
/* everyone the plan puts on the day, and the one it puts on the night */
function dayDutyOf(iso){
  if(!S.planCovers(iso)) return [];
  return S.onDuty(iso).filter(item=>item.source==='plan'&&(item.kind==='day'||item.kind==='daynight')).map(item=>item.staff.name);
}
function dayOnly(iso){ return S.onDuty(iso).filter(x=>x.kind==='day').map(x=>x.staff.name); }
function nightOf(iso){ return S.onDuty(iso).filter(x=>x.kind==='night'||x.kind==='daynight').map(x=>x.staff.name); }
/* Temperature monitoring is an additional duty, not a bench allocation: it is
   derived from the current plan without rewriting historical roster records. */
function temperatureWeek(dates,alloc){
  const names=iso=>dayDutyOf(iso);
  const isKelvin=n=>/\bkelvin\b/i.test(n);
  const excluded=n=>isKelvin(n)||/\bbeatrice\b/i.test(n);
  const weekdays=dates.slice(0,5);
  const full=weekdays.length===5 ? names(weekdays[0]).filter(n=>!excluded(n)&&weekdays.every(d=>names(d).includes(n))) : [];
  const parasitology=iso=>(alloc[iso]||{}).Parasitology||'';
  const weekly=full.find(n=>weekdays.some(d=>parasitology(d)===n))||full[0]||'';
  const result={};
  dates.forEach(iso=>{
    const available=names(iso);
    if(weekendish(iso)){ result[iso]=available[0]||''; return; }
    if(weekly){ result[iso]=weekly; return; }
    const candidates=available.filter(n=>!excluded(n));
    result[iso]=(candidates.includes(parasitology(iso))?parasitology(iso):candidates[0]) || available.find(isKelvin) || available[0] || '';
  });
  return result;
}
function planMonthsOf(dates){ return U.uniq(dates.map(d=>String(d).slice(0,7))); }
function planMonthLabel(dates){
  const ms=planMonthsOf(dates).filter(m=>S.planForMonth(m));
  if(!ms.length) return 'no working plan for this week';
  return ms.map(m=>U.monthLabel(m)).join(' + ');
}

/* the sheet is authored at 3200 px wide — let it shrink to the card on phones */
function fitSVG(svg){ return svg.replace('<svg ','<svg style="max-width:100%;height:auto;display:block" ',1); }
/* The sheet is a 3200 px drawing with a few thousand nodes. It used to be built
   inside render(), so on a slow phone the module looked dead and the shell's
   watchdog reported "This panel could not render". The card is laid out first and
   the drawing is dropped in on the next frame, with a visible failure that stays
   inside the card instead of taking the panel down. */
let sheetSVG=null, sheetFailed=false;
function sheetView(){
  const p=plan();
  return '<div class="card"><div class="card-head"><div><div class="card-title">'+UI.ic('file-text',14,'ic')+'Official sheet — '+(p?((p.meta&&p.meta.period)||p.label):U.monthLabel(mk))+'</div>'
    +'<div class="card-sub">'+(p?(p.meta&&p.meta.official?'Transcribed from the signed register · edits are audited':p.meta&&p.meta.transcribed?'Record copy of the paper plan — checked against the sheet, not published':'Working draft — publish before circulating'):'No plan stored for this month — the sheet shows the register only')+'</div></div>'
    +'<div class="card-tool row gap-sm"><button class="btn xs" data-sheet-png>'+UI.ic('image',12)+'PNG</button>'
    +'<button class="btn xs" data-sheet-pdf>'+UI.ic('file-text',12)+'PDF</button>'
    +'<button class="btn xs" data-sheet-xlsx>'+UI.ic('table-2',12)+'XLSX</button>'
    +'<button class="btn xs primary" data-sheet-print>'+UI.ic('printer',12)+'Print</button></div></div>'
    +'<div class="card-body" style="padding:10px;background:#fff"><div style="overflow:auto;border:1px solid var(--border);border-radius:8px">'
      +'<div id="sheetHost" style="min-height:220px;display:flex;align-items:center;justify-content:center;color:var(--text-faint);font-size:12px">Drawing the sheet…</div></div></div>'
    +'<div class="card-foot"><span>Same layout is used for PNG, PDF, XLSX and print — one A4 landscape page</span><span class="mono">'+(p?p.dates.length+' days · '+p.staff.length+' staff':'—')+'</span></div></div>';
}
function weekView(){
  const start=weekStart(), dates=S.weekDates(start), svcs=rosterServices(), alloc=allocationOf(start);
  const p=plan();
  const cellStaff=(iso,svc)=>alloc[iso]&&alloc[iso][svc]?alloc[iso][svc]:'';
  const temperature=temperatureWeek(dates,alloc);
  const wRec=(S.db().unitRosters||{})[start]||{};
  const overrides=wRec.overrides||{};
  const orientMap=wRec.orientation||{};
  const ctxOf=iso=>dutyContext(iso);
  const statusOf=(iso,name)=>{ const st=S.staffForWho?S.staffForWho(name,iso):S.staffByName(name); return st?S.shiftState(st,iso):null; };
  const uo=(iso,name)=>S.codeFor(name,iso)==='UO';
  /* the weekend and a public holiday are one duty for the whole unit, so an empty
     bench there is not an empty slot — it is the rule */
  const excess=dates.filter(iso=>needsSecondCallReview(iso));
  const unstaffed=dates.filter(iso=>!weekendish(iso))
    .reduce((a,iso)=>a+svcs.filter(sv=>!cellStaff(iso,sv.name)||S.trainingFor(cellStaff(iso,sv.name),iso)||uo(iso,cellStaff(iso,sv.name))).length,0);
  const conflicts=[], breaches=[];
  /* A Saturday, a Sunday and a public holiday carry one duty, not seven benches.
     Whoever the plan puts on the day works the unit whole, so a bench allocation
     written there is cleared by Auto-allocate and reported until it is. */
  const weekendCells=[];
  dates.forEach(iso=>svcs.forEach(sv=>{
    const n=cellStaff(iso,sv.name); if(!n) return;
    if(weekendish(iso)){ weekendCells.push({iso,svc:sv.name,staff:n}); return; }
    const st=statusOf(iso,n);
    if(st && (st.kind==='off'||st.kind==='secondcall'||st.kind==='training'||st.kind==='leave'||st.kind==='exited')) conflicts.push({iso,svc:sv.name,staff:n,state:st});
    /* a hard block, or the reserve on a busy plan, without a recorded override
       is a rule breach — not a preference */
    const ctx=ctxOf(iso), ov=!!((overrides[iso]||{})[sv.name]);
    if(ctx.nightOnly.some(x=>x.name===n)) breaches.push({iso,svc:sv.name,staff:n,why:n+' is on nights that day — a night is a whole shift, not a day post'});
    let g=gate(ctx.rules[n],sv.name,{alone:ctx.alone,override:ov});
    if(g.ok&&!ov){
      const r=ctx.rules[n];
      if(r&&r.reserve&&!reserveAllowed(r,reserveCount(r,ctx)))
        g={ok:false,why:r.name+' is reserve cover — '+reserveCount(r,ctx)+' other/core staff on duty (limit '+r.reserveMax+'); manager helps at lunch'};
    }
    if(!g.ok) breaches.push({iso,svc:sv.name,staff:n,why:g.why});
    if(sv.name==='Parasitology'&&ctx.planCount>3&&cellStaff(iso,'TB/Molecular')&&cellStaff(iso,'TB/Molecular')!==n) breaches.push({iso,svc:sv.name,staff:n,why:'Parasitology and TB should be covered by one person when more than three staff are on day duty'});
    if(sv.name==='Parasitology'&&ctx.planCount>2&&cellStaff(iso,'Reception')===n) breaches.push({iso,svc:sv.name,staff:n,why:'Reception and Parasitology must be separate when more than two staff are on duty'});
  }));
  const head='<thead><tr><th scope="col" class="staff-cell" style="z-index:4">Service</th>'+dates.map(iso=>{
    const dow=U.dow(iso), today=iso===U.todayISO(), we=weekendish(iso), hol=displayHoliday(iso);
    return '<th scope="col" class="'+(we?'wkend':'')+(hol?' holiday':'')+'" style="'+(today?'color:var(--gold)':'')+'" title="'+U.esc(hol?hol.name:we?weekendLabel(iso)+' — one duty for the whole unit':U.fmtDate(iso))+'">'+U.DOWL[dow]
      +'<div style="font-family:var(--font-mono);font-size:10.5px;color:'+(today?'var(--gold)':'var(--text-muted)')+'">'+U.parseISO(iso).getDate()+'</div>'
      +(we||hol?'<div style="font-size:8.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--gold)">'+U.esc(hol?'holiday':'unit duty')+'</div>':'')+'</th>';
  }).join('')+'</tr></thead>';
  const serviceCell=(iso,sv,serviceIndex)=>{
      const name=cellStaff(iso,sv.name); const st=name?statusOf(iso,name):null;
      const danger=st&&(st.kind==='off'||st.kind==='secondcall'||st.kind==='training'||st.kind==='leave'||st.kind==='exited');
      /* The shift code belongs on the working plan, not repeated in every service
         cell. Here a name is all the roster needs; a conflict is shown by colour. */
      const ov=(overrides[iso]||{})[sv.name];
      const ctx=ctxOf(iso);
      if(weekendish(iso)){
        if(serviceIndex) return '';
        const duty=dayDutyOf(iso);
        const tip=weekendLabel(iso)+' — day duty for all services, from the working plan';
        return '<td class="day wkend unit-duty'+(displayHoliday(iso)?' holiday':'')+'" data-unit-duty="'+iso+'" rowspan="'+svcs.length+'" data-tip="'+U.esc(tip)+'">'
          +(duty.length?duty.map(n=>'<span class="small pn-wrap">'+U.nameHTML(n,{cls:'weekly-name'})+'</span>').join(''):'<span class="xs faint">—</span>')+'</td>';
      }
      let g=name?gate(ctx.rules[name],sv.name,{alone:ctx.alone,override:!!ov}):{ok:true};
      if(g.ok&&name&&!ov){
        const r=ctx.rules[name];
        if(r&&r.reserve&&!reserveAllowed(r,reserveCount(r,ctx)))
          g={ok:false,why:r.name+' is reserve cover — '+reserveCount(r,ctx)+' other/core staff on duty (limit '+r.reserveMax+'); manager helps at lunch'};
      }
      const pairBreach=!!name&&ctx.planCount>2&&((sv.name==='Parasitology'&&cellStaff(iso,'Reception')===name)||(sv.name==='Reception'&&cellStaff(iso,'Parasitology')===name));
      const tbMismatch=!!name&&ctx.planCount>3&&['Parasitology','TB/Molecular'].includes(sv.name)&&cellStaff(iso,'Parasitology')&&cellStaff(iso,'TB/Molecular')&&cellStaff(iso,'Parasitology')!==cellStaff(iso,'TB/Molecular');
      const breach=!!name&&(!g.ok||pairBreach||tbMismatch);
      const tip=danger?st.label+' — not on duty that day':tbMismatch?'Parasitology and TB should be covered by one person':pairBreach?'Reception and Parasitology must be separate when more than two staff are on duty':breach?g.why:'';
      const overrideTip=ov?'Manual '+(ov.kind==='admin-swap'?'staff swap':'assignment')+' override'+(ov.by?' by '+ov.by:'')+(ov.why?' · '+ov.why:ov.rule?' · '+ov.rule:''):'';
      const covers=name?Object.keys(alloc[iso]||{}).filter(b=>alloc[iso][b]===name).length:0;
      const orientation=(orientMap[iso]||{})[name],trainingConflict=!!(st&&st.kind==='training'),uoConflict=!!(name&&uo(iso,name));
      const actionTitle='Edit '+sv.name+' assignment for '+U.fmtDate(iso);
      return '<td class="day '+(U.dow(iso)>=5?'wkend':'')+' '+(displayHoliday(iso)?'holiday':'')+' '+(iso===U.todayISO()?'today':'')+'" role="button" tabindex="0" title="'+U.esc(actionTitle)+'" data-wcell="'+iso+'|'+U.esc(sv.name)+'"'+(tip?' data-tip="'+U.esc(tip)+'"':'')+'>'
        +(name?'<span class="small pn-wrap'+(danger||breach?' warn-name':'')+'" style="display:block;line-height:1.3">'+U.nameHTML(String(name),{cls:'weekly-name'})+'</span>'
          :'<span class="xs faint">—</span>')
        +'<span class="weekly-edit-cue" aria-hidden="true">'+UI.ic('pencil',10)+'</span>'
        +(covers>1?'<span class="xs mono" style="display:block;font-size:8.5px;color:var(--text-faint)">'+covers+' benches</span>':'')
        +(orientation?'<span class="pill blue" style="font-size:8.5px;padding:1px 5px;margin-top:2px">W'+orientation.week+'</span>':'')
        +(trainingConflict?'<span class="pill rose" style="font-size:8.5px;padding:1px 5px;margin-top:2px">Training conflict · not available</span>':'')
        +(uoConflict?'<span class="pill rose" style="font-size:8.5px;padding:1px 5px;margin-top:2px">UO conflict · not available</span>':'')
        +(breach?'<span class="pill rose" style="font-size:8.5px;padding:1px 5px;margin-top:2px">rule</span>':'')
        +(ov?'<span class="pill amber" style="font-size:8.5px;padding:1px 5px;margin-top:2px"'+(overrideTip?' data-tip="'+U.esc(overrideTip)+'"':'')+'>override</span>':'')
        +'</td>';
    };
  const body=svcs.map((sv,serviceIndex)=>'<tr><td class="staff-cell"><div class="nm">'+U.esc(sv.name)+'</div><div class="rl mono">'+U.esc(sv.code)+' · min '+sv.min+'</div></td>'
    +dates.map(iso=>serviceCell(iso,sv,serviceIndex)).join('')+'</tr>').join('');
  // Day cards preserve full names, conflict warnings and the same allocation handlers.
  const mobileWeek=dates.map(iso=>{
    const holiday=displayHoliday(iso), isUnit=weekendish(iso), night=S.nightCover(iso);
    const rows=isUnit
      ? '<tr><th scope="row">Unit duty</th>'+serviceCell(iso,svcs[0]||{name:'',code:'',min:0},0).replace(/ rowspan="[0-9]+"/,'')+'</tr>'
      : svcs.map(sv=>'<tr><th scope="row">'+U.esc(sv.name)+'</th>'+serviceCell(iso,sv,0)+'</tr>').join('');
    const nightText=night.name?U.esc(night.name):night.source==='training-conflict'?'Training conflict · review night':night.source==='uo-conflict'?'UO conflict · review night':'—';
    return '<section class="week-day-card'+(holiday?' holiday':'')+'"><h3>'+U.esc(U.DOWL[U.dow(iso)]+' · '+U.fmtDate(iso))+(isUnit?' <small>'+U.esc(holiday?holiday.name:weekendLabel(iso)+' · unit duty')+'</small>':'')+'</h3>'
      +'<table><tbody>'+rows+'<tr><th scope="row">Temperature monitoring <small>Additional task</small></th><td>'+U.esc(temperature[iso]||'—')+'</td></tr>'
      +'<tr><th scope="row">Night <small>17:00–08:00</small></th><td data-night="'+iso+'">'+nightText+(night.source==='manual'?' · by hand':night.source==='auto'?' · auto':night.source==='plan'?' · plan':night.source==='pattern'?' · pattern':'')+'</td></tr></tbody></table></section>';
  }).join('');
  const load={};
  dates.forEach(iso=>svcs.forEach(sv=>{ const n=cellStaff(iso,sv.name); if(n&&!S.trainingFor(n,iso)&&!uo(iso,n)) load[n]=(load[n]||0)+1; }));
  const maxLoad=Math.max.apply(null,Object.values(load).concat([1]));
  return (excess.length?'<div class="hint" role="status"><b>More than six non-reserve day staff — review 2C:</b> '+excess.map(d=>U.esc(U.fmtDate(d))).join(', ')+'. Auto-allocation skips these dates until the working plan is reviewed; saved assignments remain unchanged.</div>':'')+'<div class="row between wrap gap-sm weekly-toolbar">'
    +'<div class="seg"><button data-wknav="-1" aria-label="Previous week">'+UI.ic('chevron-left',14)+'</button><button data-wknav="0" style="font-family:var(--font-mono);font-size:11px;min-width:150px">'+U.esc(weekNavLabel(start))+'</button><button data-wknav="1" aria-label="Next week">'+UI.ic('chevron-right',14)+'</button></div>'
    +'<div class="weekly-toolbar-actions"><div class="weekly-status"><span class="pill '+(conflicts.length?'amber':'teal')+'">'+conflicts.length+' allocation conflict'+(conflicts.length===1?'':'s')+'</span>'
    +'<span class="pill '+(breaches.length?'rose':'teal')+'">'+breaches.length+' rule '+(breaches.length===1?'breach':'breaches')+'</span>'
    +'<span class="pill '+(unstaffed?'rose':'teal')+'">'+unstaffed+' empty slots</span>'
    +(weekendCells.length?'<span class="pill amber" data-tip="A weekend or a public holiday is one duty, not seven benches. Auto-allocate clears them.">'+weekendCells.length+' weekend cell'+(weekendCells.length===1?'':'s')+' to clear</span>':'')+'</div>'
    +'<div class="weekly-tools">'+(canManageManualAssignments()?'<button class="btn sm" data-swap-staff>'+UI.ic('arrow-right-left',13)+' Swap staff</button>':'')
    +'<button class="btn sm" data-auto-week>'+UI.ic('wand-sparkles',13)+' Auto-allocate</button>'
    +'<button class="btn sm" data-auto-nights>'+UI.ic('moon',13)+' Auto nights</button>'
    +'<button class="btn sm" data-print-week>'+UI.ic('printer',13)+' Print week</button>'
    +'<button class="btn sm" data-week-png>'+UI.ic('image',13)+' PNG</button>'
    +'<button class="btn sm" data-week-pdf>'+UI.ic('file-text',13)+' PDF</button>'
    +'<button class="btn sm" data-week-xlsx>'+UI.ic('table-2',13)+' XLSX</button>'
    +'<button class="btn sm primary" data-week-sheet>'+UI.ic('file-down',13)+' Sheet</button></div></div></div>'
    +'<div class="grid-12"><div class="c9"><div class="card table-card weekly-roster-card"><div class="dt-scroll weekly-desktop" style="max-height:none"><table class="cal"><thead>'+head.slice(7)+'<tbody>'+body+'</tbody>'
    +'<tfoot>'
    +'<tr data-temperature-row><td class="staff-cell"><div class="nm">Temperature monitoring · additional task</div><div class="rl">Suggested day-duty staff reads and records on log sheets · not a service</div></td>'
    +dates.map(iso=>'<td class="day '+(weekendish(iso)?'wkend':'')+'">'+(temperature[iso]?'<span class="small pn-wrap">'+temperature[iso].split(' · ').map(n=>U.nameHTML(n,{cls:'weekly-name'})).join('<br>')+'</span>':'<span class="xs faint">—</span>')+'</td>').join('')+'</tr>'
    +'<tr class="night-row"><td class="staff-cell"><div class="nm">Night</div><div class="rl">17:00–08:00</div></td>'
    +dates.map(iso=>{ const n=S.nightCover(iso); const nm=n.name||'';
        const tag=n.source==='manual'?'<span class="pill amber" style="font-size:8.5px;padding:1px 5px;margin-top:2px">by hand</span>'
          :n.source==='auto'?'<span class="pill blue" style="font-size:8.5px;padding:1px 5px;margin-top:2px">auto</span>'
          :n.source==='plan'?'<span class="pill teal" style="font-size:8.5px;padding:1px 5px;margin-top:2px">plan</span>'
          :n.source==='pattern'?'<span class="pill slate" style="font-size:8.5px;padding:1px 5px;margin-top:2px">pattern</span>':'';
        return '<td class="day '+(U.dow(iso)>=5?'wkend':'')+'" data-night="'+iso+'" style="cursor:pointer"'+(nm?' data-tip="'+U.esc(nm+' · '+(n.source==='plan'?'from the working plan':'set '+n.source))+'"':'')+'>'
          +(nm?'<span class="small pn-wrap" style="display:block;line-height:1.3">'+U.nameHTML(String(nm),{cls:'weekly-name'})+'</span>':n.source==='training-conflict'?'<span class="pill rose">Training conflict · review night</span>':n.source==='uo-conflict'?'<span class="pill rose">UO conflict · review night</span>':'<span class="xs faint">—</span>')+tag+'</td>'; }).join('')
    +'</tr></tfoot></table></div><div class="weekly-mobile">'+mobileWeek+'</div>'
    +'<div class="card-foot"><span>Select a weekday service cell to assign or change its staff · '+svcs.length+' services · plan read: '+U.esc(planMonthLabel(dates))+'</span><span class="mono">'+dates.length+' days</span></div></div></div>'
    +'<div class="c3"><div class="col" style="gap:14px">'
      +UI.card({title:'Weekly allocation',sub:'Services covered per staff member',icon:'users',body:Object.keys(load).length?Object.keys(load).sort((a,b)=>load[b]-load[a]).map(n=>'<div style="margin-bottom:8px"><div class="row between"><span class="xs truncate">'+U.esc(n)+'</span><span class="mono xs faint">'+load[n]+'</span></div>'+UI.meter(load[n]/maxLoad*100,'teal')+'</div>').join(''):'<p class="xs faint">No allocations this week.</p>'})
      +postsCard()
      +orientationCard()
      +benchRulesCard()
      +UI.card({title:'Services in this laboratory',sub:'Derived from the service register',icon:'flask-conical',body:svcs.map(sv=>'<div class="list-row"><div class="lr-main"><div class="lr-title" style="font-size:11.4px">'+U.esc(sv.name)+'</div><div class="lr-sub">'+U.esc(sv.code)+' · min '+sv.min+' staff</div></div><span class="pill '+(svcs.length?'slate':'rose')+'">'+U.esc(sv.note||'').slice(0,18)+'</span></div>').join('')+'<div style="margin-top:8px"><button class="btn xs" data-manage-services>'+UI.ic('settings-2',12)+'Manage services</button></div>'})
    +'</div></div></div>';
}
/* The rules are data, so they are shown as data — and can be corrected without a
   code change. Each line is one person's contract: home bench, what they never do,
   what they do only when alone, and the reserve threshold. */
function ruleLine(r){
  const bits=[];
  if(r.home) bits.push('home '+r.home);
  if(r.alt) bits.push('alt '+r.alt+(r.altMax?' · '+r.altMax+'/mo':''));
  if(r.never.length) bits.push('never '+r.never.join(', '));
  if(r.solo.length) bits.push('alone only '+r.solo.join(', '));
  if(r.reserve) bits.push('reserve ≤ '+r.reserveMax+' on the plan');
  return bits.length?bits.join(' · '):'no bench contract — fills any open bench';
}
/* What the unit is staffed by today, and who holds each post. This is the view that
   makes the shift logic checkable: change the post model and this card moves. */
function postsCard(){
  const iso=U.todayISO();
  const {duty,core,alone}=dutyContext(iso);
  const n=duty.length;
  const groups=postGroupsFor(n,core.length);
  const w=(S.db().unitRosters||{})[weekStart()]||{};
  const alloc=(w.assignments||{})[iso]||{};
  const holder=post=>{
    const names=U.uniq(post.services.map(b=>alloc[b]).filter(Boolean));
    return names.length?names.join(' · '):'';
  };
  const rows=groups.map(post=>{
    const who=holder(post);
    return '<div class="list-row" style="padding:6px 0"><div class="lr-main">'
      +'<div class="lr-title" style="font-size:11.2px">'+U.esc(post.label)+'</div>'
      +'<div class="lr-sub">'+post.services.length+' bench'+(post.services.length===1?'':'es')+(post.reservePost?' · manager':'')+'</div></div>'
      +(who?'<span class="pill teal" title="'+U.esc(who)+'">'+U.esc(U.givenName(who))+'</span>':'<span class="pill '+(post.reservePost?'gold':'rose')+'">open</span>')
      +'</div>';
  }).join('');
  return UI.card({title:'Posting today',sub:postModeLabel(n,core.length),icon:'layout-grid',
    tools:'<button class="btn xs" data-post-model>'+UI.ic('settings-2',12)+'Model</button>',
    body:rows
      +'<div class="hint" style="margin-top:8px">'+(n<=3
        ? 'At three or fewer day staff, phlebotomy + haematology cover parasitology, and biochemistry + serology cover TB. Reception joins parasitology only at two or fewer.'
        : 'With three or more other staff on duty, the manager is not assigned a bench and can help at lunch. The posts reflect available staff and bench rules.')
      +'</div>'});
}
/* New technologists: where the thirty-day rotation has them today, and when they
   sit the end-of-orientation assessment. */
function orientationCard(){
  const rows=S.activeStaff().map(st=>({st, plan:S.orientationPlan(st, U.todayISO())})).filter(x=>x.plan);
  if(!rows.length) return '';
  return UI.card({title:'Orientation',sub:'First thirty days · four-week bench rotation',icon:'graduation-cap',
    body:rows.map(({st,plan})=>{
      const exam=plan.exam?U.fmtDate(plan.exam):'to be set';
      const bench=plan.benches.length?plan.benches.join(' + '):'full staff rotation';
      return '<div class="list-row" style="padding:7px 0"><div class="lr-main">'
        +'<div class="lr-title" style="font-size:11.4px">'+U.esc(st.name)+'</div>'
        +'<div class="lr-sub">Week '+plan.week+' · '+U.esc(bench)+' · day '+plan.dayNo+' of 30</div>'
        +'<div class="lr-sub" style="color:var(--text-faint)">Assessment '+U.esc(exam)+'</div></div>'
        +'<span class="pill '+(plan.week===4?'gold':'blue')+'">W'+plan.week+'</span></div>';
    }).join('')
    +'<div class="hint" style="margin-top:8px">W1 phlebotomy then reception · W2 haematology, parasitology, TB · W3 biochemistry, serology · W4 full staff, assessed on the Wednesday (or Thursday) before day 30.</div>'});
}
function postModelModal(){
  if(!LS.auth.guard('edit')) return;
  const m=postModel();
  const field=(id,label,val,min,max)=>'<div class="field"><label>'+label+'</label><input class="input" id="'+id+'" type="number" min="'+min+'" max="'+max+'" value="'+val+'"></div>';
  UI.modal({title:'Post model',sub:'How the unit splits its work as staff get scarce.',width:'min(560px,100%)',
    body:'<div class="form-grid">'
      +field('pmSplit','Phlebotomy and haematology split at',m.splitManyAt,2,20)
      +field('pmBioSer','Biochemistry + serology merge below',m.mergeBioSerBelow,2,20)
      +'</div>'
      +'<div class="hint" style="margin-top:12px">Three or fewer day staff (including the manager): Phlebotomy + Haematology + Parasitology and Biochemistry + Serology + TB. Reception can join Parasitology only at two or fewer. The five/six split thresholds count non-reserve staff: Bio/Ser split at five and Phlebotomy/Haematology at six. Reserve staff remain candidates only when their reserve limits allow.</div>'
      +'<div class="hint" style="margin-top:8px">A post is one person covering every bench in it. Existing manual assignments remain for review.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-pm-save>'+UI.ic('check',15)+'Save model</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-pm-save]').onclick=()=>{
        const num=(id,d)=>{ const v=+el.querySelector('#'+id).value; return isFinite(v)&&v>=0?v:d; };
        S.commit(d=>{
          d.settings=d.settings||{};
          d.settings.rosterModel={splitManyAt:num('pmSplit',6), mergeBioSerBelow:num('pmBioSer',5), mergeReceptionBelow:2};
        },{action:'roster.postmodel',entity:'settings',detail:'Post model updated'});
        close(); paint(); UI.toast('Post model saved · auto-allocate follows it',{type:'ok'});
      };
    }});
}
function benchRulesCard(){
  const rules=benchPlan();
  const names=Object.keys(rules);
  return UI.card({title:'Bench rules',sub:'Enforced by Auto-allocate — never, alone-only, and the reserve threshold',icon:'shield-check',
    body:names.map(n=>{
      const r=rules[n];
      const tone=r.never.length?'rose':r.reserve?'gold':r.solo.length?'amber':'teal';
      return '<div class="list-row" data-bench-rules="'+U.esc(n)+'" style="cursor:pointer"><div class="lr-main">'
        +'<div class="lr-title" style="font-size:11.4px">'+U.esc(n)+'</div>'
        +'<div class="lr-sub">'+U.esc(ruleLine(r))+'</div></div>'
        +'<span class="pill '+tone+'">'+UI.ic('pencil',10)+'</span></div>';
    }).join('')
    +'<div class="hint" style="margin-top:8px">Biochemistry and Serology share one post with four non-reserve day staff and split at five; shorter days use the short-staff groups.</div>'});
}
function benchRulesModal(name){
  if(!LS.auth.guard('edit')) return;
  const st=S.staffByName(name); if(!st) return;
  const r=rulesOf(name);
  const svcs=rosterServices().map(sv=>sv.name);
  const sel=(cur,id)=>'<select class="select" id="'+id+'"><option value="">— none —</option>'+svcs.map(b=>'<option'+(b===cur?' selected':'')+'>'+U.esc(b)+'</option>').join('')+'</select>';
  const checks=(list,id)=>'<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 10px">'+svcs.map(b=>
    '<label class="row gap-sm" style="cursor:pointer"><input type="checkbox" data-'+id+'="'+U.esc(b)+'"'+(list.indexOf(b)>=0?' checked':'')+' style="accent-color:var(--gold)"><span class="small">'+U.esc(b)+'</span></label>').join('')+'</div>';
  UI.modal({title:'Bench rules · '+name,sub:'What the allocator may and may not do for this person.',width:'min(640px,100%)',
    body:'<div class="form-grid">'
      +'<div class="field"><label>Home bench</label>'+sel(r.home,'brHome')+'</div>'
      +'<div class="field"><label>Alternative bench</label>'+sel(r.alt,'brAlt')+'</div>'
      +'<div class="field"><label>Alternative quota (days a month)</label><input class="input" id="brAltMax" type="number" min="0" max="31" value="'+r.altMax+'"></div>'
      +'<div class="field"><label>Reserve threshold</label><input class="input" id="brResMax" type="number" min="0" max="20" value="'+r.reserveMax+'"'+(r.manager?' disabled':'')+'></div>'
      +'</div>'
      +'<div class="field" style="margin-top:10px"><label>Never works these benches (hard block)</label>'+checks(r.never,'never')+'</div>'
      +'<div class="field" style="margin-top:10px"><label>Only when alone on the unit</label>'+checks(r.solo,'solo')+'</div>'
      +'<label class="row gap-sm" style="margin-top:12px;cursor:pointer"><input type="checkbox" id="brReserve"'+(r.reserve?' checked':'')+(r.manager?' disabled':'')+' style="accent-color:var(--gold)"><span class="small">Reserve cover — the manager covers a bench with at most two other day staff; with three or more, helps at lunch</span></label>'
      +'<div class="hint" style="margin-top:10px">A hard block can still be overridden for a single cell, with a reason and your name recorded against it. The reason remains in the audit record.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-br-save>'+UI.ic('check',15)+'Save rules</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-br-save]').onclick=()=>{
        const pick=id=>[...el.querySelectorAll('[data-'+id+']')].filter(x=>x.checked).map(x=>x.getAttribute('data-'+id));
        const never=U.uniq(pick('never'));
        const solo=pick('solo').filter(b=>never.indexOf(b)<0);
        S.commit(d=>{
          const p=d.staff.find(x=>x.id===st.id); if(!p) return;
          p.homeBench=el.querySelector('#brHome').value||'';
          p.altBench=el.querySelector('#brAlt').value||'';
          p.altMaxMonth=Math.max(0,+el.querySelector('#brAltMax').value||0);
          p.neverBench=never;
          p.soloBench=solo;
          p.avoidBench=[];                    /* migrated into neverBench */
          p.rareBench=[];
          p.reserveOnly=el.querySelector('#brReserve').checked;
          p.reserveMinDay=Math.max(0,+el.querySelector('#brResMax').value||0);
        },{action:'roster.rules.edit',entity:'staff',entityId:st.id,
           detail:'Bench rules for '+name+': never '+(never.join(', ')||'—')+' · alone only '+(solo.join(', ')||'—')+' · reserve '+el.querySelector('#brReserve').checked});
        close(); paint(); UI.toast('Bench rules saved · auto-allocate will follow them',{type:'ok'});
      };
    }});
}
function servicesView(){
  const svcs=rosterServices();
  const start=weekStart(), dates=S.weekDates(start), alloc=allocationOf(start);
  const used={}; dates.forEach(iso=>Object.keys(alloc[iso]||{}).forEach(sv=>{ used[sv]=(used[sv]||0)+1; }));
  return '<div class="grid-12"><div class="c12"><div class="card table-card"><div class="toolbar"><div><div class="card-title">'+UI.ic('flask-conical',14,'ic')+'Laboratory services</div><div class="card-sub">The service menu staff are rostered against — reception, benches, blood bank, molecular</div></div><span class="grow"></span><button class="btn sm" data-add-svc>'+UI.ic('plus',13)+'Add service</button></div>'
   +'<div class="dt-scroll"><table class="dt"><thead><tr><th>Service</th><th>Code</th><th>Minimum staff</th><th>Note</th><th>Filled this week</th><th></th></tr></thead><tbody>'
   +svcs.map(sv=>'<tr><td><div class="primary-cell"><b>'+U.esc(sv.name)+'</b><small>'+U.esc(sv.note||'')+'</small></div></td><td class="mono xs">'+U.esc(sv.code)+'</td><td class="num">'+sv.min+'</td>'
     +'<td class="small">'+U.esc(sv.note||'—')+'</td><td class="num">'+(used[sv.name]||0)+' / 7 days</td>'
     +'<td><button class="icon-btn" style="width:26px;height:26px" data-edit-svc="'+sv.id+'">'+UI.ic('pencil',13)+'</button></td></tr>').join('')
   +'</tbody></table></div><div class="card-foot"><span>Services drive the weekly roster and the print-out</span><span class="mono">'+svcs.length+' services</span></div></div></div>'
   +'<div class="c12" style="margin-top:14px">'+UI.card({title:'Allocation this week',sub:weekNavLabel(start)+' · one column per service, re-flowing to the width of the screen',icon:'calendar-days',
      tools:'<button class="btn xs" data-view-jump="week">'+UI.ic('arrow-right',12)+'Open weekly roster</button>',
      body:'<div class="services-grid">'+svcs.map(sv=>{
        const n=dates.filter(iso=>alloc[iso]&&alloc[iso][sv.name]).length;
        return '<div class="service-cell"><div class="row between"><span class="small truncate">'+U.esc(sv.name)+'</span><span class="mono xs faint">'+n+'/7</span></div>'
          +UI.meter(n/7*100,n>=5?'teal':n>0?'amber':'rose')
          +'<div class="xs faint" style="margin-top:4px">'+U.esc(sv.code)+' · min '+sv.min+' staff</div></div>';
      }).join('')+'</div>'})+'</div></div>';
}
function serviceModal(id){
  if(!LS.auth.guard('edit')) return;
  const svcs=S.services(); const sv=id?svcs.find(x=>x.id===id):null;
  UI.modal({title:sv?'Edit laboratory service':'Add laboratory service',sub:'Services appear on the weekly roster, the allocation panel and the printed week.',width:'min(520px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Service name</label><input class="input" id="svName" value="'+U.esc(sv?sv.name:'')+'" placeholder="e.g. TB microscopy"></div>'
      +'<div class="field"><label>Code</label><input class="input mono" id="svCode" maxlength="5" value="'+U.esc(sv?sv.code:'')+'" placeholder="TBM"></div>'
      +'<div class="field"><label>Minimum staff per day</label><input class="input mono" type="number" min="1" id="svMin" value="'+(sv?sv.min:1)+'"></div>'
      +'<div class="field span2"><label>Note</label><input class="input" id="svNote" value="'+U.esc(sv?sv.note:'')+'" placeholder="Assays, equipment or responsibility"></div></div>',
    foot:'<button class="btn" data-close>Cancel</button>'+(sv?'<button class="btn danger" data-del>'+UI.ic('trash-2',15)+'Remove</button>':'')+'<button class="btn primary" data-save>'+UI.ic('check',15)+'Save service</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const name=el.querySelector('#svName').value.trim();
        if(!name) return UI.toast('Service name required',{type:'warn'});
        if(isTemperatureTask(name)) return UI.toast('Temperature monitoring is an additional day-duty task, not a laboratory service.',{type:'warn'});
        const rec={id:sv?sv.id:U.uid('svc'),name,code:(el.querySelector('#svCode').value||'').trim().toUpperCase()||name.slice(0,3).toUpperCase(),min:Math.max(1,parseInt(el.querySelector('#svMin').value,10)||1),note:el.querySelector('#svNote').value.trim()};
        S.commit(d=>{ d.services=d.services||S.services().slice(); if(sv){ const i=d.services.findIndex(x=>x.id===sv.id); if(i>=0) d.services[i]=rec; } else d.services.push(rec); },
          {action:'roster.service.'+(sv?'edit':'add'),entity:'services',entityId:rec.id,detail:rec.name});
        close(); paint(); UI.toast('Service '+(sv?'updated':'added'),{type:'ok'});
      };
      const del=el.querySelector('[data-del]');
      if(del) del.onclick=()=>{
        S.commit(d=>{ d.services=(d.services||[]).filter(x=>x.id!==sv.id); },{action:'roster.service.remove',entity:'services',entityId:sv.id,detail:sv.name});
        close(); paint(); UI.toast('Service removed',{type:'warn'});
      };
    }});
}
function canManageManualAssignments(){ return !!(LS.auth&&LS.auth.can&&LS.auth.can('settings')); }
/* The weekly roster can be set by hand without changing what Auto-allocate is
   allowed to do. Admin exceptions are recorded on the affected service cell. */
function manualAssignmentIssues(name,iso,svc,assignments){
  if(!name) return [];
  const staff=S.staffForWho?S.staffForWho(name,iso):S.staffByName(name); if(!staff) return [name+' is not uniquely identified for this plan date'];
  const ctx=dutyContext(iso), r=ctx.rules[name]||rulesOf(name), day=assignments||{};
  const issues=[], code=S.codeFor(staff,iso), state=S.shiftState(staff,iso);
  if(code==='UO') issues.push('UO is unattended off');
  if(S.trainingFor(staff,iso)) issues.push('scheduled for training');
  if(r.reserve&&!reserveAllowed(r,reserveCount(r,ctx)))
    issues.push('reserve · '+reserveCount(r,ctx)+' other/core staff (limit '+r.reserveMax+')');
  const g=gate(r,svc,{alone:ctx.alone}); if(!g.ok) issues.push(g.why);
  if(state.kind!=='day'&&state.kind!=='daynight'&&state.kind!=='training'&&code!=='UO')
    issues.push(name+' is '+(state.label||'not on duty').toLowerCase()+' that day according to the working plan');
  if(ctx.planCount>2&&((svc==='Parasitology'&&day.Reception===name)||(svc==='Reception'&&day.Parasitology===name)))
    issues.push('Reception and Parasitology must be separate');
  if(ctx.planCount>3&&['Parasitology','TB/Molecular'].includes(svc)){
    const partner=svc==='Parasitology'?'TB/Molecular':'Parasitology';
    if(day[partner]&&day[partner]!==name) issues.push('Parasitology and TB should be covered by one person');
  }
  const group=postGroupsFor(ctx.planCount,ctx.core.length).find(x=>x.services.includes(svc));
  const requiredGroup=group&&(ctx.planCount<=3||group.services.includes('Parasitology')&&group.services.includes('TB/Molecular'));
  if(requiredGroup&&group.services.some(b=>b!==svc&&day[b]&&day[b]!==name))
    issues.push('Combined '+group.label+' post already has another person');
  return U.uniq(issues);
}
function allocationShiftFor(who,iso){
  const state=S.shiftState(who,iso)||{}, kind=state.kind||'unknown';
  const labels={day:'Day',night:'Night',daynight:'Day + night',secondcall:'2C',off:'Off',training:'Training',leave:'Leave',exited:'Inactive',unknown:'No shift'};
  return {kind,label:labels[kind]||'Off'};
}
function allocationStaffCard(staff,iso,selected,action){
  const name=String(staff&&staff.name||''), shift=allocationShiftFor(staff,iso);
  return '<button type="button" class="allocation-staff-card'+(selected?' selected':'')+'" data-'+action+'="'+U.esc(name)+'" aria-pressed="'+(selected?'true':'false')+'" aria-label="'+U.esc(name+' · '+shift.label)+'">'
    +U.avatar(name,'sm')+'<span class="allocation-staff-copy"><span class="allocation-staff-name">'+U.esc(name)+'</span>'
    +'<span class="allocation-shift-chip is-'+U.esc(shift.kind)+'">'+U.esc(shift.label)+'</span></span>'
    +'<span class="allocation-staff-mark" aria-hidden="true">'+UI.ic('check',12)+'</span></button>';
}
function assignedPeopleOn(start,iso){
  const map=allocationOf(start)[iso]||{}, serviceNames=new Set(rosterServices().map(sv=>sv.name)), byName={};
  Object.keys(map).filter(svc=>serviceNames.has(svc)&&map[svc]).forEach(svc=>{
    const name=String(map[svc]); byName[name]=byName[name]||[]; byName[name].push(svc);
  });
  return Object.keys(byName).sort((a,b)=>a.localeCompare(b)).map(name=>({name,services:byName[name].sort((a,b)=>a.localeCompare(b))}));
}
function assignedServicesOn(start,iso,name){
  const map=allocationOf(start)[iso]||{};
  return rosterServices().map(sv=>sv.name).filter(svc=>map[svc]===name);
}
function allocationServiceTags(services){
  return '<span class="allocation-service-chipset">'+(services.length?services.map(svc=>'<span class="allocation-service-chip">'+U.esc(svc)+'</span>').join(''):'<span class="allocation-service-empty">—</span>')+'</span>';
}
function allocationDateChoice(iso,checked,action){
  return '<label class="allocation-date-choice"><input type="checkbox" data-'+action+'="'+U.esc(iso)+'" value="'+U.esc(iso)+'"'+(checked?' checked':'')+'>'
    +'<span><b>'+U.esc(U.DOWL[U.dow(iso)])+'</b><small>'+U.parseISO(iso).getDate()+'</small></span></label>';
}
function allocationSwapPreview(start,dates,a,b){
  return '<div class="allocation-swap-preview-head"><span>After swap</span><span class="mono">'+dates.length+' '+(dates.length===1?'day':'days')+'</span></div>'
    +dates.map(iso=>{
      const fromA=assignedServicesOn(start,iso,a), fromB=assignedServicesOn(start,iso,b);
      return '<div class="allocation-swap-preview-day"><div class="allocation-swap-preview-date">'+U.esc(U.DOWL[U.dow(iso)]+' · '+U.fmtDateShort(iso))+'</div>'
        +'<div class="allocation-swap-preview-assignments"><div class="allocation-swap-after-person"><b>'+U.esc(a)+'</b>'+allocationServiceTags(fromB)+'</div>'
        +'<div class="allocation-swap-after-person"><b>'+U.esc(b)+'</b>'+allocationServiceTags(fromA)+'</div></div></div>';
    }).join('');
}
function commitStaffAllocationSwap(start,dates,a,b,reason,expectedByDate){
  const selected=Array.from(new Set((dates||[]).filter(Boolean)));
  if(!a||!b||a===b) return {ok:false,message:'Choose two different staff members.'};
  if(!selected.length) return {ok:false,message:'Choose at least one date to swap.'};
  const weekDates=new Set(S.weekDates(start)), prepared=[];
  for(const iso of selected){
    if(!weekDates.has(iso)) return {ok:false,message:'Choose dates from the displayed roster week.'};
    if(weekendish(iso)) return {ok:false,message:'Service allocations can only be swapped on weekdays without a unit-duty closure.'};
    const current=allocationOf(start)[iso]||{}, servicesA=assignedServicesOn(start,iso,a), servicesB=assignedServicesOn(start,iso,b);
    if(!servicesA.length||!servicesB.length) return {ok:false,message:'Both staff need assigned services on every selected date.'};
    const expected=expectedByDate&&expectedByDate[iso];
    if(expected&&(JSON.stringify(expected.a)!==JSON.stringify(servicesA)||JSON.stringify(expected.b)!==JSON.stringify(servicesB)))
      return {ok:false,message:'The roster changed while this dialog was open. Review the allocations and try again.'};
    const affected=rosterServices().map(sv=>sv.name).filter(svc=>current[svc]===a||current[svc]===b);
    const next=Object.assign({},current);
    affected.forEach(svc=>{ next[svc]=current[svc]===a?b:a; });
    const changes=affected.map(svc=>({svc,name:next[svc],issues:manualAssignmentIssues(next[svc],iso,svc,next)}));
    prepared.push({iso,servicesA,servicesB,changes});
  }
  const by=(LS.auth.user&&LS.auth.user.name)||'', at=U.nowISO(), note=String(reason||'').trim();
  const conflict=prepared.some(day=>day.changes.some(change=>change.issues.length));
  const detail=prepared.map(day=>U.fmtDate(day.iso)+' · '+a+' ['+day.servicesA.join(', ')+'] ⇄ '+b+' ['+day.servicesB.join(', ')+']').join(' · ')
    +(conflict?' · manual rule override':'')+(note?' · '+note:'');
  S.commit(d=>{
    d.unitRosters=d.unitRosters||{};
    if(!d.unitRosters[start]) d.unitRosters[start]={weekStart:start,assignments:{}};
    const w=d.unitRosters[start]; w.assignments=w.assignments||{}; w.overrides=w.overrides||{}; w.auto=w.auto||{};
    prepared.forEach(day=>{
      w.assignments[day.iso]=w.assignments[day.iso]||{};
      w.overrides[day.iso]=w.overrides[day.iso]||{};
      w.auto[day.iso]=w.auto[day.iso]||{};
      day.changes.forEach(change=>{
        w.assignments[day.iso][change.svc]=change.name;
        delete w.overrides[day.iso][change.svc];
        if(change.issues.length) w.overrides[day.iso][change.svc]={by,at,why:note||('Admin staff swap · '+change.issues.join('; ')),rule:change.issues.join('; '),kind:'admin-swap'};
        delete w.auto[day.iso][change.svc];
      });
    });
  },{action:'roster.swap.stations',entity:'unitRosters',entityId:start,detail});
  return {ok:true,conflict,dateCount:prepared.length,serviceCount:prepared.reduce((n,day)=>n+day.changes.length,0)};
}
function servicePicker(iso,svc){
  if(!LS.auth.guard('edit')) return;
  /* Saturday, Sunday and a public holiday carry one duty for the whole unit: the
     bench grid is not filled there, and the day is named under it. */
  if(weekendish(iso)){
    UI.toast(weekendLabel(iso)+' is one duty for the whole unit — the day is named in the merged service column, from the working plan. Benches are rostered on weekdays.',{type:'warn',duration:6000});
    return;
  }
  const start=weekStart(), admin=canManageManualAssignments();
  const current=(allocationOf(start)[iso]||{})[svc]||'', st=current?(S.staffForWho?S.staffForWho(current,iso):S.staffByName(current)):null;
  const {duty:onDuty,core,alone}=dutyContext(iso);
  const active=S.activeStaff(), uniqueActive=new Map();
  active.forEach(person=>{
    const key=String(person.name||'').trim().toLowerCase();
    if(!key||uniqueActive.has(key)) return;
    const resolved=S.staffForWho?S.staffForWho(person.name,iso):person;
    if(resolved) uniqueActive.set(key,resolved);
  });
  const others=Array.from(uniqueActive.values()).filter(person=>!onDuty.some(d=>d.id===person.id));
  const inactiveCurrent=st&&st.status!=='active'?[st]:[];
  const seenStaff=new Set(), staffChoices=[...onDuty,...others,...inactiveCurrent].filter(s=>{
    if(!s||seenStaff.has(s.id)) return false; seenStaff.add(s.id); return true;
  });
  const swapDates=S.weekDates(start).filter(day=>!weekendish(day));
  const swapRows=assignedPeopleOn(start,iso).filter(row=>row.name!==current);
  const rules=benchPlan();
  const legacyWhyBlocked=s=>{
    if(!reserveAllowed(rules[s.name]||{},reserveCount(rules[s.name],{duty:onDuty,core}))) return 'reserve · '+reserveCount(rules[s.name],{duty:onDuty,core})+' other/core staff (limit '+rules[s.name].reserveMax+')';
    const g=gate(rules[s.name],svc,{alone}); if(!g.ok) return g.why;
    const state=S.shiftState(s,iso);
    if(state.kind!=='day'&&state.kind!=='daynight')
      return s.name+' is '+(state.label||'not on duty').toLowerCase()+' that day according to the working plan';
    return '';
  };
  const shift=st?allocationShiftFor(st,iso):null;
  const currentCard=current
    ?'<div class="allocation-current-person">'+U.avatar(current,'sm')+'<span class="allocation-current-name">'+U.esc(current)+'</span><span class="allocation-shift-chip is-'+U.esc(shift.kind)+'">'+U.esc(shift.label)+'</span></div>'
    :'<div class="allocation-current-empty"><span class="allocation-empty-avatar">'+UI.ic('minus',12)+'</span><span>Unassigned</span></div>';
  const unassignedCard='<button type="button" class="allocation-staff-card allocation-unassigned-card'+(!current?' selected':'')+'" data-al-staff="" aria-pressed="'+(!current?'true':'false')+'" aria-label="Unassigned">'
    +'<span class="allocation-empty-avatar">'+UI.ic('minus',12)+'</span><span class="allocation-staff-copy"><span class="allocation-staff-name">Unassigned</span></span>'
    +'<span class="allocation-staff-mark" aria-hidden="true">'+UI.ic('check',12)+'</span></button>';
  const staffCards=staffChoices.map(person=>allocationStaffCard(person,iso,person.name===current,'al-staff')).join('');
  const swapCards=swapRows.map(row=>allocationStaffCard((S.staffForWho?S.staffForWho(row.name,iso):S.staffByName(row.name))||{name:row.name},iso,false,'al-swap-staff')).join('');
  const swapSourceServices=assignedServicesOn(start,iso,current);
  const swapDateChoices=swapDates.map(day=>allocationDateChoice(day,day===iso,'al-swap-date')).join('');
  const swapPanel=admin&&current
    ?'<section class="allocation-panel" data-allocation-panel="swap" role="tabpanel" hidden>'
      +'<div class="allocation-swap-summary"><div class="allocation-swap-slot">'
      +'<span class="allocation-swap-kicker">Current</span><div class="allocation-swap-person">'+U.avatar(current,'sm')+'<span class="allocation-swap-name">'+U.esc(current)+'</span>'
      +'<span class="allocation-shift-chip is-'+U.esc(shift.kind)+'">'+U.esc(shift.label)+'</span></div>'+allocationServiceTags(swapSourceServices)+'</div>'
      +'<span class="allocation-swap-link" aria-hidden="true">'+UI.ic('arrow-right-left',15)+'</span>'
      +'<div class="allocation-swap-slot allocation-swap-target" id="alSwapTo"><span class="allocation-swap-kicker">Swap with</span><span class="allocation-swap-placeholder">Choose staff</span></div></div>'
      +'<input type="hidden" id="alSwapStaff" value="">'
      +'<div class="allocation-swap-caption">Staff on this day</div><div class="allocation-staff-grid" id="alSwapPeople">'
      +(swapCards||'<div class="allocation-empty-state">No other assigned staff today.</div>')+'</div>'
      +'<div class="allocation-swap-date-block"><div class="allocation-swap-date-head"><span class="allocation-swap-caption">Dates to affect</span><span class="xs faint">Select one or more</span></div>'
      +'<div class="allocation-date-grid" id="alSwapDates">'+swapDateChoices+'</div></div>'
      +'<div class="allocation-swap-preview" id="alSwapPreview" role="status">Choose another assigned staff member.</div></section>'
    :'';
  const dateLine='<span class="allocation-date">'+U.esc(U.DOWL[U.dow(iso)]+' · '+U.fmtDate(iso))+'</span><span class="allocation-shift-chip is-day">Day</span>';
  UI.modal({eyebrow:'WEEKLY ALLOCATION',title:svc,sub:dateLine,width:'min(620px,100%)',
    body:'<div class="allocation-modal"><div class="allocation-current"><div><span class="allocation-current-label">Assigned now</span>'+currentCard+'</div>'
      +'<span class="allocation-service-mark">'+UI.ic('flask-conical',15)+'</span></div>'
      +'<input type="hidden" id="alStaff" value="'+U.esc(current)+'">'
      +'<div class="allocation-mode-switch" role="tablist" aria-label="Allocation action">'
      +'<button type="button" class="allocation-mode-tab" role="tab" aria-selected="true" data-allocation-mode="assign">Assign</button>'
      +(admin&&current?'<button type="button" class="allocation-mode-tab" role="tab" aria-selected="false" data-allocation-mode="swap">Swap staff</button>':'')+'</div>'
      +'<section class="allocation-panel" data-allocation-panel="assign" role="tabpanel"><div class="allocation-staff-grid" role="group" aria-label="Choose staff member">'
      +unassignedCard+staffCards+'</div></section>'+swapPanel
      +'<details class="allocation-note"><summary>Add a note</summary><input class="input" id="alWhy" placeholder="Optional note" autocomplete="off"></details></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save allocation</button>'
      +(admin&&current?'<button class="btn primary" data-swap-apply hidden>'+UI.ic('arrow-right-left',15)+'Swap allocations</button>':''),
    onMount:(el,close)=>{
      const dialog=el.querySelector('.modal'); if(admin&&current&&dialog) dialog.classList.add('roster-swap-modal');
      const setMode=mode=>{
        el.querySelectorAll('[data-allocation-mode]').forEach(tab=>tab.setAttribute('aria-selected',tab.dataset.allocationMode===mode?'true':'false'));
        el.querySelectorAll('[data-allocation-panel]').forEach(panel=>{ panel.hidden=panel.dataset.allocationPanel!==mode; });
        const assign=el.querySelector('[data-save]'), swap=el.querySelector('[data-swap-apply]');
        if(assign) assign.hidden=mode!=='assign'; if(swap) swap.hidden=mode!=='swap';
      };
      el.querySelectorAll('[data-allocation-mode]').forEach(tab=>tab.onclick=()=>setMode(tab.dataset.allocationMode));
      const staffInput=el.querySelector('#alStaff');
      const setStaff=name=>{
        staffInput.value=name;
        el.querySelectorAll('[data-al-staff]').forEach(card=>{
          const selected=card.dataset.alStaff===name;
          card.classList.toggle('selected',selected); card.setAttribute('aria-pressed',selected?'true':'false');
        });
      };
      el.querySelectorAll('[data-al-staff]').forEach(card=>card.onclick=()=>setStaff(card.dataset.alStaff));
      const swapInput=el.querySelector('#alSwapStaff'), swapPreview=el.querySelector('#alSwapPreview'), swapTo=el.querySelector('#alSwapTo');
      const swapSave=el.querySelector('[data-swap-apply]'), swapDatesEls=[...el.querySelectorAll('[data-al-swap-date]')];
      let expectedSwap={};
      const selectedSwapDates=()=>swapDatesEls.filter(box=>box.checked&&!box.disabled).map(box=>box.value);
      const updateSwapPreview=()=>{
        const name=swapInput&&swapInput.value, selectedDates=selectedSwapDates();
        expectedSwap={};
        const sourceNow=assignedServicesOn(start,iso,current), targetNow=name?assignedServicesOn(start,iso,name):[];
        if(name){
          const person=(S.staffForWho?S.staffForWho(name,iso):S.staffByName(name))||{name}, personShift=allocationShiftFor(person,iso);
          swapTo.innerHTML='<span class="allocation-swap-kicker">Swap with</span><div class="allocation-swap-person">'+U.avatar(name,'sm')
            +'<span class="allocation-swap-name">'+U.esc(name)+'</span><span class="allocation-shift-chip is-'+U.esc(personShift.kind)+'">'+U.esc(personShift.label)+'</span></div>'+allocationServiceTags(targetNow);
        }else swapTo.innerHTML='<span class="allocation-swap-kicker">Swap with</span><span class="allocation-swap-placeholder">Choose staff</span>';
        const ready=!!(name&&sourceNow.length&&targetNow.length&&selectedDates.length&&selectedDates.every(day=>{
          const aServices=assignedServicesOn(start,day,current), bServices=assignedServicesOn(start,day,name);
          if(!aServices.length||!bServices.length) return false;
          expectedSwap[day]={a:aServices.slice(),b:bServices.slice()}; return true;
        }));
        if(swapSave) swapSave.disabled=!ready;
        if(ready) swapPreview.innerHTML=allocationSwapPreview(start,selectedDates,current,name);
        else swapPreview.textContent=name?'Choose at least one valid date to swap.':'Choose another assigned staff member.';
      };
      const refreshSwapDates=()=>{
        const name=swapInput&&swapInput.value;
        if(name){
          swapDatesEls.forEach(box=>{
            const valid=assignedServicesOn(start,box.value,current).length>0&&assignedServicesOn(start,box.value,name).length>0;
            box.disabled=!valid;
            const label=box.closest('.allocation-date-choice'); if(label) label.classList.toggle('disabled',!valid);
            if(!valid&&box.checked) box.checked=false;
          });
          if(!selectedSwapDates().length){ const anchor=swapDatesEls.find(box=>box.value===iso); if(anchor&&!anchor.disabled) anchor.checked=true; }
        }else swapDatesEls.forEach(box=>{ box.disabled=false; const label=box.closest('.allocation-date-choice'); if(label) label.classList.remove('disabled'); });
        updateSwapPreview();
      };
      if(swapInput){
        el.querySelectorAll('[data-al-swap-staff]').forEach(card=>card.onclick=()=>{
          swapInput.value=card.dataset.alSwapStaff;
          el.querySelectorAll('[data-al-swap-staff]').forEach(option=>{
            const selected=option.dataset.alSwapStaff===swapInput.value;
            option.classList.toggle('selected',selected); option.setAttribute('aria-pressed',selected?'true':'false');
          });
          refreshSwapDates();
        });
        swapDatesEls.forEach(box=>box.onchange=refreshSwapDates);
        refreshSwapDates();
      }
      el.querySelector('[data-save]').onclick=async()=>{
        const name=staffInput.value, adminNow=canManageManualAssignments();
        const existing=Object.assign({},allocationOf(start)[iso]||{});
        if(name&&!adminNow&&S.codeFor(name,iso)==='UO') return UI.toast('UO is unattended off; this person cannot be allocated.',{type:'warn'});
        if(name&&!adminNow&&S.trainingFor(name,iso)) return UI.toast('This person is scheduled for training on this date and cannot be allocated to a bench.',{type:'warn'});
        if(name&&!adminNow&&rules[name]&&rules[name].reserve&&!reserveAllowed(rules[name],reserveCount(rules[name],{duty:onDuty,core}))) return UI.toast('Reserve staff are not assigned to a bench when three other staff are on day duty; the manager can help at lunch.',{type:'warn'});
        if(name&&!adminNow&&dutyContext(iso).planCount>2&&((svc==='Parasitology'&&existing.Reception===name)||(svc==='Reception'&&existing.Parasitology===name))) return UI.toast('Reception cannot also cover Parasitology unless only two staff are on duty.',{type:'warn'});
        const why=(el.querySelector('#alWhy').value||'').trim(), who=name?(S.staffForWho?S.staffForWho(name,iso):S.staffByName(name)):null;
        const next=Object.assign({},existing); if(name) next[svc]=name; else delete next[svc];
        const issues=who&&adminNow?manualAssignmentIssues(name,iso,svc,next):[];
        const ruleReason=adminNow?issues.join('; '):(who?legacyWhyBlocked(who):'');
        const mustOverride=!!(who&&(adminNow?issues.length:ruleReason));
        if(mustOverride&&!adminNow){
          const ok=await UI.confirm({title:'Record an override for '+svc+'?',confirm:'Record override',
            body:ruleReason+'. If you continue, this allocation is saved as a dated override by '+((LS.auth.user&&LS.auth.user.name)||'you')+' and kept in the audit record.'});
          if(!ok) return;
        }
        const at=U.nowISO(), by=(LS.auth.user&&LS.auth.user.name)||'';
        S.commit(d=>{
          d.unitRosters=d.unitRosters||{}; if(!d.unitRosters[start]) d.unitRosters[start]={weekStart:start,assignments:{}};
          const we=d.unitRosters[start];
          we.assignments[iso]=we.assignments[iso]||{};
          we.overrides=we.overrides||{}; we.overrides[iso]=we.overrides[iso]||{};
          if(name) we.assignments[iso][svc]=name; else delete we.assignments[iso][svc];
          if(name&&mustOverride) we.overrides[iso][svc]={by,at,why:why||ruleReason,rule:ruleReason,kind:adminNow?'admin-manual':'manual'};
          else delete we.overrides[iso][svc];
          if(we.auto&&we.auto[iso]) delete we.auto[iso][svc];   /* manual now, not automatic */
        },{action:mustOverride?'roster.allocate.override':'roster.allocate',entity:'unitRosters',entityId:start,
           detail:svc+' · '+U.fmtDate(iso)+' → '+(name||'unassigned')+(mustOverride?' · OVERRIDE: '+ruleReason:'')+(why?' · '+why:'')});
        close(); paint();
        UI.toast(name?(mustOverride?'Allocated with a recorded override':'Allocated to '+name):'Allocation cleared',{type:mustOverride?'warn':'ok'});
      };
      if(swapSave) swapSave.onclick=()=>{
        if(!LS.auth.guard('settings')) return;
        const name=swapInput.value, dates=selectedSwapDates(), reason=(el.querySelector('#alWhy').value||'').trim();
        const result=commitStaffAllocationSwap(start,dates,current,name,reason,expectedSwap);
        if(!result.ok) return UI.toast(result.message,{type:'warn'});
        close(); paint();
        UI.toast(result.conflict?'Staff allocations swapped · rule conflicts recorded':'Staff allocations swapped across '+result.dateCount+' '+(result.dateCount===1?'day':'days'),{type:result.conflict?'warn':'ok'});
      };
    }});
}
function staffAllocationSwapModal(){
  if(!LS.auth.guard('settings')) return;
  const start=weekStart(), dates=S.weekDates(start).filter(iso=>!weekendish(iso));
  if(!dates.length) return UI.toast('No weekday service allocations are available in this week.',{type:'warn'});
  const defaultDate=dates.find(iso=>assignedPeopleOn(start,iso).length>=2)||dates.find(iso=>assignedPeopleOn(start,iso).length)||dates[0];
  const dateChoices=dates.map(iso=>allocationDateChoice(iso,iso===defaultDate,'ss-date')).join('');
  UI.modal({eyebrow:'WEEKLY ROSTER',title:'Swap staff allocations',sub:'Choose two staff and dates. All their services move together.',width:'min(620px,100%)',
    body:'<div class="allocation-modal"><div class="allocation-swap-date-block"><div class="allocation-swap-date-head"><span class="allocation-swap-caption">Dates to affect</span><span class="xs faint">Select one or more</span></div>'
      +'<div class="allocation-date-grid" id="ssDates">'+dateChoices+'</div></div>'
      +'<div class="form-grid allocation-swap-people"><div class="field"><label for="ssPersonA">Staff A</label><select class="select" id="ssPersonA"><option value="">Choose staff</option></select></div>'
      +'<div class="field"><label for="ssPersonB">Staff B</label><select class="select" id="ssPersonB"><option value="">Choose staff</option></select></div></div>'
      +'<div class="allocation-swap-preview" id="ssPreview" role="status">Choose two staff to preview their service swap.</div>'
      +'<details class="allocation-note"><summary>Add a note</summary><input class="input" id="ssReason" placeholder="Optional note" autocomplete="off"></details></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-swap-apply disabled>'+UI.ic('arrow-right-left',15)+'Swap allocations</button>',
    onMount:(el,close)=>{
      const dialog=el.querySelector('.modal'); if(dialog) dialog.classList.add('roster-swap-modal');
      const dateInputs=[...el.querySelectorAll('[data-ss-date]')], personA=el.querySelector('#ssPersonA'), personB=el.querySelector('#ssPersonB');
      const preview=el.querySelector('#ssPreview'), save=el.querySelector('[data-swap-apply]');
      let expectedSwap={};
      const selectedDates=()=>dateInputs.filter(box=>box.checked&&!box.disabled).map(box=>box.value);
      const peopleFor=iso=>assignedPeopleOn(start,iso).map(row=>{
        const staff=(S.staffForWho?S.staffForWho(row.name,iso):S.staffByName(row.name))||{name:row.name}, shift=allocationShiftFor(staff,iso);
        return {name:row.name,label:row.name+' · '+shift.label};
      });
      const setOptions=(select,options,preferred)=>{
        select.innerHTML='<option value="">Choose staff</option>'+options.map(row=>'<option value="'+U.esc(row.name)+'">'+U.esc(row.label)+'</option>').join('');
        select.disabled=!options.length; select.value=options.some(row=>row.name===preferred)?preferred:'';
      };
      const updatePreview=()=>{
        const a=personA.value,b=personB.value,chosen=selectedDates(); expectedSwap={};
        const ready=!!(a&&b&&a!==b&&chosen.length&&chosen.every(iso=>{
          const aServices=assignedServicesOn(start,iso,a), bServices=assignedServicesOn(start,iso,b);
          if(!aServices.length||!bServices.length) return false;
          expectedSwap[iso]={a:aServices.slice(),b:bServices.slice()}; return true;
        }));
        save.disabled=!ready;
        preview.innerHTML=ready?allocationSwapPreview(start,chosen,a,b)
          :'<span>'+(a&&b?'Choose at least one valid date.':'Choose two staff to preview their service swap.')+'</span>';
      };
      const updateDateAvailability=()=>{
        const a=personA.value,b=personB.value;
        dateInputs.forEach(box=>{
          const valid=!a||!b||(assignedServicesOn(start,box.value,a).length>0&&assignedServicesOn(start,box.value,b).length>0);
          box.disabled=!!(a&&b)&&!valid;
          const label=box.closest('.allocation-date-choice'); if(label) label.classList.toggle('disabled',box.disabled);
          if(box.disabled&&box.checked) box.checked=false;
        });
        if(a&&b&&!selectedDates().length){ const fallback=dateInputs.find(box=>!box.disabled); if(fallback) fallback.checked=true; }
        updatePreview();
      };
      const refreshStaffOptions=()=>{
        if(!selectedDates().length){ const first=dateInputs.find(box=>!box.disabled); if(first) first.checked=true; }
        const anchor=selectedDates()[0]||dates[0], rows=peopleFor(anchor), keepA=personA.value, keepB=personB.value;
        setOptions(personA,rows,keepA);
        setOptions(personB,rows.filter(row=>row.name!==personA.value),keepB);
        updateDateAvailability();
      };
      dateInputs.forEach(box=>box.onchange=()=>{
        if(!dateInputs.some(item=>item.checked)){ box.checked=true; return; }
        refreshStaffOptions();
      });
      personA.onchange=refreshStaffOptions;
      personB.onchange=updateDateAvailability;
      refreshStaffOptions();
      save.onclick=()=>{
        if(!LS.auth.guard('settings')) return;
        const result=commitStaffAllocationSwap(start,selectedDates(),personA.value,personB.value,(el.querySelector('#ssReason').value||'').trim(),expectedSwap);
        if(!result.ok) return UI.toast(result.message,{type:'warn'});
        close(); paint();
        UI.toast(result.conflict?'Staff allocations swapped · rule conflicts recorded':'Staff allocations swapped across '+result.dateCount+' '+(result.dateCount===1?'day':'days'),{type:result.conflict?'warn':'ok'});
      };
    }});
}
/* ——— Bench rules —————————————————————————————————————————
   Three strengths, not one preference list:
     home / alt(+monthly quota) / rare — preference, used to order candidates
     never  — a hard block; only a recorded manual override may place them
     solo   — allowed only when they are the only person on duty that day
     reserve— on the roster only when the day's plan carries no more than N staff
   Biochemistry and Serology stay together through four core staff and split from
   five core staff onward; below that, short-day groups combine more benches. */
const SCARCITY_PAIRS=[['Biochemistry','Serology']];
function rulesOf(name){
  const st=S.staffByName(name)||{};
  const never=U.uniq([].concat(st.neverBench||[], st.avoidBench||[]).filter(Boolean));
  return {
    name,
    home: st.homeBench||'',
    alt: st.altBench||'',
    altMax: st.altMaxMonth==null?0:st.altMaxMonth,
    rare: [].concat(st.rareBench||[]).filter(b=>never.indexOf(b)<0),
    never,
    solo: [].concat(st.soloBench||[]).filter(b=>never.indexOf(b)<0),
    manager: /^laboratory manager$/i.test(st.role||''),
    reserve: !!st.reserveOnly||/^laboratory manager$/i.test(st.role||''),
    reserveMax: /^laboratory manager$/i.test(st.role||'')?2:(st.reserveMinDay==null?2:st.reserveMinDay)
  };
}
function benchPlan(){
  const out={}; S.activeStaff().forEach(s=>{ out[s.name]=rulesOf(s.name); });
  return out;
}
/* ctx: {alone, override}. An override is a recorded, attributed exception — it is
   the only thing that lifts a hard block. */
function gate(r, bench, ctx){
  ctx=ctx||{};
  if(!r) return {ok:true};
  if(ctx.override) return {ok:true,overridden:true};
  if(r.never.indexOf(bench)>=0) return {ok:false,why:r.name+' never works '+bench};
  if(r.solo.indexOf(bench)>=0 && !ctx.alone) return {ok:false,why:r.name+' works '+bench+' only when alone on the unit'};
  return {ok:true};
}
function reserveAllowed(r, planCount){ return !r.reserve || planCount<=r.reserveMax; }
function reserveCount(r,ctx){return r&&r.manager?ctx.duty.filter(x=>x.name!==r.name).length:ctx.core.length;}
function altUsedThisMonth(name, bench, monthKey){
  const db=S.db(); let n=0;
  Object.keys(db.unitRosters||{}).forEach(w=>{
    if(String(w).slice(0,7)!==monthKey) return;
    const as=db.unitRosters[w].assignments||{};
    Object.keys(as).forEach(iso=>{ if((as[iso]||{})[bench]===name) n++; });
  });
  return n;
}
/* Posts combine benches by available day staff. On three or fewer (including
   reserve staff), Phlebotomy + Hematology cover Parasitology and Bio + Serology
   cover TB. Reception can share Parasitology only at two or fewer. Larger-day
   thresholds count non-reserve staff: five split Bio and Serology, while six also
   split Phlebotomy and Hematology. */
const POST_BASE=[
  {key:'REC', services:['Reception']},
  {key:'PHL', services:['Phlebotomy']},
  {key:'HAE', services:['Hematology']},
  {key:'BIO', services:['Biochemistry']},
  {key:'SER', services:['Serology']},
  {key:'PBT', services:['Parasitology','TB/Molecular']}
];
const POST_DEFAULTS={splitManyAt:6, mergeBioSerBelow:5, mergeReceptionBelow:4};
const MAX_CORE_DAY_STAFF_BEFORE_2C_REVIEW=6;
function postModel(){
  const st=(S.settings&&S.settings())||{};
  const m=Object.assign({},POST_DEFAULTS,st.rosterModel||{});
  const r=(S.staffByName&&S.activeStaff().filter(x=>/^laboratory manager$/i.test(x.role||''))[0])||{};
  m.reserveMax=r.id?2:(r.reserveMinDay==null?2:r.reserveMinDay);
  return m;
}
function shortBench(b){ return b==='TB/Molecular'?'TB':b; }
function postLabel(services){ return services.map(shortBench).join(' + '); }
function postGroupsFor(n,coreCount){
  const m=postModel();
  const reg=rosterServices().map(x=>x.name);
  let groups=POST_BASE
    .map(g=>({key:g.key, services:g.services.filter(b=>reg.indexOf(b)>=0)}))
    .filter(g=>g.services.length);
  /* a service added by the manager is its own post until it is merged below */
  reg.forEach(b=>{ if(!POST_BASE.some(g=>g.services.indexOf(b)>=0)) groups.push({key:'X'+b, services:[b]}); });
  const merge=(keys,at)=>{
    const picked=groups.filter(g=>keys.indexOf(g.key)>=0);
    if(picked.length<2) return;
    const idx=Math.min.apply(null,picked.map(g=>groups.indexOf(g)));
    const services=[]; picked.forEach(g=>g.services.forEach(b=>{ if(services.indexOf(b)<0) services.push(b); }));
    const key=keys.join('+');
    groups=groups.filter(g=>keys.indexOf(g.key)<0);
    groups.splice(idx,0,{key, services});
  };
  if(n<=3){
    merge(['PHL','HAE']);
    merge(['PHL+HAE','PBT']);
    /* TB goes with biochemistry and serology, not parasitology, on short days. */
    const ph=groups.find(g=>g.key==='PHL+HAE+PBT');
    if(ph) ph.services=ph.services.filter(b=>b!=='TB/Molecular');
    merge(['BIO','SER']);
    const bio=groups.find(g=>g.key==='BIO+SER');
    if(bio&&reg.includes('TB/Molecular')) bio.services.push('TB/Molecular');
    if(n<=2) merge(['REC','PHL+HAE+PBT']);
  } else {
    const staffed=coreCount==null?n:coreCount;
    if(staffed<m.splitManyAt) merge(['PHL','HAE']);
    if(staffed<m.mergeBioSerBelow) merge(['BIO','SER']);            /* one person does both */
  }
  return groups.map(g=>Object.assign({},g,{
    label:postLabel(g.services),
    /* in a two-person unit the biochemistry + serology post belongs to the manager */
    reservePost: n<=m.reserveMax && g.services.indexOf('Biochemistry')>=0 && g.services.indexOf('Serology')>=0
  }));
}
function postModeLabel(n,coreCount){
  const m=postModel(), staffed=coreCount==null?n:coreCount;
  if(n<=m.reserveMax) return 'Very few · '+n+' on day duty';
  if(n<=3) return 'Few · '+n+' on day duty';
  if(staffed<m.mergeBioSerBelow) return 'Short · '+staffed+' non-reserve staff';
  if(staffed<m.splitManyAt) return 'Full · '+staffed+' non-reserve staff';
  return 'Many · '+staffed+' non-reserve staff, phlebotomy and haematology split';
}
/* Everyone on duty that day, split so the reserve is never counted as "cover" when
   deciding whether the unit is short-staffed. */
function dutyContext(iso){
  const all=S.onDuty(iso);
  const rules=benchPlan();
  /* A night is a whole shift of its own: whoever is on nights that day is not on the
     day roster, and cannot hold a bench post. Only day and day+night staff are
     available for the day's work. */
  const duty=all.filter(x=>x.kind==='day'||x.kind==='daynight').map(x=>x.staff);
  const nightOnly=all.filter(x=>x.kind==='night').map(x=>x.staff);
  const core=duty.filter(s=>!(rules[s.name]||{}).reserve);
  return {duty, core, nightOnly, alone:core.length<=1, planCount:duty.length, rules};
}
/* The manager is counted in total day duty for the short-staff combinations, but
   reserve staff (including Kelvin) do not consume core capacity. Above six core
   staff, ask for the existing 2C review before auto-allocation. */
function needsSecondCallReview(iso){
  return dutyContext(iso).core.length>MAX_CORE_DAY_STAFF_BEFORE_2C_REVIEW;
}
/* A new technologist inside their first thirty days follows the orientation rota
   instead of taking a normal post. */
function orientationFor(iso){
  const out={};
  S.activeStaff().forEach(st=>{
    const p=S.orientationPlan(st,iso);
    if(p && p.week<4 && p.benches.length) out[st.name]=p;
  });
  return out;
}
/* Night cover is its own row: one name per night, chosen from the people whose
   contract allows it. It writes the same unitRosters.night map the printed sheet
   and the dashboard already read. */
function nightModal(iso){
  if(!LS.auth.guard('edit')) return;
  const start=weekStart();
  const cover=S.nightCover(iso);
  const savedNight=S.unitNight(start,iso);
  const cur=savedNight&&(!S.unitNightIsAuto(start,iso)||cover.source!=='plan')?savedNight:cover.name||'';
  const people=S.activeStaff().filter(x=>x.nightPref!=='no'&&(x.maxNights||0)>0);
  UI.modal({title:'Night duty · '+U.fmtDate(iso),sub:'17:00 – 08:00 the next day.',width:'min(460px,100%)',
    body:'<div class="hint" style="margin-bottom:10px">'+(cover.source==='plan'?'The working plan puts <b>'+U.esc(cover.name||'nobody')+'</b> on this night. Changing it here records a by-hand override and leaves the plan alone.'
      :cover.source==='auto'?'Auto nights proposed <b>'+U.esc(cover.name)+'</b>. Changing it here records a by-hand override.'
      :cover.source==='manual'?'A by-hand override puts <b>'+U.esc(cover.name)+'</b> on this night.'
      :'No working plan covers this night — the name comes from '+(cover.source==='pattern'?'the contract pattern':'nothing yet')+'.')+'</div>'
      +'<div class="field"><label>Who is on nights</label><select class="select" id="ntPick"><option value="">— nobody assigned —</option>'
      +people.map(p=>'<option value="'+U.esc(p.name)+'"'+(p.name===cur?' selected':'')+'>'+U.esc(p.name)+' · '+U.esc(p.role)+'</option>').join('')+'</select></div>',
    foot:((['manual','auto','training-conflict','uo-conflict'].includes(cover.source)
      ||S.unitNightIsAuto(start,iso))&&S.unitNight(start,iso)?'<button class="btn" data-nt-clear>'+UI.ic('rotate-ccw',15)+'Back to the plan</button>':'')
      +'<button class="btn" data-close>Cancel</button><button class="btn primary" data-nt-save>'+UI.ic('check',15)+'Save night cover</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-nt-save]').onclick=()=>{
        const name=el.querySelector('#ntPick').value;
        if(name&&S.codeFor(name,iso)==='UO') return UI.toast('UO is unattended off. Choose different night cover.',{type:'warn'});
        if(name&&S.trainingFor(name,iso)) return UI.toast('This person is scheduled for training on this date. Choose different night cover.',{type:'warn'});
        S.commit(d=>{ d.unitRosters=d.unitRosters||{}; if(!d.unitRosters[start]) d.unitRosters[start]={weekStart:start,assignments:{}};
          const w=d.unitRosters[start]; w.night=w.night||{}; w.nightAuto=w.nightAuto||{};
          if(name) w.night[iso]=name; else delete w.night[iso]; delete w.nightAuto[iso]; },
          {action:'roster.night',entity:'unitRosters',entityId:start,detail:'Night '+U.fmtDate(iso)+' → '+(name||'unassigned')});
        close(); paint(); UI.toast(name?'Night cover set to '+name:'Night cover cleared',{type:'ok'});
      };
      const back=el.querySelector('[data-nt-clear]');
      if(back) back.onclick=()=>{
        S.commit(d=>{ const w=d.unitRosters&&d.unitRosters[start]; if(w&&w.night) delete w.night[iso]; if(w&&w.nightAuto) delete w.nightAuto[iso]; },
          {action:'roster.night.clear',entity:'unitRosters',entityId:start,detail:'Night '+U.fmtDate(iso)+' returned to the working plan'});
        close(); paint(); UI.toast('Back to the working plan — '+cover.name,{type:'ok'});
      };
    }});
}
function autoAllocate(){
  if(!LS.auth.can('edit')&&!LS.auth.guard('roster_generate')) return;
  const start=weekStart(), dates=S.weekDates(start), mkOf=String(start).slice(0,7);
  const rules=benchPlan();
  let posts=0, servicesFilled=0, skipped=0, reservePosts=0, cleared=0, split=0, reallocatedBioSerPairs=0, weekendCleared=0, weekendKept=0;
  const openNames=[], overLimit=dates.filter(iso=>needsSecondCallReview(iso));
  S.commit(d=>{
    d.unitRosters=d.unitRosters||{}; if(!d.unitRosters[start]) d.unitRosters[start]={weekStart:start,assignments:{}};
    const w=d.unitRosters[start];
    w.overrides=w.overrides||{}; w.auto=w.auto||{};
    const altTally={};
    dates.forEach(iso=>{
      if(overLimit.includes(iso)) return; /* review 2C above six non-reserve day staff; preserve existing allocations */
      /* ——— a Saturday, a Sunday or a public holiday ———
         The plan carries one duty for the whole unit, so the service grid is left
         blank: whoever the plan puts on the day works the unit, and the day is
         named under the grid and on the printed week. An allocation written here by
         an earlier pass is withdrawn; one written by hand is kept and counted, so
         the manager can see what he set himself. */
      if(weekendish(iso)){
        const day=w.assignments[iso]||{};
        const prev=w.auto[iso]||{};
        Object.keys(day).forEach(b=>{
          if(isTemperatureTask(b)) return;
          if(prev[b]===day[b]&&!(w.overrides[iso]||{})[b]){ delete day[b]; weekendCleared++; }
          else weekendKept++;
        });
        w.auto[iso]=Object.fromEntries(Object.entries(prev).filter(([b])=>isTemperatureTask(b)));
        return;
      }
      const {duty,core,alone}=dutyContext(iso);
      const n=core.length;                                   /* reserve threshold excludes manager */
      const total=duty.length;
      const groups=postGroupsFor(total,n);
      w.assignments[iso]=w.assignments[iso]||{};
      const day=w.assignments[iso];
      const ovr=w.overrides[iso]||{};
      /* A re-run reflects today's post list: the previous automatic pass is taken
         back, while manual allocations and recorded overrides stay put. */
      const prevAuto=w.auto[iso]||{};
      Object.keys(prevAuto).forEach(b=>{ if(!isTemperatureTask(b)&&day[b]===prevAuto[b] && !ovr[b]){ delete day[b]; cleared++; } });
      w.auto[iso]=Object.fromEntries(Object.entries(prevAuto).filter(([b])=>isTemperatureTask(b)));
      /* A legacy allocator may have left both benches on one saved name without
         auto markers. When today's staffing model calls them separate posts, reopen
         that unoverridden pair so Auto-allocate can assign each one independently.
         Explicit per-service overrides remain untouched. */
      const bioSerSeparate=groups.some(g=>g.services.length===1&&g.services[0]==='Biochemistry')
        &&groups.some(g=>g.services.length===1&&g.services[0]==='Serology');
      if(bioSerSeparate&&day.Biochemistry&&day.Biochemistry===day.Serology
         &&!ovr.Biochemistry&&!ovr.Serology){
        delete day.Biochemistry; delete day.Serology;
        delete w.auto[iso].Biochemistry; delete w.auto[iso].Serology;
        reallocatedBioSerPairs++;
      }
      const held=()=>U.uniq(Object.keys(day).filter(b=>!isTemperatureTask(b)).map(b=>day[b]).filter(Boolean));
      const placedOn=bench=>day[bench]||'';
      const gateFor=(name,bench)=>{
        if(total>2&&((bench==='Parasitology'&&day.Reception===name)||(bench==='Reception'&&day.Parasitology===name))) return {ok:false,why:'Reception and Parasitology must be separate'};
        const group=groups.find(g=>g.services.includes(bench));
        const requiredGroup=group&&(total<=3||group.services.includes('Parasitology')&&group.services.includes('TB/Molecular'));
        if(requiredGroup&&group.services.some(b=>day[b]&&day[b]!==name)) return {ok:false,why:'Combined post already has another person'};
        return gate(rules[name],bench,{alone,override:!!ovr[bench]});
      };
      const mayWorkAll=(name,services)=>services.every(b=>gateFor(name,b).ok);
      const reserveOf=name=>!!(rules[name]&&rules[name].reserve);
      const rankFor=(name,services)=>{
        const r=rules[name]||{home:'',alt:'',altMax:0,rare:[],reserve:false};
        if(r.reserve) return 70;
        if(services.indexOf(r.home)>=0) return 0;
        if(!r.home && !r.alt) return 20;
        if(services.indexOf(r.alt)>=0){
          const used=services.reduce((a,b)=>a+(altUsedThisMonth(name,b,mkOf)+(altTally[name+'|'+b]||0)),0);
          return used<(r.altMax||0)?10:35;
        }
        if((r.rare||[]).some(b=>services.indexOf(b)>=0)) return 40;
        return 50;
      };
      const write=(bench,who)=>{
        day[bench]=who.name; w.auto[iso][bench]=who.name;
        const r=rules[who.name]||{};
        if(r.alt&&(r.alt===bench)) altTally[who.name+'|'+bench]=(altTally[who.name+'|'+bench]||0)+1;
      };
      /* one post = one person covering every bench in it */
      const assignPost=(post,who)=>{
        post.services.forEach(b=>{ if(!placedOn(b)) write(b,who); });
        posts++; servicesFilled+=post.services.filter(b=>day[b]===who.name).length;
        if(reserveOf(who.name)) reservePosts++;
        if(post.services.length>1) split++;
      };
      const freePool=()=>{ const used=held(); return duty.filter(x=>used.indexOf(x.name)<0); };
      /* Kelvin remains in the candidate pool, but his reserve limit blocks him once
         more than two other staff are on duty; do not hard-code him out by name. */
      const mayBeOnPlan=x=>reserveAllowed(rules[x.name]||{},reserveCount(rules[x.name],{duty,core}));
      const couldCover=(x,post)=>mayBeOnPlan(x)&&post.services.every(b=>gateFor(x.name,b).ok);
      const openPost=g=>g.services.some(b=>!placedOn(b));

      /* 0 — the orientation rota comes first: a new technologist works the benches
             their week names, and is not handed a normal post. */
      const orient=orientationFor(iso);
      Object.keys(orient).forEach(name=>{
        const person=duty.filter(x=>x.name===name)[0];
        if(!person||!mayBeOnPlan(person)) return;
        const plan=orient[name];
        const allowed=plan.benches.filter(b=>!(total>3&&['Parasitology','TB/Molecular'].includes(b))&&rosterServices().some(sv=>sv.name===b)&&!placedOn(b)&&gateFor(name,b).ok);
        allowed.forEach(b=>write(b,person));
        w.orientation=w.orientation||{}; w.orientation[iso]=w.orientation[iso]||{};
        w.orientation[iso][name]={week:plan.week,label:plan.weekLabel,benches:plan.benches};
      });
      /* the reserve's own post on a very-few day, so he is never pushed elsewhere */
      const reservePost=groups.find(g=>g.reservePost);
      if(reservePost&&openPost(reservePost)){
        const rp=freePool().filter(x=>reserveOf(x.name)).filter(x=>couldCover(x,reservePost));
        const rp2=freePool().filter(x=>couldCover(x,reservePost));
        const who=rp[0]||rp2[0];
        if(who) assignPost(reservePost,who);
      }
      /* 2 — most-constrained person first. Someone who cannot cover a whole post
             because of a bench rule still gets the part they may work, instead of
             standing idle while every bench is handed out around them. */
      const remaining=groups.filter(g=>g!==reservePost);
      const breadth=x=>remaining.filter(g=>g.services.every(b=>!placedOn(b))&&couldCover(x,g)).length;
      const people=freePool().filter(mayBeOnPlan).sort((a,b)=>{
        const d=breadth(a)-breadth(b); if(d) return d;
        return rankFor(a.name,['Reception'])-rankFor(b.name,['Reception']);
      });
      const homeOf=x=>(rules[x.name]||{}).home||'';
      people.forEach(x=>{
        const whole=remaining.find(g=>g.services.indexOf(homeOf(x))>=0&&g.services.every(b=>!placedOn(b))&&couldCover(x,g))
          ||remaining.find(g=>g.services.every(b=>!placedOn(b))&&couldCover(x,g));
        if(whole){ assignPost(whole,x); return; }
        if(total<=3) return; /* do not split the required short-staff posts */
        /* best partial: the post where this person may work the most benches */
        let best=null, bestN=0;
        remaining.forEach(g=>{
          if(g.services.includes('Parasitology')&&g.services.includes('TB/Molecular')) return;
          const allowed=g.services.filter(b=>!placedOn(b)&&gateFor(x.name,b).ok);
          if(allowed.length>bestN){ bestN=allowed.length; best={g,allowed}; }
        });
        if(best&&bestN){
          best.allowed.forEach(b=>write(b,x));
          servicesFilled+=bestN;
          if(bestN>1) split++;
        }
      });
      /* 3 — everyone has had one turn; a second post only if benches are still open
             and the person may work them (a truly short day). */
      if(total>3&&n<remaining.length+ (reservePost?1:0)){
        remaining.forEach(g=>{
          const open=g.services.filter(b=>!placedOn(b));
          if(!open.length) return;
          const cand=freePool().concat(duty.filter(y=>held().indexOf(y.name)>=0))
            .filter(y=>mayBeOnPlan(y)&&open.every(b=>gateFor(y.name,b).ok))
            .sort((a,b)=>rankFor(a.name,open)-rankFor(b.name,open));
          if(cand.length){ open.forEach(b=>write(b,cand[0])); servicesFilled+=open.length; }
        });
      }
      /* 3 — the manager never sits on a day that carries more than his threshold. */
      Object.keys(day).forEach(bench=>{
        const who=day[bench]; if(isTemperatureTask(bench)||!who||ovr[bench]) return;
        if(reserveOf(who)&&!reserveAllowed(rules[who],reserveCount(rules[who],{duty,core}))&&w.auto[iso][bench]===who){ delete day[bench]; delete w.auto[iso][bench]; cleared++; }
      });
      /* ——— every bench gets a name ———
         One person may hold more than one bench: with four people on duty and seven
         services, the department covers the services by sharing them, not by leaving
         five empty. Each open bench goes to the person on duty who may work it and
         is carrying the fewest benches already; only a bench nobody on duty is
         allowed to work is left open, and then it is named in the message rather
         than counted as a silent skip. */
      const benchCount={};
      Object.keys(day).forEach(b=>{ if(isTemperatureTask(b))return; const n=day[b]; if(n) benchCount[n]=(benchCount[n]||0)+1; });
      rosterServices().forEach(sv=>{
        if(placedOn(sv.name)) return;
        const g=groups.find(g=>g.services.includes(sv.name));
        const group=g&&(total<=3||g.services.includes('Parasitology')&&g.services.includes('TB/Molecular'))?g:null;
        const cand=duty.filter(x=>mayBeOnPlan(x)&&gateFor(x.name,sv.name).ok&&(!group||group.services.every(b=>gateFor(x.name,b).ok)))
          .sort((a,b)=>(benchCount[a.name]||0)-(benchCount[b.name]||0)
            ||rankFor(a.name,[sv.name])-rankFor(b.name,[sv.name])
            ||String(a.name).localeCompare(String(b.name)));
        const who=cand[0];
        if(who){ write(sv.name,who); benchCount[who.name]=(benchCount[who.name]||0)+1; servicesFilled++; }
        else openNames.push(sv.name+' · '+U.DOWL[U.dow(iso)]+' '+U.parseISO(iso).getDate());
      });
      skipped+=rosterServices().filter(sv=>!placedOn(sv.name)).length;
    });
  },{action:'roster.allocate.auto',entity:'unitRosters',entityId:start,
     detail:'Auto-allocation by staffing and bench rules, week of '+start
       +(reallocatedBioSerPairs?'; reopened '+reallocatedBioSerPairs+' saved same-staff Biochemistry/Serology pair'+(reallocatedBioSerPairs===1?'':'s'):'' )});
  paint();
  const bits=[servicesFilled+' benches covered in '+posts+' posts'];
  if(split) bits.push(split+' post'+(split===1?'':'s')+' combining two benches');
  if(reservePosts) bits.push('manager on '+reservePosts+' post'+(reservePosts===1?'':'s'));
  if(cleared) bits.push(cleared+' auto slot'+(cleared===1?'':'s')+' withdrawn by a bench rule');
  if(reallocatedBioSerPairs) bits.push(reallocatedBioSerPairs+' saved combined Bio/Ser pair'+(reallocatedBioSerPairs===1?'':'s')+' reallocated');
  if(weekendCleared) bits.push(weekendCleared+' weekend cell'+(weekendCleared===1?'':'s')+' cleared — the unit runs as one duty there');
  if(weekendKept) bits.push(weekendKept+' weekend cell'+(weekendKept===1?'':'s')+' kept from a by-hand allocation');
  if(overLimit.length) bits.push('Review 2C before allocating: '+overLimit.map(U.fmtDateShort).join(', '));
  if(skipped) bits.push(skipped+' left open: '+U.uniq(openNames).join(', '));
  UI.toast(bits.join(' · '),{type:skipped||overLimit.length?'warn':'ok',duration:skipped||overLimit.length?7000:5200});
}
/* ——— Nights ——————————————————————————————————————————————
   The night week has three owners, not seven:
     Mon–Wed  Patrick, or another declared three-night volunteer, when available
     Thu–Fri  a second person does two
     Sat–Sun  the weekend-only technologist, day + night, when she is not on leave
   If no authorized three-night holder is available, Mon–Wed stays open for review;
   Auto nights never falls back to someone who has not opted in. Contract limits,
   leave, and the month's night count are checked first. */
function nightEligible(dates){
  return S.activeStaff().filter(st=>{
    if(st.reserveOnly||st.pattern==='manager') return false;
    if(st.nightPref==='no'||!(st.maxNights>0)) return false;
    if(st.weekendOnly) return false;
    /* not on leave for any of the nights in question */
    const lv=dates.some(iso=>{
      const s2=S.shiftState(st,iso);
      return s2.kind==='leave'||s2.kind==='exited'||s2.kind==='training';
    });
    return !lv;
  });
}
function weekendOwner(dates){
  const wk=S.activeStaff().find(st=>st.weekendOnly&&st.status==='active');
  if(!wk) return null;
  const free=dates.every(iso=>{ const st=S.shiftState(wk,iso); return st.kind!=='leave'&&st.kind!=='exited'&&st.kind!=='training'; });
  return free?wk:null;
}
function nightsThisMonth(name,mkOf,ignoreAutoWeek){
  const db=S.db(); let n=0;
  Object.keys(db.unitRosters||{}).forEach(w=>{
    if(String(w).slice(0,7)!==mkOf) return;
    const week=db.unitRosters[w],map=week.night||{};
    Object.keys(map).forEach(iso=>{
      if(map[iso]===name&&!(w===ignoreAutoWeek&&week.nightAuto&&week.nightAuto[iso])) n++;
    });
  });
  return n;
}
function nightPlanFor(start){
  const dates=S.weekDates(start), mkOf=String(start).slice(0,7);
  const out={}, notes=[];
  /* ——— the working plan and hand overrides speak first ———
     Auto nights proposes names only for dates the plan and the by-hand override map
     leave without one. Existing assignments remain exactly as recorded; the button
     fills open dates and never replaces a manual choice. */
  const fromPlan={}, byHand={};
  dates.forEach(iso=>{ const n=S.nightCover(iso);
    if(n.source==='plan'&&n.name) fromPlan[iso]=n.name;
    else if(n.source==='manual'&&n.name&&!S.unitNightIsAuto(start,iso)) byHand[iso]=n.name;
  });
  /* A hand-entered night is an explicit override, so auto nights must never
     replace it while filling the remaining dates. */
  const fixed=Object.assign({},fromPlan,byHand);
  const open=dates.filter(iso=>!fixed[iso]);
  if(!open.length) return {map:{}, fromPlan, byHand, notes:['The working plan and by-hand overrides already name every night this week']};
  const planNote=Object.keys(fixed).length?'the plan or a by-hand override already took '+Object.keys(fixed).length+': '+U.uniq(Object.values(fixed)).join(', '):'';
  const week=Math.floor(U.parseISO(start)/86400000/7);
  const monWed=dates.slice(0,3).filter(iso=>open.indexOf(iso)>=0);
  const thuFri=dates.slice(3,5).filter(iso=>open.indexOf(iso)>=0);
  const weekend=dates.slice(5,7).filter(iso=>open.indexOf(iso)>=0);
  const pool=nightEligible(dates).filter(st=>(st.maxConsecN||0)>=2)
    .sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  /* Patrick is included by rule. Every other three-night candidate must have a
     recorded staff declaration; a contract cap or legacy threeNight flag alone is
     not consent. */
  const three=pool.filter(st=>(st.maxConsecN||0)>=3
      &&(/\bpatrick\s+ishimwe\b/i.test(String(st.name||''))||st.threeNightVolunteer===true))
    .sort((a,b)=>(a.nightRank||9)-(b.nightRank||9));
  const capOk=(st,days)=>nightsThisMonth(st.name,mkOf,start)+days<=st.maxNights;
  /* Check the complete run after this proposal, including a hand-entered or plan
     night on the edge of the block. A manual single night is not permission for
     Auto nights to extend a non-volunteer into a three-night run. */
  const projectedOwner=(iso,proposed)=>{
    if(Object.prototype.hasOwnProperty.call(proposed,iso)) return proposed[iso];
    if(Object.prototype.hasOwnProperty.call(fixed,iso)) return fixed[iso];
    const cover=S.nightCover(iso);
    if(S.weekStart(iso)===start&&cover.source==='auto'){
      const plan=S.planForMonth(String(iso).slice(0,7));
      if(plan&&(plan.dates||[]).indexOf(iso)>=0) return '';
      const pattern=S.activeStaff().find(person=>{
        const kind=S.shiftState(person,iso).kind; return kind==='night'||kind==='daynight';
      });
      return pattern?pattern.name:'';
    }
    return cover.name||'';
  };
  const canAutoTakeBlock=(st,block)=>{
    const limit=Math.min(3,Number(st&&st.maxConsecN)||0);
    if(!st||!block.length||limit<2) return false;
    const proposed=Object.assign({},out);
    block.forEach(iso=>{ proposed[iso]=st.name; });
    const owns=iso=>projectedOwner(iso,proposed)===st.name;
    return block.every(iso=>{
      let run=1,cursor=iso;
      while(run<=limit&&owns(U.addDays(cursor,-1))){ run++; cursor=U.addDays(cursor,-1); }
      cursor=iso;
      while(run<=limit&&owns(U.addDays(cursor,1))){ run++; cursor=U.addDays(cursor,1); }
      const mayTakeThree=/\bpatrick\s+ishimwe\b/i.test(String(st.name||''))||st.threeNightVolunteer===true;
      return run>=2&&run<=limit&&(run<3||mayTakeThree);
    });
  };
  const threeOrder=three.length>1&&week%3===2
    ?[three[1],three[0],...three.slice(2)]:three;
  const threePick=threeOrder.find(st=>capOk(st,monWed.length)&&canAutoTakeBlock(st,monWed))||null;
  if(monWed.length&&threePick){ monWed.forEach(iso=>{ out[iso]=threePick.name; }); notes.push('Mon–Wed · '+threePick.name); }
  else if(monWed.length) notes.push('Mon–Wed · no available three-night volunteer; review or assign by hand');
  /* two nights, Thu–Fri — a different person */
  const twoPick=pool.find(st=>st!==threePick&&st.name!==out[monWed[0]]
    &&capOk(st,thuFri.length)&&canAutoTakeBlock(st,thuFri));
  if(twoPick&&thuFri.length){ thuFri.forEach(iso=>{ out[iso]=twoPick.name; }); notes.push('Thu–Fri · '+twoPick.name); }
  else if(thuFri.length) notes.push('Thu–Fri · nobody free');
  /* the weekend, day + night */
  const wk=weekend.length?weekendOwner(weekend):null;
  if(wk&&canAutoTakeBlock(wk,weekend)){ weekend.forEach(iso=>{ out[iso]=wk.name; }); notes.push('Sat–Sun (day + night) · '+wk.name); }
  else if(wk) notes.push('Sat–Sun · weekend-only rota blocked by consecutive-night rest; review or assign by hand');
  else {
    /* she is away: a two-night bench block takes the weekend only when its full
       run remains within the holder’s limit and three-night declaration. */
    const spare=pool.find(st=>capOk(st,weekend.length)&&canAutoTakeBlock(st,weekend));
    if(spare&&weekend.length){ weekend.forEach(iso=>{ out[iso]=spare.name; }); notes.push('Sat–Sun · '+spare.name+' (weekend technologist away)'); }
    else if(weekend.length) notes.push('Sat–Sun · nobody free');
  }
  if(planNote) notes.unshift(planNote);
  return {map:out, fromPlan, open, notes};
}
function autoNights(){
  if(!LS.auth.can('edit')&&!LS.auth.guard('roster_generate')) return;
  const start=weekStart();
  const {map, notes}=nightPlanFor(start);
  if(!Object.keys(map).length){
    /* every night of the week is already on the working plan: nothing to propose,
       and nothing is written over the plan */
    UI.toast('The working plan already names every night this week — '+notes.join(' · ')+'. Use the night row to change one by hand.',{type:'info',duration:6200});
    return;
  }
  S.commit(d=>{
    d.unitRosters=d.unitRosters||{}; if(!d.unitRosters[start]) d.unitRosters[start]={weekStart:start,assignments:{}};
    const w=d.unitRosters[start]; w.night=w.night||{}; w.nightAuto=w.nightAuto||{};
    S.weekDates(start).forEach(iso=>{
      if(w.nightAuto[iso]){ delete w.night[iso]; delete w.nightAuto[iso]; }
    });
    S.weekDates(start).forEach(iso=>{
      if(map[iso]){ w.night[iso]=map[iso]; w.nightAuto[iso]=true; }
    });
  },{action:'roster.night.auto',entity:'unitRosters',entityId:start,
     detail:'Night cover planned for the days the plan leaves open: '+notes.join(' · ')});
  paint();
  const incomplete=notes.some(note=>/no available three-night volunteer|nobody free|blocked by consecutive-night rest/.test(note));
  UI.toast('Nights planned for the days the plan leaves open · '+notes.join(' · '),
    {type:incomplete?'warn':'ok',duration:6200});
}
function printWeek(){
  if(!sheetsReady()) return ensureSheets().then(sh=>{ if(sh) printWeek(); });
  SH.printSVG(SH.weeklySVG(weekData()),{title:'Weekly unit roster — week of '+U.fmtDateShort(weekStart())});
  S.audit({action:'roster.print.week',entity:'unitRosters',entityId:weekStart(),detail:'Printed weekly roster week of '+weekStart()}); S.save();
}
/* Warning only: a signed working plan must not be silently rewritten to guess a
   replacement. Dates before today are never changed, and an unavailable night is
   explicitly called out for review. */
function trainingImpactCard(){
 const p=plan();if(!p)return '';const today=U.todayISO(),db=S.db();const items=[];
 (p.dates||[]).forEach((iso,di)=>{if(iso<today)return;
  const sessions=(db.trainings||[]).filter(t=>!t.deleted&&!/^(cancelled|canceled|postponed)$/i.test(t.status||'')&&t.start&&iso>=t.start&&iso<=String(t.end||t.start));
  if(!sessions.length)return;
  const attendees=new Set(sessions.flatMap(t=>t.attendees||[]));
  const affected=(p.staff||[]).filter(row=>{const person=S.staffById(row.id)||S.staffByName(row.name);return person&&attendees.has(person.id);});
  if(!affected.length)return;
  const affectedNames=affected.map(r=>r.name), originalNights=affected.filter(r=>['N','DN'].includes((r.codes||[])[di])).map(r=>r.name);
  const manual=S.unitNight(S.weekStart(iso),iso);if(manual&&affectedNames.includes(manual)&&!originalNights.includes(manual))originalNights.push(manual+' (manual night)');
  const missing=affected.filter(r=>(r.codes||[])[di]!=='TR');
  const leaveConflicts=affected.filter(r=>S.leaveFor(S.staffById(r.id)||S.staffByName(r.name),iso));
  let days=0, nights=0;(p.staff||[]).forEach(row=>{const st=S.staffById(row.id)||S.staffByName(row.name);if(!st||attendees.has(st.id)||S.leaveFor(st,iso))return;const c=(row.codes||[])[di];if(['D','DN'].includes(c))days++;if(['N','DN'].includes(c))nights++;});
  if(manual){const st=S.staffForWho?S.staffForWho(manual,iso):S.staffByName(manual);nights=st&&!attendees.has(st.id)&&!S.leaveFor(st,iso)?1:0;}
  const needed=required(iso).day;
  if(!missing.length&&!originalNights.length&&!leaveConflicts.length&&nights>0&&days>=needed)return;
  items.push({iso,affectedNames,originalNights,leaveConflicts:leaveConflicts.map(r=>r.name),days,needed,missingNight:nights===0});
 });
 if(!items.length)return '';
 return '<div class="hint" role="status" style="margin-bottom:14px"><b>Training conflicts require plan review</b> · Some training dates, leave conflicts or night assignments need review. The warning does not automatically revise the plan or reassign nights.<details><summary>'+items.length+' affected day'+(items.length===1?'':'s')+' · show dates and coverage</summary>'+items.map(x=>'<div class="small" style="margin-top:6px">'+U.esc(U.fmtDate(x.iso))+' · training: '+x.affectedNames.map(U.esc).join(', ')+(x.originalNights.length?' · <b>night assignment affected — check replacement: '+x.originalNights.map(U.esc).join(', ')+'</b>':'')+(x.leaveConflicts.length?' · <b>overlaps leave: '+x.leaveConflicts.map(U.esc).join(', ')+'</b>':'')+(x.missingNight?' · <b>no night cover identified</b>':'')+' · '+x.days+' day staff remain before adjustments (required '+x.needed+')</div>').join('')+'</details></div>';
}
function paint(){ sheetSVG=null;

  /* the header carries the month label and the plan pill, so it has to be redrawn
     every time the month changes — otherwise Next / Previous moved the plan but the
     label kept the month the page was opened on */
  const head=rootEl.querySelector('#roHead');
  if(head) head.innerHTML=header();
  const host=rootEl.querySelector('#roBody'); if(!host) return;
  const content=(view==='sheet'?sheetView():view==='grid'?gridView():view==='week'?weekView():view==='services'?servicesView():view==='fairness'?fairnessView():swapsView());
  const training=trainingImpactCard();
  host.innerHTML=content+'<div class="roster-insights" data-roster-insights>'+
    (training?'<details><summary>Training conflicts · review</summary>'+training+'</details>':'')+
    '<details><summary>Day coverage and comparison</summary>'+coverageReview()+'</details>'+
    '<details><summary>Second call · 2C</summary>'+secondCallCard()+'</details>'+
    '<details><summary>Public holidays</summary>'+holidayReview()+'</details></div>';
  U.$$('[data-view]',rootEl).forEach(b=>b.classList.toggle('on',b.dataset.view===view));
  wireBody();
}
function collision(p,si,fromDi,toDi){
  const s=p.staff[si]; const cap=((s.id!=null&&S.staffById(s.id))||S.staffByName(s.name)||{}).maxConsecN||3;
  const codes=p.staff.map(st=>st.codes.slice());
  const tmp=codes[si][toDi]; codes[si][toDi]=codes[si][fromDi]; codes[si][fromDi]=tmp;
  let run=1, i=toDi-1; while(i>=0&&codes[si][i]==='N'){ run++; i--; }
  i=toDi+1; while(i<codes[si].length&&codes[si][i]==='N'){ run++; i++; }
  if(codes[si][toDi]==='N' && run>cap) return 'That would give '+s.name+' '+run+' consecutive nights (cap '+cap+').';
  const cov={};
  p.dates.forEach((iso,di)=>{ let day=0,night=0; codes.forEach(c=>{ const v=c[di]; if(v==='D'||v==='DN')day++; if(v==='N'||v==='DN')night++; }); cov[iso]={day,night}; });
  const iso=p.dates[fromDi], r=required(iso);
  if(cov[iso].day<r.day || cov[iso].night<r.night) return 'Moving this shift would leave '+U.fmtDateShort(iso)+' below minimum coverage ('+cov[iso].day+' day / '+cov[iso].night+' night).';
  return null;
}
function assign(si,di,code){
  if(!LS.auth.guard('edit')) return [];
  const p=plan(); if(!p) return []; const s=p.staff[si];let autoOffs=[];
  S.commit(d=>{ const pl=d.workingPlans[mk].primary; pl.staff[si].codes[di]=code;
    if(code==='N'||code==='DN')autoOffs=autoFillPostNightOffs(pl,[{si,di}]);
    pl.meta.draft=true; pl.meta.edited=U.nowISO(); },
    {action:'roster.assign',entity:'workingPlans',entityId:mk,
     detail:s.name+' · '+U.fmtDate(p.dates[di])+' → '+(code||'blank')+(code==='N'||code==='DN'?' · eligible post-night rest checked':'')});
  paint();
  return autoOffs;
}
/* One click, a run of days: the same code written from the cell you touched
   forward, never over a day the leave register already holds for somebody else's
   leave. A run stops at the end of the plan. */
function fillRun(si,di,code,n){
  if(!LS.auth.guard('edit')) return;
  const p=plan(); if(!p) return; const s=p.staff[si];
  const cells=[];
  for(let k=di;k<p.dates.length && cells.length<n;k++){
    const iso=p.dates[k];
    const lv=S.leaveCodeFor(s.name,iso);
    if(lv && lv!==code){ continue; }            // somebody else's leave stays put
    cells.push(k);
  }
  if(!cells.length) return UI.toast('No day here can take '+code+' — the leave register fills them',{type:'warn'});
  let autoOffs=[];
  S.commit(d=>{ const pl=d.workingPlans[mk].primary;
    cells.forEach(k=>{ pl.staff[si].codes[k]=code; });
    if(code==='N'||code==='DN')autoOffs=autoFillPostNightOffs(pl,cells.map(k=>({si,di:k})));
    pl.meta.draft=true; pl.meta.edited=U.nowISO(); },
    {action:'roster.assign.run',entity:'workingPlans',entityId:mk,
     detail:s.name+' · '+cells.length+' × '+code+' from '+U.fmtDate(p.dates[di])+(code==='N'||code==='DN'?' · eligible post-night rest checked':'')});
  paint();
  UI.toast(code+' × '+cells.length+' · '+U.fmtDate(p.dates[di])+' onwards'+postNightOffNote(autoOffs),{type:'ok'});
}
/* The annual-leave plan is the authority the working plan reads. This writes every
   block in the register onto the cells it covers, so a month can be brought up to
   date without deciding anything twice — a hand edit made afterwards still wins,
   because this only runs when it is asked to. */
function fillLeaves(){
  if(!LS.auth.guard('edit')) return;
  const p=plan();
  if(!p) return UI.toast('There is no plan for '+U.monthLabel(mk||U.monthKey())+' to fill',{type:'warn'});
  let written=0;
  S.commit(d=>{
    const pl=d.workingPlans[mk].primary;
    (pl.staff||[]).forEach(row=>{
      p.dates.forEach((iso,di)=>{
        const lv=S.leaveCodeFor(row.name,iso);
        if(lv && row.codes[di]!==lv){ row.codes[di]=lv; written++; }
      });
    });
    pl.meta.leaveFilled=U.nowISO();
  },{action:'roster.leave.fill',entity:'workingPlans',entityId:mk,
     detail:'Leave register written onto the plan · '+written+' cells'});
  paint();
  UI.toast(written?('Leave register written onto the plan · '+written+' cells'):'The plan already shows every leave in the register',{type:written?'ok':'info'});
}
function shiftPicker(si,di){
  const p=plan(); if(!p) return; const s=p.staff[si]; const cur=s.codes[di],missingNight=coverage(p)[p.dates[di]].night===0;
  /* the one-click runs: a block of days, a block of nights, and the annual-leave
     blocks the plan book is written in — ten, fifteen, twenty, thirty */
  const quick=[
    ['D',2,'2 days'],['D',3,'3 days'],['N',2,'2 nights'],['N',3,'3 nights'],
    ['AL',10,'AL · 10'],['AL',15,'AL · 15'],['AL',20,'AL · 20'],['AL',30,'AL · 30']
  ];
  UI.modal({title:s.name,sub:U.fmtDateLong(U.parseISO(p.dates[di]))+' · current shift '+(cur||'—'),
    body:(missingNight?'<div class="missing-night-edit" role="alert" data-missing-night-edit><b>NO NIGHT COVER ON THIS DATE</b><span>No N or DN shift is assigned. This date is highlighted blood red until night duty is recorded.</span></div>':'')
      +'<div class="row wrap gap-sm" style="margin-bottom:10px">'
      +quick.map(([c,n,l])=>'<button class="btn xs" data-run="'+c+'" data-n="'+n+'"><span class="shift-code '+c+'" style="margin-right:5px">'+c+'</span>'+l+'</button>').join('')
      +'<button class="btn xs" data-off-run="2">OFF · 2 consecutive days</button><button class="btn xs" data-off-run="3">OFF · 3 consecutive days</button>'
      +'</div><div data-off-review hidden style="margin-bottom:12px;padding:12px;border:1px solid var(--border);border-radius:8px"><p data-off-details></p><p class="hint">Review coverage before saving. Existing shifts shown above will be replaced; leave is protected.</p><button class="btn primary sm" data-off-confirm>Confirm offs</button> <button class="btn sm" data-off-cancel>Cancel offs</button></div><p role="alert" data-off-error></p>'
      +'<div class="xs faint" style="margin-bottom:8px">Other quick runs write the whole run from this day forward. Annual leave fills fifteen days at a time, so a ten, twenty or thirty-day block is a click plus an adjustment.</div>'
      +'<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:7px">'
        +'<button class="choice '+(cur?'':'on')+'" data-code=""><span class="shift-code" style="color:var(--text-faint);background:transparent;border-color:var(--border)">·</span><span class="grow"><span class="ct">Blank · at home, nothing written</span></span></button>'
        +CODES.map(([c,l])=>'<button class="choice '+(cur===c?'on':'')+'" data-code="'+c+'"><span class="shift-code '+c+'">'+c+'</span><span class="grow"><span class="ct">'+l+'</span></span></button>').join('')+'</div>'
      +'<div class="hint" style="margin-top:10px">A blank cell says the person is at home and leaves the square clean — use it to take a name off a weekend without writing anything that is not a rest day.</div>'
      +'<div class="hint" style="margin-top:12px">Review the working plan and coverage after editing. Changes are recorded in the audit trail.</div>',
    foot:'<button class="btn" data-close>Close</button>',
    onMount:(el)=>{
      let offReview=null;
      const review=el.querySelector('[data-off-review]'),error=el.querySelector('[data-off-error]');
      el.querySelectorAll('[data-off-run]').forEach(b=>b.onclick=()=>{
        error.textContent='';review.hidden=true;offReview=null;
        const count=Number(b.dataset.offRun),current=plan();
        if(!LS.auth.guard('edit')||!current||!current.staff[si]||current.staff[si].name!==s.name)return;
        if(di+count>current.dates.length){error.textContent='These consecutive days cross the end of this monthly plan. Edit the next month separately.';return;}
        const dates=current.dates.slice(di,di+count),codes=current.staff[si].codes.slice(di,di+count);
        if(dates.some((date,i)=>i>0&&date!==U.addDays(dates[i-1],1))){error.textContent='The plan does not contain consecutive dates; no changes were made.';return;}
        if(dates.some((date,i)=>S.leaveCodeFor(s.name,date)||['AL','ML','PL','SL','CL','BE'].includes(codes[i]))){error.textContent='A selected day contains leave or is before employment. No changes were made.';return;}
        offReview={month:mk,dates,codes};
        el.querySelector('[data-off-details]').innerHTML='<strong>Set '+count+' consecutive OFF days for '+U.esc(s.name)+'?</strong><br>'+dates.map((date,i)=>U.esc(U.fmtDate(date))+' · '+U.esc(codes[i]||'blank')+' → OFF').join('<br>');
        review.hidden=false;
      });
      el.querySelector('[data-off-cancel]').onclick=()=>{offReview=null;review.hidden=true;};
      el.querySelector('[data-off-confirm]').onclick=()=>{
        const current=plan(),saved=offReview;
        if(!saved||!LS.auth.guard('edit'))return;
        if(mk!==saved.month||!current||!current.staff[si]||current.staff[si].name!==s.name||saved.dates.some((date,i)=>current.dates[di+i]!==date||current.staff[si].codes[di+i]!==saved.codes[i]||S.leaveCodeFor(s.name,date))){error.textContent='The plan or leave changed. Reopen the shift and review again; nothing was changed.';review.hidden=true;offReview=null;return;}
        S.commit(d=>{const pl=d.workingPlans[saved.month].primary;saved.dates.forEach((_,i)=>{pl.staff[si].codes[di+i]='OFF';});pl.meta.draft=true;pl.meta.edited=U.nowISO();},
          {action:'roster.assign.run',entity:'workingPlans',entityId:saved.month,detail:s.name+' · '+saved.dates.length+' consecutive OFF days from '+saved.dates[0]});
        UI.closeTop();paint();UI.toast(saved.dates.length+' consecutive OFF days saved · review coverage',{type:'ok'});
      };
      el.querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>{ fillRun(si,di,b.dataset.run,+b.dataset.n); UI.closeTop(); });
      el.querySelectorAll('[data-code]').forEach(b=>b.onclick=async()=>{
        const code=b.dataset.code;
        /* An annual leave is never one cell: the department takes it in blocks, so
           tapping AL writes the next fifteen days and the block is then trimmed or
           extended. If the plan cannot be read, this is the fallback that still
           leaves a complete block on the sheet. */
        if(code==='2C'){
          if(secondCallExcluded(s)){error.textContent='Aurelie is excluded from second call. No shift was changed.';return;}
          const date=p.dates[di],before=cur,month=mk;
          if(S.leaveCodeFor(s.name,date)||S.trainingFor(s.name,date)||['AL','ML','PL','SL','CL','AA','WD','TR','BE'].includes(before)){error.textContent='Leave, training or before-employment entries cannot be replaced with 2C here.';return;}
          const others=(p.staff||[]).filter((row,i)=>i!==si&&(row.codes||[])[di]==='2C').map(row=>row.name);
          const ok=await UI.confirm({title:'Set second call?',body:'<p>'+U.esc(s.name)+' · '+U.esc(U.fmtDate(date))+' · '+U.esc(before||'blank')+' → 2C</p><p>At home near the hospital, not day cover. This is a manual override; review staffing, night shifts and service allocations.</p>'+(others.length?'<p>Already marked 2C on this date: '+others.map(U.esc).join(', ')+'. This will add another second call, not replace them.</p>':''),confirm:'Set 2C'});
          if(!ok)return;const now=plan();
          if(mk!==month||!now||now.dates[di]!==date||!now.staff[si]||now.staff[si].name!==s.name||now.staff[si].codes[di]!==before||S.leaveCodeFor(s.name,date)||S.trainingFor(s.name,date)){error.textContent='The plan or leave changed; reopen the shift and review again.';return;}
          assign(si,di,'2C');UI.closeTop();UI.toast('Second call saved · review coverage',{type:'ok'});return;
        }
        if(code==='AL'){ fillRun(si,di,'AL',15); UI.closeTop(); UI.toast('Annual leave · 15 days filled from '+U.fmtDate(p.dates[di]),{type:'ok'}); return; }
        if(!code){ assign(si,di,''); UI.closeTop(); UI.toast('Cell cleared · at home, nothing written',{type:'ok'}); return; }
        const autoOffs=assign(si,di,code); UI.closeTop(); UI.toast('Shift updated · coverage recalculated'+postNightOffNote(autoOffs),{type:'ok'});
      });
    }});
}
function patternsModal(){
  const templates=[['D-D-D-D-D · OFF OFF','Standard 5-day'],['D-D-N-N-OFF','Two days, two nights'],['D-D-D-N-N-OFF-OFF','Three days, two nights'],['N-N-OFF-OFF','Two nights only'],['Wkend','Weekend day + night'],['AL-AL-AL-AL-AL','Leave block']];
  UI.modal({title:'Shift-pattern templates',sub:'Apply a repeating cycle to a staff member or the whole unit. Leave always wins.',width:'min(620px,100%)',
    body:'<div class="field" style="margin-bottom:12px"><label>Apply to</label><select class="select" id="patWho"><option value="__all">Entire unit</option>'+S.activeStaff().map(s=>'<option value="'+s.name+'">'+U.esc(s.name)+'</option>').join('')+'</select></div>'
      +'<div style="display:flex;flex-direction:column;gap:6px">'+templates.map(([pat,lbl],i)=>'<label class="choice"><input type="radio" name="patTpl" value="'+i+'" '+(i===0?'checked':'')+' style="accent-color:#C9A84C"><span class="grow"><span class="ct mono" style="font-size:11.5px">'+pat+'</span><span class="cs" style="display:block">'+lbl+'</span></span></label>').join('')+'</div>'
      +'<div class="hint" style="margin-top:10px">Templates only fill days that are not blocked by approved leave. Conflicts are reported before writing.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-apply>'+UI.ic('check',15)+'Apply template</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-apply]').onclick=()=>{
        if(!LS.auth.guard('edit')) return;
        const who=el.querySelector('#patWho').value; const tpl=templates[[...el.querySelectorAll('input[name=patTpl]')].findIndex(x=>x.checked)][0];
        const seq=tpl.split('-').filter(x=>!/^\s*OFF OFF$/.test(x));
        const codes=seq.length?seq:['D'];
        if(!plan()){ close(); return UI.toast('Create or import this month before applying a pattern',{type:'warn'}); }
        let autoOffs=[];
        S.commit(d=>{
          const pl=d.workingPlans[mk].primary; if(!pl) return;
          pl.staff.forEach((s,si)=>{ if(who!=='__all'&&s.name!==who) return;
            /* a pattern never paints over a leave, a training, a second call or a day recorded as
               an unattended off — those are decisions somebody made */
            s.codes=s.codes.map((c,i)=>{ if(S.isLeaveCode(c)||c==='TR'||c==='UO'||c==='2C') return c; return codes[i%codes.length]; });
            autoOffs=autoOffs.concat(autoFillPostNightOffs(pl,s.codes.map((c,di)=>({si,di}))));
          });
          pl.meta.generated=false; pl.meta.pattern=tpl;
        },{action:'roster.pattern',entity:'workingPlans',entityId:mk,detail:'Applied pattern '+tpl+' to '+(who==='__all'?'entire unit':who)+' · eligible post-night rest checked'});
        close(); UI.toast('Pattern applied · review coverage'+postNightOffNote(autoOffs),{type:'ok'}); paint();
      };
    }});
}
function swapModal(){
  const p=plan(); if(!p) return UI.toast('No working plan for this month — create one first',{type:'warn'});
  UI.modal({title:'Request a shift swap',sub:'Sent to the Laboratory Manager for approval.',
    body:'<div class="form-grid"><div class="field"><label>From staff</label><select class="select" id="swFrom">'+p.staff.map(s=>'<option>'+U.esc(s.name)+'</option>').join('')+'</select></div>'
     +'<div class="field"><label>To staff</label><select class="select" id="swTo">'+p.staff.slice().reverse().map(s=>'<option>'+U.esc(s.name)+'</option>').join('')+'</select></div>'
     +'<div class="field span2"><label>Shift date</label><select class="select" id="swDate">'+p.dates.filter(d=>d>=U.todayISO()).slice(0,21).map(d=>'<option value="'+d+'">'+U.fmtDate(d)+' · '+U.DOWL[U.dow(d)]+'</option>').join('')+'</select></div>'
     +'<div class="field span2"><label>Reason</label><textarea class="textarea" id="swReason" placeholder="Clinical cover, family, training…"></textarea></div></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-send>'+UI.ic('send',15)+'Submit request</button>',
    onMount:(el,close)=>{ el.querySelector('[data-send]').onclick=()=>{
      const from=el.querySelector('#swFrom').value,to=el.querySelector('#swTo').value,date=el.querySelector('#swDate').value;
      S.commit(d=>{ d.swaps=d.swaps||[]; d.swaps.unshift({id:U.uid('sw'),from,to,date,by:LS.auth.user.name,at:U.nowISO(),status:'Pending',reason:el.querySelector('#swReason').value}); },
        {action:'roster.swap.request',entity:'workingPlans',detail:from+' ↔ '+to+' · '+date});
      close(); view='swaps'; rememberRouteState(); paint(); UI.toast('Swap request submitted for approval',{type:'ok'});
    }; }});
}

/* ——— Official sheet: preview and export (PNG · PDF · XLSX) ————————— */
function monthSheetPlan(){
  const p=plan();
  const key=mk||U.monthKey();
  // Attach visual reference metadata without writing it into the stored plan.
  const source=p||{label:U.monthLabel(key),dates:U.monthRange(key),staff:S.activeStaff().map(s=>({name:s.name,id:s.id,codes:[]})),
    meta:{period:U.monthLabel(key),date:U.todayISO(),fy:U.fyLabel(),official:false,draft:true}};
  const holidays={}; (source.dates||[]).forEach(iso=>{const h=displayHoliday(iso);if(h) holidays[iso]=h.name;});
  return Object.assign({},source,{displayHolidays:holidays});
}
function monthSheetName(){
  const p=plan();
  const key=(p&&p.meta&&p.meta.period)?p.meta.period:(mk||U.monthKey());
  return 'working-plan-'+(key||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
}
function openMonthSheet(){
  if(!sheetsReady()) return ensureSheets().then(sh=>{ if(sh) openMonthSheet(); });
  const p=plan();
  const svg=SH.monthlySVG(monthSheetPlan());
  const filename=monthSheetName();
  UI.modal({title:'Working plan sheet — '+(p?(p.meta&&p.meta.period)||p.label:'no plan stored'),sub:'PNG, PDF and print follow this A4 preview. XLSX uses spreadsheet styling.',width:'min(1180px,96vw)',
    body:'<div class="sheet-preview-scroll" role="region" aria-label="Scrollable working-plan sheet preview" tabindex="0" style="border:1px solid var(--border);border-radius:10px;overflow:auto;background:#fff;max-height:60vh">'+fitSVG(svg)+'</div>'
      +(p?'':'<div class="hint" style="margin-top:8px">This month has no stored plan, so the sheet shows the staff register with empty days. Create or import a plan first if you need it signed.</div>'),
    foot:'<button class="btn" data-close>Close</button><button class="btn" data-export-png>'+UI.ic('image',15)+' PNG</button>'
      +'<button class="btn" data-export-pdf>'+UI.ic('file-text',15)+' PDF</button>'
      +'<button class="btn" data-export-xlsx>'+UI.ic('table-2',15)+' XLSX</button>'
      +'<button class="btn primary" data-export-print>'+UI.ic('printer',15)+' Print</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-export-png]').onclick=()=>{ close(); exportSheet('png',svg,filename); };
      el.querySelector('[data-export-pdf]').onclick=()=>{ close(); exportSheet('pdf',svg,filename); };
      el.querySelector('[data-export-xlsx]').onclick=()=>{ close(); exportSheet('xlsx',svg,filename); };
      el.querySelector('[data-export-print]').onclick=()=>{ close(); SH.printSVG(svg,{title:'Working plan — '+monthSheetName()}); };
    }});
}
async function exportSheet(fmt,svg,filename){
  if(!sheetsReady()&&!await ensureSheets()) return;
  try{
    if(fmt==='print'){ SH.printSVG(svg,{title:filename}); return; }
    UI.toast('Preparing '+fmt.toUpperCase()+'…',{type:'info',duration:1500});
    let blob,name=filename+'.'+fmt;
    if(fmt==='png') blob=await SH.toPNG(svg,2);
    else if(fmt==='pdf') blob=await SH.toPDF(svg,{scale:3});
    else blob=SH.monthlyXLSX(monthSheetPlan());
    U.download(name,blob);
    UI.toast(name+' saved',{type:'ok'});
    S.audit({action:'roster.export.'+fmt,entity:'workingPlans',entityId:mk,detail:'Working plan exported as '+fmt.toUpperCase()});
    S.save();
  }catch(e){ UI.toast('Export failed · '+(e&&e.message||e),{type:'err',duration:7000}); }
}
function openWeekSheet(){
  if(!sheetsReady()) return ensureSheets().then(sh=>{ if(sh) openWeekSheet(); });
  const data=weekData();
  const svg=SH.weeklySVG(data);
  const filename='unit-roster-'+data.weekStart;
  UI.modal({title:'Weekly unit roster — week of '+U.fmtDateShort(data.weekStart),sub:'Allocated units, weekend shading and the night shift row, on one A4 landscape page.',width:'min(1180px,96vw)',
    body:'<div class="sheet-preview-scroll" role="region" aria-label="Scrollable weekly unit roster sheet preview" tabindex="0" style="border:1px solid var(--border);border-radius:10px;overflow:auto;background:#fff;max-height:60vh">'+fitSVG(svg)+'</div>'
      +'<div class="hint" style="margin-top:8px">Night shift names are read from the working plan (a night code or a day+night code); a night entered by hand overrides the plan and is marked as such.</div>',
    foot:'<button class="btn" data-close>Close</button><button class="btn" data-wpng>'+UI.ic('image',15)+' PNG</button>'
      +'<button class="btn" data-wpdf>'+UI.ic('file-text',15)+' PDF</button>'
      +'<button class="btn" data-wxlsx>'+UI.ic('table-2',15)+' XLSX</button>'
      +'<button class="btn primary" data-wprint>'+UI.ic('printer',15)+' Print</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-wpng]').onclick=()=>{ close(); exportWeek('png',svg,filename,data); };
      el.querySelector('[data-wpdf]').onclick=()=>{ close(); exportWeek('pdf',svg,filename); };
      el.querySelector('[data-wxlsx]').onclick=()=>{ close(); exportWeek('xlsx',svg,filename,data); };
      el.querySelector('[data-wprint]').onclick=()=>{ close(); SH.printSVG(svg,{title:'Weekly unit roster'}); };
    }});
}
async function exportWeek(fmt,svg,filename,data){
  if(!sheetsReady()&&!await ensureSheets()) return;
  try{
    UI.toast('Preparing '+fmt.toUpperCase()+'…',{type:'info',duration:1500});
    let blob,name=filename+'.'+fmt;
    if(fmt==='png') blob=await SH.toPNG(svg,2);
    else if(fmt==='pdf') blob=await SH.toPDF(svg,{scale:3});
    else blob=SH.weeklyXLSX(data||weekData());
    U.download(name,blob); UI.toast(name+' saved',{type:'ok'});
    S.audit({action:'roster.export.'+fmt,entity:'unitRosters',entityId:weekStart(),detail:'Weekly roster exported as '+fmt.toUpperCase()}); S.save();
  }catch(e){ UI.toast('Export failed · '+(e&&e.message||e),{type:'err',duration:7000}); }
}
function weekData(){
  const start=weekStart(), dates=S.weekDates(start), rawAlloc=allocationOf(start), alloc={}, night={}, day={}, weekend={}, displayHolidays={};
  let trainingConflicts=0;
  dates.forEach(iso=>{
    alloc[iso]={};const ctx=dutyContext(iso),raw=rawAlloc[iso]||{};
    const mismatched=ctx.planCount>3&&raw.Parasitology&&raw['TB/Molecular']&&raw.Parasitology!==raw['TB/Molecular'];
    Object.entries(raw).forEach(([svc,name])=>{
      const r=ctx.rules[name],state=S.shiftState(name,iso);
      const blocked=S.trainingFor(name,iso)||S.codeFor(name,iso)==='UO'||state.kind==='secondcall'||(r&&r.manager&&!reserveAllowed(r,reserveCount(r,ctx)))||(mismatched&&['Parasitology','TB/Molecular'].includes(svc));
      if(!blocked)alloc[iso][svc]=name;else trainingConflicts++;
    });
    if(['training-conflict','uo-conflict'].includes(S.nightCover(iso).source))trainingConflicts++;
  });
  dates.forEach(iso=>{const h=displayHoliday(iso);if(h) displayHolidays[iso]=h.name;});
  dates.forEach(iso=>{ const n=S.nightCover(iso).name; if(n) night[iso]=n; });
  dates.forEach(iso=>{ const d=dayDutyOf(iso); if(d.length) day[iso]=d; if(weekendish(iso)) weekend[iso]=weekendLabel(iso); });
  const wRec=(S.db().unitRosters||{})[start]||{};
  return {weekStart:start,dates,services:rosterServices(),alloc,night,dayDuty:day,weekend,displayHolidays,trainingConflicts,overLimit:dates.filter(iso=>needsSecondCallReview(iso)),temperature:temperatureWeek(dates,alloc),
    overrides:wRec.overrides||{},orientation:wRec.orientation||{},planLabel:planMonthLabel(dates)};
}
/* Kept as the one call the sheet builders use; the plan does the deciding. */
function onDutyName(iso){ return S.nightCover(iso).name||''; }
function planForDate(iso){
  const e=S.db().workingPlans[String(iso).slice(0,7)];
  return e&&e.primary?e.primary:null;
}
function printRoster(){
  if(!sheetsReady()) return ensureSheets().then(sh=>{ if(sh) printRoster(); });
  const p=plan();
  if(!p) return UI.toast('Nothing to print — this month has no working plan',{type:'warn'});
  SH.printSVG(SH.monthlySVG(monthSheetPlan()),{title:'Working plan — '+(p.meta&&p.meta.period||p.label||'')});
  S.audit({action:'roster.print',entity:'workingPlans',entityId:mk,detail:'Printed roster '+p.label}); S.save();
}
/* A draft only becomes the plan in force when the department says so. Publishing
   records who published it and when, keeps the version it replaced, and is the one
   action that turns the sheet from DRAFT into the signed calendar. */
async function publishMonth(){
  if(!LS.auth.guard('approve')) return;
  const p=plan();
  if(!p) return UI.toast('There is no plan for this month to publish',{type:'warn'});
  if(p.meta&&p.meta.official) return UI.toast('This month is already published',{type:'info'});
  const s=S.settings();
  const cover=Object.keys(p.dates).length?p.dates.length:0;
  const ok=await UI.confirm({title:'Publish the plan for '+U.monthLabel(mk)+'?',
    body:'<p class="small" style="line-height:1.7">The grid becomes the plan in force for '+cover+' days: the roster, the sheet, PNG, PDF, XLSX and print all read it, and the sheet stops being marked DRAFT.</p>'
      +'<p class="small" style="margin-top:8px;line-height:1.7">It will carry <b>Prepared by '+U.esc(LS.auth.user.name)+'</b>, <b>Verified by '+U.esc(s.verified||'—')+'</b> and <b>Approved by '+U.esc(s.approved||'—')+'</b>. The version it replaces stays in the plan history and can be restored.</p>',
    confirm:'Publish plan'});
  if(!ok) return;
  S.commit(d=>{
    const e=d.workingPlans[mk]; if(!e||!e.primary) return;
    const cur=e.primary;
    e.versions=(e.versions||[]).concat([JSON.parse(JSON.stringify(cur))]);
    cur.meta=Object.assign({},cur.meta,{
      official:true, draft:false, generated:false,
      label:(cur.meta&&/^Official/.test(cur.meta.label||''))?cur.meta.label:('Official '+U.monthLabel(mk)+' — published by '+LS.auth.user.name),
      publishedBy:LS.auth.user.name, publishedAt:U.nowISO()
    });
  },{action:'roster.publish',entity:'workingPlans',entityId:mk,
     detail:'Published the plan for '+U.monthLabel(mk)+' · '+cover+' days · prepared by '+LS.auth.user.name});
  paint();
  UI.toast('Plan for '+U.monthLabel(mk)+' published',{type:'ok'});
}
function revisionModal(){
 if(!LS.auth.guard('edit'))return;const p=plan(),key=mk;if(!p)return;
 const prior=p.meta&&p.meta.revisions||[];
 // Sync can replace the plan object while this metadata-only form is open; append to the current plan when saving.
 UI.modal({title:'Working-plan revision details',sub:'Record the actual revision date and reason. This does not change any shifts or publish the plan.',body:(prior.length?'<div class="hint">'+prior.map(r=>U.esc(r.date)+' · '+U.esc(r.reason)+(r.detail?' — '+U.esc(r.detail):'')).join('<br>')+'</div>':'')+'<div class="form-grid"><div class="field"><label>Revision date</label><input class="input" type="date" id="revisionDate" value="'+U.todayISO()+'"></div><div class="field"><label>Reason</label><select class="select" id="revisionReason"><option>Training requiring multiple staff</option><option>Sick leave</option><option>Other leave</option><option>Staffing change</option><option>Service coverage</option><option>Other</option></select></div><div class="field span2"><label>Details (optional)</label><input class="input" id="revisionDetail" maxlength="120" placeholder="Explain the reason"></div></div>',foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-revision-save>Record revision</button>',onMount:(el,close)=>{el.querySelector('[data-revision-save]').onclick=()=>{if(!LS.auth.guard('edit'))return;const date=el.querySelector('#revisionDate').value,reason=el.querySelector('#revisionReason').value,detail=el.querySelector('#revisionDetail').value.trim();if(!date||!reason)return UI.toast('Enter a date and reason',{type:'warn'});const current=S.db().workingPlans&&S.db().workingPlans[key]&&S.db().workingPlans[key].primary;if(!current)return UI.toast('The working plan was removed; reopen revision details',{type:'warn'});S.commit(d=>{const latest=d.workingPlans[key]&&d.workingPlans[key].primary;if(!latest)return;const m=latest.meta=latest.meta||{};m.revisions=m.revisions||[];m.revisions.push({date,reason,detail,by:LS.auth.user.name,recordedAt:U.nowISO()});m.revised=true;},{action:'roster.revision',entity:'workingPlans',entityId:key,detail:'Revision '+date+' · '+reason+(detail?' · '+detail:'')});close();paint();UI.toast('Revision details recorded; sync pending',{type:'ok'});};}});
}
async function generateMonth(){
  if(!LS.auth.can('edit')&&!LS.auth.guard('roster_generate')) return;
  const key=mk, existing=plan();
  const official=!!(existing&&existing.meta&&existing.meta.official);
  const ok=await UI.confirm({
    title:official?'Archive and regenerate '+U.monthLabel(key)+'?':'Generate a draft plan for '+U.monthLabel(key)+'?',
    body:official
      ? 'This month holds an official plan ('+(existing.meta.label||'published')+'). Generating a draft replaces the grid in force; the current version is archived under plan versions and can be restored. Screens and print-outs will show the new draft as unsigned until you publish it.'
      : existing?'The current grid is archived first, then rebuilt from staff patterns and approved leave. Every cell stays editable.'
        :'Built from staff patterns and approved leave. Nothing is published until you review and edit it.',
    confirm:official?'Archive & regenerate':'Generate draft'});
  if(!ok) return;
  S.commit(d=>{
    d.workingPlans[key]=d.workingPlans[key]||{versions:[]};
    const cur=d.workingPlans[key].primary;
    if(cur){ d.workingPlans[key].versions=(d.workingPlans[key].versions||[]).concat([cur]); }
    /* the leave register is the authority: written over the fresh grid, so a
       carry-over, a sick block or a planned month always appears on the plan */
    d.workingPlans[key].primary=S.buildPlan(key);
  },{action:official?'roster.regenerate.official':'roster.generate',entity:'workingPlans',entityId:key,detail:(official?'Archived official plan and generated draft for ':'Draft generated for ')+U.monthLabel(key)});
  paint(); UI.toast('Draft generated · '+(plan()?plan().staff.length:0)+' staff · previous version archived',{type:'ok'});
}
function wireShiftGrid(table){
  if(!table) return;
  const clear=()=>{
    table.querySelectorAll('.day.col-focus').forEach(x=>x.classList.remove('col-focus'));
    table.querySelectorAll('tbody tr.focus-row').forEach(x=>x.classList.remove('focus-row'));
  };
  const mark=cell=>{
    clear(); if(!cell) return;
    cell.closest('tr')?.classList.add('focus-row');
    table.querySelectorAll('.day[data-di="'+cell.dataset.di+'"]').forEach(x=>x.classList.add('col-focus'));
  };
  const focus=cell=>{
    if(!cell) return;
    table.querySelectorAll('td.day[tabindex="0"]').forEach(x=>x.tabIndex=-1);
    cell.tabIndex=0; cell.focus();
  };
  table.addEventListener('focusin',e=>{const cell=e.target.closest('td.day[data-si][data-di]');if(cell)mark(cell);});
  table.addEventListener('pointerover',e=>{const cell=e.target.closest('td.day[data-si][data-di]');if(cell)mark(cell);});
  table.addEventListener('pointerleave',clear);
  table.addEventListener('keydown',e=>{
    const cell=e.target.closest('td.day[data-si][data-di]');if(!cell)return;
    const row=cell.closest('tr'), rowCells=[...row.querySelectorAll('td.day[data-si][data-di]')], at=rowCells.indexOf(cell);
    let next=null;
    if(e.key==='ArrowRight') next=rowCells[at+1]||null;
    else if(e.key==='ArrowLeft') next=rowCells[at-1]||null;
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      const rows=[...table.tBodies[0].rows], ri=rows.indexOf(row), nr=rows[ri+(e.key==='ArrowDown'?1:-1)];
      if(nr) next=[...nr.querySelectorAll('td.day[data-si][data-di]')].find(x=>x.dataset.di===cell.dataset.di)||null;
    }else if(e.key==='Home') next=rowCells[0]||null;
    else if(e.key==='End') next=rowCells[rowCells.length-1]||null;
    else if(e.key==='Enter'||e.key===' '){e.preventDefault();cell.click();return;}
    if(next){e.preventDefault();focus(next);}
  });
}
function wireBody(){
  const r=rootEl;
  const projectionSelect=r.querySelector('#gridProjection');
  if(projectionSelect) projectionSelect.onchange=()=>{gridProjection=projectionSelect.value;paint();};
  const monthSelect=r.querySelector('#gridProjectionMonth'); if(monthSelect) monthSelect.onchange=()=>{projectionMonth=monthSelect.value;paint();};
  const weekSelect=r.querySelector('#gridProjectionWeek'); if(weekSelect) weekSelect.onchange=()=>{projectionWeek=weekSelect.value;paint();};
  const dateSelect=r.querySelector('#gridProjectionDate'); if(dateSelect) dateSelect.onchange=()=>{projectionDate=dateSelect.value;paint();};
  const staffSelect=r.querySelector('#gridProjectionStaff'); if(staffSelect) staffSelect.onchange=()=>{projectionStaff=staffSelect.value;paint();};
  r.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{ view=b.dataset.view; rememberRouteState(); paint(); });
  r.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{
    const d=+b.dataset.nav;
    if(d===0){ mk=U.monthKey(); } else { const [y,m]=mk.split('-').map(Number); const dt=new Date(y,m-1+d,1); mk=dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0'); }
    rememberRouteState(); paint();
  });
  r.querySelectorAll('[data-generate]').forEach(b=>b.onclick=generateMonth);
  r.querySelectorAll('[data-compare]').forEach(b=>b.onclick=()=>compareVersion(+b.dataset.compare));
  r.querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>restoreVersion(+b.dataset.restore));
  r.querySelectorAll('[data-leavefill]').forEach(b=>b.onclick=fillLeaves);
  r.querySelectorAll('[data-revision]').forEach(b=>b.onclick=revisionModal);
  r.querySelectorAll('[data-publish]').forEach(b=>b.onclick=publishMonth);
  r.querySelectorAll('[data-empty-generate]').forEach(b=>b.onclick=generateMonth);
  r.querySelectorAll('[data-open-month]').forEach(b=>b.onclick=()=>{ mk=b.dataset.openMonth; rememberRouteState(); paint(); });
  r.querySelectorAll('[data-empty-blank]').forEach(b=>b.onclick=()=>{
    S.commit(d=>{ const key=mk; const days=U.monthRange(key);
      d.workingPlans[key]=d.workingPlans[key]||{versions:[]};
      const prev=d.workingPlans[key].primary; if(prev){ d.workingPlans[key].versions=(d.workingPlans[key].versions||[]).concat([prev]); }
      const blank={label:U.monthLabel(key),dates:days,staff:S.activeStaff().map(s=>({name:s.name,id:s.id,codes:days.map(()=>'')})),
        meta:{date:U.todayISO(),fy:U.fyLabel(),period:U.monthLabel(key),generated:false,draft:true,blank:true}};
      /* a blank month still reads the leave register: nobody is put at work through
         leave that is already recorded */
      S.applyLeaveToPlan(blank);
      d.workingPlans[key].primary=blank;
    },{action:'roster.blank',entity:'workingPlans',entityId:mk,detail:'Blank month created for '+U.monthLabel(mk)});
    paint(); UI.toast('Blank month created · click any cell to assign shifts',{type:'ok'});
  });
  r.querySelectorAll('[data-wknav]').forEach(b=>b.onclick=()=>{ const d=+b.dataset.wknav; if(d===0){ wk=S.weekStart(U.todayISO()); rememberRouteState(); paint(); } else shiftWeek(d); });
  r.querySelectorAll('[data-wcell]').forEach(td=>{
    const open=()=>{ const [iso,svc]=td.dataset.wcell.split('|'); servicePicker(iso,svc); };
    td.onclick=open;
    td.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } };
  });
  r.querySelectorAll('[data-second-call-review]').forEach(b=>b.onclick=()=>reviewSecondCall(+b.dataset.secondCallReview,b.dataset.date));
  r.querySelectorAll('[data-night]').forEach(td=>td.onclick=()=>nightModal(td.dataset.night));
  r.querySelectorAll('[data-swap-staff]').forEach(b=>b.onclick=staffAllocationSwapModal);
  r.querySelectorAll('[data-auto-week]').forEach(b=>b.onclick=autoAllocate);
  r.querySelectorAll('[data-auto-nights]').forEach(b=>b.onclick=autoNights);
  r.querySelectorAll('[data-print-week]').forEach(b=>b.onclick=printWeek);
  r.querySelectorAll('[data-week-sheet]').forEach(b=>b.onclick=openWeekSheet);
  const wkSvg=function(){ const data=weekData(); return {start:data.weekStart,dates:data.dates,data,svg:SH.weeklySVG(data)}; };
  /* The week-sheet buttons (print, PNG, PDF, XLSX) are wired here, before the export engine may have arrived; they fetch it on tap. */
  r.querySelectorAll('[data-week-png],[data-week-pdf],[data-week-xlsx]').forEach(b=>b.onclick=()=>{ const fmt=b.hasAttribute('data-week-png')?'png':b.hasAttribute('data-week-pdf')?'pdf':'xlsx'; ensureSheets().then(sh=>{ if(!sh) return; const o=wkSvg(); exportWeek(fmt,o.svg,'unit-roster-'+o.start,o.data); }); });
  if(view==='sheet'){
    const host=r.querySelector('#sheetHost');
    const fn=monthSheetName();
    const getSVG=()=>{
      if(sheetSVG) return sheetSVG;
      try{ sheetSVG=SH.monthlySVG(monthSheetPlan()); sheetFailed=false; return sheetSVG; }
      catch(e){ sheetFailed=true; return null; }
    };
    setTimeout(()=>{ if(!sheetsReady()){ ensureSheets().then(sh=>{ if(sh&&view==='sheet') paint(); }); return; }
      const svg=getSVG(), el=rootEl&&rootEl.querySelector('#sheetHost');
      if(!el) return;
      if(svg) el.innerHTML=fitSVG(svg);
      else el.innerHTML='<div style="padding:22px;text-align:center"><b>This sheet could not be drawn.</b>'
        +'<div class="xs faint" style="margin-top:6px">The roster data is intact — switch to the grid, then come back, or try the PNG export.</div></div>';
    },16);
    const go=(fn)=>()=>{ if(!sheetsReady()) return ensureSheets().then(sh=>{ if(sh) go(fn)(); }); const svg=getSVG(); if(!svg){ UI.toast('Sheet could not be drawn — the plan data is intact',{type:'err'}); return; } fn(svg); };
    r.querySelectorAll('[data-sheet-png]').forEach(b=>b.onclick=go(svg=>exportSheet('png',svg,fn)));
    r.querySelectorAll('[data-sheet-pdf]').forEach(b=>b.onclick=go(svg=>exportSheet('pdf',svg,fn)));
    /* XLSX never needed the sheet to draw, so it is not held back by a sheet that failed */
    r.querySelectorAll('[data-sheet-xlsx]').forEach(b=>b.onclick=()=>ensureSheets().then(sh=>{ if(sh) exportSheet('xlsx',getSVG(),fn); }));
    r.querySelectorAll('[data-sheet-print]').forEach(b=>b.onclick=go(svg=>SH.printSVG(svg,{title:'Working plan — '+fn})));
  }
  r.querySelectorAll('[data-bench-rules]').forEach(el=>el.onclick=()=>benchRulesModal(el.dataset.benchRules));
  r.querySelectorAll('[data-post-model]').forEach(b=>b.onclick=postModelModal);
  r.querySelectorAll('[data-manage-services]').forEach(b=>b.onclick=()=>{ view='services'; rememberRouteState(); paint(); });
  r.querySelectorAll('[data-view-jump]').forEach(b=>b.onclick=()=>{ view=b.dataset.viewJump; rememberRouteState(); paint(); });
  r.querySelectorAll('[data-add-svc]').forEach(b=>b.onclick=()=>serviceModal(null));
  r.querySelectorAll('[data-edit-svc]').forEach(b=>b.onclick=()=>serviceModal(b.dataset.editSvc));
  r.querySelectorAll('[data-patterns]').forEach(b=>b.onclick=patternsModal);
  r.querySelectorAll('[data-print]').forEach(b=>b.onclick=printRoster);
  r.querySelectorAll('[data-sheet]').forEach(b=>b.onclick=openMonthSheet);
  r.querySelectorAll('[data-new-swap]').forEach(b=>b.onclick=swapModal);
  r.querySelectorAll('[data-swap-approve]').forEach(b=>b.onclick=()=>{ if(!LS.auth.guard('approve'))return; S.commit(d=>{ const sw=(d.swaps||[]).find(x=>x.id===b.dataset.swapApprove); if(sw){ sw.status='Approved'; sw.approvedBy=LS.auth.user.name; sw.approvedAt=U.nowISO(); } },{action:'roster.swap.approve',entity:'workingPlans',detail:'Swap approved: '+b.dataset.swapApprove}); paint(); UI.toast('Swap approved · roster updated',{type:'ok'}); });
  r.querySelectorAll('[data-swap-decline]').forEach(b=>b.onclick=()=>{ S.commit(d=>{ const sw=(d.swaps||[]).find(x=>x.id===b.dataset.swapDecline); if(sw) sw.status='Declined'; },{action:'roster.swap.decline',entity:'workingPlans',detail:'Swap declined'}); paint(); UI.toast('Swap declined',{type:'warn'}); });
  // Grid cells stay attached to the same saved plan and use the existing shift picker.
  if(view==='grid'){
    wireShiftGrid(r.querySelector('.cal'));
    r.querySelectorAll('[data-cell]').forEach(td=>{
      td.addEventListener('click',()=>{ if(suppressClick){ suppressClick=false; return; } shiftPicker(+td.dataset.si,+td.dataset.di); });
      td.addEventListener('dragstart',e=>{ drag={si:+td.dataset.si,di:+td.dataset.di}; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',td.dataset.cell); });
      td.addEventListener('dragover',e=>{ e.preventDefault(); td.classList.add('drag-over'); });
      td.addEventListener('dragleave',()=>td.classList.remove('drag-over'));
      td.addEventListener('drop',e=>{
        e.preventDefault(); td.classList.remove('drag-over');
        if(!drag) return;
        const si=+td.dataset.si, di=+td.dataset.di;
        if(si!==drag.si){ UI.toast('Shifts swap within one staff member’s row — use Swap requests for cross-staff trades.',{type:'warn'}); drag=null; return; }
        if(di===drag.di){ drag=null; return; }
        const p=plan(); if(!p){ drag=null; return; } const err=collision(p,si,drag.di,di);
        if(err){ UI.toast(err,{type:'warn',duration:6200}); drag=null; return; }
        const a=p.staff[si].codes[drag.di], b=p.staff[si].codes[di];let autoOffs=[];
        S.commit(d=>{ const pl=d.workingPlans[mk].primary; pl.staff[si].codes[drag.di]=b; pl.staff[si].codes[di]=a;
          autoOffs=autoFillPostNightOffs(pl,[{si,di:drag.di},{si,di}]);pl.meta.draft=true; },
          {action:'roster.drag',entity:'workingPlans',entityId:mk,detail:p.staff[si].name+' · '+p.dates[di]+' ⇄ '+p.dates[drag.di]+' · eligible post-night rest checked'});
        drag=null; suppressClick=true; paint(); UI.toast('Shift moved · coverage recalculated'+postNightOffNote(autoOffs),{type:'ok'});
      });
    });
  }
  if(view==='fairness'){
    const p=plan(); if(!p) return; const f=fairness(p);
    C.hbars(r.querySelector('#fairNights'),{items:Object.keys(f).map(n=>({label:U.givenName(n),value:f[n].nights,tone:'blue'})).sort((a,b)=>b.value-a.value)});
    C.hbars(r.querySelector('#fairWeekend'),{items:Object.keys(f).map(n=>({label:U.givenName(n),value:f[n].weekends,tone:'gold'})).sort((a,b)=>b.value-a.value)});
  }
}
M.render=function(root,params){
  rootEl=root;
  const saved=rememberedRouteState(), route=params||{};
  view=ROSTER_VIEWS.includes(route.tab)?route.tab:(saved.tab||'grid');
  mk=validMonthKey(route.month)?route.month:(saved.month||U.monthKey());
  const savedWeek=(!route.tab||route.tab===saved.tab)?saved.week:'';
  wk=validWeekStart(route.week)?route.week:(validWeekStart(savedWeek)?savedWeek:null);
  rememberRouteState();
  root.innerHTML='<div id="roHead">'+header()+'</div><div id="roBody"></div>';
  paint();
};
M.staffDrawer=function(s){
  const last=(S.db().trainings.filter(t=>(t.attendees||[]).includes(s.id))).sort((a,b)=>String(b.start).localeCompare(String(a.start)))[0];
  return '<div class="row" style="gap:12px;margin-bottom:14px">'+U.avatar(s.name,'lg')+'<div><div class="strong">'+U.esc(s.name)+'</div><div class="xs faint">'+U.esc(s.role)+' · joined '+U.fmtDate(s.joinDate)+'</div></div></div>'
   +'<div class="split-2">'+[['Contract',s.contract],['Pattern',s.pattern],['Max nights',s.maxNights],['Consecutive nights',s.maxConsecN],['Phone',U.fmtPhone(s.phone)],['Email',s.email]].map(([k,v])=>'<div class="hstat"><span class="lb">'+k+'</span><span class="vl" style="font-size:11px">'+U.esc(v==null?'—':v)+'</span></div>').join('')+'</div>'
   +'<div class="hint" style="margin-top:12px">'+U.esc(s.note||'')+'</div>'
   +'<div class="section-head"><h2>Last training</h2></div><p class="small muted">'+(last?U.esc(last.title)+' · '+U.fmtDate(last.start):'No training recorded')+'</p>';
};
})();
