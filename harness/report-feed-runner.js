'use strict';
const assert=require('node:assert/strict');
const {validSnapshot}=require('../scripts/report-source-merge.cjs');
const {cleanPayload}=require('../scripts/report-source-build.cjs');
const {candidateFromSnapshot,run}=require('../scripts/report-feed-runner.cjs');
const {makeFeedTransport,ENDPOINT}=require('../scripts/report-feed-transport.cjs');

function month(key,{partial=false,tab='New tab'}={}){
 const meta={source:'District monthly workbook',tab:'month:'+key,workbookTab:tab,monthIdentitySource:'identification',
  tabMonth:key,yearCell:'B10',monthCell:'B11',sourceStatus:partial?'partial':'ok',rowCount:50,
  sourceWarningCount:partial?1:0,unmappedCount:0,unclearCount:0,catchment:1200,
  ...(partial?{populationAmbiguous:true}: {})};
 return {month:key,meta,values:{m1:{pos:4,neg:22}},blood:{'O+':{used:2}},
  sourceReview:partial?[{kind:'source-warning',lineId:'m1',sourceRow:42,sourceTotal:30,calculated:26}]:[],
  population:{value:1200,sourceCell:'B14',tab,status:'stated'}};
}
function snapshot({patientFindings=0,ambiguous=0}={}){
 const months={'2026-11':month('2026-11',{tab:'Nov 26'}),'2026-12':month('2026-12',{partial:true,tab:'Dec 26'})};
 const issues=[{tab:'month:2026-12',kind:'population-ambiguous',message:'More than one catchment-population cell has conflicting figures; review the source tab.',
  monthKey:'2026-12',tabName:'Dec 26',sourceCell:'B14'},
  {tab:'sheet-03',kind:'unrecognized-tab',message:'No report month could be resolved; the tab was skipped.',missing:['tab name with month and year']}];
 const findings=[...Array.from({length:patientFindings},(_,i)=>({sheetIndex:1,row:i+1,column:'A',kind:'patient-identifier-label'})),
  ...Array.from({length:ambiguous},(_,i)=>({sheetIndex:2,row:i+1,column:'A',kind:'ambiguous-identifier-label'}))];
 return {schemaVersion:2,months,issues,tabs:['month:2026-11','month:2026-12','sheet-03'],fetchedAt:'2026-12-31T02:17:00.000Z',
  privacy:{status:patientFindings?'blocked':ambiguous?'review-required':'screened',patientIdentifierFindings:patientFindings,
   ambiguousLabelFindings:ambiguous,rawCellsIncluded:false,findings},
  quality:{status:'review-required',months:2,partialMonths:1,issueCount:2,warningCount:1,unmappedCount:0,unclearCount:0}};
}
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
(async()=>{
 const {validateFeedCandidate,feedCandidateHash,feedMonthHash}=await import('../supabase/functions/lab-auth/report-feed.mjs');
 const source=snapshot({ambiguous:2});
 const normalized=cleanPayload('2026-12',{values:{x64:{total:42}},blood:{
  'A+':{open:10,req:4,recv:3,used:5,expired:1,returned:0},
  'AB-':{recv:2,used:1},A0:{used:99}
 }});
 assert.deepEqual(normalized.blood,{
  'A+':{open:10,req:4,recv:3,used:5,expired:1,returned:0},'AB-':{recv:2,used:1}
 },'aggregate sanitization preserves valid blood-group ids with +/- while rejecting invalid groups');
 assert.equal(validSnapshot(source),true,'fixture follows the aggregate-only source contract');
 const candidate=candidateFromSnapshot(source,['2026-11']);
 assert.deepEqual(Object.keys(candidate.months),['2026-12'],'only a month absent from the official feed is staged');
 assert.equal(candidate.months['2026-12'].meta.workbookTab,undefined,'raw source tab names are removed before staging');
 assert.equal(candidate.months['2026-12'].population.tab,'month:2026-12','population provenance uses a safe month reference');
 assert.equal(candidate.months['2026-12'].values.m1.pos,4,'the aggregate report numbers are retained for review');
 assert.equal(candidate.privacy.patientIdentifierFindings,0);
 assert.equal(candidate.privacy.ambiguousLabelFindings,2,'ambiguous privacy checks are visible to the Admin reviewer');
 assert.equal(candidate.quality.issueCount,2,'workbook-wide issues remain visible even when their tab is not an imported month');
 assert.equal(candidate.quality.status,'review-required');
 assert.equal(validateFeedCandidate(candidate),true,'the app validator accepts the aggregate-only candidate');
 assert.equal(validateFeedCandidate({...candidate,fetchedAt:'2026-02-30T02:17:00Z'}),false,'invalid calendar timestamps are rejected');
 assert.equal(validateFeedCandidate({...candidate,months:{...candidate.months,'2026-12':{...candidate.months['2026-12'],rawRows:[]}}}),false,
  'raw workbook rows cannot enter a candidate');
 const candidateHash=await feedCandidateHash(candidate);
 const dbTimestamp={...candidate,fetchedAt:candidate.fetchedAt.replace('.000Z','+00:00')};
 assert.equal(validateFeedCandidate(dbTimestamp),true,'PostgREST UTC timestamps remain valid after timestamptz round-trip');
 assert.equal(await feedCandidateHash(dbTimestamp),candidateHash,'fetch-time formatting does not change source identity');
 const monthHash=await feedMonthHash('2026-12',candidate.months['2026-12']);
 assert.equal(await feedMonthHash('2026-12',candidate.months['2026-12']),monthHash,'per-month rejection identity is stable');
 assert.notEqual(await feedMonthHash('2026-12',{...candidate.months['2026-12'],values:{m1:{pos:5}}}),monthHash,
  'a changed month aggregate has a new rejection identity');
 assert.equal(candidateFromSnapshot(source,['2026-11','2026-12']),null,'a repeat does not stage existing official months');
 assert.equal(ENDPOINT,'https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/report-feed-stage');
 assert.throws(()=>makeFeedTransport({fetch:async()=>{},secret:'s'.repeat(40),endpoint:'https://attacker.example/import'}),/fixed app Edge Function/);

 const requests=[];let stagedBody=null;
 const fetch=async(url,options)=>{
  requests.push({url:String(url),options});
  if(options.method==='GET')return reply({existingMonths:['2026-11']});
  stagedBody=JSON.parse(options.body);
  return reply({status:'staged',candidateId:'11111111-1111-4111-8111-111111111111',sourceHash:'a'.repeat(64),monthKeys:['2026-12']});
 };
 const result=await run({fetch,env:{REPORT_DRIVE_SERVICE_ACCOUNT:'synthetic-service-account',REPORT_FEED_IMPORT_SECRET:'s'.repeat(40),
  REPORT_WORKBOOK_SOURCE_APPROVED:'true'},
  loadSnapshot:async()=>source,log:()=>{}});
 assert.equal(result.status,'staged');
 assert.deepEqual(result.monthKeys,['2026-12']);
 assert.equal(requests.length,2,'one read of official keys and one candidate staging call');
 assert.equal(requests[0].options.headers['x-report-feed-secret'],'s'.repeat(40));
 assert.equal(requests[0].options.headers.apikey,'sb_publishable_6OQVktnGsJo_RPpZfGtITQ_pt3NCdgJ');
 assert.equal(stagedBody.months['2026-11'],undefined,'older months are not sent to the app staging endpoint');
 assert.equal(stagedBody.months['2026-12'].meta.workbookTab,undefined);
 assert.equal(Object.hasOwn(stagedBody,'issues'),false,'issue text and sheet names do not leave the runner');
 assert.equal(JSON.stringify(stagedBody).includes('Dec 26'),false,'the source tab title is not sent');

 requests.length=0;stagedBody=null;
 const dry=await run({fetch,env:{REPORT_DRIVE_SERVICE_ACCOUNT:'synthetic-service-account',REPORT_FEED_IMPORT_SECRET:'s'.repeat(40),REPORT_DRY_RUN:'true'},
  loadSnapshot:async()=>source,log:()=>{}});
 assert.equal(dry.status,'would-stage');assert.equal(stagedBody,null,'a manual dry run cannot stage or publish');
 let stageCalls=0;
 await assert.rejects(()=>run({fetch:async(url,options)=>{
   if(options.method==='POST')stageCalls++;
   return options.method==='GET'?reply({existingMonths:['2026-11']}):reply({status:'staged'});
  },env:{REPORT_DRIVE_SERVICE_ACCOUNT:'synthetic-service-account',REPORT_FEED_IMPORT_SECRET:'s'.repeat(40)},
  loadSnapshot:async()=>source,log:()=>{}}),/Authoritative workbook approval/);
 assert.equal(stageCalls,0,'a missing authoritative-source approval gate blocks candidate staging');
 const noNew=await run({fetch:async()=>reply({existingMonths:['2026-11','2026-12']}),
  env:{REPORT_DRIVE_SERVICE_ACCOUNT:'synthetic-service-account',REPORT_FEED_IMPORT_SECRET:'s'.repeat(40)},
  loadSnapshot:async()=>source,log:()=>{}});
 assert.equal(noNew.status,'no-new-months');
 const blocked=snapshot({patientFindings:1});
 await assert.rejects(()=>run({fetch:async()=>{throw Error('should not contact feed');},
  env:{REPORT_DRIVE_SERVICE_ACCOUNT:'synthetic-service-account',REPORT_FEED_IMPORT_SECRET:'s'.repeat(40)},
  loadSnapshot:async()=>blocked,log:()=>{}}),/Privacy gate blocked/);
 console.log('report-feed-runner: missing-month staging, source-title redaction, dry-run, no-overwrite selection and privacy hard stop passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
