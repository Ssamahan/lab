'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {w,dom}=await boot('#/roster');try{
 const S=w.LS.store,U=w.LSU,db=S.db(),doc=w.document,UI=w.LS.ui;w.LS.sync.stopLive();w.LS.auth.guard=()=>true;U.todayISO=()=> '2027-01-01';db.leaves=[];db.trainings=[];db.workingPlans={};
 const people=S.activeStaff(),aurelie=people.find(s=>s.id==='s4'),cl=people.find(s=>/jeanne claudine/i.test(s.name)),die=people.find(s=>/dieudonne/i.test(s.name)),patrick=people.find(s=>/patrick/i.test(s.name)),bern=people.find(s=>/bernadette/i.test(s.name));assert(aurelie&&cl&&die&&patrick&&bern);
 const decdates=['2026-12-07','2026-12-09','2027-01-02','2027-01-03'];
 const dr=people.map(s=>({id:s.id,name:s.name,codes:decdates.map((d,i)=>i===0&&s.id===cl.id||i===1&&s.id===die.id||i===2&&s.id===patrick.id||i===3&&s.id===bern.id?'2C':'D')}));
 const dates=['2027-01-02','2027-01-05','2027-01-06','2027-01-07','2027-01-08','2027-01-09','2027-01-10','2027-01-11'];
 const rows=people.map(s=>({id:s.id,name:s.name,codes:dates.map(()=> 'D')}));db.workingPlans['2026-12']={primary:{dates:decdates,staff:dr,meta:{}},versions:[]};db.workingPlans['2027-01']={primary:{dates,staff:rows,meta:{}},versions:[]};
 const before=JSON.stringify(db.workingPlans),host=doc.querySelector('#roBody').parentElement;w.LS.modules.roster.render(host,{tab:'grid',month:'2027-01'});
 let card=doc.querySelector('[data-second-call]'),history=card.querySelector('[data-second-call-history]');const h=history.textContent;assert(h.includes(cl.name+' · 1 recorded'));assert(h.includes(die.name+' · 1 recorded'));assert(h.includes(patrick.name+' · 0 recorded'));assert(h.includes(bern.name+' · 1 recorded'));
 let buttons=[...card.querySelectorAll('[data-second-call-review]')];assert(buttons.length>=7);const proposed=buttons.map(b=>rows[+b.dataset.secondCallReview].name);assert(!proposed.includes(aurelie.name));assert.notEqual(proposed[0],cl.name);assert.notEqual(proposed[0],die.name);assert.notEqual(proposed[1],bern.name);assert.equal(new Set(proposed.slice(1,8)).size,7);assert(proposed.includes(people.find(x=>/kelvin/i.test(x.name)).name));assert.equal(JSON.stringify(db.workingPlans),before);
 const ai=rows.findIndex(x=>x.id===aurelie.id);doc.querySelector('[data-cell="'+ai+'-1"]').click();await wait(20);let modal=doc.querySelector('.modal-scrim:last-child');modal.querySelector('[data-code="2C"]').click();await wait(20);assert(modal.querySelector('[data-off-error]').textContent.includes('Aurelie'));assert.equal(rows[ai].codes[1],'D');w.LS.ui.closeTop();
 UI.confirm=async()=>true;const b=doc.querySelector('[data-date="2027-01-05"][data-second-call-review]'),sel=rows[+b.dataset.secondCallReview];b.click();await wait(50);assert.equal(sel.codes[1],'2C');history=doc.querySelector('[data-second-call-history]');assert([...history.querySelectorAll('li')].some(li=>li.textContent.includes(sel.name)&&li.textContent.includes('5 Jan 2027')));assert.equal(dr.find(x=>x.id===cl.id).codes[0],'2C');
 console.log('second-call210: cross-month recorded history, spillover authority, inclusive rotation, Aurelie exclusion and review passed');
 }finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
