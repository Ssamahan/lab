const {boot,ok,done}=require('./env');
const wait=()=>new Promise(r=>setTimeout(r,250));
const click=e=>e.dispatchEvent(new e.ownerDocument.defaultView.MouseEvent('click',{bubbles:true}));
(async()=>{
 const {w,go}=await boot('#/dash'); w.LS.sync.stopLive(); const d=w.document,S=w.LS.store;
 ok(!S.db().reporting.months['2026-10'],'October source data is not hard-coded into the register');
 S.commit(db=>{db.reporting=db.reporting||{lines:[],months:{}};db.reporting.months['2026-10']={month:'2026-10',meta:{catchment:90123},values:{},blood:{},notes:''};},{action:'test.seed',entity:'reporting'});S.clearPending();
 await go('#/reports');
 click(d.querySelector('[data-new-month]')); await wait();
 d.querySelector('#nmKey').value='2027-01'; d.querySelector('#nmKey').dispatchEvent(new w.Event('change',{bubbles:true}));
 const population=d.querySelector('#nmPopulation');
 ok(!!population,'January opening form asks for catchment population');
 if(population){ population.value='120000'; click(d.querySelector('[data-save]')); await wait();
  ok(S.reportMonth('2027-01').meta.catchment===120000&&S.reportPopulation('2027-01').status==='stated','January stores the entered population as a numeric stated value');
  click(d.querySelector('[data-new-month]')); await wait(); d.querySelector('#nmKey').value='2027-02'; d.querySelector('#nmKey').dispatchEvent(new w.Event('change',{bubbles:true})); click(d.querySelector('[data-save]')); await wait();
  ok(S.reportMonth('2027-02').meta.catchment===undefined&&S.reportPopulation('2027-02').status==='missing','a new non-January month does not silently carry population; it remains explicitly missing');
  ok(String(S.reportMonth('2026-10').meta.catchment)==='90123','a new month does not alter a prior stored month');
 }
 done('population153');
})().catch(e=>{console.error(e);process.exit(1)});
