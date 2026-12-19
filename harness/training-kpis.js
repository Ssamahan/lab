/* Training KPIs use completed registry records, matched FY periods, and honest
   insufficient-data states rather than static deltas or fabricated sparklines. */
const {boot,ok,done}=require('./env');
(async()=>{
  const {w,go,errors}=await boot('#/dash');
  const S=w.LS.store,U=w.LSU,d=w.document;
  U.todayISO=()=> '2026-10-20';
  const record=(id,start,end,attendees,certificateGiven,status='completed')=>({
    id,title:'Recorded training '+id,trainer:'Trainer',organizer:'RBC',location:'Kigali',type:'external',
    labTraining:true,start,end,attendees,certificateGiven,status
  });
  S.commit(db=>{
    db.trainings=[
      record('current-jul','2026-07-10','2026-07-12',['s2'],true),
      record('current-sep','2026-09-02','2026-09-02',['s2','s3'],false),
      record('current-oct','2026-10-15','2026-10-15',['s3'],true),
      record('previous-aug','2025-08-10','2025-08-12',['s1'],true),
      record('previous-oct','2025-10-05','2025-10-05',['s2'],false),
      record('outside-fy','2026-05-03','2026-05-03',['s4'],true),
      record('future','2026-10-25','2026-10-27',['s5'],true,'scheduled')
    ];
  },{action:'test.training-kpis'});
  S.clearPending();
  await go('#/training?tab=registry'); await new Promise(resolve=>setTimeout(resolve,220));
  const root=d.querySelector('#pageInner')||d.querySelector('#page');
  const cards=[...root.querySelectorAll('.training-kpis .card.kpi')];
  const metric=label=>cards.find(card=>card.querySelector('.kpi-label')?.textContent===label);
  const count=label=>Number(metric(label)?.querySelector('[data-count]')?.dataset.count);
  ok(count('Trainings this FY')===3,'FY-to-date sessions count only the three completed current-period records',count('Trainings this FY'));
  ok(count('Staff trained this FY')===2,'staff trained is the unique attendees on those records',count('Staff trained this FY'));
  ok(count('Certified sessions this FY')===2,'certified sessions count only records marked with a certificate',count('Certified sessions this FY'));
  ok(metric('Trainings this FY')?.querySelector('.delta')?.textContent.includes('+50%'),
    'the FY delta compares 3 current sessions with 2 in the matched prior period');
  ok(metric('Staff trained this FY')?.querySelector('.delta')?.textContent.includes('0%'),
    'unique staff delta is calculated from the prior-period attendee set');
  ok(metric('Certified sessions this FY')?.querySelector('.delta')?.textContent.includes('+100%'),
    'certificate delta uses recorded certificate decisions');
  ok(cards.slice(0,3).every(card=>card.querySelector('.kpi-foot .sparkline, .kpi-foot svg')),
    'sparklines appear only when the twelve-month register has at least two matching months');
  ok(metric('Trainings this FY')?.textContent.includes('not proof that unrecorded training did not occur'),
    'the trend note distinguishes register counts from proof of no activity');

  S.commit(db=>{db.trainings=[record('single-current','2026-09-02','2026-09-02',['s2'],false)];},{action:'test.training-kpis-insufficient'});
  S.clearPending();
  await go('#/training?tab=registry'); await new Promise(resolve=>setTimeout(resolve,180));
  const sparse=d.querySelector('#pageInner')||d.querySelector('#page');
  const sparseCards=[...sparse.querySelectorAll('.training-kpis .card.kpi')];
  ok(Number(sparseCards.find(card=>card.querySelector('.kpi-label')?.textContent==='Trainings this FY')?.querySelector('[data-count]')?.dataset.count)===1,
    'one current-period session still displays its actual count');
  ok(sparseCards.slice(0,3).every(card=>!card.querySelector('.kpi-foot svg')),
    'one matching month is not drawn as a trend');
  ok(sparseCards.slice(0,3).every(card=>/at least two are needed/.test(card.textContent)),
    'each unsupported monthly trend explains the minimum evidence needed');
  ok(sparseCards.slice(0,3).every(card=>!/same period last FY:/.test(card.textContent)),
    'no matched-period delta is invented when the prior period has no completed records');

  await go('#/training?tab=fifo'); await new Promise(resolve=>setTimeout(resolve,160));
  const disclosure=d.querySelector('.training-fifo-help'),summary=disclosure&&disclosure.querySelector('summary');
  ok(disclosure&&!disclosure.hasAttribute('open')&&summary?.textContent.includes('How the FIFO queue works'),
    'the detailed FIFO explanation is a closed-by-default native disclosure');
  summary?.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
  ok(disclosure?.open&&/at least three days/.test(disclosure.textContent),
    'the keyboard-operable summary reveals the full FIFO rules');
  ok(!errors.length,'training KPI and FIFO screens render without runtime errors',errors.join(' | '));
  done('training-kpis');
})().catch(error=>{console.error(error);process.exit(1)});
