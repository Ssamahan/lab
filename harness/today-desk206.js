'use strict';
/* The Today panel and attention strip count only what the register says: a plan that covers
   today decides the source line, second call reads as second call, overdue referrals and
   at-risk stock surface as chips, and the register is one tap away. */
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {w,dom}=await boot('#/dash');try{
  const doc=w.document,S=w.LS.store;w.LS.sync.stopLive();
  const original={planCovers:S.planCovers,activeStaff:S.activeStaff,shiftState:S.shiftState,sampleStats:S.sampleStats,stockOverview:S.stockOverview};
  const root=doc.querySelector('#app [data-module="dash"]')||doc.querySelector('#app');
  const render=()=>{ w.LS.modules.dash.render(root,{}); return new Promise(r=>setTimeout(r,150)); };
  S.planCovers=()=>true;S.activeStaff=()=>[{id:'a',name:'A',role:'Tech',post:'Bench'},{id:'b',name:'B',role:'Tech',post:'Bench'},{id:'c',name:'C',role:'Tech',post:'Reception'}];
  S.shiftState=staff=>staff.id==='a'?{kind:'day',source:'plan',label:'Day'}:staff.id==='b'?{kind:'secondcall',source:'plan',label:'Second call'}:{id:'c',kind:'night',source:'plan',label:'Night'};
  S.sampleStats=()=>({...original.sampleStats(),overdue:3,active:5});S.stockOverview=()=>[{id:'x',name:'Reagent',low:true,expiring:false},{id:'y',name:'Slide',low:false,expiring:true}];
  await render();
  const today=root.querySelector('[data-block="today"]').textContent;
  assert.match(today,/from the working plan/,'plan-covered day says so');
  assert.match(today,/On duty by post\s*2/,'one day shift and one night shift are on duty');
  assert.match(today,/Bench\s*1/,'head-count by post');assert.match(today,/Reception\s*1/);
  assert.match(today,/Night duty\s*1/);assert.match(today,/C/,'the person on nights is named');
  const second=root.querySelector('[data-duty-kind="secondcall"]');assert(second&&second.textContent.includes('Second call · at home'));assert(!second.textContent.includes('On day duty'));
  const chip=root.querySelector('[data-attention="samples"]');assert(chip&&chip.querySelector('b').textContent==='3'&&chip.getAttribute('href')==='#/samples?filter=overdue','overdue referrals chip links to the filtered register');
  const stock=root.querySelector('[data-kpi="stock"]');assert.match(stock.textContent,/Stock at risk\s*2\s*items\s*1 low · 1 expiring/);
  const referral=root.querySelector('[data-quick="referral"]');assert(referral&&referral.getAttribute('href')==='#/samples?new=1','new referral is one tap away');
  S.planCovers=()=>false;S.stockOverview=()=>[];
  await render();
  assert.match(root.querySelector('[data-block="today"]').textContent,/no working plan covers today/,'a day without a plan is stated, not inferred');
  assert.match(root.querySelector('[data-kpi="stock"]').textContent,/No data yet/,'no stock list means no data, never zero');
  assert(!root.querySelector('[data-attention="stock"]'),'no stock chip without a count');
  Object.assign(S,original);console.log('today-desk206: accurate duty counts by post, night duty, stated plan source, attention signals, no-data states and register links passed');
 }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
