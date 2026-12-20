/* Read-only schedule projections must never generate, save or alter a plan. */
'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  // Stable 2026-12 cross-year presentation fixture; dynamic today is exercised separately.
  const {w,dom,go}=await boot('#/roster?month=2026-12',{now:'2026-12-20T12:00:00Z'});
  try{
    const d=w.document,S=w.LS.store,A=w.LS.auth;
    S.sync&&S.sync.stopLive&&S.sync.stopLive();
    const dates=[];for(let day=1;day<=31;day++)dates.push('2026-12-'+String(day).padStart(2,'0'));
    for(let day=1;day<=7;day++)dates.push('2027-01-'+String(day).padStart(2,'0'));
    const plan={label:'Synthetic cross-year period',dates,staff:[
      {id:'synthetic-a',name:'Synthetic Staff A',codes:dates.map(()=> 'D')},
      {id:'synthetic-b',name:'Synthetic Staff B',codes:dates.map(()=> '')}
    ],meta:{period:'December 2026',generated:true,draft:true}};
    S.db().workingPlans['2026-12']={primary:plan,versions:[]};
    const before=JSON.stringify(plan),originalBuild=S.buildPlan;let generated=0,saved=0;
    S.buildPlan=function(){generated++;return originalBuild.apply(this,arguments);};
    w.addEventListener('ls:saved',()=>saved++);
    await go('#/roster?month=2026-12');
    const mode=d.querySelector('#gridProjection');
    const set=(el,value)=>{el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
    assert.equal(d.querySelectorAll('.cal thead tr.cal-date-row [data-plan-day]').length,38,'full plan keeps all 38 dates');
    assert.equal(d.querySelectorAll('.cal-month-heading').length,2,'cross-year schedule groups its two calendar months');
    assert.match(d.querySelector('.cal-month-heading').textContent,/December 2026/);
    assert.match(d.querySelectorAll('.cal-month-heading')[1].textContent,/January 2027/);
    assert(d.querySelector('.cal-date-heading.today'),'today is identified without changing the selected planning period');
    assert(d.querySelector('.plan-projection-note').textContent.includes('Presentation only. Cell edits remain subject to existing permissions and validation'));

    set(mode,'month');set(d.querySelector('#gridProjectionMonth'),'2027-01');
    assert.equal(d.querySelectorAll('.cal thead tr.cal-date-row [data-plan-day]').length,7,'month projection shows only saved January dates');
    set(mode,'week');
    assert(d.querySelector('#gridProjectionWeek'),'week projection adds a period selector');
    const weekSelector=d.querySelector('#gridProjectionWeek');
    const weekStarts=[...weekSelector.options].map(o=>o.value);
    assert(weekStarts.every(start=>S.weekStart(start)===start&&S.weekDates(start).length===7),
      'week projections follow the existing Monday-start seven-day roster convention');
    assert(dates.every(iso=>weekStarts.includes(S.weekStart(iso))),
      'each saved date belongs to the existing roster week-start convention');
    set(weekSelector,weekStarts[0]);
    assert(d.querySelectorAll('.cal thead tr.cal-date-row [data-plan-day]').length<=7,'week projection is a view of at most seven saved dates');
    set(mode,'day');set(d.querySelector('#gridProjectionDate'),'2027-01-07');
    assert.equal(d.querySelectorAll('.cal thead tr.cal-date-row [data-plan-day]').length,1,'day projection shows one saved date');
    assert(d.querySelector('.cal-date-heading.selected-day'),'selected date is visibly identified');
    set(mode,'staff');
    assert(d.querySelector('#gridProjectionStaff'),'staff-specific projection selects an existing plan row');
    assert.equal(d.querySelectorAll('.cal tbody tr[data-plan-row]').length,1,'staff-specific projection shows one saved row');
    assert(d.querySelector('.cal tbody tr.selected-staff'),'selected staff row is highlighted');
    const priorUser=A.user;A.user=Object.assign({},priorUser,{id:'synthetic-user',name:'Synthetic Staff A',staffId:'synthetic-a'});
    set(mode,'mine');
    assert.equal(d.querySelectorAll('.cal tbody tr[data-plan-row]').length,1,'My shifts uses the linked staff ID');
    A.user=Object.assign({},priorUser,{id:'synthetic-name-only',name:'Synthetic Staff A'});delete A.user.staffId;
    set(d.querySelector('#gridProjection'),'mine');
    assert.equal(d.querySelectorAll('.cal tbody tr[data-plan-row]').length,0,'a display-name match alone does not disclose another staff row');
    assert.match(d.querySelector('.plan-grid-empty').textContent,/does not match by display name/);
    A.user=priorUser;
    set(d.querySelector('#gridProjection'),'coverage');
    assert.equal(d.querySelectorAll('.cal thead tr.cal-date-row [data-plan-day]').length,38,'coverage exception view uses existing coverage checks');
    assert.match(d.querySelector('.plan-projection-note').textContent,/38 dates below/);

    const savedPlan=S.db().workingPlans['2026-12'].primary;
    const archived=JSON.parse(JSON.stringify(savedPlan));archived.label='Synthetic archived snapshot';
    archived.dates=['2026-11-30',...dates.slice(0,37)];archived.staff[0].codes[0]='N';archived.staff[0].codes.unshift('N');
    S.db().workingPlans['2026-12'].versions=[archived];
    await go('#/roster?month=2026-12');
    const planBeforeCompare=JSON.stringify(S.db().workingPlans['2026-12']);
    d.querySelector('[data-compare="0"]').click();
    const compareDialog=d.querySelector('.modal');
    assert(compareDialog&&/Read-only comparison/.test(compareDialog.textContent),'history compare clearly declares its read-only nature');
    assert(/1 Dec 2026|01\s+Dec\s+2026/.test(compareDialog.textContent),'history comparison includes changed saved shift codes');
    assert(/Not included|Planning period/.test(compareDialog.textContent),'history comparison reports date-set differences');
    assert(/7 Jan 2027/.test(compareDialog.textContent)&&/Outside archived period/.test(compareDialog.textContent),
      'history comparison reports assigned shifts on dates present only in the active saved period');
    assert(/30 Nov 2026/.test(compareDialog.textContent)&&/Outside active period/.test(compareDialog.textContent),
      'history comparison also reports assigned shifts on archived-only dates');
    assert.equal(JSON.stringify(S.db().workingPlans['2026-12']),planBeforeCompare,'opening history comparison does not mutate saved plan or archive');
    compareDialog.querySelector('[data-close]').click();

    set(mode,'full');
    const first=d.querySelector('.cal tbody td.day[tabindex="0"]');
    assert(first&&/Synthetic Staff A/.test(first.getAttribute('aria-label'))&&/1 Dec 2026/.test(first.getAttribute('aria-label')),
      'shift cells expose staff, date and full shift context');
    first.focus();first.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    assert.equal(d.activeElement.dataset.di,String(+first.dataset.di+1),'arrow keys move across schedule cells');
    const after=JSON.stringify(S.db().workingPlans['2026-12'].primary);
    assert.equal(after,before,'all projections leave the authoritative saved schedule unchanged');
    assert.equal(generated,0,'view changes never invoke schedule generation');
    assert.equal(saved,0,'view changes never save or publish schedule data');
    console.log('working-plan-presentation: date grouping, accessible projections, keyboard navigation and no schedule side effects passed');
  }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
