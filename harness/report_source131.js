/* Private workbook overlay, synthetic source and simulated network. */
const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go}=await boot('#/dash'),S=w.LS.store,SY=w.LS.sync;
 SY.stopLive();S.clearPending();
 if(!S.db().reporting.months['2026-10'])S.commit(db=>{db.reporting=db.reporting||{lines:[],months:{}};db.reporting.months['2026-10']={month:'2026-10',meta:{},values:{x64:{total:1234}},blood:{},notes:''};},{action:'test.seed',entity:'reporting'});
 S.clearPending();
 S.commit(db=>{db.reporting.months['2025-02']={month:'2025-02',meta:{},values:{x64:{total:0}},blood:{},notes:''};},{action:'test.seed',entity:'reporting'});
 S.clearPending();
 const zeroSaved=JSON.stringify(S.db().reporting.months['2025-02']),zeroPending=S.pendingChanges();
 const before=JSON.stringify(S.db()); const beforeMonth=JSON.stringify(S.reportMonth('2026-10'));
 w.LS.privateNames.connected=()=>true; /* model the authorized in-memory session before delivering a protected source */
 const base={month:'2025-01',meta:{source:'District monthly workbook',tab:'month:2025-01',sourceStatus:'partial',rowCount:10,sourceWarningCount:1,unmappedCount:0,unclearCount:0},values:{x64:{total:10},oNa:{pos:1,neg:9}},blood:{'O+':{recv:12,used:7}},sourceReview:[{kind:'total-mismatch',lineId:'oNa',pos:1,neg:9,sourceTotal:11,calculated:10}],unmatched:[]};
 const zeroSource={month:'2025-02',meta:{},values:{x64:{total:75}},blood:{},sourceReview:[],unmatched:[]};
 const conflict={month:'2026-10',meta:{},values:{x64:{total:999}},blood:{},sourceReview:[],unmatched:[]};
 ok(S.setReportSource({'2025-01':base,'2025-02':zeroSource,'2026-10':conflict}),'private source loads into memory');
 const protectedZero=S.reportMonth('2025-02');
 ok(protectedZero.values.x64.total===75&&protectedZero._sourceViewLocalState==='zero-only'&&JSON.stringify(S.db().reporting.months['2025-02'])===zeroSaved&&S.pendingChanges()===zeroPending,'protected source overlays a local zero only in the read-only view');
 ok(JSON.stringify(S.db())===before&&S.pendingChanges()===0,'loading source does not modify shared register or queue');
 const sourceBlood=S.reportSummary('2025-01').bloodMetrics.used;
 ok(S.reportMonths().includes('2025-01')&&sourceBlood.value===7&&sourceBlood.known===1&&!sourceBlood.complete,'source blood figures remain a labelled subtotal in analysis');
 await go('#/reports');const sel=w.document.querySelector('#repMonth');sel.value='2025-01';sel.dispatchEvent(new w.Event('change'));
 ok(w.document.querySelector('input[data-line="oNa"][data-field="neg"]').readOnly&&w.document.querySelector('[data-row="oNa"]')?.textContent.includes('Needs review')&&w.document.querySelector('[data-report-source-view="online"]'),'source figures are red-flagged and read-only while secure editing is unfinished');
 const zeroSel=w.document.querySelector('#repMonth');zeroSel.value='2025-02';zeroSel.dispatchEvent(new w.Event('change'));
 ok(w.document.querySelector('input[data-line="x64"][data-field="total"]')?.value==='75'&&w.document.querySelector('input[data-line="x64"][data-field="total"]').readOnly&&/only zero figures/.test(w.document.querySelector('[data-report-source-view="online"]').textContent),'protected source value replaces a zero-only local value in the rendered read-only view');
 const m=S.reportMonth('2026-10');ok(m.values.x64.total!==999&&m.sourceReview.some(x=>x.kind==='device-conflict'&&x.lineId==='x64'),'existing device value wins and the difference is flagged');
 ok(S.reportSet('2025-01','x64','total',11)===false&&S.reportBlood('2025-01','O+','used',3)===false,'source edits are refused until private conflict-safe syncing exists');
 ok(!S.db().reporting.months['2025-01'],'refused edits cannot enter the shared register');
 const r=await SY.vaultPushAll();ok(!r.ok&&/Private/.test(r.reason),'source months cannot leak to the shared vault');
 ok(S.reportMarkReviewed('2025-01',0)===false,'source review remains flagged until secure edits are available');
 S.clearReportSource();ok(!S.reportMonths().includes('2025-01')||!!S.db().reporting.months['2025-01'],'clearing session removes protected source');
 ok(JSON.stringify(S.db().reporting.months['2026-10'])===beforeMonth,'source never overwrites the existing month');
 done('report_source131');
})().catch(e=>{console.error(e);process.exit(1)});
