const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
(async()=>{const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});try{
 const page=await browser.newPage({viewport:{width:390,height:844},bypassCSP:true});
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('http://127.0.0.1:8000/#/dash');await page.waitForFunction(()=>window.__lsBooted&&window.LS&&LS.store&&LS.shell);
 await page.evaluate(()=>{LS.sync.stopLive();LS.authAdapter.hasServerSession=()=>true;LS.auth.user={id:'u1',username:'test',name:'Test',role:'Admin'};['auth','landing'].forEach(id=>document.getElementById(id).hidden=true);document.getElementById('app').hidden=false;
 LS.store.db().trainingExpenses=[{id:'revenue-test',title:'Extremely long laboratory quality training session title that should fit on the telephone screen',start:'2026-01-01',organizer:'An example organiser',expenses:[{cat:'Transport',amount:1000}],reimbursements:[{amount:500}]}];location.hash='#/revenue';LS.shell.route();});
 await page.locator('[data-finance-tab="training"]').click();
 for(const width of [320,390,700]){
  await page.setViewportSize({width,height:844});
  const m=await page.locator('[data-rev="revenue-test"]').evaluate(row=>{const title=row.querySelector('.primary-cell b'),rr=row.getBoundingClientRect(),tt=title.getBoundingClientRect(),expense=row.querySelector('[data-label="Expenses · RWF"]').getBoundingClientRect();return {scroll:row.scrollWidth,client:row.clientWidth,rowWidth:rr.width,titleWidth:tt.width,titleBottom:tt.bottom,expenseTop:expense.top,whiteSpace:getComputedStyle(title).whiteSpace};});
  if(m.scroll>m.client+1||m.titleWidth<m.rowWidth*.8||m.expenseTop<m.titleBottom||m.whiteSpace==='nowrap')throw Error('Revenue mobile layout at '+width+' '+JSON.stringify(m));
 }
 console.log('Training finance session cards fit 320, 390 and 700 pixel widths.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);console.log('::error title=Revenue layout test::'+String(e.stack||e).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A'));process.exitCode=1});
