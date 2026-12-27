'use strict';

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safeObject=o=>o&&typeof o==='object'&&!Array.isArray(o)?o:{};
const forbidden=new Set(['__proto__','prototype','constructor']);
const SCHEMA_VERSION=2;
const MAX_COUNT=1_000_000_000;
const SAFE_ID=/^(?:[a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$/i;
const SAFE_FIELD=/^(?:pos|neg|a0|a1|a2|total|open|req|recv|used|expired|returned)$/;
const BLOOD_GROUPS=new Set(['A-','A+','AB-','AB+','B-','B+','O-','O+']);

const colName=index=>{let n=index+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
const cellText=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
const monthTabRef=key=>'month:'+key;
const sheetTabRef=index=>'sheet-'+String(index+1).padStart(2,'0');

/* These are hard stops: they indicate that the workbook may contain patient-level
   identifiers. The scan returns coordinates only, never the text that triggered it. */
const PATIENT_COLUMN_PATTERNS=[
  /\bpatient\s*(?:name|id|number|no|identifier|file|record)\b/i,
  /\bname\s*of\s*(?:the\s*)?(?:patient|client|subject)\b/i,
  /\b(?:client|subject)\s*(?:name|id|number|no|identifier)\b/i,
  /\b(?:sample|specimen)\s*(?:name|id|number|no|identifier|patient)\b/i,
  /\b(?:medical|health|hospital)\s*record\s*(?:name|id|number|no|identifier)\b/i,
  /\b(?:mrn|medical\s*record\s*(?:number|no)|national\s*(?:id|identity|identification\s*number)|nid)\b/i,
  /\b(?:patient|client|subject)\s*(?:dob|date\s*of\s*birth|birth\s*date|phone|telephone|mobile)\b/i,
  /\b(?:dob|date\s*of\s*birth)\b/i
];
/* Generic tokens such as “Name” and “Sample” are not proof of a patient field, but
   they require a human to review the context before this workbook can be published. */
const AMBIGUOUS_LABEL_PATTERN=/\b(?:name|id|sample|specimen|patient|client|subject|mrn|dob|phone|telephone|mobile)\b/i;
function scanWithPattern(sheets,pattern,kind){
  const hits=[],seen=new Set();
  for(let sheetIndex=0;sheetIndex<(Array.isArray(sheets)?sheets.length:0);sheetIndex++){
    const sheet=sheets[sheetIndex];
    const add=(row,column)=>{
      const key=[sheetIndex,row,column,kind].join('|');
      if(seen.has(key))return;
      seen.add(key);hits.push({sheetIndex:sheetIndex+1,row,column,kind});
    };
    if(pattern.test(String(sheet&&sheet.name||'')))add(0,'sheet-name');
    const rows=Array.isArray(sheet&&sheet.rows)?sheet.rows:[];
    for(let r=0;r<rows.length;r++){
      const row=rows[r];if(!Array.isArray(row))continue;
      for(let c=0;c<row.length;c++){
        const text=cellText(row[c]);if(text&&pattern.test(text))add(r+1,colName(c));
      }
    }
  }
  return hits;
}
function scanPatientIdentifierColumns(sheets){
  const all=[];
  for(const pattern of PATIENT_COLUMN_PATTERNS)all.push(...scanWithPattern(sheets,pattern,'patient-identifier-label'));
  const seen=new Set();return all.filter(hit=>{const k=[hit.sheetIndex,hit.row,hit.column].join('|');if(seen.has(k))return false;seen.add(k);return true;});
}
function scanAmbiguousIdentifierLabels(sheets){
  return scanWithPattern(sheets,AMBIGUOUS_LABEL_PATTERN,'ambiguous-identifier-label');
}
function nonemptyRows(rows){
  return (Array.isArray(rows)?rows:[]).filter(row=>Array.isArray(row)&&row.some(v=>v!==null&&v!==undefined&&String(v).trim()!=='')).length;
}
function safeCount(value){
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=MAX_COUNT?value:null;
}
function cleanMetricMap(value,{blood=false}={}){
  const out={};
  for(const [id,row] of Object.entries(safeObject(value))){
    if(forbidden.has(id)||!SAFE_ID.test(id)||(blood&&!BLOOD_GROUPS.has(id)))continue;
    const clean={};
    for(const [field,v] of Object.entries(safeObject(row))){
      if(forbidden.has(field)||!SAFE_FIELD.test(field))continue;
      const number=safeCount(v);
      if(number!==null)clean[field]=number;
    }
    if(Object.keys(clean).length)out[id]=clean;
  }
  return out;
}
function safeWarning(warning){
  const out={kind:warning&&warning.kind==='total-mismatch'?'total-mismatch':'source-warning'};
  if(warning&&typeof warning.lineId==='string'&&SAFE_ID.test(warning.lineId))out.lineId=warning.lineId;
  for(const field of ['pos','neg','sourceTotal','calculated','under5','over5']){
    const value=safeCount(warning&&warning[field]);if(value!==null)out[field]=value;
  }
  const row=safeCount(warning&&warning.sourceRow);if(row!==null)out.sourceRow=row;
  return out;
}
function cleanPayload(key,result){
  return {
    month:key,
    values:cleanMetricMap(result&&result.values),
    blood:cleanMetricMap(result&&result.blood,{blood:true})
  };
}
const ISSUE_MESSAGES=Object.freeze({
  'unreadable-tab':'The workbook tab could not be read.',
  'empty-tab':'The workbook tab contains no readable rows.',
  'unrecognized-tab':'No report month could be resolved; the tab was skipped.',
  'missing-schema':'Required monthly report headings are missing.',
  'duplicate-tab':'A duplicate workbook tab was skipped.',
  'duplicate-month':'More than one tab resolves to this month; review required.',
  'mapping-failed':'The monthly report could not be mapped.',
  'no-mapped-values':'The monthly report has no mapped aggregate values.',
  'month-disagreement':'The report identification month disagrees with the tab name; the identification block was used.',
  'population-change':'The population changed outside January or within the same calendar year; verify the workbook cells.',
  'population-ambiguous':'More than one catchment-population cell has conflicting figures; review the source tab.'
});
function issue(tab,kind,extra){
  return Object.assign({tab,kind,message:ISSUE_MESSAGES[kind]||'The workbook tab needs review.'},extra||{});
}
function safeSchemaItems(items){
  const allowed=new Set([
    'I. Laboratory','4. Urine','6. Blood','VIII. Blood Supply',
    'the four block headings (I. Laboratory · 4. Urine · 6. Blood · VIII. Blood Supply) on one row',
    'the results heading “Exams · Positive · Negative”',
    'tab name with month and year','5. Year','6. Month'
  ]);
  return (Array.isArray(items)?items:[]).filter(x=>allowed.has(x));
}

/* Build the v2 aggregate-only source contract. Raw cells, formulas, sign-off names,
   unmatched labels and free text never enter the snapshot. The publisher separately
   requires an explicit source-review approval, even when these automated scans pass. */
function buildSnapshot(sheets,reader,options){
  if(!Array.isArray(sheets)||!sheets.length)throw Error('No workbook sheets');
  if(!reader||typeof reader.monthFromName!=='function'||typeof reader.matchSheet!=='function')throw Error('Report reader is incomplete');
  const opts=options||{},fetchedAt=opts.fetchedAt||new Date().toISOString();
  const patientFindings=scanPatientIdentifierColumns(sheets);
  const ambiguousFindings=scanAmbiguousIdentifierLabels(sheets);
  const months={},issues=[],tabs=[];
  let warningCount=0,unmappedCount=0,unclearCount=0;
  for(let sheetIndex=0;sheetIndex<sheets.length;sheetIndex++){
    const sheet=sheets[sheetIndex],tabName=String(sheet&&sheet.name||''),name=tabName.trim();
    const defaultRef=sheetTabRef(sheetIndex);
    if(!name||!Array.isArray(sheet.rows)){
      tabs.push(defaultRef);issues.push(issue(defaultRef,'unreadable-tab'));continue;
    }
    const identity=reader.monthIdentity?reader.monthIdentity(tabName,sheet.rows):null;
    const reportMonth=identity&&identity.reportMonth||reader.monthFromRows&&reader.monthFromRows(sheet.rows)||'';
    if(name.toLowerCase()==='data'&&!reportMonth){tabs.push(defaultRef);continue;}
    const tabMonth=identity&&identity.tabMonth||reader.monthFromName(name)||'';
    const rawKey=reportMonth||identity&&identity.month||tabMonth||'';
    const key=/^\d{4}-(0[1-9]|1[0-2])$/.test(rawKey)?rawKey:'';
    const tabRef=key?monthTabRef(key):defaultRef;
    tabs.push(tabRef);
    const rowCount=nonemptyRows(sheet.rows);
    if(!rowCount){issues.push(issue(tabRef,'empty-tab',key?{monthKey:key}:{}));continue;}
    if(!key){issues.push(issue(tabRef,'unrecognized-tab',{missing:['tab name with month and year','5. Year','6. Month']}));continue;}
    if(reportMonth&&tabMonth&&reportMonth!==tabMonth){
      issues.push(issue(tabRef,'month-disagreement',{monthKey:key,tabName,tabMonth,reportMonth,
        yearCell:identity&&identity.yearCell||null,monthCell:identity&&identity.monthCell||null}));
    }
    const schema=reader.districtSchema?reader.districtSchema(sheet.rows):{ok:true,missing:[]};
    if(schema&&schema.empty){issues.push(issue(tabRef,'empty-tab',{monthKey:key}));continue;}
    if(schema&&!schema.ok){
      issues.push(issue(tabRef,'missing-schema',{monthKey:key,missing:safeSchemaItems(schema.missing)}));continue;
    }
    if(own(months,key)){
      months[key].meta.sourceStatus='partial';
      months[key].meta.duplicateTabs=(months[key].meta.duplicateTabs||0)+1;
      issues.push(issue(tabRef,'duplicate-month',{monthKey:key}));continue;
    }
    let result;
    try{result=reader.matchSheet(sheet.rows);}catch(_){result=null;}
    if(!result||!result.values||!result.blood){issues.push(issue(tabRef,'mapping-failed',{monthKey:key}));continue;}
    const payload=cleanPayload(key,result);
    if(!Object.keys(payload.values).length&&!Object.keys(payload.blood).length){issues.push(issue(tabRef,'no-mapped-values',{monthKey:key}));continue;}
    const originalWarnings=Array.isArray(result.sourceWarnings)?result.sourceWarnings:[];
    const warnings=originalWarnings.map(safeWarning);
    const unmatchedCount=Array.isArray(result.unmatched)?result.unmatched.length:0;
    const monthUnclearCount=safeCount(result.unclear)||0;
    const populationCell=result.population&&typeof result.population==='object'?result.population:{value:result.catchment,sourceCell:null};
    const populationValue=safeCount(populationCell.value);
    const populationTab=tabName;
    if(result.population&&result.population.ambiguous)
      issues.push(issue(tabRef,'population-ambiguous',{monthKey:key,tabName,sourceCell:populationCell.sourceCell||null}));
    warningCount+=originalWarnings.length;unmappedCount+=unmatchedCount;unclearCount+=monthUnclearCount;
    const identityMismatch=!!(reportMonth&&tabMonth&&reportMonth!==tabMonth);
    const populationAmbiguous=!!(result.population&&result.population.ambiguous);
    const partial=originalWarnings.length>0||unmatchedCount>0||monthUnclearCount>0||identityMismatch||populationAmbiguous;
    months[key]={
      month:key,
      meta:{
        source:'District monthly workbook',
        tab:tabRef,
        workbookTab:tabName,
        monthIdentitySource:reportMonth?'identification':'tab-name',
        yearCell:identity&&identity.yearCell||null,
        monthCell:identity&&identity.monthCell||null,
        tabMonth:tabMonth||null,
        ...(result.population&&result.population.ambiguous?{populationAmbiguous:true}:{}),
        sourceStatus:partial?'partial':'ok',
        rowCount,
        sourceWarningCount:originalWarnings.length,
        unmappedCount:unmatchedCount,
        unclearCount:monthUnclearCount,
        ...(populationValue===null?{}:{catchment:populationValue})
      },
      population:{value:populationValue,sourceCell:populationCell.sourceCell||null,tab:populationTab,
        status:populationValue===null?'missing':'stated'},
      values:payload.values,
      blood:payload.blood,
      sourceReview:warnings
    };
  }
  const ordered={};Object.keys(months).sort().forEach(key=>{ordered[key]=months[key];});
  /* Carry within a calendar year. January is special: if its own adjacent cell is
     missing or unreadable, look ahead to the first unambiguous February–December
     figure for that year. Keep the actual source sheet/month, and never borrow the
     prior December's denominator. */
  const monthKeys=Object.keys(ordered);
  let lastStated=null;
  monthKeys.forEach((key,index)=>{
    const month=ordered[key],population=month.population,year=key.slice(0,4);
    if(lastStated&&lastStated.month.slice(0,4)!==year)lastStated=null;
    if(population.value!==null){
      population.status='stated';
      lastStated={value:population.value,sourceCell:population.sourceCell,tab:population.tab,month:key};
      return;
    }
    let januarySource=null;
    if(key.slice(5,7)==='01'){
      januarySource=monthKeys.slice(index+1).find(candidateKey=>{
        const candidate=ordered[candidateKey],candidateMonth=candidateKey.slice(5,7);
        return candidateKey.slice(0,4)===year&&candidateMonth>='02'&&candidateMonth<='12'
          &&candidate.population.value!==null&&!candidate.meta.populationAmbiguous;
      })||null;
    }
    if(januarySource){
      const source=ordered[januarySource].population;
      month.population={value:source.value,sourceCell:source.sourceCell,tab:source.tab,status:'carried',sourceMonth:januarySource};
      month.meta.catchment=source.value;
    }else if(lastStated&&lastStated.month.slice(0,4)===year&&!month.meta.populationAmbiguous){
      month.population={value:lastStated.value,sourceCell:lastStated.sourceCell,tab:lastStated.tab,
        status:'carried',sourceMonth:lastStated.month};
      month.meta.catchment=lastStated.value;
    }else{
      population.value=null;population.status='missing';
      delete month.meta.catchment;
    }
  });
  const monthBefore=key=>{const y=+key.slice(0,4),m=+key.slice(5,7),d=new Date(Date.UTC(y,m-2,1));return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');};
  Object.keys(ordered).forEach(key=>{
    const month=ordered[key],previousKey=monthBefore(key),previous=ordered[previousKey];
    if(!previous||month.population.value===null||previous.population.value===null||month.population.value===previous.population.value)return;
    const sameYear=key.slice(0,4)===previousKey.slice(0,4),outsideJanuary=key.slice(5,7)!=='01';
    if(!sameYear&&!outsideJanuary)return;
    month.meta.populationChangeCount=(month.meta.populationChangeCount||0)+1;
    month.meta.sourceStatus='partial';
    issues.push(issue('month:'+key,'population-change',{monthKey:key,tabName:month.meta.workbookTab,
      sourceCell:month.population.sourceCell||null,previousMonth:previousKey,
      previousTab:previous.population.tab||null,previousCell:previous.population.sourceCell||null,
      previousValue:previous.population.value,value:month.population.value,
      sameYear,outsideJanuary}));
  });
  const partialMonths=Object.values(ordered).filter(m=>m.meta.sourceStatus!=='ok').length;
  const privacyStatus=patientFindings.length?'blocked':ambiguousFindings.length?'review-required':'screened';
  const qualityStatus=partialMonths||issues.length?'review-required':'complete';
  const privacy={
    status:privacyStatus,
    patientIdentifierFindings:patientFindings.length,
    ambiguousLabelFindings:ambiguousFindings.length,
    rawCellsIncluded:false,
    findings:patientFindings.concat(ambiguousFindings)
  };
  const quality={
    status:qualityStatus,
    months:Object.keys(ordered).length,
    partialMonths,
    issueCount:issues.length,
    warningCount,
    unmappedCount,
    unclearCount
  };
  if(!Object.keys(ordered).length)throw Error('No readable monthly report tabs');
  return {schemaVersion:SCHEMA_VERSION,months:ordered,issues,tabs,fetchedAt,privacy,quality};
}
module.exports={buildSnapshot,scanPatientIdentifierColumns,scanAmbiguousIdentifierLabels,cleanPayload,SCHEMA_VERSION,ISSUE_MESSAGES};
