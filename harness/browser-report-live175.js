const {waitFor}=require('./browser-wait');
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  await page.goto('http://127.0.0.1:8000/');await waitFor(page,()=>window.__lsBooted&&window.LS&&LS.store&&LS.shell);
  await page.evaluate(()=>{
   LS.sync.stopLive();LS.sync.configured=()=>false;LS.authAdapter.hasServerSession=()=>true;LS.auth.user={id:'u1',name:'Test manager',role:'Admin'};
   LS.privateNames.connected=()=>true;
   LS.privateNames.loadReportSource=async()=>{LS.store.setReportSource({'2023-06':{month:'2023-06',meta:{source:'District monthly workbook',tab:'month:2023-06',sourceStatus:'ok',rowCount:1,sourceWarningCount:0,unmappedCount:0,unclearCount:0},values:{x64:{total:23}},blood:{},sourceReview:[]}},{});return 1;};
   location.hash='#/reports';LS.shell.afterAuth();
  });
  await page.locator('.report-summary-kpis .kpi').first().waitFor();
  const kpis=await page.locator('.report-summary-kpis .kpi').evaluateAll(cards=>cards.map(card=>{
    const r=card.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width};
  }));
  if(kpis.length!==4||Math.abs(kpis[0].top-kpis[1].top)>2||kpis[2].top<=kpis[0].top||kpis[3].top<=kpis[1].top||
    Math.abs(kpis[2].top-kpis[3].top)>2)throw Error('report KPIs are not a compact two-by-two grid at 390px '+JSON.stringify(kpis));
  await page.locator('[data-tab="analysis"]').click();await page.locator('[data-tl="2023-06"]').waitFor();
  if(await page.evaluate(()=>!!LS.store.db().reporting.months['2023-06']))throw Error('Protected snapshot entered shared register');
  await page.evaluate(()=>LS.store.reportSet('2030-02','x64','total',71));
  if(!(await page.locator('[data-tl="2030-02"]').innerText()).includes('71'))throw Error('New month did not update the timeline');
  await page.locator('[data-tl="2030-02"]').click();await page.evaluate(()=>LS.store.reportSet('2030-02','x64','total',95));
  if(!(await page.locator('[data-tl="2030-02"]').innerText()).includes('95')||!await page.locator('[data-tl="2030-02"]').evaluate(e=>e.classList.contains('on')))throw Error('Edited month or selected marker was lost');
  await page.evaluate(()=>{LS.privateNames.connected=()=>false;LS.store.clearReportSource();});
  if(await page.locator('[data-tl="2023-06"]').count())throw Error('Protected month remained visible after sign-out');
  if(!(await page.locator('[data-history-status]').innerText()).includes('requires a private session'))throw Error('Private history availability not explained');
  console.log('Chromium: protected snapshot, live history updates and sign-out verified.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
