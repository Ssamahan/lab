'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {w,go,dom,errors}=await boot('#/dash');try{
 const S=w.LS.store;w.LS.sync.stopLive();
 S.db().trainingExpenses=[
  {id:'one',title:'Long laboratory quality training session',start:'2026-01-02',expenses:[{cat:'Transport',amount:1000},{cat:'Meal',amount:500},{cat:'Other',amount:900,deleted:true}],reimbursements:[{source:'Partner',amount:1000}]},
  {id:'two',title:'Second session',start:'2026-02-01',expenses:[{cat:'Transport',amount:500}],reimbursements:[{source:'Partner',amount:900}]},
  {id:'empty',title:'Empty session',start:'2026-03-01',expenses:[],reimbursements:[]},
  {id:'deleted',deleted:true,title:'Deleted session',start:'2026-03-01',expenses:[{cat:'Transport',amount:99999}]}
 ];
 const before=JSON.stringify(S.db().trainingExpenses),queue=S.pendingChanges();
 await go('#/revenue');w.document.querySelector('[data-finance-tab="training"]').click();
 const root=w.document.querySelector('#app'),text=root.textContent;
 assert.match(text,/95% of recorded expenses/);assert.match(text,/Uncovered expenses/);assert.match(text,/500 RWF across 1 session/);assert.match(text,/Expenses by category/);assert.match(text,/Largest uncovered sessions/);assert.match(text,/not payment date/);
 assert.match(root.querySelector('[data-rev="empty"]').textContent,/no amounts/);assert.match(root.querySelector('[data-rev="one"]').textContent,/uncovered/);assert.match(root.querySelector('[data-rev="two"]').textContent,/covered/);assert(!root.querySelector('[data-rev="deleted"]'));
 assert(root.querySelector('.training-map-section')&&!root.querySelector('.training-map-section').open);assert(root.querySelector('.revenue-ledger [data-label="Expenses · RWF"]'));
 assert.equal(JSON.stringify(S.db().trainingExpenses),before);assert.equal(S.pendingChanges(),queue);assert.equal(errors.length,0,errors.join(' | '));console.log('revenue-analysis221: totals, uncovered gap, deleted records, honest month labels, mobile cards and unchanged data passed');
 }finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1});
