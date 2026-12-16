const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
(async()=>{
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},bypassCSP:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:8000/#/roster');
  await page.waitForFunction(()=>window.__lsBooted&&window.LS&&LS.store&&LS.shell);
  await page.evaluate(()=>{
    LS.sync.stopLive();LS.authAdapter.hasServerSession=()=>true;LS.auth.user={id:'server-viewer',username:'viewer',name:'Test viewer',role:'Viewer'};
    ['auth','landing'].forEach(id=>document.getElementById(id).hidden=true);document.getElementById('app').hidden=false;
    const S=LS.store,U=LSU,ds=S.weekDates(S.weekStart(U.todayISO())),p=S.activeStaff()[0];
    [...new Set(ds.map(day=>day.slice(0,7)))].forEach(month=>{
      const dates=U.monthRange(month);
      S.db().workingPlans[month]={primary:{dates,staff:[{id:p.id,name:p.name,codes:dates.map(day=>day===ds[0]?'N':'D')}]}};
    });
    S.db().unitRosters[ds[0]]={weekStart:ds[0],assignments:{[ds[0]]:{Reception:p.name}}};
    S.db().trainings.unshift({id:'mobile219',title:'A very long training title covering infection prevention and advanced laboratory quality assurance across health centres',organizer:'Example organizer',location:'Kigali',start:'2026-01-01',end:'2026-01-02',attendees:[p.id]});
    LS.authAdapter.hasServerSession=()=>true;LS.auth.user={id:'server-viewer',username:'viewer',name:'Test viewer',role:'Viewer'}; LS.shell.route();
  });
  await page.locator('[data-view="week"]').click();
  for(const width of [320,390,700]){
    await page.setViewportSize({width,height:844});
    const metrics=await page.locator('.weekly-mobile').evaluate(e=>({visible:getComputedStyle(e).display!=='none',scroll:e.scrollWidth,client:e.clientWidth,cards:e.querySelectorAll('.week-day-card').length}));
    if(!metrics.visible||metrics.cards!==7||metrics.scroll>metrics.client+1)throw Error('weekly mobile layout overflow '+width+' '+JSON.stringify(metrics));
    if(!await page.locator('.weekly-mobile .week-day-card').first().getByText('Reception',{exact:true}).isVisible())throw Error('service hidden at '+width);
  }
  await page.locator('[data-view="grid"]').click();
  await page.locator('.comp-off-table tbody tr').first().waitFor();
  for(const width of [320,390,700]){
    await page.setViewportSize({width,height:844});
    const metrics=await page.locator('.comp-off-table').evaluate(table=>{
      const row=table.tBodies[0].rows[0],wrapper=table.closest('.comp-off-scroll');
      return {scroll:wrapper.scrollWidth,client:wrapper.clientWidth,table:table.getBoundingClientRect().width,
        labels:[...row.cells].map(cell=>cell.dataset.label),dateLabel:row.cells[5].dataset.label,
        header:getComputedStyle(table.tHead).display};
    });
    if(metrics.scroll>metrics.client+1||metrics.labels.length!==6||metrics.dateLabel!=='Dates'||
       (width<=560&&metrics.header!=='none'))throw Error('rest-owed mobile layout '+width+' '+JSON.stringify(metrics));
  }
  await page.evaluate(()=>{location.hash='#/training';LS.shell.route()});
  await page.locator('[data-search-training]').click();
  for(const width of [320,390,700]){
    await page.setViewportSize({width,height:844});
    const values=await page.locator('[data-tr="mobile219"]').evaluate(row=>{
      const title=row.querySelector('.primary-cell b'),cells=[...row.children],r=row.getBoundingClientRect(),t=title.getBoundingClientRect(),date=row.querySelector('[data-label="Dates"]').getBoundingClientRect();
      return {scroll:row.scrollWidth,client:row.clientWidth,rowWidth:r.width,titleWidth:t.width,titleTop:t.top,titleBottom:t.bottom,dateTop:date.top,display:getComputedStyle(title).whiteSpace,cells:cells.length};
    });
    if(!((await page.locator('[data-tr="mobile219"] [data-label="Dates"]').first().textContent()).includes('2026')))throw Error('training year missing at '+width);
    if(values.scroll>values.client+1||values.titleWidth<values.rowWidth*.85||values.dateTop<values.titleBottom||values.display==='nowrap')throw Error('training card layout '+width+' '+JSON.stringify(values));
  }
  await page.setViewportSize({width:1200,height:900});
  if(await page.locator('.training-registry thead').isHidden())throw Error('desktop table header hidden');
  if(errors.length)throw Error(errors.join(' | '));
  console.log('Visitor mobile roster and training cards fit at 320, 390 and 700 pixels; desktop table retained.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e); console.log('::error title=Mobile layout test::'+String(e.stack||e).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A'));process.exitCode=1});
