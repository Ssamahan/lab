'use strict';

const {downloadWorkbook,parseWorkbook}=require('./report-reader.cjs');
const {validSnapshot}=require('./report-source-merge.cjs');
const {makeFeedTransport}=require('./report-feed-transport.cjs');

function candidateFromSnapshot(snapshot,existingMonths){
  if(!validSnapshot(snapshot))throw Error('Invalid aggregate-only source snapshot');
  if(snapshot.privacy.status==='blocked'||snapshot.privacy.patientIdentifierFindings>0)
    throw Error('Privacy gate blocked; no candidate was staged');
  const existing=new Set(existingMonths||[]),keys=Object.keys(snapshot.months).filter(key=>!existing.has(key)).sort();
  if(!keys.length)return null;
  const months={};
  for(const key of keys){
    const month=JSON.parse(JSON.stringify(snapshot.months[key]));
    /* The source tab title is not needed by the official feed. Replace it with the
       month reference so a workbook title or tab label cannot escape the workbook. */
    if(month.meta)delete month.meta.workbookTab;
    if(month.population&&typeof month.population==='object')month.population.tab='month:'+key;
    months[key]=month;
  }
  const candidatePartialMonths=keys.filter(key=>months[key].meta.sourceStatus!=='ok').length;
  const ambiguousLabelFindings=snapshot.privacy.ambiguousLabelFindings;
  const privacy={status:ambiguousLabelFindings?'review-required':'screened',patientIdentifierFindings:0,
    ambiguousLabelFindings,rawCellsIncluded:false};
  /* Preserve whole-workbook quality counts. Unknown/unreadable tabs and warnings on
     older official months still keep the new candidate in human review; filtering the
     numeric data must not make a source-wide issue disappear. */
  const quality={status:snapshot.quality.status==='review-required'||candidatePartialMonths||ambiguousLabelFindings
      ?'review-required':'complete',
    months:snapshot.quality.months,partialMonths:snapshot.quality.partialMonths,
    issueCount:snapshot.quality.issueCount,warningCount:snapshot.quality.warningCount,
    unmappedCount:snapshot.quality.unmappedCount,unclearCount:snapshot.quality.unclearCount};
  return {fetchedAt:snapshot.fetchedAt,months,privacy,quality};
}

async function run({fetch,env,log=()=>{},loadSnapshot}={}){
  env=env||process.env;
  if(!env.REPORT_DRIVE_SERVICE_ACCOUNT)throw Error('Private Drive credentials not configured');
  if(!env.REPORT_FEED_IMPORT_SECRET)throw Error('Monthly report feed credential not configured');
  const snapshot=loadSnapshot?await loadSnapshot():await parseWorkbook(
    await downloadWorkbook(fetch,env.REPORT_DRIVE_SERVICE_ACCOUNT),{fetchedAt:new Date().toISOString()});
  if(!validSnapshot(snapshot))throw Error('Invalid aggregate-only source snapshot');
  if(snapshot.privacy.status==='blocked'||snapshot.privacy.patientIdentifierFindings>0)
    throw Error('Privacy gate blocked; no candidate was staged');

  const transport=makeFeedTransport({fetch,secret:env.REPORT_FEED_IMPORT_SECRET});
  const existingMonths=await transport.existingMonths();
  const candidate=candidateFromSnapshot(snapshot,existingMonths);
  if(!candidate){
    const result={status:'no-new-months',months:0,partialMonths:0,issues:0};
    log('Monthly workbook check: no new report months; official rows unchanged.');
    return result;
  }
  const summary={months:Object.keys(candidate.months).length,partialMonths:candidate.quality.partialMonths,
    issues:candidate.quality.issueCount,warningCount:candidate.quality.warningCount,
    unmappedCount:candidate.quality.unmappedCount,unclearCount:candidate.quality.unclearCount};
  if(env.REPORT_DRY_RUN==='true'){
    const result=Object.assign({status:'would-stage'},summary);
    log('Monthly workbook check: '+summary.months+' new month(s) found; dry run, no candidate staged.');
    return result;
  }
  if(env.REPORT_WORKBOOK_SOURCE_APPROVED!=='true')
    throw Error('Authoritative workbook approval is required before staging any production candidate');
  const staged=await transport.stage(candidate);
  if(!staged||!['staged','already-staged','no-new-months'].includes(staged.status))
    throw Error('Monthly report candidate was not staged');
  const result=Object.assign({status:staged.status,monthKeys:Array.isArray(staged.monthKeys)?staged.monthKeys:[]},summary);
  /* Logs contain counts and month keys only; never workbook values, labels, formulas,
     issue text, raw rows, credentials, or candidate JSON. */
  log('Monthly workbook sync: '+staged.status+' · '+summary.months+' candidate month(s) · '
    +summary.partialMonths+' partial · '+summary.issues+' source issue(s).');
  process.stdout.write('::notice title=Monthly workbook sync::'+staged.status+' · '
    +summary.months+' candidate month(s) · '+summary.partialMonths+' partial.\n');
  return result;
}

if(require.main===module)run({fetch:globalThis.fetch,env:process.env,log:console.log}).catch(()=>{
  console.error('Monthly workbook sync failed; no workbook contents or credentials are logged.');
  process.exitCode=1;
});

module.exports={run,candidateFromSnapshot};
