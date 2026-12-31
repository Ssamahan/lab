'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
(async()=>{
 const {w,dom,go}=await boot('#/training');
 try{
  w.LS.sync.stopLive();const S=w.LS.store,U=w.LSU,doc=w.document,today='2026-10-20';U.todayISO=()=>today;
  const ids={patrick:'s5',a:'wait-analysis-a',b:'wait-analysis-b'};
  S.db().staff=[
   {id:ids.patrick,name:'Patrick ISHIMWE',status:'active',role:'Lab Technician',joinDate:'2020-06-04'},
   {id:ids.a,name:'Technologist A',status:'active',role:'Laboratory Technologist',joinDate:'2020-01-01'},
   {id:ids.b,name:'Technologist B',status:'active',role:'Lab Technician',joinDate:'2020-01-02'}
  ];
  const record=(id,title,start,end,attendees,extra={})=>({id,title,start,end,location:'Kigali',status:'completed',labTraining:true,attendees,...extra});
  const sessions=[
   record('patrick-2023','Patrick in-house session','2023-12-20','2023-12-22',[ids.patrick],{location:'Ruli District Hospital'}),
   record('patrick-2024-jan','Patrick non-lab session','2024-01-01','2024-01-01',[ids.patrick],{labTraining:false}),
   record('patrick-2024-dec','Patrick hospital session','2024-12-28','2024-12-29',[ids.patrick],{facilityType:'Hospital'}),
   record('patrick-external-2025','Patrick external qualifying course','2025-06-01','2025-06-05',[ids.patrick]),
   record('patrick-hospital-2026','Patrick hospital refresher','2026-03-01','2026-03-02',[ids.patrick],{location:'Ruli DH'}),
   record('technologist-a-2024-first','A first 2024 session','2024-03-01','2024-03-02',[ids.a]),
   record('technologist-a-2024-next','A next 2024 session','2024-03-03','2024-03-03',[ids.a]),
   record('technologist-a-2024-duplicate','A next 2024 session','2024-03-03','2024-03-03',[ids.a]),
   record('technologist-a-2025-first','A first 2025 session','2025-02-01','2025-02-01',[ids.a]),
   record('technologist-a-2025-next','A next 2025 session','2025-02-05','2025-02-05',[ids.a]),
   record('technologist-a-2026-first','A first 2026 session','2026-02-01','2026-02-01',[ids.a]),
   record('technologist-a-2026-next','A next 2026 session','2026-02-10','2026-02-10',[ids.a]),
   record('technologist-a-2026-external','A current-FY external course','2026-08-01','2026-08-03',[ids.a]),
   record('technologist-b-2025-first','B first 2025 session','2025-01-01','2025-01-02',[ids.b]),
   record('technologist-b-2025-next','B next 2025 session','2025-12-31','2025-12-31',[ids.b]),
   record('technologist-b-2026-first','B first 2026 session','2026-01-01','2026-01-01',[ids.b]),
   record('technologist-b-2026-external','B current-FY external course','2026-08-05','2026-08-07',[ids.b]),
   record('cancelled-2024','Cancelled session','2024-03-04','2024-03-04',[ids.a],{status:'cancelled'}),
   record('future-2027','Future booking','2027-01-01','2027-01-02',[ids.patrick],{status:'scheduled'})
  ];
  S.db().trainings=sessions;
  const fifo=w.LS.modules.training.fifoData(),patrick=fifo.find(row=>row.s.id===ids.patrick);
  assert.equal(patrick.last.id,'patrick-external-2025','the current FIFO wait anchor is the last qualifying external turn');
  assert.equal(patrick.days,U.daysBetween('2025-06-05',today),'the in-hospital March session does not reset the external FIFO wait');
  assert.equal(fifo[0].s.id,ids.patrick,'the longest-wait, not-served-this-FY staff member is first');

  /* Minimal current-register snapshot: Patrick's March 2026 attendance is real but
     hospital-based, while other staff's later external turns change the wait ranking. */
  const syntheticData={staff:S.db().staff,trainings:S.db().trainings};
  S.db().staff=[
   {id:'s1',name:'Kelvin SAMAHANI',status:'active',role:'Laboratory Manager',joinDate:'2023-05-10'},
   {id:'s3',name:'Beatrice NGEZEKURE',status:'active',role:'Lab Technologist',joinDate:'1998-01-01'},
   {id:'s4',name:'Aurelie YANSONEYE',status:'active',role:'HIV Lab Quality Corp',joinDate:'2016-10-31'},
   {id:'s5',name:'Patrick ISHIMWE',status:'active',role:'Lab Technician',joinDate:'2020-06-04'},
   {id:'s6',name:'Jean Paul NSENGIYUMVA',status:'active',role:'Lab Quality Manager',duty:'qualityManager',post:'Lab Quality Manager',joinDate:'2025-01-22'},
   {id:'s9',name:'Dieudonne NIYIDUHABYOSE',status:'active',role:'Lab Safety Officer',duty:'safetyOfficer',post:'Lab Safety Officer',joinDate:'2024-09-01'},
   {id:'s10',name:'Bernadette MUHAWENIMANA',status:'active',role:'Lab Technician',joinDate:'2026-09-14'},
   {id:'szy5ldejuej',name:'Bernadette MUHAWENIMANA',status:'active',role:'Lab Technician',joinDate:'2026-09-14'},
   {id:'s11',name:'Jeanne Claudine UWAYISABA',status:'active',role:'Lab Technician',joinDate:'2026-10-06'},
   {id:'sik67mpn5sy',name:'Jeanne Claudine UWAYISABA',status:'active',role:'Lab Technician',joinDate:'2026-10-06'}
  ];
  S.db().trainings=[
   record('registry-patrick-sep','Refresher training on the use of GeneXpert for HIV EID testing','2025-09-01','2025-09-05',[ids.patrick],{labTraining:null}),
   record('registry-patrick-march-hospital','Capacity building for Health Care Providers on Tuberculosis Management and National Screening & Diagnosis Algorithms Incorporating WHO Recommended Methods','2026-03-22','2026-03-27',[ids.patrick],{location:'Muhanga District',facilityName:'Kabgayi Hospital',facilityType:'Hospital',labTraining:null}),
   record('registry-patrick-future-completed','Training of Lab Tech on the use of Navify for Roche Commodities Queries','2026-12-22','2026-12-22',[ids.patrick],{location:'Ruli DH',facilityName:'Ruli DH',facilityType:'Hospital'}),
   record('registry-patrick-future-booking','Invitation to attend a training on Biosafety and Biosecurity related to Ebola, MVD and other VHFs','2027-01-10','2027-01-15',[ids.patrick],{location:'Rubavu District',status:'scheduled'}),
   record('registry-dieudonne-sep','External laboratory training','2025-09-08','2025-09-12',['s9'],{labTraining:null}),
   record('registry-jean-paul-sep','External laboratory training','2025-09-15','2025-09-19',['s6'],{labTraining:null}),
   record('registry-kelvin-nov','External laboratory training','2025-11-03','2025-11-07',['s1'],{labTraining:null}),
   record('registry-july-course','External laboratory training','2026-07-20','2026-07-24',['s3','s4'],{location:'Musanze District',labTraining:null})
  ];
  const registryQueue=w.LS.modules.training.fifoData(),registryPatrick=registryQueue.find(row=>row.s.id===ids.patrick);
  assert.equal(registryPatrick.last.id,'registry-patrick-sep','the registry-backed March hospital course does not reset Patrick’s external FIFO clock');
  assert.equal(registryPatrick.lastAny.id,'registry-patrick-march-hospital','the March hospital course remains visible as his latest completed registry attendance');
  assert.equal(registryPatrick.days,410,'Patrick’s wait runs from his last external turn through the current date');
  assert.equal(registryQueue.find(row=>row.s.id==='s9').days,403,'Dieudonne’s later external turn leaves a shorter current wait');
  assert.equal(registryQueue.find(row=>row.s.id==='s6').days,396,'Jean Paul’s later external turn leaves a shorter current wait');
  assert.deepEqual(Array.from(registryQueue.slice(0,3),row=>row.s.id),['s5','s9','s6'],'the reconciled longest-wait order starts Patrick, Dieudonne, then Jean Paul');
  const registryAnalysis=w.LS.modules.training.waitGapData();
  const marchGap=registryAnalysis.gaps.find(gap=>gap.next.id==='registry-patrick-march-hospital');
  assert.equal(marchGap.days,198,'the annual all-registry analysis includes the March hospital attendance gap');
  assert(!registryAnalysis.gaps.some(gap=>gap.next.id==='registry-patrick-future-completed'),'a future-dated completed flag is not counted before its end date');
  S.db().staff=syntheticData.staff;S.db().trainings=syntheticData.trainings;

  const analysis=w.LS.modules.training.waitGapData(),year=y=>analysis.yearly.find(row=>row.year===y);
  assert.deepEqual(Array.from(analysis.years),['2023','2024','2025','2026'],'all years with completed attendee sessions are analyzed; future bookings are omitted');
  const crossYear=analysis.gaps.find(gap=>gap.name==='Patrick ISHIMWE'&&gap.next.id==='patrick-2024-jan');
  assert.equal(crossYear.days,U.daysBetween('2023-12-22','2024-01-01'),'a prior-year session anchors the first 2024 gap');
  const pMarch=analysis.gaps.find(gap=>gap.name==='Patrick ISHIMWE'&&gap.next.id==='patrick-hospital-2026');
  assert.equal(pMarch.days,U.daysBetween('2025-06-05','2026-03-01'),'the all-registry analysis includes the in-hospital session');
  assert.equal(year('2024').count,3,'the duplicate 2024 registry import does not create a false extra gap');
  assert.deepEqual(Array.from(year('2024').leastNames),['Technologist A'],'the person with the lowest average inter-session wait is identified for 2024');
  assert.deepEqual(Array.from(year('2025').leastNames),['Patrick ISHIMWE'],'cross-year history is included when identifying the least-wait person for 2025');
  assert.deepEqual(Array.from(year('2026').leastNames),['Technologist B'],'the least-wait person is identified for 2026');
  const pAnnual=analysis.personYears.find(row=>row.year==='2026'&&row.name==='Patrick ISHIMWE');
  assert.equal(pAnnual.count,1,'Patrick has one 2026 inter-session gap in the full registry');
  assert.equal(pAnnual.average,pMarch.days,'the per-person annual gap statistics include the hospital session');

  await go('#/training?tab=history');
  const card=doc.querySelector('[data-training-wait-analysis]');assert(card,'the history view renders year-by-year wait analysis');
  for(const text of ['2024','2025','2026','Technologist A','Mean / median gap','All registered training types'])
   assert(card.textContent.includes(text),'the analysis explains and reports '+text);
  assert(!card.textContent.includes('2027'),'future bookings do not appear in the completed-session analysis');
  console.log('training-wait-analysis: FIFO-only wait anchor, all-registry annual session gaps, prior-year linkage, duplicate/cancel/future handling and least-wait analysis passed');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
