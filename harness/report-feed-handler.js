'use strict';
const assert=require('node:assert/strict');
const {createHandler}=require('../supabase/functions/lab-auth/handler.mjs');
const CANDIDATE_ID='11111111-1111-4111-8111-111111111111';
const SESSION_USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const secret='report-feed-import-test-secret-at-least-32-chars';
const sourceHashPattern=/^[0-9a-f]{64}$/;
function candidate(key='2026-12'){
 return {fetchedAt:'2026-12-31T02:17:00.000Z',months:{[key]:{
  month:key,meta:{source:'District monthly workbook',tab:'month:'+key,sourceStatus:'ok',rowCount:48,
   sourceWarningCount:0,unmappedCount:0,unclearCount:0,monthIdentitySource:'identification',yearCell:'B10',monthCell:'B11',tabMonth:key},
  values:{m1:{pos:4,neg:22}},blood:{'O+':{used:2}},sourceReview:[],
  population:{value:1200,sourceCell:'B14',tab:'month:'+key,status:'stated'}
 }},privacy:{status:'screened',patientIdentifierFindings:0,ambiguousLabelFindings:0,rawCellsIncluded:false},
 quality:{status:'complete',months:1,partialMonths:0,issueCount:0,warningCount:0,unmappedCount:0,unclearCount:0}};
}
const reply=(value,status=200)=>new Response(status===204?null:value===null?'':JSON.stringify(value),{
 status,headers:{'content-type':'application/json'}
});
(async()=>{
 const document=candidate(),candidateRows=[],rejectedMonthHashes=[];
 let sessionRow=null,currentRole='Admin',candidateInsertCount=0,reviewCall=null;
 const member={user_id:SESSION_USER,username:'kelvin',display_name:'Kelvin SAMAHANI'};
 const authFetch=async(url,options)=>{
  const target=new URL(url),method=options.method||'GET';
  const body=options.body?JSON.parse(options.body):null;
  if(target.pathname==='/auth/v1/admin/users/'+SESSION_USER)
   return reply({user:{id:SESSION_USER,email:'private@example.test',is_anonymous:false}});
  if(target.pathname==='/auth/v1/token'&&target.searchParams.get('grant_type')==='password')
   return reply({access_token:'access-token-test',refresh_token:'refresh-token-test',expires_in:3600,
    user:{id:SESSION_USER,is_anonymous:false}});
  if(target.pathname==='/auth/v1/token'&&target.searchParams.get('grant_type')==='refresh_token')
   return reply({access_token:'access-token-test',refresh_token:'refresh-token-test',expires_in:3600,
    user:{id:SESSION_USER,is_anonymous:false}});
  if(target.pathname==='/rest/v1/rpc/lab_resolve_login')
   return reply([{user_id:SESSION_USER,username:'kelvin',display_name:'Kelvin SAMAHANI',member_role:currentRole}]);
  if(target.pathname==='/rest/v1/rpc/lab_my_access_role')return reply(currentRole);
  if(target.pathname==='/rest/v1/profiles')return reply([{username:'kelvin',full_name:'Kelvin SAMAHANI'}]);
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='POST'){sessionRow=body[0];return reply(null,204);}
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='GET'){
   const hash=(target.searchParams.get('session_hash')||'').replace(/^eq\./,'');
   return reply(sessionRow&&sessionRow.session_hash===hash?[sessionRow]:[]);
  }
  if(target.pathname==='/rest/v1/lab_auth_sessions'&&method==='PATCH'){
   if(sessionRow)sessionRow=Object.assign({},sessionRow,body);return reply(null,204);
  }
  if(target.pathname==='/rest/v1/lab_report_months'&&method==='GET'){
   if(target.searchParams.get('select')==='ym')return reply([{ym:'2026-11'}]);
   return reply([{ym:'2026-11',data:{month:'2026-11'}}]);
  }
  if(target.pathname==='/rest/v1/lab_report_import_rejections'&&method==='GET'){
   const filter=target.searchParams.get('ym')||'',match=filter.match(/^in\.\((.*)\)$/);
   const keys=match?match[1].split(','):[];
   return reply(rejectedMonthHashes.filter(row=>keys.includes(row.ym)));
  }
  if(target.pathname==='/rest/v1/lab_report_import_candidates'&&method==='POST'){
   candidateInsertCount++;
   const incoming=body[0],old=candidateRows.find(row=>row.source_hash===incoming.source_hash);
   if(old)return reply([]);
   const ids=[CANDIDATE_ID,'22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
   const row={...incoming,id:ids[candidateRows.length]||'44444444-4444-4444-8444-444444444444',
    fetched_at:'2026-12-31T02:17:00+00:00',staged_at:'2026-12-31T02:18:00+00:00',status:'pending',decisions:{}};
   candidateRows.push(row);return reply([row]);
  }
  if(target.pathname==='/rest/v1/lab_report_import_candidates'&&method==='GET'){
   let rows=candidateRows;
   const status=target.searchParams.get('status');
   const id=target.searchParams.get('id');
   const source=target.searchParams.get('source_hash');
   if(status)rows=rows.filter(row=>'eq.'+row.status===status);
   if(id)rows=rows.filter(row=>'eq.'+row.id===id);
   if(source)rows=rows.filter(row=>'eq.'+row.source_hash===source);
   const limit=Number(target.searchParams.get('limit')||20);
   return reply(rows.slice(0,limit));
  }
  if(target.pathname==='/rest/v1/rpc/lab_report_review_candidate'){
   reviewCall=body;
   const row=candidateRows.find(item=>item.id===body.p_candidate_id);
   if(body.p_decision==='reject'&&row)for(const key of body.p_month_keys){
    const monthHash=row.month_hashes[key];
    if(!rejectedMonthHashes.some(item=>item.ym===key&&item.month_hash===monthHash))
     rejectedMonthHashes.push({ym:key,month_hash:monthHash});
   }
   return reply({status:'reviewed',published_months:body.p_decision==='approve'?body.p_month_keys:[],
    already_present_months:[],rejected_months:body.p_decision==='reject'?body.p_month_keys:[],
    decisions:{[body.p_month_keys[0]]:{decision:body.p_decision}}});
  }
  throw new Error('unexpected upstream request '+method+' '+target.pathname+target.search);
 };
 const config={env:{SUPABASE_URL:'https://project.example.test',SUPABASE_ANON_KEY:'public-test-key',
   SUPABASE_SERVICE_ROLE_KEY:'server-only-test-key',REPORT_FEED_IMPORT_SECRET:secret},
  fetch:authFetch,now:()=>Date.parse('2026-12-31T02:18:00Z'),random:length=>new Uint8Array(length).fill(7)};
 const handler=createHandler(config);
 const request=(path,options={})=>new Request('https://edge.example.test/functions/v1/lab-auth'+path,options);
 const stageRequest=(method,body,headerSecret=secret)=>request('/report-feed-stage',{
  method,headers:{'x-report-feed-secret':headerSecret,...(body?{'content-type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });

 const noSecret=await handler(stageRequest('GET',undefined,'wrong-secret-value'));
 assert.equal(noSecret.status,401,'a public endpoint request without the import secret is denied');
 const existing=await handler(stageRequest('GET'));
 assert.deepEqual(await existing.json(),{existingMonths:['2026-11']},'the staging route exposes only official month keys');

 const unapprovedHandler=createHandler({...config,env:{...config.env,REPORT_WORKBOOK_SOURCE_APPROVED:'false'}});
 const unapproved=await unapprovedHandler(stageRequest('POST',document));
 assert.equal(unapproved.status,409,'the Edge Function independently blocks staging before workbook authority is confirmed');
 assert.equal(candidateInsertCount,0,'source-approval gate blocks all candidate writes');

 const staged=await handler(stageRequest('POST',document));
 assert.equal(staged.status,409,'the Edge Function also requires its source-approval environment gate');
 const approvedHandler=createHandler({...config,env:{...config.env,REPORT_WORKBOOK_SOURCE_APPROVED:'true'}});
 const stagedApproved=await approvedHandler(stageRequest('POST',document));
 assert.equal(stagedApproved.status,200);
 const stagedBody=await stagedApproved.json();
 assert.equal(stagedBody.status,'staged');
 assert.deepEqual(stagedBody.monthKeys,['2026-12'],'staging accepts only the absent month');
 assert(sourceHashPattern.test(stagedBody.sourceHash));
 assert.equal(candidateInsertCount,1);
 const duplicate=await approvedHandler(stageRequest('POST',document));
 assert.equal((await duplicate.json()).status,'already-staged','same source content is idempotent');
 assert.equal(candidateInsertCount,2,'unique source hash prevents a duplicate candidate row');
 const raw=structuredClone(document);raw.months['2026-12'].rawRows=[{identifier:'synthetic'}];
 const invalid=await approvedHandler(stageRequest('POST',raw));
 assert.equal(invalid.status,422,'raw rows are rejected at the Edge Function boundary');
 assert.equal(candidateInsertCount,2,'invalid candidates are never stored');

 const login=await handler(request('/login',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({username:'kelvin',password:'synthetic-test-password'})}));
 assert.equal(login.status,200);
 const setCookie=login.headers.get('set-cookie')||'';
 const tokenMatch=setCookie.match(/__Host-lab_session=([A-Za-z0-9_-]{40,64})/);
 assert(tokenMatch,'test login produced a server-backed opaque session cookie');
 const cookie='__Host-lab_session='+tokenMatch[1];
 const unauthorized=await approvedHandler(request('/rest/v1/lab_report_imports'));
 assert.equal(unauthorized.status,401,'the review queue is not public');
 currentRole='Staff';
 const staff=await approvedHandler(request('/rest/v1/lab_report_imports',{headers:{cookie}}));
 assert.equal(staff.status,403,'non-Admin accounts cannot read candidates');
 currentRole='Admin';
 const queue=await approvedHandler(request('/rest/v1/lab_report_imports',{headers:{cookie}}));
 assert.equal(queue.status,200,'a verified Admin can read the pending candidate queue');
 const items=await queue.json();
 assert.equal(items.length,1);
 assert.equal(items[0].sourceHash,stagedBody.sourceHash);
 assert.deepEqual(Object.keys(items[0].months),['2026-12']);
 assert.equal(items[0].fetchedAt,'2026-12-31T02:17:00+00:00','database UTC timestamp is round-trip validated');

 const postReview=()=>approvedHandler(request('/rest/v1/lab_report_imports',{method:'POST',headers:{cookie,'content-type':'application/json'},
  body:JSON.stringify({action:'approve',candidateId:CANDIDATE_ID,sourceHash:stagedBody.sourceHash,monthKeys:['2026-12']})}));
 const reviewed=await postReview();
 assert.equal(reviewed.status,200);
 assert.equal(reviewCall.p_source_hash,stagedBody.sourceHash,'the review RPC receives the exact source hash seen by the Admin');
 assert.equal(reviewCall.p_reviewed_by,'Kelvin SAMAHANI','reviewer identity is derived from the authenticated profile, not the browser');
 assert.equal(reviewCall.p_decision,'approve');
 const missingHash=await approvedHandler(request('/rest/v1/lab_report_imports',{method:'POST',headers:{cookie,'content-type':'application/json'},
  body:JSON.stringify({action:'approve',candidateId:CANDIDATE_ID,monthKeys:['2026-12']})}));
 assert.equal(missingHash.status,400,'the review request must bind to the displayed candidate hash');

 candidateRows[0].months['2026-12'].values.m1.pos=777;
 const corruptedQueue=await approvedHandler(request('/rest/v1/lab_report_imports',{headers:{cookie}}));
 assert.equal(corruptedQueue.status,502,'stored candidate contents that do not match their source hash are not shown for review');
 const staleReview=await postReview();
 assert.equal(staleReview.status,409,'a candidate changed after display cannot be approved');
 assert.equal(reviewCall.p_source_hash,stagedBody.sourceHash,'the stale payload never reaches the publish RPC');

 const rejectedDoc=candidate('2027-01');
 const rejectedStage=await approvedHandler(stageRequest('POST',rejectedDoc));
 assert.equal(rejectedStage.status,200);
 const rejectedCandidate=await rejectedStage.json();
 const rejectAction=await approvedHandler(request('/rest/v1/lab_report_imports',{method:'POST',headers:{cookie,'content-type':'application/json'},
  body:JSON.stringify({action:'reject',candidateId:'22222222-2222-4222-8222-222222222222',
   sourceHash:rejectedCandidate.sourceHash,monthKeys:['2027-01']})}));
 assert.equal(rejectAction.status,200);
 assert.equal(reviewCall.p_decision,'reject');
 const rejectedAgain=await approvedHandler(stageRequest('POST',rejectedDoc));
 assert.equal((await rejectedAgain.json()).status,'no-new-months','the same rejected month document is suppressed on later source checks');
 assert.equal(candidateRows.length,2,'rejected content does not create a new pending candidate');
 const changedDoc=structuredClone(rejectedDoc);changedDoc.months['2027-01'].values.m1.pos=5;
 const changedStage=await approvedHandler(stageRequest('POST',changedDoc));
 assert.equal((await changedStage.json()).status,'staged','a changed aggregate month gets a fresh candidate for Admin review');
 assert.equal(candidateRows.length,3);
 console.log('report-feed-handler: private staging secret, source-approval gate, Admin-only queue, hash-bound review, per-month rejection suppression and changed-source restaging passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
