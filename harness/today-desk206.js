'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {w,dom}=await boot('#/dash');try{
 const doc=w.document,S=w.LS.store;w.LS.sync.stopLive();
 const original={planCovers:S.planCovers,activeStaff:S.activeStaff,shiftState:S.shiftState,sampleStats:S.sampleStats,stockTrend:S.stockTrend};
 S.planCovers=()=>true;S.activeStaff=()=>[{id:'a',name:'A',role:'Tech'},{id:'b',name:'B',role:'Tech'},{id:'c',name:'C',role:'Tech'}];
 S.shiftState=staff=>staff.id==='a'?{kind:'day',source:'plan',label:'Day'}:staff.id==='b'?{kind:'secondcall',source:'plan',label:'Second call'}:{kind:'off',source:'plan',label:'Off'};
 S.sampleStats=()=>({...original.sampleStats(),overdue:3,active:5});S.stockTrend=()=>[{low:true},{low:false}];
 const root=doc.querySelector('#app [data-module="dash"]')||doc.querySelector('#app');w.LS.modules.dash.render(root,{});
 let desk=root.querySelector('[data-today-desk]');assert(desk);assert.match(desk.querySelector('[data-desk="staff"]').textContent,/1on day duty/);assert.match(desk.textContent,/1 on second call/);assert.match(desk.querySelector('[data-desk="referrals"]').textContent,/3past target/);assert.match(desk.querySelector('[data-desk="stock"]').textContent,/1at reorder level/);assert.equal(desk.querySelector('[data-desk="staff"]').getAttribute('href'),'#/roster');assert.equal(desk.querySelector('[data-desk="referrals"]').getAttribute('href'),'#/samples');assert.equal(desk.querySelector('[data-desk="stock"]').getAttribute('href'),'#/stock');
 const second=root.querySelector('[data-duty-kind="secondcall"]');assert(second&&second.textContent.includes('Second call · at home'));assert(!second.textContent.includes('On day duty'));
 S.planCovers=()=>false;S.stockTrend=()=>[];w.LS.modules.dash.render(root,{});desk=root.querySelector('[data-today-desk]');assert.match(desk.querySelector('[data-desk="staff"]').textContent,/no plan/);assert.match(desk.querySelector('[data-desk="stock"]').textContent,/no stock list/);assert(root.querySelector('[data-hero-register]'));assert(root.querySelector('#dashFlow'));
 Object.assign(S,original);console.log('today-desk206: accurate day/standby counts, attention signals, no-data states and register links passed');
 }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
