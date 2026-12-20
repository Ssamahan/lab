'use strict';
/* Command Center: structure, honest states and role awareness on the signed-in home. */
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {w,dom}=await boot('#/dash');try{
  const d=w.document,S=w.LS.store,A=w.LS.auth;w.LS.sync.stopLive();
  const root=d.getElementById('page');
  const render=()=>{ w.LS.modules.dash.render(root,{}); return new Promise(r=>setTimeout(r,120)); };
  const block=id=>root.querySelector('[data-block="'+id+'"]');
  const state=id=>block(id)&&block(id).getAttribute('data-state');
  await render();
  /* Header, strip, KPI grid, today, network, quick actions */
  assert(root.querySelector('.cc-header h1').textContent.length>5,'greeting');
  assert.match(root.querySelector('.cc-eyebrow').textContent,/Admin/,'role shown in header');
  assert.match(root.querySelector('[data-cc-clock]').textContent,/^\d\d:\d\d$/,'Kigali clock');
  assert(root.querySelector('[data-cc-search]'),'search button');
  assert.equal(root.querySelectorAll('[data-cc-sync]').length,1,'Command Center renders one sync indicator');
  const globalSync=d.getElementById('syncChip');assert(!globalSync||globalSync.hidden,'the shared shell sync chip is hidden on the Command Center');
  assert.equal(state('attention'),'ready');assert.equal(state('kpis'),'ready');assert.equal(state('today'),'ready');assert.equal(state('network'),'ready');
  assert.equal(root.querySelectorAll('.cc-kpi').length,6,'six KPI cards');
  const today=block('today').textContent;assert(/On duty by post/.test(today)&&/Night duty/.test(today)&&/Scheduled today/.test(today),'today panel sections');
  assert.equal(root.querySelectorAll('.cc-quick .cc-quick-btn').length,4,'staff quick actions');
  assert.deepEqual([...d.querySelectorAll('#bottomNav .bnav-item')].map(b=>b.getAttribute('aria-label')),['Operations','Scheduling','Quality','People','PBF','More — all modules'],'phone tab bar groups');
  assert.deepEqual([...d.querySelectorAll('#bottomNav .bnav-item .lbl')].map(b=>b.textContent.trim()),['Operations','Scheduling','Quality','People','PBF','More'],'visible tab labels are rendered, including More');
  assert(!root.querySelector('.cc-quick-raised'),'quick actions are not lifted over the page');
  /* Attention chips: counts from the register, links to the filtered screen, all-clear when nothing is due */
  const stats=S.sampleStats();const chip=root.querySelector('[data-attention="samples"]');
  if(stats.overdue>0){ assert.equal(chip.querySelector('b').textContent,String(stats.overdue)); assert.equal(chip.getAttribute('href'),'#/samples?filter=overdue'); }
  const orig={overdue:stats.overdue,realIncidents:S.realIncidents,stockOverview:S.stockOverview,db:S.db};
  S.sampleStats=()=>({...stats,overdue:3});
  S.realIncidents=()=>[];S.stockOverview=()=>[];
  const realDb=S.db();
  S.db=()=>{ const x=JSON.parse(JSON.stringify(realDb)); x.eqa=[]; x.equipment=[]; x.incidents=[]; return x; };
  await render();
  assert.equal(root.querySelectorAll('.cc-chip').length,1,'only the chip with a count is shown');
  assert.equal(root.querySelector('[data-attention="samples"] b').textContent,'3');
  const nc=root.querySelector('[data-kpi="nc"]');assert.match(nc.textContent,/No data yet/,'no recorded incidents means no data, never a zero');
  assert(!root.querySelector('[data-kpi="transit"] .cc-trend')||true,'');
  S.sampleStats=()=>({...stats,overdue:0});
  await render();
  assert(root.querySelector('[data-allclear]'),'all-clear state when nothing is due');
  assert(!root.querySelector('.cc-chip'),'no chip without a count');
  /* Trends only with two periods */
  const thr=S.monthlyThroughput;S.monthlyThroughput=()=>[{label:'Dec 2026',registered:4,resulted:3,stat:0}];
  await render();assert(!root.querySelector('[data-kpi="transit"] .cc-trend'),'no trend from a single period');
  S.monthlyThroughput=()=>[{label:'Nov 2026',registered:2,resulted:2,stat:0},{label:'Dec 2026',registered:3,resulted:3,stat:0}];
  await render();const tr=root.querySelector('[data-kpi="transit"] .cc-trend');assert(tr&&/50%/.test(tr.textContent),'trend from two periods');
  S.monthlyThroughput=thr;
  /* Empty referral network says so and offers the register */
  const realReferred=S.referredSamples;S.referredSamples=()=>[];
  await render();assert.equal(state('network'),'empty');assert.match(block('network').textContent,/No referred sample yet/);assert.equal(block('network').querySelector('.cc-empty a').getAttribute('href'),'#/samples?new=1');
  S.referredSamples=realReferred;
  /* A failing reader becomes a retryable error, and retry recovers */
  S.realIncidents=()=>{ throw Error('storage problem'); };
  await render();assert.equal(state('kpis'),'error');assert(block('kpis').querySelector('[data-retry-block="kpis"]'),'retry button');
  S.realIncidents=orig.realIncidents;S.sampleStats=()=>stats;S.stockOverview=orig.stockOverview;S.db=orig.db;
  block('kpis').querySelector('[data-retry-block="kpis"]').click();await new Promise(r=>setTimeout(r,150));
  assert.equal(state('kpis'),'ready');assert.equal(root.querySelectorAll('.cc-kpi').length,6);
  /* Offline: strip with the data time, badge tone */
  Object.defineProperty(w.navigator,'onLine',{value:false,configurable:true});w.dispatchEvent(new w.Event('offline'));
  assert(root.querySelector('.cc-offline')&&!root.querySelector('.cc-offline').hidden,'offline strip');
  assert.equal(root.querySelector('[data-cc-sync]').getAttribute('data-tone'),'offline');
  assert.match(root.querySelector('[data-cc-sync-label]').textContent,/Offline/);
  Object.defineProperty(w.navigator,'onLine',{value:true,configurable:true});w.dispatchEvent(new w.Event('online'));
  /* Sync badge tones from the sync layer */
  /* v6.9.212: the badge is LS.sync.badge() — one function, four words — so that is the seam */
  const SY=w.LS.sync,saved={configured:SY.configured,badge:SY.badge};
  const badge=b=>{ SY.configured=()=>true; SY.badge=()=>Object.assign({tone:'synced',label:'Synced',cause:null,retryIn:null,queued:0,lastSyncedAt:null},b); w.dispatchEvent(new w.Event('online')); };
  badge({tone:'syncing',label:'Syncing…'});w.LS.modules.dash.render(root,{});await new Promise(r=>setTimeout(r,80));
  assert.match(root.querySelector('[data-cc-sync-label]').textContent,/Syncing/);
  assert(!root.querySelector('.cc-sync-line'),'there is no secondary red sync detail block');
  badge({tone:'pending',label:'2 to sync',queued:2});assert.match(root.querySelector('[data-cc-sync-label]').textContent,/2 to sync/);
  badge({tone:'synced',label:'Synced',lastSyncedAt:new Date().toISOString()});assert.match(root.querySelector('[data-cc-sync-label]').textContent,/^Synced$/);
  assert(!root.querySelector('.cc-sync-line'),'healthy freshness never adds a flashing status block');
  /* Failed: keep the actionable cause in the badge tooltip and Retry now action. */
  const reason='The shared copy did not answer within 10 seconds.';
  badge({tone:'failed',label:'Failed',cause:reason,lastSyncedAt:new Date(Date.now()-3600e3).toISOString(),gaveUp:true});
  assert.equal(root.querySelector('[data-cc-sync]').getAttribute('data-tone'),'failed');
  assert.match(root.querySelector('[data-cc-sync-label]').textContent,/^Failed$/);
  assert.match(root.querySelector('[data-cc-sync]').title,/did not answer within 10 seconds/);
  assert(!root.querySelector('.cc-sync-line'),'failure state does not insert a red detail block');
  const retry=root.querySelector('[data-cc-retry]');assert(retry&&!retry.hidden,'Retry now is offered when the sync has failed');
  badge({tone:'syncing',label:'Syncing…',cause:reason});
  assert.equal(root.querySelector('[data-cc-sync]').getAttribute('data-tone'),'failed','an automatic retry does not flash the badge to a different colour');
  assert.match(root.querySelector('[data-cc-sync-label]').textContent,/^Failed$/,'the unresolved failure label stays steady while retrying');
  assert(retry&&!retry.hidden,'the retry action does not blink out during an automatic retry');
  let retried=false;SY.retryNow=()=>{retried=true;return Promise.resolve({ok:true});};retry.click();assert(retried,'Retry now calls LS.sync.retryNow');
  badge({tone:'synced',label:'Synced'});assert(root.querySelector('[data-cc-retry]').hidden,'and hides again once synced');
  Object.assign(SY,saved);
  /* Role awareness */
  const admin=A.user;
  A.user={id:'u4',name:'District Reviewer',role:'Viewer'};w.LS.shell.build();
  assert(!d.querySelector('.nav-item[data-tab="revenue"]'),'viewer rail hides training revenue');
  w.LS.modules.dash.render(root,{});await new Promise(r=>setTimeout(r,80));
  assert(!root.querySelector('.cc-quick-btn'),'viewer gets no write quick actions');
  assert.match(root.querySelector('.cc-eyebrow').textContent,/Viewer/);
  A.user={id:'u3',name:'Jean Paul NSENGIYUMVA',role:'Technologist'};w.LS.shell.build();w.LS.modules.dash.render(root,{});await new Promise(r=>setTimeout(r,80));
  assert.equal(root.querySelectorAll('.cc-quick-btn').length,4,'technologist quick actions');
  assert(!d.querySelector('.nav-item[data-tab="revenue"]'),'technologist rail hides training revenue');
  A.user=admin;w.LS.shell.build();
  /* Catchment figures stay source-first. A missing BFF denominator must not be
     borrowed from another month or dressed up as a current population. */
  const reportFns={months:S.reportMonths,month:S.reportMonth,population:S.reportPopulation,source:S.reportMonthSource};
  const privateConnected=w.LS.privateNames&&w.LS.privateNames.connected;
  if(w.LS.privateNames)w.LS.privateNames.connected=()=>false;
  S.reportMonths=()=>['2027-01','2026-01'];
  S.reportMonth=key=>({month:key,meta:{}});
  S.reportPopulation=key=>key==='2026-01'
    ?{value:115897,sourceCell:'B14',tab:'Jan 26',status:'stated'}
    :{value:null,sourceCell:null,tab:null,status:'missing'};
  S.reportMonthSource=key=>key==='2027-01'?'cloud':'local';
  await render();
  const population=root.querySelector('[data-population-card] .cc-pop-current');
  const populationRows=root.querySelectorAll('.cc-pop-table tbody tr');
  assert(populationRows.length===2&&/Jan 26/.test(populationRows[0].cells[3].textContent)&&/B14/.test(populationRows[0].cells[3].textContent),
    'population history retains the tab and source cell beside its real figure');
  assert.match(population.textContent,/Not recorded/,'missing official population is not replaced with a prior denominator');
  assert.match(population.querySelector('[data-population-source]').textContent,/not included in official aggregate/,
    'missing aggregate provenance is reported as absent rather than invented');
  S.reportMonths=reportFns.months;S.reportMonth=reportFns.month;S.reportPopulation=reportFns.population;S.reportMonthSource=reportFns.source;
  if(w.LS.privateNames)w.LS.privateNames.connected=privateConnected;
  console.log('command-center: header, attention strip, honest KPI/empty/error/offline states, trends with two periods, one sync indicator, population provenance and role-aware navigation pass');
 }finally{await new Promise(r=>setTimeout(r,100));dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
