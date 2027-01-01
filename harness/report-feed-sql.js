'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const migration=fs.readFileSync(path.join(__dirname,'../supabase/report-feed-import.sql'),'utf8');
const hash=char=>char.repeat(64);
const stable=value=>Array.isArray(value)?'['+value.map(stable).join(',')+']':value&&typeof value==='object'
 ?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}':JSON.stringify(value);
const monthHash=(key,doc)=>createHash('sha256').update(stable({month:key,data:doc})).digest('hex');
function month(key,{partial=false,badMetric=false}={}){
 const warning=partial?[{kind:'source-warning',lineId:'m1',sourceRow:12,sourceTotal:30,calculated:26}]:[];
 const meta={source:'District monthly workbook',tab:'month:'+key,sourceStatus:partial?'partial':'ok',
  rowCount:48,sourceWarningCount:warning.length,unmappedCount:0,unclearCount:0,
  monthIdentitySource:'identification',yearCell:'B10',monthCell:'B11',tabMonth:key,catchment:1200,
  ...(partial?{populationAmbiguous:true}:{})};
 return {month:key,meta,values:{m1:badMetric?{pos:'4'}:{pos:4,neg:22}},blood:{'O+':{used:2}},
  sourceReview:warning,population:{value:1200,sourceCell:'B14',tab:'month:'+key,status:'stated'}};
}
function candidate(months,{patientFindings=0,ambiguous=0,issueCount=0}={}){
 const values=Object.values(months),partialMonths=values.filter(item=>item.meta.sourceStatus==='partial').length;
 const warningCount=values.reduce((n,item)=>n+item.meta.sourceWarningCount,0);
 const unmappedCount=values.reduce((n,item)=>n+item.meta.unmappedCount,0);
 const unclearCount=values.reduce((n,item)=>n+item.meta.unclearCount,0);
 return {fetchedAt:'2026-12-31T02:17:00.000Z',months,
  privacy:{status:patientFindings?'blocked':ambiguous?'review-required':'screened',
   patientIdentifierFindings:patientFindings,ambiguousLabelFindings:ambiguous,rawCellsIncluded:false},
  quality:{status:partialMonths||issueCount||ambiguous?'review-required':'complete',months:values.length,
   partialMonths,issueCount,warningCount,unmappedCount,unclearCount}};
}
async function fixture(){
 const db=new PGlite();
 await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create table public.lab_report_months (
   ym text primary key,
   data jsonb not null,
   updated_at timestamptz not null default now(),
   updated_by text
  );
  insert into public.lab_report_months(ym,data,updated_by)
   values('2026-11','{"month":"2026-11","values":{"original":{"total":99}}}'::jsonb,'preexisting');
 `);
 await db.exec(migration);
 await db.exec(migration);
 return db;
}
async function insertCandidate(db,id,sourceHash,doc){
 const monthHashes=Object.fromEntries(Object.entries(doc.months).map(([key,month])=>[key,monthHash(key,month)]));
 await db.query(`insert into public.lab_report_import_candidates
  (id,source_hash,fetched_at,months,month_hashes,quality,privacy,status,decisions)
  values($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,'pending','{}'::jsonb)`,[
   id,sourceHash,doc.fetchedAt,JSON.stringify(doc.months),JSON.stringify(monthHashes),
   JSON.stringify(doc.quality),JSON.stringify(doc.privacy)
  ]);
}
async function review(db,id,sourceHash,keys,decision='approve',reviewer='Kelvin SAMAHANI'){
 await db.exec('set role service_role');
 try{
  return (await db.query(`select public.lab_report_review_candidate($1::uuid,$2,$3::text[],$4,$5) as result`,[
   id,sourceHash,keys,decision,reviewer
  ])).rows[0].result;
 }finally{await db.exec('reset role');}
}
(async()=>{
 const db=await fixture();
 try{
  const functionChecks=(await db.query(`select
   has_function_privilege('anon','public.lab_report_review_candidate(uuid,text,text[],text,text)','EXECUTE') as anon_execute,
   has_function_privilege('authenticated','public.lab_report_review_candidate(uuid,text,text[],text,text)','EXECUTE') as authenticated_execute,
   has_function_privilege('service_role','public.lab_report_review_candidate(uuid,text,text[],text,text)','EXECUTE') as service_execute,
   to_regprocedure('public.lab_report_review_candidate(uuid,text[],text,text)') is null as old_overload`)).rows[0];
  assert.deepEqual(functionChecks,{anon_execute:false,authenticated_execute:false,service_execute:true,old_overload:true},
   'only the service-role RPC exists; Admin verification stays in the trusted BFF');
  const tableChecks=(await db.query(`select
   has_table_privilege('anon','public.lab_report_import_candidates','SELECT') as anon_select,
   has_table_privilege('authenticated','public.lab_report_import_candidates','INSERT') as authenticated_insert,
   has_table_privilege('service_role','public.lab_report_import_candidates','SELECT') as service_select,
   has_table_privilege('service_role','public.lab_report_import_candidates','INSERT') as service_insert,
   has_table_privilege('service_role','public.lab_report_import_candidates','UPDATE') as service_update,
   has_table_privilege('anon','public.lab_report_import_rejections','SELECT') as anon_rejection_select,
   has_table_privilege('service_role','public.lab_report_import_rejections','SELECT') as service_rejection_select,
   has_table_privilege('service_role','public.lab_report_import_rejections','INSERT') as service_rejection_insert`)).rows[0];
  assert.deepEqual(tableChecks,{anon_select:false,authenticated_insert:false,service_select:true,service_insert:true,service_update:false,
   anon_rejection_select:false,service_rejection_select:true,service_rejection_insert:false},
   'candidate and rejection records are private; only the RPC can write rejections');

  const twoMonths=candidate({'2026-11':month('2026-11'),'2026-12':month('2026-12',{partial:true})},{issueCount:1});
  assert.equal((await db.query(`select public.lab_report_feed_candidate_valid($1::jsonb,$2::jsonb,$3::jsonb) ok`,[
   JSON.stringify(twoMonths.months),JSON.stringify(twoMonths.privacy),JSON.stringify(twoMonths.quality)
  ])).rows[0].ok,true,'SQL validation accepts safe aggregates and review-required metadata');
  const validMonthHashes=Object.fromEntries(Object.entries(twoMonths.months).map(([key,doc])=>[key,monthHash(key,doc)]));
  assert.equal((await db.query(`select public.lab_report_feed_month_hashes_valid($1::jsonb,$2::jsonb) ok`,[
   JSON.stringify(twoMonths.months),JSON.stringify(validMonthHashes)
  ])).rows[0].ok,true,'per-month rejection hashes are bound to exactly the included month keys');
  assert.equal((await db.query(`select public.lab_report_feed_month_hashes_valid($1::jsonb,$2::jsonb) ok`,[
   JSON.stringify(twoMonths.months),JSON.stringify({'2026-11':hash('f')})
  ])).rows[0].ok,false,'missing or malformed month-hash maps cannot be reviewed');
  await insertCandidate(db,'11111111-1111-4111-8111-111111111111',hash('a'),twoMonths);
  const approved=await review(db,'11111111-1111-4111-8111-111111111111',hash('a'),['2026-11','2026-12']);
  assert.deepEqual(approved.published_months,['2026-12'],'only the missing month is inserted');
  assert.deepEqual(approved.already_present_months,['2026-11'],'existing month is reported, not overwritten');
  const preserved=(await db.query("select data,updated_by from public.lab_report_months where ym='2026-11'")).rows[0];
  assert.deepEqual(preserved,{data:{month:'2026-11',values:{original:{total:99}}},updated_by:'preexisting'},
   'ON CONFLICT DO NOTHING preserves the original aggregate row and audit author');
  assert.deepEqual((await db.query("select data->>'month' as month,updated_by from public.lab_report_months where ym='2026-12'")).rows[0],
   {month:'2026-12',updated_by:'Reviewed workbook import by Kelvin SAMAHANI'},'the approved aggregate month is attributed to the verified Admin');
  const second=await review(db,'11111111-1111-4111-8111-111111111111',hash('a'),['2026-12']);
  assert.deepEqual(second.published_months,[],'a repeated review is a no-op');

  await assert.rejects(()=>review(db,'11111111-1111-4111-8111-111111111111',hash('b'),['2026-12']),e=>e.code==='40001',
   'a stale or mismatched candidate hash cannot be reviewed');
  await assert.rejects(()=>db.query(`update public.lab_report_import_candidates set months='{}'::jsonb where source_hash=$1`,[hash('a')]),
   e=>e.code==='55000','source candidate content cannot be rewritten after Admin review');

  const rejectedDoc=candidate({'2027-01':month('2027-01')});
  await insertCandidate(db,'22222222-2222-4222-8222-222222222222',hash('b'),rejectedDoc);
  const rejected=await review(db,'22222222-2222-4222-8222-222222222222',hash('b'),['2027-01'],'reject');
  assert.deepEqual(rejected.rejected_months,['2027-01']);
  assert.equal((await db.query("select count(*)::int n from public.lab_report_months where ym='2027-01'")).rows[0].n,0,
   'a rejected month never reaches the official feed');
  assert.equal((await db.query("select decisions->'2027-01'->>'decision' decision from public.lab_report_import_candidates where source_hash=$1",[hash('b')])).rows[0].decision,'rejected');
  assert.equal((await db.query("select count(*)::int n from public.lab_report_import_rejections where ym='2027-01' and month_hash=$1",
   [monthHash('2027-01',rejectedDoc.months['2027-01'])])).rows[0].n,1,'the exact rejected month hash is durably suppressed');
  const repeatedMonth=candidate({'2027-01':month('2027-01')},{issueCount:1});
  await insertCandidate(db,'66666666-6666-4666-8666-666666666666',hash('f'),repeatedMonth);
  const repeatApproval=await review(db,'66666666-6666-4666-8666-666666666666',hash('f'),['2027-01'],'approve');
  assert.deepEqual(repeatApproval.rejected_months,['2027-01'],'another candidate cannot approve the exact previously rejected month');
  assert.equal((await db.query("select count(*)::int n from public.lab_report_months where ym='2027-01'")).rows[0].n,0);
  const changedMonth=candidate({'2027-01':{...month('2027-01'),values:{m1:{pos:5,neg:22}}}});
  await insertCandidate(db,'77777777-7777-4777-8777-777777777777',hash('6'),changedMonth);
  const reconsidered=await review(db,'77777777-7777-4777-8777-777777777777',hash('6'),['2027-01'],'approve');
  assert.deepEqual(reconsidered.published_months,['2027-01'],'changed month content receives a new human-review decision');

  const privacyBad=candidate({'2027-02':month('2027-02')},{patientFindings:1});
  await insertCandidate(db,'33333333-3333-4333-8333-333333333333',hash('c'),privacyBad);
  await assert.rejects(()=>review(db,'33333333-3333-4333-8333-333333333333',hash('c'),['2027-02']),e=>e.code==='42501',
   'SQL-side privacy checks reject candidates carrying patient-identifier findings');
  const metricBad=candidate({'2027-03':month('2027-03',{badMetric:true})});
  await insertCandidate(db,'44444444-4444-4444-8444-444444444444',hash('d'),metricBad);
  await assert.rejects(()=>review(db,'44444444-4444-4444-8444-444444444444',hash('d'),['2027-03']),e=>e.code==='42501',
   'SQL-side validation rejects nonnumeric aggregate values');
  const rawCandidate=candidate({'2027-04':{...month('2027-04'),rawRows:[{patient:'synthetic'}]}});
  await insertCandidate(db,'55555555-5555-4555-8555-555555555555',hash('e'),rawCandidate);
  await assert.rejects(()=>review(db,'55555555-5555-4555-8555-555555555555',hash('e'),['2027-04']),e=>e.code==='42501',
   'SQL-side month allowlisting rejects raw workbook/patient fields');
  console.log('report-feed-sql: service-role isolation, full aggregate validation, immutable source snapshots, Admin-audited reject and insert-only approval passed');
 }finally{await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
