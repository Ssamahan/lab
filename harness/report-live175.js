const {boot,ok,done}=require('./env');
const wait=()=>new Promise(r=>setTimeout(r,120));
(async()=>{
 const {w,go}=await boot('#/reports');const S=w.LS.store,P=w.LS.privateNames,d=w.document;w.LS.sync.stopLive();
 const missingValues=Array.from(d.querySelectorAll('.report-summary-kpis .kpi-value')).map(e=>e.textContent.trim());
 ok(missingValues.length===4&&missingValues.every(v=>v==='—'),
   'a month with no return does not show missing figures as zero',missingValues.join(', '));
 ok(d.querySelector('[data-blood-usage]')?.textContent==='Rate unavailable'&&
   /No blood-bank figures recorded/.test(d.querySelector('[data-blood-usage]')?.title||''),
   'blood transfusion rate explains the missing denominator');
 ok(!d.querySelector('.rep-blood-an .rep-bb')&&
   /No blood-bank figures recorded/.test(d.querySelector('.rep-blood-an .chart-empty')?.textContent||''),
   'analysis avoids an empty blood-group chart and states why it is unavailable');
 ok(!d.querySelector('.rep-trend-single .rep-trend-v')&&
   /No monthly returns on file/.test(d.querySelector('#repTrend .chart-empty')?.textContent||''),
   'month-on-month analysis does not plot a fabricated zero');
 let loads=0;P.connected=()=>true;
 P.loadReportSource=async()=>{loads++;S.setReportSource({'2023-06':{month:'2023-06',meta:{source:'District monthly workbook',tab:'month:2023-06',sourceStatus:'ok',rowCount:1,sourceWarningCount:0,unmappedCount:0,unclearCount:0},values:{x64:{total:23}},blood:{},sourceReview:[]}},{});return 1;};
 await go('#/reports');
 await wait();
 ok(loads===1&&!!d.querySelector('#repMonth option[value="2023-06"]'),'protected months load on the return page without visiting analysis');
 const sourceBlood=d.querySelectorAll('.report-summary-kpis .kpi-value')[3];
 ok(sourceBlood?.textContent.trim()==='—'&&/Transfused-pack figures not recorded/.test(d.querySelectorAll('.report-summary-kpis .kpi-foot')[3]?.textContent||''),
   'a lab return without blood figures keeps the blood-use KPI unavailable');
 const sourceLink=d.querySelector('[data-report-source-link]');
 ok(sourceLink&&sourceLink.href==='https://docs.google.com/spreadsheets/d/1KHAK1Wsd-xAuIgP3mNcd9100qaf0h15u/edit','monthly reports retains the authoritative Drive workbook link');
 d.querySelector('[data-tab="analysis"]').click();await wait();
 ok(loads===1&&!!d.querySelector('[data-tl="2023-06"]'),'protected history loads automatically once when analysis opens and a private session exists');
 ok(!S.db().reporting.months['2023-06'],'protected source remains out of the shared register');
 const status=d.querySelector('[data-history-status]');ok(!!status&&/protected|snapshot/i.test(status.textContent),'history explains protected snapshot status');
 S.reportSet('2030-02','x64','total',71);await wait();
 const added=d.querySelector('[data-tl="2030-02"]');ok(!!added&&added.textContent.includes('71'),'analysis updates when another report changes while open');
 const selector=d.querySelector('#repMonth');selector.focus();S.reportSet('2030-02','x64','total',94);await wait();
 ok(d.querySelector('#repMonth')===selector,'background updates do not replace a focused control');
 selector.blur();await wait();ok(d.querySelector('[data-tl="2030-02"]').textContent.includes('94'),'deferred update appears after focus leaves');
 S.reportSet('2030-02','x64','total',95);await wait();
 ok(d.querySelector('[data-tl="2030-02"]').textContent.includes('95'),'subsequent edits update the same month');
 d.querySelector('[data-tl="2030-02"]').click();
 S.reportSet('2030-02','x64','total',96);await wait();
 ok(d.querySelector('[data-tl="2030-02"]').classList.contains('on'),'refresh retains selected month');
 P.loadReportSource=async()=>{throw Error('offline');};d.querySelector('[data-history-refresh]').click();await wait();
 ok(d.querySelector('[data-history-status]').textContent.includes('offline')&&!!d.querySelector('[data-tl="2023-06"]'),'failed refresh is visible and retains last protected snapshot');
 P.connected=()=>false;S.clearReportSource();await wait();
 ok(!d.querySelector('[data-tl="2023-06"]'),'sign-out removes protected months from the screen');
 ok(d.querySelector('[data-history-status]').textContent.includes('requires a private session'),'disconnected status explains why protected months are unavailable');
 const zeroMonth='2031-01', partialMonth='2031-02', negativeOnlyMonth='2031-03', zeroPositiveMonth='2031-04';
 S.commit(db=>{
   db.reporting.months[zeroMonth]={month:zeroMonth,meta:{},values:{x64:{total:10}},blood:{'O+':{open:0,req:0,recv:0,used:0,expired:0,returned:0}},notes:''};
   db.reporting.months[partialMonth]={month:partialMonth,meta:{},values:{x64:{total:12}},blood:{'O+':{recv:4}},notes:''};
   db.reporting.months[negativeOnlyMonth]={month:negativeOnlyMonth,meta:{},values:{u41:{neg:3}},blood:{},notes:''};
   db.reporting.months[zeroPositiveMonth]={month:zeroPositiveMonth,meta:{},values:{u41:{pos:0,neg:0}},blood:{},notes:''};
 },{action:'test.presence',entity:'reporting'});S.clearPending();
 d.querySelector('[data-tab="return"]').click();await wait();
 const selectMonth=async key=>{const select=d.querySelector('#repMonth');select.value=key;select.dispatchEvent(new w.Event('change'));await wait();};
 await selectMonth(zeroMonth);
 const zeroBlood=[...d.querySelectorAll('.rep-blood-t .rep-sum td')].map(cell=>cell.textContent.trim());
 ok(d.querySelector('[data-blood-group="O+"][data-blood-field="recv"]')?.value==='0'&&
   d.querySelector('[data-blood-group="O+"][data-blood-field="recv"]')?.classList.contains('has')&&zeroBlood[3]==='0'&&zeroBlood[4]==='0'&&
   d.querySelector('[data-blood-end="O+"]')?.textContent.trim()==='0',
   'recorded zero blood fields remain visible as zero, not missing',zeroBlood.join(' · '));
 ok(d.querySelector('[data-blood-usage]')?.textContent==='Rate unavailable'&&
   /No packs received/.test(d.querySelector('[data-blood-usage]')?.title||''),
   'a recorded zero receipt is distinct from an available transfusion-rate denominator');
 await selectMonth(partialMonth);
 const partialBlood=[...d.querySelectorAll('.rep-blood-t .rep-sum td')].map(cell=>cell.textContent.trim());
 ok(partialBlood[3]==='4'&&partialBlood[4]==='—'&&partialBlood[7]==='—'&&
   d.querySelector('[data-blood-group="O+"][data-blood-field="used"]')?.value===''&&
   d.querySelector('[data-blood-end="O+"]')?.textContent.trim()==='—',
   'partially recorded blood keeps received packs and leaves missing fields unavailable',partialBlood.join(' · '));
 ok(d.querySelector('[data-blood-usage]')?.textContent==='Rate unavailable'&&
   /Transfused-pack figures not recorded/.test(d.querySelector('[data-blood-usage]')?.title||''),
   'partial blood data explains why transfusion rate is unavailable');
 for(const [field,value] of [['open',2],['used',1],['expired',0],['returned',0]]){
   const input=d.querySelector('[data-blood-group="O+"][data-blood-field="'+field+'"]');
   input.value=String(value);input.dispatchEvent(new w.Event('change',{bubbles:true}));
 }
 const completeBlood=[...d.querySelectorAll('.rep-blood-t .rep-sum td')].map(cell=>cell.textContent.trim());
 ok(d.querySelector('[data-blood-end="O+"]')?.textContent.trim()==='5'&&completeBlood[7]==='5',
   'closing balance appears once all required balance inputs are recorded',completeBlood.join(' · '));
 const qualKpi=[...d.querySelectorAll('#repKpis .kpi')].find(card=>card.querySelector('.kpi-label')?.textContent.trim()==='Positive results');
 ok(S.reportSummary(partialMonth).totals.tests===12&&S.reportSummary(partialMonth).totals.qualTests===0&&
   qualKpi?.querySelector('.kpi-value')?.textContent.trim()==='—'&&
   qualKpi?.querySelector('.kpi-foot')?.textContent.includes('No qualitative tests recorded')&&
   d.querySelector('[data-strip-positives]')?.textContent==='— positives',
   'quantitative-only tests do not imply zero positivity without a qualitative denominator');
 await selectMonth(negativeOnlyMonth);
 const negativeOnlyKpi=[...d.querySelectorAll('#repKpis .kpi')].find(card=>card.querySelector('.kpi-label')?.textContent.trim()==='Positive results');
 ok(S.reportSummary(negativeOnlyMonth).totals.qualTests===3&&
   negativeOnlyKpi?.querySelector('.kpi-value')?.textContent.trim()==='—'&&
   negativeOnlyKpi?.querySelector('.kpi-foot')?.textContent.includes('Positive-result figures not recorded')&&
   d.querySelector('[data-strip-positives]')?.textContent==='— positives',
   'a negative-only row does not fabricate a zero-positive result');
 await selectMonth(zeroPositiveMonth);
 const zeroPositiveKpi=[...d.querySelectorAll('#repKpis .kpi')].find(card=>card.querySelector('.kpi-label')?.textContent.trim()==='Positive results');
 ok(zeroPositiveKpi?.querySelector('.kpi-value')?.textContent.trim()==='0'&&
   zeroPositiveKpi?.querySelector('.kpi-foot')?.textContent.includes('No qualitative tests recorded')&&
   d.querySelector('[data-strip-positives]')?.textContent==='0 positives',
   'an explicitly recorded zero-positive count stays zero when its rate denominator is unavailable');
 await selectMonth(partialMonth);
 d.querySelector('[data-tab="analysis"]').click();await wait();
 const leastCard=[...d.querySelectorAll('.card')].find(card=>card.querySelector('.card-title')?.textContent.includes('Least requested examinations'));
 const leastFoot=leastCard?.querySelector('.card-foot')?.textContent||'';
 ok(/rows? lack a recorded total/.test(leastFoot)&&!/not requested at all/.test(leastFoot),
   'unfilled examination rows are reported as unavailable, not zero tests',leastFoot);
 done('report-live175');
})().catch(e=>{console.error(e);process.exit(1)});
