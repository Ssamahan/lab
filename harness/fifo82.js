/* Qualifying days accumulate to a FIFO turn. Planned attendees keep their place
   until the attendance day, then move back only when that session reaches the threshold. */
const {boot,ok,done}=require('./env');
const fs=require('fs'), path=require('path');
const root=path.resolve(__dirname,'..');
const srcTr=fs.readFileSync(path.join(root,'assets/js/modules/training.js'),'utf8');
const srcSt=fs.readFileSync(path.join(root,'assets/js/core/store.js'),'utf8');

(async()=>{
  const {w,go,errors}=await boot('#/training');
  const d=w.document, S=w.LS.store, U=w.LSU, db=()=>S.db();
  const tick=n=>new Promise(r=>setTimeout(r,n||200));
  const queue=()=>[...d.querySelectorAll('#app .card .list-row')]
    .filter(r=>r.querySelector('.lr-sub')&&r.querySelector('.mono.xs'))
    .map(r=>({name:r.querySelector('.lr-title').textContent.replace(/\s+/g,' ').replace(/next|post|booked.*$/gi,'').trim(),
      days:r.querySelector('.mono.xs').textContent.trim(),
      post:[...r.querySelectorAll('.pill')].some(p=>p.textContent.trim()==='post'),
      booked:[...r.querySelectorAll('.pill')].some(p=>/^booked /.test(p.textContent.trim())),
      next:/next/.test(r.querySelector('.lr-title').textContent)}));
  ok(!errors.length,'the console boots without console errors',errors.join(' | '));

  /* ── 1 · the two facts that were wrong ───────────────────────────────── */
  const bern=S.staffById('s10'), jeanne=S.staffById('s11');
  ok(bern.joinDate==='2026-09-14','Bernadette joined on 14 September 2026',bern.joinDate);
  ok(jeanne.joinDate==='2026-10-06','and Jeanne Claudine on 6 October 2026',jeanne.joinDate);
  const july=db().trainings.filter(t=>/Aurelie/.test((t.attendees||[]).map(a=>(S.staffById(a)||{}).name).join()+' '+t.title)
    && /2026-07/.test(String(t.start)) && String(t.start)>='2026-07-01' && String(t.start)<='2026-07-31');
  ok(july.length===1,'the July session is on file once, not twice ('+july.length+')',july.map(t=>t.id+' '+t.start).join(', '));
  ok(/musanze/i.test(july[0].location||''),'and was held in Musanze, not at Ruli DH',july[0].location);
  ok(july[0].attendees.slice().sort().join(',')==='s3,s4','with Aurelie and Beatrice as its attendees');

  /* the guard: the migration only rewrites the exact old values */
  ok(/trainingTruth81/.test(srcSt)&&/joinDate==='2024-02-12'/.test(srcSt),
     'the correction is guarded — a register that already holds the truth is not touched');
  ok(/trry96hq/.test(srcSt),'and the leave-planner fragment of the same session is folded in once');

  /* ── 2 · what that does to their waiting time ────────────────────────── */
  const lastCounted=id=>w.LS.modules.training.fifoData().find(row=>row.s.id===id).last;
  ok(String(lastCounted('s4').end)==='2026-07-24','Aurelie\u2019s latest cumulative FIFO turn is the July session');
  ok(String(lastCounted('s3').end)==='2026-07-24','and so is Beatrice\u2019s');
  U.todayISO=()=> '2026-12-28';
  const today=U.todayISO();
  const expect=U.daysBetween('2026-07-24',today);
  ok(expect>=99,'at least 99 days have passed since it ('+expect+')');

  /* ── 3 · the queue as it now reads ───────────────────────────────────── */
  await go('#/training'); await tick(320);
  let q=queue();
  const order=q.map(x=>x.name);
  const byName=n=>q.find(x=>new RegExp(n).test(x.name));
  ok(order.length===8,'all eight active staff stand in one queue ('+order.length+')');
  ok(q.filter(x=>x.post).length===3,'the three post holders are marked, not held out above it');
  ok(!d.querySelector('.role-posts'),'nothing is parked above the queue any more');
  ok(/Bernadette/.test(order[4])&&/Jeanne Claudine/.test(order[5]),
     'the two not yet served a qualifying turn this FY follow the longest-waiting FY-unserved staff ('+order.slice(3,6).join(', ')+')');
  ok(/Aurelie/.test(order[6])&&/Beatrice/.test(order[7]),
     'Aurelie and Beatrice, who already took a qualifying FY 2026/2027 turn, are behind Bernadette and Jeanne Claudine ('+order.slice(6).join(', ')+')');
  ok(byName('Aurelie').days===expect+'d'&&byName('Beatrice').days===expect+'d',
     'both count their wait from 24 July 2026 ('+byName('Aurelie').days+')');
  ok(order.findIndex(x=>/Bernadette/.test(x))<order.findIndex(x=>/Jeanne Claudine/.test(x)),
     'the two who have never been trained are in the order they joined');
  const fifoRows=w.LS.modules.training.fifoData(),rowFor=id=>fifoRows.find(x=>x.s.id===id);
  ok(!rowFor('s10').servedThisFY&&!rowFor('s11').servedThisFY
    &&rowFor('s4').servedThisFY&&rowFor('s3').servedThisFY,
     'FY priority follows completed qualifying turns: Bernadette and Jeanne are unserved; Aurelie and Beatrice are served');
  ok(byName('Bernadette').days===U.daysBetween('2026-09-14',today)+'d','Bernadette waits from her joining date',byName('Bernadette').days);
  ok(q[0].next,'the top of the queue carries the “next” marker');
  ok(q.slice(1).every(x=>!x.next),'and only the top of it');
  ok(fifoRows.every((row,i)=>i===0||fifoRows[i-1].servedThisFY!==row.servedThisFY
    ||fifoRows[i-1].days>=row.days),
     'within each FY-served status group, the longest current wait remains first ('
       +fifoRows.map(row=>row.days+(row.servedThisFY?' served':' unserved')).join(', ')+')');

  /* ── 3b · the requested Dec 28 snapshot, with saved November history ─── */
  const scenario=[
    {id:'fifo82-prior-turn',title:'HIV Data Quality Check',location:'Rwamagana District',facilityType:'Sector office',
      start:'2025-09-15',end:'2025-09-19',attendees:['s6','s4'],status:'completed',audience:'',labTraining:null},
    {id:'fifo82-quarterly-cpd',title:'Quarterly multi-sectoral meeting for strengthening disease surveillance in northern province',
      location:'Rubavu District',facilityType:'Hotel',start:'2026-11-02',end:'2026-11-06',attendees:['s1'],
      status:'completed',audience:'manager',labTraining:null},
    {id:'fifo82-nov23',title:'Training on Biosafety and Biosecurity measures related to VHFs',location:'Ngoma District',
      start:'2026-11-23',end:'2026-11-27',attendees:['s6','s9'],status:'completed',audience:'',labTraining:null}
  ];
  const scenarioIds=new Set(scenario.map(t=>t.id));
  S.commit(x=>{x.trainings.push(...scenario);},{action:'test.fifo82.dec28'});
  await go('#/training'); await tick(320);
  const scenarioQueue=queue().map(x=>x.name),scenarioRows=w.LS.modules.training.fifoData(),scenarioById=id=>scenarioRows.find(x=>x.s.id===id);
  ok(scenarioQueue.join('|')===[
    'Patrick ISHIMWE','Bernadette MUHAWENIMANA','Jeanne Claudine UWAYISABA',
    'Aurelie YANSONEYE','Beatrice NGEZEKURE','Kelvin SAMAHANI',
    'Jean Paul NSENGIYUMVA','Dieudonne NIYIDUHABYOSE'
  ].join('|'),'the Dec 28 queue incorporates FY-unserved priority and both November sessions',scenarioQueue.join(' | '));
  ok(scenarioById('s1').last.id==='fifo82-quarterly-cpd'&&scenarioById('s1').days===52
    &&scenarioById('s1').servedThisFY,'Kelvin’s external quarterly CPD serves one FY turn and leaves 52 days waiting');
  ok(scenarioById('s6').days===31&&scenarioById('s9').days===31
    &&scenarioById('s6').servedThisFY&&scenarioById('s9').servedThisFY,
    'Jean Paul and Dieudonne each return from the Nov 23–27 qualifying training at 31 days');
  ok(scenarioById('s6').gap<scenarioById('s9').gap,
    'the complete prior history puts Jean Paul before Dieudonne at their shared-turn tie');
  S.commit(x=>{x.trainings=x.trainings.filter(t=>!scenarioIds.has(t.id));},{action:'test.fifo82.restore'});
  await go('#/training'); await tick(320); q=queue();

  /* ── 4 · two people from one session: the shorter earlier wait goes first ─ */
  ok(order.findIndex(x=>/Aurelie/.test(x))<order.findIndex(x=>/Beatrice/.test(x)),
     'Aurelie goes before Beatrice — she had waited fewer days to reach the July session');
  ok(/previousGap|fewer days/.test(srcTr),'the rule is written down where it is applied');
  const gap=id=>w.LS.modules.training.fifoData().find(row=>row.s.id===id).gap;
  ok(gap('s4')<gap('s3'),'her earlier wait was the shorter of the two ('+gap('s4')+' vs '+gap('s3')+' days)');

  /* ── 5 · a planned attendee holds their place until attendance day ──── */
  const mon=U.addDays(U.todayISO(),2), end=U.addDays(U.todayISO(),6);
  const orderBeforeBooking=q.map(x=>x.name), managerPosition=orderBeforeBooking.indexOf('Kelvin SAMAHANI');
  w.eval(`LS.store.commit(x=>{ x.trainings.unshift({id:'trMonday',title:'Training booked for Monday',organizer:'RBC',location:'Kigali',
    start:'${mon}',end:'${end}',attendees:['s1'],status:'scheduled'}); },{action:'test.book'});`);
  await go('#/training'); await tick(320);
  q=queue();
  ok(q.map(x=>x.name).join('|')===orderBeforeBooking.join('|'),'the future booking does not change anybody\u2019s place before its attendance day',q.map(x=>x.name).join('|'));
  ok(q[managerPosition].name==='Kelvin SAMAHANI'&&q[managerPosition].booked,'the manager stays in his place and the upcoming session remains visible');
  ok(q.filter(x=>x.booked).length===1,'nobody else is marked booked');
  ok(/attendance day/.test(srcTr)&&/activeQualifyingBookingFor/.test(srcTr),'the flow waits for attendance day, then applies a cumulative turn');
  U.todayISO=()=>mon;
  await go('#/training'); await tick(320);
  q=queue();
  ok(q[q.length-1].name==='Kelvin SAMAHANI','reaching the attendance day moves the qualifying attendee to the back',q.map(x=>x.name).join('|'));
  ok(q[q.length-1].booked,'the started session remains visible in the flow');
  U.todayISO=()=>end;
  await go('#/training'); await tick(320);
  q=queue();
  ok(q[q.length-1].name==='Kelvin SAMAHANI','the attendee stays at the back through the planned session',q.map(x=>x.name).join('|'));
  U.todayISO=()=>U.addDays(end,1);
  await go('#/training'); await tick(320);
  q=queue();
  const managerRow=q.find(x=>x.name==='Kelvin SAMAHANI');
  const managerData=w.LS.modules.training.fifoData().find(x=>x.s.id==='s1');
  ok(managerData&&managerData.last&&managerData.last.title==='Training booked for Monday',
     'the attendance-day turn becomes a completed FIFO turn after the end date');
  ok(managerRow&&!managerRow.booked,'a completed training is no longer shown as a booking');
  U.todayISO=()=>today;
  await go('#/training'); await tick(320);

  /* ── 6 · what does not count is still said plainly ───────────────────── */
  w.eval("LS.store.commit(x=>{ x.trainings.unshift({id:'trInHouse',title:'In-house bench briefing',organizer:'Ruli DH',location:'Ruli DH',start:'"+U.addDays(U.todayISO(),-3)+"',end:'"+U.addDays(U.todayISO(),-3)+"',attendees:['s10'],status:'completed'}); },{action:'test.inhouse'});");
  await go('#/training'); await tick(320);
  const b2=queue().find(x=>/Bernadette/.test(x.name));
  ok(b2&&b2.days===U.daysBetween('2026-09-14',today)+'d','an in-house briefing does not move Bernadette\u2019s place',b2&&b2.days);
  ok(/does not count/.test(d.querySelector('#app').textContent),'and the row says why it did not count');

  ok(!errors.length,'still no console errors',errors.join(' | '));
  done('fifo82');
})().catch(e=>{ console.log('  ✗ harness threw: '+e.message+'\n'+e.stack); process.exit(1); });
