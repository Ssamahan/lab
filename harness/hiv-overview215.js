'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{const {dom,w}=await boot('#/reports');try{const S=w.LS.store;w.LS.sync.stopLive();S.clearPending();const before=JSON.stringify(S.db());
const data={version:1,checkedAt:'2026-12-05T14:00:00Z',stale:true,records:[{facility:'Coko HC',period:'2026-11',completed:'2026-12-02T10:00:00',responses:1},{facility:'Ruli HC',period:'2026-11',completed:'2026-12-04T10:00:00',responses:1}]};
w.fetch=async()=>({ok:true,json:async()=>data});w.document.querySelector('[data-tab="hiv"]').click();await new Promise(r=>setTimeout(r,180));const root=w.document.querySelector('#pageInner');
assert.equal(root.querySelectorAll('.hiv-kpi').length,4);assert.equal(root.querySelector('.hiv-kpi.on strong').textContent,'2');assert.equal(root.querySelector('.hiv-kpi.pending strong').textContent,'6');assert.match(root.textContent,/showing the last successful result/);assert.match(root.textContent,/does not start a source update/);assert.equal(JSON.stringify(S.db()),before);assert.equal(S.pendingChanges(),0);
console.log('hiv-overview215: selected-period cards, source caveat, stale status and offline preservation passed');}finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
