'use strict';
/* Real-browser regression for cross-month working-plan readability and the
   read-only training overlay. The page is served locally, network requests are
   blocked, and only synthetic schedule/training rows are displayed. */
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const binary=require('@sparticuz/chromium');
const {waitFor}=require('./browser-wait');
const ROOT=path.resolve(__dirname,'..');
const CONTENT_TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
function localServer(){
  return http.createServer((req,res)=>{
    const relative=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/+/, '')||'index.html';
    const file=path.resolve(ROOT,relative);
    if(!file.startsWith(ROOT+path.sep)){res.writeHead(403).end();return;}
    fs.readFile(file,(error,data)=>{
      if(error){res.writeHead(404).end();return;}
      res.writeHead(200,{'content-type':CONTENT_TYPES[path.extname(file)]||'application/octet-stream','cache-control':'no-store'}).end(data);
    });
  });
}
function datesBetween(startYear,startMonth,days){
  const rows=[];for(let day=1;day<=days;day++)rows.push(startYear+'-'+String(startMonth).padStart(2,'0')+'-'+String(day).padStart(2,'0'));return rows;
}
(async()=>{
  const server=localServer();let browser=null;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await page.route('**/*',route=>{
      try{return new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort();}
      catch(_){return route.abort();}
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'domcontentloaded'});
    await waitFor(page,()=>!!(window.__lsBooted&&window.LS&&LS.store));
    await page.evaluate(()=>{
      const datesBetween=(year,month,days)=>{const rows=[];for(let day=1;day<=days;day++)rows.push(year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0'));return rows;};
      const S=LS.store;S.sync&&S.sync.stopLive&&S.sync.stopLive();const db=S.db();
      const staff=(id,name,role)=>{let row=S.staffByName(name);if(!row){row={id,name,role,status:'active',pattern:'day'};db.staff.push(row);}return row;};
      const kelvin=staff('qa-kelvin','Kelvin SAMAHANI','Lab Manager'),patrick=staff('qa-patrick','Patrick ISHIMWE','Lab Technician'),extras=[];
      for(let i=3;i<=8;i++)extras.push(staff('qa-staff-'+i,'Fixture Staff '+i,'Lab Technician'));
      const decemberDates=datesBetween(2026,12,31).concat(datesBetween(2027,1,7));
      const januaryDates=datesBetween(2027,1,31).concat(datesBetween(2027,2,7));
      const people=[kelvin,patrick,...extras];
      db.workingPlans['2026-12']={versions:[],primary:{label:'Synthetic official December 2026',dates:decemberDates,
        staff:people.map((row,i)=>({id:row.id,name:row.name,codes:decemberDates.map((_,di)=>di%6===i?'N':'D')})),
        meta:{period:'December 2026',official:true,label:'Official December 2026'}}};
      db.workingPlans['2027-01']={versions:[],primary:{label:'Synthetic official January 2027',dates:januaryDates,
        staff:[
          {id:kelvin.id,name:kelvin.name,codes:januaryDates.map(iso=>iso==='2027-01-10'?'':iso>='2027-01-11'&&iso<='2027-01-15'?'D':'OFF')},
          {id:patrick.id,name:patrick.name,codes:januaryDates.map(iso=>iso==='2027-01-10'?'':iso==='2027-01-11'?'OFF':iso>='2027-01-12'&&iso<='2027-01-15'?'D':'OFF')},
          ...extras.map(row=>({id:row.id,name:row.name,codes:januaryDates.map(()=> 'OFF')}))
        ],meta:{period:'January 2027',official:true,label:'Official January 2027'}}};
      db.trainings=[{id:'qa-session',title:'Synthetic scheduled training',start:'2027-01-10',end:'2027-01-15',status:'scheduled',attendees:[kelvin.id,patrick.id]}];
      LS.auth.user={id:'qa-admin',name:'Kelvin SAMAHANI',role:'Admin',staffId:kelvin.id};
      ['auth','landing'].forEach(id=>{const el=document.getElementById(id);if(el)el.hidden=true;});
      const app=document.getElementById('app');if(app)app.hidden=false;
      location.hash='#/roster?month=2026-12';LS.shell.route();
    });
    await page.locator('.plan-fit .dt-scroll').waitFor({state:'visible'});
    const typography=await page.evaluate(()=>{
      const size=selector=>{const el=document.querySelector(selector);return el?getComputedStyle(el).fontSize:null;};
      const root=document.documentElement,density=root.getAttribute('data-density')||'comfortable';
      const comfortable={body:getComputedStyle(document.body).fontSize,heading:size('.page-head h1'),control:size('.plan-projection-toolbar .select'),cardFoot:size('.plan-fit .card-foot'),scrollHint:size('.plan-scroll-hint'),planName:size('.plan-fit .cal .staff-cell .nm'),shiftCode:size('.plan-fit .shift-code')};
      root.setAttribute('data-density','compact');
      const compact=getComputedStyle(document.body).fontSize;
      root.setAttribute('data-density',density);
      return {comfortable,compact};
    });
    assert.equal(typography.comfortable.body,'16px','comfortable reading uses a 16px body baseline');
    assert.equal(typography.comfortable.heading,'28px','page headings keep a clear size hierarchy');
    assert.equal(typography.comfortable.control,'14px','Working Plan controls stay readable beside the 16px body text');
    assert.equal(typography.comfortable.cardFoot,'13px','secondary Working Plan copy stays legible at 13px');
    assert.equal(typography.comfortable.scrollHint,'12px','the table navigation hint is raised from its tiny 10px label');
    assert.equal(typography.comfortable.planName,'12.2px','staff names in the dense plan grid are more legible');
    assert.equal(typography.comfortable.shiftCode,'10.5px','shift codes are slightly larger without changing their fixed-width cells');
    assert.equal(typography.compact,'15px','compact density tightens rows without shrinking text below 15px');
    const savedBefore=await page.evaluate(()=>JSON.stringify(LS.store.db().workingPlans));
    const december=await page.locator('.plan-fit .dt-scroll').evaluate(el=>{
      const table=el.querySelector('table.cal'),day=table.querySelector('tbody td.day'),staff=table.querySelector('tbody .staff-cell');
      return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,client:el.clientWidth,scroll:el.scrollWidth,
        table:table.getBoundingClientRect().width,day:day.getBoundingClientRect().width,staff:staff.getBoundingClientRect().width,
        dates:table.querySelectorAll('thead [data-plan-day]').length};
    });
    assert(december.pageWidth<=december.viewport+1,'December table must not widen the mobile page: '+JSON.stringify(december));
    assert(december.scroll>december.client,'all December and spillover dates remain horizontally reachable');
    assert(december.day>=43,'mobile date columns keep a readable minimum width');
    assert.equal(december.dates,38,'the entire saved December period remains in the grid');
    const note=page.locator('[data-plan-training-note]');
    assert((await note.textContent()).includes('Patrick ISHIMWE')&&(await note.textContent()).includes('Kelvin SAMAHANI'),
      'the December plan identifies the two attendees for training after its date range');
    await note.locator('[data-open-month="2027-01"]').click();
    await waitFor(page,()=>!!document.querySelector('.cal-month-heading')?.textContent.includes('January 2027'));
    const january=await page.locator('.plan-fit .dt-scroll').evaluate(el=>{
      const table=el.querySelector('table.cal');
      const markers=[...table.querySelectorAll('[data-training-overlay="true"]')].filter(cell=>cell.dataset.date>='2027-01-10'&&cell.dataset.date<='2027-01-15');
      const row=name=>[...table.querySelectorAll('tbody tr')].find(tr=>tr.querySelector('.staff-cell .nm').textContent.includes(name));
      const manager=row('Kelvin SAMAHANI'),patrick=row('Patrick ISHIMWE');
      return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,client:el.clientWidth,scroll:el.scrollWidth,
        day:table.querySelector('tbody td.day').getBoundingClientRect().width,markers:markers.length,
        managerBlank:manager.querySelector('td[data-date="2027-01-10"]').querySelector('.plan-training-marker')?.textContent,
        managerDuty:manager.querySelector('td[data-date="2027-01-11"] .shift-code')?.textContent,
        patrickDuty:patrick.querySelector('td[data-date="2027-01-11"] .shift-code')?.textContent};
    });
    assert(january.pageWidth<=january.viewport+1,'January table must not widen the mobile page: '+JSON.stringify(january));
    assert(january.scroll>january.client&&january.day>=43,'January dates use the readable horizontal scroller');
    assert.equal(january.markers,12,'training is marked for both attendees on all six days');
    assert.equal(january.managerBlank,'TR','training appears even over a blank saved cell');
    assert.equal(january.managerDuty,'D','Kelvin’s saved duty remains visible beside the training marker');
    assert.equal(january.patrickDuty,'OFF','Patrick’s saved rest remains visible beside the training marker');
    const noNightWarning=await page.locator('.plan-fit .cal thead [data-date="2027-01-10"]').evaluate(el=>({
      marked:el.classList.contains('missing-night')&&el.dataset.missingNight==='true',
      label:el.getAttribute('aria-label'),flag:el.querySelector('.missing-night-flag')?.textContent,
      color:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor
    }));
    assert(noNightWarning.marked&&/NO NIGHT COVER/.test(noNightWarning.label)&&noNightWarning.flag==='NO NIGHT'&&
      noNightWarning.color==='rgb(255, 255, 255)'&&noNightWarning.background!=='rgba(0, 0, 0, 0)',
      'zero-night dates carry an accessible label and conspicuous red visual treatment: '+JSON.stringify(noNightWarning));
    await page.locator('.plan-fit .dt-scroll').evaluate(el=>{el.scrollLeft=300;});
    const pinned=await page.locator('.plan-fit .dt-scroll').evaluate(el=>{
      const scrollport=el.getBoundingClientRect(),staff=el.querySelector('tbody .staff-cell').getBoundingClientRect();
      return {scrollportLeft:scrollport.left,staffLeft:staff.left,scrollLeft:el.scrollLeft};
    });
    assert(Math.abs(pinned.staffLeft-pinned.scrollportLeft)<=2,'staff names remain pinned to the active horizontal scroller: '+JSON.stringify(pinned));
    assert.equal(await page.evaluate(()=>JSON.stringify(LS.store.db().workingPlans)),savedBefore,'viewing either plan never mutates saved schedules');
    await page.setViewportSize({width:1440,height:900});
    const legacy=await page.locator('.plan-fit .dt-scroll').evaluate(el=>{
      const card=el.closest('.plan-fit'),table=el.querySelector('table.cal'),headerCells=table.tHead.rows[0].cells.length;
      card.style.maxWidth=Math.min(headerCells*132+96,1200)+'px';
      return {headerCells,maxWidth:card.style.maxWidth,card:card.getBoundingClientRect().width};
    });
    assert.equal(legacy.headerCells,3,'the former heuristic sees only the staff header and two month bands');
    assert.equal(legacy.maxWidth,'492px','the former grouped-header heuristic caps this 38-day table at 492px');
    assert(legacy.card<700,'the former heuristic reproduces the narrow desktop card: '+JSON.stringify(legacy));
    await page.evaluate(()=>LSU.fitTables(document));
    const desktop=await page.locator('.plan-fit .dt-scroll').evaluate(el=>({viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,
      card:el.closest('.plan-fit').getBoundingClientRect().width,fit:el.closest('.plan-fit').dataset.fit,
      client:el.clientWidth,scroll:el.scrollWidth,day:el.querySelector('tbody td.day').getBoundingClientRect().width}));
    assert(desktop.pageWidth<=desktop.viewport+1,'desktop plan must not overflow the page: '+JSON.stringify(desktop));
    assert(desktop.card>900&&desktop.fit==='wide',
      'the cross-month desktop grid must use the available card width instead of being capped by month-group headers: '+JSON.stringify(desktop));
    console.log('working-plan browser: old grouped-header heuristic reproduced a '+legacy.maxWidth+' cap; fixed table uses '+Math.round(desktop.card)+'px at '+desktop.viewport+'px. Typography is 16px comfortable / 15px compact; mobile scrolling, pinned staff, training overlays and saved-plan immutability passed.');
  }finally{
    try{if(browser)await browser.close();}
    finally{if(server.listening)await new Promise(resolve=>server.close(resolve));}
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
