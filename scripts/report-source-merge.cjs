'use strict';

// The only accepted archive format is v2: aggregate month documents, review metadata,
// and no worksheet cells. Legacy snapshots containing workbookCells are rejected.
const SCHEMA_VERSION=2;
const copy=value=>JSON.parse(JSON.stringify(value));
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const safeKeys=x=>object(x)&&Object.keys(x).every(k=>!['__proto__','prototype','constructor'].includes(k));
const monthKey=/^\d{4}-(0[1-9]|1[0-2])$/;
const tabRef=/^(?:month:\d{4}-(?:0[1-9]|1[0-2])|sheet-\d{2})$/;
const metricId=/^(?:[a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$/i;
const fieldName=/^(?:pos|neg|a0|a1|a2|total|open|req|recv|used|expired|returned)$/;
const groups=new Set(['A-','A+','AB-','AB+','B-','B+','O-','O+']);
const number=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=1_000_000_000;
const excelCell=x=>typeof x==='string'&&/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(x);
const safeTabName=x=>typeof x==='string'&&x.length>0&&x.length<=128&&!/[\u0000-\u001f\u007f]/.test(x);
function validPopulation(p,key){
  if(!object(p)||!['value','sourceCell','tab','status','sourceMonth'].every(k=>k==='sourceMonth'||Object.hasOwn(p,k))||
      Object.keys(p).some(k=>!['value','sourceCell','tab','status','sourceMonth'].includes(k)))return false;
  if(p.sourceCell!==null&&!excelCell(p.sourceCell))return false;
  if(p.tab!==null&&!safeTabName(p.tab))return false;
  if(p.status==='missing')return p.value===null&&p.sourceMonth===undefined;
  if(!number(p.value)||!safeTabName(p.tab)||!excelCell(p.sourceCell))return false;
  if(p.status==='stated')return p.sourceMonth===undefined;
  const keyValid=monthKey.test(key),earlierSource=keyValid&&monthKey.test(p.sourceMonth)&&p.sourceMonth<key;
  const januaryLookAhead=keyValid&&monthKey.test(p.sourceMonth)&&key.slice(5,7)==='01'
    &&p.sourceMonth.slice(0,4)===key.slice(0,4)&&p.sourceMonth.slice(5,7)>='02';
  return p.status==='carried'&&(earlierSource||januaryLookAhead);
}
const issueKinds=new Set(['unreadable-tab','empty-tab','unrecognized-tab','missing-schema','duplicate-tab','duplicate-month','mapping-failed','no-mapped-values','month-disagreement','population-change','population-ambiguous']);
const {ISSUE_MESSAGES}=require('./report-source-build.cjs');
const topKeys=new Set(['schemaVersion','months','issues','tabs','fetchedAt','privacy','quality']);
const monthMetaKeys=new Set(['source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount','unclearCount','duplicateTabs','catchment','workbookTab','monthIdentitySource','yearCell','monthCell','tabMonth','populationAmbiguous','populationChangeCount']);
const privacyKeys=new Set(['status','patientIdentifierFindings','ambiguousLabelFindings','rawCellsIncluded','findings']);
const qualityKeys=new Set(['status','months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount']);
const sectionHeadings=new Set([
  'I. Laboratory','4. Urine','6. Blood','VIII. Blood Supply',
  'the four block headings (I. Laboratory · 4. Urine · 6. Blood · VIII. Blood Supply) on one row',
  'the results heading “Exams · Positive · Negative”',
  'tab name with month and year','5. Year','6. Month'
]);
const exactKeys=(value,allowed)=>object(value)&&Object.keys(value).every(k=>allowed.has(k));
function validMetricMap(value,{blood=false}={}){
  if(!safeKeys(value))return false;
  return Object.entries(value).every(([id,row])=>{
    if(blood?!groups.has(id):!metricId.test(id))return false;
    if(!safeKeys(row))return false;
    return Object.entries(row).every(([field,n])=>fieldName.test(field)&&number(n));
  });
}
function validReview(item){
  if(!object(item)||typeof item.kind!=='string')return false;
  if(item.kind==='source-conflict'){
    const allowed=new Set(['kind','group','id','field','originalValue','incomingValue']);
    const validId=item.group==='blood'?groups.has(item.id):metricId.test(item.id||'');
    return Object.keys(item).every(k=>allowed.has(k))&&['values','blood'].includes(item.group)&&validId&&fieldName.test(item.field||'')&&number(item.originalValue)&&number(item.incomingValue);
  }
  if(item.kind==='population-conflict'){
    const allowed=new Set(['kind','originalValue','incomingValue','originalSourceCell','incomingSourceCell','originalTab','incomingTab']);
    const cell=value=>value===null||excelCell(value),tab=value=>value===null||safeTabName(value);
    return Object.keys(item).every(k=>allowed.has(k))&&number(item.originalValue)&&number(item.incomingValue)&&
      item.originalValue!==item.incomingValue&&cell(item.originalSourceCell)&&cell(item.incomingSourceCell)&&
      tab(item.originalTab)&&tab(item.incomingTab);
  }
  if(!['total-mismatch','source-warning'].includes(item.kind))return false;
  const allowed=new Set(['kind','lineId','pos','neg','sourceTotal','calculated','under5','over5','sourceRow']);
  if(!Object.keys(item).every(k=>allowed.has(k)))return false;
  if(item.lineId!==undefined&&item.lineId!==null&&!metricId.test(item.lineId))return false;
  return Object.entries(item).every(([k,v])=>k==='kind'||(k==='lineId'&&(v===null||typeof v==='string'))||number(v));
}
function validMonth(key,m){
  if(!monthKey.test(key)||!object(m)||m.month!==key||!exactKeys(m.meta,monthMetaKeys)||!validMetricMap(m.values)||!validMetricMap(m.blood,{blood:true}))return false;
  const meta=m.meta;
  if(meta.source!=='District monthly workbook'||meta.tab!=='month:'+key||!['ok','partial'].includes(meta.sourceStatus))return false;
  if(!number(meta.rowCount)||!number(meta.sourceWarningCount)||!number(meta.unmappedCount)||!number(meta.unclearCount))return false;
  if(meta.duplicateTabs!==undefined&&!number(meta.duplicateTabs))return false;
  if(meta.catchment!==undefined&&!number(meta.catchment))return false;
  if(m.population!==undefined&&((m.population.value===null&&meta.catchment!==undefined)||
      (m.population.value!==null&&meta.catchment!==m.population.value)))return false;
  if(meta.workbookTab!==undefined&&!safeTabName(meta.workbookTab))return false;
  if(meta.monthIdentitySource!==undefined&&!['identification','tab-name','manual'].includes(meta.monthIdentitySource))return false;
  if(meta.yearCell!==undefined&&meta.yearCell!==null&&!excelCell(meta.yearCell))return false;
  if(meta.monthCell!==undefined&&meta.monthCell!==null&&!excelCell(meta.monthCell))return false;
  if(meta.tabMonth!==undefined&&meta.tabMonth!==null&&!monthKey.test(meta.tabMonth))return false;
  if(meta.populationAmbiguous!==undefined&&meta.populationAmbiguous!==true)return false;
  if(meta.populationChangeCount!==undefined&&!number(meta.populationChangeCount))return false;
  if(m.population!==undefined&&!validPopulation(m.population,key))return false;
  const populationConflict=Array.isArray(m.sourceReview)&&m.sourceReview.some(item=>item&&item.kind==='population-conflict');
  const needsReview=meta.sourceWarningCount>0||meta.unmappedCount>0||meta.unclearCount>0||(meta.duplicateTabs||0)>0||meta.populationAmbiguous===true||(meta.populationChangeCount||0)>0||populationConflict||meta.monthIdentitySource==='manual'||(meta.tabMonth&&meta.tabMonth!==key);
  if(meta.sourceStatus!==(needsReview?'partial':'ok'))return false;
  if(!Array.isArray(m.sourceReview)||!m.sourceReview.every(validReview))return false;
  return Object.keys(m).every(k=>['month','meta','values','blood','sourceReview','population'].includes(k));
}
function validIssue(i){
  if(!object(i)||!tabRef.test(i.tab||'')||!issueKinds.has(i.kind)||i.message!==ISSUE_MESSAGES[i.kind])return false;
  const common=new Set(['tab','kind','message','monthKey','missing']);
  const schemas={
    'month-disagreement':['tabName','tabMonth','reportMonth','yearCell','monthCell'],
    'population-change':['tabName','sourceCell','previousMonth','previousTab','previousCell','previousValue','value','sameYear','outsideJanuary'],
    'population-ambiguous':['tabName','sourceCell']
  };
  const allowed=new Set([...common,...(schemas[i.kind]||[])]);
  if(Object.keys(i).some(k=>!allowed.has(k)))return false;
  if(i.monthKey!==undefined&&!monthKey.test(i.monthKey))return false;
  if(i.missing!==undefined&&(!Array.isArray(i.missing)||!i.missing.every(x=>sectionHeadings.has(x))))return false;
  if(i.kind==='month-disagreement')return monthKey.test(i.tabMonth||'')&&i.reportMonth===i.monthKey&&i.tabMonth!==i.reportMonth&&safeTabName(i.tabName)&&
    (i.yearCell===null||excelCell(i.yearCell))&&(i.monthCell===null||excelCell(i.monthCell));
  if(i.kind==='population-change')return safeTabName(i.tabName)&&(i.sourceCell===null||excelCell(i.sourceCell))&&monthKey.test(i.previousMonth||'')&&
    (i.previousTab===null||safeTabName(i.previousTab))&&(i.previousCell===null||excelCell(i.previousCell))&&number(i.previousValue)&&number(i.value)&&
    typeof i.sameYear==='boolean'&&typeof i.outsideJanuary==='boolean';
  if(i.kind==='population-ambiguous')return safeTabName(i.tabName)&&(i.sourceCell===null||excelCell(i.sourceCell));
  return true;
}
function validFinding(f){
  if(!object(f)||!['patient-identifier-label','ambiguous-identifier-label'].includes(f.kind))return false;
  const keys=Object.keys(f);if(!keys.every(k=>['sheetIndex','row','column','kind'].includes(k)))return false;
  if(!number(f.sheetIndex)||f.sheetIndex===0||!number(f.row))return false;
  return f.column==='sheet-name'||/^[A-Z]{1,3}$/.test(f.column);
}
function validPrivacy(p){
  if(!exactKeys(p,privacyKeys)||!['blocked','review-required','screened','approved'].includes(p.status)||
      !number(p.patientIdentifierFindings)||!number(p.ambiguousLabelFindings)||p.rawCellsIncluded!==false||
      !Array.isArray(p.findings)||!p.findings.every(validFinding))return false;
  const patient=p.findings.filter(f=>f.kind==='patient-identifier-label').length;
  const ambiguous=p.findings.filter(f=>f.kind==='ambiguous-identifier-label').length;
  if(patient!==p.patientIdentifierFindings||ambiguous!==p.ambiguousLabelFindings)return false;
  if(p.status==='blocked')return patient>0;
  if(p.status==='review-required')return patient===0&&ambiguous>0;
  if(p.status==='screened')return patient===0&&ambiguous===0;
  return patient===0;
}
function validQuality(q){
  return exactKeys(q,qualityKeys)&&['complete','review-required','approved'].includes(q.status)&&
    ['months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount'].every(k=>number(q[k]));
}
function validSnapshot(s){
  if(!object(s)||Object.keys(s).some(k=>!topKeys.has(k))||s.schemaVersion!==SCHEMA_VERSION||!safeKeys(s.months)||!Object.keys(s.months).length)return false;
  if(!Object.entries(s.months).every(([key,m])=>validMonth(key,m)))return false;
  if(!Array.isArray(s.tabs)||!s.tabs.every(t=>typeof t==='string'&&tabRef.test(t)))return false;
  if(!Array.isArray(s.issues)||!s.issues.every(validIssue)||!validPrivacy(s.privacy)||!validQuality(s.quality))return false;
  if(typeof s.fetchedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(s.fetchedAt))return false;
  return true;
}
function addDistinct(list,items){
  const seen=new Set(list.map(x=>JSON.stringify(x)));
  for(const item of items||[]){const key=JSON.stringify(item);if(!seen.has(key)){list.push(copy(item));seen.add(key);}}
}
function mergeSnapshots(previous,incoming){
  if(!validSnapshot(previous)||!validSnapshot(incoming))throw new Error('Invalid aggregate-only report snapshot');
  const out=copy(previous);
  for(const [key,next] of Object.entries(incoming.months)){
    if(!out.months[key]){out.months[key]=copy(next);continue;}
    const original=out.months[key];
    original.sourceReview=Array.isArray(original.sourceReview)?original.sourceReview:[];
    addDistinct(original.sourceReview,next.sourceReview);
    for(const group of ['values','blood'])for(const [id,fields] of Object.entries(next[group])){
      original[group][id]=original[group][id]||{};
      for(const [field,value] of Object.entries(fields)){
        if(!number(value))continue;
        const prior=original[group][id][field];
        if(prior===undefined)original[group][id][field]=value;
        else if(prior!==value)addDistinct(original.sourceReview,[{kind:'source-conflict',group,id,field,originalValue:prior,incomingValue:value}]);
      }
    }
    /* A new snapshot carries an explicit stated/carried/missing population record.
       Respect that record, including a blank source cell; only retain legacy population
       metadata when merging an older v2 snapshot that has no population object. */
    const priorCatchment=original.meta.catchment,priorPopulation=original.population;
    const priorValue=priorPopulation?(priorPopulation.status==='missing'?null:priorPopulation.value):number(priorCatchment)?priorCatchment:null;
    const priorCell=priorPopulation?priorPopulation.sourceCell:null;
    const priorTab=priorPopulation?priorPopulation.tab:original.meta.workbookTab||null;
    original.meta=copy(next.meta);
    if(next.population!==undefined){
      const incomingPopulation=next.population;
      if(priorValue!==null&&incomingPopulation.value!==null&&priorValue!==incomingPopulation.value){
        addDistinct(original.sourceReview,[{kind:'population-conflict',originalValue:priorValue,incomingValue:incomingPopulation.value,
          originalSourceCell:priorCell,incomingSourceCell:incomingPopulation.sourceCell,
          originalTab:priorTab,incomingTab:incomingPopulation.tab}]);
      }
      original.population=copy(incomingPopulation);
      if(incomingPopulation.value===null)delete original.meta.catchment;
      else original.meta.catchment=incomingPopulation.value;
    }else{
      if(priorPopulation!==undefined){
        original.population=copy(priorPopulation);
        if(priorPopulation.value===null)delete original.meta.catchment;
        else original.meta.catchment=priorPopulation.value;
      }else if(next.meta.catchment===undefined&&priorCatchment!==undefined)original.meta.catchment=priorCatchment;
    }
    if(original.sourceReview.some(item=>item&&item.kind==='population-conflict'))original.meta.sourceStatus='partial';
  }
  /* Read-level metadata describes the incoming workbook and therefore replaces the
     previous values. It contains only enumerated codes, counts and safe coordinates. */
  out.fetchedAt=incoming.fetchedAt;out.tabs=copy(incoming.tabs);out.issues=copy(incoming.issues);
  out.privacy=copy(incoming.privacy);out.quality=copy(incoming.quality);
  out.quality.months=Object.keys(out.months).length;
  out.quality.partialMonths=Object.values(out.months).filter(month=>month.meta.sourceStatus==='partial').length;
  out.quality.issueCount=out.issues.length;
  if(out.quality.status==='complete'&&(out.quality.partialMonths||out.quality.issueCount))out.quality.status='review-required';
  return out;
}
module.exports={mergeSnapshots,validSnapshot,SCHEMA_VERSION};
