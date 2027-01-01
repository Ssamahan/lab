'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function pendingCandidate(){
 const key='2026-12';
 return {id:'11111111-1111-4111-8111-111111111111',sourceHash:'a'.repeat(64),
  fetchedAt:'2026-12-31T02:17:00+00:00',stagedAt:'2026-12-31T02:18:00+00:00',status:'pending',decisions:{},
  months:{[key]:{month:key,meta:{source:'District monthly workbook',tab:'month:'+key,sourceStatus:'partial',rowCount:48,
   sourceWarningCount:1,unmappedCount:0,unclearCount:2,populationAmbiguous:true,populationChangeCount:0},
   values:{x64:{total:42},m1:{pos:4,neg:22}},blood:{'O+':{used:2}},
   sourceReview:[{kind:'source-warning',lineId:'m1',sourceRow:12,sourceTotal:30,calculated:26}],
   population:{value:1200,sourceCell:'B14',tab:'month:'+key,status:'stated'}}},
  privacy:{status:'screened',patientIdentifierFindings:0,ambiguousLabelFindings:0,rawCellsIncluded:false},
  quality:{status:'review-required',months:2,partialMonths:1,issueCount:2,warningCount:1,unmappedCount:0,unclearCount:2}};
}
(async()=>{
 const {dom,w,go,errors}=await boot('#/reports',{authProvider:'supabase-bff'});
 try{
  const d=w.document,LS=w.LS,calls=[];
  let candidate=pendingCandidate();
  LS.sync.stopLive();
  LS.auth.user={id:'server-admin',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};
  LS.authAdapter.hasServerSession=()=>true;
  const official=[];
  w.LSBff.rest=async(path,options={})=>{
   calls.push({path,options});
   if(String(path).startsWith('lab_report_months?'))return {ok:true,status:200,json:async()=>official};
   if(path==='lab_report_imports'&&(!options.method||options.method==='GET'))
    return {ok:true,status:200,json:async()=>candidate?[candidate]:[]};
   if(path==='lab_report_imports'&&options.method==='POST'){
    const body=JSON.parse(options.body);assert.equal(body.sourceHash,candidate.sourceHash,'the browser sends the hash displayed in the review card');
    official.push({ym:'2026-12',data:candidate.months['2026-12'],updated_at:'2026-12-31T02:20:00Z'});
    candidate=null;
    return {ok:true,status:200,json:async()=>({status:'reviewed',published_months:['2026-12'],already_present_months:[],rejected_months:[]})};
   }
   throw Error('unexpected client report-feed call '+path);
  };
  await go('#/reports');
  for(let i=0;i<30&&!calls.some(call=>call.path==='lab_report_imports');i++)await wait(20);
  const reviewButton=d.querySelector('[data-report-import-review]');
  assert(reviewButton,'Admin Monthly reports view exposes the review queue');
  reviewButton.click();
  await wait(50);
  const modal=d.querySelector('#layer .modal');
  assert(modal&&modal.textContent.includes('Review workbook imports'));
  assert.match(modal.textContent,/1 source warning/);
  assert.match(modal.textContent,/2 unclear figure row/);
  assert.match(modal.textContent,/ambiguous population figure/);
  const sourceLink=modal.querySelector('a[href*="drive.google.com/file/d/"]');
  assert(sourceLink&&sourceLink.href.includes('1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u'),'review card opens the workbook source');
  assert(modal.textContent.includes('42'),'mapped aggregate figures are visible for source comparison');
  assert(!JSON.stringify(modal.textContent).includes('rawRows'));
  const approve=modal.querySelector('[data-report-import-approve="2026-12"]');
  assert(approve&&approve.dataset.sourceHash==='a'.repeat(64),'approval is bound to the displayed snapshot hash');
  approve.click();await wait(40);
  const confirm=d.querySelector('#layer [data-yes]');
  assert(confirm,'publishing requires an explicit confirmation click');
  confirm.click();
  await wait(220);
  assert(calls.some(call=>call.path==='lab_report_imports'&&call.options.method==='POST'),'Admin approval reaches the BFF review route');
  const overlay=LS.store.reportVaultSourceMonths();
  assert(overlay.some(row=>row.key==='2026-12'||row.ym==='2026-12')||overlay.length===1,
   'approved official report is refreshed into the read-only overlay');
  assert(!LS.store.db().reporting.months['2026-12'],'official refresh does not change the local shared register');
  assert(!errors.length,'the review UI completes without runtime errors: '+errors.join(' | '));
  console.log('report-feed-ui: Admin-only candidate review, source/quality flags, source link, explicit confirmation, hash binding and read-only refresh passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
