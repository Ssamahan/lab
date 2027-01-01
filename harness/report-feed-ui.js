'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function pendingCandidate({id='11111111-1111-4111-8111-111111111111',sourceHash='a'.repeat(64),
 blood={'O+':{used:2}},stagedAt='2026-12-31T02:18:00+00:00'}={}){
 const key='2026-12';
 return {id,sourceHash,fetchedAt:'2026-12-31T02:17:00+00:00',stagedAt,status:'pending',decisions:{},
  months:{[key]:{month:key,meta:{source:'District monthly workbook',tab:'month:'+key,sourceStatus:'partial',rowCount:48,
   sourceWarningCount:1,unmappedCount:0,unclearCount:2,populationAmbiguous:true,populationChangeCount:0},
   values:{x64:{total:42},m1:{pos:4,neg:22}},blood,
   sourceReview:[{kind:'source-warning',lineId:'m1',sourceRow:12,sourceTotal:30,calculated:26}],
   population:{value:1200,sourceCell:'B14',tab:'month:'+key,status:'stated'}}},
  privacy:{status:'review-required',patientIdentifierFindings:0,ambiguousLabelFindings:3,rawCellsIncluded:false},
  quality:{status:'review-required',months:2,partialMonths:1,issueCount:2,warningCount:1,unmappedCount:0,unclearCount:2}};
}
(async()=>{
 const {dom,w,go,errors}=await boot('#/reports',{authProvider:'supabase-bff'});
 try{
  const d=w.document,LS=w.LS,calls=[];
  const staleCandidate=pendingCandidate({blood:{}});
  const currentCandidate=pendingCandidate({id:'22222222-2222-4222-8222-222222222222',sourceHash:'b'.repeat(64),
    stagedAt:'2027-01-01T02:30:00+00:00'});
  let candidates=[staleCandidate,currentCandidate];
  LS.sync.stopLive();
  LS.auth.user={id:'server-admin',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};
  LS.authAdapter.hasServerSession=()=>true;
  const official=[];
  w.LSBff.rest=async(path,options={})=>{
   calls.push({path,options});
   if(String(path).startsWith('lab_report_months?'))return {ok:true,status:200,json:async()=>official};
   if(path==='lab_report_imports'&&(!options.method||options.method==='GET'))
    return {ok:true,status:200,json:async()=>candidates};
   if(path==='lab_report_imports'&&options.method==='POST'){
    const body=JSON.parse(options.body),selected=candidates.find(item=>item.id===body.candidateId);
    assert(selected,'the review posts the selected immutable candidate');
    assert.equal(selected.id,currentCandidate.id,'the newest corrected candidate is reviewed first');
    assert.equal(body.sourceHash,selected.sourceHash,'the browser sends the hash displayed in the review card');
    official.push({ym:'2026-12',data:selected.months['2026-12'],updated_at:'2027-01-01T02:35:00Z'});
    candidates=candidates.filter(item=>item.id!==selected.id);
    return {ok:true,status:200,json:async()=>({status:'reviewed',published_months:['2026-12'],already_present_months:[],rejected_months:[]})};
   }
   throw Error('unexpected client report-feed call '+path);
  };
  await go('#/reports');
  for(let i=0;i<30&&!calls.some(call=>call.path==='lab_report_imports');i++)await wait(20);
  const adminUser=LS.auth.user;
  LS.auth.user=Object.assign({},adminUser,{role:'Technologist'});
  await go('#/reports');
  assert(!d.querySelector('[data-report-import-review]')&&!d.querySelector('[data-report-candidate-preview]')&&
    !Array.from(d.querySelectorAll('[data-report-window] [data-month]')).some(button=>/Staged/.test(button.textContent)),
    'a non-Admin cannot see the staged month values or staged status');
  LS.auth.user=adminUser;
  await go('#/reports');
  const reviewButton=d.querySelector('[data-report-import-review]');
  assert(reviewButton,'Admin Monthly reports view exposes the review queue');
  const monthRow=d.querySelector('[data-report-window] .rep-win-row');
  const monthChips=Array.from(d.querySelectorAll('[data-report-window] [data-month]'));
  const newest=monthChips.map(button=>button.dataset.month).sort().at(-1);
  assert.equal(monthChips[0].dataset.month,newest,'the newest available reporting month is at the left edge without horizontal scrolling');
  assert.equal(monthRow.scrollLeft,0,'the reporting window opens at its newest-month edge');
  const december=monthChips.find(button=>button.dataset.month==='2026-12');
  assert(december&&december.dataset.state==='needs_review'&&/Staged/.test(december.textContent),
    'the staged December candidate is visible in the reporting window with a review state');
  december.click();await wait(30);
  assert.equal(d.querySelector('#repMonth')?.value,'2026-12','clicking December selects its staged report preview');
  const candidateNotice=d.querySelector('[data-report-candidate-preview="2026-12"]');
  assert(candidateNotice?.textContent.includes('not published'),
    'the selected candidate is clearly marked as a preview, not an official publication');
  assert(candidateNotice.textContent.includes('1 blood group mapped')&&
    candidateNotice.textContent.includes('3 ambiguous workbook labels')&&
    candidateNotice.textContent.includes('0 patient-identifier findings')&&
    candidateNotice.textContent.includes('raw workbook cells excluded from staging'),
    'the preview exposes blood-group coverage and privacy-screen counts without including raw cells');
  assert.equal(d.querySelector('[data-strip-tests]')?.textContent.trim(),'68 tests',
    'the selected preview computes its month totals from the staged aggregate values');
  const previewCount=d.querySelector('[data-line="x64"][data-field="total"]');
  assert.equal(previewCount?.value,'42','the December aggregate is visible in the regular report form');
  assert.equal(previewCount?.readOnly,true,'staged candidate figures are read-only');
  const previewBlood=d.querySelector('[data-blood-group="O+"][data-blood-field="used"]');
  assert.equal(previewBlood?.value,'2','Section VIII blood transfusion figures appear in the staged preview');
  assert.equal(previewBlood?.readOnly,true,'staged blood supply figures are read-only');
  assert(d.querySelector('[data-strip-blood]')?.textContent.includes('2')&&
    d.querySelector('[data-strip-blood]')?.textContent.includes('packs used'),
    'the report summary also reflects the staged blood packs used');
  assert(!d.querySelector('[data-export]')&&!d.querySelector('[data-add-line]'),
    'a staged preview cannot be exported or edited as an official report');
  assert(!LS.store.db().reporting.months['2026-12'],'opening a candidate preview does not write it into the shared register');
  d.querySelector('[data-report-import-review]').click();
  await wait(50);
  const modal=d.querySelector('#layer .modal');
  assert(modal&&modal.textContent.includes('Review workbook imports'));
  assert.match(modal.textContent,/1 source warning/);
  assert.match(modal.textContent,/2 unclear figure row/);
  assert.match(modal.textContent,/ambiguous population figure/);
  const reviewCards=Array.from(modal.querySelectorAll('.rep-import-month[data-import-month="2026-12"]'));
  assert.equal(reviewCards.length,2,'both immutable snapshots remain available in the Admin review queue');
  assert.equal(reviewCards[0].querySelector('[data-report-import-approve]')?.dataset.sourceHash,currentCandidate.sourceHash,
    'the latest corrected snapshot is presented first for review');
  assert.match(reviewCards[0].textContent,/1 blood group/);
  assert.match(reviewCards[1].textContent,/0 blood group/);
  const sourceLink=modal.querySelector('a[href*="drive.google.com/file/d/"]');
  assert(sourceLink&&sourceLink.href.includes('1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u'),'review card opens the workbook source');
  assert(modal.textContent.includes('42'),'mapped aggregate figures are visible for source comparison');
  assert(!JSON.stringify(modal.textContent).includes('rawRows'));
  const approve=modal.querySelector('[data-report-import-approve="2026-12"]');
  assert(approve&&approve.dataset.sourceHash===currentCandidate.sourceHash&&approve.dataset.candidate===currentCandidate.id,
    'approval is bound to the newest displayed snapshot hash and candidate');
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
  console.log('report-feed-ui: Admin-only staged-month tile, newest-first strip, read-only aggregate preview, source/quality review, explicit confirmation, hash binding and official refresh passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
