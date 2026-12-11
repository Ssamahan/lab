/* Synthetic vault conflict checks; no network or production records. */
const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go}=await boot('#/dash'); const S=w.LS.store,SY=w.LS.sync;
 SY.stopLive();
 if(!S.db().reporting.months['2026-10'])S.commit(db=>{db.reporting=db.reporting||{lines:[],months:{}};db.reporting.months['2026-10']={month:'2026-10',meta:{},values:{x64:{total:1234}},blood:{},notes:''};},{action:'test.seed',entity:'reporting'});
 S.clearPending(); const existing=JSON.parse(JSON.stringify(S.reportMonth('2026-10')));
 let requests=[];
 w.fetch=async(url,opts={})=>{ requests.push({url,opts}); return {ok:false,status:409,text:async()=>'{"code":"23505"}'}; };
 let refused=false; try{await SY.vaultPushMonth('2026-10',existing);}catch(e){refused=/not overwritten/.test(e.message);}
 ok(refused,'a duplicate online month is refused');
 ok(!requests[0].url.includes('on_conflict')&&!String(requests[0].opts.headers.Prefer).includes('merge-duplicates'),'vault insert never asks for an overwrite');
 const different=JSON.parse(JSON.stringify(existing)); different.values.x64={total:9999};
 const fresh={month:'2030-11',meta:{},values:{x64:{total:4}},blood:{},notes:''};
 w.fetch=async()=>({ok:true,status:200,json:async()=>[{ym:'2026-10',data:different,updated_at:'2099-01-01T00:00:00Z'},{ym:'2030-11',data:fresh,updated_at:'2099-01-01T00:00:00Z'}]});
 const r=await SY.vaultMerge();
 ok(r.conflicts.includes('2026-10')&&r.added===1&&r.updated===0,'different copies are flagged while missing months are added');
 ok(JSON.stringify(S.reportMonth('2026-10'))===JSON.stringify(existing),'fetch cannot overwrite the local existing month');
 ok(S.reportMonth('2030-11').values.x64.total===4,'a genuinely absent month is restored');
 const workbook={month:'2026-11',meta:{source:'District monthly workbook',tab:'month:2026-11',sourceStatus:'partial',rowCount:77,sourceWarningCount:0,unmappedCount:1,unclearCount:15},values:{x64:{total:1364}},blood:{},sourceReview:[]};
 S.commit(db=>{db.reporting.months['2026-11']={month:'2026-11',meta:{},values:{},blood:{},notes:''};},{action:'test.seed',entity:'reporting'});
 S.clearPending();
 w.fetch=async()=>({ok:true,status:200,json:async()=>[{ym:'2026-11',data:workbook,updated_at:'2026-12-10T19:05:40Z'}]});
 const conflict=await SY.vaultMerge();
 ok(conflict.conflicts.includes('2026-11')&&conflict.added===0,'an existing blank local month remains a conflict, not an overwrite');
 ok(Object.keys(S.db().reporting.months['2026-11'].values).length===0&&S.pendingChanges()===0,'online comparison leaves the empty local month and sync queue untouched');
 ok(S.reportMonth('2026-11').values.x64.total===1364&&S.reportMonth('2026-11')._sourceView==='workbook-copy','read-only report view uses the non-zero workbook row');
 ok(S.reportSummary('2026-11').lines.find(row=>row.id==='x64').total===1364,'month totals use the online workbook copy');
 await go('#/reports');
 const monthSelect=w.document.querySelector('#repMonth');
 if(monthSelect){monthSelect.value='2026-11';monthSelect.dispatchEvent(new w.Event('change'));await new Promise(resolve=>setTimeout(resolve,250));}
 ok(w.document.querySelector('[data-report-source-view="online"]')&&/not been overwritten or cleared/.test(w.document.querySelector('[data-report-source-view="online"]').textContent)&&/15 rows have fewer figures/.test(w.document.querySelector('[data-report-source-view="online"]').textContent),'report explains the read-only source, leaves local data unchanged, and retains the actual November review count');
 ok(w.document.querySelector('[data-line="x64"][data-field="total"]')?.value==='1364','report form renders the online non-zero value');
 S.commit(db=>{db.reporting.months['2026-11'].values={x64:{total:0}};},{action:'test.seed',entity:'reporting'});
 const savedZero=JSON.stringify(S.db().reporting.months['2026-11']),pendingBeforeZeroMerge=S.pendingChanges();
 const zeroMerge=await SY.vaultMerge(),zeroView=S.reportMonth('2026-11');
 ok(zeroMerge.conflicts.includes('2026-11')&&JSON.stringify(S.db().reporting.months['2026-11'])===savedZero&&S.pendingChanges()===pendingBeforeZeroMerge,'zero-only source overlay leaves the saved device month and sync queue unchanged');
 ok(zeroView.values.x64.total===1364&&zeroView._sourceView==='workbook-copy'&&zeroView._sourceViewLocalState==='zero-only'&&zeroView.sourceReview.some(item=>item.kind==='device-conflict'&&item.lineId==='x64'),'zero-only local month displays the read-only workbook figure and flags its saved zero');
 ok(S.reportSummary('2026-11').lines.find(row=>row.id==='x64').total===1364,'zero-only workbook overlay feeds the report totals');
 const refreshedMonth=w.document.querySelector('#repMonth');
 if(refreshedMonth){refreshedMonth.value='2026-11';refreshedMonth.dispatchEvent(new w.Event('change'));await new Promise(resolve=>setTimeout(resolve,50));}
 const zeroInput=w.document.querySelector('[data-line="x64"][data-field="total"]'),sourceNotice=w.document.querySelector('[data-report-source-view="online"]');
 ok(zeroInput?.value==='1364'&&zeroInput.readOnly&&sourceNotice&&/only zero figures/.test(sourceNotice.textContent)&&/not been overwritten or cleared/.test(sourceNotice.textContent),'rendered zero-only report shows a read-only workbook value and explains the unchanged device month');
 ok(S.reportSet('2026-11','x64','total',2000)===false&&!S.reportDeleteMonth('2026-11').ok,'source month edits and deletion are refused');
 S.commit(db=>{db.reporting.months['2026-11'].values={x64:{total:5}};},{action:'test.seed',entity:'reporting'});
 const savedNonZero=JSON.stringify(S.db().reporting.months['2026-11']),pendingBeforeNonZeroMerge=S.pendingChanges();
 await SY.vaultMerge();
 const nonZeroView=S.reportMonth('2026-11');
 ok(nonZeroView.values.x64.total===5&&!nonZeroView._sourceView&&nonZeroView.sourceReview.some(item=>item.kind==='device-conflict'&&item.lineId==='x64'),'a non-zero local report remains authoritative and its source difference is flagged');
 ok(JSON.stringify(S.db().reporting.months['2026-11'])===savedNonZero&&S.pendingChanges()===pendingBeforeNonZeroMerge,'comparing a non-zero month also leaves its saved copy and queue unchanged');
 done('report_vault131');
})().catch(e=>{console.error(e);process.exit(1)});
