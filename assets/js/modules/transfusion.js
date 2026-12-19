/* ============================================================================
   MODULE · BLOOD TRANSFUSION — Section VIII, month by month
   ----------------------------------------------------------------------------
   This screen reads the blood-bank rows already entered on the monthly HMIS return.
   A blank cell stays missing, a recorded zero stays zero, partial sums name the
   groups they cover, and comparisons/trends are drawn only from complete figures.
   Closing stock is derived from the return's recorded movements; no pack-level,
   patient-level or clinical details are inferred.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store;
const M={}; LS.modules.transfusion=M;
const GROUPS=(S.REPORT_GROUPS||[]).slice();
const FIELDS=(S.REPORT_BLOOD_FIELDS||[]).map(x=>({key:x[0],label:x[1]}));
const BALANCE_FIELDS=['open','recv','used','expired','returned'];
const FIELD_META={
  open:{title:'Opening stock',icon:'package'},
  req:{title:'Packs requested',icon:'clipboard-list'},
  recv:{title:'Packs received',icon:'truck'},
  used:{title:'Packs used',icon:'droplet'},
  expired:{title:'Expired / damaged / lost',icon:'alert-triangle'},
  returned:{title:'Packs returned',icon:'rotate-ccw'},
  end:{title:'Calculated closing stock',icon:'package-check'}
};
const COMPARE_FIELDS=FIELDS.map(f=>({key:f.key,label:f.key==='open'?'Opening balance':f.label})).concat([{key:'end',label:'Calculated closing balance'}]);
let rootEl=null,selectedMonth=null;

const validKey=key=>/^\d{4}-\d{2}$/.test(String(key||''));
const monthLabel=key=>{
  const m=+String(key||'').slice(5,7),y=String(key||'').slice(0,4);
  return ((U.MONTHS&&U.MONTHS[m-1])||(U.M3&&U.M3[m-1])||'')+' '+y;
};
const shortMonth=key=>{
  const m=+String(key||'').slice(5,7),y=String(key||'').slice(2,4);
  return ((U.M3&&U.M3[m-1])||'')+' '+y;
};
function shiftMonth(key,offset){
  if(!validKey(key))return '';
  const d=new Date(Date.UTC(+key.slice(0,4),+key.slice(5,7)-1+offset,1));
  return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
}
function toValue(value){
  if(value==null||value==='')return null;
  const n=Number(value);
  return Number.isFinite(n)?n:null;
}
function makeMonth(key,groupRows){
  const groups=GROUPS.map(group=>{
    const source=groupRows[group]||{};
    const row={group};
    FIELDS.forEach(f=>{row[f.key]=toValue(source[f.key]);});
    row.any=FIELDS.some(f=>row[f.key]!==null);
    const canBalance=BALANCE_FIELDS.every(f=>row[f]!==null);
    row.rawEnd=canBalance?row.open+row.recv-row.used-row.expired-row.returned:null;
    row.end=row.rawEnd===null?null:Math.max(0,row.rawEnd);
    row.shortfall=row.rawEnd!==null&&row.rawEnd<0?-row.rawEnd:0;
    return row;
  });
  const metrics={};
  FIELDS.forEach(f=>{
    const known=groups.filter(g=>g[f.key]!==null);
    metrics[f.key]={value:known.length?U.sum(known,g=>g[f.key]):null,known:known.length,complete:known.length===GROUPS.length};
  });
  const closings=groups.filter(g=>g.end!==null);
  metrics.end={value:closings.length?U.sum(closings,g=>g.end):null,known:closings.length,complete:closings.length===GROUPS.length};
  const cells=groups.reduce((sum,g)=>sum+FIELDS.filter(f=>g[f.key]!==null).length,0);
  const total=GROUPS.length*FIELDS.length;
  const inconsistent=groups.filter(g=>g.shortfall>0);
  return {key,groups,metrics,hasAny:cells>0,
    coverage:{cells,total,groupsWithAny:groups.filter(g=>g.any).length,
      completeGroups:groups.filter(g=>FIELDS.every(f=>g[f.key]!==null)).length,
      percent:total?Math.round(cells/total*100):0},
    inconsistencies:{groups:inconsistent.length,packs:U.sum(inconsistent,g=>g.shortfall)}};
}
function buildHistory(){
  const keys=(S.reportMonths()||[]).filter(validKey).slice().sort();
  const series={};
  GROUPS.forEach(group=>{
    series[group]=new Map((S.reportBloodGroupSeries(group)||[]).map(row=>[row.key,row]));
  });
  const byKey={};
  keys.forEach(key=>{
    const rows={}; GROUPS.forEach(group=>{rows[group]=series[group].get(key)||{};});
    byKey[key]=makeMonth(key,rows);
  });
  return {keys,list:keys.map(key=>byKey[key]),byKey};
}
function selectedKey(history,params){
  const available=history.keys;
  const requested=params&&params.month;
  if(requested&&available.includes(requested))return requested;
  if(selectedMonth&&available.includes(selectedMonth))return selectedMonth;
  for(let i=history.list.length-1;i>=0;i--)if(history.list[i].hasAny)return history.list[i].key;
  return available[available.length-1]||U.todayISO().slice(0,7);
}
function getMonth(history,key){
  if(history.byKey[key])return history.byKey[key];
  const rows={};GROUPS.forEach(group=>{rows[group]={};});
  return makeMonth(key,rows);
}
function fieldNote(metric,field){
  if(field==='end'){
    if(!metric.known)return 'Not computable · all five balance inputs are required for a group.';
    if(metric.complete)return 'Derived for all '+GROUPS.length+' groups from recorded movements.';
    return 'Known subtotal for '+metric.known+'/'+GROUPS.length+' groups with every balance input recorded; other groups are not assumed to be zero.';
  }
  if(!metric.known)return 'No '+GROUPS.length+'-group figures recorded for this measure in the selected month.';
  if(metric.complete)return 'All '+GROUPS.length+' groups recorded · complete monthly total.';
  return 'Recorded subtotal · '+metric.known+'/'+GROUPS.length+' groups; blank groups are excluded, not treated as zero.';
}
function statCard(month,field){
  const meta=FIELD_META[field],metric=month.metrics[field];
  let note=fieldNote(metric,field);
  if(field==='end'&&month.inconsistencies.groups){
    note+=' '+month.inconsistencies.groups+' group'+(month.inconsistencies.groups===1?' has':'s have')+' a recorded outflow shortfall ('+U.fmtNum(month.inconsistencies.packs)+' packs).';
  }
  const has=metric.value!==null;
  const stat=UI.stat({label:meta.title,value:has?metric.value:0,unit:'packs',icon:meta.icon,
    formatted:has?U.fmtNum(metric.value):'—',note,spark:null});
  return '<div class="c3">'+(has?stat:stat.replace('data-count="0"','data-count-missing="1"'))+'</div>';
}
function coverageCard(month){
  const c=month.coverage,total=c.total,pct=total?c.percent:0;
  const state=c.cells===0?'No blood-bank figures recorded':c.cells===total?'All blood-bank fields recorded':'Partial blood-bank return';
  return '<div class="c4">'+UI.card({title:'Recorded figures',sub:state+' · '+monthLabel(month.key),icon:'clipboard-check',cls:'transfusion-coverage-card',
    body:'<div class="transfusion-coverage-number"><b>'+c.cells+'</b><span>of '+total+' fields</span></div>'
      +'<div class="transfusion-progress" role="meter" aria-label="Blood-bank field coverage" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+c.cells+'"><i style="width:'+pct+'%"></i></div>'
      +'<div class="transfusion-coverage-meta"><span>'+c.groupsWithAny+'/'+GROUPS.length+' groups have at least one figure</span><span>'+c.completeGroups+'/'+GROUPS.length+' fully recorded groups</span></div>'
      +'<p class="transfusion-definition">A typed 0 is a recorded figure. A blank is missing. Partial subtotals include only groups with a figure.</p>',
    foot:'<span>Source · Monthly Reports, Section VIII</span><span class="mono">'+pct+'% entered</span>'})+'</div>';
}
function exactRatio(month,numField,denField,label,denomText){
  const n=month.metrics[numField],d=month.metrics[denField];
  if(!n.complete||!d.complete){
    return {value:'Not available',note:'Requires complete figures for all '+GROUPS.length+' groups ('+label.toLowerCase()+').'};
  }
  if(d.value===0)return {value:'—',note:'All groups recorded 0 '+denomText+'; a percentage cannot be calculated from a zero denominator.'};
  return {value:(Math.round(n.value/d.value*1000)/10)+'%',note:U.fmtNum(n.value)+' ÷ '+U.fmtNum(d.value)+' across all groups.'};
}
function ratioCard(month){
  const fulfillment=exactRatio(month,'recv','req','received / requested','requests');
  const open=month.metrics.open,received=month.metrics.recv,used=month.metrics.used;
  let utilization={value:'Not available',note:'Requires complete opening, received and used figures for all groups.'};
  if(open.complete&&received.complete&&used.complete){
    const available=open.value+received.value;
    utilization=available===0
      ?{value:'—',note:'No opening stock or receipts recorded; usage share is undefined.'}
      :{value:(Math.round(used.value/available*1000)/10)+'%',note:U.fmtNum(used.value)+' used ÷ '+U.fmtNum(available)+' opening + received packs.'};
  }
  return '<div class="c4">'+UI.card({title:'Supply & use ratios',sub:'Calculated only when every blood group has the required figures',icon:'percent',cls:'transfusion-ratios',
    body:'<div class="transfusion-ratio-row"><div><span>Received ÷ requested</span><b>'+U.esc(fulfillment.value)+'</b><small>'+U.esc(fulfillment.note)+'</small></div></div>'
      +'<div class="transfusion-ratio-row"><div><span>Used ÷ available stock</span><b>'+U.esc(utilization.value)+'</b><small>'+U.esc(utilization.note)+'</small></div></div>'
      +'<p class="transfusion-definition">These are monthly aggregate ratios, not order-level fulfilment or patient-level transfusion rates.</p>'})+'</div>';
}
function groupUseCard(month){
  const known=month.groups.filter(g=>g.used!==null);
  return '<div class="c4">'+UI.card({title:'Use by blood group',sub:known.length
      ?'Recorded used figures · '+known.length+'/'+GROUPS.length+' groups; blank groups omitted and recorded zeros retained.'
      :'No used figures are recorded for any blood group in this month.',icon:'droplet',cls:'transfusion-group-use',
    body:'<div id="transfusionUseByGroup"></div>',
    foot:'<span>As recorded on the monthly return</span><span class="mono">'+known.length+'/'+GROUPS.length+' groups</span>'})+'</div>';
}
function calendarWindow(key,count){
  const first=shiftMonth(key,1-count);
  return Array.from({length:count},(_,i)=>shiftMonth(first,i));
}
const TREND_META=[
  {field:'req',name:'Requested',color:'var(--blue-400)'},
  {field:'recv',name:'Received',color:'var(--gold)'},
  {field:'used',name:'Used',color:'var(--teal-400)'},
  {field:'expired',name:'Expired / damaged / lost',color:'var(--rose-400)'},
  {field:'returned',name:'Returned',color:'#8C63B8'}
];
function trendCard(month,history){
  const keys=calendarWindow(month.key,12);
  const windowRows=keys.map(key=>getMonth(history,key));
  const supported=TREND_META.filter(meta=>windowRows.filter(row=>row.metrics[meta.field].complete).length>=2);
  return '<div class="c12">'+UI.card({title:'Blood-bank trend',sub:'Monthly returns · last 12 calendar months through '+monthLabel(month.key),icon:'chart-line',cls:'transfusion-trend',
    body:'<div class="transfusion-trend-legend">'+supported.map(meta=>'<span><i style="background:'+meta.color+'"></i>'+U.esc(meta.name)+'</span>').join('')+'</div>'
      +'<div id="transfusionTrend"></div>',
    foot:'<span>Each point is a recorded monthly return; incomplete totals and months without a return stay as gaps.</span><span class="mono">'+supported.length+' measure'+(supported.length===1?'':'s')+' with a trend</span>'})+'</div>';
}
function showMonthMetric(month,field){
  if(!month)return '<span class="transfusion-missing" aria-label="Not recorded" title="No return for this calendar month">—</span>';
  const metric=month.metrics[field];
  if(!metric.known)return '<span class="transfusion-missing" aria-label="Not recorded" title="No group figures recorded">—</span>';
  if(!metric.complete)return '<span class="transfusion-partial" title="Recorded subtotal only; '+metric.known+' of '+GROUPS.length+' groups; blanks excluded">'+U.fmtNum(metric.value)+' subtotal · '+metric.known+'/'+GROUPS.length+' groups</span>';
  return '<span class="mono">'+U.fmtNum(metric.value)+'</span>';
}
function deltaValue(current,previous,field){
  if(!current||!previous)return '<span class="transfusion-missing" title="A complete return is not available for both months">—</span>';
  const a=current.metrics[field],b=previous.metrics[field];
  if(!a.complete||!b.complete)return '<span class="transfusion-missing" title="A complete eight-group figure is required for both months">—</span>';
  const change=a.value-b.value,sign=change>0?'+':'',tone=change>0?'up':change<0?'down':'flat';
  const pct=b.value===0?' · % n/a from zero':(' · '+(change>0?'+':'')+Math.round(change/b.value*1000)/10+'%');
  return '<span class="transfusion-delta '+tone+'" data-delta-field="'+field+'">'+sign+U.fmtNum(change)+' packs'+pct+'</span>';
}
function comparisonCard(month,history){
  const prevKey=shiftMonth(month.key,-1),yearKey=(+month.key.slice(0,4)-1)+month.key.slice(4);
  const prev=history.byKey[prevKey]||null,lastYear=history.byKey[yearKey]||null;
  const header='<thead><tr><th scope="col">Measure</th><th scope="col">'+U.esc(monthLabel(month.key))+'</th>'
    +'<th scope="col">Previous calendar month<br><span>'+U.esc(monthLabel(prevKey))+'</span></th><th scope="col">Change</th>'
    +'<th scope="col">Same month last year<br><span>'+U.esc(monthLabel(yearKey))+'</span></th><th scope="col">Change</th></tr></thead>';
  const rows=COMPARE_FIELDS.map(f=>'<tr data-comparison="'+f.key+'"><th scope="row">'+U.esc(f.label)+'</th>'
    +'<td>'+showMonthMetric(month,f.key)+'</td><td>'+showMonthMetric(prev,f.key)+'</td><td>'+deltaValue(month,prev,f.key)+'</td>'
    +'<td>'+showMonthMetric(lastYear,f.key)+'</td><td>'+deltaValue(month,lastYear,f.key)+'</td></tr>').join('');
  return '<div class="c12">'+UI.card({title:'Month and year comparisons',sub:'Exact totals are compared only when all eight groups are recorded for that measure in both periods.',icon:'arrow-right-left',cls:'transfusion-comparisons',
    body:'<div class="transfusion-table-scroll"><table class="transfusion-table transfusion-comparison-table">'+header+'<tbody>'+rows+'</tbody></table></div>'
      +'<p class="transfusion-definition">A dash means a return or complete figure is unavailable; it does not mean zero. Percentage change is omitted when the baseline is zero.</p>',
    foot:'<span>Calendar month comparisons · no skipped-month substitution</span><span class="mono">'+U.esc(monthLabel(month.key))+'</span>'})+'</div>';
}
function carryForwardCell(row){
  const fmt=value=>U.fmtNum(value);
  if(row.status==='no-previous-return')return '<span class="transfusion-missing">No prior return</span>';
  if(row.status==='prior-shortfall')return '<span class="transfusion-carry-warn">Prior close has a '+fmt(row.previousShortfall)+'-pack shortfall</span>';
  if(row.status==='prior-closing-missing')return '<span class="transfusion-missing">Prior closing not calculable</span>';
  if(row.status==='opening-missing')return '<span class="transfusion-carry-warn">Expected '+fmt(row.expectedOpening)+' · opening not recorded</span>';
  if(row.status==='opening-invalid')return '<span class="transfusion-carry-warn">Opening entry is invalid; review before carrying</span>';
  if(row.status==='matches')return '<span class="transfusion-carry-match">Matches prior close</span>';
  const sign=row.variance>0?'+':'−';
  return '<span class="transfusion-carry-warn">Mismatch · '+sign+fmt(Math.abs(row.variance))+' packs</span>';
}
function carryForwardCard(month){
  const check=S.reportBloodCarryForward?S.reportBloodCarryForward(month.key):null;
  if(!check||!check.groups.length)return '';
  const summary=check.summary||{},rows=check.groups.map(row=>{
    const prior=row.previousClosing===null
      ?'<span class="transfusion-missing">'+(check.previousRecorded?'Not calculable':'No prior return')+'</span>'
      :'<span class="mono">'+U.fmtNum(row.previousClosing)+(row.previousShortfall?'†':'')+'</span>';
    const opening=row.opening===null
      ?'<span class="transfusion-missing">'+(row.openingInvalid?'Invalid entry':'Not recorded')+'</span>'
      :'<span class="mono">'+U.fmtNum(row.opening)+'</span>';
    return '<tr data-carry-forward="'+U.esc(row.group)+'" data-carry-forward-state="'+U.esc(row.status)+'"><th scope="row" class="transfusion-group-name">'+U.esc(row.group)+'</th>'
      +'<td>'+prior+'</td><td>'+opening+'</td><td>'+carryForwardCell(row)+'</td></tr>';
  }).join('');
  const flags=[];
  if(summary.mismatches)flags.push(summary.mismatches+' mismatch'+(summary.mismatches===1?'':'es'));
  if(summary.openingsMissing)flags.push(summary.openingsMissing+' opening'+(summary.openingsMissing===1?'':'s')+' not recorded');
  if(summary.invalidOpenings)flags.push(summary.invalidOpenings+' invalid opening entr'+(summary.invalidOpenings===1?'y':'ies'));
  if(summary.priorClosingsMissing)flags.push(summary.priorClosingsMissing+' prior closing'+(summary.priorClosingsMissing===1?' unavailable':'s unavailable'));
  if(summary.priorShortfalls)flags.push(summary.priorShortfalls+' prior shortfall'+(summary.priorShortfalls===1?'':'s'));
  if(summary.noPreviousReturn)flags.push('no previous return for '+summary.noPreviousReturn+' groups');
  const note=summary.mismatches||summary.openingsMissing||summary.invalidOpenings||summary.priorShortfalls?'Check the opening entries against the previous month’s close before signing.':'No discrepancy is recorded where both balances can be compared.';
  return '<div class="c12">'+UI.card({title:'Opening balance carry-forward',sub:'Each month’s closing stock is the next month’s opening stock · previous calendar month '+monthLabel(check.previousKey),icon:'arrow-right-left',cls:'transfusion-carry-forward',
    body:'<div class="transfusion-carry-summary" role="status"><b>'+summary.matches+'/'+GROUPS.length+' groups match</b><span>'+U.esc(flags.join(' · ')||'All comparable groups match')+'</span></div>'
      +'<div class="transfusion-table-scroll"><table class="transfusion-table transfusion-carry-table"><thead><tr><th scope="col">Blood group</th><th scope="col">Previous closing</th><th scope="col">Current opening</th><th scope="col">Carry-forward check</th></tr></thead><tbody>'+rows+'</tbody></table></div>'
      +'<p class="transfusion-definition">'+U.esc(note)+' Missing or shortfall-affected previous balances are not carried as zero. This check is read-only; it does not overwrite either month.</p>',
    foot:'<span>Expected opening = prior month’s calculated closing balance</span><a class="more" href="#/reports?month='+encodeURIComponent(month.key)+'">Review monthly report '+UI.ic('arrow-right',12)+'</a>'})+'</div>';
}
function displayCell(value,group,field){
  if(value===null)return '<span class="transfusion-missing" aria-label="Not recorded" data-blood-group="'+U.esc(group)+'" data-blood-field="'+U.esc(field)+'" title="Not recorded">—</span>';
  return '<span class="mono" data-blood-group="'+U.esc(group)+'" data-blood-field="'+U.esc(field)+'" data-value="'+value+'">'+U.fmtNum(value)+'</span>';
}
function subtotalCell(metric){
  if(!metric.known)return '<span class="transfusion-missing" aria-label="No figures recorded">—</span>';
  return '<span class="mono">'+U.fmtNum(metric.value)+'</span><small class="transfusion-coverage-count">'+metric.known+'/'+GROUPS.length+' groups</small>';
}
function groupLedger(month){
  const headings=FIELDS.map(f=>'<th scope="col">'+U.esc(f.label)+'</th>').join('');
  const rows=month.groups.map(row=>'<tr'+(row.shortfall?' class="transfusion-shortfall"':'')+'><th scope="row" class="transfusion-group-name">'+U.esc(row.group)+'</th>'
    +FIELDS.map(f=>'<td>'+displayCell(row[f.key],row.group,f.key)+'</td>').join('')
    +'<td>'+ (row.end===null
      ?'<span class="transfusion-missing" aria-label="Not computable" title="All five balance inputs are required">—</span>'
      :'<span class="mono" data-blood-group="'+U.esc(row.group)+'" data-blood-field="end" data-value="'+row.end+'"'+(row.shortfall?' title="Recorded use, loss and returns exceed opening stock plus receipts by '+U.fmtNum(row.shortfall)+' packs"':'')+'>'+U.fmtNum(row.end)+(row.shortfall?'†':'')+'</span>')
    +'</td></tr>').join('');
  const totals=FIELDS.map(f=>'<td>'+subtotalCell(month.metrics[f.key])+'</td>').join('');
  const foot='<tfoot><tr><th scope="row">Recorded subtotal</th>'+totals+'<td>'+subtotalCell(month.metrics.end)+'</td></tr></tfoot>';
  return '<div class="c12">'+UI.card({title:'Blood-group ledger',sub:'The eight Section VIII groups · source figures stay separate from calculated balances',icon:'table-2',cls:'transfusion-ledger',
    body:'<div class="transfusion-table-scroll"><table class="transfusion-table transfusion-ledger-table"><caption class="sr-only">Blood supply by group for '+U.esc(monthLabel(month.key))+'</caption>'
      +'<thead><tr><th scope="col">Blood group</th>'+headings+'<th scope="col">Calculated closing</th></tr></thead><tbody>'+rows+'</tbody>'+foot+'</table></div>'
      +'<p class="transfusion-definition">Calculated closing = opening + received − used − expired/damaged/lost − returned. A group is calculated only when all five inputs are present. † The result was below zero, so the displayed balance is clamped to 0 and the shortfall is flagged; it is not a verified physical count.</p>',
    foot:'<span>'+month.coverage.cells+'/'+month.coverage.total+' source figures · blanks remain missing</span><a class="more" href="#/reports?month='+encodeURIComponent(month.key)+'">Edit this monthly return '+UI.ic('arrow-right',12)+'</a>'})+'</div>';
}
function monthOptions(history,key){
  const keys=history.keys.length?history.keys.slice().reverse():[key];
  return keys.map(k=>{
    const data=getMonth(history,k),c=data.coverage;
    const detail=c.cells===0?'no blood figures':c.cells===c.total?'complete':c.cells+'/'+c.total+' figures';
    return '<option value="'+U.esc(k)+'"'+(k===key?' selected':'')+'>'+U.esc(monthLabel(k)+' · '+detail)+'</option>';
  }).join('');
}
function pageHtml(history,month){
  const status=month.hasAny
    ?'<div class="transfusion-status '+(month.coverage.cells===month.coverage.total?'complete':'partial')+'" role="status">'
      +'<b>'+(month.coverage.cells===month.coverage.total?'Complete blood-group figures':'Blood-bank figures recorded')+'</b>'
      +'<span>'+month.coverage.cells+'/'+month.coverage.total+' fields across '+month.coverage.groupsWithAny+'/'+GROUPS.length+' groups. Blank fields remain missing; recorded zeroes remain zero.</span></div>'
    :'<div class="transfusion-status missing" role="status"><b>No blood-bank figures recorded for '+U.esc(monthLabel(month.key))+'.</b>'
      +'<span>Monthly totals are unavailable, not zero. You can enter the blood-supply fields in the monthly return, or review the historical returns below.</span></div>';
  return '<div class="page-head transfusion-page-head"><div><h1>Blood Transfusion</h1>'
    +'<div class="sub">Blood-bank returns by group · requests, receipts, use, losses and calculated closing stock from Monthly Reports, Section VIII.</div></div>'
    +'<div class="actions"><label class="transfusion-month-picker"><span class="sr-only">Select a blood-bank return month</span><select class="select" id="transfusionMonth" aria-label="Select a blood-bank return month">'+monthOptions(history,month.key)+'</select></label>'
    +'<a class="btn" href="#/reports?month='+encodeURIComponent(month.key)+'">'+UI.ic('file-text',14)+' Monthly Reports</a></div></div>'
    +status
    +'<div class="grid-12 stagger transfusion-kpis" style="margin-bottom:14px">'+['open','req','recv','used','expired','returned','end'].map(field=>statCard(month,field)).join('')+'</div>'
    +'<div class="grid-12 transfusion-analysis-grid" style="margin-bottom:14px">'+coverageCard(month)+ratioCard(month)+groupUseCard(month)+'</div>'
    +'<div class="grid-12 transfusion-history-grid" style="margin-bottom:14px">'+trendCard(month,history)+comparisonCard(month,history)+'</div>'
    +'<div class="grid-12 transfusion-carry-grid" style="margin-bottom:14px">'+carryForwardCard(month)+'</div>'
    +'<div class="grid-12 transfusion-ledger-grid">'+groupLedger(month)+'</div>';
}
function drawCharts(root,history,month){
  const groupHost=root.querySelector('#transfusionUseByGroup');
  if(groupHost){
    const known=month.groups.filter(row=>row.used!==null).sort((a,b)=>b.used-a.used||GROUPS.indexOf(a.group)-GROUPS.indexOf(b.group));
    if(!known.length)groupHost.innerHTML='<div class="chart-empty">No used figures recorded</div>';
    else C.hbars(groupHost,{gap:8,items:known.map(row=>({label:row.group,value:row.used,display:U.fmtNum(row.used),tone:'teal'}))});
  }
  const trendHost=root.querySelector('#transfusionTrend');
  if(!trendHost)return;
  const keys=calendarWindow(month.key,12),rows=keys.map(key=>getMonth(history,key));
  const series=TREND_META.map(meta=>({meta,values:rows.map(row=>row.metrics[meta.field].complete?row.metrics[meta.field].value:null)}))
    .filter(item=>item.values.filter(value=>value!==null).length>=2);
  if(!series.length){
    const complete=rows.filter(row=>row.coverage.cells===row.coverage.total).length;
    trendHost.innerHTML='<div class="transfusion-chart-state" role="status">'
      +'<b>Not enough complete months to draw a trend</b><span>'+(complete?'Only '+complete+' complete blood-group return'+(complete===1?' is':'s are')+' in this 12-month window.':'No complete eight-group returns in this 12-month window.')
      +' At least two complete monthly returns for one measure are needed. Incomplete values are not filled in or joined.</span></div>';
    return;
  }
  C.line(trendHost,{id:'transfusionTrendChart',height:258,padLeft:56,labels:keys.map(shortMonth),
    series:series.map(item=>({name:item.meta.name,color:item.meta.color,values:item.values})),
    yFmt:value=>U.fmtNum(Math.round(value)),tipFmt:value=>U.fmtNum(value)+' packs',drawMs:900,smooth:false,
    aria:'Complete monthly blood-bank totals for '+series.map(item=>item.meta.name).join(', ')+'. Gaps represent incomplete or absent returns.'});
}
function paint(params){
  if(!rootEl)return;
  const history=buildHistory(),key=selectedKey(history,params),month=getMonth(history,key);
  selectedMonth=key;
  rootEl.innerHTML=pageHtml(history,month);
  UI.animateCounts(rootEl);
  drawCharts(rootEl,history,month);
  const select=rootEl.querySelector('#transfusionMonth');
  if(select)select.onchange=()=>{selectedMonth=select.value;paint({});};
}
M.render=function(root,params){rootEl=root;paint(params||{});};
})();
