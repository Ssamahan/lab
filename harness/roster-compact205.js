'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
  const {w,dom}=await boot('#/roster');
  try{
    w.LS.sync.stopLive();
    const doc=w.document,S=w.LS.store,U=w.LSU;
    const month=U.todayISO().slice(0,7),[year,monthNo]=month.split('-').map(Number);
    const count=new Date(Date.UTC(year,monthNo,0)).getUTCDate();
    const dates=Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
    const staff=S.activeStaff().slice(0,2);
    S.db().workingPlans[month]={primary:{dates,staff:staff.map(p=>({id:p.id,name:p.name,codes:dates.map(()=> 'D')})),meta:{generated:true}}};
    doc.querySelector('[data-view="grid"]').click();
    const body=doc.querySelector('#roBody'),grid=body.querySelector('.plan-fit'),insights=body.querySelector('[data-roster-insights]');
    assert(grid&&insights);
    assert(grid.compareDocumentPosition(insights)&w.Node.DOCUMENT_POSITION_FOLLOWING);
    assert([...insights.querySelectorAll(':scope > details')].every(d=>!d.open));
    assert(doc.querySelector('.roster-more:not([open])'));
    assert(doc.querySelector('.roster-legend:not([open])'));
    assert(insights.querySelector('[data-second-call]'));
    assert(insights.querySelector('[data-coverage-review]'));
    assert(insights.querySelector('[data-holiday-review]'));
    const scroll=grid.querySelector('.dt-scroll[role="region"]');
    assert.equal(scroll.getAttribute('tabindex'),'0');
    assert.match(scroll.getAttribute('aria-label'),/scroll(?:ing)? horizontally/i);
    assert(grid.querySelector('.plan-scroll-hint'));
    console.log('roster-compact205: seeded month grid first, collapsed insights and accessible horizontal scroll cue passed');
  }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
