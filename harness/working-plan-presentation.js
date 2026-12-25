/* Read-only schedule projections must never generate, save or alter a plan. */
'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  // Keep the explicit December route selected while the fixture clock is already in January.
  const {w,dom,go}=await boot('#/roster?month=2026-12',{now:'2027-01-03T12:00:00Z'});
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
    assert.equal(d.querySelector('[title="Selected planning period"]').textContent.trim(),'December 2026',
      'an explicit December route remains selected even when today is already in January');
    const planCard=d.querySelector('.plan-fit'),planTable=planCard.querySelector('table.cal');
    assert.equal(planTable.tHead.rows[0].cells.length,3,'the cross-month fixture has grouped month-band headers');
    assert.equal(planTable.querySelectorAll('col.cal-day-col').length,38,'the plan colgroup holds the actual day-column count');
    w.LSU.fitTables(d);
    assert.equal(planCard.dataset.fit,'wide','the table fitter classifies the cross-month grid by its real date columns');
    assert.equal(planCard.style.maxWidth,'','the grouped header must not impose a narrow card cap');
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

    const trainingPeople=[
      S.staffByName('Kelvin SAMAHANI')||{id:'presentation-kelvin',name:'Kelvin SAMAHANI',role:'Lab Manager',status:'active'},
      S.staffByName('Patrick ISHIMWE')||{id:'presentation-patrick',name:'Patrick ISHIMWE',role:'Lab Technician',status:'active'}
    ];
    trainingPeople.forEach(person=>{if(!S.staffById(person.id))S.db().staff.push(person);});
    const trainingDates=[];for(let day=1;day<=31;day++)trainingDates.push('2027-01-'+String(day).padStart(2,'0'));
    for(let day=1;day<=7;day++)trainingDates.push('2027-02-'+String(day).padStart(2,'0'));
    const januaryPlan={label:'Synthetic official January plan',dates:trainingDates,staff:[
      {id:trainingPeople[0].id,name:'Kelvin SAMAHANI',codes:trainingDates.map(date=>date==='2027-01-10'?'':date>='2027-01-11'&&date<='2027-01-15'?'D':'OFF')},
      {id:trainingPeople[1].id,name:'Patrick ISHIMWE',codes:trainingDates.map(date=>date==='2027-01-10'?'':date==='2027-01-11'?'OFF':date>='2027-01-12'&&date<='2027-01-15'?'D':'OFF')}
    ],meta:{period:'January 2027',official:true}};
    S.db().workingPlans['2027-01']={primary:januaryPlan,versions:[]};
    S.db().trainings.push({id:'presentation-training-2027',title:'Synthetic scheduled training',start:'2027-01-10',end:'2027-01-15',status:'scheduled',attendees:trainingPeople.map(person=>person.id)});
    const januaryBefore=JSON.stringify(januaryPlan),decemberBefore=JSON.stringify(S.db().workingPlans['2026-12']);

    await go('#/roster?month=2026-12');
    const upcoming=d.querySelector('[data-plan-training-note]');
    assert(upcoming&&/Kelvin SAMAHANI/.test(upcoming.textContent)&&/Patrick ISHIMWE/.test(upcoming.textContent),
      'the December view calls out both attendees for training just beyond its 7 January range');
    const openJanuary=upcoming.querySelector('[data-open-month="2027-01"]');
    assert(openJanuary,'the adjacent scheduled session links to the saved January plan');
    openJanuary.click();
    assert.match(d.querySelector('.cal-month-heading').textContent,/January 2027/,'the training callout opens the existing January plan');
    assert.match(w.location.hash,/month=2027-01/,'the selected working-plan month is kept in the route');
    const gridBeforeSave=d.querySelector('.cal');
    S.commit(db=>{ db.workingPlans['2027-01'].primary.meta.routeRefreshProbe='saved'; },
      {action:'roster.route-regression',entity:'workingPlans',entityId:'2027-01',detail:'Synthetic save refresh probe'});
    await new Promise(resolve=>setTimeout(resolve,350));
    assert.notEqual(d.querySelector('.cal'),gridBeforeSave,
      'the real register change event triggers a complete Working Plan shell rerender');
    assert(saved>0,'the January edit is persisted through the normal debounced register save');
    assert.match(w.location.hash,/month=2027-01/,'the save-triggered shell refresh keeps January in the route');
    assert.match(d.querySelector('.cal-month-heading').textContent,/January 2027/,
      'saving while editing keeps the selected January plan instead of returning to December');
    delete S.db().workingPlans['2027-01'].primary.meta.routeRefreshProbe;
    S.save(true);
    saved=0; // The intentional synthetic save above is not a training-overlay side effect.
    w.history.replaceState(w.history.state,'',w.location.pathname+w.location.search+'#/roster?tab=grid');
    w.LS.shell.refresh();
    await new Promise(resolve=>setTimeout(resolve,350));
    assert.match(w.location.hash,/month=2027-01/,'the tab remembers January even if a refresh re-enters without its month query');
    assert.match(d.querySelector('.cal-month-heading').textContent,/January 2027/,
      'the session route fallback keeps January visible when the month query is missing');
    d.querySelector('[data-nav="-1"]').click();
    assert.match(w.location.hash,/month=2026-12/,'Previous selects December even though today is in January');
    assert.equal(d.querySelector('[title="Selected planning period"]').textContent.trim(),'December 2026',
      'the navigation label stays on December 2026 rather than resetting to today');
    const decemberGrid=d.querySelector('.cal');
    S.commit(db=>{ db.workingPlans['2026-12'].primary.meta.routeRefreshProbe='saved'; },
      {action:'roster.route-regression',entity:'workingPlans',entityId:'2026-12',detail:'Synthetic December save refresh probe'});
    await new Promise(resolve=>setTimeout(resolve,350));
    assert.notEqual(d.querySelector('.cal'),decemberGrid,'a December register save triggers the ordinary shell refresh');
    assert.match(w.location.hash,/month=2026-12/,'the December route survives its save-triggered refresh');
    assert.equal(d.querySelector('[title="Selected planning period"]').textContent.trim(),'December 2026',
      'December remains selected after saving while the current month is January');
    delete S.db().workingPlans['2026-12'].primary.meta.routeRefreshProbe;
    S.save(true);saved=0;
    d.querySelector('[data-nav="1"]').click();
    assert.match(w.location.hash,/month=2027-01/,'Next returns to the January plan after the December check');
    const januaryRows=[...d.querySelectorAll('.cal tbody tr[data-plan-row]')];
    const rowFor=name=>januaryRows.find(row=>row.querySelector('.staff-cell .nm').textContent.includes(name));
    const managerRow=rowFor('Kelvin SAMAHANI'),patrickRow=rowFor('Patrick ISHIMWE');
    assert(managerRow&&patrickRow,'both scheduled attendees are present in the January plan');
    const markedTrainingDays=[...d.querySelectorAll('.cal td[data-training-overlay="true"]')].filter(cell=>cell.dataset.date>='2027-01-10'&&cell.dataset.date<='2027-01-15');
    assert.equal(markedTrainingDays.length,12,'the six-day session is marked for both attendees');
    const managerJan10=managerRow.querySelector('td[data-date="2027-01-10"]');
    const managerJan11=managerRow.querySelector('td[data-date="2027-01-11"]');
    const patrickJan11=patrickRow.querySelector('td[data-date="2027-01-11"]');
    assert(managerJan10.classList.contains('training-overlay')&&managerJan10.querySelector('.plan-training-marker').textContent==='TR',
      'a blank saved cell still shows the training marker');
    assert.match(managerJan10.getAttribute('aria-label'),/saved plan code blank remains unchanged/,
      'the accessible cell label explains that the empty saved duty is untouched');
    assert.equal(managerJan11.querySelector('.shift-code').textContent,'D','Kelvin’s saved day-duty code remains visible under the TR marker');
    assert.equal(patrickJan11.querySelector('.shift-code').textContent,'OFF','Patrick’s saved rest code remains visible under the TR marker');
    assert.equal(JSON.stringify(S.db().workingPlans['2027-01'].primary),januaryBefore,'showing training markers leaves all January saved duty codes unchanged');
    assert.equal(JSON.stringify(S.db().workingPlans['2026-12']),decemberBefore,'the adjacent-plan callout leaves the restored December plan unchanged');
    assert.equal(generated,0,'training overlays never invoke schedule generation');
    assert.equal(saved,0,'training overlays never save or publish schedule data');
    console.log('working-plan-presentation: date grouping, accessible projections, keyboard navigation, mobile-safe table hooks, training overlays and no schedule side effects passed');
  }finally{await new Promise(resolve=>setTimeout(resolve,100));dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
