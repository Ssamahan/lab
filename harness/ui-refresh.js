'use strict';
/* Regression checks for the screenshot-driven mobile navigation, sync, PBF,
   chart-line and working-plan improvements. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {boot,ok,done}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const {w,dom,go,errors}=await boot('#/dash');
  try{
    const d=w.document, root=d.getElementById('page'), S=w.LS.store, SY=w.LS.sync;
    const labels=[...d.querySelectorAll('#bottomNav .bnav-item .lbl')].map(x=>x.textContent.trim());
    assert.deepEqual(labels,['Operations','Scheduling','Quality','People','PBF','More']);
    ok(true,'mobile destinations have visible names');

    const saved={configured:SY.configured,pendingInfo:SY.pendingInfo,badge:SY.badge};
    SY.configured=()=>true;
    SY.pendingInfo=()=>({waiting:true,count:1,lastError:'connection timeout',retryIn:0,running:false,live:false});
    SY.badge=()=>({tone:'failed',label:'Failed',cause:'Connection timed out.',gaveUp:true,queued:1,lastSyncedAt:null});
    w.LS.shell.updateNet();
    w.LS.modules.dash.render(root,{});
    await wait(100);
    assert.equal(d.getElementById('syncChip').hidden,true,'shared-shell chip is suppressed on the Command Center');
    assert.equal(root.querySelectorAll('.cc-retry:not([hidden])').length,1,'Command Center retains one retry action');
    assert.equal(d.querySelectorAll('#syncChip:not([hidden]), .cc-retry:not([hidden])').length,1,'only one visible retry surface remains');
    ok(true,'sync failure is represented once on the Command Center');
    const syncCss=fs.readFileSync(path.resolve(__dirname,'../assets/css/command-center.css'),'utf8');
    assert.doesNotMatch(syncCss,/\.cc-sync\[data-tone="syncing"\][^{]*\{[^}]*animation\s*:/,'syncing dot must not animate or blink');
    assert.doesNotMatch(syncCss,/@keyframes\s+cc-pulse\b/,'obsolete pulse animation is removed');
    ok(true,'sync status stays static instead of blinking');
    await go('#/quality');
    assert.equal(d.getElementById('syncChip').hidden,false,'shared-shell chip returns on other routes');
    Object.assign(SY,saved);

    const host=d.createElement('div');
    w.LS.charts.line(host,{id:'straight-line-test',height:160,labels:['A','B','C'],smooth:false,
      series:[{name:'Observed',color:'#123456',area:false,values:[12,44,21]}]});
    const chartPath=host.querySelector('.path-line').getAttribute('d');
    assert.match(chartPath,/\sL/,'linear chart path contains measured point-to-point segments');
    assert.doesNotMatch(chartPath,/\sC/,'linear chart path does not synthesize cubic curves');
    ok(true,'chart renderer supports non-smoothed observation lines');
    const qualityPath=d.querySelector('#qTrend .path-line')?.getAttribute('d')||'';
    assert.match(qualityPath,/\sL/); assert.doesNotMatch(qualityPath,/\sC/);
    await go('#/training');
    const trainingPath=d.querySelector('#trYears .path-line')?.getAttribute('d')||'';
    assert.match(trainingPath,/\sL/); assert.doesNotMatch(trainingPath,/\sC/);
    ok(true,'Quality and Training trend charts use straight segments');

    await go('#/pbf');
    const P=w.LS.modules.pbf, db=S.db();
    const centres=(db.catalog.healthCenters||[]).map(x=>x.name).filter(n=>!/^\s*ruli\s*dh\b/i.test(n));
    assert(centres.length>=2,'PBF fixture has at least two centres');
    db.pbfVisits=[];
    const questions=P.questions();
    db.pbfVisits.push({id:'ui-refresh-scorecard',hcName:centres[0],date:'2026-10-01',quarter:'Q1',fy:'2026-2027',
      assessor:'UI refresh test',qids:questions.map(q=>q.id),answers:Object.fromEntries(questions.map(q=>[q.id,q.max]))});
    await go('#/pbf');
    assert(d.querySelector('.pbf-method-note'),'index calculation has a compact method note');
    assert.equal(d.querySelector('.pbf-method-note details').open,false,'scoring explanation is available but collapsed by default');
    assert(d.querySelector('.pbf-trend-baseline'),'single-quarter result is described as a baseline, not a trend');
    const group=d.querySelector('.pbf-unvisited-list');
    assert(group,'centres without a recorded supervision are grouped');
    assert.equal(group.open,false,'unvisited-centre details do not crowd the default table');
    const unvisitedCount=P.list().filter(r=>!r.visits&&r.state&&r.state.key==='due').length;
    assert.equal(group.querySelectorAll('[data-pbf-row]').length,unvisitedCount,'every unvisited centre remains individually openable');
    const target=group.querySelector('.pbf-unvisited-row b').textContent;
    const search=d.querySelector('#pbfSearch'); search.value=target; search.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert(d.querySelector('.pbf-unvisited-list').open,'searching for an unvisited centre opens its grouped results');
    ok(true,'PBF baseline, formula disclosure and searchable unvisited-centre group render correctly');

    const month=w.LSU.todayISO().slice(0,7), [year,mo]=month.split('-').map(Number);
    const days=new Date(Date.UTC(year,mo,0)).getUTCDate();
    const dates=Array.from({length:days},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
    const staff=S.activeStaff().slice(0,2);
    db.workingPlans[month]={primary:{dates,staff:staff.map(p=>({id:p.id,name:p.name,codes:dates.map(()=> 'D')})),meta:{generated:true}}};
    await go('#/roster?tab=grid&month='+month);
    const region=d.querySelector('.plan-fit .dt-scroll[role="region"]');
    assert(region&&region.getAttribute('tabindex')==='0','month grid has a keyboard-accessible scroll region');
    assert(d.querySelector('.plan-scroll-hint'),'mobile month grid explains horizontal navigation');
    assert.equal(d.querySelectorAll('.plan-fit tbody tr').length,staff.length,'the full month and staff rows are retained');
    ok(true,'working-plan month grid exposes an accessible, contained scroll region');
    assert.equal(errors.length,0,'no jsdom runtime errors: '+errors.join(' | '));
    done('ui-refresh');
  }finally{await wait(100);dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
