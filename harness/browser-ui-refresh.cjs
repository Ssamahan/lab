'use strict';
/* Browser regression checks and viewport captures for the refreshed mobile UI. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const OUT=path.resolve(__dirname,'../deliverables/ui-refresh');
const BASE=(process.env.UI_BASE_URL||'http://127.0.0.1:4173').replace(/\/$/,'');
const SESSION=JSON.stringify({userId:'u1',started:Date.now(),last:Date.now(),expires:Date.now()+86400000,persist:true,method:'password'});
const widths=[360,412,1280];
const heightFor=w=>w<600?900:920;
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
  const errors=[];
  try{
    const context=await browser.newContext({viewport:{width:360,height:900},deviceScaleFactor:1});
    await context.addInitScript(s=>{try{localStorage.setItem('labSystems.session.v2',s);}catch(e){}},SESSION);
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(m.text());});
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());

    const open=async route=>{
      await page.goto(BASE+'/#/'+route,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.LS&&window.LS.store&&window.LS.shell,{timeout:20000});
      await page.waitForTimeout(180);
    };
    const capture=async(name,fullPage=false)=>{
      await page.evaluate(()=>document.querySelectorAll('.toast').forEach(node=>node.remove()));
      await page.waitForTimeout(180);
      await page.screenshot({path:path.join(OUT,name),fullPage,animations:'disabled'});
    };
    const pageWidth=async()=>page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,
      document:document.documentElement.scrollWidth,
      page:document.getElementById('page')?.scrollWidth||0
    }));

    await open('dash');
    await page.waitForSelector('[data-block="kpis"][data-state="ready"]',{timeout:20000});
    await page.evaluate(()=>{
      const SY=LS.sync;
      SY.stopLive();
      SY.configured=()=>true;
      SY.pendingInfo=()=>({waiting:true,count:2,lastError:'Network unavailable',retryIn:0,running:false,live:false});
      SY.badge=()=>({tone:'failed',label:'Failed',cause:'Network unavailable.',gaveUp:true,queued:2,lastSyncedAt:null});
      LS.shell.updateNet();
      LS.modules.dash.render(document.getElementById('page'),{});
    });
    await page.waitForSelector('[data-cc-retry]:not([hidden])');
    for(const width of widths){
      await page.setViewportSize({width,height:heightFor(width)});
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';window.scrollTo({top:0,behavior:'instant'});document.getElementById('bottomNav')?.classList.remove('is-hidden');});
      await page.waitForTimeout(240);
      const facts=await page.evaluate(()=>{
        const quick=document.querySelector('.cc-quick');
        const labels=[...document.querySelectorAll('#bottomNav .bnav-item .lbl')];
        return {
          overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
          shellChipVisible:!document.getElementById('syncChip').hidden,
          retryButtons:document.querySelectorAll('[data-cc-retry]:not([hidden]), #syncChip:not([hidden])').length,
          quickPosition:quick&&getComputedStyle(quick).position,
          labelsVisible:getComputedStyle(labels[0]).display!=='none'&&labels.every(x=>x.textContent.trim()),
          navVisible:getComputedStyle(document.getElementById('bottomNav')).display!=='none'
        };
      });
      assert.equal(facts.overflow,false,`Command Center horizontal overflow at ${width}: ${JSON.stringify(facts)}`);
      assert.equal(facts.shellChipVisible,false,`duplicate shell sync chip visible at ${width}`);
      assert.equal(facts.retryButtons,1,`expected exactly one retry surface at ${width}`);
      assert.equal(facts.quickPosition,'static',`quick actions must stay in flow at ${width}`);
      if(width<=980) assert(facts.labelsVisible&&facts.navVisible,`labelled bottom navigation missing at ${width}`);
      await capture(`command-center-sync-${width}.png`);

      await page.evaluate(()=>{
        document.documentElement.style.scrollBehavior='auto';
        document.querySelector('.cc-quick')?.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});
        const nav=document.getElementById('bottomNav');
        if(nav) nav.classList.remove('is-hidden');
      });
      await page.waitForTimeout(180);
      if(width<=980) await page.evaluate(()=>{
        const nav=document.getElementById('bottomNav');
        if(nav){nav.classList.remove('is-hidden');nav.style.transform='none';nav.style.transition='none';}
      });
      if(width<=980){
        const actionFacts=await page.evaluate(()=>{
          const a=document.querySelector('.cc-quick').getBoundingClientRect(),b=document.getElementById('bottomNav').getBoundingClientRect();
          return {overlap:a.bottom>b.top&&a.top<b.bottom,visible:a.top>=0&&a.bottom<=innerHeight};
        });
        assert.equal(actionFacts.overlap,false,`quick actions overlap the tab bar at ${width}`);
        assert.equal(actionFacts.visible,true,`quick actions did not scroll into view at ${width}: ${JSON.stringify(actionFacts)}`);
      }
      await capture(`command-center-actions-${width}.png`);
      console.log(`Command Center ${width}px: one sync retry, inline actions, labelled phone navigation`);
    }

    await open('pbf');
    await page.waitForSelector('#pbfBody');
    await page.evaluate(async()=>{
      const S=LS.store,P=LS.modules.pbf,db=S.db();
      db.pbfVisits=[];db.pbfSchedule=[];
      const name=(db.catalog.healthCenters||[]).map(x=>x.name).find(n=>!/ruli\s*dh/i.test(n));
      const questions=P.questions();
      db.pbfVisits.push({id:'ui-refresh-scorecard',hcName:name,date:'2026-10-01',quarter:'Q1',fy:'2026-2027',assessor:'UI refresh',
        qids:questions.map(q=>q.id),answers:Object.fromEntries(questions.map(q=>[q.id,q.max]))});
      await LS.shell.route();
    });
    await page.waitForSelector('.pbf-trend-baseline');
    assert.equal(await page.locator('.pbf-unvisited-list').getAttribute('open'),null,'unvisited centres start collapsed');
    assert.equal(await page.locator('.pbf-method-note details').getAttribute('open'),null,'method details start collapsed');
    for(const width of widths){
      await page.setViewportSize({width,height:heightFor(width)});
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';(document.querySelector('#pbfTrend')?.closest('.card')||document.querySelector('#pbfTrend'))?.scrollIntoView({behavior:'instant',block:'start'});});
      const metrics=await pageWidth();
      assert(metrics.document<=width+1,`PBF page overflow at ${width}: ${JSON.stringify(metrics)}`);
      await capture(`pbf-trend-${width}.png`);
      console.log(`PBF trend ${width}px: baseline and no page-level horizontal overflow`);
    }

    await open('quality');
    await page.waitForSelector('#qTrend .path-line',{timeout:20000});
    const qPath=await page.locator('#qTrend .path-line').first().getAttribute('d');
    assert(!/\sC/.test(qPath)&&/\sL/.test(qPath),'Quality chart should use straight observed segments');
    for(const width of widths){
      await page.setViewportSize({width,height:heightFor(width)});
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';(document.querySelector('#qTrend')?.closest('.card')||document.querySelector('#qTrend'))?.scrollIntoView({behavior:'instant',block:'start'});});
      const metrics=await pageWidth();
      assert(metrics.document<=width+1,`Quality page overflow at ${width}: ${JSON.stringify(metrics)}`);
      await capture(`quality-trend-${width}.png`);
      console.log(`Quality trend ${width}px: straight line, page width contained`);
    }

    await open('training?tab=fifo');
    await page.waitForSelector('#trYears .path-line',{timeout:20000});
    const tPath=await page.locator('#trYears .path-line').first().getAttribute('d');
    assert(!/\sC/.test(tPath)&&/\sL/.test(tPath),'Training chart should use straight observed segments');
    for(const width of widths){
      await page.setViewportSize({width,height:heightFor(width)});
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';(document.querySelector('#trYears')?.closest('.card')||document.querySelector('#trYears'))?.scrollIntoView({behavior:'instant',block:'start'});});
      const metrics=await pageWidth();
      assert(metrics.document<=width+1,`Training page overflow at ${width}: ${JSON.stringify(metrics)}`);
      await capture(`training-trend-${width}.png`);
      console.log(`Training chart ${width}px: straight line, page width contained`);
    }

    const now=await page.evaluate(()=>LSU.todayISO());
    const month=now.slice(0,7);
    await open(`roster?tab=grid&month=${month}`);
    await page.waitForSelector('[data-view="grid"]',{timeout:20000});
    await page.evaluate(async(month)=>{
      const S=LS.store,U=LSU,db=S.db();
      const [y,m]=month.split('-').map(Number),count=new Date(Date.UTC(y,m,0)).getUTCDate();
      const dates=Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
      const staff=S.activeStaff().slice(0,5);
      db.workingPlans[month]={primary:{dates,staff:staff.map(p=>({id:p.id,name:p.name,codes:dates.map((_,i)=>i%7===0?'N':'D')})),meta:{generated:true}}};
      await LS.shell.route();
    },month);
    await page.waitForSelector('.plan-fit .dt-scroll',{timeout:20000});
    await page.setViewportSize({width:360,height:heightFor(360)});
    await page.waitForSelector('.plan-scroll-hint');
    for(const width of widths){
      await page.setViewportSize({width,height:heightFor(width)});
      await page.waitForTimeout(120);
      const facts=await page.evaluate(()=>{
        const region=document.querySelector('.plan-fit .dt-scroll');
        return {document:document.documentElement.scrollWidth,client:region.clientWidth,scroll:region.scrollWidth,
          sticky:getComputedStyle(document.querySelector('.plan-fit .staff-cell')).position,
          hint:getComputedStyle(document.querySelector('.plan-scroll-hint')).display};
      });
      assert(facts.document<=width+1,`Working plan page overflow at ${width}: ${JSON.stringify(facts)}`);
      if(width<=820){assert(facts.scroll>facts.client,'month dates should scroll inside the plan region');assert.equal(facts.sticky,'sticky');assert.notEqual(facts.hint,'none');}
      await capture(`working-plan-month-${width}.png`);
      console.log(`Working plan ${width}px: contained month grid${width<=820?' with pinned staff and swipe hint':''}`);
    }

    if(errors.length) throw new Error('browser errors: '+errors.join(' | '));
    await context.close();
    console.log(`\nViewport captures written to ${path.relative(path.resolve(__dirname,'..'),OUT)}`);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
