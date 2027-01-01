/* ============================================================================
   MODULE · MONTHLY REPORTS — the district hospital HMIS return, month by month
   ----------------------------------------------------------------------------
   The laboratory reports its month to the district on the HMIS form: a numbered
   list of examinations, each with positives, negatives and — for the malaria and
   stool sections — the age split. That list is data (see S.reportLines): the form's
   own lines, whatever the department has added, and a line for every examination on
   the test menu that no line covers yet. A new test therefore appears on the report
   the day it is introduced, without touching this file.

   Two readings of the same month:
     · the report — the form itself, filled in, with every total computed
     · the analysis — what was requested most and least, what came back positive,
       how the sections compare, and what the blood bank did
   Both feed the export, which is laid out like the paper return.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.reports=M;
let rootEl=null, monthKey=null, lastParams={}, tab='return', trendId=null, cmpOpen=false, expandedReturnMonth=null;
let bloodTrendGroup='O+', compareTests=['x67','x64'], compareYearA=null, compareYearB=null;
const HIV_FEED='https://lab-hiv-timeliness.smhnklvn.workers.dev/';
const HIV_CENTRES=['Coko HC','Minazi HC','Muhondo HC','Muyongwe HC','Nyange HC','Ruli HC','Rushashi HC','Rwankuba HC'];
let hivData=null,hivError='',hivLoading=false,hivPeriod=null,hivTimer=null;
let historyLoading=false, historyChecked=0, historyError='', historyTimer=null, historyRenderPending=false;
let importLoading=false, importChecked=0, importError='', importCandidates=[], candidateReportScope=null;
const HISTORY_CHECK_MS=5*60*1000;
const REPORT_IMPORT_CHECK_MS=5*60*1000;

const MODES={
  pn:   {cols:['pos','neg'], heads:['Positives','Negatives']},
  pn2:  {cols:['pos','neg','a0','a1'], heads:['Positives','Negatives','<5 yrs','5 yrs+']},
  posage3:{cols:['pos','a0','a1','a2'], heads:['Positives','0–4 yrs','5–15 yrs','16+ yrs']},
  quant:{cols:['total'], heads:['Total']}
};
const FIELD_LABEL={pos:'positives',neg:'negatives',a0:'under five',a1:'five and over',a2:'sixteen and over',total:'total'};

function months(){ const list=S.reportMonths(); return list.length?list:[U.todayISO().slice(0,7)]; }
function monthLabel(k){
  const y=+String(k).slice(0,4), m=+String(k).slice(5,7);
  return (U.M3?U.M3[m-1]:'')+' '+y;
}
function monthName(k){
  const m=+String(k).slice(5,7);
  return (U.MONTHS?U.MONTHS[m-1]:'');
}
function pendingReportImportForMonth(key){
  if(!serverReportAdmin()||!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(key||'')))return null;
  const sourceMethod=candidateReportScope&&candidateReportScope.original.reportMonthSource
    ?candidateReportScope.original.reportMonthSource:S.reportMonthSource;
  const source=sourceMethod?sourceMethod.call(S,key):'missing';
  if(source==='cloud')return null;
  /* The BFF returns pending candidates oldest-first. If a source rerun fixes a
     candidate, preview the newest immutable snapshot rather than its stale predecessor. */
  for(let i=importCandidates.length-1;i>=0;i--){
    const candidate=importCandidates[i];
    if(candidate.status&&candidate.status!=='pending')continue;
    const month=candidate.months&&candidate.months[key];
    if(!month||candidate.decisions&&candidate.decisions[key])continue;
    return {key,candidate,month};
  }
  return null;
}
function pendingReportImportKeys(){
  if(!serverReportAdmin())return [];
  const keys=[];
  importCandidates.forEach(candidate=>{
    if(candidate.status&&candidate.status!=='pending')return;
    Object.keys(candidate.months||{}).forEach(key=>{
      if((!candidate.decisions||!candidate.decisions[key])&&!keys.includes(key))keys.push(key);
    });
  });
  return keys.sort();
}
function reportNavigationKeys(){
  return Array.from(new Set(S.reportMonths().concat(pendingReportImportKeys()))).sort();
}
function candidatePreviewMonth(entry){
  const month=JSON.parse(JSON.stringify(entry.month||{}));
  month.meta=Object.assign({},month.meta||{}, {source:'Staged aggregate-only candidate'});
  return month;
}
function withCandidateReportScope(entry,render){
  const original={reportMonth:S.reportMonth,reportMonths:S.reportMonths,reportMonthSource:S.reportMonthSource,
    hasReportSourceMonth:S.hasReportSourceMonth};
  const previous=candidateReportScope,scope={key:entry.key,original,candidates:new Map()};
  candidateReportScope=scope;
  pendingReportImportKeys().forEach(key=>{
    const pending=pendingReportImportForMonth(key);
    if(pending)scope.candidates.set(key,{entry:pending,month:candidatePreviewMonth(pending)});
  });
  if(!scope.candidates.has(entry.key))scope.candidates.set(entry.key,{entry,month:candidatePreviewMonth(entry)});
  S.reportMonth=function(requested){
    const staged=scope.candidates.get(String(requested||''));
    return staged?staged.month:original.reportMonth.apply(S,arguments);
  };
  S.reportMonths=function(){
    const keys=original.reportMonths.apply(S,arguments)||[];
    return Array.from(new Set(keys.concat(Array.from(scope.candidates.keys())))).sort().reverse();
  };
  S.reportMonthSource=function(requested){
    return scope.candidates.has(String(requested||''))?'candidate':original.reportMonthSource.call(S,requested);
  };
  S.hasReportSourceMonth=function(requested){
    return scope.candidates.has(String(requested||''))||original.hasReportSourceMonth.call(S,requested);
  };
  try{return render();}
  finally{
    S.reportMonth=original.reportMonth;S.reportMonths=original.reportMonths;
    S.reportMonthSource=original.reportMonthSource;S.hasReportSourceMonth=original.hasReportSourceMonth;
    candidateReportScope=previous;
  }
}
function pickMonth(){
  if(monthKey && (S.reportMonths().indexOf(monthKey)>=0||pendingReportImportForMonth(monthKey))) return monthKey;
  return months()[0];
}
function summary(){ return S.reportSummary(pickMonth()); }
// Protected sources and staged previews are read-only until reviewed and published.
function canEdit(){
  const key=pickMonth();
  return !!(LS.auth.can && LS.auth.can('edit'))&&!pendingReportImportForMonth(key)
    &&!(S.hasReportSourceMonth&&S.hasReportSourceMonth(key));
}
function canSetPopulation(){
  return !!(LS.auth.can&&LS.auth.can('edit'))&&!pendingReportImportForMonth(pickMonth())
    &&typeof S.reportPopulationSet==='function';
}

/* ——— the report itself ————————————————————————————————— */
function numCell(line,row,field){
  /* A recorded 0 is printed as 0; a cell nobody filled is left empty, as it is on the
     paper form. Neither is a dash, and neither is the other. */
  const has=!!(row.present&&row.present[field]);
  const v=has?(row[field]||0):null;
  return '<td class="rep-td"><input '+((row.review||[]).length?'style="color:#b42318;border-color:#b42318" ':'')+'class="rep-in mono'+(has?' has':'')+'" type="number" min="0" step="1" '
    +'inputmode="numeric" data-line="'+U.esc(line.id)+'" data-field="'+field+'" value="'+(has?v:'')+'" '
    +(canEdit()?'':'readonly ')+'aria-label="'+U.esc(line.label+' '+FIELD_LABEL[field])+'"></td>';
}
function rowHTML(r){
  const line=r.line;
  if(line.mode==='band'){
    return '<tr class="rep-band"><td colspan="6"><span class="rep-band-t">'+U.esc(line.label)+'</span></td></tr>';
  }
  const spec=MODES[line.mode]||MODES.pn;
  const cls='rep-row'+(line.indent?' ind'+Math.min(2,line.indent):'')+(line.breakdown?' rep-break':'')+(r.any?'':' rep-zero');
  return '<tr class="'+cls+'" data-row="'+U.esc(line.id)+'">'
    +'<td class="rep-exam">'+(line.no?'<span class="rep-no">'+U.esc(line.no)+'</span> ':'')+U.esc(line.label)
      +(line.auto?' <span class="rep-tag" title="Added from the test menu">new</span>':'')
      +(line.custom?' <span class="rep-tag" title="Added on this report">added</span>':'')
      +((r.review||[]).length?' <span style="color:#b42318;font-weight:bold">Needs review</span>':'')+'</td>'
    +spec.cols.map(f=>numCell(line,r,f)).join('')
    +'<td class="rep-total mono" data-total="'+U.esc(line.id)+'">'+(r.any?U.fmtNum(r.total):'')+'</td>'
    +(canEdit()&&line.custom?'<td class="rep-del"><button class="icon-btn" data-del-line="'+U.esc(line.id)+'" title="Remove this examination from the report">'+UI.ic('x',12)+'</button></td>':'<td class="rep-del"></td>')
    +'</tr>';
}
function sectionHTML(sec,showAll){
  const counted=sec.rows.filter(r=>!r.band);
  const evidenced=counted.filter(r=>r.any||(r.review||[]).length);
  if(!showAll&&!evidenced.length)return '';
  const compactRows=evidenced.slice(0,3);
  const rowsToRender=showAll?sec.rows:sec.rows.filter(r=>!r.band&&compactRows.indexOf(r)>=0);
  const spec=(function(){
    const l=counted.find(r=>r.line.mode!=='band'&&r.line.mode!=='quant');
    return MODES[l?l.line.mode:'pn2'];
  })();
  const hasAges=spec.cols.indexOf('a0')>=0;
  return '<div class="rep-sec" data-sec="'+sec.key+'">'
    +'<div class="rep-sec-head"><span class="rep-sec-no">'+U.esc(sec.no)+'</span>'
      +'<span class="rep-sec-title">'+U.esc(sec.title)+'</span>'
      +'<span class="grow"></span>'
      +(sec.key==='stool'?'<span class="rep-sec-note" data-stool-samples>'+U.fmtNum(sec.total)+' samples analysed</span>':'')
      +'<span class="rep-sec-tot mono" data-sec-total="'+sec.key+'">'+U.fmtNum(sec.total)+'</span></div>'
    +'<div class="rep-scroll"><table class="rep-table"><thead><tr>'
      +'<th class="rep-th-exam">Exams</th>'
      +spec.heads.map(h=>'<th>'+h+'</th>').join('')
      +'<th class="rep-th-total">Total</th><th class="rep-th-del"></th>'
    +'</tr></thead><tbody>'+rowsToRender.map(rowHTML).join('')
      +(function(){
        if(!counted.length) return '';
        const rowsIn=counted.filter(r=>!r.line.breakdown);
        const sum=c=>U.sum(rowsIn,r=>r[c]||0);
        const filled=c=>rowsIn.some(r=>r.present&&r.present[c]);
        return '<tr class="rep-sum"><td>Section total</td>'
          +spec.cols.map(f=>'<td class="mono">'+(filled(f)?U.fmtNum(sum(f)):'')+'</td>').join('')
          +'<td class="mono strong">'+U.fmtNum(sec.total)+'</td><td></td></tr>';
      })()
    +'</tbody></table></div>'
    +(hasAges?'':'')
    +'</div>';
}
function reviewRowsHTML(rows){
  if(!rows.length)return '';
  return '<details class="rep-source-review-rows" data-review-source-rows>'
    +'<summary>Show '+rows.length+' row-by-row source reference'+(rows.length===1?'':'s')+'</summary>'
    +'<div class="rep-map-list">'+rows.map(row=>{
      const figures=sourceFigureEvidence(row);
      return '<div class="rep-map-row rep-review-source-row"><div class="rep-map-lbl"><b>'+U.esc(row.label||'Unclear source row')+'</b>'
        +'<span class="mono xs faint">'+(row.sourceCell?'Label cell '+U.esc(row.sourceCell):'Label cell not recorded')
          +(row.sourceRow?' · Excel row '+U.esc(row.sourceRow):'')+'</span>'
        +(figures?'<span class="xs faint">'+U.esc(figures)+'</span>':'')+'</div></div>';
    }).join('')+'</div></details>';
}
function reviewCard(key){
  const month=S.reportMonth(key), review=month.sourceReview||[], meta=month.meta||{};
  const pending=review.map((item,index)=>({item,index})).filter(x=>!x.item.reviewedAt);
  const sourceView=month._sourceView==='workbook-copy', source=S.reportMonthSource?S.reportMonthSource(key):'local';
  const stagedCandidate=source==='candidate'||!!pendingReportImportForMonth(key);
  const readOnlySource=!!(S.hasReportSourceMonth&&S.hasReportSourceMonth(key));
  const sourceGroups=month._sourceViewGroups||[], unclearRows=Array.isArray(month.unclearRows)?month.unclearRows:[];
  const details=[];
  if(sourceGroups.length){
    const reason=month._sourceViewLocalState==='zero-only'
      ?'the saved device month contains only zero figures'
      :'the device has no recorded figures';
    details.push('official workbook values are shown for '+sourceGroups.join(' and ')+' because '+reason);
  }
  if(month._deviceConflictCount>0)details.push(month._deviceConflictCount+' local field difference'+(month._deviceConflictCount===1?'':'s')+'; saved device values were left unchanged');
  if(meta.unclearCount>0)details.push(meta.unclearCount+' row'+(meta.unclearCount===1?' has':'s have')+' fewer figures than the form expects');
  if(meta.sourceWarningCount>0)details.push(meta.sourceWarningCount+' printed total mismatch'+(meta.sourceWarningCount===1?'':'es'));
  if(meta.unmappedCount>0)details.push(meta.unmappedCount+' unmapped aggregate row'+(meta.unmappedCount===1?'':'s')+' (labels are not shown in the aggregate)');
  if(meta.duplicateTabs>0)details.push(meta.duplicateTabs+' duplicate month tab'+(meta.duplicateTabs===1?'':'s'));
  if(readOnlySource&&meta.unclearCount>0&&!unclearRows.length)
    details.push('this read-only aggregate does not include row labels or source-cell references');
  if(meta.sourceStatus==='partial'&&!details.length)details.push('the source month is marked partial');
  if(!pending.length&&!details.length&&!unclearRows.length)return '';
  const note=stagedCandidate
    ?'This staged aggregate-only month is a read-only preview. It has not been published and will not change the shared register.'
    :sourceView
      ?'Your saved device month has not been overwritten or cleared. The official workbook values shown are read-only; this source month cannot be edited from the report.'
      :readOnlySource
        ?'Official aggregate values are read-only. Refreshing them did not change the shared register or the saved device month.'
        :'Imported figures remain as read. Row-level source cells below preserve missing values as missing; unmapped rows stay separate until placed.';
  return '<div role="status" data-report-source-view="'+(sourceView?'online':'')+'" data-report-review style="border:1px solid #b42318;color:#b42318;padding:12px;margin:12px 0;border-radius:8px">'
    +'<b>'+(sourceView?'Showing a read-only workbook copy':pending.length?'Needs your review · '+pending.length+' source '+(pending.length===1?'item':'items'):'Workbook figures need review')+'</b>'
    +(details.length?'<p class="xs">'+U.esc(details.join('; '))+'.</p>':'')
    +reviewRowsHTML(unclearRows)
    +'<p class="xs">'+U.esc(note)+'</p>'
    +pending.map(({item:x,index})=>'<div style="padding:8px 0;border-top:1px solid #b42318">'
      +'<b>'+U.esc(x.label||(x.group==='blood'?'Blood group ':'')+(x.id||'Source item'))+'</b>'+(x.sourceRow?' · Excel row '+U.esc(x.sourceRow):'')+'<br>'
      +(x.kind==='device-conflict'?'Workbook '+U.esc(x.field)+': '+U.esc(x.sourceValue)+'; device value: '+U.esc(x.deviceValue)
        :x.kind==='source-conflict'?'Previous source '+U.esc(x.field)+': '+U.esc(x.originalValue)+'; New workbook: '+U.esc(x.incomingValue)
        :x.kind==='population-conflict'?'Population changed between workbook reads: '+U.fmtNum(x.originalValue)+' ('+U.esc(populationTabLabel(x.originalTab||'')+(x.originalSourceCell?' · '+x.originalSourceCell:''))+') to '+U.fmtNum(x.incomingValue)+' ('+U.esc(populationTabLabel(x.incomingTab||'')+(x.incomingSourceCell?' · '+x.incomingSourceCell:''))+')'
        :x.kind==='total-mismatch'?'Workbook: positive '+U.esc(x.pos)+', negative-column '+U.esc(x.neg)+', total '+U.esc(x.sourceTotal)+'; sum '+U.esc(x.calculated)
        :'A source figure needs review.')
      +(x.formulas&&Object.keys(x.formulas).length?'<div class="xs">Workbook formulas: '+U.esc(Object.values(x.formulas).join(' · '))+'</div>':'')
      +(canEdit()&&!readOnlySource?'<button class="btn xs" data-review-item="'+index+'">Mark reviewed</button>':'')+'</div>').join('')+'</div>';
}
function tableCard(sm){
  const expanded=expandedReturnMonth===sm.key;
  const allCount=(sm.sections||[]).reduce((total,section)=>total+section.rows.filter(row=>!row.band).length,0);
  const previewCount=(sm.sections||[]).reduce((total,section)=>total+section.rows.filter(row=>!row.band&&(row.any||(row.review||[]).length)).slice(0,3).length,0);
  const shown=expanded?allCount:previewCount;
  const sectionMarkup=(sm.sections||[]).map(section=>sectionHTML(section,expanded)).join('');
  const viewNote=expanded
    ?'All '+U.fmtNum(allCount)+' examination lines are shown. Blank cells remain blank; recorded zeroes remain zero.'
    :shown
      ?'Showing '+U.fmtNum(shown)+' of '+U.fmtNum(allCount)+' examination lines with recorded figures. Section totals include every line; blank lines are hidden in this compact view.'
      :'No examination figures are recorded for this month yet. Section totals are not estimates.';
  const toggle=allCount>shown||expanded
    ?'<button class="btn xs rep-exam-toggle" type="button" data-toggle-examinations aria-expanded="'+(expanded?'true':'false')+'" aria-controls="repReturnSections">'
      +UI.ic(expanded?'chevron-up':'list',13)+(expanded?'Show fewer examinations':'Show all examinations')+'</button>':'';
  return UI.card({title:'The return, filled in',sub:monthLabel(sm.key)+' · '+U.fmtNum(sm.totals.examinations)+' examinations on the form · every total is computed, never typed twice',icon:'clipboard-list',
    cls:'rep-card',
    tools:toggle+(canEdit()?'<button class="btn xs" data-add-line>'+UI.ic('plus',12)+'Add examination</button>':''),
    body:reviewCard(sm.key)+'<div class="rep-compact-note" data-examination-summary data-view="'+(expanded?'all':'compact')+'" aria-live="polite">'
      +'<span class="rep-compact-mark" aria-hidden="true">'+UI.ic(expanded?'list-checks':'list',14)+'</span><span>'+U.esc(viewNote)+'</span></div>'
      +'<div class="rep-legend"><span><i class="rep-dot"></i>typed here</span><span><b class="mono">—</b>computed</span>'
      +'<span><i class="rep-dot auto"></i>new test, added from the menu</span>'
      +'<span class="grow"></span><span class="xs faint">A test added in Settings → Test menu appears here automatically.</span></div>'
      +'<div class="rep-return-sections" id="repReturnSections" data-return-sections data-view="'+(expanded?'all':'compact')+'">'+sectionMarkup+'</div>',
    foot:'<span>Positives, negatives and age splits are what the district receives · blood supply is on its own table below</span>'
      +'<span class="mono strong" data-page-tests>'+U.fmtNum(sm.totals.tests)+' tests</span>'});
}
/* Which figures of a blood group the return actually carries — 0 counts, blank does not. */
function bloodPresent(key,g){
  const row=bloodReading(key).groups.find(item=>item.group===g);
  return row?S.REPORT_BLOOD_FIELDS.map(f=>f[0]).filter(field=>row[field]!==null):[];
}
function bloodCard(sm){
  const blood=bloodReading(sm.key);
  const carry=S.reportBloodCarryForward?S.reportBloodCarryForward(sm.key):null;
  const eligible=(carry&&carry.groups||[]).filter(row=>row.status==='opening-missing'&&row.expectedOpening!==null);
  const carryButton=canEdit()&&carry
    ?'<button class="btn xs rep-carry-blood" type="button" data-carry-blood-open data-carry-previous="'+U.esc(carry.previousKey||'')+'" data-carry-count="'+eligible.length+'"'+(eligible.length?'':' hidden')+' title="Use calculable previous closing balances only; existing openings stay unchanged">Carry forward '+eligible.length+' opening balance'+(eligible.length===1?'':'s')+'</button>':'';
  return UI.card({title:'Blood supply',sub:'Section VIII · source figures by group; closing balance is calculated only from complete inputs',icon:'droplet',cls:'rep-blood',
    tools:carryButton+'<span data-blood-usage class="pill slate">'+U.esc(bloodUsageText(blood))+'</span>',
    body:'<div class="rep-scroll"><table class="rep-table rep-blood-t"><thead><tr>'
      +'<th class="rep-th-exam">Group type</th>'
      +S.REPORT_BLOOD_FIELDS.map(f=>'<th>'+U.esc(f[1])+'</th>').join('')
      +'<th class="rep-th-total">Present at the end</th></tr></thead><tbody>'
      +S.REPORT_GROUPS.map(g=>{ const row=sm.blood[g],reading=blood.groups.find(x=>x.group===g);
        const carries=bloodPresent(sm.key,g),closing=reading&&reading.end!==null;
        const close=closing?U.fmtNum(reading.end)+(reading.shortfall?'†':''):'';
        return '<tr class="rep-row'+(carries.length?'':' rep-zero')+'" data-blood="'+g+'"><td class="rep-exam"><span class="rep-no">'+U.esc(g)+'</span></td>'
          +S.REPORT_BLOOD_FIELDS.map(f=>{ const has=carries.indexOf(f[0])>=0;
            return '<td class="rep-td"><input '+((row.review||[]).length?'style="color:#b42318;border-color:#b42318" ':'')+'class="rep-in mono'+(has?' has':'')+'" type="number" min="0" step="1" '
              +(canEdit()?'':'readonly ')+'data-blood-group="'+U.esc(g)+'" data-blood-field="'+f[0]+'" value="'+(has?row[f[0]]:'')+'"></td>';}).join('')
          +'<td class="rep-total mono" data-blood-end="'+g+'"'+(reading&&reading.shortfall?' title="Recorded outflow exceeds opening stock plus receipts by '+U.fmtNum(reading.shortfall)+' packs"':'')+'>'+close+'</td></tr>';
      }).join('')
      +'<tr class="rep-sum"><td>Recorded subtotal</td>'
        +S.REPORT_BLOOD_FIELDS.map(f=>'<td class="mono" data-blood-total="'+f[0]+'">'+bloodMetricText(blood.metrics[f[0]])+'</td>').join('')
        +'<td class="mono strong" data-blood-total="end">'+bloodMetricText(blood.metrics.end)+'</td></tr>'
      +'</tbody></table></div><p class="xs faint">A typed 0 is a figure. A blank remains missing. For a new month, each opening balance is the previous month’s closing; the carry-forward action uses only calculable, non-shortfall balances and leaves existing openings unchanged. † Closing results below zero are clamped to 0 and indicate a recorded outflow shortfall.</p>',
    foot:'<span>Closing = opening + received − used − expired/damaged/lost − returned</span>'
      +'<span class="mono" data-blood-foot>Received '+bloodMetricText(blood.metrics.recv)+' · used '+bloodMetricText(blood.metrics.used)+'</span>'});
}
function populationForMonth(key){
  return S.reportPopulation?S.reportPopulation(key):{value:null,sourceCell:null,tab:null,status:'missing'};
}
function populationTabLabel(value){
  const raw=String(value==null?'':value),trimmed=raw.trim();
  return (raw.length!==raw.trimStart().length?'[leading space] ':'')+trimmed+(raw.length!==raw.trimEnd().length?' [trailing space]':'');
}
function populationProvenance(population){
  const tab=population.tab?populationTabLabel(population.tab):'';
  const cell=population.sourceCell||'';
  if(population.status==='carried')return 'Carried from '+(tab||'earlier report')+(population.sourceMonth?' · '+population.sourceMonth:'')+(cell?' · '+cell:'');
  if(population.status==='stated')return (tab||cell?'Stated':'Recorded locally')+(tab?' · '+tab:'')+(cell?' · '+cell:'');
  return 'Missing'+(tab?' · '+tab:'')+(cell?' · '+cell:'');
}
function populationField(key){
  const population=populationForMonth(key),missing=population.value==null;
  const source=S.reportMonthSource?S.reportMonthSource(key):'local';
  const state=population.status||'missing';
  const sourceCell=population.sourceCell||'';
  const manualEntry=population.tab==='Manual entry';
  const stateLabel=manualEntry?'Manual entry':state==='stated'?'Stated':state==='carried'?'Carried':'Missing';
  const sourceTitle=population.tab?populationTabLabel(population.tab):'';
  const missingNote=source==='cloud'
    ?'No population is on file for this month in the official aggregate; no denominator is used.'
    :source==='protected'
      ?'No population figure is recorded in the protected workbook copy; no denominator is used.'
      :'No population denominator is recorded for this month.';
  const provenance=missing
    ?missingNote+(sourceTitle?' Source tab: '+sourceTitle+'.':'')+(sourceCell?' Cell '+sourceCell+' is blank.':'')
    :populationProvenance(population);
  const sourceValue=sourceCell?U.esc(sourceCell):manualEntry?'Manual entry':source==='cloud'?'Not included':'Not recorded';
  const sourceNote=manualEntry?'Supplied manually; no workbook cell is claimed.':sourceCell
    ?(sourceTitle?'Workbook tab · '+U.esc(sourceTitle):'Workbook source cell')
    :source==='cloud'?'The official aggregate has no source-cell metadata for this figure.'
      :source==='protected'?'The protected workbook copy has no saved source-cell reference.'
        :'No source-cell reference was saved.';
  const manualControls=canSetPopulation()&&(missing||manualEntry)
    ?'<div class="rep-pop-manual" data-population-manual><label for="repPopulationManual">'+(manualEntry?'Edit manually recorded figure':'Enter a verified catchment population')+'</label>'
      +'<div class="rep-pop-manual-row"><input class="input mono" type="number" min="0" max="1000000000" step="1" id="repPopulationManual" data-population-input value="'+(manualEntry?U.esc(population.value):'')+'" aria-label="Catchment population, people">'
      +'<button class="btn xs primary" type="button" data-save-population>Save figure</button>'
      +(manualEntry?'<button class="btn xs" type="button" data-clear-population>Clear manual entry</button>':'')+'</div>'
      +'<small>Only enter a verified figure from a trusted source. The system does not estimate or invent population values.</small></div>':'';
  return '<section class="rep-pop-card" data-population-status="'+U.esc(state)+'" data-population-value="'+(missing?'':U.esc(population.value))+'" data-population-tab="'+U.esc(population.tab||'')+'" data-source-cell="'+U.esc(sourceCell)+'"'
    +' aria-label="Catchment population and source provenance">'
    +'<div class="rep-pop-main"><div class="rep-pop-heading"><span class="rep-pop-label">Catchment population</span>'
      +'<span class="rep-pop-state" data-tone="'+(state==='missing'?'warn':state==='carried'?'info':'ok')+'">'+U.esc(stateLabel)+'</span></div>'
      +'<b class="rep-pop-number">'+(missing?'No population on file':U.fmtNum(population.value)+' <small>people</small>')+'</b>'
      +'<small class="rep-pop-provenance">'+U.esc(provenance)+'</small></div>'
    +'<div class="rep-pop-source"><span>Source cell</span><code'+(sourceCell?' data-population-source-cell="'+U.esc(sourceCell)+'"':'')+'>'+sourceValue+'</code>'
      +'<small>'+sourceNote+'</small></div>'+manualControls+'</section>';
}
function identCard(sm){
  const m=sm.meta||{};
  const rows=[['Service name','service','Laboratory'],['District','district','Gakenke'],['Sector','sector','Ruli'],['Financial year','year','2026/2027'],
    ['Month','monthName',''],['Name of in-charge','charge','Kelvin SAMAHANI'],
    ['Qualification','qualification','A0'],['Date sent','sentDate',''],['Entered in DHIS2','enteredInDhis','']];
  const field=(k,label,def)=>{
    const v=m[k]==null?'':m[k];
    return '<div class="rep-id"><label>'+U.esc(label)+'</label>'
      +'<input class="input mono" data-meta="'+k+'" value="'+U.esc(v===''?def:v)+'" placeholder="'+U.esc(def)+'"'+(canEdit()?'':' readonly')+'></div>';
  };
  return UI.card({title:'Identification',sub:'Section II · what the district needs to file the return',icon:'file-text',cls:'rep-ident',
    body:'<div class="rep-id-grid">'+populationField(sm.key)+rows.map(r=>field(r[1],r[0],r[2])).join('')+'</div>'
      +(m.source?'<div class="xs faint" style="margin-top:8px">'+U.esc(m.source)+'</div>':''),
    foot:'<span>Sent to Gakenke District · HMIS section IX (laboratory) and VIII (blood supply)</span>'
      +'<span class="mono" data-ident-tests>'+U.fmtNum(sm.totals.tests)+' tests</span>'});
}

/* Blood fields are a return, not a stock of assumed zeroes. Keep the eight
   group readings separate so the analysis can tell a typed zero from a blank. */
function bloodReading(key){
  return S.reportBloodReading(key);
}
function bloodMetricText(metric){
  if(!metric||!metric.known)return '—';
  return U.fmtNum(metric.value)+(metric.complete?'':' · subtotal '+metric.known+'/'+(S.REPORT_GROUPS||[]).length+' groups');
}
function bloodMetricNote(metric){
  if(!metric||!metric.known)return 'Not recorded for any blood group; blank is not zero.';
  if(metric.complete)return 'Complete · all '+(S.REPORT_GROUPS||[]).length+' blood groups recorded.';
  return 'Recorded subtotal only · '+metric.known+'/'+(S.REPORT_GROUPS||[]).length+' groups; blank groups are excluded, not treated as zero.';
}
function bloodUsageText(blood){
  const used=blood.metrics.used,received=blood.metrics.recv;
  if(!used.complete||!received.complete)return 'Transfusion rate unavailable · '+used.known+'/'+S.REPORT_GROUPS.length+' use groups, '+received.known+'/'+S.REPORT_GROUPS.length+' receipt groups recorded.';
  if(received.value===0)return 'Transfusion rate unavailable · zero receipts recorded.';
  return 'Transfusion rate · '+Math.round(used.value/received.value*1000)/10+'% of complete recorded receipts used · monthly aggregate, not patient-level.';
}
/* ——— analysis ————————————————————————————————————— */
function kpis(sm){
  const t=sm.totals;
  const ranked=S.reportRankings(sm);
  const top=ranked.requested[0];
  const rate=t.qualTests?Math.round(t.qualPositives/t.qualTests*1000)/10:0;
  const monthsList=S.reportMonths();
  const all=monthsList.map(k=>S.reportSummary(k));
  const trend=all.slice().reverse().map(x=>x.totals.tests);
  const blood=bloodReading(sm.key),used=blood.metrics.used,received=blood.metrics.recv;
  const bloodNote=bloodMetricNote(used)+' Receipts: '+bloodMetricText(received)+' packs recorded.';
  const bloodStat=UI.stat({label:'Blood packs used',value:used.known?used.value:0,icon:'droplet',formatted:used.known?U.fmtNum(used.value):'—',
    note:bloodNote});
  const bloodHtml=used.known?bloodStat:bloodStat.replace('data-count="0"','data-count-missing="1"');
  return '<div class="grid-12 stagger" style="margin-bottom:16px">'
   +'<div class="c3">'+UI.stat({label:'Tests conducted',value:t.tests,icon:'flask-conical',formatted:'0',
      note:t.examinations+' examinations on the form · '+t.entered+' carried a figure',spark:C.spark(trend.length?trend:[t.tests],{color:'var(--gold)'})})+'</div>'
   +'<div class="c3">'+UI.stat({label:'Positive results',value:t.qualPositives,icon:'activity',formatted:'0',
      note:rate+'% of the '+U.fmtNum(t.qualTests)+' qualitative tests',spark:C.spark([rate,rate],{color:'var(--rose-400)'})})+'</div>'
   +'<div class="c3">'+UI.stat({label:'Most requested',value:top?top.figure:0,icon:'chart-bar',formatted:'0',
      note:top?top.label:'—',spark:C.spark([1,1],{color:'var(--teal-400)'})})+'</div>'
   +'<div class="c3">'+bloodHtml+'</div>'
   +'</div>';
}
function reportBloodPreview(blood){
  const groups=blood.groups,fields=(S.REPORT_BLOOD_FIELDS||[]).map(x=>x[0]);
  const observed=groups.flatMap(row=>[row.recv,row.used]).filter(value=>value!==null);
  const max=Math.max.apply(null,observed.concat([1]));
  const bars=groups.map(row=>{
    const received=row.recv===null?'':'<i class="recv" style="width:'+(row.recv/max*100)+'%"></i>';
    const used=row.used===null?'':'<i class="used" style="width:'+(row.used/max*100)+'%"></i>';
    return '<div class="rep-bb"><span class="rep-bb-g">'+U.esc(row.group)+'</span>'
      +'<div class="rep-bb-track">'+received+used+'</div><span class="mono xs">'+(row.used===null?'—':U.fmtNum(row.used))+'/'+(row.recv===null?'—':U.fmtNum(row.recv))+'</span></div>';
  }).join('');
  const summary=[['Received','recv'],['Used','used'],['Expired / damaged / lost','expired'],['Returned','returned'],['Calculated closing','end']]
    .map(([label,key])=>'<div><div class="eyebrow">'+label+'</div><div class="mono strong" style="font-size:1.05rem">'+bloodMetricText(blood.metrics[key])+'</div></div>').join('');
  const known=groups.filter(row=>row.used!==null);
  const top=known.slice().sort((a,b)=>b.used-a.used)[0]||null;
  const topNote=!top||top.used===0?'No positive use recorded among '+known.length+'/'+groups.length+' groups.'
    :(blood.metrics.used.complete?'Highest used group: ':'Highest recorded use among '+known.length+'/'+groups.length+' groups: ')+top.group+' · '+U.fmtNum(top.used)+' packs.';
  const cells=groups.reduce((sum,row)=>sum+fields.filter(field=>row[field]!==null).length,0),total=groups.length*fields.length;
  return '<div class="rep-blood-an"><div class="rep-blood-bars">'+bars+'</div>'
    +'<div class="rep-blood-sum">'+summary+'</div>'
    +'<div class="rep-blood-notes"><b>'+U.esc(topNote)+'</b><span>'+cells+'/'+total+' blood-return fields recorded. A dash is missing; a recorded 0 remains visible. Partial subtotals exclude blank groups.</span></div></div>';
}
function analysis(sm){
  const ranked=S.reportRankings(sm);
  const top=ranked.requested.slice(0,10);
  const least=ranked.least.filter(r=>r.figure>0).slice(0,10);
  const pos=ranked.positives.slice(0,10);
  const quiet=(sm.lines||[]).filter(r=>!r.band && !r.line.breakdown && r.total===0);
  const secs=sm.sections.filter(s=>s.total>0);
  const blood=bloodReading(sm.key);
  return '<div class="grid-12" style="gap:14px">'
   +'<div class="c6">'+UI.card({title:'Top 10 requested examinations',sub:'By the number of tests carried out this month',icon:'chart-bar',
      body:'<div id="repTop"></div>',
      foot:'<span>Full list on the return above</span><span class="mono">'+U.fmtNum(sm.totals.tests)+' tests</span>'})+'</div>'
   +'<div class="c6">'+UI.card({title:'Top positive tests',sub:'Qualitative examinations, by the number that came back positive',icon:'activity',
      body:'<div id="repPos"></div>',
      foot:'<span>Percentages are of the tests of that examination, not of the month</span><span class="mono">'+U.fmtNum(sm.totals.qualPositives)+' positives</span>'})+'</div>'
   +'<div class="c6">'+UI.card({title:'Least requested examinations',sub:'The tests that ran fewest times — the ones to look at before ordering habits change',icon:'chart-pie',
      body:'<div id="repLeast"></div>',
      foot:'<span>'+(quiet.length?quiet.length+' examinations were not requested at all this month':'Every examination was used at least once')+'</span>'
        +(quiet.length?'<span class="rep-quiet">'+quiet.slice(0,6).map(r=>U.esc(r.line.label)).join(' · ')+(quiet.length>6?' …':'')+'</span>':'')})+'</div>'
   +'<div class="c6">'+UI.card({title:'Blood transfusion',sub:'Recorded monthly figures by blood group · blank values remain missing',icon:'droplet',
      tools:'<a class="more" href="#/transfusion?month='+encodeURIComponent(sm.key)+'">Full analysis '+UI.ic('arrow-right',12)+'</a>',
      body:reportBloodPreview(blood),
      foot:'<span>Used figures · '+blood.metrics.used.known+'/'+S.REPORT_GROUPS.length+' groups</span><span class="mono">Received · '+blood.metrics.recv.known+'/'+S.REPORT_GROUPS.length+'</span>'})+'</div>'
   +'<div class="c7">'+UI.card({title:'Where the work sits',sub:'Tests by section of the return',icon:'layers',
      body:'<div id="repSections"></div>',
      foot:'<span>Section totals as printed on the return</span><span class="mono">'+secs.length+' sections used</span>'})+'</div>'
   +'<div class="c5">'+UI.card({title:'Month on month',sub:'Tests conducted, as the returns on file record them',icon:'chart-line',
      body:'<div id="repTrend"></div>',
      foot:'<span>'+(S.reportMonths().length<2?'One month on file — the line fills as returns are added':'Each point is a monthly return')+'</span>'
        +'<span class="mono">'+S.reportMonths().length+' months</span>'})+'</div>'
   +'</div>';
}

function drawCharts(root,sm){
  const ranked=S.reportRankings(sm);
  const hb=(el,items)=>{ if(!el) return; C.hbars(el,{items,limit:items.length,gap:9}); };
  hb(root.querySelector('#repTop'),ranked.requested.slice(0,10).map(r=>({label:r.label,value:r.figure,tone:'gold'})));
  hb(root.querySelector('#repPos'),ranked.positives.slice(0,10).map(r=>({label:r.label,value:r.pos,
    display:U.fmtNum(r.pos)+(r.rate!=null?' · '+r.rate+'%':''),tone:'rose'})));
  hb(root.querySelector('#repLeast'),ranked.least.filter(r=>r.figure>0).slice(0,10).map(r=>({label:r.label,value:r.figure,tone:'teal'})));
  hb(root.querySelector('#repSections'),sm.sections.filter(s=>s.total>0).map(s=>({
    label:s.no+'. '+s.title,value:s.total,display:U.fmtNum(s.total)+' · '+Math.round(s.total/sm.totals.tests*100)+'%',tone:'blue'})));
  const months=S.reportMonths().slice().reverse();
  const el=root.querySelector('#repTrend');
  if(el){
    if(months.length<2){
      el.innerHTML='<div class="rep-trend-single"><div class="rep-trend-v">'+U.fmtNum(sm.totals.tests)+'</div>'
        +'<div class="xs faint">tests in '+monthLabel(sm.key)+'</div></div>';
    } else {
      const sums=months.map(k=>S.reportSummary(k));
      C.line(el,{id:'repTrend',height:238,padLeft:56,series:[
        {name:'Tests',color:'var(--gold)',values:sums.map(x=>x.totals.tests)},
        {name:'Positives',color:'var(--rose-400)',values:sums.map(x=>x.totals.qualPositives)}],
        labels:months.map(monthLabel)});
    }
  }
}

/* Report panels are rebuilt after month changes and protected-history loading.
   Show the actual values and chart rows immediately, even if animations or an
   IntersectionObserver never run. The shell's initial animation skips these. */
function showReportFigures(root){
  root.querySelectorAll('[data-count]').forEach(el=>{
    const n=Number(el.dataset.count)||0, dec=Number(el.dataset.dec)||0;
    el.textContent=dec?n.toFixed(dec):U.fmtNum(Math.round(n));
    el.dataset.counted='1';
  });
  root.querySelectorAll('.reveal').forEach(el=>el.classList.add('in'));
}
function reportStatusIconFor(state){
  return state==='recorded'?'circle-check':state==='needs_review'?'alert-triangle'
    :state==='draft'?'file-text':state==='awaiting'?'clock':'circle-help';
}
function updateReportStatus(root,sm){
  const info=reportMonthWindowInfo(sm.key,Date.now(),reportSourceChecked());
  const text=info.label+(info.detail?' · '+info.detail:'');
  const badge=root.querySelector('[data-report-status]');
  if(badge){
    badge.dataset.reportStatus=info.state;badge.dataset.tone=info.tone;
    badge.setAttribute('aria-label','Report status: '+text);
    badge.innerHTML=UI.ic(reportStatusIconFor(info.state),13)+U.esc(info.label)
      +(info.detail?'<small>'+U.esc(info.detail)+'</small>':'');
  }
  const chip=root.querySelector('[data-report-window] [data-month="'+sm.key+'"]');
  if(!chip)return;
  chip.dataset.state=info.state;chip.title=text;
  chip.setAttribute('aria-label',monthLabel(sm.key)+', '+text);
  const state=chip.querySelector('.rep-win-state');
  if(state){
    state.dataset.tone=info.tone;state.textContent='';
    const dot=document.createElement('i');dot.setAttribute('aria-hidden','true');
    state.appendChild(dot);state.appendChild(document.createTextNode(info.label));
  }
  const top=chip.querySelector('.rep-win-top');
  if(top){
    const oldBadge=top.querySelector('.rep-source-badge'),sourceBadge=info.hasRecord?monthSourceBadge(sm.key):'';
    if(oldBadge)oldBadge.remove();
    if(sourceBadge)top.insertAdjacentHTML('beforeend',sourceBadge);
  }
  const detail=chip.querySelector('.rep-win-detail');
  if(info.detail){
    if(detail)detail.textContent=info.detail;
    else chip.insertAdjacentHTML('beforeend','<span class="rep-win-detail">'+U.esc(info.detail)+'</span>');
  }else if(detail)detail.remove();
}
function refreshBloodCarryControl(root,key){
  const button=root.querySelector('[data-carry-blood-open]');
  if(!button||!S.reportBloodCarryForward)return;
  const check=S.reportBloodCarryForward(key),eligible=(check.groups||[]).filter(row=>row.status==='opening-missing'&&row.expectedOpening!==null);
  const count=eligible.length;
  button.hidden=!count;
  button.dataset.carryCount=String(count);
  button.dataset.carryPrevious=check.previousKey||'';
  button.textContent='Carry forward '+count+' opening balance'+(count===1?'':'s');
}
function refreshReturnFigures(root,sm){
  updateReportStatus(root,sm);
  const k=root.querySelector('#repKpis'), glance=root.querySelector('#repGlance');
  if(k) k.innerHTML=kpis(sm);
  if(glance) glance.innerHTML=analysis(sm);
  const set=(selector,text)=>{const el=root.querySelector(selector);if(el)el.textContent=text;};
  set('[data-strip-tests]',U.fmtNum(sm.totals.tests)+' tests');
  set('[data-strip-positives]',U.fmtNum(sm.totals.qualPositives)+' positives');
  const blood=bloodReading(sm.key);
  refreshBloodCarryControl(root,sm.key);
  set('[data-strip-blood]',bloodMetricText(blood.metrics.used)+' packs used');
  set('[data-page-tests]',U.fmtNum(sm.totals.tests)+' tests');
  set('[data-ident-tests]',U.fmtNum(sm.totals.tests)+' tests');
  set('[data-blood-usage]',bloodUsageText(blood));
  set('[data-blood-foot]','Received '+bloodMetricText(blood.metrics.recv)+' · used '+bloodMetricText(blood.metrics.used));
  S.REPORT_BLOOD_FIELDS.forEach(field=>set('[data-blood-total="'+field[0]+'"]',bloodMetricText(blood.metrics[field[0]])));
  set('[data-blood-total="end"]',bloodMetricText(blood.metrics.end));
  blood.groups.forEach(row=>{
    const end=root.querySelector('[data-blood-end="'+row.group+'"]');
    if(!end)return;
    end.textContent=row.end===null?'':U.fmtNum(row.end)+(row.shortfall?'†':'');
    if(row.shortfall)end.title='Recorded outflow exceeds opening stock plus receipts by '+U.fmtNum(row.shortfall)+' packs';
    else end.removeAttribute('title');
  });
  const stool=sm.sections.find(s=>s.key==='stool');
  if(stool) set('[data-stool-samples]',U.fmtNum(stool.total)+' samples analysed');
  sm.sections.forEach(sec=>{
    const sum=root.querySelector('[data-sec="'+sec.key+'"] .rep-sum');
    if(!sum) return;
    const rows=sec.rows.filter(r=>!r.band&&!r.line.breakdown);
    const first=sec.rows.find(r=>!r.band&&r.line.mode!=='quant');
    const cols=(MODES[first?first.line.mode:'pn2']||MODES.pn2).cols;
    const cells=sum.querySelectorAll('td');
    cols.forEach((f,i)=>{if(cells[i+1])cells[i+1].textContent=rows.some(r=>r.present&&r.present[f])?U.fmtNum(U.sum(rows,r=>r[f]||0)):'';});
    if(cells[cols.length+1]) cells[cols.length+1].textContent=U.fmtNum(sec.total);
  });
  drawCharts(root,sm);
  showReportFigures(root);
}

/* ——— editing ————————————————————————————————— */
function wire(root){
  const paint=()=>{ renderInner(root); };
  root.querySelectorAll('.rep-in[data-line]').forEach(inp=>{
    inp.addEventListener('input',()=>{ if(inp.value==='') inp.classList.remove('has'); else inp.classList.add('has'); });
    inp.addEventListener('change',()=>{
      if(!canEdit()) return;
      const lineId=inp.dataset.line, field=inp.dataset.field;
      S.reportSet(pickMonth(),lineId,field,inp.value);
      /* the row total, the section total and the page totals move without a repaint */
      const sm=summary();
      const row=(sm.lines||[]).find(r=>r.id===lineId);
      const cel=root.querySelector('[data-total="'+lineId+'"]');
      if(cel&&row) cel.textContent=row.any?U.fmtNum(row.total):'';
      const sec=sm.sections.find(s=>s.rows.some(r=>r.id===lineId));
      if(sec){ const st=root.querySelector('[data-sec-total="'+sec.key+'"]'); if(st) st.textContent=U.fmtNum(sec.total); }
      const head=root.querySelector('[data-page-total]'); if(head) head.textContent=U.fmtNum(sm.totals.tests);
      refreshReturnFigures(root,sm);
    });
  });
  root.querySelectorAll('.rep-in[data-blood-group]').forEach(inp=>{
    inp.addEventListener('change',()=>{
      if(!canEdit()) return;
      const g=inp.dataset.bloodGroup, f=inp.dataset.bloodField;
      S.reportBlood(pickMonth(),g,f,inp.value);
      if(inp.value!=='') inp.classList.add('has'); else inp.classList.remove('has');
      const sm=summary();
      refreshReturnFigures(root,sm);
    });
  });
  const carryOpen=root.querySelector('[data-carry-blood-open]');
  if(carryOpen)carryOpen.onclick=()=>{
    if(!canEdit())return UI.toast('This monthly return is read-only',{type:'warn'});
    const result=S.reportBloodCarryForwardApply&&S.reportBloodCarryForwardApply(pickMonth());
    if(!result||!result.ok)return UI.toast('No calculable previous closing balances are available to carry forward',{type:'warn'});
    const count=result.groups.length;
    UI.toast('Carried '+count+' opening balance'+(count===1?'':'s')+' from '+monthLabel(result.previousKey)+'; existing openings were left unchanged and unavailable balances stayed blank',{type:'ok',duration:6500});
    renderInner(root);
  };
  const savePopulation=(value,clear)=>{
    if(!canSetPopulation())return UI.toast('Sign in to record catchment population',{type:'warn'});
    const input=root.querySelector('[data-population-input]'),raw=clear?'':String(value==null?'':value).trim();
    if(!clear){
      if(!raw)return UI.toast('Enter a verified population figure; use Clear manual entry to remove one already saved.',{type:'warn'});
      const number=Number(raw);
      if(!Number.isSafeInteger(number)||number<0||number>1000000000)return UI.toast('Enter a whole population figure from 0 to 1,000,000,000.',{type:'warn'});
      value=number;
    }
    const ok=S.reportPopulationSet&&S.reportPopulationSet(pickMonth(),clear?'':value);
    if(!ok)return UI.toast('A readable workbook population cannot be overwritten. Review the source instead.',{type:'warn'});
    UI.toast(clear?'Manual population entry cleared':'Catchment population saved manually · no figure was estimated',{type:'ok'});
    renderInner(root);
    if(input)input.blur();
  };
  const savePopulationButton=root.querySelector('[data-save-population]');
  if(savePopulationButton)savePopulationButton.onclick=()=>savePopulation(root.querySelector('[data-population-input]')?.value,false);
  const clearPopulationButton=root.querySelector('[data-clear-population]');
  if(clearPopulationButton)clearPopulationButton.onclick=()=>savePopulation('',true);
  root.querySelectorAll('[data-meta]').forEach(inp=>{
    inp.addEventListener('change',()=>{ if(canEdit()) S.reportMeta(pickMonth(),inp.dataset.meta,inp.value); });
  });
  const add=root.querySelector('[data-add-line]'); if(add) add.onclick=addLineModal;
  const expand=root.querySelector('[data-toggle-examinations]'); if(expand) expand.onclick=()=>{
    expandedReturnMonth=expandedReturnMonth===pickMonth()?null:pickMonth();renderInner(root);
  };
  /* The export engine (sheets.js) is fetched on demand since 6.9.211: every export
     action asks the shell for it, and a failed load leaves the source data untouched. */
  root.querySelectorAll('[data-export]').forEach(exp=>exp.onclick=()=>{
    const offer=()=>{ if(!LS.sheets||!LS.sheets.offerReport) return UI.toast('The export is not available yet',{type:'warn'});
      LS.sheets.offerReport(summary(),{actor:LS.auth.user.name}); };
    if(LS.sheets&&LS.sheets.offerReport) return offer();
    LS.shell.ensureCore('sheets').then(offer,e=>UI.toast((e&&e.message)||'The export could not be loaded — check the connection and try again.',{type:'err',duration:7000}));
  });
  root.querySelectorAll('[data-del-line]').forEach(b=>b.onclick=()=>{
    if(!canEdit()) return;
    const id=b.dataset.delLine;
    UI.confirm({title:'Remove this examination from the report?',body:'Only an unused line can be removed. If any month has figures for it, the line and its history will be kept.',confirm:'Remove unused line',danger:true,
      onConfirm:()=>{ if(S.reportRemoveLine(id)){ UI.toast('Unused line removed from the report',{type:'ok'}); paint(); }
        else UI.toast('This line has recorded figures and cannot be removed',{type:'warn'}); }});
  });
}
function addLineModal(){
  if(!canEdit()) return UI.toast('Sign in to change the report',{type:'warn'});
  const secs=S.REPORT_SECTIONS.map(s=>'<option value="'+s.key+'">'+U.esc(s.no+'. '+s.title)+'</option>').join('');
  UI.modal({title:'Add an examination to the return',sub:'It joins the form from this month onwards — nothing has to be re-coded when the laboratory takes on a new test.',
    width:'min(560px,100%)',
    body:'<div class="form-grid">'
     +'<div class="field span2"><label>Examination</label><input class="input" id="rlLabel" placeholder="e.g. Blood cultures transferred"></div>'
     +'<div class="field"><label>Section of the form</label><select class="select" id="rlSection">'+secs+'</select></div>'
     +'<div class="field"><label>How it is counted</label><select class="select" id="rlMode">'
       +'<option value="pn">Positives and negatives</option><option value="pn2">Positives, negatives and age split</option>'
       +'<option value="posage3">Positives with 0–4 / 5–15 / 16+</option><option value="quant">A single total</option></select></div>'
     +'<div class="field"><label>Number on the form (optional)</label><input class="input mono" id="rlNo" placeholder="8.39"></div>'
     +'<div class="field"><label>Link to a test on the menu (optional)</label><select class="select" id="rlTest"><option value="">— none —</option>'
       +S.tests().map(t=>'<option value="'+U.esc(t.name)+'">'+U.esc(t.name)+'</option>').join('')+'</select></div>'
     +'</div><div class="hint" style="margin-top:8px">A line linked to a test carries that test\u2019s name, so the two never drift apart. Left unlinked, it is simply a new line on the form — which is how the blood cultures that are referred out are added.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',14)+'Add to the form</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const label=(el.querySelector('#rlLabel').value||'').trim();
        if(!label) return UI.toast('Name the examination',{type:'warn'});
        S.reportAddLine({label,section:el.querySelector('#rlSection').value,mode:el.querySelector('#rlMode').value,
          no:(el.querySelector('#rlNo').value||'').trim(),test:el.querySelector('#rlTest').value||null});
        close(); UI.toast('“'+label+'” added to the return',{type:'ok'}); renderInner(rootEl);
      };
    }});
}

/* ——— paint ————————————————————————————————— */
function head(sm,candidatePreview){
  const list=Array.from(new Set(S.reportMonths().concat(pendingReportImportKeys()))).sort().reverse(),blood=bloodReading(sm.key);
  const opts=(list.length?list:[pickMonth()]).map(k=>'<option value="'+k+'"'+(k===pickMonth()?' selected':'')+'>'+monthLabel(k)+'</option>').join('');
  const staged=list.filter(key=>!!pendingReportImportForMonth(key));
  const onFile=list.filter(key=>!pendingReportImportForMonth(key)&&reportMonthHasRecord(key,S.reportMonth(key),S.reportMonthSource?S.reportMonthSource(key):'local'));
  const drafts=Math.max(0,list.length-onFile.length-staged.length),metaParts=[];
  if(onFile.length)metaParts.push(onFile.length+' report'+(onFile.length===1?'':'s')+' on file · since '+monthLabel(onFile.slice().sort()[0]));
  if(staged.length)metaParts.push(staged.length+' staged for Admin review');
  if(drafts)metaParts.push(drafts+' draft month'+(drafts===1?'':'s'));
  const monthsMeta=metaParts.length?metaParts.join(' · '):'No report history yet';
  const status=reportMonthWindowInfo(sm.key,Date.now(),reportSourceChecked());
  const statusIcon=status.state==='recorded'?'circle-check':status.state==='needs_review'?'alert-triangle'
    :status.state==='draft'?'file-text':status.state==='awaiting'?'clock':'circle-help';
  const statusChip='<span class="rep-status-chip" data-report-status="'+U.esc(status.state)+'" data-tone="'+U.esc(status.tone)+'"'
    +' aria-label="Report status: '+U.esc(status.label+(status.detail?' · '+status.detail:''))+'">'
    +UI.ic(statusIcon,13)+U.esc(status.label)+(status.detail?'<small>'+U.esc(status.detail)+'</small>':'')+'</span>';
  const more='<details class="rep-more"><summary class="btn" aria-label="More monthly report actions">'
    +UI.ic('more-horizontal',14)+'More actions'+UI.ic('chevron-down',12)+'</summary><div class="rep-more-menu">'
    +(S.reportSourceSheets&&S.reportSourceSheets().length?'<button type="button" class="btn xs" data-original-sheets>'+UI.ic('table-2',13)+'Original sheet values</button>':'')
    +'<a class="btn xs" data-report-source-link href="https://docs.google.com/spreadsheets/d/1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u/edit" target="_blank" rel="noopener noreferrer">'
      +UI.ic('external-link',13)+'Original Drive workbook</a>'
    +'<button type="button" class="btn xs" data-delete-month="'+U.esc(pickMonth())+'"'+(canEdit()?'':' disabled')
      +' title="Remove '+(canEdit()?'this month from the record':'')+'">'+UI.ic('trash-2',13)+'Delete month</button>'
    +'</div></details>';
  return '<div class="page-head rep-page-head"><div class="rep-page-copy"><h1>Monthly reports</h1>'
   +'<div class="sub">The laboratory\u2019s HMIS return to Gakenke District — the form the district receives, the analysis behind it, and an export laid out like the paper sheet.</div></div>'
   +'<div class="actions rep-head-actions">'
     +'<div class="rep-month"><label class="xs faint" for="repMonth">Return for</label><select class="select mono" id="repMonth">'+opts+'</select></div>'
     +(candidatePreview?reportImportButton():workbookButton()
       +'<button class="btn" type="button" data-new-month>'+UI.ic('calendar-days',15)+'New month</button>'
       +'<button class="btn" type="button" data-import>'+UI.ic('upload',15)+'Load a past month</button>'
       +'<button class="btn primary" type="button" data-export>'+UI.ic('download',15)+'Export return</button>'
       +more)
   +'</div></div>'
   +'<div class="rep-tabs" role="tablist" aria-label="Monthly report views">'
     +'<button class="rep-tab'+(tab==='return'?' on':'')+'" type="button" role="tab" id="rep-tab-return" aria-selected="'+(tab==='return'?'true':'false')+'" tabindex="'+(tab==='return'?'0':'-1')+'" aria-controls="rep-current-panel" data-tab="return">'+UI.ic('clipboard-list',14)+'<span>The return</span></button>'
     +'<button class="rep-tab'+(tab==='analysis'?' on':'')+'" type="button" role="tab" id="rep-tab-analysis" aria-selected="'+(tab==='analysis'?'true':'false')+'" tabindex="'+(tab==='analysis'?'0':'-1')+'" aria-controls="rep-current-panel" data-tab="analysis">'+UI.ic('chart-line',14)+'<span>Analysis &amp; history</span></button>'
     +'<button class="rep-tab'+(tab==='hiv'?' on':'')+'" type="button" role="tab" id="rep-tab-hiv" aria-selected="'+(tab==='hiv'?'true':'false')+'" tabindex="'+(tab==='hiv'?'0':'-1')+'" aria-controls="rep-current-panel" data-tab="hiv"><span>HIV report timeliness</span></button>'
   +'</div>'
   +'<div class="rep-tabs-meta xs faint">'+U.esc(monthsMeta)+'</div>'
   +'<div class="rep-strip" aria-label="Selected month summary">'+statusChip
     +(candidatePreview?'<span class="pill amber" data-report-candidate-status>Staged aggregate preview · read-only · not published</span>'
       :S.hasReportSourceMonth&&S.hasReportSourceMonth(sm.key)?'<span class="pill amber" data-report-source-readonly>'
         +(S.hasProtectedReportMonth&&S.hasProtectedReportMonth(sm.key)?'Protected workbook source':'Official workbook aggregate')
         +' · read-only · saved device figures are unchanged</span>':'')
     +'<span class="pill slate mono" data-strip-tests>'+U.fmtNum(sm.totals.tests)+' tests</span>'
     +'<span class="pill slate mono" data-strip-positives>'+U.fmtNum(sm.totals.qualPositives)+' positives</span>'
     +'<span class="pill slate mono" data-strip-blood>'+bloodMetricText(blood.metrics.used)+' packs used</span>'
     +'<span class="grow"></span><span class="xs faint">Section IX laboratory · section VIII blood supply</span></div>'
    +fetchedLine();
}
function renderInner(root){
  const candidatePreview=pendingReportImportForMonth(pickMonth());
  return candidatePreview
    ?withCandidateReportScope(candidatePreview,()=>renderInnerContent(root,candidatePreview))
    :renderInnerContent(root,null);
}
function renderInnerContent(root,candidatePreview){
  const sm=summary();
  const panel=(tab==='return'?windowStrip(sm):'')
    +(candidatePreview&&tab!=='hiv'?candidatePreviewBanner(candidatePreview):'')
    +(tab==='analysis'?analysisTab(sm):tab==='hiv'?hivTab():returnTab(sm));
  root.innerHTML=head(sm,candidatePreview)+'<div class="rep-panel" id="rep-current-panel" role="tabpanel" tabindex="0" aria-labelledby="rep-tab-'+tab+'">'+panel+'</div>';
  root.querySelectorAll('[data-report-window] [data-month]').forEach(b=>b.onclick=()=>{ monthKey=b.dataset.month; renderInner(root); });
  const sel=root.querySelector('#repMonth');
  if(sel) sel.onchange=()=>{ monthKey=sel.value; renderInner(root); };
  /* “Refresh data” reads the district workbook copy again (private session); when
     there is no session the same place offers to open one — the copy never loads
     without it, and the screen says so instead of showing an empty month. */
  const refresh=root.querySelector('[data-report-refresh]'); if(refresh) refresh.onclick=()=>refreshProtectedHistory(true);
  const cloudRefresh=root.querySelector('[data-report-cloud-refresh]'); if(cloudRefresh) cloudRefresh.onclick=()=>refreshCloudReports(cloudRefresh);
  root.querySelectorAll('[data-report-import-review],[data-open-import-review]').forEach(button=>{
    button.onclick=openReportImportReview;
  });
  const signin=root.querySelector('[data-report-signin]'); if(signin) signin.onclick=async()=>{
    signin.disabled=true;
    try{
      if(!LS.modules.samples) await (LS.shell.loadModule('samples'));
      if(LS.modules.samples&&LS.modules.samples.privateNamesModal) LS.modules.samples.privateNamesModal();
      else UI.toast('Open Samples → Private patient names to sign in',{type:'warn',duration:8000});
    }catch(e){ UI.toast(e.message||'The private sign-in could not open',{type:'warn'}); }
    finally{ if(historyActive()) renderInner(root); }
  };
  const raw=root.querySelector('[data-original-sheets]'); if(raw) raw.onclick=sourceSheetModal;
  const nm=root.querySelector('[data-new-month]'); if(nm) nm.onclick=newMonthModal;
  root.querySelectorAll('[data-delete-month]').forEach(b=>b.onclick=ev=>{
    ev.stopPropagation();
    deleteMonthModal(b.dataset.deleteMonth);
  });
  root.querySelectorAll('[data-review-item]').forEach(b=>b.onclick=()=>{ if(S.reportMarkReviewed(pickMonth(),+b.dataset.reviewItem)) renderInner(root); });
  const im=root.querySelector('[data-import]'); if(im) im.onclick=importModal;
  const wb=root.querySelector('[data-load-wb]'); if(wb) wb.onclick=workbookModal;
  /* walking the record: a chip, an arrow, or a key */

  root.querySelectorAll('[data-tl]').forEach(b=>b.onclick=()=>{ monthKey=b.dataset.tl; renderInner(root); });
  root.querySelectorAll('[data-tl-step]').forEach(b=>b.onclick=()=>{
    const list=reportNavigationKeys();
    const step=+b.dataset.tlStep;
    const at=list.indexOf(pickMonth());
    const to=list[at+step];
    if(to){ monthKey=to; renderInner(root); }
  });
  root.querySelectorAll('[data-map-rows]').forEach(b=>b.onclick=()=>mapModal(b.dataset.mapRows));
  const vs=root.querySelector('[data-vault-save]'); if(vs) vs.onclick=vaultSave;
  const vf=root.querySelector('[data-vault-pull]'); if(vf) vf.onclick=vaultFetch;
  /* the month table is a way back in time: a row opens that month's return */
  root.querySelectorAll('.rep-hist tr[data-month]').forEach(tr=>tr.onclick=()=>{
    monthKey=tr.dataset.month; tab='return'; renderInner(root);
  });
  const reportTabs=Array.from(root.querySelectorAll('.rep-tab[data-tab]'));
  reportTabs.forEach(b=>b.onclick=()=>{ tab=b.dataset.tab; renderInner(root); if(tab==='analysis') startHistoryRefresh(); if(tab==='hiv'&&!hivData&&!hivLoading)loadHiv(); });
  const tablist=root.querySelector('[role="tablist"]');
  if(tablist)tablist.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const current=reportTabs.indexOf(document.activeElement);
    if(current<0||!reportTabs.length)return;
    event.preventDefault();
    const next=event.key==='Home'?0:event.key==='End'?reportTabs.length-1
      :(current+(event.key==='ArrowRight'?1:-1)+reportTabs.length)%reportTabs.length;
    reportTabs[next].focus();reportTabs[next].click();
  };
  const refreshHistory=root.querySelector('[data-history-refresh]'); if(refreshHistory) refreshHistory.onclick=()=>refreshProtectedHistory(true);
  const hp=root.querySelector('#hivPeriod'); if(hp) hp.onchange=()=>{hivPeriod=hp.value;renderInner(root);};
  const hr=root.querySelector('[data-hiv-refresh]'); if(hr) hr.onclick=loadHiv;
  wire(root);
  if(tab==='analysis') drawHistoryCharts(root,sm); else if(tab==='return') drawCharts(root,sm);
  showReportFigures(root);
}
/* Only the public facility-level summary leaves the feed, not workbook contents.
   Keep it in memory: neither a refresh nor a failure touches the register/queue. */
function kigaliDay(when){return new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kigali',year:'numeric',month:'2-digit',day:'2-digit'}).format(when||new Date());}
function prevPeriod(day){const y=+day.slice(0,4),m=+day.slice(5,7);return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');}
function hivStatus(period,record,day){
  if(record){ const next=+period.slice(5,7)===12?(+period.slice(0,4)+1)+'-01':period.slice(0,4)+'-'+String(+period.slice(5,7)+1).padStart(2,'0');
    return record.completed.slice(0,10)<=next+'-05'?'On time':'Submitted late'; }
  const next=+period.slice(5,7)===12?(+period.slice(0,4)+1)+'-01':period.slice(0,4)+'-'+String(+period.slice(5,7)+1).padStart(2,'0');
  return day>next+'-05'?'Overdue · not found':'Not yet due · not found';
}
function hivNext(period){const y=+period.slice(0,4),m=+period.slice(5,7);return m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');}
function hivDaysLate(period,record){
  const due=Date.parse(hivNext(period)+'-05T00:00:00Z'), completed=Date.parse(record.completed.slice(0,10)+'T00:00:00Z');
  return Math.max(0,Math.round((completed-due)/86400000));
}
function hivAnalysis(records,history,day){
  const closed=history.filter(p=>day>hivNext(p)+'-05');
  const monthly=closed.map(period=>{
    const rows=HIV_CENTRES.map(f=>{const r=records.find(x=>x.facility===f&&x.period===period);return {f,r,status:hivStatus(period,r,day)};});
    return {period,rows,on:rows.filter(x=>x.status==='On time').length,late:rows.filter(x=>x.status==='Submitted late').length,missing:rows.filter(x=>x.status==='Overdue · not found').length};
  });
  const rows=monthly.flatMap(m=>m.rows.map(r=>Object.assign({period:m.period},r)));
  return {monthly,rows,expected:rows.length,on:rows.filter(x=>x.status==='On time').length,late:rows.filter(x=>x.status==='Submitted late').length,missing:rows.filter(x=>x.status==='Overdue · not found').length};
}
function hivDeepAnalysis(a){
  if(!a.expected)return '<h3>Timeliness analysis</h3><p>No reporting months have passed their deadline since May 2026.</p>';
  const pct=n=>(100*n/a.expected).toFixed(1)+'%';
  const monthBars=a.monthly.map(m=>'<tr><td>'+U.esc(monthLabel(m.period))+'</td><td><div style="display:flex;width:100%;min-width:120px;height:18px;background:#e5e7eb" role="img" aria-label="'+m.on+' on time, '+m.late+' late, '+m.missing+' overdue not found">'
    +(m.on?'<span style="width:'+(m.on*12.5)+'%;background:#087f8c"></span>':'')+(m.late?'<span style="width:'+(m.late*12.5)+'%;background:#db8543"></span>':'')+(m.missing?'<span style="width:'+(m.missing*12.5)+'%;background:#b94d48"></span>':'')+'</div></td><td>'+m.on+'</td><td>'+m.late+'</td><td>'+m.missing+'</td><td>'+(m.on*12.5).toFixed(1)+'%</td></tr>').join('');
  const ranking=HIV_CENTRES.map(f=>{const items=a.rows.filter(x=>x.f===f),on=items.filter(x=>x.status==='On time').length,late=items.filter(x=>x.status==='Submitted late').length,missing=items.filter(x=>x.status==='Overdue · not found').length;return {f,on,late,missing};}).sort((x,y)=>(y.late+y.missing)-(x.late+x.missing)||x.f.localeCompare(y.f));
  const rankRows=ranking.map(x=>'<tr><td>'+U.esc(x.f)+'</td><td><div style="display:flex;min-width:100px;height:14px;background:#e5e7eb" role="img" aria-label="'+x.late+' late, '+x.missing+' overdue not found"><span style="width:'+(100*x.late/a.monthly.length)+'%;background:#db8543"></span><span style="width:'+(100*x.missing/a.monthly.length)+'%;background:#b94d48"></span></div></td><td>'+x.on+'</td><td>'+x.late+'</td><td>'+x.missing+'</td><td>'+(x.late+x.missing)+'</td><td>'+((100*x.on/a.monthly.length).toFixed(1))+'%</td></tr>').join('');
  const delays=a.rows.filter(x=>x.status==='Submitted late').map(x=>hivDaysLate(x.period,x.r)).sort((x,y)=>x-y);
  const median=delays.length?(delays[Math.floor((delays.length-1)/2)]+delays[Math.floor(delays.length/2)])/2:null;
  const delayText=delays.length?'For '+delays.length+' completed late report'+(delays.length===1?'':'s')+', the median delay was '+median+' calendar day'+(median===1?'':'s')+' and the longest was '+delays[delays.length-1]+' days after the 5th.':'No completed late submissions in this period; delay statistics are not applicable.';
  const latest=a.monthly[a.monthly.length-1],previous=a.monthly[a.monthly.length-2];
  const best=Math.max(...a.monthly.map(m=>m.on)), worst=Math.min(...a.monthly.map(m=>m.on));
  const describe=val=>a.monthly.filter(m=>m.on===val).map(m=>U.esc(monthLabel(m.period))).join(', ');
  const perfect=ranking.filter(x=>x.on===a.monthly.length).map(x=>U.esc(x.f));
  const groups=delays.length?'<p>Delay distribution: '+delays.filter(n=>n===1).length+' one day · '+delays.filter(n=>n>=2&&n<=3).length+' two–three days · '+delays.filter(n=>n>=4).length+' four or more days late. Overdue unsubmitted reports are excluded from these delay calculations.</p>':'';
  const comparison=previous?' Compared with '+U.esc(monthLabel(previous.period))+', the on-time count '+(latest.on===previous.on?'was unchanged':latest.on>previous.on?'increased by '+(latest.on-previous.on):'decreased by '+(previous.on-latest.on))+'.':'';
  const grid='<div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Reporting month</th>'+HIV_CENTRES.map(f=>'<th>'+U.esc(f)+'</th>').join('')+'</tr></thead><tbody>'+a.monthly.map(m=>'<tr><td>'+U.esc(monthLabel(m.period))+'</td>'+HIV_CENTRES.map(f=>{const x=m.rows.find(r=>r.f===f);return '<td title="'+U.esc(x.status)+'">'+(x.status==='On time'?'On time':x.status==='Submitted late'?'Late':'Overdue / not found')+'</td>';}).join('')+'</tr>').join('')+'</tbody></table></div>';
  return '<h3 style="margin-top:24px">Timeliness analysis · May 2026 onward</h3><p>Only reporting months whose deadline has passed by the source check are included. '+a.monthly.length+' month'+(a.monthly.length===1?'':'s')+' × 8 centres = '+a.expected+' expected reports.</p>'
    +'<p><strong>'+a.on+' / '+a.expected+' on time ('+pct(a.on)+')</strong> · '+a.late+' submitted late ('+pct(a.late)+') · '+a.missing+' overdue / not found ('+pct(a.missing)+')</p>'
    +'<p>Latest due month, '+U.esc(monthLabel(latest.period))+': '+latest.on+' on time, '+latest.late+' late and '+latest.missing+' overdue / not found.'+comparison+'</p><p>Highest on-time count: '+best+'/8 ('+describe(best)+'); lowest: '+worst+'/8 ('+describe(worst)+'). '+(perfect.length?'On time in every due month: '+perfect.join(', ')+'.':'No centre was on time in every due month.')+'</p><p>'+delayText+'</p>'+groups
    +'<h3>Monthly reporting trend</h3><p class="xs">Teal = on time · orange = submitted late · red = overdue, not found. Each bar represents eight expected reports.</p><div class="dt-scroll"><table class="dt"><thead><tr><th>Reporting month</th><th>Distribution</th><th>On time</th><th>Late</th><th>Overdue / not found</th><th>On-time rate</th></tr></thead><tbody>'+monthBars+'</tbody></table></div>'
    +'<h3 style="margin-top:20px">Repeated late or overdue reports</h3><p class="xs faint">Late submissions and reports not found after the deadline are separate; an overdue report may later move to the late column. Rates use all '+a.monthly.length+' due months as denominator.</p><div class="dt-scroll"><table class="dt"><thead><tr><th>Health centre</th><th>Late / overdue distribution</th><th>On time</th><th>Submitted late</th><th>Overdue, not found</th><th>Total late or overdue</th><th>On-time rate</th></tr></thead><tbody>'+rankRows+'</tbody></table></div>'
    +'<h3 style="margin-top:20px">Centre-by-month detail</h3>'+grid+'<p class="xs faint">Calendar-day delays are based on displayed completion dates, not elapsed hours. The workbook timestamp timezone is unverified; missing entries do not prove that no report was submitted through another channel. Duplicate responses use the earliest recorded completion and should be reviewed. Results measure reporting timeliness, not HIV test quantities or the cause of delay.</p>';
}
function hivMetric(r,key){const n=r&&r.responses===1&&r.metrics?r.metrics[key]:null;return Number.isSafeInteger(n)&&n>=0&&n<=10000000?n:null;}
function hivResultTotal(r,test){const vals=['NonReactive','Reactive','Invalid'].map(s=>hivMetric(r,test+s));return vals.every(v=>v!==null)?vals.reduce((a,b)=>a+b,0):null;}
function hivVisualAnalysis(records,period,analysis){
  const colours=['#087f8c','#d78632','#b94d48'];
  const groups=[['On time',analysis.on],['Submitted late',analysis.late],['Overdue / not found',analysis.missing]];
  const bar=(n,max,colour)=>'<span class="hiv-chart-track"><span style="display:block;background:'+colour+';width:'+(max?Math.min(100,100*n/max):0)+'%;height:100%"></span></span>';
  const status='<section class="hiv-chart"><h3>Reporting timeliness</h3><p class="xs faint">All due months · '+analysis.expected+' expected</p>'+groups.map((g,i)=>'<div class="hiv-chart-row"><span>'+g[0]+'</span>'+bar(g[1],analysis.expected,colours[i])+'<strong>'+g[1]+'</strong></div>').join('')+'</section>';
  const available=Array.from(new Set(records.filter(r=>r.period>='2026-05').map(r=>r.period))).sort();
  const periods=[];
  if(available.length){let y=+available[0].slice(0,4),m=+available[0].slice(5,7),end=available[available.length-1];
    while(periods.length<240){const p=y+'-'+String(m).padStart(2,'0');if(p>end)break;periods.push(p);if(++m===13){m=1;y++;}}
  }
  const recent=periods.slice(-12);
  const get=(p,test)=>{const values=HIV_CENTRES.map(f=>hivResultTotal(records.find(r=>r.period===p&&r.facility===f),test)).filter(x=>x!==null);return {n:values.reduce((a,b)=>a+b,0),coverage:values.length};};
  const series=recent.map(p=>({p,d:get(p,'determine'),s:get(p,'statpak')}));
  function lineChart(key,title,colour){
    const values=series.map(x=>x[key]),max=Math.max(1,...values.map(v=>v.n)),x=i=>series.length===1?175:38+i*280/(series.length-1),y=n=>160-(n/max)*130;
    let shapes='<line x1="38" y1="160" x2="318" y2="160" stroke="#a3adb7"/><line x1="38" y1="30" x2="38" y2="160" stroke="#a3adb7"/><text x="34" y="34" text-anchor="end" fill="currentColor" font-size="10">'+max+'</text><text x="34" y="164" text-anchor="end" fill="currentColor" font-size="10">0</text>';
    values.forEach((v,i)=>{if(!v.coverage)return;if(i&&values[i-1].coverage){const prev=values[i-1];shapes+='<line x1="'+x(i-1)+'" y1="'+y(prev.n)+'" x2="'+x(i)+'" y2="'+y(v.n)+'" stroke="'+colour+'" stroke-width="2.5"'+(v.coverage<8||prev.coverage<8?' stroke-dasharray="5 4"':'')+'/>';}
      shapes+='<circle cx="'+x(i)+'" cy="'+y(v.n)+'" r="4" fill="'+colour+'"><title>'+U.esc(monthLabel(series[i].p))+': '+v.n+' ('+v.coverage+'/8 centres)</title></circle>';});
    if(series.length){shapes+='<text x="38" y="179" fill="currentColor" font-size="10">'+U.esc(monthLabel(series[0].p))+'</text><text x="318" y="179" text-anchor="end" fill="currentColor" font-size="10">'+U.esc(monthLabel(series[series.length-1].p))+'</text>';}
    return '<div class="hiv-line"><strong>'+title+'</strong><svg viewBox="0 0 340 190" role="img" aria-label="'+title+' monthly calculated result totals. Values and coverage follow in the table.">'+shapes+'</svg></div>';
  }
  const seriesTable=series.map(x=>'<tr><td>'+U.esc(monthLabel(x.p))+'</td>'+[x.d,x.s].map(v=>'<td>'+(v.coverage?v.n+' ('+v.coverage+'/8)':'— (0/8)')+'</td>').join('')+'</tr>').join('');
  const seriesChart='<section class="hiv-chart"><h3>Calculated results over time</h3><p class="xs faint">Negative + positive + invalid · last 12 calendar months. Each line has its own scale; dashed segments include partial coverage. Missing months break the line.</p>'+(series.length?lineChart('d','Determine','#087f8c')+lineChart('s','STAT-PAK','#7057a3')+'<div class="dt-scroll"><table class="dt"><thead><tr><th>Month</th><th>Determine</th><th>STAT-PAK</th></tr></thead><tbody>'+seriesTable+'</tbody></table></div>':'<p>No test figures available.</p>')+'</section>';
  const selected=HIV_CENTRES.map(f=>({f,r:records.find(r=>r.period===period&&r.facility===f)}));
  const facility=selected.map(x=>({f:x.f,d:hivResultTotal(x.r,'determine'),s:hivResultTotal(x.r,'statpak')}));const fmax=Math.max(1,...facility.flatMap(x=>[x.d||0,x.s||0]));
  const facilityChart='<section class="hiv-chart"><h3>Calculated totals by centre</h3><p class="xs faint">'+U.esc(monthLabel(period))+' · Determine / STAT-PAK · shared scale</p>'+facility.map(x=>'<div class="hiv-chart-pair"><strong>'+U.esc(x.f)+'</strong>'+[['Determine',x.d,'#087f8c'],['STAT-PAK',x.s,'#7057a3']].map(v=>'<div class="hiv-chart-row"><span>'+v[0]+'</span>'+bar(v[1]||0,fmax,v[2])+'<strong>'+(v[1]==null?'—':v[1])+'</strong></div>').join('')+'</div>').join('')+'</section>';
  const outcomeChart='<section class="hiv-chart"><h3>Reported outcomes by test</h3><p class="xs faint">'+U.esc(monthLabel(period))+' · only centres with all three outcomes · coverage /8</p>'+['determine','statpak'].map(test=>{
    const complete=selected.filter(x=>hivResultTotal(x.r,test)!==null), sums=['NonReactive','Reactive','Invalid'].map(k=>complete.reduce((sum,x)=>sum+hivMetric(x.r,test+k),0)),total=sums.reduce((a,b)=>a+b,0);
    let offset=0;const arcs=sums.map((n,i)=>{const length=total?100*n/total:0;const item='<circle cx="60" cy="60" r="45" fill="none" stroke="'+colours[i]+'" stroke-width="16" pathLength="100" stroke-dasharray="'+length+' '+(100-length)+'" stroke-dashoffset="'+(-offset)+'"/>';offset+=length;return item;}).join('');
    const ring=total?'<svg viewBox="0 0 120 120" class="hiv-donut" role="img" aria-label="'+(test==='determine'?'Determine':'STAT-PAK')+': '+sums[0]+' negative, '+sums[1]+' reactive, '+sums[2]+' invalid"><g transform="rotate(-90 60 60)">'+arcs+'</g><text x="60" y="57" text-anchor="middle" fill="currentColor" font-size="15" font-weight="bold">'+total+'</text><text x="60" y="72" text-anchor="middle" fill="currentColor" font-size="8">results</text></svg>':'<div class="hiv-empty-ring">'+(complete.length?'0 results':'No data')+'</div>';
    return '<div class="hiv-donut-group"><strong>'+(test==='determine'?'Determine':'STAT-PAK')+' · '+complete.length+'/8 centres</strong><div class="hiv-donut-body">'+ring+'<div>'+[['Negative',sums[0]],['Positive / reactive',sums[1]],['Invalid',sums[2]]].map((v,i)=>'<div class="hiv-legend"><span style="background:'+colours[i]+'"></span>'+v[0]+': <strong>'+(complete.length?v[1]:'—')+'</strong></div>').join('')+'</div></div></div>';
  }).join('')+'</section>';
  return '<div class="hiv-analysis-top" data-hiv-analysis-top><h2>HIV reporting and testing analysis</h2><p>Result totals are negative + positive + invalid, not reported tests used. Charts include unverified reported outcomes, including discrepancies; check the review table before relying on them. Partial centre coverage is shown; do not compare partial sums as complete totals.</p><div class="hiv-chart-grid">'+status+seriesChart+facilityChart+outcomeChart+'</div></div>';
}
function hivTestAnalysis(records,period){
  const val=(r,k)=>k==='determineTotal'?hivResultTotal(r,'determine'):k==='statpakTotal'?hivResultTotal(r,'statpak'):hivMetric(r,k);
  const show=n=>n==null?'—':String(n);
  const selected=HIV_CENTRES.map(f=>({f,r:records.find(x=>x.facility===f&&x.period===period)}));
  if(!records.some(r=>r.metrics&&typeof r.metrics==='object'))return '<h3>HIV test usage and results</h3><p>Test figures are not available in the current feed. Timeliness remains available separately.</p>';
  const mismatch=(r,test)=>{const total=hivResultTotal(r,test),used=val(r,test+'Used');return total!==null&&used!==null&&total!==used;};
  const specs=[['determine','Determine'],['statpak','STAT-PAK']];
  const compactHead='<th>Negative</th><th>Positive</th><th>Invalid</th><th>Sum of results</th><th>Reported used</th><th>Review</th>';
  const dataCells=(r,test)=>['NonReactive','Reactive','Invalid','Total','Used'].map(s=>'<td>'+show(val(r,test+s))+'</td>').join('');
  const selectedTables=specs.map(([test,label])=>'<section class="hiv-table-panel"><h4>'+label+'</h4><div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Health centre</th>'+compactHead+'</tr></thead><tbody>'+selected.map(x=>'<tr><td>'+U.esc(x.f)+'</td>'+dataCells(x.r,test)+'<td>'+(x.r&&x.r.responses>1?'Multiple responses · review':mismatch(x.r,test)?'Reported counts differ · review':'—')+'</td></tr>').join('')+'</tbody></table></div></section>').join('');
  const periods=Array.from(new Set(records.filter(r=>r.period>='2026-05').map(r=>r.period))).sort();
  const trendTables=specs.map(([test,label])=>'<section class="hiv-table-panel"><h4>'+label+'</h4><div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Reporting month</th><th>Negative</th><th>Positive</th><th>Invalid</th><th>Sum of results</th><th>Reported used</th></tr></thead><tbody>'+periods.map(p=>{const rr=HIV_CENTRES.map(f=>records.find(r=>r.facility===f&&r.period===p));const cells=['NonReactive','Reactive','Invalid','Total','Used'].map(s=>{const values=rr.map(r=>val(r,test+s)).filter(x=>x!==null);return '<td>'+(values.length?values.reduce((a,b)=>a+b,0)+' <span class="xs faint">('+values.length+'/8)</span>':'— (0/8)')+'</td>';}).join('');return '<tr><td>'+U.esc(monthLabel(p))+'</td>'+cells+'</tr>';}).join('')+'</tbody></table></div></section>').join('');
  const review=records.filter(r=>r.period>='2026-05').flatMap(r=>['determine','statpak'].map(test=>{const calculated=hivResultTotal(r,test),reported=val(r,test+'Used');return {r,test,calculated,reported};})).filter(x=>x.calculated!==null&&x.reported!==null&&x.calculated!==x.reported).sort((a,b)=>b.r.period.localeCompare(a.r.period)||a.r.facility.localeCompare(b.r.facility));
  const reviewTable=review.length?'<div class="dt-scroll"><table class="dt"><thead><tr><th>Month</th><th>Health centre</th><th>Test</th><th>Calculated from results</th><th>Reported used</th><th>Difference (reported − calculated)</th></tr></thead><tbody>'+review.map(x=>'<tr><td>'+U.esc(monthLabel(x.r.period))+'</td><td>'+U.esc(x.r.facility)+'</td><td>'+(x.test==='determine'?'Determine':'STAT-PAK')+'</td><td>'+x.calculated+'</td><td>'+x.reported+'</td><td style="color:var(--crit)">'+(x.reported-x.calculated)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No comparable differences found in the available complete, non-duplicate records.</p>';
  const usages=periods.map(p=>{const rs=HIV_CENTRES.map(f=>records.find(r=>r.facility===f&&r.period===p));return {p,values:['determineUsed','statpakUsed'].map(k=>{const nums=rs.map(r=>val(r,k)).filter(n=>n!==null);return {count:nums.length,sum:nums.reduce((a,b)=>a+b,0)};})};});
  const scale=Math.max(1,...usages.flatMap(x=>x.values.map(v=>v.sum)));
  const chart=usages.map(x=>'<tr><td>'+U.esc(monthLabel(x.p))+'</td>'+x.values.map(v=>'<td>'+(!v.count?'— (0/8)':'<div style="height:14px;width:'+Math.max(1,100*v.sum/scale)+'%;background:#087f8c" role="img" aria-label="'+v.sum+' tests used, '+v.count+' of 8 centres"></div>'+v.sum+' ('+v.count+'/8)')+'</td>').join('')+'</tr>').join('');
  return '<h3 style="margin-top:24px">HIV test usage and results · '+U.esc(monthLabel(period))+'</h3><p>Determine results come from columns J–L and reported usage from R; STAT-PAK results come from O–Q and reported usage from S. A sum of results is not the reported usage. A dash means missing, unavailable or a duplicate requiring review; it is not zero.</p><div class="hiv-tables-grid">'+selectedTables+'</div>'
    +'<h3 style="margin-top:20px">Differences for manual validation · all recorded months</h3><p>Compare the calculated total (negative + positive + invalid) with reported tests used. Review against the source; a difference may reflect quality-control or proficiency testing and is not automatically an error. This list does not save a validation decision or change the workbook.</p>'+reviewTable+'<h3 style="margin-top:20px">Reported test-use trend</h3><p class="xs">Bars share a scale; coverage is shown for each value. Partial sums must not be compared as complete totals.</p><div class="dt-scroll"><table class="dt"><thead><tr><th>Reporting month</th><th>Determine used</th><th>STAT-PAK used</th></tr></thead><tbody>'+chart+'</tbody></table></div><h3 style="margin-top:20px">Monthly test-usage and result trends</h3><p class="xs">Sums include only available values; coverage in parentheses is the number of centres out of eight. Partial sums are not district totals. Months without a report are absent, not zero.</p><div class="hiv-tables-grid">'+trendTables+'</div>'
    +'<p class="xs faint">Reactive and non-reactive results are reported test outcomes, not confirmed patient diagnoses. Do not add the two test types to count people. Reported tests used may include quality-control or proficiency testing, and need not equal results. Mismatches are flagged, never automatically corrected. Source workbook, staff identities, lot numbers and comments are not published.</p>';
}
function hivCombinedAnalysis(records){
  // Pair the two types only within the same facility/month and only when both
  // values exist. This is a count of tests/results, never a count of people.
  const valid=records.filter(r=>r.period&&r.responses===1);
  const periods=Array.from(new Set(records.map(r=>r.period))).sort();
  const pair=(r,kind)=>{const d=kind==='results'?hivResultTotal(r,'determine'):hivMetric(r,'determineUsed'),s=kind==='results'?hivResultTotal(r,'statpak'):hivMetric(r,'statpakUsed');return d===null||s===null?null:d+s;};
  const total=(rows,kind)=>{const vals=rows.map(r=>pair(r,kind)).filter(v=>v!==null);return {sum:vals.reduce((a,b)=>a+b,0),n:vals.length};};
  const show=x=>x.n?x.sum+' <span class="xs faint">('+x.n+' paired centre-month'+(x.n===1?'':'s')+')</span>':'—';
  const allResults=total(valid,'results'),allUsage=total(valid,'usage');
  const monthly=periods.map(p=>{const rows=valid.filter(r=>r.period===p);return {p,results:total(rows,'results'),usage:total(rows,'usage')};});
  const max=Math.max(1,...monthly.map(x=>x.results.sum));
  const monthRows=monthly.map(x=>'<tr><td>'+U.esc(monthLabel(x.p))+'</td><td>'+show(x.results)+'</td><td>'+show(x.usage)+'</td><td>'+(x.results.n?'<span class="hiv-chart-track"><span style="display:block;height:100%;background:#087f8c;width:'+(100*x.results.sum/max)+'%"></span></span>':'—')+'</td></tr>').join('');
  const centreRows=HIV_CENTRES.map(f=>{const rows=valid.filter(r=>r.facility===f);return '<tr><td>'+U.esc(f)+'</td><td>'+show(total(rows,'results'))+'</td><td>'+show(total(rows,'usage'))+'</td></tr>';}).join('');
  return '<h3 style="margin-top:24px">All-time combined test tracker</h3><p>Determine + STAT-PAK, counted as tests, not people. Result sums and reported usage are separate; they may disagree and require review. A centre-month is included only when both test types are available for that measure; missing and duplicate responses are excluded, not zero. Totals reflect available records, not necessarily complete district history.</p><p><strong>Combined result sum: '+show(allResults)+'</strong> · <strong>Combined reported tests used: '+show(allUsage)+'</strong></p><div class="hiv-tables-grid"><section class="hiv-table-panel hiv-combined-panel"><h4>Monthly combined trend</h4><div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Month</th><th>Sum of results</th><th>Reported used</th><th>Results trend</th></tr></thead><tbody>'+monthRows+'</tbody></table></div></section><section class="hiv-table-panel hiv-combined-panel"><h4>All-time by centre</h4><div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Health centre</th><th>Sum of results</th><th>Reported used</th></tr></thead><tbody>'+centreRows+'</tbody></table></div></section></div>';
}
function hivStockAnalysis(records,period,checkedAt){
  const asOf=String(checkedAt||'').slice(0,10);
  const expiry=v=>{
    if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v)))return '—';
    const days=Math.floor((Date.parse(v+'T00:00:00Z')-Date.parse(asOf+'T00:00:00Z'))/86400000);
    return U.esc(v)+(days<0?' · past expiry at source check':days<=90?' · expires within 90 days at source check':'');
  };
  const statusLabels={adequate:'Adequate',low:'Low',stockout:'Stock out (0 tests)'};
  const testLabels={determine:'Determine',statpak:'STAT-PAK'};
  const rows=HIV_CENTRES.map(f=>{const r=records.find(x=>x.period===period&&x.facility===f),s=r&&r.responses===1?r.stock:null;
    if(!s)return '<tr><td>'+U.esc(f)+'</td><td colspan="6">'+(r&&r.responses>1?'Multiple reports · review':'Not available')+'</td></tr>';
    const status=statusLabels[s.status]||'Not stated',flag=s.flag==='yes'?'Yes':s.flag==='no'?'No':'Not stated',test=testLabels[s.test]||'Not specified / ambiguous';
    const remaining=Number.isSafeInteger(s.remaining)&&s.remaining>=0&&testLabels[s.test]?String(s.remaining):'—';
    const conflict=(s.status==='stockout'&&s.remaining>0)||(s.flag==='no'&&(s.status==='stockout'||s.status==='low'))||(s.flag==='yes'&&s.status==='adequate');
    return '<tr><td>'+U.esc(f)+'</td><td>'+status+(conflict?' · conflicting answers, review':'')+'</td><td>'+flag+'</td><td>'+test+'</td><td>'+remaining+'</td><td>'+expiry(s.determineExpiry)+'</td><td>'+expiry(s.statpakExpiry)+'</td></tr>';
  }).join('');
  return '<h3 style="margin-top:24px">Reported stock and lot expiry · '+U.esc(monthLabel(period))+'</h3><p>Stock answers describe the end of the reporting month, not current stock. A missing answer is not an adequate stock level. Quantities are shown only when one test is clearly identified; conflicting answers need review. Expiry dates refer to the reported lot, not necessarily stock remaining. The 90-day warning is a display aid, not a verified reorder rule.</p><div class="dt-scroll"><table class="dt hiv-compact"><thead><tr><th>Health centre</th><th>Reported stock status</th><th>Low or out?</th><th>Test identified</th><th>Remaining pieces</th><th>Determine lot expiry</th><th>STAT-PAK lot expiry</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function hivTab(){
  const stamp=hivData?'Source checked: '+U.esc(new Date(hivData.checkedAt).toLocaleString('en-GB',{timeZone:'Africa/Kigali'})):'No live data loaded';
  const stale=hivData&&(hivData.stale===true||Date.now()-Date.parse(hivData.checkedAt)>30*60000);
  const notice=hivError||stale?'<p style="color:var(--crit)">'+U.esc(hivError||'Source is not current: automatic refresh has not succeeded within 30 minutes')+(hivData?' · showing the last successful result, which may be stale':'')+'</p>':'';
  if(!hivData)return UI.card({title:'HIV reporting timeliness',sub:'Live health-centre reporting; due by the 5th of the next month.',body:'<p>'+stamp+'</p>'+notice+'<button class="btn" data-hiv-refresh>'+(hivLoading?'Checking…':'Check for reports')+'</button>',foot:'<span>The live feed must be configured before it can display submissions.</span>'});
  const day=kigaliDay(new Date(hivData.checkedAt)), records=hivData.records, periods=new Set(records.map(r=>r.period));
  const last=prevPeriod(day), history=[];let year=2026, month=5;
  while(history.length<240){const key=year+'-'+String(month).padStart(2,'0');if(key>last)break;history.push(key);periods.add(key);if(++month===13){month=1;year++;}}
  periods.add(last);periods.add(day.slice(0,7));
  const choices=Array.from(periods).filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x)).sort().reverse();
  if(!hivPeriod||!choices.includes(hivPeriod))hivPeriod=choices.includes(last)?last:choices[0];
  const rows=HIV_CENTRES.map(f=>{const r=records.find(x=>x.facility===f&&x.period===hivPeriod);return {f,r,status:hivStatus(hivPeriod,r,day)};});
  const counts=['On time','Submitted late','Overdue · not found','Not yet due · not found'].map(s=>rows.filter(x=>x.status===s).length);
  const table='<div class="dt-scroll"><table class="dt"><thead><tr><th>Health centre</th><th>Completion</th><th>Status</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+U.esc(x.f)+'</td><td class="mono">'+(x.r?U.esc(x.r.completed.replace('T',' ')):'—')+'</td><td>'+U.esc(x.status)+(x.r&&x.r.responses>1?' · '+Number(x.r.responses)+' responses; review':'')+'</td></tr>').join('')+'</tbody></table></div>';
  const summaryCards=[['On time',counts[0],'on'],['Submitted late',counts[1],'late'],['Overdue · not found',counts[2],'missing'],['Not yet due · not found',counts[3],'pending']].map(x=>'<div class="hiv-kpi '+x[2]+'"><span>'+x[0]+'</span><strong>'+x[1]+'</strong><small>of 8 health centres</small></div>').join('');
  const panel='<section class="hiv-overview" aria-label="Selected month overview"><div class="hiv-overview-head"><div><span class="hiv-eyebrow">DISTRICT REPORTING</span><h2>Reporting at a glance</h2><p>Eight health centres · Due by the 5th of the following month</p></div><label>Reporting month <select class="select" id="hivPeriod">'+choices.map(x=>'<option value="'+x+'"'+(x===hivPeriod?' selected':'')+'>'+U.esc(monthLabel(x))+'</option>').join('')+'</select></label></div><div class="hiv-kpis">'+summaryCards+'</div></section>';
  return UI.card({title:'HIV reporting timeliness',sub:'For each reporting month, submissions are on time through the 5th of the following month.',tools:'<button class="btn xs" data-hiv-refresh>'+(hivLoading?'Checking…':'Check latest snapshot')+'</button>',body:'<p class="hiv-feed-status xs">'+stamp+' · This tab checks the feed every 3 minutes. Source checks are scheduled several times per hour and may be delayed or skipped. The button checks the latest published snapshot; it does not start a source update.</p>'+notice+panel+hivVisualAnalysis(records,hivPeriod,hivAnalysis(records,history,day))+hivCombinedAnalysis(records)+hivTestAnalysis(records,hivPeriod)+hivStockAnalysis(records,hivPeriod,hivData.checkedAt)+hivDeepAnalysis(hivAnalysis(records,history,day))+'<h3 style="margin-top:24px">Submission details · '+U.esc(monthLabel(hivPeriod))+'</h3>'+table,foot:'<span>Not found means no submission in this workbook. Confirm other channels; source timestamps are interpreted as displayed.</span>'});
}
async function loadHiv(){
 if(hivLoading)return;hivLoading=true;hivError='';if(rootEl&&rootEl.isConnected&&tab==='hiv')renderInner(rootEl);
 try{const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),30000);let res;
   try{res=await fetch(HIV_FEED,{signal:ac.signal,cache:'no-store'});}finally{clearTimeout(timer);}
   if(!res.ok)throw Error('Live feed is not reachable');const data=await res.json();
   if(data.version!==1||!Array.isArray(data.records)||!/^\d{4}-\d\d-\d\dT/.test(data.checkedAt)||!Number.isFinite(Date.parse(data.checkedAt))||data.records.length>5000||data.records.some(r=>!HIV_CENTRES.includes(r.facility)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.period)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(r.completed)))throw Error('Unexpected feed format');
   hivData=data;
 }catch(e){hivError='HIV feed unavailable. The source could not be checked; try again later.';}
 finally{hivLoading=false;if(rootEl&&rootEl.isConnected&&tab==='hiv')renderInner(rootEl);}
}
if(!hivTimer)hivTimer=setInterval(()=>{if(rootEl&&rootEl.isConnected&&tab==='hiv'&&document.visibilityState!=='hidden')loadHiv();},180000);

function candidatePreviewBanner(entry){
  const candidate=entry.candidate||{},month=entry.month||{},meta=month.meta||{},quality=candidate.quality||{},privacy=candidate.privacy||{};
  const bloodGroupCount=Object.keys(month.blood||{}).length;
  const bloodSummary=bloodGroupCount
    ?bloodGroupCount+' blood group'+(bloodGroupCount===1?'':'s')+' mapped; blank fields remain missing, not zero'
    :'no blood-group figures in this snapshot; verify Section VIII in the workbook (not assumed zero)';
  const fmt=value=>U.fmtNum(Number(value)||0);
  const monthChecks=[
    meta.sourceStatus==='partial'?'this month is marked partial':null,
    Number(meta.sourceWarningCount)?fmt(meta.sourceWarningCount)+' source warning'+(Number(meta.sourceWarningCount)===1?'':'s'):null,
    Number(meta.unclearCount)?fmt(meta.unclearCount)+' unclear figure row'+(Number(meta.unclearCount)===1?'':'s'):null,
    Number(meta.unmappedCount)?fmt(meta.unmappedCount)+' unmapped aggregate row'+(Number(meta.unmappedCount)===1?'':'s'):null
  ].filter(Boolean);
  const qualityChecks=[
    Number(quality.partialMonths)?fmt(quality.partialMonths)+' partial workbook month'+(Number(quality.partialMonths)===1?'':'s'):null,
    Number(quality.warningCount)?fmt(quality.warningCount)+' source warning'+(Number(quality.warningCount)===1?'':'s'):null,
    Number(quality.unmappedCount)?fmt(quality.unmappedCount)+' unmapped row'+(Number(quality.unmappedCount)===1?'':'s'):null,
    Number(quality.unclearCount)?fmt(quality.unclearCount)+' unclear row'+(Number(quality.unclearCount)===1?'':'s'):null,
    Number(quality.issueCount)?fmt(quality.issueCount)+' other source issue'+(Number(quality.issueCount)===1?'':'s'):null
  ].filter(Boolean);
  const privacyChecks=[
    fmt(privacy.patientIdentifierFindings)+' patient-identifier finding'+(Number(privacy.patientIdentifierFindings)===1?'':'s'),
    fmt(privacy.ambiguousLabelFindings)+' ambiguous workbook label'+(Number(privacy.ambiguousLabelFindings)===1?'':'s'),
    privacy.rawCellsIncluded===false?'raw workbook cells excluded from staging':'raw-cell status not confirmed'
  ];
  return '<aside class="rep-candidate-preview" role="note" data-report-candidate-preview="'+U.esc(entry.key)+'">'
    +'<div class="rep-candidate-preview-icon">'+UI.ic('shield-alert',17)+'</div><div class="rep-candidate-preview-body">'
    +'<b>Staged preview · not published</b>'
    +'<p>'+U.esc(monthLabel(entry.key))+' aggregate figures are shown below read-only. They are not part of the official report history; only a trusted Admin can publish after checking the source workbook.</p>'
    +(monthChecks.length?'<p class="xs"><strong>This month:</strong> '+U.esc(monthChecks.join(' · '))+'.</p>':'')
    +'<p class="xs"><strong>Section VIII · blood supply:</strong> '+U.esc(bloodSummary)+'.</p>'
    +'<p class="xs"><strong>Workbook checks:</strong> '+U.esc(qualityChecks.length?qualityChecks.join(' · '):'automated checks passed; Admin source review is still required')+'.</p>'
    +'<p class="xs"><strong>Privacy screen:</strong> '+U.esc(privacyChecks.join(' · '))+'.</p>'
    +'<div class="actions"><a class="btn xs" target="_blank" rel="noopener noreferrer" href="https://drive.google.com/file/d/1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u/view">Open original workbook</a>'
    +'<button class="btn primary xs" type="button" data-open-import-review>'+UI.ic('clipboard-list',13)+'Review source before publishing</button></div>'
    +'</div></aside>';
}
function returnTab(sm){
  return '<div id="repKpis">'+kpis(sm)+'</div>'
    +'<div class="rep-pair">'+tableCard(sm)+'</div>'
    +'<div class="grid-12" style="gap:14px;margin-top:14px"><div class="c5">'+identCard(sm)+'</div><div class="c7">'+bloodCard(sm)+'</div></div>'
    +'<div class="rep-analysis-head"><h2>This month at a glance</h2><span class="xs faint">Every figure is read off the return above — nothing is estimated.</span></div>'
    +'<div id="repGlance">'+analysis(sm)+'</div>';
}

/* ——— Analysis & history ————————————————————————————————
   The same returns read as a series: this month against the one before and against
   the same month a year earlier, a month-by-month table, the years rolled up, and
   any single examination followed across every month on file. */
function dirTag(pct){
  if(pct==null) return '<span class="pill slate">no comparison</span>';
  const up=pct>0, flat=pct===0;
  return '<span class="rep-dir '+(flat?'flat':up?'up':'down')+'">'+UI.ic(flat?'arrow-right':up?'arrow-up':'arrow-down',11)+(flat?'no change':(up?'+':'')+pct+'%')+'</span>';
}
function monthSourceBadge(key){
  const staged=!!pendingReportImportForMonth(key);
  const origin=staged?'candidate':S.reportMonthSource?S.reportMonthSource(key):'local';
  const month=S.reportMonth(key),meta=month.meta||{};
  const label=origin==='candidate'?'Staged':origin==='protected'?'Workbook':origin==='cloud'?'Cloud':
    meta.source?/workbook/i.test(meta.source)?'Imported':'Local':
    (month.values&&Object.keys(month.values).length||month.blood&&Object.keys(month.blood).length)?'Device':'Draft';
  return '<span class="rep-source-badge" data-source="'+U.esc(origin)+'" title="Month source: '+U.esc(label)+'">'+U.esc(label)+'</span>';
}
/* ——— Winding the record back ————————————————————————————
   The months on file, oldest to newest, as a strip you can walk along. Every card and
   every chart below is read from the month at the marker, so moving the marker moves
   the whole page — back to October 2024 and forward again. */
function timelineBar(sm){
  const all=S.reportSeries();
  if(!all.length) return '';
  const i=all.findIndex(m=>m.key===sm.key);
  const at=i<0?0:i;
  const prev=all[at-1]||null, next=all[at+1]||null;
  const deltas=S.reportDeltaSeries();
  return '<div class="rep-tl" role="group" aria-label="Month of history">'
    +'<button class="rep-tl-nav" data-tl-step="-1" '+(prev?'':'disabled')+' title="'+(prev?'The month before — '+monthLabel(prev.key):'Nothing earlier on file')+'" aria-label="Earlier month">'+UI.ic('chevron-left',15)+'</button>'
    +'<div class="rep-tl-track">'
      +all.map((m,k)=>{
        const d=deltas[k]||{};
        const badge=d.change==null?'':(d.change>0?'+':d.change<0?'':'±')+U.fmtNum(d.change);
        return '<button class="rep-tl-chip'+(m.key===sm.key?' on':'')+(d.change==null?' first':'')+'" data-tl="'+U.esc(m.key)+'" '
          +'title="'+U.esc(monthLabel(m.key)+' · '+U.fmtNum(m.tests)+' tests'+(d.pct!=null?' · '+(d.change>0?'+':'')+d.pct+'% on the month before':''))+'">'
          +'<span class="rep-tl-m">'+U.esc(m.label)+'</span>'
          +monthSourceBadge(m.key)
          +'<span class="rep-tl-v mono">'+U.fmtNum(m.tests)+'</span>'
          +(badge?'<span class="rep-tl-d '+(d.change>0?'up':d.change<0?'down':'flat')+'">'+badge+'</span>':'')
        +'</button>';
      }).join('')
    +'</div>'
    +'<button class="rep-tl-nav" data-tl-step="1" '+(next?'':'disabled')+' title="'+(next?'The month after — '+monthLabel(next.key):'Nothing later on file')+'" aria-label="Later month">'+UI.ic('chevron-right',15)+'</button>'
    +'</div>'
    +'<div class="rep-tl-note">'
      +(all.length>1
        ? '<span>'+U.esc(monthLabel(sm.key))+' · month '+(at+1)+' of '+all.length+' on file</span>'
          +'<span class="faint">Use ← → to walk the record</span>'
        : '<span class="faint">One month on file — load the months behind it and this strip becomes the way back</span>')
    +'</div>';
}
function compareStrip(sm){
  const c=S.reportCompare(sm.key);
  const row=(label,now,then,pct,unit)=>{
    const d=then==null?null:now-then;
    return '<div class="rep-cmp-line"><span class="rep-cmp-k">'+label+'</span>'
      +'<span class="mono">'+U.fmtNum(now)+(then!=null?'<span class="faint"> from '+U.fmtNum(then)+'</span>':'')+'</span>'
      +(d==null?'<span class="rep-cmp-d flat">—</span>':'<span class="rep-cmp-d '+(d>0?'up':d<0?'down':'flat')+'">'+(d>0?'+':'')+U.fmtNum(d)+'</span>')
      +(pct==null?'<span class="rep-dir flat">—</span>':dirTag(pct))+'</div>';
  };
  const card=(title,sub,cmp,then)=>{
    if(!cmp) return '<div class="rep-cmp-card"><div class="eyebrow">'+title+'</div>'
      +'<div class="rep-cmp-none">'+sub+'</div></div>';
    return '<div class="rep-cmp-card"><div class="eyebrow">'+title+'</div>'
      +'<div class="rep-cmp-row"><span class="rep-cmp-v mono">'+U.fmtNum(cmp.now.tests)+'</span>'+dirTag(cmp.pct.tests)+'</div>'
      +'<div class="xs faint" style="margin-bottom:7px">'+sub+'</div>'
      +row('tests',cmp.now.tests,then?then.tests:null,cmp.pct.tests)
      +row('positives',cmp.now.positives,then?then.positives:null,cmp.pct.positives)
      +'</div>';
  };
  const withPrev=c.prev?{now:c.now,pct:c.vsPrev}:null;
  const withYear=c.lastYear?{now:c.now,pct:c.vsYear}:null;
  return '<div class="rep-cmp">'
    +card('This month',c.prev?'against '+monthLabel(c.prev.key):'nothing earlier on file',withPrev,c.prev)
    +card('Same month a year earlier',c.lastYear?'against '+monthLabel(c.lastYear.key):'no return for this month a year earlier',withYear,c.lastYear)
    +'<div class="rep-cmp-card rep-cmp-wide"><div class="eyebrow">'+U.esc(monthName(sm.key))+' across the years on file</div>'
      +(function(){
        const same=S.reportAcrossYears(sm.key);
        if(same.length<2) return '<div class="rep-cmp-none">Only '+same.length+' '+monthName(sm.key)+' on file. Load the same month in the years around it and the year-over-year comparison appears here.</div>';
        const first=same[0], last=same[same.length-1];
        const pct=first.tests?Math.round((last.tests-first.tests)/first.tests*1000)/10:null;
        return '<div class="rep-cmp-row"><span class="rep-cmp-v mono">'+U.fmtNum(last.tests)+'</span>'+dirTag(pct)
          +'<span class="xs faint">since '+U.esc(first.label)+'</span></div>'
          +'<div class="rep-cmp-years">'+same.map(m=>'<div class="'+((m.key===sm.key)?'on':'')+'"><span class="xs faint">'+U.esc(m.label)+'</span><b class="mono">'+U.fmtNum(m.tests)+'</b></div>').join('')+'</div>';
      })()+'</div></div>';
}
function populationChangeTable(){
  const keys=S.reportMonths().slice().sort().reverse(),available=new Set(keys);
  if(!keys.length)return UI.empty({art:'search',title:'No population history yet',body:'Monthly population figures from stored report data will appear here.'});
  const fmtChange=value=>value===null?'—':(value>0?'+':value<0?'−':'')+U.fmtNum(Math.abs(value));
  const rows=keys.map(key=>{
    const population=populationForMonth(key),status=population.status||'missing';
    const previousKey=monthAdd(key,-1),previous=available.has(previousKey)?populationForMonth(previousKey):null;
    const comparable=status==='stated'&&population.value!==null&&previous&&previous.status==='stated'&&previous.value!==null;
    const change=comparable?population.value-previous.value:null;
    const pct=comparable&&previous.value>0?change/previous.value*100:null;
    const pctText=pct===null?'—':(pct>0?'+':pct<0?'−':'')+Math.abs(pct).toFixed(2)+'%';
    const statusLabel=status==='stated'?'Stated':status==='carried'?'Carried':'Missing';
    const populationText=population.value===null?'No population on file':U.fmtNum(population.value);
    const source=populationProvenance(population);
    return '<tr data-population-change-month="'+U.esc(key)+'" data-population-status="'+U.esc(status)+'" data-population-value="'+(population.value===null?'':U.esc(population.value))+'" data-population-source-cell="'+U.esc(population.sourceCell||'')+'">'
      +'<th scope="row">'+U.esc(monthLabel(key))+'</th><td class="num mono">'+populationText+'</td>'
      +'<td>'+U.esc(statusLabel)+'</td><td class="num mono">'+fmtChange(change)+'</td><td class="num mono">'+pctText+'</td>'
      +'<td title="'+U.esc(source)+'">'+U.esc(source)+'</td></tr>';
  }).join('');
  return '<div class="dt-scroll"><table class="dt rep-hist" aria-label="Monthly catchment population and change"><thead><tr>'
    +'<th>Month</th><th>Population</th><th>Status</th><th>Change vs previous month</th><th>Change %</th><th>Source tab / cell</th>'
    +'</tr></thead><tbody>'+rows+'</tbody></table></div>'
    +'<p class="xs faint" style="margin:6px 0">Changes are calculated only for consecutive stated values. Carried and missing months stay visible with their status and source, but are not treated as new population observations.</p>';
}
function monthTable(){
  const all=S.reportSeries().slice().reverse();
  if(!all.length) return UI.empty({art:'search',title:'No returns yet',body:'Open a month, or load one from the spreadsheet, and the history starts here.'});
  const rows=[];
  all.forEach((m,i)=>{
    const prev=all[i+1],blood=bloodReading(m.key);
    const pct=prev&&prev.tests?Math.round((m.tests-prev.tests)/prev.tests*1000)/10:null;
    const rate=m.qualTests?Math.round(m.positives/m.qualTests*1000)/10:0;
    const population=populationForMonth(m.key),pop=population.value,status=population.status||'missing';
    const perThousand=count=>pop!=null&&pop>0?Math.round(count/pop*10000)/10:null;
    const fmtRate=value=>pop==null?'No population on file':value==null?'—':Number(value).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
    const populationSource=populationProvenance(population);
    const rateTitle=pop==null?'No population on file · '+populationSource
      :'Denominator '+U.fmtNum(pop)+' people · '+populationSource;
    const rateAria=(label,value)=>label+' per 1,000: '+(pop==null?'No population on file':value==null?'rate unavailable; population is zero':fmtRate(value)+' · '+rateTitle);
    rows.push('<tr data-month="'+m.key+'"><td class="rep-m">'+monthLabel(m.key)+' '+monthSourceBadge(m.key)+'</td>'
      +'<td class="num mono">'+U.fmtNum(m.tests)+'</td>'
      +'<td class="num">'+dirTag(pct)+'</td>'
      +'<td class="num mono">'+U.fmtNum(m.positives)+'</td>'
      +'<td class="num mono">'+rate+'%</td>'
      +'<td class="num mono" data-population-status="'+U.esc(status)+'" data-population-value="'+(pop==null?'':U.esc(pop))+'" data-population-tab="'+U.esc(population.tab||'')+'" data-population-source-cell="'+U.esc(population.sourceCell||'')+'" title="'+U.esc(populationSource)+'">'
        +(pop==null?'No population on file':U.fmtNum(pop))+'<small class="xs faint" style="display:block;text-align:right;font-weight:400">'+U.esc(populationSource)+'</small></td>'
      +'<td class="num mono" data-rate-population-status="'+U.esc(status)+'" data-rate-population-source-cell="'+U.esc(population.sourceCell||'')+'" title="'+U.esc(rateTitle)+'" aria-label="'+U.esc(rateAria('Tests',perThousand(m.tests)))+'">'+fmtRate(perThousand(m.tests))+'</td>'
      +'<td class="num mono" data-rate-population-status="'+U.esc(status)+'" data-rate-population-source-cell="'+U.esc(population.sourceCell||'')+'" title="'+U.esc(rateTitle)+'" aria-label="'+U.esc(rateAria('Positives',perThousand(m.positives)))+'">'+fmtRate(perThousand(m.positives))+'</td>'
      +'<td class="num mono">'+(m.samples?U.fmtNum(m.samples):'—')+'</td>'
      +'<td class="num mono" title="'+U.esc(bloodMetricNote(blood.metrics.used))+'">'+bloodMetricText(blood.metrics.used)+'</td>'
      +'<td class="num mono" title="'+U.esc(bloodMetricNote(blood.metrics.end))+'">'+bloodMetricText(blood.metrics.end)+'</td>'
      +'<td class="num">'+(canEdit()&&!(S.hasReportSourceMonth&&S.hasReportSourceMonth(m.key))?'<button class="rep-del" data-delete-month="'+U.esc(m.key)+'" title="Delete '+U.esc(monthLabel(m.key))+' from the record" aria-label="Delete '+U.esc(monthLabel(m.key))+'">'+UI.ic('trash-2',12)+'</button>':'')+'</td></tr>');
  });
  return '<div class="dt-scroll"><table class="dt rep-hist"><thead><tr><th>Month / source</th><th>Tests</th><th>Change</th><th>Positives</th><th>Positivity</th><th>Population used</th><th>Tests / 1,000</th><th>Positives / 1,000</th><th>Stool samples</th><th>Packs used · groups recorded</th><th>Calculated closing · groups complete</th><th></th></tr></thead>'
    +'<tbody>'+rows.join('')+'</tbody></table></div>';
}
function populationMonthWarnings(){
  const keys=S.reportMonths().slice().sort(),available=new Set(keys),warnings=[];
  keys.forEach(key=>{
    const previousKey=monthAdd(key,-1);
    if(!available.has(previousKey))return;
    const current=populationForMonth(key),previous=populationForMonth(previousKey);
    if(current.value===null||previous.value===null||current.value===previous.value)return;
    const sameYear=key.slice(0,4)===previousKey.slice(0,4),outsideJanuary=key.slice(5,7)!=='01';
    if(sameYear||outsideJanuary)warnings.push({key,previousKey,current,previous,sameYear,outsideJanuary});
  });
  return warnings;
}
function populationDataHealthCard(){
  const keys=S.reportMonths().slice().sort();
  const missing=keys.filter(key=>populationForMonth(key).status==='missing'&&S.reportMonthSource(key)!=='missing');
  const changed=populationMonthWarnings();
  const sourceConflicts=keys.flatMap(key=>{
    const month=S.reportMonth(key);
    return (month.sourceReview||[]).filter(item=>item.kind==='population-conflict').map(item=>({key,item}));
  });
  const mismatches=keys.map(key=>({key,meta:S.reportMonth(key).meta||{}})).filter(x=>
    (x.meta.tabMonth&&x.meta.tabMonth!==x.key)||x.meta.monthIdentitySource==='manual');
  const ambiguous=keys.filter(key=>(S.reportMonth(key).meta||{}).populationAmbiguous===true);
  const carried=keys.filter(key=>populationForMonth(key).status==='carried');
  const entries=[];
  missing.forEach(key=>{
    const population=populationForMonth(key),month=S.reportMonth(key),tab=population.tab||(month.meta||{}).workbookTab||(S.reportMonthSource(key)==='local'?'device record':'workbook tab');
    entries.push('<li><b>'+U.esc(monthLabel(key))+'</b> · tab <code>'+U.esc(populationTabLabel(tab))+'</code>'+(population.sourceCell?' · <code>'+U.esc(population.sourceCell)+'</code>':'')+' — No population on file. Enter a verified figure in Identification or follow up in the workbook.</li>');
  });
  mismatches.forEach(item=>{
    const description=item.meta.monthIdentitySource==='manual'
      ?'the month was manually selected during import'+(item.meta.tabMonth?'; tab name resolves to '+monthLabel(item.meta.tabMonth):'')
      :'tab name says '+monthLabel(item.meta.tabMonth)+'; identification fields '+(item.meta.yearCell||'Year')+'/'+(item.meta.monthCell||'Month')+' resolve to '+monthLabel(item.key)+'. The identification fields were used';
    entries.push('<li><b>'+U.esc(item.key)+'</b> · tab <code>'+U.esc(populationTabLabel(item.meta.workbookTab||''))+'</code> — '+U.esc(description)+'.</li>');
  });
  ambiguous.forEach(key=>entries.push('<li><b>'+U.esc(monthLabel(key))+'</b> · more than one population cell conflicts; compare the workbook tab before using a rate.</li>'));
  carried.forEach(key=>{
    const population=populationForMonth(key);
    entries.push('<li><b>'+U.esc(monthLabel(key))+'</b> · using '+U.fmtNum(population.value)+' carried from '+U.esc(population.sourceMonth||'an earlier month')+' · tab <code>'+U.esc(populationTabLabel(population.tab||''))+'</code>'+(population.sourceCell?' · <code>'+U.esc(population.sourceCell)+'</code>':'')+'.</li>');
  });
  changed.forEach(item=>entries.push('<li><b>'+U.esc(monthLabel(item.key))+'</b> · population changed from '+U.fmtNum(item.previous.value)+' to '+U.fmtNum(item.current.value)+' since '+U.esc(monthLabel(item.previousKey))+(item.sameYear?' within the same year':'')+(item.outsideJanuary?' and outside January':'')+'; verify the tab and cell.</li>'));
  sourceConflicts.forEach(({key,item})=>{
    const previous=[item.originalTab?populationTabLabel(item.originalTab):'',item.originalSourceCell||''].filter(Boolean).join(' · ')||'previous workbook read';
    const incoming=[item.incomingTab?populationTabLabel(item.incomingTab):'',item.incomingSourceCell||''].filter(Boolean).join(' · ')||'current workbook read';
    entries.push('<li><b>'+U.esc(monthLabel(key))+'</b> · population changed between workbook reads from '+U.fmtNum(item.originalValue)+' ('+U.esc(previous)+') to '+U.fmtNum(item.incomingValue)+' ('+U.esc(incoming)+'); review before using this denominator.</li>');
  });
  return UI.card({title:'Data Health · population',sub:'Workbook checks and Excel follow-up',icon:'shield-alert',
    body:entries.length?'<ul class="rep-data-health">'+entries.join('')+'</ul>':'<div class="rep-cmp-none">No missing population values, carried figures, or flagged month-to-month changes are on the loaded source.</div>',
    foot:'<span>Blank cells stay missing; carried values name their earlier source month. Population changes are normally expected in January.</span>'});
}
function bloodPeriodMetric(list,field){
  const monthly=(list||[]).map(month=>bloodReading(month.key).metrics[field]);
  const complete=monthly.filter(metric=>metric.complete);
  return {value:complete.length?U.sum(complete,metric=>metric.value):null,complete:complete.length,total:monthly.length};
}
function bloodPeriodText(metric){
  const count=metric.complete||0;
  return count?U.fmtNum(metric.value)+' · '+count+'/'+metric.total+' complete months':'— · 0/'+metric.total+' complete months';
}
function yearTable(){
  const r=S.reportRollup(),keys=S.reportMonths().slice().sort(),byYear=Object.create(null);
  keys.forEach(key=>{
    const year=key.slice(0,4),population=populationForMonth(key);
    (byYear[year]=byYear[year]||[]).push({key,population});
  });
  const annual=Object.keys(byYear).sort().map(year=>{
    const items=byYear[year],stated=items.find(item=>item.population.status==='stated'&&item.population.value!==null);
    const carried=items.find(item=>item.population.status==='carried'&&item.population.value!==null);
    return {year,population:stated&&stated.population||carried&&carried.population||null,
      month:stated&&stated.key||carried&&carried.key||null,independent:!!stated};
  });
  const annualByYear=Object.create(null);annual.forEach(row=>{annualByYear[row.year]=row;});
  const annualRows=annual.map(row=>{
    const previous=annualByYear[String(+row.year-1)]||null;
    const usable=row.independent&&row.population&&previous&&previous.independent&&previous.population&&previous.population.value>0;
    const change=usable?row.population.value-previous.population.value:null;
    const pct=usable?change/previous.population.value*100:null;
    const changeText=change===null?'—':(change>0?'+':change<0?'−':'')+U.fmtNum(Math.abs(change));
    const pctText=pct===null?'—':(pct>0?'+':pct<0?'−':'')+Math.abs(pct).toFixed(2)+'%';
    const provenance=row.population?populationProvenance(row.population):'No population on file';
    const population=row.population?U.fmtNum(row.population.value)+(row.independent?'':' · carried'):'No population on file';
    return '<tr data-population-year="'+row.year+'"><th scope="row">'+row.year+'</th><td class="num mono">'+population+'</td>'
      +'<td class="num mono">'+changeText+'</td><td class="num mono">'+pctText+'</td>'
      +'<td title="'+U.esc(provenance)+'">'+U.esc(provenance)+'</td></tr>';
  }).join('');
  const row=(x,prev)=>{
    const pct=prev&&prev.avg?Math.round((x.avg-prev.avg)/prev.avg*1000)/10:null;
    const recv=bloodPeriodMetric(x.list,'recv'),used=bloodPeriodMetric(x.list,'used');
    return '<tr><td class="rep-m">'+U.esc(x.key)+'</td><td class="num mono">'+x.months+'</td>'
      +'<td class="num mono">'+U.fmtNum(x.tests)+'</td><td class="num mono">'+U.fmtNum(x.avg)+'</td>'
      +'<td class="num">'+dirTag(pct)+'</td><td class="num mono">'+x.positivity+'%</td>'
      +'<td class="num mono" title="Complete eight-group months only">'+bloodPeriodText(recv)+'</td>'
      +'<td class="num mono" title="Complete eight-group months only">'+bloodPeriodText(used)+'</td></tr>';
  };
  const body=list=>list.map((x,i)=>row(x,list[i+1])).join('');
  return '<div class="dt-scroll"><table class="dt rep-hist"><thead><tr><th>Year</th><th>Months</th><th>Tests</th><th>Average a month</th><th>Change</th><th>Positivity</th><th>Received · complete-month subtotal</th><th>Used · complete-month subtotal</th></tr></thead><tbody>'
    +body(r.years)+'</tbody></table></div>'
    +'<h4 style="margin:14px 0 5px">Catchment population by calendar year</h4>'
    +'<div class="dt-scroll"><table class="dt rep-hist" aria-label="Annual catchment population"><thead><tr><th>Year</th><th>Population</th><th>Change vs previous year</th><th>Change %</th><th>Source tab / cell</th></tr></thead><tbody>'
    +annualRows+'</tbody></table></div>'
    +'<p class="xs faint" style="margin:6px 0">The first stated figure in each year is shown. Carried and missing values are not treated as independent annual observations; provenance names the original tab and cell.</p>'
    +'<div class="xs faint" style="margin-top:8px">Financial year (July–June) as the district reports it:</div>'
    +'<div class="dt-scroll"><table class="dt rep-hist" style="margin-top:4px"><thead><tr><th>Financial year</th><th>Months</th><th>Tests</th><th>Average a month</th><th>Change</th><th>Positivity</th><th>Received · complete-month subtotal</th><th>Used · complete-month subtotal</th></tr></thead><tbody>'
    +body(r.fy.slice().reverse())+'</tbody></table></div>'
    +'<p class="xs faint" style="margin-top:7px">Blood volume subtotals include only months with complete figures for all eight groups for that measure. Incomplete months are excluded, not treated as zero.</p>';
}
// HMIS numbers locate rows on the return; they are not part of the test name.
function testLabel(line){
  const group={b51:'Vaginal swab',b52:'Urethral swab',b53:'Urine microscopy'};
  const prefix=group[String(line.id||'').slice(0,3)];
  return (prefix?prefix+' — ':'')+(line.label||'');
}
function testOptions(lines,selected){
  return lines.map(r=>'<option value="'+U.esc(r.id)+'"'+(r.id===selected?' selected':'')+'>'+U.esc(testLabel(r.line))+'</option>').join('');
}
function chartLegend(items){
  return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin:8px 0" class="xs">'+items.map(([label,color])=>'<span><span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;background:'+color+'"></span>'+U.esc(label)+'</span>').join('')+'</div>';
}
function groupTrendCard(){
  const rows=S.reportBloodGroupSeries(bloodTrendGroup);
  const fmt=v=>v==null?'—':U.fmtNum(v);
  return UI.card({title:'Blood type over time',sub:'Compare requested, received, transfused, expired or lost, and returned packs for each blood type.',icon:'droplet',
    tools:'<label class="xs">Blood type <select class="select mono" id="repBloodGroup">'+S.REPORT_GROUPS.map(g=>'<option value="'+U.esc(g)+'"'+(g===bloodTrendGroup?' selected':'')+'>'+U.esc(g)+'</option>').join('')+'</select></label>',
    body:chartLegend([['Requested','var(--gold)'],['Received','#7595C8'],['Transfused','var(--teal-400)'],['Expired / lost','var(--rose-400)'],['Returned','#8C63B8']])+'<div id="repGroupTrend"></div><details style="margin-top:8px"><summary>Show monthly figures</summary><div class="dt-scroll" style="max-height:300px;overflow:auto"><table class="dt"><thead><tr><th>Month</th><th>Requested</th><th>Received</th><th>Transfused</th><th>Expired / lost</th><th>Returned</th></tr></thead><tbody>'
      +rows.map(r=>'<tr><td>'+U.esc(r.label)+'</td>'+['req','recv','used','expired','returned'].map(f=>'<td class="num mono">'+fmt(r[f])+'</td>').join('')+'</tr>').join('')
      +'</tbody></table></div></details>',
    foot:'<span>Each figure comes from that blood type’s recorded column. — means missing, not zero.</span>'});
}
function compareTestsCard(sm){
  const lines=(sm.lines||[]).filter(r=>!r.band);
  compareTests=compareTests.map((id,i)=>lines.some(r=>r.id===id)?id:(i<2?(lines[i]||lines[0]||{}).id||'':''));
  const years=Array.from(new Set(S.reportMonths().map(k=>k.slice(0,4)))).sort();
  if(!years.includes(compareYearA)) compareYearA=years.length>1?years[years.length-2]:years[0];
  if(!years.includes(compareYearB)) compareYearB=years[years.length-1];
  const options=y=>years.map(v=>'<option value="'+v+'"'+(v===y?' selected':'')+'>'+v+'</option>').join('');
  const controls='<div class="rep-compare-controls" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">'
    +compareTests.map((id,i)=>'<div><label class="xs">Examination '+(i+1)+'<select class="select" data-compare-index="'+i+'" id="repCompare'+(i<26?String.fromCharCode(65+i):String(i))+'">'
      +(i>=2?'<option value="">Choose a test</option>':'')+testOptions(lines,id)+'</select></label>'
      +(i>=2?'<button class="btn xs" data-remove-comparison="'+i+'" aria-label="Remove examination '+(i+1)+'">Remove</button>':'')+'</div>').join('')
    +'<button class="btn xs" data-add-comparison>Add examination</button></div>';
  const yearly='<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px"><label class="xs">First year<select class="select mono" id="repYearA">'+options(compareYearA)+'</select></label>'
    +'<label class="xs">Second year<select class="select mono" id="repYearB">'+options(compareYearB)+'</select></label></div>';
  return UI.card({title:'Compare examinations and years',sub:'Compare examinations over all recorded months, then compare the first examination month-by-month across two years.',icon:'chart-line',
    body:controls+'<div id="repCompareLegend"></div><div id="repCompareTests"></div>'+yearly+'<div id="repYearsLegend"></div><div id="repCompareYears"></div><div id="repCompareTable"></div>',
    foot:'<span>Missing figures are gaps, not zero. Breakdown rows represent recorded positives or counts, not extra tests.</span>'});
}
function trendCard(sm){
  const all=S.reportSeries();
  const lines=(sm.lines||[]).filter(r=>!r.band);
  const withData=lines.filter(r=>r.total>0||(r.pos||0)>0);
  if(!trendId || !lines.some(r=>r.id===trendId)){
    const fbc=lines.find(r=>/full blood count/i.test(r.line.label));
    trendId=(withData[0]&&withData[0].id)||(fbc&&fbc.id)||null;
  }
  const opts=lines.map(r=>'<option value="'+U.esc(r.id)+'"'+(r.id===trendId?' selected':'')+'>'+U.esc(testLabel(r.line))+'</option>').join('');
  const series=trendId?S.reportTestSeries(trendId):[];
  const line=lines.find(r=>r.id===trendId);
  const first=series.find(x=>x.total>0), last=[].concat(series).reverse().find(x=>x.total>0);
  const pct=first&&last&&first!==last&&first.total?Math.round((last.total-first.total)/first.total*1000)/10:null;
  return UI.card({title:'Follow one examination through time',sub:all.length>1?(series.length+' months on file · every figure read from the return of that month'):'One month on file — load the months before it and the line fills in',icon:'chart-line',cls:'rep-trend',
    tools:'<select class="select mono rep-trend-sel" id="repTrendSel">'+opts+'</select>',
    body:'<div class="rep-trend-head">'
      +(line?'<div><div class="rep-cmp-v mono">'+(line.any?U.fmtNum(line.total):'—')+'</div><div class="xs faint">'+U.esc(line.label)+' in '+monthLabel(sm.key)+'</div></div>':'')
      +(pct!=null?'<div class="rep-trend-delta">'+dirTag(pct)+'<span class="xs faint">since '+monthLabel(first.key)+'</span></div>':'')
      +'</div>'
      +'<div id="repTestTrend"></div>'
      +'<div class="rep-trend-mini">'+(series.length?series.slice(-6).map(x=>'<div><span class="xs faint">'+U.esc(x.label)+'</span><b class="mono">'+(x.total==null?'—':U.fmtNum(x.total))+'</b></div>').join(''):'')+'</div>'
      +'<details style="margin-top:12px"><summary>Choose a test to see its history</summary>'
      +'<div style="max-height:240px;overflow:auto;margin-top:8px">'
      +sm.sections.map(sec=>{const items=sec.rows.filter(r=>!r.band); return items.length?'<div class="xs faint" style="margin-top:8px">'+U.esc(sec.title)+'</div>'+items.map(r=>'<button class="btn xs" style="margin:3px" data-test-trend="'+U.esc(r.id)+'">'+U.esc(testLabel(r.line))+'</button>').join(''):'';}).join('')
      +'</div></details>',
    foot:'<span>Choose any examination on the form — full blood count, amylase, urea, HBV …</span>'
      +'<span class="mono">Missing figures are gaps, not zero</span>'});
}
function moversCard(sm){
  const all=S.reportSeries();
  const idx=all.findIndex(m=>m.key===sm.key);
  const prev=idx>0?all[idx-1]:null;
  if(!prev) return UI.card({title:'What moved since last month',sub:'Needs two months on file',icon:'activity',
    body:'<div class="rep-cmp-none">Load the month before this one and the examinations that rose and fell are listed here, biggest movement first.</div>'});
  const movers=S.reportMovers(prev.key,sm.key);
  const up=movers.filter(m=>m.change>0).slice(0,7), down=movers.filter(m=>m.change<0).slice(0,7);
  const row=(m)=>'<div class="list-row"><div class="lr-main"><div class="lr-title" style="font-size:11.4px">'+U.esc(m.label)+'</div>'
    +'<div class="lr-sub">'+U.fmtNum(m.from)+' → '+U.fmtNum(m.to)+'</div></div>'
    +'<span class="mono xs" style="color:var(--'+(m.change>0?'pos':'crit')+')">'+(m.change>0?'+':'')+U.fmtNum(m.change)+'</span></div>';
  return UI.card({title:'What moved since '+monthLabel(prev.key),sub:'Examinations by change in the number carried out',icon:'activity',
    body:'<div class="grid-12" style="gap:12px"><div class="c6"><div class="eyebrow" style="margin-bottom:6px">Rising</div>'+(up.length?up.map(row).join(''):'<p class="xs faint">Nothing rose.</p>')+'</div>'
      +'<div class="c6"><div class="eyebrow" style="margin-bottom:6px">Falling</div>'+(down.length?down.map(row).join(''):'<p class="xs faint">Nothing fell.</p>')+'</div></div>',
    foot:'<span>Biggest movements first, on the examinations the form counts</span>'
      +'<span class="mono">'+movers.length+' moved</span>'});
}
function sectionsOverTime(){
  const all=S.reportSeries();
  const keys=S.REPORT_SECTIONS.map(x=>x.key);
  const used=keys.filter(k=>all.some(m=>m.sections[k]>0));
  if(!used.length) return '<p class="xs faint">No section carries a figure yet.</p>';
  return '<div class="dt-scroll"><table class="dt rep-hist"><thead><tr><th>Month</th>'
    +used.map(k=>{ const sec=S.REPORT_SECTIONS.find(x=>x.key===k); return '<th>'+U.esc(sec.no+'. '+sec.title)+'</th>'; }).join('')
    +'</tr></thead><tbody>'
    +all.slice().reverse().map(m=>'<tr><td class="rep-m">'+monthLabel(m.key)+'</td>'
      +used.map(k=>'<td class="num mono">'+(m.sections[k]?U.fmtNum(m.sections[k]):'—')+'</td>').join('')+'</tr>').join('')
    +'</tbody></table></div>';
}
function analysisTab(sm){
  const all=S.reportSeries(),blood=bloodReading(sm.key);
  const deltas=S.reportDeltaSeries();
  const cur=deltas.find(x=>x.key===sm.key)||{};
  return historyStatus()+'<div class="rep-panel">'
    +timelineBar(sm)
    +'<div class="rep-cmp-wrap">'+compareStrip(sm)+'</div>'
    +'<div class="grid-12" style="gap:14px;margin-top:14px">'
      +'<div class="c7">'+UI.card({title:'Month by month',sub:'Every return on file, newest first · change against the month before',icon:'calendar-days',
        body:monthTable(),foot:'<span>Per-1,000 rates use that month\u2019s displayed population; no rate is shown when it is missing or zero. A row opens the return.</span><span class="mono">'+all.length+' months</span>'})+'</div>'
      +'<div class="c5">'+UI.card({title:'Year by year',sub:'Tests carried out, rolled up as the district reads them',icon:'layers',
        body:yearTable(),foot:'<span>Average a month is the fair comparison between a full year and a part year</span>'
          +'<span class="mono">'+all.length+' months</span>'})+'</div>'
    +'</div>'
    +'<div class="grid-12" style="gap:14px;margin-top:14px"><div class="c12">'+UI.card({title:'Population change by month',sub:'Stored population value, status, source and change against the previous month',icon:'users',
      body:populationChangeTable(),foot:'<span>Only consecutive stated figures are compared; carried and missing months remain labelled, not inferred.</span>'
        +'<span class="mono">'+S.reportMonths().length+' months</span>'})+'</div></div>'
    +'<div class="grid-12" style="gap:14px;margin-top:14px"><div class="c12">'+populationDataHealthCard()+'</div></div>'
    +(all.length>1?('<div class="grid-12" style="gap:14px;margin-top:14px"><div class="c12">'
      +UI.card({title:'Movement, month by month',sub:'Each month against the month before it — the count it moved by, and the percentage',
        icon:'activity',body:'<div id="repDelta"></div>',
        foot:'<span>'+(cur.pct!=null?(U.esc(monthLabel(sm.key))+' moved '+(cur.change>0?'+':'')+U.fmtNum(cur.change)+' tests ('+(cur.change>0?'+':'')+cur.pct+'%) on '+U.esc(monthLabel(cur.prevKey))):'This month has no month before it on file yet')+'</span>'
          +'<span class="mono">'+deltas.filter(d=>d.change!=null).length+' steps</span>'})
      +'</div></div>'):'')
    +'<div class="grid-12" style="gap:14px;margin-top:14px">'
      +'<div class="c7">'+trendCard(sm)+'</div>'
      +'<div class="c5">'+moversCard(sm)+'</div>'
    +'</div>'
    +'<div style="margin-top:14px">'+compareTestsCard(sm)+'</div>'
    +'<div style="margin-top:14px">'+groupTrendCard()+'</div>'
    +(all.length?('<div class="grid-12" style="gap:14px;margin-top:14px">'
      +'<div class="c6">'+UI.card({title:'Positivity through the months',sub:'Positive results as a share of the qualitative tests in the same month',icon:'chart-pie',
        body:'<div id="repPositivity"></div>',
        foot:'<span>'+(cur.positivesChange!=null?('positives '+(cur.positivesChange>0?'+':'')+U.fmtNum(cur.positivesChange)+' on '+U.esc(monthLabel(cur.prevKey))):'')+'</span>'
          +'<span class="mono">'+U.fmtNum(sm.totals.qualPositives)+' positive</span>'})+'</div>'
      +'<div class="c6">'+UI.card({title:'The blood bank over time',sub:'Packs received and used · complete eight-group monthly totals only',icon:'droplet',
        body:'<div id="repBloodTrend"></div>',
        foot:'<span>'+(function(){
            const missing=all.filter(m=>!m.bloodKnown).map(m=>m.label);
            const partial=all.filter(m=>m.bloodKnown&&(m.bloodRecv===null||m.bloodUsed===null)).map(m=>m.label);
            const notes=[];
            if(missing.length)notes.push('No blood-supply block for '+missing.slice(0,3).join(', ')+(missing.length>3?' and '+(missing.length-3)+' more':'')+' — load the workbook again and section VIII comes in with it');
            if(partial.length)notes.push(partial.length+' month'+(partial.length===1?' has':'s have')+' incomplete group figures and is left out of the trend');
            if(!notes.length)notes.push('All plotted monthly totals require recorded figures for all eight groups.');
            return notes.join(' · ');
          })()+'</span>'
          +'<span class="mono">'+(blood.metrics.used.known?bloodMetricText(blood.metrics.used)+' packs used this month':'no blood-bank figures recorded')+'</span>'})+'</div>'
    +'</div>'):'')
    +mapCard(sm.key)
    +'<div class="grid-12" style="gap:14px;margin-top:14px">'
      +'<div class="c12">'+UI.card({title:'Where the work sat, month by month',sub:'Tests by section of the return',icon:'chart-line',
        body:'<div id="repSecTrend"></div>',foot:'<span>Each line is one section of the form</span><span class="mono">'+S.REPORT_SECTIONS.filter(x=>all.some(m=>m.sections[x.key]>0)).length+' sections used</span>'})+'</div>'
    +'</div>'
    +'</div>'
    +vaultCard()
    +'<div class="rep-loadbar">'
      +'<div><div class="rep-loadbar-t">'+(all.length>1?'Add more months to the history':'The history starts with the months behind this one')+'</div>'
      +'<div class="xs faint">The district\u2019s workbook has a sheet for every month. Load it whole and every comparison above fills in — month over month, year over year, and each examination\u2019s trend.</div></div>'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary sm" data-load-wb>'+UI.ic('folder-open',14)+'Load the workbook</button>'
      +'<button class="btn sm" data-import>'+UI.ic('clipboard-list',14)+'Paste one sheet</button></div>'
    +'</div>'
    +'<div class="rep-analysis-head"><h2>'+U.esc(monthLabel(sm.key))+' in full</h2><span class="xs faint">The rankings for the month at the marker — every figure read off that month\u2019s return.</span></div>'
    +'<div class="rep-panel">'+analysis(sm)+'</div>';
}
function drawHistoryCharts(root,sm){
  drawCharts(root,sm);
  const all=S.reportSeries();
  /* the month-over-month movement, whole history at once */
  const dl=root.querySelector('#repDelta');
  if(dl){
    const deltas=S.reportDeltaSeries();
    C.delta(dl,{id:'repDelta',height:210,
      items:deltas.map(d=>({label:d.label,tests:d.tests,value:d.change,pct:d.pct,prev:d.prev,key:d.key,current:d.key===sm.key}))});
    /* a bar is a month: clicking it winds the whole page back or forward */
    dl.querySelectorAll('[data-key]').forEach(b=>b.addEventListener('click',()=>{
      if(b.dataset.key===pickMonth()) return;
      monthKey=b.dataset.key; renderInner(root);
    }));
  }
  /* positivity: positive results as a share of that month's qualitative tests */
  const pos=root.querySelector('#repPositivity');
  if(pos&&all.length<2)pos.innerHTML='<div class="rep-cmp-none">At least two monthly returns are needed to draw a positivity trend.</div>';
  else if(pos){
    C.line(pos,{id:'repPositivity',height:200,padLeft:52,zeroBase:true,yFmt:v=>Math.round(v)+'%',
      series:[{name:'Positivity',color:'var(--rose-400)',values:all.map(m=>m.qualTests?Math.round(m.positives/m.qualTests*1000)/10:null)}],
      labels:all.map(m=>m.label)});
  }
  /* the blood bank, received against transfused */
  const bl=root.querySelector('#repBloodTrend');
  if(bl){
    const series=[
      {name:'Received',color:'var(--gold)',values:all.map(m=>m.bloodRecv)},
      {name:'Used',color:'var(--teal-400)',values:all.map(m=>m.bloodUsed)}
    ].filter(item=>item.values.filter(value=>value!==null).length>=2);
    if(!series.length)bl.innerHTML='<div class="rep-cmp-none">Not enough complete monthly figures to draw a trend. At least two months with all eight groups recorded for a measure are required; partial values remain gaps.</div>';
    else C.line(bl,{id:'repBloodTrend',height:200,padLeft:44,series,labels:all.map(m=>m.label)});
  }
  const bg=root.querySelector('#repBloodGroup');
  if(bg) bg.onchange=()=>{bloodTrendGroup=bg.value;renderInner(root);};
  const groupEl=root.querySelector('#repGroupTrend');
  if(groupEl){
    const series=S.reportBloodGroupSeries(bloodTrendGroup);
    C.line(groupEl,{id:'repGroupTrend',height:230,aria:'Blood type '+bloodTrendGroup+' monthly history',labels:series.map(x=>x.label),
      series:[['Requested','req','var(--gold)'],['Received','recv','#7595C8'],['Transfused','used','var(--teal-400)'],['Expired / lost','expired','var(--rose-400)'],['Returned','returned','#8C63B8']]
        .map(([name,field,color])=>({name,color,area:false,values:series.map(x=>x[field])}))});
  }
  root.querySelectorAll('[data-compare-index]').forEach(sel=>{sel.onchange=()=>{compareTests[+sel.dataset.compareIndex]=sel.value;renderInner(root);};});
  const addComparison=root.querySelector('[data-add-comparison]'); if(addComparison) addComparison.onclick=()=>{compareTests.push('');renderInner(root);};
  root.querySelectorAll('[data-remove-comparison]').forEach(b=>{b.onclick=()=>{compareTests.splice(+b.dataset.removeComparison,1);renderInner(root);};});
  ['A','B'].forEach(which=>{const sel=root.querySelector('#repYear'+which);if(sel) sel.onchange=()=>{if(which==='A')compareYearA=sel.value;else compareYearB=sel.value;renderInner(root);};});
  const comp=root.querySelector('#repCompareTests'), yearEl=root.querySelector('#repCompareYears');
  const lines=(sm.lines||[]).filter(r=>!r.band), lineA=lines.find(r=>r.id===compareTests[0]), lineB=lines.find(r=>r.id===compareTests[1]);
  if(comp&&lineA&&lineB){
    const a=S.reportTestSeries(compareTests[0]), b=S.reportTestSeries(compareTests[1]);
    const chartSeries=[{name:testLabel(lineA.line),color:'var(--gold)',area:false,values:a.map(x=>x.total)},
      {name:testLabel(lineB.line),color:'var(--teal-400)',area:false,values:b.map(x=>x.total)}];
    const moreColors=['#7595C8','#8C63B8','#D9A13B','#3FA57E','#E26D6D'];
    compareTests.slice(2).forEach((id,i)=>{const line=lines.find(r=>r.id===id);if(line) chartSeries.push({name:testLabel(line.line),color:moreColors[i%moreColors.length],area:false,values:S.reportTestSeries(id).map(x=>x.total)});});
    const legend=root.querySelector('#repCompareLegend'); if(legend) legend.innerHTML=chartLegend(chartSeries.map(x=>[x.name,x.color]));
    C.line(comp,{id:'repCompareTests',height:230,aria:'Comparison of examination counts',labels:a.map(x=>x.label),series:chartSeries});
  }
  if(yearEl&&lineA&&compareYearA&&compareYearB){
    const a=S.reportTestYearSeries(compareTests[0],compareYearA), b=S.reportTestYearSeries(compareTests[0],compareYearB);
    const legend=root.querySelector('#repYearsLegend'); if(legend) legend.innerHTML=chartLegend([[compareYearA,'var(--gold)'],[compareYearB,'var(--teal-400)']]);
    C.line(yearEl,{id:'repCompareYears',height:230,aria:'Examination by calendar month and year',labels:a.map(x=>x.label),series:[
      {name:compareYearA,color:'var(--gold)',area:false,values:a.map(x=>x.total)},
      {name:compareYearB,color:'var(--teal-400)',area:false,values:b.map(x=>x.total)}]});
    const table=root.querySelector('#repCompareTable'), fmt=x=>x==null?'—':U.fmtNum(x);
    if(table) table.innerHTML='<details><summary>Show '+U.esc(testLabel(lineA.line))+' by month</summary><div class="dt-scroll"><table class="dt"><thead><tr><th>Month</th><th>'+U.esc(compareYearA)+'</th><th>'+U.esc(compareYearB)+'</th></tr></thead><tbody>'
      +a.map((x,i)=>'<tr><td>'+U.esc(x.label)+'</td><td class="num mono">'+fmt(x.total)+'</td><td class="num mono">'+fmt(b[i].total)+'</td></tr>').join('')+'</tbody></table></div></details>';
  }
  /* the chosen examination through every month on file */
  const el=root.querySelector('#repTestTrend');
  if(el){
    const series=trendId?S.reportTestSeries(trendId):[];
    if(series.length<2){
      const one=series[0];
      el.innerHTML='<div class="rep-trend-single"><div class="rep-trend-v">'+(one&&one.total!=null?U.fmtNum(one.total):'—')+'</div>'
        +'<div class="xs faint">'+U.esc(one?one.label:'')+' · the trend needs a second month</div></div>';
    } else {
      C.line(el,{id:'repTestTrend',height:230,padLeft:56,series:[{name:'Tests',color:'var(--gold)',values:series.map(x=>x.total)}],
        labels:series.map(x=>x.label)});
    }
  }
  const sel=root.querySelector('#repTrendSel');
  if(sel) sel.onchange=()=>{ trendId=sel.value; renderInner(root); };
  root.querySelectorAll('[data-test-trend]').forEach(b=>b.onclick=()=>{
    trendId=b.dataset.testTrend; renderInner(root);
    const card=root.querySelector('.rep-trend'); if(card&&card.scrollIntoView) card.scrollIntoView({block:'nearest'});
  });
  /* every section, month by month */
  const st=root.querySelector('#repSecTrend');
  if(st&&all.length>=2){
    const keys=S.REPORT_SECTIONS.map(x=>x.key).filter(k=>all.some(m=>m.sections[k]>0));
    const tones=['var(--gold)','var(--teal-400)','var(--rose-400)','#7595C8','#3FA57E','#D9A13B','#8C93A3','#A3212E','#6B3C7A'];
    C.line(st,{id:'repSecTrend',height:280,padLeft:60,
      series:keys.map((k,i)=>({name:S.REPORT_SECTIONS.find(x=>x.key===k).title,color:tones[i%tones.length],
        values:all.map(m=>m.sections[k])})),
      labels:all.map(m=>m.label)});
  } else if(st){
    st.innerHTML='<div class="rep-cmp-none">One month on file — the section lines appear once a second month is loaded.</div>';
  }
}

/* ——— The history, kept online ————————————————————————
   The register is one document and is rewritten whole on every change; a monthly return
   is a record and must not be. So the months are also published one row each to a table
   of their own, where they stay: on a new phone, after a cleared browser, after a
   register that was started again. One press, once — and from then on the record is
   fetched wherever the console is opened. */
function vaultCard(){
  /* BFF history is an authenticated read-only source; do not offer the legacy
     direct-REST Save/Fetch controls in this build. */
  if(window.LS&&LS.sync&&LS.sync.vaultReadOnly&&LS.sync.vaultReadOnly())return '';
  const v=(window.LS&&LS.sync&&LS.sync.vaultStatus)?LS.sync.vaultStatus():null;
  if(!v||!v.configured) return '';
  const months=S.reportMonths();
  const online=v.months;
  const state=online==null?'never saved from this device':(online+' month'+(online===1?'':'s')+' kept online');
  return '<div class="rep-vault">'
    +'<div class="rep-vault-ic">'+UI.ic('cloud',16)+'</div>'
    +'<div class="rep-vault-body"><div class="rep-vault-t">Keep the history online</div>'
      +'<div class="xs faint">'+months.length+' month'+(months.length===1?'':'s')+' on this device · '+U.esc(state)
        +(v.at?' · last saved '+U.relTime(v.at):'')+'</div>'
      +'<div class="xs faint" style="margin-top:3px">Each new month is saved separately. An existing online month is not overwritten; different copies need review.</div></div>'
    +'<button class="btn sm" data-vault-pull>'+UI.ic('download',13)+'Fetch</button>'
    +'<button class="btn sm primary" data-vault-save>'+UI.ic('cloud',13)+'Save online</button>'
  +'</div>';
}
async function vaultSave(){
  if(!canEdit()) return UI.toast('Sign in to publish the history',{type:'warn'});
  const months=S.reportMonths();
  if(!months.length) return UI.toast('No months on file yet',{type:'warn'});
  const t=UI.toast('Saving '+months.length+' month'+(months.length===1?'':'s')+' online…',{type:'info',duration:4000});
  try{
    const r=await LS.sync.vaultPushAll();
    if(r.reason) return UI.toast(r.reason,{type:'warn',duration:9000});
    if(r.tableMissing) return UI.toast('The online table is missing — run the SQL in supabase/schema.sql',{type:'warn',duration:8000});
    if(r.ok) UI.toast(r.done+' month'+(r.done===1?'':'s')+' saved online — they stay there',{type:'ok'});
    else UI.toast(r.done+' saved · '+r.failed+' not saved. Existing online months are not overwritten; review differences before proceeding.',{type:'warn',duration:10000});
    renderInner(rootEl);
  }catch(e){ UI.toast('Could not save the history: '+(e.message||e),{type:'crit',duration:8000}); }
}
async function vaultFetch(){
  try{
    const r=await LS.sync.vaultMerge();
    UI.toast(r.total+' month'+(r.total===1?'':'s')+' online · '+(r.added+r.updated)+' brought in'+(r.conflicts&&r.conflicts.length?' · '+r.conflicts.length+' different copies need review':''),{type:r.conflicts&&r.conflicts.length?'warn':'ok'});
    renderInner(rootEl);
  }catch(e){ UI.toast('Could not reach the online record: '+(e.message||e),{type:'warn'}); }
}

function sourceSheetModal(){
  const names=S.reportSourceSheets();
  if(!names.length) return;
  UI.modal({title:'Original workbook values',sub:'Read-only source cells and formulas, including the Data sheet. Edits belong on the monthly return; the original remains unchanged.',width:'min(800px,100%)',
    body:'<label>Sheet <select class="select" id="sourceSheet">'+names.map(n=>'<option value="'+U.esc(n)+'">'+U.esc(n)+'</option>').join('')+'</select></label><div id="sourceCells" style="max-height:55vh;overflow:auto;margin-top:12px"></div>',
    foot:'<button class="btn" data-close>Close</button>',
    onMount:(el)=>{const select=el.querySelector('#sourceSheet'),body=el.querySelector('#sourceCells');
      const draw=()=>{body.innerHTML='<table class="dt"><thead><tr><th>Cell</th><th>Recorded value</th><th>Formula, if any</th></tr></thead><tbody>'
        +S.reportSourceCells(select.value).map(x=>'<tr><td class="mono">'+U.esc(x[0])+'</td><td>'+U.esc(String(x[1]))+'</td><td class="mono">'+U.esc(x[2]||'')+'</td></tr>').join('')+'</tbody></table>';};
      select.onchange=draw; draw();}});
}
/* ——— Rows the form could not place ————————————————————————
   Every sheet has a few rows written in words the form does not use. They carry
   figures, so they are kept and listed here rather than dropped: the reader picks the
   line each one belongs to, once, and that wording is remembered for every month after. */
function sourceFigureEvidence(row){
  return (row&&Array.isArray(row.figures)?row.figures:[]).map(item=>{
    const field=item.field?item.field+' = ':'';
    if(Array.isArray(item.derivedFrom))return field+(item.value==null?'not calculable':U.fmtNum(item.value))
      +' from '+item.derivedFrom.join(' + ');
    return (item.field?item.field+' · ':'')+(item.cell||'cell not recorded')+' = '
      +(item.value==null?'not recorded / not numeric':U.fmtNum(item.value));
  }).join(' · ');
}
function mapCard(key){
  const rows=S.reportUnmatched(key)||[];
  if(!rows.length) return '';
  const readOnly=!!(S.hasReportSourceMonth&&S.hasReportSourceMonth(key));
  return '<div class="rep-map">'
    +'<div class="rep-map-ic">'+UI.ic('circle-help',16)+'</div>'
    +'<div class="rep-map-body"><div class="rep-map-t">'+rows.length+' row'+(rows.length===1?'':'s')+' on the '+monthLabel(key)+' sheet carried figures but matched no line of the form</div>'
    +'<div class="xs faint" style="margin-top:2px">'
      +rows.slice(0,4).map(r=>U.esc(r.label)+(r.sourceCell?' <span class="mono">'+U.esc(r.sourceCell)+'</span>':'')+' <span class="mono">'+r.nums.map(x=>x==null?'—':U.fmtNum(x)).join(' · ')+'</span>')
        .join(' &nbsp;·&nbsp; ')+(rows.length>4?' …':'')+'</div>'
    +(rows.slice(0,4).some(r=>r.figures&&r.figures.length)?'<div class="xs faint" style="margin-top:4px">'
      +rows.slice(0,4).map(r=>sourceFigureEvidence(r)?U.esc(r.label)+': '+U.esc(sourceFigureEvidence(r)):'').filter(Boolean).join(' · ')
      +(rows.length>4?' …':'')+'</div>':'')
    +'<div class="xs faint" style="margin-top:4px">'+(readOnly
      ?'The official aggregate is read-only and retains review counts, not row labels or cell references; this view cannot map its source rows.'
      :'This row is retained separately and is not included in the mapped totals until placed. You can map it to an existing examination or add a new one.')+'</div></div>'
    +(readOnly?'':'<button class="btn sm" data-map-rows="'+U.esc(key)+'">'+UI.ic('check',13)+'Place them</button>')
  +'</div>';
}
function addUnmatchedAsNew(key,row){
  if(!canEdit()||S.hasReportSourceMonth&&S.hasReportSourceMonth(key))
    return UI.toast('This workbook source is read-only; make a local import before changing its mappings',{type:'warn'});
  if(!row||!row.label)return;
  const count=(row.nums||[]).filter(value=>value!=null).length;
  const mode=count>=4?'pn2':count===3?'posage3':count===2?'pn':'quant';
  const sectionOptions=S.REPORT_SECTIONS.map(section=>'<option value="'+U.esc(section.key)+'"'+(section.key==='other'?' selected':'')+'>'
    +U.esc(section.no+'. '+section.title)+'</option>').join('');
  UI.modal({title:'Add an examination from the unmapped row',
    sub:'The source row will remain separate from the mapped totals until you confirm this new line. Its original wording is retained for this month.',
    width:'min(520px,100%)',
    body:'<div class="field"><label>Examination name</label><input class="input" id="newUnmatchedLabel" value="'+U.esc(row.label)+'"></div>'
      +'<div class="form-grid" style="margin-top:10px"><div class="field"><label>Report section</label><select class="select" id="newUnmatchedSection">'+sectionOptions+'</select></div>'
      +'<div class="field"><label>Figure type</label><select class="select" id="newUnmatchedMode">'
        +'<option value="pn"'+(mode==='pn'?' selected':'')+'>Positives and negatives</option>'
        +'<option value="pn2"'+(mode==='pn2'?' selected':'')+'>Positives, negatives and age split</option>'
        +'<option value="posage3"'+(mode==='posage3'?' selected':'')+'>Age groups; positives are summed</option>'
        +'<option value="quant"'+(mode==='quant'?' selected':'')+'>Single total</option></select></div></div>'
      +'<p class="xs faint">Workbook label cell '+U.esc(row.sourceCell||'not recorded')+' · '+U.esc(sourceFigureEvidence(row)||'figures '+(row.nums||[]).map(n=>n==null?'—':U.fmtNum(n)).join(' · '))+'.</p>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Add the line and place this row</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const label=(el.querySelector('#newUnmatchedLabel').value||'').trim();
        if(!label)return UI.toast('Name the examination',{type:'warn'});
        const lineId=S.reportAddLine({label,section:el.querySelector('#newUnmatchedSection').value,
          mode:el.querySelector('#newUnmatchedMode').value,indent:1});
        if(!lineId)return UI.toast('The new examination could not be added',{type:'warn'});
        const placed=S.reportPlaceRows(key,[{label:row.label,lineId,nums:row.nums,source:row.source}]);
        if(!placed){S.reportRemoveLine(lineId);return UI.toast('The row was not placed; the saved month has not been changed',{type:'warn',duration:8000});}
        close();UI.toast('“'+label+'” added and the row placed in '+monthLabel(key),{type:'ok'});renderInner(rootEl);
      };
    }});
}
function mapModal(key){
  if(!canEdit()) return UI.toast('Sign in to change a month',{type:'warn'});
  const rows=S.reportUnmatched(key);
  if(!rows.length) return;
  const lines=S.reportLines().filter(l=>l.mode!=='band');
  const options='<option value="">— leave it out —</option>'
    +S.REPORT_SECTIONS.map(sec=>{
      const inSec=lines.filter(l=>l.section===sec.key&&!l.breakdown);
      if(!inSec.length) return '';
      return '<optgroup label="'+U.esc(sec.no+'. '+sec.title)+'">'
        +inSec.map(l=>'<option value="'+U.esc(l.id)+'">'+U.esc((l.no?l.no+' ':'')+l.label)+'</option>').join('')
      +'</optgroup>';
    }).join('');
  UI.modal({title:'Place '+rows.length+' row'+(rows.length===1?'':'s')+' of the '+monthLabel(key)+' sheet',
    sub:'The wording on the sheet, the figures it carried, and the line of the form it belongs to. Chosen once, remembered for every month after.',
    width:'min(720px,100%)',
    body:'<div class="rep-map-list">'+rows.map((r,i)=>
        '<div class="rep-map-row"><div class="rep-map-lbl"><b>'+U.esc(r.label)+'</b><span class="mono xs faint">'
          +(r.sourceCell?'Label cell '+U.esc(r.sourceCell)+' · ':'')+r.nums.map(n=>n==null?'—':U.fmtNum(n)).join(' · ')+'</span>'
          +(sourceFigureEvidence(r)?'<span class="xs faint">'+U.esc(sourceFigureEvidence(r))+'</span>':'')+'</div>'
        +'<select class="select" data-place="'+i+'">'+options+'</select>'
        +'<button class="btn xs" type="button" data-add-new="'+i+'">Add new…</button></div>').join('')+'</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',14)+'Place the rows</button>',
    onMount:(el,close)=>{
      el.querySelectorAll('[data-add-new]').forEach(button=>button.onclick=()=>{
        const row=rows[+button.dataset.addNew];
        close();addUnmatchedAsNew(key,row);
      });
      el.querySelector('[data-save]').onclick=()=>{
        const places=[];
        el.querySelectorAll('[data-place]').forEach(sel=>{
          if(!sel.value) return;
          const r=rows[+sel.dataset.place];
          places.push({label:r.label,lineId:sel.value,nums:r.nums,source:r.source});
        });
        if(!places.length) return UI.toast('Choose a line for at least one row',{type:'warn'});
        if(!S.reportPlaceRows(key,places)) return UI.toast('Nothing placed: an existing figure differs, or two rows target the same examination.',{type:'warn',duration:9000});
        close(); UI.toast(places.length+' row'+(places.length===1?'':'s')+' placed — and remembered',{type:'ok'});
        renderInner(rootEl);
      };
    }});
}

/* ——— Loading past months ————————————————————————————————
   The district's workbook holds a sheet per month. Two ways in, both kept because
   one is quicker and the other always works: the .xlsx itself (read on the device,
   every sheet at once) or a sheet pasted from Excel. Whatever comes in is matched to
   the form line by line, and a row that matches nothing is reported rather than
   guessed at — nothing is invented to fill a month. */
const MONTH_ABBR={jan:1,january:1,feb:2,february:2,mar:3,march:3,apr:4,april:4,may:5,jun:6,june:6,jul:7,july:7,
  aug:8,august:8,sep:9,sept:9,september:9,oct:10,october:10,nov:11,november:11,dec:12,december:12};
const excelColumn=index=>{let n=index+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
function sourceCell(rows,rowIndex,columnIndex){
  const row=rows&&rows[rowIndex], line=Number(row&&row._sourceRow)||rowIndex+1;
  return excelColumn(columnIndex)+line;
}
function identificationFields(rows){
  const found={year:null,month:null};
  (Array.isArray(rows)?rows:[]).slice(0,40).forEach((row,r)=>{
    if(!Array.isArray(row))return;
    row.forEach((cell,c)=>{
      const label=normLabel(cell);
      const field=label==='5year'||label==='year'?'year':label==='6month'||label==='month'?'month':'';
      if(!field||found[field])return;
      found[field]={value:row[c+1]==null?'':row[c+1],cell:sourceCell(rows,r,c+1),labelCell:sourceCell(rows,r,c)};
    });
  });
  return found;
}
/* A sheet is named the way the district names it — “Oct 26”, “September 2024”,
   “Sep-25”, “2024-10”, “11/2026”, “2026/11”. The workbook's A) Report Identification
   fields take precedence; a tab name is only a fallback, and a disagreement is kept
   for review rather than silently changing the report's own month. */
function monthFromName(name){
  const raw=String(name||'').trim();
  const iso=/^(\d{4})[-_ ](\d{1,2})$/.exec(raw);
  if(iso){ const m=+iso[2]; if(m>=1&&m<=12) return iso[1]+'-'+String(m).padStart(2,'0'); }
  /* a month and a full year written as numbers: “11/2026” or “2026/11”, also with
     “-”, “.” or “_”. A two-digit year is not accepted here — “11/26” is not a date
     anyone should have to guess. */
  const numeric=/^(\d{1,2})\s*[\/\-._]\s*(\d{4})$/.exec(raw)||/^(\d{4})\s*[\/\-._]\s*(\d{1,2})$/.exec(raw);
  if(numeric){
    const yearFirst=/^\d{4}/.test(raw), m=+(yearFirst?numeric[2]:numeric[1]), y=+(yearFirst?numeric[1]:numeric[2]);
    if(m>=1&&m<=12) return y+'-'+String(m).padStart(2,'0');
  }
  const t=raw.toLowerCase().replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
  const words=t.split(' ');
  let mon=0, yr=0;
  words.forEach(w=>{
    if(MONTH_ABBR[w]) mon=MONTH_ABBR[w];
    else if(/^(19|20)\d{2}$/.test(w)) yr=+w;
    else if(/^\d{2}$/.test(w)&&!yr&&!mon) { /* “Oct 26” — the year needs the month beside it */ }
  });
  if(!mon) return '';
  const two=words.find(w=>/^\d{2}$/.test(w)&&+w<=99&&+w>12);
  if(!yr && two!=null) yr=2000+ +two;
  if(!yr) return '';
  return yr+'-'+String(mon).padStart(2,'0');
}
function monthFromIdentification(rows){
  const fields=identificationFields(rows), monthField=fields.month, yearField=fields.year;
  if(!monthField||!yearField)return '';
  const rawMonth=String(monthField.value==null?'':monthField.value).trim().toLowerCase();
  const mon=/^\d{1,2}$/.test(rawMonth)?+rawMonth:MONTH_ABBR[rawMonth];
  const yearText=String(yearField.value==null?'':yearField.value).trim();
  const years=/^((?:19|20)\d{2})(?:\s*\/\s*((?:19|20)\d{2}))?$/.exec(yearText);
  if(!mon||mon<1||mon>12||!years)return '';
  const first=+years[1], second=years[2]?+years[2]:first;
  const year=years[2]?(mon>=7?first:second):first;
  return year+'-'+String(mon).padStart(2,'0');
}
function monthFromRows(rows){ return monthFromIdentification(rows); }
function monthIdentity(name,rows){
  const fields=identificationFields(rows), reportMonth=monthFromIdentification(rows), tabMonth=monthFromName(name);
  return {month:reportMonth||tabMonth,reportMonth,tabMonth,
    source:reportMonth?'identification':tabMonth?'tab-name':'missing',
    yearCell:fields.year&&fields.year.cell||null,monthCell:fields.month&&fields.month.cell||null,
    disagreement:!!(reportMonth&&tabMonth&&reportMonth!==tabMonth)};
}
const normLabel=x=>String(x==null?'':x).toLowerCase().replace(/[^a-z0-9]+/g,'');
/* What every monthly tab must carry before a single figure is read — the district
   HMIS layout's four block headings on one row, the “6. Month”/“5. Year” cells that
   say which month it is, and the “Exams / Positive / Negative” results heading. A tab
   that lacks one of these is reported by name, with the missing item in the sheet's
   own words, instead of being read wrongly or silently skipped. */
const DISTRICT_BLOCKS={10:'I. Laboratory',22:'4. Urine',35:'6. Blood',46:'VIII. Blood Supply'};
function districtSchema(rows){
  const list=Array.isArray(rows)?rows:[];
  const filled=list.some(r=>Array.isArray(r)&&r.some(c=>c!==null&&c!==undefined&&String(c).trim()!==''));
  if(!filled) return {ok:false,empty:true,missing:[]};
  const anywhere=label=>list.some(r=>Array.isArray(r)&&r.some(c=>normLabel(c)===normLabel(label)));
  const missing=[];
  const blockRow=list.some(r=>Array.isArray(r)&&Object.keys(DISTRICT_BLOCKS).every(c=>normLabel(r[c])===normLabel(DISTRICT_BLOCKS[c])));
  if(!blockRow){
    Object.values(DISTRICT_BLOCKS).forEach(l=>{ if(!anywhere(l)) missing.push(l); });
    if(!missing.length) missing.push('the four block headings (I. Laboratory · 4. Urine · 6. Blood · VIII. Blood Supply) on one row');
  }
  const results=list.some(r=>Array.isArray(r)&&r.some(c=>normLabel(c)==='exams')&&r.some(c=>normLabel(c)==='positive')&&r.some(c=>normLabel(c)==='negative'));
  if(!results) missing.push('the results heading “Exams · Positive · Negative”');
  /* which month the sheet says it is — needed only when the tab's name does not say */
  const identification=[];
  if(!anywhere('6. Month')) identification.push('6. Month');
  if(!anywhere('5. Year')) identification.push('5. Year');
  return {ok:!missing.length,empty:false,missing,identification};
}
/* The reporting window. A month's return may arrive until the 5th of the month
   after it (end of that day, Africa/Kigali — UTC+2, no daylight saving). Until then
   a missing month is “awaiting”, not missing; after it, it is “not reported”. The
   app can only call a month “not reported” when it has actually looked at the
   district workbook copy — without a private session it says so instead. */
const KIGALI_OFFSET_MS=2*60*60*1000, REPORT_DUE_DAY=5;
function reportDeadline(key){
  if(!/^\d{4}-\d{2}$/.test(String(key||''))) return null;
  const y=+String(key).slice(0,4), m=+String(key).slice(5,7);
  /* 23:59:59.999 on the 5th in Kigali is 21:59:59.999 UTC the same day */
  return new Date(Date.UTC(y,m,REPORT_DUE_DAY,23-KIGALI_OFFSET_MS/3600000,59,59,999));
}
function monthAdd(key,delta){
  const y=+String(key).slice(0,4), m=+String(key).slice(5,7)-1+delta;
  const d=new Date(Date.UTC(y,m,1));
  return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
}
function reportWindowState(key,now,opts){
  const o=opts||{}, has=!!o.hasData;
  if(o.needsReview) return 'needs_review';
  if(o.draft) return 'draft';
  if(has) return 'recorded';
  const deadline=reportDeadline(key);
  if(!deadline) return 'unknown';
  const t=now==null?Date.now():(now instanceof Date?now.getTime():now);
  if(t<=deadline.getTime()) return 'awaiting';
  /* Past the deadline, only a loaded source can confirm that no return was recorded. */
  return o.sourceChecked?'not_reported':'unchecked';
}
const WINDOW_TEXT={
  recorded:['Recorded','ok'],
  needs_review:['Needs review','warn'],
  awaiting:key=>{const next=monthAdd(key,1);return ['Awaiting report','info','Due 5 '+(U.M3?U.M3[+next.slice(5,7)-1]:'')+' '+next.slice(0,4)];},
  draft:['Draft','slate'],
  not_reported:['Not reported','warn','Official workbook checked'],
  unchecked:['Check source','slate','Past the due date · source not checked'],
  unknown:['—','slate']
};
function reportMapHasFigures(map){
  return Object.values(map||{}).some(row=>Object.values(row||{}).some(value=>
    (typeof value==='number'||typeof value==='string')&&String(value).trim()!==''&&Number.isFinite(Number(value))));
}
function reportMonthHasRecord(key,month,source){
  const meta=month&&month.meta||{};
  const hasSourceMetadata=!!(meta.source||meta.workbookTab||meta.tab||meta.sourceStatus||meta.rowCount!=null);
  const hasReviewEvidence=!!((month&&Array.isArray(month.sourceReview)&&month.sourceReview.length)
    ||(month&&Array.isArray(month.unclearRows)&&month.unclearRows.length)
    ||Number(meta.unclearCount)>0||Number(meta.unmappedCount)>0||Number(meta.sourceWarningCount)>0);
  return source==='cloud'||source==='protected'||hasSourceMetadata||hasReviewEvidence
    ||reportMapHasFigures(month&&month.values)||reportMapHasFigures(month&&month.blood);
}
function reportMonthNeedsReview(key,month,source){
  const meta=month&&month.meta||{}, reviews=month&&Array.isArray(month.sourceReview)?month.sourceReview:[];
  const population=S.reportPopulation?S.reportPopulation(key):month&&month.population;
  const missingOfficialPopulation=(source==='cloud'||source==='protected')&&(!population||population.value==null);
  return meta.sourceStatus==='partial'||meta.sourceStatus==='review'||meta.monthIdentitySource==='manual'
    ||Number(meta.unclearCount)>0||Number(meta.unmappedCount)>0||Number(meta.sourceWarningCount)>0
    ||Number(meta.duplicateTabs)>0||Number(meta.populationChangeCount)>0||meta.populationAmbiguous===true
    ||Number(month&&month._deviceConflictCount)>0||(month&&Array.isArray(month.unclearRows)&&month.unclearRows.length>0)
    ||reviews.some(item=>!item.reviewedAt)||missingOfficialPopulation;
}
function reportSourceChecked(){
  const connected=!!(LS.privateNames&&LS.privateNames.connected&&LS.privateNames.connected());
  const cloudLoaded=!!(S.reportVaultSourceMonths&&S.reportVaultSourceMonths().length);
  return (connected&&!!historyChecked)||cloudLoaded;
}
function reportMonthWindowInfo(key,now,sourceChecked){
  const candidate=pendingReportImportForMonth(key);
  if(candidate)return {state:'needs_review',label:'Staged · review',tone:'warn',detail:'Preview only · Admin review required',source:'candidate',hasRecord:true};
  const month=S.reportMonth(key)||{},source=S.reportMonthSource?S.reportMonthSource(key):'missing';
  const hasRecord=reportMonthHasRecord(key,month,source);
  const monthExists=S.reportMonths().indexOf(key)>=0;
  const draft=monthExists&&source==='local'&&!hasRecord;
  const state=reportWindowState(key,now,{hasData:hasRecord,draft,
    needsReview:hasRecord&&reportMonthNeedsReview(key,month,source),sourceChecked:!!sourceChecked});
  const entry=WINDOW_TEXT[state],parts=typeof entry==='function'?entry(key):entry;
  return {state,label:parts[0],tone:parts[1],detail:parts[2]||'',source,hasRecord};
}
/* The district prints its sheet with the form's numbering inside the label —
   “6.4 Full Blood Count”, “5.1.a Fresh”, “1. Blood Smears Plasmodium”. The number is
   the most reliable thing on the row, so it is tried first, then the wording with the
   number taken off, then the wording as written. */
const numberingOf=x=>{
  const m=/^\s*(\d+(?:\.\d+)*\.?[a-z]?\.?)\s*/i.exec(String(x==null?'':x));
  return m?{num:m[1].replace(/\.$/,'').toLowerCase(), rest:String(x).slice(m[0].length)}:null;
};
function lineIndex(){
  const byLabel={}, byNo={}, list=S.reportLines();
  list.forEach(l=>{
    const k=normLabel(l.label);
    if(k&&!byLabel[k]) byLabel[k]=l;
    if(l.no) byNo[normLabel(l.no)]=l;
    (l.alias||[]).forEach(a=>{ const ka=normLabel(a); if(ka&&!byLabel[ka]) byLabel[ka]=l; });
  });
  /* every known wording, longest first, so a label that carries extra words still
     finds the line it means */
  const keys=Object.keys(byLabel).sort((a,b)=>b.length-a.length);
  /* aliases the reader has already confirmed by hand, on any month */
  const saved=S.reportAliases?S.reportAliases():{};
  Object.keys(saved).forEach(k=>{ const l=list.find(x=>x.id===saved[k]); if(l&&!byLabel[k]) byLabel[k]=l; });
  return {byLabel,byNo,keys,list};
}
/* The number on the row wins only when the wording beside it agrees — “2. Catchment
   Area Population” must never become line 2, the malaria rapid test. */
function agrees(a,b){
  const x=normLabel(a), y=normLabel(b);
  if(!x||!y) return true;
  if(x===y||x.indexOf(y)>=0||y.indexOf(x)>=0) return true;
  const tw=a=>String(a||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(' ');
  const A=tw(a).filter(w=>w.length>2), B=tw(b).filter(w=>w.length>2);
  if(!A.length||!B.length) return false;
  return A.filter(w=>B.indexOf(w)>=0).length/Math.min(A.length,B.length)>=0.5;
}
function resolveLabel(cell,idx){
  const raw=String(cell==null?'':cell);
  if(!/[a-z]/i.test(raw)) return null;            /* a bare figure is not a label */
  const key=normLabel(raw);
  if(!key) return null;
  const n=numberingOf(raw);
  const rest=n?n.rest:'';
  /* 1 · the wording as written */
  if(idx.byLabel[key]) return idx.byLabel[key];
  /* 2 · the number, when it is specific (6.4, 5.3.a) and the wording agrees with the
         line it points at — “Urine” is both 4. and 5.3, so the number decides */
  if(n&&/\./.test(n.num)&&idx.byNo[normLabel(n.num)]){
    const hit=idx.byNo[normLabel(n.num)];
    if(!normLabel(rest)||agrees(rest,hit.label)) return hit;
  }
  /* 3 · the wording with the numbering taken off */
  const bare=normLabel(rest);
  if(bare&&idx.byLabel[bare]) return idx.byLabel[bare];
  /* 4 · the number, when the wording agrees with the line it points at */
  if(n&&idx.byNo[normLabel(n.num)]){
    const hit=idx.byNo[normLabel(n.num)];
    if(!bare||agrees(rest,hit.label)) return hit;
  }
  /* 4 · a label that carries extra words — “Stool Samples Total”, “of which Gram - Diplo” */
  if(bare){
    const hit=idx.keys.find(k=>k.length>=5&&(bare.indexOf(k)>=0||k.indexOf(bare)>=0));
    if(hit) return idx.byLabel[hit];
  }
  /* 5 · the number on its own, when the number is specific (6.4, 5.1.a) */
  if(n&&/\./.test(n.num)&&idx.byNo[normLabel(n.num)]) return idx.byNo[normLabel(n.num)];
  return null;
}
const num=x=>{
  if(typeof x==='number') return isFinite(x)?Math.round(x):null;
  const v=String(x==null?'':x).replace(/[ ,]/g,'').trim();
  if(v===''||v==='-'||v==='—'||/^n\/?a$/i.test(v)) return null;
  return isNaN(+v)?null:Math.round(+v);
};
/* Population is report identification metadata, not a test line. Keep only a single
   unambiguous, non-negative integer from the labelled catchment row; never infer it
   from any cell other than the adjacent workbook cell. */
function populationInteger(value){
  if(typeof value==='number') return Number.isSafeInteger(value)&&value>=0&&value<=1000000000?value:null;
  const raw=String(value==null?'':value).trim().replace(/\u00a0/g,' ');
  if(!raw) return null;
  const grouped=/^\d{1,3}(?:,\d{3})+$/.test(raw)||/^\d{1,3}(?: \d{3})+$/.test(raw);
  const digits=/^\d+$/.test(raw)?raw:grouped?raw.replace(/[ ,]/g,''):'';
  if(!digits) return null;
  const n=Number(digits);
  return Number.isSafeInteger(n)&&n>=0&&n<=1000000000?n:null;
}
function populationFromRows(rows){
  const cells=[];
  (rows||[]).forEach((row,r)=>{
    if(!Array.isArray(row))return;
    row.forEach((cell,c)=>{
      const label=String(cell==null?'':cell).toLowerCase().replace(/[^a-z0-9]/g,'');
      if(!/^(?:2)?catchment(?:area)?population$/.test(label))return;
      /* The workbook places the value in the cell immediately to the right. Keep
         that exact address, including when the B14 value is blank. */
      cells.push({value:populationInteger(row[c+1]),sourceCell:sourceCell(rows,r,c+1)});
    });
  });
  if(!cells.length)return {value:null,sourceCell:null,ambiguous:false};
  const validCells=cells.filter(cell=>cell.value!==null);
  const values=Array.from(new Set(validCells.map(cell=>cell.value)));
  const ambiguous=values.length>1;
  const source=validCells[0]||cells[0];
  return {value:ambiguous?null:(values[0]===undefined?null:values[0]),sourceCell:source.sourceCell,ambiguous};
}
function catchmentPopulation(rows){ return populationFromRows(rows).value; }
function resolvePopulationRecords(items){
  const ordered=(items||[]).filter(item=>item&&item.key).slice().sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  const parsedPopulation=item=>item.match&&item.match.population||{value:item.match&&item.match.catchment,sourceCell:null};
  let earlier=null;
  ordered.forEach((item,index)=>{
    const year=item.key.slice(0,4),parsed=parsedPopulation(item);
    if(earlier&&earlier.month.slice(0,4)!==year)earlier=null;
    if(parsed.value!==null&&parsed.value!==undefined){
      item.population={value:parsed.value,sourceCell:parsed.sourceCell||null,tab:item.name,status:'stated'};
      earlier={value:parsed.value,sourceCell:parsed.sourceCell||null,tab:item.name,month:item.key};
      return;
    }
    /* January is the annual denominator anchor. If its own adjacent cell is blank,
       invalid or conflicting, use the first readable same-year figure from February
       onward, retaining the actual sheet and month as provenance. Never look into
       December of the prior year. */
    let januarySource=null;
    if(item.key.slice(5,7)==='01'){
      januarySource=ordered.slice(index+1).find(candidate=>{
        if(candidate.key.slice(0,4)!==year)return false;
        const month=candidate.key.slice(5,7);
        if(month<'02'||month>'12')return false;
        const value=parsedPopulation(candidate);
        return value.value!==null&&value.value!==undefined&&!value.ambiguous;
      })||null;
    }
    if(januarySource){
      const source=parsedPopulation(januarySource);
      item.population={value:source.value,sourceCell:source.sourceCell||null,tab:januarySource.name,status:'carried',sourceMonth:januarySource.key};
    }else if(earlier&&earlier.month.slice(0,4)===year&&!parsed.ambiguous){
      item.population={value:earlier.value,sourceCell:earlier.sourceCell,tab:earlier.tab,status:'carried',sourceMonth:earlier.month};
    }else item.population={value:null,sourceCell:parsed.sourceCell||null,tab:item.name||null,status:'missing'};
  });
  return items;
}
function populationWarningsForItems(items){
  const byKey=new Map((items||[]).filter(x=>x&&x.key&&x.population).map(x=>[x.key,x]));
  const warnings=[];
  Array.from(byKey.keys()).sort().forEach(key=>{
    const previousKey=monthAdd(key,-1),current=byKey.get(key),previous=byKey.get(previousKey);
    if(!previous||current.population.value==null||previous.population.value==null||current.population.value===previous.population.value)return;
    const sameYear=key.slice(0,4)===previousKey.slice(0,4),outsideJanuary=key.slice(5,7)!=='01';
    if(sameYear||outsideJanuary)warnings.push({key,previousKey,current,previous,sameYear,outsideJanuary});
  });
  return warnings;
}
/* The figures for a row are the run of numbers that follows its label. The sheet is
   laid out in blocks side by side, so the numbers for the next block sit further along
   the same row — the run stops at the first real gap, which is what keeps the blood
   bank's column from being read as the full blood count's total. */
function runAfter(row,from){
  const out=[]; let started=false, gap=0;
  for(let k=from+1;k<row.length;k++){
    const n=num(row[k]);
    if(n!=null){ started=true; gap=0; out.push(n); }
    else if(started){ gap++; if(gap>=2) break; }
  }
  return out;
}
function figuresFor(mode,nums){
  if(!nums.length) return null;
  if(mode==='quant') return {total:nums[nums.length-1]};
  if(mode==='posage3') return {pos:nums[0]||0,a0:nums[1]||0,a1:nums[2]||0,a2:nums[3]||0};
  if(mode==='pn2') return {pos:nums[0]||0,neg:nums[1]||0,a0:nums[2]||0,a1:nums[3]||0};
  if(mode==='pn') return {pos:nums[0]||0,neg:nums[1]||0};
  return null;
}
/* ——— Section VIII, the blood bank ————————————————————————
   The blood-supply block is not a list of examinations: it is eight blood groups with
   six figures each (opening, requested, received, used, expired, returned) and a
   closing balance the form works out. It sits on the same rows as the laboratory
   blocks, to the right, so it is read here rather than in the line matcher — and it is
   read for every month, which is what the blood bank's history is made of. */
const BLOOD_TOKEN=/^(AB|A|B|O)\s*([+\-]|POS|POSITIVE|NEG|NEGATIVE)$/;
function bloodGroupOf(cell){
  const raw=String(cell==null?'':cell).toUpperCase().replace(/[\s.]/g,'');
  const m=BLOOD_TOKEN.exec(raw);
  if(!m) return null;
  const g=m[1]+(/^(\+|POS|POSITIVE)$/.test(m[2])?'+':'-');
  return S.REPORT_GROUPS.indexOf(g)>=0?g:null;
}
const BLOOD_TOTAL=/^(SUM|TOTAL|TOTALS|GRAND TOTAL)$/i;
/* Rows in, figures out, and a list of what could not be placed — which is the honest
   half: a row the reader does not recognise is handed back to be mapped by hand, never
   quietly dropped and never guessed into a line. */
function matchSheet(rows){
  const idx=lineIndex();
  // District HMIS sheets use side-by-side blocks. A blank or NA cell must never
  // cause the next block's numbers to be read as this examination's results.
  const district=(rows||[]).some(row => row && normLabel(row[10])==='ilaboratory'
    && normLabel(row[22])==='4urine' && normLabel(row[35])==='6blood'
    && normLabel(row[46])==='viiibloodsupply');
  let districtOther=false;
  function districtValues(row,c,hit){
    let indexes;
    if(c>=10&&c<=12) indexes=[15,16,17,18];
    else if(c>=22&&c<=24) indexes=[27,28,29,30];
    else if(c===35) indexes=districtOther?[40,41,42]:[39,40,41,42];
    else return null;
    const cell=i=>num(row[i]);
    const p=cell(indexes[0]), n=cell(indexes[1]), a=cell(indexes[2]), b=cell(indexes[3]);
    const out={};
    if(hit.mode==='quant'){
      // In the first laboratory block the total is at column Q; in the blood
      // block it is AP, and in the other-test block AQ.
      const total=c<=12?cell(16):c<=24?cell(27):cell(41+(districtOther?1:0));
      if(total!=null) out.total=total;
    } else if(hit.mode==='posage3'){
      // The district sheet gives three age cells, not a separate positive total.
      // Show every entered age value in its own column; calculate positives only
      // when all three age cells are present, never by treating 0–4 as the total.
      if(p!=null)out.a0=p;if(n!=null)out.a1=n;if(a!=null)out.a2=a;
      if(p!=null&&n!=null&&a!=null)out.pos=p+n+a;
    } else if(hit.mode==='pn'||hit.mode==='pn2'){
      if(p!=null) out.pos=p; if(n!=null) out.neg=n;
      if(hit.mode==='pn2'){if(a!=null) out.a0=a;if(b!=null) out.a1=b;}
    }
    return Object.keys(out).length?out:null;
  }

  const values={}, detail={}, seen={}, unmatched=[], sourceWarnings=[], unclearRows=[];
  const blood={}, bloodDetail=[];
  let rowsWithFigures=0, unclear=0;
  /* The sheet is built in blocks side by side — 5.1 Vaginal swab, 5.2 Urethral,
     5.3 Urine — and the sub-rows of the later blocks are often still numbered 5.1.a
     by the person filling it in. The block heading last seen is therefore the truest
     thing on the row: 5.1.a inside the 5.3 block is 5.3.a. */
  let block=null;
  const renumber=(cell,hit)=>{
    const n=numberingOf(cell);
    if(!block||!n||!hit||!hit.no) return hit;
    const parts=h=>String(h).split('.').filter(x=>x!=='');
    const bp=parts(block.no), np=parts(n.num), hp=parts(hit.no);
    if(bp.length!==2||hp.length<3||np.length<3) return hit;
    if(bp[0]!==np[0]||bp[1]===np[1]) return hit;
    const want=bp.join('.')+'.'+np.slice(2).join('.');
    const alt=idx.byNo[normLabel(want)];
    if(!alt) return hit;
    const rest=numberingOf(cell).rest;
    if(alt.id===hit.id||!agrees(rest,alt.label)) return hit;
    return alt;
  };
  (rows||[]).forEach((row,rowIndex)=>{
    if(!row||!row.length) return;
    if(district && normLabel(row[35])==='8otherlabtests' && normLabel(row[40])==='positive' && normLabel(row[41])==='negative') districtOther=true;
    if(district && districtOther){
      const label=String(row[35]||'').trim(), pos=num(row[40]), neg=num(row[41]), total=num(row[42]);
      if(label && !/^(?:page\s+)?(?:total|sum|totals|grand total)$/i.test(label)
          && pos!=null && neg!=null && total!=null && pos+neg!==total)
        sourceWarnings.push({kind:'total-mismatch',label,lineId:(resolveLabel(label,idx)||{}).id||null,pos,neg,sourceTotal:total,calculated:pos+neg,sourceRow:row._sourceRow||null,formulas:row._formulas||{}});
    }
    for(let c=0;c<row.length;c++){
      const cell=row[c];
      if(cell==null||cell==='') continue;
      if(typeof cell==='number'&&String(cell).indexOf('.')<0) continue;
      if(/^n\/?a$/i.test(String(cell).trim())) continue;
      // Do not interpret header values or the next block as examination labels.
      if(district && !((c>=10&&c<=12)||(c>=22&&c<=24)||c===35||c===46)) continue;
      /* the blood bank, wherever its block sits on the row */
      const group=bloodGroupOf(cell);
      if(group){
        const nums=runAfter(row,c);
        if(nums.length>=4&&!blood[group]){
          const v={};
          S.REPORT_BLOOD_FIELDS.forEach((f,i)=>{ if(nums[i]!=null) v[f[0]]=nums[i]; });
          blood[group]=v;
          bloodDetail.push({group,nums});
        }
        continue;
      }
      if(BLOOD_TOTAL.test(String(cell).trim())){
        const nums=runAfter(row,c);
        if(nums.length>=4) continue;            /* the printed sum — checked, never added again */
      }
      let hit=resolveLabel(cell,idx);
      if(hit) hit=renumber(cell,hit);
      if(hit&&hit.mode==='band') block={no:hit.no,col:c,label:hit.label};
      const nums=hit?runAfter(row,c):[];
      if(district && districtOther && c===35 && (!hit || seen[hit.id]) && String(cell).trim() && !/^(?:page\s+)?(?:total|sum|totals|grand total)$/i.test(String(cell).trim())){
        // Keep every unrecognised or duplicate other-test row for human review.
        // The two positions remain separate; a blank is not invented as zero.
        const pair=[num(row[40]),num(row[41])];
        if(pair.some(n=>n!=null)) unmatched.push({label:String(cell).trim(),nums:pair,source:'district-other',
          sourceRow:Number(row._sourceRow)||rowIndex+1,sourceCell:sourceCell(rows,rowIndex,c),
          figures:[{field:'positive',column:40},{field:'negative',column:41},{field:'workbook total',column:42}]
            .map(item=>({field:item.field,cell:sourceCell(rows,rowIndex,item.column),value:num(row[item.column])}))});
      }
      if(!hit) continue;
      const v=district?districtValues(row,c,hit):figuresFor(hit.mode,nums);
      if(!v) continue;
      if(seen[hit.id]){ c=Math.max(c,0); continue; }
      const want=hit.mode==='quant'?1:hit.mode==='pn'?2:4;
      const fieldNames=hit.mode==='pn2'?['positives','negatives','under 5','5 and over']
        :hit.mode==='posage3'?['positives','0–4 years','5–15 years','16+ years']
        :hit.mode==='pn'?['positives','negatives']:['total'];
      let expectedCells=[];
      if(district){
        const columns=c>=10&&c<=12?[15,16,17,18]
          :c>=22&&c<=24?[27,28,29,30]
          :c===35?(districtOther?[40,41,42]:[39,40,41,42]):[];
        if(hit.mode==='posage3'){
          const ageColumns=c>=10&&c<=12?[15,16,17]:c>=22&&c<=24?[27,28,29]:districtOther&&c===35?[40,41,42]:[];
          const ages=ageColumns.map((column,index)=>({field:['0–4 years','5–15 years','16+ years'][index],
            cell:sourceCell(rows,rowIndex,column),value:num(row[column])}));
          const complete=ages.length===3&&ages.every(item=>item.value!==null);
          expectedCells=[{field:'positives (derived from age groups)',cell:null,
            value:complete?ages.reduce((sum,item)=>sum+item.value,0):null,derivedFrom:ages.map(item=>item.cell)}].concat(ages);
        }else expectedCells=columns.slice(0,want).map((column,i)=>({field:fieldNames[i],cell:sourceCell(rows,rowIndex,column),value:num(row[column])}));
      }
      const presentCount=district?expectedCells.filter(item=>item.cell!==null&&item.value!==null).length:nums.length;
      if(hit.mode!=='quant'&&presentCount<want){
        unclear++;
        unclearRows.push({label:String(cell).trim(),mode:hit.mode,sourceRow:Number(row._sourceRow)||rowIndex+1,
          sourceCell:sourceCell(rows,rowIndex,c),expected:want,present:presentCount,
          figures:district?expectedCells:nums.map((value,i)=>({field:fieldNames[i]||'figure '+(i+1),cell:null,value})),
          missing:district?expectedCells.filter(item=>item.cell===null||item.value===null).map(item=>item.field):[]});
      }
      seen[hit.id]=1; values[hit.id]=v;
      detail[hit.id]={id:hit.id,label:hit.label,mode:hit.mode,v,nums};
      /* the sheet lays several blocks across one row, so the rest of the row is read
         too — the urine block sits beside the malaria block on the very same line */
    }
    /* a row with figures that found no line is kept for the mapping screen */
    const nums=runAfter(row,-1);
    if(!district && nums.length>=2){
      const placed=(function(){
        for(let c=0;c<row.length;c++){
          const cell=row[c];
          if(cell==null||cell===''||typeof cell==='number') continue;
          if(resolveLabel(cell,idx)||bloodGroupOf(cell)||BLOOD_TOTAL.test(String(cell).trim())) return true;
        }
        return false;
      })();
      if(placed) rowsWithFigures++;
      else {
        let label='',labelColumn=-1;
        for(let c=0;c<row.length;c++){
          const cell=row[c];
          if(typeof cell==='string'&&cell.trim().length>=3&&!num(cell)){label=cell.trim();labelColumn=c;break;}
        }
        if(label) unmatched.push({label,nums:nums.slice(0,6),sourceRow:Number(row._sourceRow)||rowIndex+1,
          sourceCell:sourceCell(rows,rowIndex,labelColumn),
          figures:row.map((value,column)=>({cell:sourceCell(rows,rowIndex,column),value:num(value)}))
            .filter(item=>item.value!==null).slice(0,6)});
      }
    }
  });
  const matched=Object.keys(values).length;
  const population=populationFromRows(rows);
  return {values,blood,bloodDetail,detail:Object.keys(detail).map(k=>detail[k]),matched,unmatched,unclear,unclearRows,sourceWarnings,
    population,catchment:population.value,
    skipped:Math.max(0,(rows||[]).length-rowsWithFigures-unmatched.length)};
}
function textToRows(text){
  return String(text||'').replace(/\r/g,'').split('\n').map(l=>l.split('\t'));
}
function parsePasted(text){ return matchSheet(textToRows(text)); }
const FIG=id=>{
  const line=S.reportLines().find(l=>l.id===id)||{label:id,mode:'pn'};
  return line;
};
function figureText(v,mode){
  if(mode==='quant') return 'total '+U.fmtNum(v.total||0);
  if(mode==='posage3') return 'pos '+U.fmtNum(v.pos||0)+(v.a0||v.a1||v.a2?' · ages '+[v.a0,v.a1,v.a2].map(n=>U.fmtNum(n||0)).join('/'):'');
  if(mode==='pn2') return 'pos '+U.fmtNum(v.pos||0)+' · neg '+U.fmtNum(v.neg||0)+' · ages '+[v.a0,v.a1].map(n=>U.fmtNum(n||0)).join('/');
  return 'pos '+U.fmtNum(v.pos||0)+' · neg '+U.fmtNum(v.neg||0);
}
function previewHTML(r){
  const rows=r.detail.map(d=>{
    const line=FIG(d.id);
    return '<div class="rep-imp-row"><span>'+U.esc((line.no?line.no+' ':'')+(line.label||d.id))+'</span><span class="mono">'+figureText(d.v,d.mode)+'</span></div>';
  }).join('');
  const bloodRows=(r.bloodDetail||[]).map(b=>'<div class="rep-imp-row"><span>'+U.esc('Blood group '+b.group)+'</span><span class="mono">'+
      S.REPORT_BLOOD_FIELDS.map((f,i)=>b.nums[i]!=null?f[0]+' '+b.nums[i]:'').filter(Boolean).join(' · ')+'</span></div>').join('');
  const left=(r.unmatched||[]).map(x=>'<div class="rep-imp-row"><span class="rep-miss">'+U.esc(x.label)+(x.sourceCell?' · '+U.esc(x.sourceCell):'')+'</span><span class="mono">'+x.nums.map(n=>n==null?'—':U.fmtNum(n)).join(' · ')+'</span>'
    +(sourceFigureEvidence(x)?'<span class="xs faint">'+U.esc(sourceFigureEvidence(x))+'</span>':'')+'</div>').join('');
  const unclearRows=(r.unclearRows||[]).map(x=>'<div class="rep-imp-row rep-imp-review"><span>'+U.esc(x.label||'Unclear source row')+(x.sourceCell?' · label '+U.esc(x.sourceCell):'')+'</span>'
    +'<span class="mono">'+U.esc(sourceFigureEvidence(x))+'</span></div>').join('');
  const warnings=(r.sourceWarnings||[]).map(x=>'<div class="rep-imp-row" style="color:#b42318"><span>'+U.esc(x.label)+' · review'+(x.sourceRow?' · row '+x.sourceRow:'')+'</span><span class="mono">'
    +(x.kind==='total-mismatch'?'positive '+x.pos+' · negative '+x.neg+' · workbook total '+x.sourceTotal+' · sum '+x.calculated:'negative-column value '+x.neg+' · confirm whether this is a total')+'</span></div>').join('');
  return '<div class="small" style="margin-top:10px"><b>'+r.matched+'</b> examination'+(r.matched===1?'':'s')+' placed'
    +(r.unclear?' · <b>'+r.unclear+'</b> with fewer figures than the form expects — worth checking':'')
    +((r.unmatched||[]).length?' · <b>'+(r.unmatched||[]).length+'</b> row'+(r.unmatched.length===1?'':'s')+' with figures that found no line (kept, and listed for mapping)':'')+'</div>'
    +'<div class="rep-imp-list">'+(rows||'<p class="xs faint">Nothing matched yet — check that the sheet has its examination names in a column of their own.</p>')
      +(bloodRows?'<div class="rep-imp-sep">Section VIII · blood supply</div>'+bloodRows:'')
      +(unclearRows?'<div class="rep-imp-sep">Incomplete source fields · labels and cell references retained</div>'+unclearRows:'')
      +(left?'<div class="rep-imp-sep">Not placed — the wording does not match the form</div>'+left:'')
      +(warnings?'<div class="rep-imp-sep">Needs review</div>'+warnings:'')+'</div>';
}
/* the whole workbook, every sheet at once */
function workbookModal(){
  if(!canEdit()) return UI.toast('Sign in to load history',{type:'warn'});
  const canRaw=typeof DecompressionStream==='function'&&typeof DOMParser==='function';
  let found=[];
  UI.modal({title:'Load the workbook',sub:'Every month in the district\\u2019s spreadsheet, read on this device. Nothing is uploaded; nothing is altered.',width:'min(760px,100%)',
    body:'<div class="rep-drop" id="wbDrop">'
        +'<div class="rep-drop-ic">'+UI.ic('upload',20)+'</div>'
        +'<div><b>Choose the workbook</b> — the .xlsx the district sends, with a sheet for each month.</div>'
        +'<div class="xs faint" style="margin-top:3px">The report’s “5. Year” and “6. Month” fields take priority over the tab name. A tab name is the fallback; if neither resolves it, choose a month manually. Disagreements are kept for review.</div>'
        +'<input type="file" id="wbFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none">'
        +'<div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
          +'<button class="btn primary sm" data-pick>'+UI.ic('folder-open',14)+'Choose a file</button>'
          +'<span class="xs faint">'+(canRaw?'or':'— and')+' paste a single sheet below'+(canRaw?'':' (this browser cannot open .xlsx directly)'+'"')+'</span></div>'
        +'</div>'
        +'<div id="wbList" style="margin-top:12px"></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn" data-paste>'+UI.ic('clipboard-list',14)+'Paste one sheet</button><button class="btn primary" data-save disabled>'+UI.ic('check',14)+'Load the months</button>',
    onMount:(el,close)=>{
      const listEl=el.querySelector('#wbList'), saveEl=el.querySelector('[data-save]');
      const fileEl=el.querySelector('#wbFile');
      el.querySelector('[data-pick]').onclick=()=>fileEl.click();
      el.querySelector('[data-paste]').onclick=()=>{ close(); importModal(); };
      const draw=()=>{
        if(!found.length){ listEl.innerHTML=''; saveEl.disabled=true; return; }
        listEl.innerHTML='<div class="dt-scroll"><table class="dt rep-hist" style="min-width:680px"><thead><tr><th>Sheet</th><th>Month it becomes</th><th>Identity &amp; population provenance</th><th>Matched</th><th>Ignored</th></tr></thead><tbody>'
          +found.map((f,i)=>{
            const identity=f.identity||{},population=f.population||{value:null,status:'missing',sourceCell:null,tab:f.name};
            const identityText=f.manualMonthOverride
              ?'Manually selected '+monthLabel(f.key)+'; workbook tab and identification fields remain recorded below.'
              :identity.disagreement
                ?'Disagreement: tab name '+monthLabel(identity.tabMonth)+'; identification fields '+(identity.yearCell||'Year')+'/'+(identity.monthCell||'Month')+' resolve to '+monthLabel(identity.reportMonth)+' — using the identification fields.'
                :identity.source==='identification'?'Month from report fields '+(identity.yearCell||'Year')+' and '+(identity.monthCell||'Month')
                :identity.source==='tab-name'?'Tab name fallback':'Month needs manual selection';
            const populationAmbiguous=!!(f.match.population&&f.match.population.ambiguous);
            const populationText=populationAmbiguous?'Conflicting cells · not used':population.value===null?'No population on file':U.fmtNum(population.value)+(population.status==='carried'?' · carried from '+population.sourceMonth:' · stated');
            return '<tr><td class="rep-m">'+U.esc(populationTabLabel(f.name))+'</td>'
              +'<td><input class="input mono" type="month" data-wbmonth="'+i+'" value="'+U.esc(f.key||f.guess||'')+'" style="padding:3px 6px;font-size:11px"></td>'
              +'<td class="rep-wb-provenance'+(identity.disagreement||f.manualMonthOverride||identity.source==='missing'?' warning':'')+'"><span>'+U.esc(identityText)+'</span><small>Population: '+U.esc(populationText)+' · '+U.esc(populationProvenance(population))+'</small></td>'
              +'<td class="num mono">'+f.match.matched+'</td>'
              +'<td class="num mono">'+(f.match.skipped||0)+'</td></tr>';
          }).join('')
          +'</tbody></table></div>'
          +'<div class="xs faint" style="margin-top:6px">Existing figures are not overwritten. Internal report-identification fields take priority over tab names. Missing population cells remain missing unless an earlier workbook month provides a figure.</div>';
        listEl.querySelectorAll('[data-wbmonth]').forEach(inp=>{
          inp.onchange=()=>{
            const item=found[+inp.dataset.wbmonth];item.key=inp.value;
            item.manualMonthOverride=!!(item.guess&&item.key!==item.guess)||(!item.guess&&!!item.key);
            resolvePopulationRecords(found);draw();
          };
        });
        refresh();
      };
      const refresh=()=>{
        const ready=found.filter(f=>f.key&&f.match.matched>0);
        saveEl.disabled=!ready.length;
        saveEl.textContent='';
        saveEl.appendChild(document.createTextNode(' '));
        saveEl.innerHTML=UI.ic('check',14)+' Load '+ready.length+' month'+(ready.length===1?'':'s');
      };
      fileEl.onchange=async ()=>{
        const f=fileEl.files&&fileEl.files[0];
        if(!f) return;
        listEl.innerHTML='<p class="xs faint">Reading '+U.esc(f.name)+' …</p>';
        try{
          const sheets=await LSXLSX.readWorkbook(f);
          found=sheets.flatMap(s=>{
            const identity=monthIdentity(s.name,s.rows),guess=identity.month;
            if(String(s.name||'').trim().toLowerCase()==='data'&&!identity.reportMonth)return [];
            return [{name:s.name,guess,key:guess,identity,match:matchSheet(s.rows)}];
          });
          resolvePopulationRecords(found);
          draw();
          const blank=found.filter(f=>!f.guess).length;
          if(blank) UI.toast(blank+' sheet'+(blank===1?' has':'s have')+' no month in the name — set '+(blank===1?'it':'them')+' above',{type:'warn'});
        }catch(err){
          listEl.innerHTML='<div class="rep-cmp-none">'+U.esc(err&&err.message==='NOSTREAM'
            ?'This browser cannot unpack an .xlsx. Use “Paste one sheet” below — copy the sheet out of Excel and paste it.'
            :(err&&err.message)||'The workbook could not be read.')+'</div>';
        }
      };
      saveEl.onclick=()=>{
        const ready=found.filter(f=>f.key&&f.match.matched>0);
        if(!ready.length) return;
        const keys=ready.map(f=>f.key);
        if(new Set(keys).size!==keys.length) return UI.toast('Two sheets have the same month. Choose distinct months before loading.',{type:'warn',duration:9000});
        const warnings=ready.filter(f=>f.match.sourceWarnings&&f.match.sourceWarnings.length);
        if(warnings.length) return UI.toast('Nothing imported: source totals need review for '+warnings.map(f=>monthLabel(f.key)).join(', ')+'.',{type:'warn',duration:12000});
        const conflicts=ready.filter(f=>S.reportImportConflicts(f.key,f.match.values,{blood:f.match.blood,population:f.population}).length);
        if(conflicts.length) return UI.toast('Nothing imported: existing figures or population differ for '+conflicts.map(f=>monthLabel(f.key)).join(', ')+'. Review those months first.',{type:'warn',duration:12000});
        const populationWarnings=populationWarningsForItems(ready);
        const identityDisagreements=ready.filter(f=>f.identity&&f.identity.disagreement);
        const manualMonthSelections=ready.filter(f=>f.manualMonthOverride||f.identity&&f.identity.source==='missing');
        let loaded=0, ex=0;
        let left=0;
        ready.slice().sort((a,b)=>a.key<b.key?-1:1).forEach(f=>{
          const identity=f.identity||{},identitySource=f.manualMonthOverride||identity.source==='missing'?'manual':identity.source==='identification'?'identification':'tab-name';
          const sourceWarningCount=(f.match.sourceWarnings||[]).length,unmappedCount=(f.match.unmatched||[]).length,unclearCount=f.match.unclear||0;
          if(S.reportImportMonth(f.key,f.match.values,{meta:{source:'District workbook · sheet “'+f.name+'”',monthName:monthLabel(f.key).split(' ')[0],
            catchment:f.population&&f.population.value!==null?f.population.value:undefined,workbookTab:f.name,
            monthIdentitySource:identitySource,yearCell:identity.yearCell||null,monthCell:identity.monthCell||null,tabMonth:identity.tabMonth||null,
            sourceStatus:sourceWarningCount||unmappedCount||unclearCount?'partial':'ok',sourceWarningCount,unmappedCount,unclearCount,
            ...(f.match.population&&f.match.population.ambiguous?{populationAmbiguous:true}:{})},
            population:f.population,blood:f.match.blood,sourceReview:f.match.sourceWarnings,unclearRows:f.match.unclearRows})) { loaded++; ex+=f.match.matched; }
          S.reportStashUnmatched(f.key,f.match.unmatched||[]);
          left+=(f.match.unmatched||[]).length;
        });
        const last=ready[ready.length-1].key;
        monthKey=last; close();
        UI.toast(loaded+' month'+(loaded===1?'':'s')+' loaded · '+ex+' examinations'
          +(left?' · '+left+' rows still to place':'')
          +(populationWarnings.length?' · '+populationWarnings.length+' population change warning'+(populationWarnings.length===1?'':'s')+' in Data Health':'')
          +(identityDisagreements.length?' · '+identityDisagreements.length+' tab/identification disagreement'+(identityDisagreements.length===1?'':'s')+' reviewed':'')
          +(manualMonthSelections.length?' · '+manualMonthSelections.length+' manually selected month'+(manualMonthSelections.length===1?'':'s'):'')
          ,{type:left||populationWarnings.length||identityDisagreements.length||manualMonthSelections.length?'warn':'ok',duration:10000});
        tab='analysis'; renderInner(rootEl);
        UI.toast('Loaded in this device’s register; online storage is not yet verified. Keep the original workbook.',{type:'warn',duration:12000});
      };
    }});
}
function importModal(){
  if(!canEdit()) return UI.toast('Sign in to load a month',{type:'warn'});
  const next=(function(){ const a=S.reportMonths().slice().sort(); if(!a.length) return U.todayISO().slice(0,7);
    const d=U.parseISO(a[0]+'-01'); d.setMonth(d.getMonth()-1); return d.toISOString().slice(0,7); })();
  UI.modal({title:'Load a past month',sub:'From the spreadsheet: choose the month, then paste the sheet — the labels and the figures, exactly as they sit in Excel.',width:'min(680px,100%)',
    body:'<div class="form-grid"><div class="field"><label>Month</label><input class="input mono" type="month" id="impKey" value="'+next+'"></div>'
      +'<div class="field"><label>Source</label><input class="input" id="impSrc" placeholder="October 2024 HMIS sheet"></div></div>'
      +'<div class="field" style="margin-top:10px"><label>Paste the sheet</label>'
      +'<textarea class="textarea mono" id="impText" rows="8" placeholder="1.	Blood Smears Plasmodium	2	86	51	37&#10;6.4	Full Blood Count				1364&#10;Urea		929&#10;…"></textarea>'
      +'<div class="xs faint" style="margin-top:4px">Copy the whole block from Excel — the first column is the examination, the figures follow. Labels and numbers are matched to the form; a row that matches nothing is reported, not guessed at.</div></div>'
      +'<div id="impPreview" class="rep-imp-preview"></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn" data-preview>Check what matched</button><button class="btn primary" data-save>'+UI.ic('check',14)+'Load the month</button>',
    onMount:(el,close)=>{
      const run=()=>parsePasted(el.querySelector('#impText').value);
      el.querySelector('[data-preview]').onclick=()=>{
        el.querySelector('#impPreview').innerHTML=previewHTML(run());
      };
      el.querySelector('[data-save]').onclick=()=>{
        const key=el.querySelector('#impKey').value;
        if(!key) return UI.toast('Choose the month',{type:'warn'});
        const r=run();
        if(!r.matched) return UI.toast('Nothing matched — paste the sheet again',{type:'warn'});
        if(r.sourceWarnings&&r.sourceWarnings.length) return UI.toast('Nothing imported: the source totals need review.',{type:'warn',duration:9000});
        const src=(el.querySelector('#impSrc').value||'').trim(),populationCell=r.population||{value:null,sourceCell:null};
        if(populationCell.ambiguous)return UI.toast('Nothing imported: the sheet has conflicting population cells. Review it in Excel first.',{type:'warn',duration:9000});
        const population={value:populationCell.value,sourceCell:populationCell.sourceCell||null,tab:src||'Pasted sheet',status:populationCell.value===null?'missing':'stated'};
        const sourceWarningCount=(r.sourceWarnings||[]).length,unmappedCount=(r.unmatched||[]).length,unclearCount=r.unclear||0;
        if(!S.reportImportMonth(key,r.values,{meta:{source:src||('Loaded from the district workbook'),monthName:monthLabel(key).split(' ')[0],year:U.fyLabel?U.fyLabel():'',
          catchment:population.value===null?undefined:population.value,workbookTab:src||'Pasted sheet',
          sourceStatus:sourceWarningCount||unmappedCount||unclearCount?'partial':'ok',sourceWarningCount,unmappedCount,unclearCount},
          population,blood:r.blood,sourceReview:r.sourceWarnings,unclearRows:r.unclearRows}))
          return UI.toast('Nothing imported: existing figures or population differ, or this device cannot edit.',{type:'warn',duration:9000});
        S.reportStashUnmatched(key,r.unmatched||[]);
        monthKey=key; close(); UI.toast(r.matched+' examinations loaded on this device; online storage not yet verified.',{type:'warn'}); renderInner(rootEl);
      };
    }});
}
/* ——— Removing a month ————————————————————————————
   A month opened by mistake is a row in the history that every later comparison is drawn
   against, so it has to be removable — and it has to say what it is removing. The figures
   come from the month itself, and the online copy goes with it, or the next Fetch would
   bring the month straight back. */
function deleteMonthModal(key){
  if(!canEdit()) return UI.toast('Sign in to change the record',{type:'warn'});
  if(!key||S.reportMonths().indexOf(key)<0) return UI.toast('That month is not on file',{type:'warn'});
  const st=S.reportMonthStats(key);
  const online=!!(window.LS&&LS.sync&&((LS.sync.vaultConfigured&&LS.sync.vaultConfigured())||(!LS.sync.vaultConfigured&&LS.sync.configured&&LS.sync.configured())));
  const only=S.reportMonths().length===1;
  const guard=st.empty&&only;
  UI.modal({title:'Delete '+monthLabel(key)+'?',
    sub:'The month leaves the history here, and leaves the online record with it.',
    width:'min(520px,100%)',
    body:'<div class="rep-del-what">'
      +'<div class="row between"><span class="xs faint">Examinations recorded</span><span class="mono">'+U.fmtNum(st.examinations)+'</span></div>'
      +'<div class="row between"><span class="xs faint">Tests in the month</span><span class="mono">'+U.fmtNum(st.tests)+'</span></div>'
      +'<div class="row between"><span class="xs faint">Blood groups with figures</span><span class="mono">'+U.fmtNum(st.bloodGroups)+'</span></div>'
      +'</div>'
      +(st.empty?'<div class="hint" style="margin-top:10px">This month holds no figures — it was opened and left. Deleting it changes no total.</div>'
        :'<div class="hint" style="margin-top:10px;border-left:3px solid var(--warn)">'+
          'This month carries figures. They are discarded, and the month stops appearing in the month-by-month table, the yearly totals and the trends.</div>')
      +(guard?'<div class="hint" style="margin-top:8px;border-left:3px solid var(--crit)">It is the only month on file, so it cannot be deleted — the module would have nothing to show. Open another month first.</div>':'')
      +(online?'<div class="hint" style="margin-top:8px">The copy kept online is removed as well, so a Fetch on another device will not bring it back.</div>'
        :'<div class="hint" style="margin-top:8px">This device is not connected to the online record, so only the copy here is removed.</div>')
      +'<div class="hint" style="margin-top:8px">The audit trail keeps one line saying it was deleted — the figures themselves are gone.</div>',
    foot:'<button class="btn" data-close>Keep the month</button>'
      +'<button class="btn danger" data-confirm-delete '+(guard?'disabled':'')+'>'+UI.ic('trash-2',14)+'Delete '+monthLabel(key)+'</button>',
    onMount:(el,close)=>{
      const btn=el.querySelector('[data-confirm-delete]');
      if(btn) btn.onclick=async()=>{
        btn.disabled=true;
        const r=S.reportDeleteMonth(key);
        if(!r.ok){ close(); return UI.toast(r.reason,{type:'warn'}); }
        /* the month in front of the person may be the one just deleted */
        const left=S.reportMonths();
        monthKey=left.length?left[0]:null;
        close();
        let after='';
        if(online){
          try{
            const v=await LS.sync.vaultForget(key);
            after=v.ok?' · the online copy too':' · the online copy stayed ('+v.reason+')';
          }catch(e){ after=' · the online copy could not be reached'; }
        }
        UI.toast(monthLabel(key)+' deleted'+after,{type:'ok',duration:5000});
        renderInner(rootEl);
      };
    }});
}
function newMonthModal(){
  if(!canEdit()) return UI.toast('Sign in to open a month',{type:'warn'});
  const next=(function(){ const last=months()[0]; const d=U.parseISO(last+'-01'); d.setMonth(d.getMonth()+1); return d.toISOString().slice(0,7); })();
  UI.modal({title:'Open a month',sub:'The form keeps its lines; examination figures start empty. Blood opening balances can be carried forward when available.',width:'min(460px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Month</label><input class="input mono" type="month" id="nmKey" value="'+next+'"></div><div class="field span2" id="nmPopulationField"><label>Catchment population for this calendar year (optional)</label><input class="input mono" type="number" min="0" max="1000000000" step="1" id="nmPopulation"></div></div>'
      +'<div class="hint nm-carry-hint" id="nmCarryField" hidden><label><input type="checkbox" id="nmCarry" checked> <b data-nm-carry-label></b></label><div class="xs faint">Only blank openings are filled from calculable, non-shortfall previous closings. Existing figures and unknown balances are left unchanged; uncheck to leave openings blank.</div></div>'
      +'<div class="hint" style="margin-top:8px">Test figures start empty. When available, the previous calendar month’s calculated closing balances can be carried into blank openings. Population is not copied from another month; use the workbook figure or leave it blank for follow-up.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Open the month</button>',
    onMount:(el,close)=>{
      const month=el.querySelector('#nmKey'), pop=el.querySelector('#nmPopulation'), field=el.querySelector('#nmPopulationField');
      const carryField=el.querySelector('#nmCarryField'),carry=el.querySelector('#nmCarry'),carryLabel=el.querySelector('[data-nm-carry-label]');
      const showPopulation=()=>{field.hidden=!month.value.endsWith('-01');};
      const showCarry=()=>{
        const key=month.value,isNew=!!key&&S.reportMonths().indexOf(key)<0;
        const check=S.reportBloodCarryForward?S.reportBloodCarryForward(key):null;
        const eligible=(check&&check.groups||[]).filter(row=>row.status==='opening-missing'&&row.expectedOpening!==null);
        const allowed=isNew&&eligible.length&&!(S.hasReportSourceMonth&&S.hasReportSourceMonth(key));
        carryField.hidden=!allowed;
        carry.checked=!!allowed;
        if(allowed)carryLabel.textContent='Carry forward '+eligible.length+' opening balance'+(eligible.length===1?'':'s')+' from '+monthLabel(check.previousKey);
      };
      month.addEventListener('change',()=>{showPopulation();showCarry();});
      showPopulation(); showCarry();
      el.querySelector('[data-save]').onclick=()=>{
        const k=month.value;
        if(!k) return UI.toast('Choose a month',{type:'warn'});
        if(k.endsWith('-01')&&pop.value!==''&&(!Number.isSafeInteger(Number(pop.value))||Number(pop.value)<0||Number(pop.value)>1000000000)) return UI.toast('Enter a valid population',{type:'warn'});
        const population=k.endsWith('-01')&&pop.value!==''?Number(pop.value):null;
        const carryOnOpen=!carryField.hidden&&carry.checked;
        S.commit(db=>{ db.reporting=db.reporting||{lines:[],months:{}}; if(!db.reporting.months[k]) db.reporting.months[k]={month:k,meta:population===null?{}:{catchment:population},values:{},blood:{},notes:''}; },
          {action:'report.month',entity:'reporting',entityId:k,detail:'Monthly return opened for '+k});
        const carried=carryOnOpen&&S.reportBloodCarryForwardApply?S.reportBloodCarryForwardApply(k):null;
        monthKey=k; close();
        UI.toast('Return opened for '+monthLabel(k)+(carried&&carried.ok?' · carried '+carried.groups.length+' opening balance'+(carried.groups.length===1?'':'s')+' from '+monthLabel(carried.previousKey):''),{type:'ok',duration:6500});
        renderInner(rootEl);
      };
    }});
}

M.render=async function(root,params){
  rootEl=root; lastParams=params||{};
  /* ← and → walk the record, so going back a month is a keystroke */
  if(!M.__keys){
    M.__keys=true;
    document.addEventListener('keydown',ev=>{
      if(!rootEl||!rootEl.isConnected) return;
      const t=ev.target||{};
      if(/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName||'')) return;
      if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight') return;
      const list=reportNavigationKeys(); if(list.length<2) return;
      const at=list.indexOf(pickMonth());
      const to=list[at+(ev.key==='ArrowLeft'?-1:1)];
      if(!to) return;
      ev.preventDefault(); monthKey=to; renderInner(rootEl);
    });
  }
  if(params&&params.month) monthKey=params.month;
  monthKey=pickMonth();
  renderInner(root);
  startHistoryRefresh();
  if(serverReportAdmin()){
    /* New official rows are read automatically on opening Reports; the explicit
       button remains available for an immediate manual re-read. */
    refreshCloudReports(null,true);
    refreshReportImports(false);
  }
};
/* The workbook is a protected snapshot, not a live connection to Excel. Refresh it
   only with an authorised private session; never copy it into the shared register. */
function reportImportButton(){
  const pending=importCandidates.reduce((sum,candidate)=>sum+Object.keys(candidate.months||{}).filter(key=>!candidate.decisions||!candidate.decisions[key]).length,0);
  return '<button class="btn" type="button" data-report-import-review '+(importLoading?'disabled':'')+
    ' title="Review automatically staged aggregate-only workbook months before they enter the official feed">'
    +UI.ic('clipboard-list',15)+(importLoading?'Checking imports…':'Review workbook imports')
    +(pending?' <span class="pill amber" aria-label="'+pending+' pending month'+(pending===1?'':'s')+'">'+pending+'</span>':'')+'</button>';
}
function workbookButton(){
  const P=LS.privateNames, adapter=LS.authAdapter;
  if(adapter&&adapter.provider==='supabase-bff'){
    const admin=!!(LS.auth.user&&LS.auth.user.role==='Admin'&&adapter.hasServerSession&&adapter.hasServerSession());
    if(!admin)return '';
    return '<button class="btn" data-report-cloud-refresh '+(historyLoading?'disabled':'')+' title="Read the official monthly rows through the server-backed session">'
      +UI.ic('refresh-cw',15)+(historyLoading?'Reading…':'Refresh official months')+'</button>'+reportImportButton();
  }
  const allowed=!!(LS.auth.user&&LS.auth.user.id==='u1');
  if(!allowed) return '';
  if(P&&P.connected()) return '<button class="btn" data-private-reports data-report-refresh '+(historyLoading?'disabled':'')+' title="Read the district workbook copy again">'+UI.ic('refresh-cw',15)+(historyLoading?'Reading…':'Refresh data')+'</button>';
  return '<button class="btn" data-report-signin title="The district workbook copy loads during a private session">'+UI.ic('lock',15)+'Load district workbook</button>';
}
function serverReportAdmin(){
  const adapter=LS.authAdapter;
  return !!(adapter&&adapter.provider==='supabase-bff'&&adapter.hasServerSession&&adapter.hasServerSession()&&
    LS.auth.user&&LS.auth.user.role==='Admin'&&window.LSBff&&typeof window.LSBff.rest==='function');
}
function openReportImportReview(){
  if(importLoading)return;
  if(importChecked&&Date.now()-importChecked<REPORT_IMPORT_CHECK_MS)reportImportModal();
  else refreshReportImports(true).then(reportImportModal);
}
async function refreshReportImports(force){
  if(!serverReportAdmin()||importLoading)return;
  if(!force&&importChecked&&Date.now()-importChecked<REPORT_IMPORT_CHECK_MS)return;
  importLoading=true;importError='';
  if(historyActive())renderInner(rootEl);
  try{
    const response=await window.LSBff.rest('lab_report_imports',{method:'GET'});
    if(!response||!response.ok)throw Error('The server could not read the pending workbook imports.');
    const rows=await response.json();
    if(!Array.isArray(rows)||rows.length>20)throw Error('The server returned an invalid import list.');
    importCandidates=rows;importChecked=Date.now();
  }catch(error){importError=error&&error.message||'The pending workbook imports could not be read.';}
  finally{importLoading=false;if(historyActive())renderInner(rootEl);}
}
function reportImportFiguresHTML(month){
  const lines=S.reportLines(),labels=new Map(lines.map(line=>[line.id,(line.no?line.no+' ':'')+line.label]));
  const rows=[];
  Object.entries(month.values||{}).forEach(([id,fields])=>rows.push({label:labels.get(id)||id,fields}));
  Object.entries(month.blood||{}).forEach(([group,fields])=>rows.push({label:'Blood group '+group,fields}));
  if(!rows.length)return '<p class="xs faint">No mapped aggregate figures.</p>';
  return '<details class="rep-import-figures"><summary>Inspect mapped aggregate figures · '+rows.length+' line(s)</summary>'
    +'<div class="table-wrap" style="margin-top:8px"><table class="table xs"><tbody>'
    +rows.map(row=>'<tr><th>'+U.esc(row.label)+'</th><td>'+Object.entries(row.fields||{}).map(([field,value])=>
      '<span class="pill slate mono" style="margin:2px">'+U.esc(field)+' '+U.fmtNum(value)+'</span>').join(' ')+'</td></tr>').join('')
    +'</tbody></table></div></details>';
}
function reportImportModal(){
  const cards=[];
  /* A corrected candidate is staged as a new immutable snapshot. Show the newest
     source first so the current review is the clearest one in a same-month queue. */
  importCandidates.slice().reverse().forEach(candidate=>{
    const pending=Object.keys(candidate.months||{}).filter(key=>!candidate.decisions||!candidate.decisions[key]).sort();
    if(!pending.length)return;
    pending.forEach(key=>{
      const month=candidate.months[key],meta=month.meta||{},warnings=Number(meta.sourceWarningCount)||0;
      const issueParts=[];
      if(warnings)issueParts.push(warnings+' source warning(s)');
      if(candidate.quality&&candidate.quality.issueCount)issueParts.push(candidate.quality.issueCount+' source issue(s)');
      if(meta.unmappedCount)issueParts.push(meta.unmappedCount+' unmapped row(s)');
      if(meta.unclearCount)issueParts.push(meta.unclearCount+' unclear figure row(s)');
      if(meta.populationAmbiguous)issueParts.push('ambiguous population figure');
      if(meta.populationChangeCount)issueParts.push(meta.populationChangeCount+' population change(s)');
      const state=meta.sourceStatus==='partial'?'Review required':'Automated checks passed; human source review is still required';
      cards.push('<article class="card rep-import-month" data-import-month="'+U.esc(key)+'" style="margin:12px 0">'
        +'<div class="card-head"><div><b>'+U.esc(monthLabel(key))+'</b><div class="xs faint">'+U.esc(state)+'</div></div>'
        +'<span class="pill '+(meta.sourceStatus==='partial'?'amber':'green')+'">'+U.esc(meta.sourceStatus||'unknown')+'</span></div>'
        +'<div class="xs" style="margin:8px 0">'+U.esc((issueParts.length?issueParts.join(' · '):'No parser quality flags')
          +(candidate.privacy&&candidate.privacy.ambiguousLabelFindings?' · workbook has '+candidate.privacy.ambiguousLabelFindings+' ambiguous privacy label(s)':'')
          +' · '+(Number(meta.rowCount)||0)+' source row(s) · '+Object.keys(month.values||{}).length+' lab line(s) · '+Object.keys(month.blood||{}).length+' blood group(s)')+'</div>'
        +reportImportFiguresHTML(month)
        +'<p class="xs faint">Open the original workbook and confirm this month before approval. Only numeric aggregates and bounded review metadata are staged. Existing official month rows are never replaced.</p>'
        +'<div class="actions"><a class="btn xs" target="_blank" rel="noopener noreferrer" href="https://drive.google.com/file/d/1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u/view">Open source workbook</a>'
        +'<button class="btn danger xs" type="button" data-report-import-reject="'+U.esc(key)+'" data-candidate="'+U.esc(candidate.id)+'" data-source-hash="'+U.esc(candidate.sourceHash)+'">Reject month</button>'
        +'<button class="btn primary xs" type="button" data-report-import-approve="'+U.esc(key)+'" data-candidate="'+U.esc(candidate.id)+'" data-source-hash="'+U.esc(candidate.sourceHash)+'">I reviewed it · publish month</button></div></article>');
    });
  });
  const body=importError?'<div class="notice error" role="alert">'+U.esc(importError)+'</div>'
    :cards.length?'<p class="small">A manual workbook check can stage aggregate-only candidates after the authoritative-source gate is approved. This dormant schedule is intentionally disabled. A month enters the official feed only after an Admin checks the original workbook and approves it below. Rejected month content is not staged again unless that month document changes.</p>'+cards.join('')
    :'<p class="small">No new workbook months are waiting for review. The workflow is manual-only; no cron is enabled. This screen reads the private, aggregate-only review queue.</p>';
  UI.modal({title:'Review workbook imports',sub:'Human source review before publishing to official monthly reports.',
    width:'min(940px,100%)',body,foot:'<button class="btn" data-close>Close</button>',onMount:(el,close)=>{
      el.querySelectorAll('[data-report-import-approve]').forEach(button=>button.onclick=()=>reviewReportImport(
        'approve',button.dataset.candidate,button.dataset.sourceHash,button.dataset.reportImportApprove,close));
      el.querySelectorAll('[data-report-import-reject]').forEach(button=>button.onclick=()=>reviewReportImport(
        'reject',button.dataset.candidate,button.dataset.sourceHash,button.dataset.reportImportReject,close));
    }});
}
async function reviewReportImport(action,candidateId,sourceHash,key,close){
  const publish=action==='approve';
  const confirmed=await UI.confirm({title:publish?'Publish '+monthLabel(key)+' to official reports?':'Reject '+monthLabel(key)+'?',
    body:publish?'Confirm that you checked the original workbook. This inserts the aggregate month only if its key is still absent; it cannot replace an existing month.':'This keeps this exact month document out of the official feed. Unchanged content will not be staged again; changed month content can be reviewed as a new candidate.',
    confirm:publish?'Approve and publish':'Reject month',danger:!publish});
  if(!confirmed)return;
  try{
    const response=await window.LSBff.rest('lab_report_imports',{method:'POST',body:JSON.stringify({
      action,candidateId,sourceHash,monthKeys:[key]
    })});
    if(!response||!response.ok)throw Error('The review action was not accepted. No existing month was replaced.');
    const result=await response.json();
    if(publish)await refreshCloudReports(null,true);
    if(close)close();
    await refreshReportImports(true);
    const added=(result.published_months||[]).length,existing=(result.already_present_months||[]).length;
    const previouslyRejected=(result.rejected_months||[]).length;
    if(publish)UI.toast(added?monthLabel(key)+' published to the official feed.':existing?'That month already exists; it was not overwritten.'
      :previouslyRejected?'This exact month snapshot was previously rejected; it was not published.':'Review saved; no existing month was changed.',
      {type:existing||previouslyRejected?'warn':'ok',duration:8000});
    else UI.toast(monthLabel(key)+' rejected; it was not published.',{type:'warn',duration:7000});
  }catch(error){UI.toast(error&&error.message||'The source review could not be saved.',{type:'err',duration:9000});}
}
async function refreshCloudReports(button,quiet){
  const adapter=LS.authAdapter;
  if(!adapter||adapter.provider!=='supabase-bff'||!adapter.hasServerSession||!adapter.hasServerSession())
    return UI.toast('Sign in to the server-backed account before refreshing official months',{type:'warn'});
  if(!LS.auth.user||LS.auth.user.role!=='Admin')
    return UI.toast('Official monthly history is available to Admin accounts only',{type:'warn'});
  if(historyLoading)return;
  historyLoading=true;historyError='';
  if(button){button.disabled=true;button.textContent='Reading…';}
  try{
    const result=await LS.sync.vaultMerge();historyChecked=Date.now();
    const loaded=S.reportVaultSourceMonths?S.reportVaultSourceMonths().length:0;
    if(!quiet)UI.toast(loaded+' official month'+(loaded===1?'':'s')+' loaded read-only; the shared register was not changed',
      {type:result.conflicts&&result.conflicts.length?'warn':'ok',duration:7000});
  }catch(error){
    historyError=error&&error.message||'The server could not read the official monthly rows';
    if(!quiet)UI.toast('Official monthly history could not be refreshed: '+historyError,{type:'warn',duration:9000});
  }finally{
    historyLoading=false;
    if(historyActive())renderInner(rootEl);
  }
}
/* Where the months on screen come from, and when the workbook copy was last read —
   said plainly, in both states, so a month that is absent is never mistaken for a
   month that was never reported. */
function fetchedLine(){
  const P=LS.privateNames, connected=!!(P&&P.connected()), adapter=LS.authAdapter;
  let text;
  if(adapter&&adapter.provider==='supabase-bff'){
    const admin=!!(LS.auth.user&&LS.auth.user.role==='Admin'&&adapter.hasServerSession&&adapter.hasServerSession());
    const loaded=S.reportVaultSourceMonths?S.reportVaultSourceMonths().length:0;
    if(!admin)text='Showing the months recorded on this device. Official workbook history requires a signed-in Admin account.';
    else if(historyLoading)text='Reading official monthly rows through the server-backed session…';
    else if(historyError)text='The official workbook rows could not be refreshed: '+historyError+' The local register is unchanged.';
    else if(loaded)text='Official monthly workbook: '+loaded+' months read through the server-backed session · read-only · the shared register is unchanged.';
    else text='Official monthly workbook rows have not been loaded in this session. Use “Refresh official months” to read them without changing the register.';
  }else{
    const allowed=!!(LS.auth.user&&LS.auth.user.id==='u1');
    if(!allowed) text='Showing the months recorded on this device.';
    else if(!connected) text='Showing the months recorded on this device. The district workbook copy — every tab of “Laboratory Monthly Reports” — loads after you sign in to the private project.';
    else if(historyLoading) text='Reading the district workbook copy…';
    else if(historyError) text='The district workbook copy could not be refreshed: '+historyError+' The months already loaded are unchanged.';
    else{
      const meta=P.reportMeta?P.reportMeta():null;
      const copy=meta&&meta.fetchedAt?meta.fetchedAt:(meta&&meta.created_at?meta.created_at:null);
      text='District workbook copy: '+(copy?'read from Drive '+U.relTime(copy):'time unknown')+(historyChecked?' · loaded on this device '+U.relTime(new Date(historyChecked).toISOString()):'')+'. A new tab appears here after the hourly refresh reads it.';
    }
  }
  return '<p class="xs faint rep-fetched" data-report-fetched role="status">'+U.esc(text)+'</p>';
}
/* The reporting window, newest first: a staged aggregate month appears as a clearly
   labelled Admin-only preview, while official and device months keep their own source
   state. Missing periods remain awaiting until the 5th of the next month. */
function kigaliMonth(now){
  return U.kigaliISO(new Date(now==null?Date.now():now)).slice(0,7);
}
function windowStrip(sm){
  const P=LS.privateNames, connected=!!(P&&P.connected());
  const cloudLoaded=!!(S.reportVaultSourceMonths&&S.reportVaultSourceMonths().length);
  const checked=reportSourceChecked();
  const known=Array.from(new Set(S.reportMonths().concat(pendingReportImportKeys()))).sort(),current=kigaliMonth();
  const first=known.length?known[0]:current,last=known.length?known[known.length-1]:current;
  let start=monthAdd(current,-11); if(first<start) start=first;
  if(sm.key<start) start=sm.key;
  const chips=[],end=[current,last,sm.key].sort().pop();
  for(let k=end;k>=start;k=monthAdd(k,-1)){
    const info=reportMonthWindowInfo(k,Date.now(),checked);
    const sourceBadge=info.hasRecord?monthSourceBadge(k):'';
    const title=info.label+(info.detail?' · '+info.detail:'');
    chips.push('<button type="button" class="rep-win-chip'+(k===sm.key?' on':'')+'" data-month="'+k+'" data-state="'+U.esc(info.state)+'"'
      +' aria-pressed="'+(k===sm.key?'true':'false')+'" aria-label="'+U.esc(monthLabel(k)+', '+title)+'" title="'+U.esc(title)+'">'
      +'<span class="rep-win-top"><span class="rep-win-month mono">'+U.esc(monthLabel(k))+'</span>'+sourceBadge+'</span>'
      +'<span class="rep-win-state" data-tone="'+U.esc(info.tone)+'"><i aria-hidden="true"></i>'+U.esc(info.label)+'</span>'
      +(info.detail?'<span class="rep-win-detail">'+U.esc(info.detail)+'</span>':'')+'</button>');
  }
  const sourceNote=cloudLoaded?' · official workbook rows loaded read-only'
    :connected?' · protected workbook history available after refresh':' · official workbook history not loaded on this device';
  return '<div class="rep-win" data-report-window><div class="rep-win-heading"><div><b>Reporting window</b>'
    +'<span class="rep-win-head-note">Newest month at left · choose a month to open its return</span></div><span class="rep-win-source xs faint">'+U.esc(sourceNote)+'</span></div>'
    +'<div class="rep-win-row" role="group" aria-label="Monthly reporting status, newest month first">'+chips.join('')+'</div></div>';
}
function historyStatus(){
  const connected=!!(LS.privateNames&&LS.privateNames.connected());
  let text;
  if(!connected) text='Showing months available on this device. Protected workbook history requires a private session.';
  else if(historyLoading) text='Checking protected workbook snapshot…';
  else if(historyError) text='Protected snapshot could not be refreshed: '+historyError+' Existing available months are unchanged.';
  else if(historyChecked){
    const meta=LS.privateNames.reportMeta?LS.privateNames.reportMeta():null;
    text='Protected workbook snapshot checked '+U.relTime(historyChecked)+(meta&&meta.fetchedAt?'; the copy was read from Drive '+U.relTime(meta.fetchedAt):'')+'. Changes to the original workbook appear here after the hourly refresh reads them.';
  }
  else text='Protected workbook snapshot has not been checked in this session.';
  return '<div class="hint" data-history-status role="status">'+U.esc(text)+(connected?' <button class="btn xs" data-history-refresh '+(historyLoading?'disabled':'')+'>Check protected snapshot</button>':'')+'</div>';
}
function historyActive(){ return !!(rootEl&&rootEl.isConnected); }
function renderHistorySafely(immediate){
  if(!rootEl||!rootEl.isConnected) return;
  const active=document.activeElement, tag=(active&&active.tagName||'').toLowerCase();
  if(!immediate&&(active&&rootEl.contains(active)&&(/^(input|textarea|select)$/.test(tag)||active.isContentEditable))){historyRenderPending=true;return;}
  historyRenderPending=false;renderInner(rootEl);
}
async function refreshProtectedHistory(force){
  if(!historyActive()||historyLoading||!LS.privateNames||!LS.privateNames.connected()) return;
  if(!force&&historyChecked&&Date.now()-historyChecked<HISTORY_CHECK_MS) return;
  historyLoading=true; historyError=''; renderHistorySafely(false);
  try{ await LS.privateNames.loadReportSource(); historyChecked=Date.now(); }
  catch(e){ historyError=e.message||'Connection failed'; }
  finally{historyLoading=false; if(historyActive()) renderHistorySafely(false);}
}
function startHistoryRefresh(){
  refreshProtectedHistory(false);
  if(historyTimer) return;
  historyTimer=setInterval(()=>{
    if(!historyActive()){clearInterval(historyTimer);historyTimer=null;return;}
    if(document.visibilityState!=='hidden') refreshProtectedHistory(false);
  },60000);
}
window.addEventListener('ls:changed',ev=>{
  const reason=String(ev.detail||'');
  if(reason==='report.source'){
    // Removing the private overlay must never wait for focus or a dialog.
    if(!S.hasReportSource()){historyChecked=0;historyError='';renderHistorySafely(true);}
    else renderHistorySafely(false);
  }else if(historyActive()&&(/^(report\.|tab$|import$|reset$)/.test(reason))) renderHistorySafely(false);
});
document.addEventListener('focusout',()=>{
  if(historyRenderPending) setTimeout(()=>{if(historyRenderPending)renderHistorySafely(false);},0);
},true);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&historyActive())refreshProtectedHistory(false);});
window.addEventListener('ls:private-session',()=>{if(historyActive())startHistoryRefresh();});
M.month=()=>pickMonth();
/* Test seams — the reader and the matcher are the one place a workbook can be
   misread, so they are reachable from the harness without going through the DOM. */
M.__read={monthFromName,monthFromRows,monthFromIdentification,monthIdentity,identificationFields,matchSheet,parsePasted,figureText,districtSchema,catchmentPopulation,populationFromRows,resolvePopulationRecords,populationWarningsForItems};
M.__window={reportDeadline,reportWindowState,reportMonthWindowInfo,monthAdd,WINDOW_TEXT};
})();
