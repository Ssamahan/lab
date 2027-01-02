/* ============================================================================
   LAB SYSTEMS · STORE — localStorage-first, offline-first, audit-trailed.
   The 100-upgrade console keeps the v5 register schema and key (labSystems.v1)
   so every record carried forward stays readable in the new shell.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU;
const DB_KEY='labSystems.v1';
const S = {};
window.LS = window.LS || {};
LS.store = S;

/* One vocabulary of leave abbreviations, used on the working plan, in the leave
   register and on the printed sheet — the same letters the department writes by hand:
     AL annual · ML maternal · PL paternal · SL sick · CL circumstantial ·
     AA authorised · H public holiday · WD work desertion / unauthorised absence
   Training (TR) is not leave, but it is an absence from the bench, so it keeps a code. */
const LS_TYPES = {AL:'Annual leave', ML:'Maternal leave', PL:'Paternal leave', SL:'Sick leave',
  CL:'Circumstantial leave', AA:'Authorised leave', H:'Public holiday',
  WD:'Work desertion / unauthorised absence', TR:'Training', BE:'Before employment'};
/* The older sheets and earlier builds used other letters. Anything stored under an
   old letter is read as its standard one; nothing is silently dropped. */
const LEAVE_ALIAS = {SICK:'SL', MAT:'ML', MATERNITY:'ML', PAT:'PL', PATERNAL:'PL',
  IL:'CL', COMP:'AA', COMPASSIONATE:'AA', STUDY:'AA', W:'AA', UNPAID:'AA', ABS:'WD',
  AWOL:'WD', OFF:'OFF', RBW:'RBW'};
S.leaveCode=function(type){
  const t=String(type||'').toUpperCase();
  if(LS_TYPES[t]) return t;
  return LEAVE_ALIAS[t]||'AL';
};
/* Codes that mean "away from the bench on leave or absence". A public holiday (H) is
   a date, not a person's leave, so it is kept apart: it is never counted as absence. */
S.LEAVE_CODES=['AL','ML','PL','SL','CL','AA','WD'];
S.isLeaveCode=code=>S.LEAVE_CODES.indexOf(String(code||'').toUpperCase())>=0;
S.isHolidayCode=code=>String(code||'').toUpperCase()==='H';
/* Circumstantial leave (IL on the 2025 working plans) is the bereavement leave the
   department gives when a member of staff loses their spouse or a close relative.
   It is leave in force like any other, and it is never written up as an absence. */

/* One vocabulary for shift times: day 08:00–17:00, night 17:00–08:00 of the
   NEXT day. Anything that prints a shift time reads it from here. */
const SHIFT = {
  day:   {code:'D',  label:'Day 08:00–17:00',                  start:'08:00', end:'17:00', nextDay:false},
  night: {code:'N',  label:'Night 17:00–08:00 next day',        start:'17:00', end:'08:00', nextDay:true},
  both:  {code:'DN', label:'Day + night 08:00–17:00 / 17:00–08:00 next day', start:'08:00', end:'08:00', nextDay:true}
};
/* Minimum acceptable performance, set by the department:
   EQA/PT schemes must reach 95 %, PBF evaluation must reach 80 %. */
const EQA_MIN = 95, PBF_MIN = 80;
const SHIFT_LINE = 'Day shift 08:00–17:00 · Night shift 17:00–08:00 the next day';

/* ——— default settings extensions ————————————————— */
const DEFAULT_SETTINGS = {
  /* 'auto' follows the operating system; the site itself reads light by default
     because most desktop browsers report no dark preference at all. */
  theme:'auto', density:'comfortable', lang:'en',
  fiscalStart:'july', fyLabel:'2026/2027',
  labName:'Laboratory Department', facilityCode:'RDH',
  samplePrefix:'RDH', manifestPrefix:'BLC',
  /* A weekday carries the day bench and one name on the night. A weekend carries
     one person on the days and one on the nights: the weekend technologist alone on
     day + night fills both. */
  coverWeekdayDay:3, coverWeekdayNight:1, coverWeekendDay:1, coverWeekendNight:1,
  tat: { 'Blood Culture':4, 'TB Culture':21, 'HIV Recency Viral Load':5, 'Hepatitis (HEP)':7, default:3 },
  cloud:{ enabled:false, endpoint:'', anonKey:'', email:'', password:'', anonAuth:false, live:true, pollMs:2500, pushMs:700, mode:'push-pull', lastSync:null },
  onboarding:{ importStaff:true, configureTests:false, inviteUsers:false, baselineQC:false, dismissed:false },
  features:{ qc:true, pbf:true, equipment:true, cloud:true },
  /* askNamesPassword: a shared bench PC can be set to ask for the password again before
     the patient-name column fills. Off by default — a signed-in Admin, Manager or
     Technologist opens it with one press, for fifteen minutes, and every opening is
     written to the audit trail either way. */
  security:{ askNamesPassword:false },
  provenance:'Register data carried forward from v5.3.1. Factory-seed EQA/PT rounds are synthetic demonstrations, not provider reports. Throughput, QC and TAT telemetry are generated locally for the console.'
};

/* The referral register carries the reference-laboratory menu only — the tests
   Ruli DH actually sends to NRL, CHUK and Kibagabaga. Everything else on the
   request form is bench work done on site, so it is not offered as a referred
   test. The bench panel below is kept for competency records, which are about the
   work performed here, not about referrals. */
const BENCH_PANEL = [
  {code:'CREA',name:'Serum Creatinine',              cat:'Biochemistry'},
  {code:'ALT', name:'ALT (SGPT)',                    cat:'Biochemistry'},
  {code:'HIVR',name:'HIV Rapid Test (Determine)',    cat:'Serology'},
  {code:'RPR', name:'Syphilis (RPR)',                cat:'Serology'},
  {code:'URIN',name:'Urinalysis',                    cat:'Parasitology'}
];
/* Tests withdrawn from the referral menu in v6.8. Existing installations keep a
   local copy of the catalogue, so the ids are pruned on load as well. */
const RETIRED_TESTS=['t11','t12','t13','t14','t15','t16','t17','t18','t19','t20'];
/* Tests the department never refers anywhere. They are not offered, not generated,
   and any record carrying one is removed on load: a bench test belongs in the
   bench register, not on the referral list. */
const NEVER_REFERRED=['CBC (Full Blood Count)','Malaria RDT','Blood Slide for Malaria','Fasting Blood Glucose','Sputum AFB (Ziehl-Neelsen)'];
const SUPPLIERS = [
  {id:'s1', name:'RBC — National Medical Stores', leadDays:18, fillRate:96, priceVariance:2.1, region:'Kigali', rating:96},
  {id:'s2', name:'CHUK Laboratory Supply', leadDays:11, fillRate:88, priceVariance:6.4, region:'Huye', rating:88},
  {id:'s3', name:'Cepheid Direct (GeneXpert)', leadDays:26, fillRate:92, priceVariance:4.0, region:'Johannesburg', rating:92},
  {id:'s4', name:'Gakenke District Stores', leadDays:5, fillRate:81, priceVariance:9.2, region:'Gakenke', rating:81}
];

/* ——— Seed augmentation: appliance, quality, PBF, security ————————————————— */
function augSettings(s){ return Object.assign({},DEFAULT_SETTINGS, s||{}, { features:Object.assign({},DEFAULT_SETTINGS.features,(s&&s.features)||{}), onboarding:Object.assign({},DEFAULT_SETTINGS.onboarding,(s&&s.onboarding)||{}), cloud:Object.assign({},DEFAULT_SETTINGS.cloud,(s&&s.cloud)||{}), tat:Object.assign({},DEFAULT_SETTINGS.tat,(s&&s.tat)||{}), security:Object.assign({},DEFAULT_SETTINGS.security,(s&&s.security)||{}) }); }

function buildEquipment(){
  const today=U.todayISO();
  const mk=(id,name,model,loc,status,uptime,nextPM,serial,manu)=>({id,name,model,location:loc,status,uptime,nextPM,serial,manufacturer:manu,lastPM:U.addDays(today,-Math.round(30+Math.random()*20)),downtime:[],services:[],role:'primary',pmIntervalDays:180,vendor:manu,vendorEmail:''});
  return [
    mk('eq1','GeneXpert IV','Cepheid GX-IV-16','Molecular Bay',  'operational',98.4,'2026-11-14','GX16-2291-A','Cepheid'),
    mk('eq2','Sysmex XN-330','Automated Hematology','Hematology Bench','operational',99.1,'2026-12-02','XN330-8841','Sysmex'),
    mk('eq3','Mindray BS-240','Clinical Chemistry','Chemistry Bench','maintenance',91.6,'2026-10-27','BS240-1173','Mindray'),
    mk('eq4','Hettich Rotina 420','Centrifuge','Sample Reception','operational',99.7,'2027-01-19','RT420-5520','Hettich'),
    mk('eq5','Labcold Blood Bank Fridge','2–8 °C Refrigeration','Blood Bank','warning',87.2,'2026-10-24','LC-RLF-0912','Labcold'),
    mk('eq6','Pima CD4 Analyser','Point-of-care CD4','HIV Clinic','offline',62.4,'2026-11-30','PIMA-3341','Abbott'),
    mk('eq7','Mindray BA-88A','Semi-auto Chemistry','Chemistry Bench','operational',96.8,'2027-02-08','BA88-7721','Mindray'),
    mk('eq8','ZEISS Primo Star','Binocular Microscope','Microbiology','operational',99.9,'2027-03-11','PS-4410','ZEISS')
  ];
}
/* ——— PBF rows that were invented, not recorded ————————————
   The old builder wrote `pbf0 … pbf7`, assessor "District PBF team", status
   "draft" and no note. Anything matching that fingerprint was generated, and is
   removed once; a row a person typed in never matches it. */
function dropInventedPbf(db){
  const rows=db.pbf||[];
  if(!rows.length) return;
  const invented=r=>/^pbf\d+$/.test(String(r.id||'')) && !r.manual &&
    ((r.assessor||'')==='District PBF team' || r.generated===true);
  const keep=rows.filter(r=>!invented(r));
  if(keep.length!==rows.length){
    db.pbf=keep;
    try{ db.meta=db.meta||{}; db.meta.pbfInventedPurged=true; }catch(e){}
  }
}
function buildChecklist(){
  return [
    {id:'ck1', section:'Organisation & management', item:'Quality manual approved and communicated', done:true, weight:5},
    {id:'ck2', section:'Organisation & management', item:'Document control register maintained', done:true, weight:5},
    {id:'ck3', section:'Personnel', item:'Competency records for all technical staff', done:true, weight:6},
    {id:'ck4', section:'Personnel', item:'Job descriptions signed and current', done:false, weight:4},
    {id:'ck5', section:'Equipment & facilities', item:'Preventive maintenance schedule executed', done:true, weight:6},
    {id:'ck6', section:'Equipment & facilities', item:'Temperature monitoring records complete', done:true, weight:5},
    {id:'ck7', section:'Pre-examination', item:'Sample acceptance criteria documented', done:true, weight:5},
    {id:'ck8', section:'Examination', item:'Validated methods and reference intervals', done:true, weight:7},
    {id:'ck9', section:'Examination', item:'Internal QC with Westgard rules', done:true, weight:8},
    {id:'ck10',section:'Examination', item:'EQA participation for all disciplines', done:true, weight:8},
    {id:'ck11',section:'Post-examination', item:'Critical value notification log', done:false, weight:5},
    {id:'ck12',section:'Post-examination', item:'Sample retention and disposal policy', done:true, weight:4},
    {id:'ck13',section:'Safety', item:'Biosafety manual and spill kit', done:true, weight:5},
    {id:'ck14',section:'Safety', item:'Sharps injury register reviewed', done:false, weight:4},
    {id:'ck15',section:'Improvement', item:'Non-conformances tracked to closure', done:true, weight:6},
    {id:'ck16',section:'Improvement', item:'Annual management review performed', done:false, weight:5},
    {id:'ck17',section:'Information', item:'LIS audit trail enabled and reviewed', done:true, weight:6},
    {id:'ck18',section:'Information', item:'Backup and restore tested', done:true, weight:4}
  ];
}
function buildQC(){
  const analytes=[
    {key:'WBC',unit:'×10⁹/L',mean:6.2,sd:0.42,level:'L2',analyzer:'Sysmex XN-330'},
    {key:'Hemoglobin',unit:'g/dL',mean:13.4,sd:0.55,level:'L2',analyzer:'Sysmex XN-330'},
    {key:'Glucose',unit:'mmol/L',mean:5.6,sd:0.31,level:'L2',analyzer:'Mindray BS-240'},
    {key:'Creatinine',unit:'µmol/L',mean:88,sd:5.2,level:'L2',analyzer:'Mindray BS-240'},
    {key:'ALT',unit:'U/L',mean:32,sd:2.6,level:'L2',analyzer:'Mindray BS-240'}
  ];
  const runs={};
  analytes.forEach((a,ai)=>{
    const r=U.rng('qc-'+a.key); const pts=[]; const days=28;
    let drift=0;
    for(let i=0;i<days;i++){
      drift += (r()-0.5)*0.09;
      let z = (r()-0.5)*3.2 + drift*1.4;
      if(a.key==='Creatinine' && i===13) z=3.4;
      if(a.key==='Glucose' && i===21) z=-2.35;
      if(a.key==='ALT' && i===24) z=2.6;
      if(a.key==='WBC' && i===6) z=-2.9;
      const val=+(a.mean + z*a.sd).toFixed(2);
      pts.push({date:U.addDays(U.todayISO(), -(days-1-i)), value:val, z:+z.toFixed(2)});
    }
    runs[a.key]={analyte:a, points:pts};
  });
  return {analytes, runs, updated:U.nowISO()};
}
function buildCompetency(db){
  const r=U.rng('competency-2026');
  const staff=(db.staff||[]).filter(s=>s.status==='active');
  const tests=BENCH_PANEL;
  const out=[];
  const assessors=['Kelvin SAMAHANI','Aurelie YANSONEYE'];
  tests.forEach(t=>{
    staff.forEach(s=>{
      const senior=/manager|senior|incharge/i.test(s.role)||/SAMAHANI|NSENGIYUMVA/.test(s.name);
      const roll=r();
      const level=senior?(roll<.72?'full':'supervised'):(roll<.38?'full':roll<.66?'supervised':roll<.85?'training':'none');
      if(level==='none') return;
      const expires=U.addDays(U.todayISO(), Math.round(-40+roll*430));
      out.push({id:'cp-'+t.code+'-'+s.id, staffId:s.id, testCode:t.code, level, expires, assessor:assessors[Math.floor(roll*assessors.length)], assessed:U.addDays(expires,-365)});
    });
  });
  return out;
}
function buildChecklist(){
  const rows=[
    ['ORG','Organisation & management','Quality manual and scope statement approved',5,true],
    ['ORG','Organisation & management','Impartiality and confidentiality declarations signed',5,true],
    ['ORG','Organisation & management','Laboratory management review (last 12 months)',5,false],
    ['PER','Personnel','Job descriptions and delegation of authority',4,true],
    ['PER','Personnel','Competency assessment for every assay reported',8,true],
    ['PER','Personnel','Continuing education plan for FY 2026/27',4,false],
    ['EQU','Equipment & facilities','Preventive maintenance schedule executed',6,true],
    ['EQU','Equipment & facilities','Calibration certificates current for all analysers',6,true],
    ['EQU','Equipment & facilities','Cold-chain monitoring records complete',5,true],
    ['PRE','Pre-examination','Specimen acceptance and rejection criteria displayed',5,true],
    ['PRE','Pre-examination','Chain of custody for referred samples',5,true],
    ['EXA','Examination','Validated methods and reference intervals',8,true],
    ['EXA','Examination','Internal QC with Westgard rules reviewed daily',8,true],
    ['EXA','Examination','External quality assessment for every discipline',8,true],
    ['POS','Post-examination','Result verification and authorisation trail',6,true],
    ['POS','Post-examination','Critical value reporting log',5,false],
    ['POS','Post-examination','Sample retention and disposal policy',4,true],
    ['SAF','Safety','Biosafety manual and spill kit available',5,true],
    ['SAF','Safety','Sharps injury register reviewed monthly',4,false],
    ['IMP','Improvement','Non-conformances tracked to closure',6,true],
    ['IMP','Improvement','Complaints and feedback register',4,false],
    ['IMP','Improvement','Audit programme for 2026/27',5,true]
  ];
  return rows.map((r,i)=>({id:'cl'+i, section:r[1], code:'ISO-'+r[0]+'-'+String(i+1).padStart(2,'0'), item:r[2], weight:r[3], done:r[4]}));
}
function buildSOPs(){
  return [];
}
// These references were explicitly identified as generated examples. Keep stored
// rows intact for recovery, but exclude them even if old clients added metadata.
const exampleIncidentRefs=new Set(['NC-2026-041','NC-2026-039','NC-2026-036','NC-2026-044','NC-2026-045','NC-2026-033']);
function buildIncidents(){ return []; }
S.realIncidents=function(){
  return (S.db().incidents||[]).filter(item=>!exampleIncidentRefs.has(String(item.ref||'').trim().toUpperCase()));
};
S.nextIncidentRef=function(date,incidents){
  const prefix='NC-'+String(date).slice(0,4)+'-';
  const used=new Set((incidents||[]).map(item=>String(item.ref||'').trim().toUpperCase()));
  exampleIncidentRefs.forEach(ref=>used.add(ref));
  let n=1; while(used.has(prefix+String(n).padStart(3,'0'))) n++;
  return prefix+String(n).padStart(3,'0');
};

/* Real stock only. The previous build generated a 12-month issue log and three
   lots per consumable so the charts looked busy; those were invented numbers and
   are no longer created. Everything below fills catalogue defaults the UI needs
   (unit, minimum, maximum) and never invents a movement or a lot. */
function ensureStockFields(db){
  db.catalog.consumables.forEach(c=>{
    if(c.min==null) c.min=c.threshold||10;
    if(c.max==null) c.max=(c.threshold||10)*3;
  });
  db.stock.deleted=db.stock.deleted||[];
}
function buildSuppliers(){ return SUPPLIERS.slice(); }
function buildSessions(){
  const now=Date.now();
  return [
    {id:'se1',device:'Chrome · Windows 11',where:'Ruli DH · Lab office',ip:'41.186.•.•',last:new Date(now-1000*60*3).toISOString(),current:true,trusted:true},
    {id:'se2',device:'Safari · iPhone 14',where:'Kigali · Mobile data',ip:'197.243.•.•',last:new Date(now-1000*60*60*5).toISOString(),current:false,trusted:true},
    {id:'se3',device:'Chrome · Android (bench tablet)',where:'Ruli DH · Reception',ip:'41.186.•.•',last:new Date(now-1000*60*60*26).toISOString(),current:false,trusted:true},
    {id:'se4',device:'Firefox · Ubuntu',where:'Musanze · District office',ip:'154.68.•.•',last:new Date(now-1000*60*60*72).toISOString(),current:false,trusted:false}
  ];
}
function buildLoginHistory(){
  const now=Date.now(); const r=U.rng('login');
  return Array.from({length:9},(_,i)=>({id:'lh'+i, ts:new Date(now-1000*60*60*(i*7+2)).toISOString(), device:i%3===0?'Safari · iPhone':'Chrome · Windows', ok:i!==6, where:'Ruli DH'}));
}

/* ——— Target turnaround —————————————————————————————
   A referral target is a property of the examination, not of the sample: a blood
   culture is given seven days wherever it is sent, a viral haemorrhagic fever three,
   and so on. The standard is written once here and travels with every sample that
   carries the test, so nobody has to type a number at the bench — and two samples of
   the same examination can never disagree about how long they are allowed.

   The department's standards:
     · blood culture                7 days
     · viral haemorrhagic fever     3 days  (Marburg, Rift Valley, Yellow Fever)
     · outbreak PCR (measles, pox)  5 days
     · HIV recency viral load       5 days
     · hepatitis                    7 days
     · TB culture                  21 days
   The table is the default. A per-test value saved in Settings → Test menu wins, and
   a sample that was given its own figure by hand keeps it. */
const TAT_VHF=['Marburg','PCR Rift Valley','PCR Yellow Fever','Ebola','Lassa','Crimean-Congo'];
const TAT_STANDARD={
  'Blood Culture':7,
  'TB Culture':21,
  'HIV Recency Viral Load':5,
  'Measles & Rubella PCR':5,
  'MonkeyPox PCR':5,
  'PCR Polio Virus':5,
  'Hepatitis (HEP)':7
};
TAT_VHF.forEach(n=>{ TAT_STANDARD[n]=3; });
const TAT_STANDARD_DEFAULT=3;
function standardTAT(test){
  const n=String(test||'');
  if(TAT_STANDARD[n]!=null) return TAT_STANDARD[n];
  if(TAT_VHF.some(v=>n.toLowerCase().indexOf(v.toLowerCase())>=0)) return 3;
  return null;
}
/* The examinations on a record. Older rows keep them as one string, newer rows as
   a list, and some rows only have `test` — read all three the same way, or a blood
   culture ends up judged as if its name were the whole manifest. */
function testNamesOf(x){
  if(!x) return [];
  if(Array.isArray(x.tests)) return x.tests.filter(Boolean);
  if(x.tests) return String(x.tests).split(' · ').filter(Boolean);
  return x.test?[x.test]:[];
}
function sampleTAT(test, settings, catalog){
  const t=(settings.tat||{})[test]; if(t) return t;
  const cat=((catalog||(DB&&DB.catalog)||{}).tests||[]).find(x=>x.name===test);
  if(cat && cat.tat!=null) return cat.tat;
  const std=standardTAT(test); if(std!=null) return std;
  return TAT_STANDARD_DEFAULT;
}
function generateSamples(seedDB,opts){
  opts=opts||{};
  const settings=seedDB.settings;
  const tests=BENCH_PANEL;
  const testsAll=seedDB.catalog.tests;
  const staff=seedDB.staff.filter(s=>s.status==='active');
  const hcs=seedDB.catalog.healthCenters.map(h=>h.name);
  const hospitals=seedDB.catalog.hospitals;

  const priorities=['Routine','Routine','Routine','STAT','Routine','Follow-up','STAT','Routine'];
  const out=[]; let seq=opts.seq||120000; const span=opts.days||45; const tag=opts.tag||'';
  const skipDates=opts.skipDates||null;
  for(let d=span-1; d>=0; d--){
    const date=U.addDays(U.todayISO(),-d);
    if(skipDates && skipDates.has(date)) continue;
    const dow=U.dow(date);
    const r=U.rng('smp-'+tag+date);
    const base = dow>=5 ? 3 : 8;
    const n = Math.max(0,Math.round((base + Math.floor(r()*4))*(opts.rate||1)));
    for(let i=0;i<n;i++){
      const t=tests[Math.floor(r()*tests.length)];
      const pri=priorities[Math.floor(r()*priorities.length)];
      const hc=hcs[Math.floor(r()*hcs.length)];
      const st=staff[Math.floor(r()*staff.length)];
      const hosp = (r()<0.22) ? hospitals[Math.floor(r()*hospitals.length)].name : 'Ruli DH - GeneXpert';
      seq += 1 + Math.floor(r()*3);
      const test=t.name;
      const tat=sampleTAT(test,settings,seedDB.catalog);
      const priBoost = pri==='STAT'? -0.6 : 0;
      const statuses=['Registered','Received','Pending','Resulted','Done'];
      let status;
      if(d===0) status = r()<0.5?'Registered':(r()<0.6?'Received':'Pending');
      else if(d<=2) status = r()<0.3?'Pending':(r()<0.7?'Resulted':'Done');
      else status = r()<0.12?'Pending':'Done';
      const collHour = 7+Math.floor(r()*10);
      const collectedAt = date+'T'+String(collHour).padStart(2,'0')+':'+String(Math.floor(r()*60)).padStart(2,'0')+':00';
      const dispatchedAt = status==='Registered'?null : date+'T'+String(Math.min(23,collHour+1+Math.floor(r()*2))).padStart(2,'0')+':'+String(Math.floor(r()*60)).padStart(2,'0')+':00';
      const receivedAt = dispatchedAt;
      const resultDelayH = Math.max(1,Math.round(tat*24*(0.35+r()*0.8)+priBoost*4));
      const resultedAt = status==='Done'||status==='Resulted' ? new Date(U.parseKigaliDateTime(collectedAt).getTime()+resultDelayH*3600*1000).toISOString() : null;
      const source = (d>=17 && out.length<6) ? 'register' : 'telemetry';
      const rec={
        id:'sm'+tag+seq, sampleId:'RDH-'+U.fyLabel().slice(-4)+'-'+String(seq).padStart(6,'0'), patientName:U.CONFIDENTIAL,
        patientId:'4'+Math.floor(r()*900000+100000), dob:'', sex:r()<0.55?'Female':'Male',
        test, testCode:t.code, cat:t.cat, hospital:hosp, healthFacility:hc, district:'Gakenke',
        collectionDate:date, sentDate:date, collectionAt:collectedAt, receivedAt, resultedAt,
        transporter: r()<0.5? st.name : '', status, resultDate: resultedAt?U.kigaliISO(new Date(resultedAt)):null,
        priority:pri, tatTargetDays:tat, notes:'', manifestId:null, source,
        collector:st.name, resultBy: resultedAt? st.name:null, flag:null, resultValue:null
      };
      out.push(rec);
    }
  }
  return out;
}

/* ——— Roster generation ————————————————————————————————————————————
   The plan the department works to, in their own words:

     · ONE name on the night — never two;
     · a night is held in a block of two or three consecutive nights. A single
       night is never handed out: two is the floor, three the ceiling, and automatic
       three-night blocks go to Patrick or to someone who explicitly opts in and whose
       consecutive-night limit allows it;
     · the weekend carries one person on the day and one on the night. Every
       other weekend cell is left blank — nobody is rostered at the weekend to
       fill the grid;
     · only the weekend technologist ever works `DN`, and only at the weekend.
       When she is away the weekend is split: one takes the days, another the
       nights — never a `DN` for anybody else;
     · the roster runs at least a week past the month it is named for, and the
       new month takes that week over from the month before. The first days of
       the month are therefore already planned while the monthly reports are
       being written — that week is the buffer;
     · the manager works the bench on weekdays like everybody else. No nights,
       no weekends, no public holidays — and never a month of his own leave.
*/
/* ——— A newcomer ———— (used by the plan generator and by the screens) ————
   Somebody's first thirty days in the department are day shifts only: they carry the
   bench on a weekday and are exempt from the weekend rota and from nights until the
   month of induction is over. `newcomerUntil` is the last day of that month; after it
   they are an ordinary member of the roster. `joinDate` is the first day they can be
   on a plan at all — before it, the sheet is hatched, not blank. */
function newcomerUntilOf(st){
  if(!st) return null;
  if(st.newcomerUntil) return String(st.newcomerUntil).slice(0,10);
  if(!st.joinDate) return null;
  return U.addDays(String(st.joinDate).slice(0,10),29);
}
function isNewcomerAt(st,iso){
  const until=newcomerUntilOf(st); if(!until||!iso) return false;
  return iso<=until;
}
function joinedBy(st,iso){
  const from=st&&st.joinDate?String(st.joinDate).slice(0,10):null;
  return !from||!iso||iso>=from;
}

function generatePlan(monthKey, seedDB){
  /* the rows run in the order the department reads its roster: the manager first,
     then the two post-holders, then the bench, and the weekend technologist last */
  const staff=S.rosterSorted(seedDB.staff.filter(s=>s.status==='active'));
  const leaves=(seedDB.leaves||[]).filter(l=>!/declin|reject/i.test(l.status||''));
  const idOf={}; (seedDB.staff||[]).forEach(s=>{ idOf[s.name]=s.id; });
  const leaveOn=(name,iso)=>{
    const id=idOf[name]; if(!id) return null;
    const l=leaves.find(x=>x.staffId===id && iso>=x.from && iso<=x.to);
    return l?S.leaveCode(l.type):null;
  };
  const onLeave=(name,iso)=>!!leaveOn(name,iso);
  const trainingOn=(person,iso)=>(seedDB.trainings||[]).some(t=>{
    const status=String(t&&t.status||'').trim().toLowerCase();
    return !!t&&!t.deleted&&!/^(cancelled|canceled|postponed)$/.test(status)
      &&!!t.start&&iso>=t.start&&iso<=String(t.end||t.start)
      &&(t.attendees||[]).includes(person.id);
  });
  /* A public holiday is a department rest day. Weekday holiday shifts are
     assigned separately from the surrounding night blocks; weekend coverage
     continues to use the regular weekend rota. */
  const holDays={}; (seedDB.holidays||[]).forEach(h=>{ if(h.date) holDays[h.date]=h.name||'Public holiday'; });
  const isHol=iso=>!!holDays[iso];

  /* ——— the span: the month and the first week of the next ———
     The plan carries seven days past the month. If that boundary is a public
     holiday, it runs through the next working day so earned holiday rest can be
     placed. The leading edge adds a date only when needed to complete a weekend
     or a night block at the start of the month. */
  const monthDays=U.monthRange(monthKey);
  const first=monthKey+'-01';
  /* Add the preceding weekday when a Friday opens the plan, or when an early
     weekday holiday is its first date, so the first night can join a block. */
  const dowFirst=U.dow(first);
  const start=dowFirst<5&&(dowFirst===4||(isHol(first)&&dowFirst>0))
    ?U.addDays(first,-1):first;
  let end=U.addDays(monthDays[monthDays.length-1],7);
  if(isHol(end)){
    end=U.addDays(end,1);
    while(U.dow(end)>=5||isHol(end)) end=U.addDays(end,1);
  }
  const dates=[];
  for(let iso=start; iso<=end; iso=U.addDays(iso,1)) dates.push(iso);

  /* ——— taking over from the month before ———
     The previous plan's own tail is adopted exactly as it stands, so the new
     month begins where the last one finished and nothing is re-decided twice. */
  const prevKey=U.monthKey(U.addDays(monthKey+'-01',-1));
  const prevEntry=seedDB.workingPlans&&seedDB.workingPlans[prevKey];
  const prev=prevEntry&&prevEntry.primary;
  const carried={};
  if(prev&&prev.dates){
    const prevRows={}; (prev.staff||[]).forEach(r=>{
      if(r.id)prevRows['id:'+r.id]=r;
      if(r.name)prevRows['name:'+r.name]=r;
    });
    dates.forEach(iso=>{
      const pi=prev.dates.indexOf(iso);
      if(pi<0) return;
      const day={};
      staff.forEach(s=>{
        const row=prevRows['id:'+s.id]||prevRows['name:'+s.name];
        const code=row&&Array.isArray(row.codes)?row.codes[pi]:undefined;
        day[s.name]=code==null?'':code;
      });
      carried[iso]=day;
    });
  }
  /* ——— who answers for the department ————
     While the manager is on leave somebody acts for him, and that person is then
     the manager for every roster rule: no nights, no weekend nights, and the
     service requisition. It is a fact of the month, not a setting. */
  const managerRow=staff.filter(s=>s.pattern==='manager')[0]||null;
  const managerAway=!!(managerRow && dates.some(iso=>onLeave(managerRow.name,iso)));
  const actingRow=managerAway? (staff.filter(s=>s.actingManager&&s.status==='active')[0]||null) : null;
  const isActing=s=>!!(actingRow&&s.name===actingRow.name);

  const grid={};                       // name -> one code per date (null = still to decide)
  staff.forEach(s=>{ grid[s.name]=dates.map(()=>null); });
  dates.forEach((iso,di)=>{
    const day=carried[iso]; if(!day) return;
    /* The preceding plan owns every overlapping date, including empty weekend
       cells and its leave codes. Do not fill or repaint any carried cell here. */
    staff.forEach(s=>{ grid[s.name][di]=day[s.name]===undefined?'':day[s.name]; });
  });

  /* the nights already settled by the take-over, and who holds day + night */
  const nights={}, dnOwner={};
  dates.forEach((iso,di)=>staff.forEach(s=>{
    const c=grid[s.name][di];
    if(c==='N'||c==='DN') nights[iso]=s.name;
    if(c==='DN') dnOwner[iso]=s.name;
  }));

  const nightEligible=s=>!!s&&!s.weekendOnly&&s.pattern!=='manager'
    &&s.nightPref!=='no'&&(Number(s.maxNights)||0)>0&&!isActing(s);
  const nightCap=s=>{
    const cap=Number(s&&s.maxConsecN);
    return cap>0?cap:(String(s&&s.nightPref)==='3'?3:2);
  };
  const crew=staff.filter(nightEligible);
  const patrick=crew.find(s=>/\bpatrick\s+ishimwe\b/i.test(String(s.name||'')))||null;
  /* Patrick is the only default three-night holder. Another person joins the
     automatic rotation only after a recorded declaration on their staff record;
     an existing/manual plan remains untouched by this generation rule. */
  const mayAutoTakeThreeNights=s=>s===patrick||s.threeNightVolunteer===true;
  const weekendTechnologist=staff.filter(s=>s.weekendOnly);
  /* A night counts against the ceiling of the month it falls in: the plan runs a
     week into the next month, and that week belongs to that month's count. */
  const nightCount={}; staff.forEach(s=>{ nightCount[s.name]={}; });
  const nightOf=(name,m)=>((nightCount[name]||{})[m]||0);
  dates.forEach(iso=>{ const n=nights[iso]; if(!n) return; const m=iso.slice(0,7);
    nightCount[n][m]=(nightCount[n][m]||0)+1; });

  const weekendDay={};                 // iso -> name, when the weekend is split
  const holidayDay={};                 // iso -> name, the public-holiday day shift
  const holidayCompOffRequests=[];     // one working-day rest for each non-weekend-only day shift
  const holidayCompOff={};             // name -> iso -> true, written as OFF below
  const holidayCompOffs=[];            // auditable earned date and scheduled rest date
  const restOff={}, restRbw={};
  /* A holiday duty already written by the preceding plan remains untouched, but
     its day worker still earns a weekday rest if the new plan can place one. */
  if(prev&&Array.isArray(prev.dates)) dates.forEach(iso=>{
    if(!isHol(iso)||!carried[iso]) return;
    const pi=prev.dates.indexOf(iso); if(pi<0) return;
    (prev.staff||[]).forEach(r=>{
      const code=(r.codes||[])[pi], st=staff.find(s=>s.name===r.name);
      if(st&&!st.weekendOnly&&(code==='D'||code==='DN'))
        holidayCompOffRequests.push({name:r.name,earnedOn:iso,source:'carried'});
    });
  });
  /* the holiday rota: a count per person, carried over from the month before so
     the duty really does alternate instead of restarting every month. */
  const holCount={}; staff.forEach(s=>{ holCount[s.name]=0; });
  let holCursor=0;
  if(prev&&prev.dates){
    prev.dates.forEach((iso,pi)=>{
      if(!isHol(iso)) return;
      (prev.staff||[]).forEach(r=>{ const c=(r.codes||[])[pi];
        if(c==='D'||c==='N'||c==='DN') holCount[r.name]=(holCount[r.name]||0)+1; });
    });
  }
  /* ——— what the months before already gave everybody ————————————————
     Fairness is not a question about one month. A name who carried eight nights in
     September, eight in October and eight in November is not level with one who
     carried four, and a plan that weighs only its own run hands the December nights
     to the same person again. The three months before are read off their stored
     plans — nights, and the holiday duties — and the pick is weighed by that plus
     whatever the current run has given. A month with no stored plan contributes
     nothing, so the count is never invented. */
  const histNights={}, histHols={};
  staff.forEach(s=>{ histNights[s.name]=0; histHols[s.name]=0; });
  const seenDay={};
  const histKeys=[]; { let k=prevKey;
    for(let i=0;i<3;i++){ histKeys.push(k); k=U.monthKey(U.addDays(k+'-01',-1)); } }
  histKeys.forEach(k=>{
    const e=seedDB.workingPlans&&seedDB.workingPlans[k];
    const p=e&&e.primary;
    if(!p||!Array.isArray(p.dates)) return;
    p.dates.forEach((iso,di)=>{
      if(seenDay[iso]) return;
      seenDay[iso]=1;
      (p.staff||[]).forEach(r=>{
        const c=(r.codes||[])[di];
        /* the month just gone counts double: it is the one a reader remembers, and
           the one whose nights the next plan should visibly pay back */
        const mult=(k===prevKey)?2:1;
        if(c==='N'||c==='DN') histNights[r.name]=(histNights[r.name]||0)+mult;
        if(isHol(iso)&&(c==='D'||c==='N'||c==='DN')) histHols[r.name]=(histHols[r.name]||0)+1;
      });
    });
  });
  /* the holiday rota starts from the record, not from zero at every month */
  staff.forEach(s=>{ holCount[s.name]=(holCount[s.name]||0)+((histHols[s.name]||0)); });

  const markRest=(box,name,iso)=>{ (box[name]=box[name]||{})[iso]=true; };
  const runBefore=(name,iso)=>{ let n=0, d=U.addDays(iso,-1);
    while(nights[d]===name && n<4){ n++; d=U.addDays(d,-1); } return n; };
  const runAfter=(name,iso)=>{ let n=0, d=U.addDays(iso,1);
    while(nights[d]===name && n<4){ n++; d=U.addDays(d,1); } return n; };
  /* Six months of employment, counted to the month: the holidays that fall early in
     the week go to somebody who has been in the department long enough to work them
     unsupervised, and the newer names take the Thursday, the Friday and the weekend
     duty instead. */
  const monthsServed=(s,iso)=>{
    const j=String((s&&s.joinDate)||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(j)) return 999;
    const a=U.parseISO(j), b=U.parseISO(String(iso).slice(0,10));
    return (b.getFullYear()-a.getFullYear())*12+(b.getMonth()-a.getMonth());
  };
  const isSenior=(s,iso)=>monthsServed(s,iso)>=6;
  const canTake=(s,block)=>{
    if(!nightEligible(s)||!Array.isArray(block)||!block.length) return false;
    const cap=nightCap(s);
    if(block.length>cap||block.some((iso,i)=>i>0&&U.addDays(block[i-1],1)!==iso)) return false;
    if(!block.every(iso=>!onLeave(s.name,iso)&&!trainingOn(s,iso))) return false;
    /* The first thirty days are day shifts. A weekday holiday night belongs to a
       real block, and its day worker must be somebody else. */
    if(block.some(iso=>isNewcomerAt(s,iso)||holidayDay[iso]===s.name)) return false;
    const before=runBefore(s.name,block[0]), after=runAfter(s.name,block[block.length-1]);
    if(block.length===1&&before+block.length+after<2) return false;
    const resultingRun=before+block.length+after;
    if(resultingRun>cap) return false;
    if(resultingRun>=3&&!mayAutoTakeThreeNights(s)) return false;
    const per={}; block.forEach(iso=>{ const m=iso.slice(0,7); per[m]=(per[m]||0)+1; });
    return Object.keys(per).every(m=>nightOf(s.name,m)+per[m]<=(s.maxNights||12));
  };
  /* The load a pick is weighed by is the whole run of the plan, not the calendar
     month of the block: the plan runs a week into the next month, and counting
     only that week would put a name who has carried nothing all month level with
     one who has just finished a block. The ceiling stays per month, above. */
  const runLoadOf=s=>dates.reduce((n,iso)=>n+(nights[iso]===s.name?1:0),0);
  /* ——— the names a month goes easiest on ————————————————————————————
     A month can be marked, on the person's own record, as one they are not to be
     put on the nights for. The plan then picks everybody else first and turns to
     them only when nobody else can take the block, which is the least the rules
     allow while every night still has a name against it. It is a record field, so
     it can be set, changed or cleared on the staff card, and any cell can still be
     repainted by hand afterwards. */
  const lightMonths=s=>(s&&Array.isArray(s.lightMonths))?s.lightMonths:[];
  /* the test is made on the day the block falls on, not on the month the plan is
     named for: a November plan writes the first week of December, and a name kept
     off December's nights must not be given one there either */
  const isLight=(s,iso)=>{ const m=lightMonths(s);
    return m.indexOf(String(iso||monthKey).slice(0,7))>=0 || m.indexOf(monthKey)>=0; };
  const isLightInBlock=(s,block)=>block.some(iso=>isLight(s,iso));
  /* The month being written is evened out first; where two names stand level in it,
     the one who has carried fewer nights over the months before takes the block. So
     the month stays balanced to a night or two, and month after month the work
     walks round the bench instead of settling on the same two names. */
  const loadAt=(s,iso,block)=>runLoadOf(s)*100+(histNights[s.name]||0)
    +((block?isLightInBlock(s,block):isLight(s,iso))?100000:0);
  const loadOf=s=>loadAt(s,dates[0]);

  /* ——— week by week ——— */
  const weekStarts=[]; dates.forEach((iso,i)=>{ if(U.dow(iso)===0||i===0) weekStarts.push(i); });
  weekStarts.forEach(wi=>{
    const week=[];
    for(let j=wi;j<dates.length;j++){ if(j>wi && U.dow(dates[j])===0) break; week.push(dates[j]); }
    const isOpen=iso=>!carried[iso];

    /* ——— the weekend ——— */
    const sat=week.filter(iso=>U.dow(iso)===5)[0];
    const sun=week.filter(iso=>U.dow(iso)===6)[0];
    const wkDays=[sat,sun].filter(iso=>iso&&isOpen(iso));
    if(wkDays.length){
      /* a newcomer is exempt from the weekend until the month of induction is over */
      const eligible=s=>wkDays.every(iso=>!isNewcomerAt(s,iso));
      /* where the weekend technologist is away and the bench has nobody free for the
         nights, the newest names are asked rather than leaving the weekend open —
         the department runs day and night at the weekend, and an uncovered night is
         worse than a newcomer on it */
      const own=weekendTechnologist.filter(s=>eligible(s)
        &&wkDays.every(iso=>!onLeave(s.name,iso)&&!trainingOn(s,iso)))[0];
      if(own){
        /* she takes Saturday and Sunday, day and night, on `DN` — and she is the
           only person on the roster ever given `DN` */
        wkDays.forEach(iso=>{
          nights[iso]=own.name; dnOwner[iso]=own.name;
          if(isHol(iso)) holCount[own.name]=(holCount[own.name]||0)+1;
        });
      } else {
        /* she is away: one takes the days, another the nights */
        const fri=week.filter(iso=>U.dow(iso)===4)[0];
        const friNight=fri?nights[fri]:null;
        const free=staff.filter(s=>!s.weekendOnly && s.pattern!=='manager' && !isActing(s)
          && eligible(s) && wkDays.every(iso=>!onLeave(s.name,iso)&&!trainingOn(s,iso)));
        const dayPick=free.filter(s=>crew.indexOf(s)<0 && s.name!==friNight)[0]
          || free.filter(s=>s.name!==friNight)[0] || free[0] || null;
        const nightPool=crew.filter(s=>s!==dayPick && s.name!==friNight && canTake(s,wkDays));
        const nightPick=(nightPool.length?nightPool:
          /* nobody on the normal night rota can take the weekend: ask the rest of the
             bench, newcomers included, so the two nights are covered */
          staff.filter(s=>s!==dayPick && s.name!==friNight && !s.weekendOnly && s.pattern!=='manager'
            && wkDays.every(iso=>!onLeave(s.name,iso)&&!trainingOn(s,iso)) && canTake(s,wkDays)))
          .sort((a,b)=>loadOf(a)-loadOf(b))[0] || null;
        if(dayPick){
          wkDays.forEach(iso=>{
            weekendDay[iso]=dayPick.name;
            if(isHol(iso)){
              holCount[dayPick.name]=(holCount[dayPick.name]||0)+1;
              if(!dayPick.weekendOnly)holidayCompOffRequests.push({name:dayPick.name,earnedOn:iso,source:'weekend'});
            }
          });
          /* the day worker is off the Friday before — the week never runs seven
             days — and off again on the Monday after */
          markRest(restOff,dayPick.name,U.addDays(wkDays[0],-1));
          markRest(restOff,dayPick.name,U.addDays(wkDays[wkDays.length-1],1));
        }
        if(nightPick){
          wkDays.forEach(iso=>{ nights[iso]=nightPick.name;
            const m=iso.slice(0,7); nightCount[nightPick.name][m]=(nightCount[nightPick.name][m]||0)+1;
            if(isHol(iso)) holCount[nightPick.name]=(holCount[nightPick.name]||0)+1;
          });
          /* ——— RBW · Rest Before Work ———
             Nobody covered the weekend, so this person carried both weekend
             nights on top of their week. The day that owes them is taken on the
             Friday BEFORE the weekend, not on the Tuesday after it: Tuesday is a
             heavy clinic day and the bench keeps every pair of hands it has for
             Monday to Wednesday. That is the only case in which RBW is ever
             written onto a plan — it is not a mechanical second day off after
             every block of nights. */
          /* A name who goes on leave straight after the weekend does not need the
             rest — the leave is the rest, and writing RBW on the Friday would
             promise a Monday off that the leave register has already spoken for */
          const monAfter=U.addDays(wkDays[wkDays.length-1],1);
          if(fri && !nights[fri] && !onLeave(nightPick.name,monAfter)) markRest(restRbw,nightPick.name,fri);
        }
      }
    }

    /* ——— the public holidays ———
       A weekday holiday gets one rotating day worker. Its night is assigned with
       the surrounding weekday nights, so it belongs to a normal two- or three-night
       block held by someone else. The manager is excluded unless he chose holidays. */
    const holWk=week.filter(iso=>isHol(iso) && isOpen(iso) && U.dow(iso)<5);
    holWk.forEach(iso=>{
      if(nights[iso]) return;
      /* A holiday early in the week — Monday to Wednesday — is a working day of the
         hardest kind, so it goes to somebody who has served six months or more; the
         newer names take the Thursday, the Friday and the weekend duties. Where the
         bench has nobody senior free, the rule steps aside rather than leave the day
         uncovered. */
      /* U.dow counts Monday as 0, so the early half of the week is 0, 1 and 2 */
      const early=U.dow(iso)<=2;
      const eligibleFor=list=>{
        const senior=list.filter(s=>isSenior(s,iso));
        return (early&&senior.length)?senior:list;
      };
      const allBench=staff.filter(s=>!s.weekendOnly && (s.pattern!=='manager'||s.worksHolidays)
        && !isNewcomerAt(s,iso) && !onLeave(s.name,iso)&&!trainingOn(s,iso));
      /* Keep the breathing space around an earlier holiday day shift where another
         eligible worker is available; coverage wins only if that leaves no choice. */
      const restedBench=allBench.filter(s=>!(restOff[s.name]||{})[iso]&&!(restRbw[s.name]||{})[iso]);
      const bench=restedBench.length?restedBench:allBench;
      /* a month a name is being kept off the nights for keeps them off the holiday
         duty too, and only comes into it when nobody else is left */
      const lightFree=bench.filter(s=>!isLight(s,iso));
      const free=eligibleFor((lightFree.length?lightFree:bench));
      if(!free.length) return;
      /* the rota turns one place each time, and the lightest holiday load wins */
      const turn=holCursor%free.length;
      const rota=free.slice(turn).concat(free.slice(0,turn));
      const byRota=list=>list.slice().sort((a,b)=>
        (holCount[a.name]||0)-(holCount[b.name]||0)
        || rota.indexOf(a)-rota.indexOf(b));
      const dayPick=byRota(rota)[0] || null;
      if(dayPick){
        holidayDay[iso]=dayPick.name;
        holCount[dayPick.name]=(holCount[dayPick.name]||0)+1;
        markRest(restOff,dayPick.name,U.addDays(iso,-1));
        markRest(restOff,dayPick.name,U.addDays(iso,1));
        if(!dayPick.weekendOnly)holidayCompOffRequests.push({name:dayPick.name,earnedOn:iso,source:'weekday'});
      }
      holCursor++;
    });

    /* ——— the weekdays ——— */
    const runs=[]; let cur=[];
    week.filter(iso=>U.dow(iso)<5).forEach(iso=>{
      if(isOpen(iso)) cur.push(iso);
      else if(cur.length){ runs.push(cur); cur=[]; }
    });
    if(cur.length) runs.push(cur);
    const sizesOf=n=>{ if(n<=0) return []; if(n===1) return [1]; if(n===2) return [2];
      if(n===3) return [3]; if(n===4) return [2,2]; return [3].concat(sizesOf(n-3)); };
    const nightRankOf=s=>{
      const rank=Number(s&&s.nightRank);
      if(rank>0) return rank;
      const name=String(s&&s.name||'');
      if(/\bpatrick\s+ishimwe\b/i.test(name)) return 1;
      if(/\bjean\s*paul\s+nsengiyumva\b/i.test(name)) return 2;
      return 9;
    };
    const nightCandidateOrder=(list,block,size)=>list.slice().sort((a,b)=>{
      const light=(isLightInBlock(a,block)?1:0)-(isLightInBlock(b,block)?1:0);
      if(light) return light;
      if(block.some(isHol)){
        const holidayLoad=(holCount[a.name]||0)-(holCount[b.name]||0);
        if(holidayLoad) return holidayLoad;
      }
      const load=loadAt(a,block[0],block)-loadAt(b,block[0],block);
      if(load) return load;
      return size===3?nightRankOf(a)-nightRankOf(b):0;
    });
    const hasPatrickWedFri=month=>!!patrick&&dates.some(iso=>iso.slice(0,7)===month
      &&U.dow(iso)===2&&nights[iso]===patrick.name
      &&nights[U.addDays(iso,1)]===patrick.name&&nights[U.addDays(iso,2)]===patrick.name);
    /* When the plan ends with a one-night Monday or the second pair of a
       Monday–Thursday run, the following plan would otherwise inherit a fragment
       that cannot be staffed on its own. Choose the tail holder as a real 3-night
       block that the next plan can carry forward; the next month sees that holder
       immediately before its open dates and completes the same block. */
    const boundaryContinuation=(block,size)=>{
      const tail=dates[dates.length-1];
      if(block[block.length-1]!==tail) return [];
      const next=U.addDays(tail,1);
      if(U.dow(next)>=5) return [];
      const followingWeek=[];
      for(let iso=next;U.dow(iso)<5;iso=U.addDays(iso,1)) followingWeek.push(iso);
      if(!followingWeek.length||followingWeek.some(isHol)) return [];
      const nextSize=sizesOf(followingWeek.length)[0];
      if(!nextSize||size+nextSize>3) return [];
      return followingWeek.slice(0,nextSize);
    };
    const pickNightBlock=(block,size,lastHolder,excluded)=>{
      const exclude=new Set(excluded||[]), before=U.addDays(block[0],-1);
      const continuation=boundaryContinuation(block,size);
      const choose=candidateBlock=>{
        const isPatrickWedFri=candidateBlock.length===3&&U.dow(candidateBlock[0])===2
          &&candidateBlock.every((iso,i)=>iso===U.addDays(candidateBlock[0],i));
        const overPatrickWedFriLimit=s=>{
          if(s!==patrick||!isPatrickWedFri) return false;
          const monWed=[U.addDays(candidateBlock[0],-2),U.addDays(candidateBlock[0],-1),candidateBlock[0]];
          return canTake(patrick,monWed)||hasPatrickWedFri(candidateBlock[0].slice(0,7));
        };
        const prevName=nights[before];
        if(prevName){
          const prior=staff.find(s=>s.name===prevName&&crew.indexOf(s)>=0);
          if(prior&&!exclude.has(prior.name)&&!overPatrickWedFriLimit(prior)
            &&runBefore(prior.name,block[0])+candidateBlock.length<=nightCap(prior)
            &&canTake(prior,candidateBlock)) return prior;
        }
        const pool=crew.filter(s=>!exclude.has(s.name)&&s.name!==lastHolder
          &&nights[before]!==s.name&&!overPatrickWedFriLimit(s)
          &&canTake(s,candidateBlock)&&(candidateBlock.length!==3||nightCap(s)>=3));
        return nightCandidateOrder(pool,candidateBlock,candidateBlock.length)[0]||null;
      };
      if(continuation.length){
        const bridged=choose(block.concat(continuation));
        if(bridged) return bridged;
      }
      return choose(block);
    };
    const writeNightBlock=(block,pick)=>{
      if(!pick) return false;
      block.forEach(iso=>{
        nights[iso]=pick.name;
        const m=iso.slice(0,7);
        nightCount[pick.name][m]=(nightCount[pick.name][m]||0)+1;
        if(isHol(iso)) holCount[pick.name]=(holCount[pick.name]||0)+1;
      });
      return true;
    };
    runs.forEach(run=>{
      let lastHolder=null;
      const fullMonToFri=run.length===5&&U.dow(run[0])===0
        &&run.every((iso,i)=>iso===U.addDays(run[0],i));
      let usedPatrickAlt=false;
      if(fullMonToFri&&patrick){
        const monWed=run.slice(0,3), wedFri=run.slice(2,5), monTue=run.slice(0,2);
        const patternMonth=wedFri[0].slice(0,7);
        if(!hasPatrickWedFri(patternMonth)&&!canTake(patrick,monWed)&&canTake(patrick,wedFri)){
          const other=pickNightBlock(monTue,2,lastHolder,[patrick.name]);
          if(other&&canTake(patrick,wedFri)){
            writeNightBlock(monTue,other);
            lastHolder=other.name;
            writeNightBlock(wedFri,patrick);
            lastHolder=patrick.name;
            usedPatrickAlt=true;
          }
        }
      }
      if(usedPatrickAlt) return;
      let at=0;
      sizesOf(run.length).forEach(size=>{
        const block=run.slice(at,at+size); at+=size;
        const pick=pickNightBlock(block,size,lastHolder,[]);
        if(!pick) return;
        writeNightBlock(block,pick);
        lastHolder=pick.name;
      });
    });
  });

  /* ——— every night is paid back with a day off ——————————————
     One night worked is one day owed. A two-night Monday–Tuesday block is OFF
     Wednesday and Thursday, then back Friday. A three-night Monday–Wednesday block
     is OFF Thursday and Friday; the weekend-only rota covers Saturday and Sunday,
     and the weekday night worker returns Monday.
       · a weekday block, including one that contains a public holiday, finishes
         with as many days off as it had nights, starting the next morning;
       · only a block that actually reaches a weekend uses the weekend settlement —
         the rest before it (RBW on the Friday) and the Monday after it.
     A day owed that lands on a Saturday or Sunday is NOT written into the grid —
     the weekend stays clean — but it is recorded on the plan in `meta.compOffs`,
     so the debt is visible even when the cell is empty. */
  const compOff={};                    // name -> iso -> true (written as OFF)
  const compOffWeekend={};             // name -> iso -> true (recorded, left blank)
  const owedTotals={};                 // name -> {owed, written, withheld, settledBefore}
  const addOwed=(name,iso)=>{          // one day owed, written or only recorded
    const t=owedTotals[name]=owedTotals[name]||{owed:0,written:0,withheld:0,settledBefore:0};
    t.owed++;
    if(U.dow(iso)>=5||isHol(iso)){
      compOffWeekend[name]=compOffWeekend[name]||{};
      if(!compOffWeekend[name][iso]&&!(compOff[name]&&compOff[name][iso])){ compOffWeekend[name][iso]=true; t.withheld++; }
      return;
    }
    compOff[name]=compOff[name]||{};
    if(!compOff[name][iso]&&!(compOffWeekend[name]&&compOffWeekend[name][iso])){ compOff[name][iso]=true; t.written++; }
  };
  staff.forEach(s=>{
    if(s.weekendOnly) return;          // she rests Monday to Friday by definition
    let i=0;
    while(i<dates.length){
      if(nights[dates[i]]!==s.name){ i++; continue; }
      let j=i; while(j+1<dates.length && nights[dates[j+1]]===s.name) j++;
      const from=dates[i], to=dates[j], len=j-i+1;
      const overRest=U.dow(from)>=5||U.dow(to)>=5;
      if(overRest){
        /* the Monday after is written; anything beyond that was already paid in
           the rest taken before the weekend */
        const mon=U.addDays(to,1);
        if(mon<=dates[dates.length-1]&&nights[mon]!==s.name) addOwed(s.name,mon);
        const t=owedTotals[s.name]=owedTotals[s.name]||{owed:0,written:0,withheld:0,settledBefore:0};
        t.owed+=Math.max(0,len-1); t.settledBefore+=Math.max(0,len-1);
      } else {
        for(let k=1;k<=len;k++){
          const iso=U.addDays(to,k);
          if(iso>dates[dates.length-1]) break;
          if(nights[iso]===s.name) continue;          // on duty: nothing to write
          addOwed(s.name,iso);
        }
      }
      i=j+1;
    }
  });
  const compOffs=Object.keys(owedTotals).map(name=>{
    const t=owedTotals[name];
    return {name, owed:t.owed, written:t.written, withheld:t.withheld,
      settledBefore:t.settledBefore,
      days:Object.keys(compOff[name]||{}).sort(),
      weekendDays:Object.keys(compOffWeekend[name]||{}).sort()};
  }).filter(r=>r.owed>0);

  /* Every non-weekend-only public-holiday day shift earns one weekday off. An
     existing OFF/RBW immediately after the duty can satisfy it; otherwise place
     a new OFF on the next available working day, preferring not to thin Tuesdays. */
  const holidayCompOffUsed={};
  const compRequests=holidayCompOffRequests.slice().sort((a,b)=>
    a.earnedOn.localeCompare(b.earnedOn)||a.name.localeCompare(b.name));
  const workdayOffAlreadyExists=(st,iso,di)=>{
    if(carried[iso]){
      const code=carried[iso][st.name];
      return code==null||code===''||code==='OFF'||code==='RBW';
    }
    return !!((compOff[st.name]||{})[iso]||(restOff[st.name]||{})[iso]
      ||(restRbw[st.name]||{})[iso]);
  };
  const compRestOptions=req=>{
    const st=staff.find(s=>s.name===req.name);
    if(!st||st.weekendOnly) return [];
    return dates.filter(iso=>iso>req.earnedOn&&U.dow(iso)<5&&!isHol(iso)
      &&joinedBy(st,iso)&&!onLeave(st.name,iso));
  };
  compRequests.forEach(req=>{
    const st=staff.find(s=>s.name===req.name);
    if(!st||st.weekendOnly) return;
    holidayCompOffUsed[st.name]=holidayCompOffUsed[st.name]||{};
    const options=compRestOptions(req).filter(iso=>!holidayCompOffUsed[st.name][iso]);
    const existing=options.find(iso=>workdayOffAlreadyExists(st,iso,dates.indexOf(iso)));
    const newOff=options.filter(iso=>{
      const di=dates.indexOf(iso);
      return !workdayOffAlreadyExists(st,iso,di)&&nights[iso]!==st.name
        &&grid[st.name][di]==null;
    }).sort((a,b)=>{
      const tue=(U.dow(a)===1?1:0)-(U.dow(b)===1?1:0);
      return tue||a.localeCompare(b);
    })[0];
    const chosen=existing||newOff||null;
    if(!chosen){
      holidayCompOffs.push({name:req.name,earnedOn:req.earnedOn,date:null,
        source:req.source,pending:true});
      return;
    }
    holidayCompOffUsed[st.name][chosen]=true;
    if(!existing){
      holidayCompOff[st.name]=holidayCompOff[st.name]||{};
      holidayCompOff[st.name][chosen]=true;
    }
    holidayCompOffs.push({name:req.name,earnedOn:req.earnedOn,date:chosen,
      source:req.source,alreadyOff:!!existing});
  });

  /* ——— the daily grid ——— */
  dates.forEach((iso,di)=>{
    const weekend=U.dow(iso)>=5||isHol(iso);
    staff.forEach(s=>{
      if(grid[s.name][di]!==null) return;               // taken over from the month before
      const lv=leaveOn(s.name,iso);
      if(lv){ grid[s.name][di]=lv; return; }
      /* the days before somebody's first day are hatched, not blank: the sheet says
         “not yet employed” rather than “at home” */
      if(!joinedBy(s,iso)){ grid[s.name][di]='BE'; return; }
      /* The attendance register makes the trainee unavailable in a new draft. */
      if(trainingOn(s,iso)){ grid[s.name][di]='TR'; return; }
      if(weekend){
        /* only the people actually rostered carry a code at the weekend; every
           other weekend cell stays blank */
        if(nights[iso]===s.name){ grid[s.name][di]=dnOwner[iso]===s.name?'DN':'N'; return; }
        if(weekendDay[iso]===s.name||holidayDay[iso]===s.name){ grid[s.name][di]='D'; return; }
        grid[s.name][di]=''; return;
      }
      if(s.weekendOnly){ grid[s.name][di]='OFF'; return; }
      if(nights[iso]===s.name){ grid[s.name][di]='N'; return; }
      if((holidayCompOff[s.name]||{})[iso]){ grid[s.name][di]='OFF'; return; }
      /* the days a block of nights has earned, written in the working week */
      if((compOff[s.name]||{})[iso]){ grid[s.name][di]='OFF'; return; }
      if((restOff[s.name]||{})[iso]){ grid[s.name][di]='OFF'; return; }
      if((restRbw[s.name]||{})[iso]){ grid[s.name][di]='RBW'; return; }
      grid[s.name][di]='D';
    });
  });

  const carriedKeys=Object.keys(carried).sort();
  const carriedFrom=carriedKeys[0]||null;
  const carriedThrough=carriedKeys[carriedKeys.length-1]||null;
  const plan={
    label:U.monthLabel(monthKey), dates,
    staff:staff.map(s=>({name:s.name, id:s.id, codes:grid[s.name]})),
    meta:{date:U.todayISO(), fy:U.fyInfo(monthKey+'-01').label, period:U.monthLabel(monthKey),
      generated:true, draft:true, carriedFrom, carriedThrough,
      actingManager:actingRow?actingRow.name:null,
      /* the days owed for nights, including the ones that fell on a weekend and
         are therefore recorded only — the grid stays clean, the debt does not
         disappear */
      compOffs,
      holidayCompOffs,
      runsThrough:dates[dates.length-1],
      note:carriedFrom?('Takes over from the '+U.monthLabel(prevKey)+' plan to '+U.addDays(carriedFrom,-1)
        +'; runs through '+U.fmtDateShort(dates[dates.length-1])):('Runs through '+U.fmtDateShort(dates[dates.length-1]))}
  };
  return plan;
}

/* ——— Migration / normalisation ————————————————— */
let DB=null, listeners=[], saveTimer=null, dirty=false;
/* ——— Identifiers ————————————————————————————————
   A reference laboratory does not number samples by the sending hospital. The test
   and the month carry the meaning, so the ID is readable without a lookup table:

     sample    R + <test code> + MMYY + 4 digits    RBC10260001
               remote · blood culture · October 2026 · first sample of that month

     manifest  <test code> + YYMMDD + 4 alphanumerics  BC261027A001
               blood culture manifest · created 27 October 2026 · tail A001, A002 … A00A

   Counters live in `meta.sampleCounters` and `meta.manifestSerial`, so a number is
   never reused on this device even after the month rolls over. */
function pad2(n){ return String(n).padStart(2,'0'); }
function idDate(when){
  if(!when) return new Date();
  const d=new Date(String(when).slice(0,10)+'T12:00:00');
  return isNaN(d)?new Date():d;
}
/* The code on the test menu is the code in the ID. Never the hospital, never an initial. */
S.testCode=function(testName){
  const list=(S.allTests?S.allTests():(S.db().catalog.tests||[]));
  const t=list.find(x=>x&&x.name===testName);
  if(t&&t.code) return String(t.code).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,3);
  const words=String(testName||'').toUpperCase().replace(/[^A-Z0-9 ]/g,' ').trim().split(/\s+/).filter(Boolean);
  const guess=words.map(w=>w[0]).join('').slice(0,3);
  return guess||'GEN';
};
S.sampleId=function(testName,when){
  const d=idDate(when), code=S.testCode(testName);
  const tag=pad2(d.getMonth()+1)+String(d.getFullYear()).slice(-2);
  const key='S'+code+tag;
  const c=((S.db().meta.sampleCounters)||{})[key]||0;
  return 'R'+code+tag+String(c+1).padStart(4,'0');
};
/* Bump the counter. Called inside the commit that stores the sample. */
S.takeSampleId=function(testName,when,db){
  const d=idDate(when), code=S.testCode(testName);
  const tag=pad2(d.getMonth()+1)+String(d.getFullYear()).slice(-2);
  const key='S'+code+tag;
  db.meta.sampleCounters=db.meta.sampleCounters||{};
  const next=(db.meta.sampleCounters[key]||0)+1;
  db.meta.sampleCounters[key]=next;
  return 'R'+code+tag+String(next).padStart(4,'0');
};
/* The tail is four characters and it is alphanumeric, not a plain number: the serial is
   written in base 36 with the first character filled from the letter range (36³ = A000),
   so the first manifest of a day reads A001, the tenth A00A, the thirty-seventh A010 —
   still ordered, still unique, and never a run of digits only. */
const TAIL_OFFSET=10*36*36*36;   /* A000 in base 36 */
function manifestTail(serial){
  const n=Math.max(1,Number(serial)||1);
  return (n+TAIL_OFFSET).toString(36).toUpperCase().padStart(4,'0');
}
S.manifestTail=manifestTail;
S.manifestId=function(testName,when){
  const d=idDate(when), code=S.testCode(testName);
  const stamp=String(d.getFullYear()).slice(-2)+pad2(d.getMonth()+1)+pad2(d.getDate());
  return code+stamp+manifestTail(Number((S.db().meta.manifestSerial)||0)+1);
};
S.takeManifestId=function(testName,when,db){
  const d=idDate(when), code=S.testCode(testName);
  const stamp=String(d.getFullYear()).slice(-2)+pad2(d.getMonth()+1)+pad2(d.getDate());
  db.meta.manifestSerial=(Number(db.meta.manifestSerial)||0)+1;
  return code+stamp+manifestTail(db.meta.manifestSerial);
};

/* ——— One month, one row per person ————————————————
   A month's plan is a roster: each member of staff is one row, each day one column.
   Older builds could append an archived version's rows to the plan in force — which
   put the same name on the sheet several times — and a plan that has been through
   that repair reads as a mess. This puts a plan back into shape: the first row for a
   name is kept (that is the row in force; the copies came after it), later duplicates
   are dropped, and a repeated date is dropped with its column. It changes nothing
   else — no shift is moved, no leave is touched, no name is added. */
function tidyPlan(p){
  if(!p||typeof p!=='object') return false;
  let changed=false;
  const dates=Array.isArray(p.dates)?p.dates:[];
  const seenDate={}, cols=[];
  dates.forEach((iso,i)=>{ if(seenDate[iso]){ changed=true; return; } seenDate[iso]=1; cols.push(i); });
  if(cols.length!==dates.length){
    p.dates=cols.map(i=>dates[i]);
    (p.staff||[]).forEach(r=>{ if(Array.isArray(r.codes)) r.codes=cols.map(i=>r.codes[i]); });
  }
  const seenName={}, rows=[];
  (p.staff||[]).forEach(r=>{
    const key=String((r&&r.name)||'').trim().toLowerCase();
    if(!key) { changed=true; return; }
    if(Object.prototype.hasOwnProperty.call(seenName,key)){ changed=true; return; }
    seenName[key]=1; rows.push(r);
  });
  if(rows.length!==(p.staff||[]).length){ p.staff=rows; changed=true; }
  /* a row whose codes are not one per day is padded or trimmed to the columns —
     a short row leaves cells that cannot be clicked and cannot be read */
  (p.staff||[]).forEach(r=>{
    if(!Array.isArray(r.codes)){ r.codes=p.dates.map(()=>''); changed=true; return; }
    if(r.codes.length<p.dates.length){ while(r.codes.length<p.dates.length) r.codes.push(''); changed=true; }
    else if(r.codes.length>p.dates.length){ r.codes.length=p.dates.length; changed=true; }
  });
  return changed;
}
S.tidyPlan=tidyPlan;

function normalize(db){
  db.meta=db.meta||{};
  db.settings=augSettings(db.settings);
  db.catalog=db.catalog||{};
  db.catalog.hospitals=db.catalog.hospitals||[];
  db.catalog.healthCenters=db.catalog.healthCenters||[];
  db.catalog.tests=db.catalog.tests||[];
  if(db.catalog.tests.some(t=>RETIRED_TESTS.indexOf(t.id)>=0)){
    db.catalog.tests=db.catalog.tests.filter(t=>RETIRED_TESTS.indexOf(t.id)<0);
    db.meta=db.meta||{}; db.meta.retiredTestsV68=true;
  }
  db.catalog.consumables=db.catalog.consumables||[];
  db.stock=db.stock||{batches:[],entries:[]};
  ensureStockFields(db);
  db.samples=db.samples||[]; db.manifests=db.manifests||[]; db.trainings=db.trainings||[];
  db.trainingExpenses=db.trainingExpenses||[]; db.leaves=db.leaves||[]; db.holidays=db.holidays||[];
  db.workingPlans=db.workingPlans||{};
  /* v6.9.56 — every stored month is put back to one row per person, every load. The
     repair is idempotent, so a plan that is already in shape is untouched. */
  Object.keys(db.workingPlans).forEach(k=>{
    const e=db.workingPlans[k]; if(!e) return;
    if(e.primary) tidyPlan(e.primary);
    (e.versions||[]).forEach(v=>tidyPlan(v));
  });
  /* two records for one person are one record: the staff list itself is de-duplicated
     by id, which is what the plan, the leave register and the audit trail key on */
  if(Array.isArray(db.staff)){
    const seenStaff={}, staff=[];
    db.staff.forEach(st=>{
      const key=String((st&&st.id)||'');
      if(!key){ staff.push(st); return; }
      if(seenStaff[key]) return;
      seenStaff[key]=1; staff.push(st);
    });
    if(staff.length!==db.staff.length) db.staff=staff;
  } db.unitRosters=db.unitRosters||{};
  db.eqa=db.eqa||[]; db.staff=db.staff||[]; db.absences=db.absences||[]; db.versions=db.versions||[];
  db.services=db.services||DEFAULT_SERVICES.map(x=>Object.assign({},x));
  db.pbfVisits=db.pbfVisits||[];
  db.audit=db.audit||[]; db.notifRead=db.notifRead||[]; db.notifications=db.notifications||[];
  db.suppliers=db.suppliers||buildSuppliers();
  db.equipment=db.equipment||buildEquipment();
  /* ——— PBF marks are never generated ———
     This console used to seed a scorecard for every health centre from a random
     number generator, so centres nobody had visited carried a plausible-looking
     index (Rushashi and Muyongwe among them). Those rows were never evidence and
     they are dropped here. A centre enters the PBF index only from a visit the
     assessor actually recorded. */
  db.pbf=db.pbf||[];
  dropInventedPbf(db);
  db.sops=db.sops||buildSOPs();
  db.incidents=db.incidents||buildIncidents();
  db.checklist=db.checklist||buildChecklist();
  db.competency=db.competency||buildCompetency(db);
  db.qc=db.qc||buildQC();
  db.sessions=db.sessions||buildSessions();
  db.loginHistory=db.loginHistory||buildLoginHistory();
  /* Cold-chain readings are not recorded in this console — the ward monitor owns
     the fridge log. Anything already stored is left untouched, but nothing new is
     created here. */
  db.coldChain=db.coldChain||[];
  db.stockEntriesMeta=db.stockEntriesMeta||{};
  db.savedViews=db.savedViews||[
    {id:'sv1', name:'My STAT samples', module:'samples', filter:{priority:'STAT'}, owner:'Kelvin SAMAHANI'},
    {id:'sv2', name:'Awaiting RBC', module:'samples', filter:{hospital:'NRL'}, owner:'Kelvin SAMAHANI'},
    {id:'sv3', name:'Expiring ≤ 30 days', module:'stock', filter:{expiry:30}, owner:'Beatrice NGEZEKURE'}
  ];
  db.meta.schema=6;
  /* v6.9.30 — the register identifies a specimen by its ID, never by a person.
     Any name already stored is replaced here, once, on load: screens, sheets,
     exports and the shared copy all carry the same single word. */
  /* Names are moved to their own store first, then the register is masked. A shared
     copy, a restore point or a backup file from an older build still carries names on
     the samples: they are the department's records and they are not thrown away — they
     are taken out of the document that travels and kept where they belong. */
  if(!db.meta.patientNamesMasked){
    /* Never mask an old name until it has actually been saved to the local name
       store. If storage is unavailable, keep the original in this device's register;
       sync refuses to publish that unmasked register. */
    if(typeof S.harvestNames==='function') S.harvestNames(db);
    if(!db.samples.some(x=>x&&x.patientName&&x.patientName!==U.CONFIDENTIAL))
      db.meta.patientNamesMasked=true;
  }
  /* v6.9.40 — legacy three-night eligibility markers. Kept for older register data,
     but the old `threeNight` flag is not a declaration and no longer authorizes an
     automatic three-night block. New declarations are recorded as
     `threeNightVolunteer`; Patrick remains the sole default holder. */
  if(!db.meta.nightRuleV6940){
    db.meta.nightRuleV6940=1;
    (db.staff||[]).forEach(st=>{
      const n=String(st.name||'');
      const can=(st.maxConsecN||0)>=3 && st.nightPref!=='no' && !st.weekendOnly && st.pattern!=='manager';
      if(can && /patrick\s+ishimwe/i.test(n)){ st.threeNight=true; st.nightRank=1; }
      else if(can && /jean\s*paul\s+nsengiyumva/i.test(n)){ st.threeNight=true; st.nightRank=2; }
      else if(can && st.threeNight && st.nightRank==null){ st.nightRank=3; }
      else if(!can) st.threeNight=false;
    });
  }
  /* v6.9.40 — training organisers are a picklist, grown from what is already in the
     registry so nothing has to be typed twice, plus the bodies this department
     actually deals with. */
  if(!db.meta.trainingOrganizersV6943){
    db.meta.trainingOrganizersV6943=1;
    const seen=[];
    ['RBC','WHO','Africa CDC','PHAMALAB','UR','Roche Diagnostics','Ruli DH']
      .concat((db.trainings||[]).map(t=>String(t.organizer||'').trim()).filter(Boolean))
      .forEach(n=>{ if(seen.map(x=>x.toLowerCase()).indexOf(n.toLowerCase())<0) seen.push(n); });
    db.trainingOrganizers=seen;
  }
  /* v6.9.43 — the manager's carried-over thirty days of 2025/2026 leave start on
     19 November 2026, and the end date is the start plus twenty-nine days. The
     block is corrected here once; the November draft is rebuilt from it if it has
     not been published yet. */
  if(!db.meta.leaveCarryV6943){
    db.meta.leaveCarryV6943=1;
    const carry=(db.leaves||[]).find(l=>l.id==='l18'&&l.staffId==='s1');
    if(carry){
      const from='2026-11-19';
      Object.assign(carry,{from,to:U.addDays(from,29),backOn:U.addDays(from,30),days:30,
        note:'Carry-over — the whole 30-day FY 2025/26 entitlement was left unused and is taken from 19 November 2026; no annual leave was drawn in FY 2025/26. The two days pencilled for 8-9 December fall inside this block and are part of the same thirty.',
        autoEnd:true});
      /* One absence, one record: the shorter block that used to sit inside the
         window would otherwise be counted a second time. Only that seeded row is
         removed — anything entered by hand is left alone. */
      const to=U.addDays(from,29);
      db.leaves=(db.leaves||[]).filter(l=>!(l.id==='l7'&&l.staffId==='s1'&&l.from>=from&&l.to<=to));
    }
    const nov=db.workingPlans&&db.workingPlans['2026-11'];
    if(nov&&nov.primary&&!(nov.primary.meta&&nov.primary.meta.official)){
      nov.versions=(nov.versions||[]).concat([nov.primary]);
      nov.primary=generatePlan('2026-11',db);
      nov.primary.meta=Object.assign({},nov.primary.meta,{
        label:'Draft for November 2026 — built from the department\'s rules and the record of previous months; review before publishing',
        period:'November 2026', reference:'August 2026 and November 2025 plans'
      });
    }
  }
  /* v6.9.46 — one set of leave letters, everywhere. The older sheets and earlier
     builds used SICK, MAT, IL, COMP, STUDY, W and UNPAID; the department writes SL,
     ML, CL, AA. Every stored record and every stored plan cell is rewritten to the
     standard letter here, so nothing is left reading as an unexplained absence and
     nothing is counted twice. */
  if(!db.meta.leaveAcronymsV6946){
    db.meta.leaveAcronymsV6946=1;
    (db.leaves||[]).forEach(l=>{ if(l.type) l.type=S.leaveCode(l.type); });
    (db.absences||[]).forEach(a=>{ if(a.type) a.type=S.leaveCode(a.type); });
    /* Every row of every version is rewritten, but on a LIST — pushing a version's
       rows into the plan in force was what put five copies of every name into a
       single month. Nothing is added to a plan here; only the letters change. */
    Object.keys(db.workingPlans||{}).forEach(k=>{
      const p=db.workingPlans[k];
      const rows=((p.primary&&p.primary.staff)||[]).concat(
        (p.versions||[]).reduce((all,v)=>all.concat(v.staff||[]),[]));
      rows.forEach(r=>{ if(r.codes) r.codes=r.codes.map(c=>S.leaveCode(c)===c?c:(S.LEAVE_CODES.indexOf(S.leaveCode(c))>=0&&['SICK','MAT','IL','COMP','STUDY','W','UNPAID','ABS'].indexOf(c)>=0?S.leaveCode(c):c)); });
    });
  }
  /* v6.9.44 — the working plans on file, month by month, as a record. Each month is
     transcribed from the department's own workbook into assets/data/plan-archive.js
     and installed here unless the console already holds a plan in force for it: an
     official plan is never overwritten by a record. A transcribed month is not
     official — it is a record of what the paper said, and it is labelled as one.
     Every month carries a stamp of its content, so a month that is read again (or
     added later) is installed once, on the next load, without disturbing the rest. */
  if(!db.meta.planArchiveStamps) db.meta.planArchiveStamps={};
  {
    const A=(typeof window!=='undefined'&&window.LS_PLAN_ARCHIVE)||{};
    const hol=(db.holidays||[]);
    Object.keys(A).forEach(k=>{
      const e=A[k];
      if(!e||!e.from||!e.staff||!e.staff.length) return;
      const stamp=k+'@'+e.from+'/'+e.staff.map(r=>r.codes.join('')).join('|');
      if(db.meta.planArchiveStamps[k]===stamp) return;
      const entry=db.workingPlans[k]=db.workingPlans[k]||{versions:[]};
      const prev=entry.primary;
      /* a plan in force stands: only a generated draft or an earlier record is replaced */
      if(prev && !(prev.meta&&(prev.meta.generated||prev.meta.transcribed))) return;
      const n=e.days||Math.max.apply(null,e.staff.map(r=>r.codes.length));
      const dates=[]; for(let i=0;i<n;i++) dates.push(U.addDays(e.from,i));
      const staff=e.staff.map(r=>{
        const c=r.codes.slice(0,n);
        while(c.length<n) c.push('');
        /* The paper shades a public holiday across every row. A cell left blank on
           such a date is written H here, so a closed day is not read as an
           unrostered gap: nobody is on the bench because the hospital is closed. */
        return {name:r.name, codes:c.map((code,i)=>code||(hol.some(h=>h.date===dates[i])?'H':''))};
      });
      if(prev) entry.versions=(entry.versions||[]).concat([prev]);
      entry.primary={
        label:U.monthLabel(k)+' — transcribed from the working plan on file',
        dates, staff,
        meta:{date:U.todayISO(), fy:U.fyInfo(e.from).label, period:U.monthLabel(k),
          generated:false, draft:false, transcribed:true, source:e.source||'',
          label:U.monthLabel(k)+' — transcribed from the working plan on file'}
      };
      entry.versions=entry.versions||[];
      db.meta.planArchiveStamps[k]=stamp;
    });
  }
  /* v6.9.43 — September 2026, read again against the sheet on file, cell by cell.
     The sheet (printed 06-09-2026) runs Patrick's annual leave to 1 October, puts a
     single day on 2 October, leaves the weekend of 3-4 October blank — that weekend
     belongs to the weekend technologist — and starts his two nights on 5 October.
     The six cells at the tail of that row were out of step with the sheet; they are
     put right here. Nothing else on the month is touched: every other row already
     matches the sheet, and the October plan keeps its own record of the same days. */
  if(!db.meta.sepTailV6943){
    db.meta.sepTailV6943=1;
    const sep=db.workingPlans&&db.workingPlans['2026-09'];
    const row=sep&&sep.primary&&(sep.primary.staff||[]).find(r=>/Patrick ISHIMWE/.test(r.name));
    if(row&&sep.primary.dates&&sep.primary.dates[31]==='2026-10-01'&&sep.primary.dates[36]==='2026-10-06'){
      row.codes.splice(31,6,'AL','D','','','N','N');
    }
  }
  /* v6.9.41 — November 2026 is built once, as a draft, from the department's own
     rules and the record of the previous months: three-night blocks for Patrick or
     a staff member with a recorded declaration, two for everybody else, and the
     weekend technologist on Saturday and Sunday. The manager's carried-over annual
     leave stays exactly where the leave register puts it. It is a draft: nothing is
     published until the department reviews the grid. An existing November plan is never touched. */
  if(!db.meta.novPlanV6941){
    db.meta.novPlanV6941=1;
    const key='2026-11';
    const has=db.workingPlans[key]&&db.workingPlans[key].primary;
    if(!has){
      const built=generatePlan(key,db);
      built.meta=Object.assign({},built.meta,{
        label:'Draft for November 2026 — built from the department\'s rules and the record of previous months; review before publishing',
        period:'November 2026', reference:'August 2026 and November 2025 plans'
      });
      db.workingPlans[key]=db.workingPlans[key]||{versions:[]};
      db.workingPlans[key].primary=built;
    }
  }
  /* v6.9.40 — five bench tests were still on the referral list although nothing is
     ever referred for them: CBC, Malaria RDT, Blood Slide for Malaria, Fasting Blood
     Glucose and Sputum AFB. The catalogue entries go, and so do the records that were
     generated against them. Nothing else is touched. */
  if(!db.meta.neverReferredV6940){
    db.meta.neverReferredV6940=1;
    const gone=NEVER_REFERRED.slice();
    db.catalog.tests=(db.catalog.tests||[]).filter(t=>gone.indexOf(t.name)<0);
    const before=(db.samples||[]).length;
    db.samples=(db.samples||[]).filter(x=>gone.indexOf(x.test)<0);
    db.meta.neverReferredRemoved=before-db.samples.length;
    (db.manifests||[]).forEach(m=>{ m.samples=(m.samples||[]).filter(id=>db.samples.some(x=>x.id===id)); });
  }
  /* v6.9.38 — the laboratory that sends these specimens is the hospital's own, Ruli DH.
     Orders registered in this console were being filed under the first health centre in
     the list (Ruli HC); they are corrected to Ruli DH, which is also the new default.
     A specimen genuinely collected at a health centre keeps whatever was chosen for it. */
  if(!db.meta.originRuliDhV6938){
    db.meta.originRuliDhV6938=1;
    (db.samples||[]).forEach(x=>{ if(x && x.source==='register' && x.healthFacility==='Ruli HC') x.healthFacility='Ruli DH'; });
    if(db.catalog && db.catalog.healthCenters && !db.catalog.healthCenters.some(h=>h.name==='Ruli DH')){
      db.catalog.healthCenters.unshift({id:'hc0',name:'Ruli DH'});
    }
  }
  /* v6.9.38 — a manifest code is always <code><YYMMDD><4 alphanumeric>. Anything stored in
     another shape (an old seed code, or one made before the tail was alphanumeric) is
     rebuilt from its own creation date, in the order the manifests were made. */
  if(!db.meta.manifestCodesV6938){
    db.meta.manifestCodesV6938=1;
    const shape=/^[A-Z]{2,3}\d{6}[A-Z0-9]{4}$/;
    const ordered=(db.manifests||[]).slice().sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
    ordered.forEach(m=>{
      /* A numeric tail is rewritten too: the fourth character onward must be alphanumeric. */
      const tail=String(m&&m.manifestId||'').slice(-4);
      if(m && m.manifestId && shape.test(m.manifestId) && /[A-Z]/.test(tail)) return;
      const first=(m.samples||[]).map(id=>(db.samples||[]).find(s=>s.id===id)).find(Boolean);
      /* DB is not published yet while normalize runs, so read the catalog from `db` — never
         through S.db(), which would re-enter this function. */
      const menu=(db.catalog&&db.catalog.tests)||[];
      const entry=menu.find(t=>t&&t.name===(first&&first.test));
      const code=String(entry&&entry.code||'GEN').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,3);
      const d=idDate(m.createdAt);
      const stamp=String(d.getFullYear()).slice(-2)+pad2(d.getMonth()+1)+pad2(d.getDate());
      db.meta.manifestSerial=(Number(db.meta.manifestSerial)||0)+1;
      m.manifestId=code+stamp+manifestTail(db.meta.manifestSerial);
    });
  }
  db.meta.sampleCounters=db.meta.sampleCounters||{};
  db.meta.manifestSerial=Number(db.meta.manifestSerial)||0;
  /* v6.9.36 — a blood culture is never ordered alone. Gram Stain and Cytology are
     performed as routine with it, so they belong in the test menu and travel on the same
     order, listed first on the manifest: Cytology · Gram Stain · Blood Culture. */
  if(!db.meta.companionTestsV6936){
    db.meta.companionTestsV6936=1;
    db.catalog.tests=db.catalog.tests||[];
    [{name:'Cytology',code:'CYT',cat:'General',tat:7},{name:'Gram Stain',code:'GS',cat:'General',tat:4}]
      .forEach(t=>{ if(!db.catalog.tests.some(x=>x.name===t.name)) db.catalog.tests.push(Object.assign({id:'t-'+t.code.toLowerCase()},t)); });
  }
  /* v6.9.5 — monthly ceilings on consumables. The bench plans in months ("no more
     than five blood-culture bottles a month"), so a ceiling can be set per line.
     The blood-culture ceiling is the district's own figure; the other lines start
     blank and are set by the department. */
  if(!db.meta.stockCapsV695){
    db.meta.stockCapsV695=1;
    (db.catalog.consumables||[]).forEach(c=>{
      if(c.monthlyCap==null && /blood culture/i.test(c.name||'')) c.monthlyCap=5;
    });
  }
  /* v6.9.40 — the ceilings the bench actually works to, stated by the department:
     at most three HIV-EID cartridges a month, at most five VTM vials a month for our
     own use (transfers to health centres are counted apart), and blood culture at
     about two paediatric plus one adult bottle a month. The earlier 5-bottle
     blood-culture figure was a round guess and is corrected here. */
  if(!db.meta.stockCapsV6940){
    db.meta.stockCapsV6940=1;
    (db.catalog.consumables||[]).forEach(c=>{
      const n=String(c.name||'');
      if(/blood culture/i.test(n)){
        c.monthlyCapPrev=c.monthlyCap==null?null:c.monthlyCap;
        c.monthlyCap=3;
        c.capSplit={'Pediatric/Neonatal':2,'Adult':1};
        c.capNote='About two paediatric/neonatal bottles and one adult bottle a month';
      }
      else if(/hiv[- ]?eid/i.test(n)){ c.monthlyCap=c.monthlyCap==null?3:Math.min(c.monthlyCap,3); c.capNote='At most three cartridges a month'; }
      else if(/\bVTM\b|viral transport/i.test(n)){ c.monthlyCap=c.monthlyCap==null?5:Math.min(c.monthlyCap,5); c.transfersExempt=true; c.capNote='At most five vials a month for our own use · transfers to health centres are counted apart'; }
    });
  }
  /* v6.9.5 — the seeded record that placed a week of annual leave in May 2026
     for the manager was wrong: no annual leave was drawn in FY 2025/26, the whole
     entitlement was carried and is being taken in November 2026. Only that seeded
     row is corrected; any block entered by hand is left exactly as it is. */
  if(!db.meta.leaveCarryV695){
    db.meta.leaveCarryV695=1;
    const seeded=(db.leaves||[]).find(l=>l.id==='l18'&&l.staffId==='s1'&&l.from==='2026-05-25');
    if(seeded) Object.assign(seeded,{from:'2026-11-02',to:'2026-12-01',backOn:'2026-12-02',fy:'2026/2027',
      note:'Carry-over — the whole 30-day FY 2025/26 entitlement was left unused and is taken in November 2026; no annual leave was drawn in FY 2025/26'});
    const dec=(db.leaves||[]).find(l=>l.id==='l7'&&/carry-over from previous FY/i.test(l.note||''));
    if(dec) dec.note='Two days in December — from the new FY 2026/27 entitlement';
    try{ S.save(); }catch(e){}
  }
  /* v6.9.5 — a leave record's fiscal year comes from its dates. Older records
     carried a hand-set `fy`; where that label disagrees with the dates it is
     rewritten, so nobody shows up in a year they were never away in. */
  if(!db.meta.leaveFyV695){
    db.meta.leaveFyV695=1;
    (db.leaves||[]).forEach(l=>{ if(l.from) l.fy=U.fyInfo(l.from).label; });
  }
  /* v6.9 — light is the default. Older builds shipped 'ink' as the stored theme,
     so an untouched setting is migrated to auto once; an explicit choice is kept. */
  if(!db.meta.themeAutoV69){
    if(!db.meta.themeChosen && db.settings.theme!=='porcelain') db.settings.theme='auto';
    if(!db.settings.theme) db.settings.theme='auto';
    db.meta.themeAutoV69=1;
  }

  // sample fields upgrade
  db.samples.forEach(s=>{
    if(!s.priority) s.priority = /Marburg|MonkeyPox|Outbreaks/i.test(s.test||'')? 'STAT':'Routine';
    if(!s.testCode){ const t=db.catalog.tests.find(x=>x.name===s.test); s.testCode=t?t.code:'GEN'; }
    if(!s.collectionAt && s.collectionDate) s.collectionAt=s.collectionDate+'T09:00:00';
    if(s.tatTargetDays==null) s.tatTargetDays=sampleTAT(s.test,db.settings);
    if(!s.status) s.status='Pending';
    if(!s.source) s.source='register';
    // A result date on the register IS the result. Without this the four CHUK
    // blood cultures that came back in July looked open, which made referral TAT
    // compliance read as zero.
    if(!s.resultedAt && s.resultDate) s.resultedAt=U.parseKigaliDateTime(String(s.resultDate).length>10?s.resultDate:s.resultDate+'T17:00:00').toISOString();
    if(s.resultedAt && !s.resultDate) s.resultDate=U.kigaliISO(U.parseKigaliDateTime(s.resultedAt));
  });
  /* v6.9.81 — a target is a property of the examination.
     The catalogue carried whatever the wizard needed at the time (a blood culture at
     four days) and a second table in settings shadowed it. Both are corrected here
     once: the catalogue takes the department's standard, the seeded shadows are
     dropped, and every sample re-reads its target from the test menu. A value a person
     has since typed in Settings → Test menu, or on one sample by hand, is kept. */
  if(!db.meta.tatStandard80){
    db.meta.tatStandard80=1;
    const seeded={'Blood Culture':4,'TB Culture':21,'HIV Recency Viral Load':5,'Hepatitis (HEP)':7,'default':3};
    db.settings.tat=db.settings.tat||{};
    Object.keys(seeded).forEach(k=>{ if(db.settings.tat[k]===seeded[k]) delete db.settings.tat[k]; });
    (db.catalog.tests||[]).forEach(t=>{
      if(t.tatManual) return;
      const std=standardTAT(t.name);
      if(std!=null) t.tat=std;
    });
    (db.samples||[]).forEach(x=>{
      if(!x || x.tatManual) return;
      const names=testNamesOf(x);
      const t=sampleTAT(x.test,db.settings);
      const target=names.length?names.reduce((a,n)=>Math.max(a,sampleTAT(n,db.settings)),0):t;
      x.tatTargetDays=target||t;
    });
  }

  // v6.5: the console no longer invents referred samples. Anything the previous
  // build generated from health centres (source 'telemetry') is removed, so the
  // register shows only the samples Ruli DH actually referred to NRL, CHUK and
  // Kibagabaga. Counted and audited so the removal is visible.
  if(!db.meta.samplesPurgedV65){
    const before=db.samples.length;
    db.samples=db.samples.filter(s=>s.source!=='telemetry');
    db.meta.samplesPurgedV65=before-db.samples.length;
    db.meta.telemetrySeeded=true; db.meta.throughputBackfill=U.todayISO();
  }
  // v6.5: the eight extra consumables (CBC diluent, chemistry packs, GeneXpert
  // cartridges, tubes, strips, sharps boxes, gloves) were never in the Ruli DH
  // stock register — they were invented to fill the screen, together with their
  // lots and a year of issues. They are removed here, and the stock register is
  // left with the five lines that were actually seeded from the store records.
  if(!db.meta.stockPurgedV65){
    const ghosts=['c6','c7','c8','c9','c10','c11','c12','c13'];
    const removed=[];
    db.catalog.consumables=(db.catalog.consumables||[]).filter(c=>{
      if(ghosts.includes(c.id) && c.seededByGenerator!=='no'){ removed.push(c.name); return false; }
      return true;
    });
    db.stock.batches=(db.stock.batches||[]).filter(b=>!ghosts.includes(b.cid));
    db.stock.entries=(db.stock.entries||[]).filter(e=>!ghosts.includes(e.cid));
    db.meta.stockPurgedV65=removed.length;
    db.meta.stockPurgedNames=removed;
  }
  // Referral network is the three receiving laboratories we use. Records keep
  // whatever laboratory they name; the catalogue is what the wizard offers.
  if(!db.meta.labsV65){
    const want=['NRL','Kibagabaga','CHUK'];
    const have=db.catalog.hospitals||[];
    const next=want.map((n,i)=>{
      const cur=have.find(h=>(typeof h==='string'?h:h.name)===n);
      if(cur) return typeof cur==='string'?{id:'h'+(i+1),name:cur,type:'Hospital'}:cur;
      return {id:'h'+(i+1),name:n,type:n==='NRL'?'Reference':'Hospital'};
    });
    db.catalog.hospitals=next;
    db.meta.labsV65=1;
  }
  // Working plans are authoritative register data: never invent one here.
  // A month without a stored plan stays empty until a human generates a draft.
  db.workingPlans=db.workingPlans||{};
  // Plans that came from a signed/attached register are flagged official so the
  // console never regenerates them without archiving the previous version first.
  Object.keys(db.workingPlans).forEach(k=>{
    const e=db.workingPlans[k]; const p=e&&e.primary;
    if(p&&p.meta&&typeof p.meta.official!=='boolean'){
      p.meta.official=/official|pushed from attached|signed/i.test(p.meta.label||'')&&!p.meta.generated;
    }
  });
  // Official October 2026 working plan and the staff it names. The plan is
  // register data, transcribed once from the signed sheet; it is never generated.
  if(!db.meta.october2026Seeded){
    const extra=[
      {id:'s10',name:'Bernadette MUHAWENIMANA',sex:'Female',dob:'1995-03-14',role:'Laboratory Technician',
       phone:'0781942405',email:'',contract:'statute',pattern:'normal',nightPref:'3',maxNights:12,maxConsecN:3,
       status:'active',joinDate:'2026-09-14',exitDate:null,note:'Joins the day and night rotation across reception, phlebotomy and TB/molecular'},
      {id:'s11',name:'Jeanne Claudine UWAYISABA',sex:'Female',dob:'1993-08-21',role:'Laboratory Technologist',
       phone:'',email:'',contract:'statute',pattern:'normal',nightPref:'no',maxNights:0,maxConsecN:0,
       status:'active',joinDate:'2022-11-07',exitDate:null,note:'Bench cover for biochemistry, serology and parasitology'}
    ];
    extra.forEach(x=>{ if(!db.staff.find(y=>y.name===x.name)) db.staff.push(x); });
    if(!db.workingPlans['2026-10']){
      db.workingPlans['2026-10']={"primary":{"staff":[{"name":"Kelvin SAMAHANI","codes":["D","D","D","","","D","D","D","D","D","","","D","D","D","D","D","","","D","D","D","D","D","","","D","D","D","D","D","","","D","D","D","D","D"]},{"name":"Beatrice NGEZEKURE","codes":["D","D","D","","","D","D","D","D","D","","","D","D","D","D","D","","","D","D","D","D","D","","","D","D","D","D","OFF","D","D","OFF","D","D","D","D"]},{"name":"Aurelie YANSONEYE","codes":["OFF","OFF","OFF","DN","DN","OFF","OFF","OFF","OFF","OFF","DN","DN","OFF","OFF","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL","AL"]},{"name":"Patrick ISHIMWE","codes":["AL","AL","D","OFF","OFF","D","D","D","N","N","OFF","OFF","N","N","N","OFF","OFF","","","N","N","N","OFF","OFF","D","D","OFF","OFF","OFF","N","N","","","D","D","D","D","OFF"]},{"name":"Jean Paul NSENGIYUMVA","codes":["N","OFF","OFF","","","D","D","D","D","D","","","D","D","D","OFF","D","N","N","OFF","OFF","D","D","D","","","N","N","N","OFF","OFF","","","D","D","D","D","D"]},{"name":"Dieudonne NIYIDUHABYOSE","codes":["D","N","N","","","N","N","N","OFF","OFF","","","OFF","D","D","D","OFF","D","D","OFF","D","D","N","N","","","D","D","OFF","D","D","N","N","OFF","OFF","N","N","N"]},{"name":"Bernadette MUHAWENIMANA","codes":["D","D","D","","","D","D","D","D","D","","","D","D","D","N","N","","","D","D","D","D","OFF","N","N","OFF","OFF","D","D","D","OFF","OFF","N","N","OFF","OFF","D"]}],"dates":["2026-09-30","2026-10-01","2026-10-02","2026-10-03","2026-10-04","2026-10-05","2026-10-06","2026-10-07","2026-10-08","2026-10-09","2026-10-10","2026-10-11","2026-10-12","2026-10-13","2026-10-14","2026-10-15","2026-10-16","2026-10-17","2026-10-18","2026-10-19","2026-10-20","2026-10-21","2026-10-22","2026-10-23","2026-10-24","2026-10-25","2026-10-26","2026-10-27","2026-10-28","2026-10-29","2026-10-30","2026-10-31","2026-11-01","2026-11-02","2026-11-03","2026-11-04","2026-11-05","2026-11-06"],"meta":{"label":"Official October 2026 - transcribed from the signed working-plan image (no fabricated shifts)","date":"2026-09-28","fy":"2026/2027","period":"October 2026","revised":false,"official":true}},"versions":[]};
    }
    db.meta.october2026Seeded=U.todayISO();
  }
  /* v6.9.48 — a draft is rebuilt to the roster the department actually works to:
     one name on the night, nights in blocks of two or three, the weekend blank
     for everybody except the two on shift, and every month taking its first week
     over from the month before. An official plan — and a month transcribed from
     the paper — is never touched. The draft that is replaced is kept as a
     version, so nothing is lost. */
  /* v6.9.49 — posts held by name. Jean holds the laboratory quality post and
     Dieudonné the safety post; training aimed at either post skips the queue for
     them, exactly as it does for the manager. */
  if(!db.meta.rolePostsV6949){
    db.meta.rolePostsV6949=1;
    const put=(id,duty,post)=>{ const s=(db.staff||[]).find(x=>x.id===id);
      if(s){ s.duty=duty; s.post=post; } };
    put('s6','qualityManager','Laboratory Quality Manager');
    put('s9','safetyOfficer','Laboratory Safety Officer');
  }
  /* v6.9.49 — the manager's own annual leave belongs to FY 2026/2027. It is his
     turn after Aurélie and it is charged to the year he takes it in, not
     described as a carry-over from a year whose leave was never recorded.
     The stale fifteen-day block that would double-book the same thirty days is
     removed; nothing entered by hand is touched. */
  if(!db.meta.leaveOwnYearV6949){
    db.meta.leaveOwnYearV6949=1;
    const k=(db.leaves||[]).find(l=>l.id==='l18'&&l.staffId==='s1');
    if(k) Object.assign(k,{fy:'2026/2027',
      note:'FY 2026/27 — the manager\u2019s own 30-day annual leave, the next turn after Aurelie, charged to the year it is taken in.'});
    db.leaves=(db.leaves||[]).filter(l=>!(l.id==='l3'&&l.staffId==='s1'&&l.from==='2027-03-01'));
  }
  /* v6.9.55 — the order the roster is read in, and who holds the nights.
     The manager's row is first because he signs the plan; then the two who hold a
     post; then the bench in the order the department calls it; the weekend
     technologist is always the last row. Jeanne Claudine joins the night rotation
     so that Dieudonné is not carrying it with Bernadette alone, Jean Paul is named
     as the person acting for the manager, and the manager carries the weekly
     service requisition. */
  /* v6.9.57 — the post a person holds is the name on the sheet. The department
     writes “Lab Technician” on the plan, not “Laboratory Technician”, and a person
     who holds a post is titled by the post: Jean Paul is the Lab Quality Manager,
     Dieudonné the Lab Safety Officer. Beatrice stays the Lab Technologist — she is
     the only one the department calls that. Nothing else changes: duty codes, night
     rules and the leave of each record are untouched. */
  if(!db.meta.rolesV6957){
    db.meta.rolesV6957=1;
    const ROLE={'s3':'Lab Technologist','s5':'Lab Technician','s9':'Lab Safety Officer',
      's10':'Lab Technician','s11':'Lab Technician'};
    Object.keys(ROLE).forEach(id=>{
      const st=(db.staff||[]).find(x=>x.id===id);
      if(st) st.role=ROLE[id];
    });
    const jean=(db.staff||[]).find(x=>x.id==='s6');
    if(jean){ jean.role='Lab Quality Manager'; jean.post='Lab Quality Manager'; }
    const dieu=(db.staff||[]).find(x=>x.id==='s9');
    if(dieu){ dieu.post='Lab Safety Officer'; }
  }
  /* v6.9.81 — two facts on the record were wrong, and the training queue read them.
     Bernadette joined on 14 September 2026, not February 2024. And the session
     Aurelie and Beatrice attended on 20–24 July 2026 was held in Musanze, not at
     Ruli DH — Ruli DH is in-house, so the queue had quietly refused to count it and
     left the pair at the front on their 2025 dates while colleagues who had
     genuinely waited fell behind them. The leave-planner fragment of that same
     session (24–25 July, no location, the same two people) is folded into it: one
     attendance, one turn. Each fix is guarded by the exact old value, so a register
     that already holds the truth — a synced one, for instance — is left alone. */
  if(!db.meta.trainingTruth81){
    db.meta.trainingTruth81=1;
    const bern=(db.staff||[]).find(x=>x.id==='s10');
    if(bern && bern.joinDate==='2024-02-12') bern.joinDate='2026-09-14';
    const july=(db.trainings||[]).find(t=>t.id==='tr0');
    if(july && /^ruli(\s*dh)?$/i.test(String(july.location||'').trim())){
      july.location='Musanze District';
      if(/^ruli/i.test(String(july.organizer||'').trim())) july.organizer='RBC';
    }
    db.trainings=(db.trainings||[]).filter(t=>!(t.id==='trry96hq'
      && !String(t.location||'').trim()
      && String(t.start)==='2026-07-24'
      && (t.attendees||[]).slice().sort().join(',')==='s3,s4'));
  }
  /* v6.9.213 — the monthly HMIS report no longer ships a transcribed copy of one
     month. Past months come from the district workbook copy (private session) or
     from what was recorded on this device; a month stored before is never removed. */
  if(!db.meta.reportingV691){
    db.meta.reportingV691=1;
    db.reporting=db.reporting||{lines:[],months:{}};
  }
  /* v6.9.67 — December goes easiest on Bernadette. Her record carries December
     2026 as a month she is not put on the nights for, so the December draft gives
     the night blocks to Dieudonné, Patrick and Jeanne Claudine and turns to her
     only if none of them can take one. It is a field on her record, not a rule
     buried in the generator: it can be changed on the staff card, and any cell on
     the plan can still be repainted by hand. */
  if(!db.meta.lightMonthsV6967){
    db.meta.lightMonthsV6967=1;
    const b=(db.staff||[]).find(x=>x.id==='s10');
    if(b){
      const have=Array.isArray(b.lightMonths)?b.lightMonths:[];
      if(have.indexOf('2026-12')<0) have.push('2026-12');
      b.lightMonths=have;
      b.lightReason='December 2026 — as few nights as the bench allows';
    }
  }
  /* v6.9.58 — Jeanne Claudine UWAYISABA arrived on 6 October 2026. Her record said
     2022, which put her on the establishment for years she was not there; the date
     is corrected and she takes her place on the October plan. Before the 6th the
     sheet is hatched (BE — before employment), and from the 6th she works the bench
     on dayshifts as a newcomer: no weekend, no night, until her thirty days of
     induction are over on 4 November 2026. Nothing else on the October plan is
     touched — every other row stays exactly as it was signed. */
  if(!db.meta.arrivalV6958){
    db.meta.arrivalV6958=1;
    const marie=(db.staff||[]).find(x=>x.id==='s11');
    if(marie){
      marie.joinDate='2026-10-06';
      marie.newcomerUntil=U.addDays('2026-10-06',29);      /* 4 November 2026 */
      marie.orientationStart='2026-10-06';
      marie.note='Joined 6 October 2026 — day shifts as a newcomer; exempt from the weekend and from nights until 4 November 2026';
    }
    const oct=db.workingPlans&&db.workingPlans['2026-10'];
    const p=oct&&oct.primary;
    if(p&&marie&&Array.isArray(p.dates)){
      const dates=p.dates;
      const codes=dates.map(iso=>{
        if(iso<'2026-10-06') return 'BE';                  /* not yet employed */
        return U.dow(iso)<5 ? 'D' : '';                    /* dayshifts; the weekend is exempt */
      });
      const row={name:marie.name, id:marie.id, codes};
      if(!Array.isArray(p.staff)) p.staff=[];
      const at=p.staff.findIndex(r=>r&&r.name===marie.name);
      if(at>=0){
        /* the row is already there: fill the days it does not answer for yet */
        const cur=p.staff[at];
        if(!Array.isArray(cur.codes)||cur.codes.length!==dates.length) cur.codes=codes;
        else cur.codes=cur.codes.map((c,i)=>(c===''||c===null||c===undefined)?codes[i]:c);
      } else {
        /* her place in the roster: after Bernadette, before the weekend technologist */
        const before=p.staff.findIndex(r=>r&&/YANSONEYE/.test(r.name));
        if(before>=0) p.staff.splice(before,0,row); else p.staff.push(row);
      }
      p.meta=p.meta||{};
      p.meta.revised=true;
      p.meta.revisedNote='6 October 2026 — Jeanne Claudine UWAYISABA joins the plan; the days before her arrival are hatched.';
    }
    /* a draft built before her arrival learned nothing of it: rebuild the drafts
       (never an official or a transcribed month), keeping what they replaced */
    Object.keys(db.workingPlans||{}).forEach(k=>{
      const e=db.workingPlans[k]; const q=e&&e.primary;
      if(!q||!q.meta||!q.meta.generated||q.meta.official||q.meta.transcribed) return;
      const built=generatePlan(k,db);
      built.meta=Object.assign({},built.meta,{label:'Draft for '+U.monthLabel(k)+
        ' — built from the department\'s rules and the record of previous months; review before publishing'});
      e.versions=(e.versions||[]).concat([q]);
      e.primary=built;
    });
  }
  /* v6.9.60 — her name is Jeanne Claudine, not Marie Claudine. The record, every row
     of every plan and version, the weekly unit rosters, the trainings she attended and
     any swap asked for in her favour are rewritten once, so nothing in the register
     still calls her by the wrong name. It is the same person throughout — the staff id
     (s11) is what joins the records, so nothing is left orphaned. */
  if(!db.meta.nameFixV6960){
    db.meta.nameFixV6960=1;
    const OLD='Marie Claudine UWAYISABA', NEW='Jeanne Claudine UWAYISABA';
    const fix=v=>v===OLD?NEW:v;
    (db.staff||[]).forEach(st=>{ if(st.name===OLD) st.name=NEW; });
    const fixRows=rows=>(rows||[]).forEach(r=>{ if(r&&r.name===OLD) r.name=NEW; });
    Object.keys(db.workingPlans||{}).forEach(k=>{
      const e=db.workingPlans[k]; if(!e) return;
      fixRows(e.primary&&e.primary.staff);
      (e.versions||[]).forEach(v=>fixRows(v&&v.staff));
    });
    Object.keys(db.unitRosters||{}).forEach(w=>{
      const rec=db.unitRosters[w]; if(!rec) return;
      Object.keys(rec.assignments||{}).forEach(iso=>{
        const day=rec.assignments[iso]||{};
        Object.keys(day).forEach(bench=>{ day[bench]=fix(day[bench]); });
      });
      Object.keys(rec.night||{}).forEach(iso=>{ rec.night[iso]=fix(rec.night[iso]); });
      Object.keys(rec.orientation||{}).forEach(name=>{
        if(name===OLD){ rec.orientation[NEW]=rec.orientation[name]; delete rec.orientation[OLD]; }
      });
    });
    (db.trainings||[]).forEach(t=>{ if(Array.isArray(t.attendees)) t.attendees=t.attendees.map(fix); });
    (db.swaps||[]).forEach(sw=>{ sw.from=fix(sw.from); sw.to=fix(sw.to); });
    if((db.settings||{}).prepared===OLD) db.settings.prepared=NEW;
  }
  /* v6.9.59 — Jeanne Claudine's contact details. The contact list printed a dash
     where a number should be, and the staff card had no way to reach her. */
  if(!db.meta.contactV6959){
    db.meta.contactV6959=1;
    const marie=(db.staff||[]).find(x=>x.id==='s11');
    if(marie){
      marie.phone='0784063985';
      marie.email='uwayjeanneclaudine@gmail.com';
    }
  }
  if(!db.meta.rosterOrderV6955){
    db.meta.rosterOrderV6955=1;
    const by=(id)=>db.staff.find(x=>x.id===id);
    const order={'s1':1,'s6':2,'s9':3,'s3':4,'s5':5,'s10':6,'s11':7,'s4':900};
    Object.keys(order).forEach(id=>{ const st=by(id); if(st) st.order=order[id]; });
    (db.staff||[]).forEach(st=>{ if(st.weekendOnly||st.pattern==='weekendonly') st.order=900; });
    const marie=by('s11');
    if(marie){
      /* two nights at a time, as the department works them — she was on the bench
         and never on the night, which left the nights shared between two people */
      if(!(marie.maxNights>0)){ marie.nightPref='2'; marie.maxNights=12; marie.maxConsecN=2; }
    }
    const jean=by('s6');
    if(jean) jean.actingManager=true;
    const mgr=db.staff.find(x=>x.pattern==='manager');
    if(mgr){ mgr.requisition=true; mgr.requisitionNote=S.REQUISITION_NOTE; }
  }
  /* v6.9.55 — the manager's thirty days are a carry-over of what FY 2025/2026
     never recorded: they are taken from 16 November 2026 and they run for the
     full thirty days, so the block ends on 15 December. The days come out of the
     year they were earned in; the dates stay where the department takes them. */
  if(!db.meta.leaveCarryV6955){
    db.meta.leaveCarryV6955=1;
    const k=(db.leaves||[]).find(l=>l.id==='l18'&&l.staffId==='s1');
    if(k){
      Object.assign(k,{type:'AL',from:'2026-11-16',to:'2026-12-15',backOn:'2026-12-16',
        days:30,status:'Planned',fy:'2026/2027',chargedFy:'2025/2026',autoEnd:true,
        note:'FY 2025/2026 carry-over \u2014 the manager\u2019s thirty days, taken from 16 November 2026 to 15 December 2026.'});
      /* one absence, one record: the two days pencilled for 8-9 December fall
         inside this block and are part of the same thirty */
      db.leaves=(db.leaves||[]).filter(l=>!(l.id==='l7'&&l.staffId==='s1'&&l.from>='2026-11-16'&&l.to<='2026-12-15'));
    }
  }
  if(!db.meta.rosterRulesV6948){
    db.meta.rosterRulesV6948=1;
    Object.keys(db.workingPlans||{}).sort().forEach(k=>{
      const e=db.workingPlans[k]; const p=e&&e.primary;
      if(!p||!p.meta||!p.meta.generated||p.meta.official||p.meta.transcribed) return;
      const built=generatePlan(k,db);
      built.meta=Object.assign({},built.meta,{label:'Draft for '+U.monthLabel(k)+
        ' — built from the department\'s rules and the record of previous months; review before publishing'});
      e.versions=(e.versions||[]).concat([p]);
      e.primary=built;
    });
  }
  /* v6.9.55 — the drafts are rebuilt under the roster rules above: the manager's
     own thirty days now sit on his row, nobody who is acting for him takes a
     night, the nights are shared by the four who are on the bench, and RBW only
     appears where the weekend had no cover. November 2026 had never been planned
     — the month the department is about to work is built here, as a draft, with
     the previous month's last week taken over as it stands. */
  if(!db.meta.rosterRulesV6955){
    db.meta.rosterRulesV6955=1;
    const rebuild=k=>{
      const e=db.workingPlans[k]; const p=e&&e.primary;
      if(!p||!p.meta||!p.meta.generated||p.meta.official||p.meta.transcribed) return;
      const built=generatePlan(k,db);
      built.meta=Object.assign({},built.meta,{label:'Draft for '+U.monthLabel(k)+
        ' — built from the department\'s rules and the record of previous months; review before publishing'});
      e.versions=(e.versions||[]).concat([p]);
      e.primary=built;
    };
    Object.keys(db.workingPlans||{}).sort().forEach(rebuild);
    if(!db.workingPlans['2026-11'] || !db.workingPlans['2026-11'].primary){
      const built=generatePlan('2026-11',db);
      built.meta=Object.assign({},built.meta,{label:'Draft for November 2026 — built from the department\'s rules, the annual-leave plan and the October plan it takes over from; review before publishing'});
      db.workingPlans['2026-11']={primary:built,versions:[((db.workingPlans['2026-11']||{}).primary)].filter(Boolean)};
    }
  }
  /* v6.9.61 — the drafts are rebuilt under the rest and span rules: a night block is
     repaid with as many days at home as it had nights, a day owed that falls on a
     weekend is recorded rather than written, and no plan runs more than seven days
     past its own month. A draft already on the machine was generated under the old
     rules and would read 13 December and a single day of rest, so it is rebuilt —
     the month it replaces is kept in `versions`, an official or transcribed month is
     never touched, and a month with no plan at all is left without one. */
  if(!db.meta.restV6961){
    db.meta.restV6961=1;
    Object.keys(db.workingPlans||{}).sort().forEach(k=>{
      const e=db.workingPlans[k]; const p=e&&e.primary;
      if(!p||!p.meta||!p.meta.generated||p.meta.official||p.meta.transcribed) return;
      const built=generatePlan(k,db);
      built.meta=Object.assign({},built.meta,{label:(p.meta&&p.meta.label)||('Draft for '+U.monthLabel(k)
        +' — built from the department\'s rules and the record of previous months; review before publishing')});
      e.versions=(e.versions||[]).concat([p]);
      e.primary=built;
    });
  }
  // v6.2: the benches are renamed to the unit-roster wording printed on the sheets
  // (Reception, Phlebotomy, Hematology, Biochemistry, Serology, Parasitology,
  // TB/Molecular). Each rename only fires when the stored name is still the old
  // default for that id, so fresh installs and customised benches are untouched;
  // week allocations keyed by the old names move across so nothing is orphaned.
  if(!db.meta.servicesV62){
    const RENAME={
      svc1:['Sample reception','Reception','REC'],
      svc2:['Hematology','Phlebotomy','PHL'],
      svc3:['Chemistry','Hematology','HAE'],
      svc4:['Serology','Biochemistry','BIO'],
      svc5:['Microbiology','Serology','SER'],
      svc6:['Molecular (GeneXpert)','Parasitology','PAR'],
      svc7:['Blood bank','TB/Molecular','TBM']
    };
    const moved={};
    (db.services||[]).forEach(sv=>{
      const r=RENAME[sv.id];
      if(r&&sv.name===r[0]){ moved[r[0]]=r[1]; sv.name=r[1]; sv.code=r[2]; }
    });
    if(Object.keys(moved).length){
      Object.keys(db.unitRosters||{}).forEach(w=>{
        const as=(db.unitRosters[w]&&db.unitRosters[w].assignments)||{};
        Object.keys(as).forEach(iso=>{
          const day=as[iso]||{}, next={};
          Object.keys(day).forEach(k=>{ next[moved[k]||k]=day[k]; });
          as[iso]=next;
        });
      });
    }
    db.meta.servicesV62=1;
  }
  // v6.3: contract terms (under statute vs contractual), sponsor, bench
  // preferences, and the removal of the two demo leave requests that older
  // builds seeded. Real leave is entered by the manager, never invented.
  if(!db.meta.workforceV63){
    db.staff.forEach(st=>{
      st.contract = st.contract==='contractual' ? 'contractual' : 'statute';
      if(!st.sponsor) st.sponsor='Government of Rwanda';
    });
    const bench=db.staff.find(x=>x.name==='Beatrice NGEZEKURE');
    if(bench){
      bench.homeBench='Reception';
      bench.altBench='Parasitology';
      bench.altMaxMonth=2;
      bench.avoidBench=['Phlebotomy','TB/Molecular'];
    }
    const manager=db.staff.find(x=>/^laboratory manager$/i.test(x.role||''));
    if(manager){ manager.reserveOnly=true; manager.reserveMinDay=2; }
    db.leaves=(db.leaves||[]).filter(l=>['lreq1','lreq2'].indexOf(l.id)<0);
    db.meta.workforceV63=1;
  }
  /* v6.9 — bench contract for the two named people, stored as data rather than
     hard-coded in a view: Beatrice is the reception desk, with roughly one week a
     month on parasitology, biochemistry only in a pinch, and never phlebotomy or
     TB. Kelvin is reserve cover and appears on the grid only when a weekday would
     otherwise be down to two people. */
  if(!db.meta.workforceV69){
    const bea=(db.staff||[]).find(x=>/^Beatrice/i.test(x.name||''));
    if(bea){
      bea.homeBench='Reception'; bea.altBench='Parasitology'; bea.altMaxMonth=6;
      bea.avoidBench=['Phlebotomy','TB/Molecular'];
      bea.rareBench=['Biochemistry'];
    }
    db.staff.forEach(x=>{ if(/^laboratory manager$/i.test(x.role||'')){ x.reserveOnly=true; x.reserveMinDay=2; } });
    (db.trainings||[]).forEach(t=>{ if(/Rwanda Biomedical/i.test(t.organizer||'')) t.organizer='RBC'; });
    db.meta.workforceV69=1;
  }
  /* v6.9.10 — the bench contract as three strengths, stored as data:
       neverBench — a hard block (only a recorded manual override can place them)
       soloBench  — allowed only when they are the only person on duty that day
       reserveOnly/reserveMinDay — on the weekly roster only when the day's plan
                    carries no more than that many staff.
     Beatrice: never Biochemistry, Serology or TB; Phlebotomy only when she is
     alone. Kelvin: reserve cover, at most a two-person day. */
  if(!db.meta.workforceV610){
    const bea=(db.staff||[]).find(x=>/^Beatrice/i.test(x.name||''));
    if(bea){
      bea.homeBench='Reception'; bea.altBench='Parasitology'; bea.altMaxMonth=6;
      bea.neverBench=['Biochemistry','Serology','TB/Molecular'];
      bea.soloBench=['Phlebotomy'];
      bea.avoidBench=['TB/Molecular'];
      bea.rareBench=[];
    }
    (db.staff||[]).forEach(x=>{
      x.neverBench=[].concat(x.neverBench||[]);
      x.soloBench=[].concat(x.soloBench||[]);
      if(/^laboratory manager$/i.test(x.role||'')){ x.reserveOnly=true; if(x.reserveMinDay==null) x.reserveMinDay=2; }
    });
    db.meta.workforceV610=1;
  }
  /* v6.9.292 — an older workforce migration matched every role containing
     “manager”, although the reserve contract above is specifically Kelvin's
     Laboratory Manager post. Jean Paul (s6) is the Lab Quality Manager, a post
     holder, not reserve cover. Correct only the legacy fingerprint produced by
     that migration; a different role or a customized reserve threshold is left
     untouched. */
  if(!db.meta.reserveRoleFixV69292){
    const jean=(db.staff||[]).find(x=>x&&x.id==='s6');
    if(jean&&/^lab quality manager$/i.test(String(jean.role||''))
       &&jean.reserveOnly===true&&Number(jean.reserveMinDay)===2){
      jean.reserveOnly=false;
    }
    db.meta.reserveRoleFixV69292=1;
  }
  // EQA/PT rounds are source records, not forecasts. Never invent dispatch dates,
  // testing events or provider notes during normalisation; only an explicit user save
  // may add a round through the EQA form.
  // v6.9.277 — remove only untouched placeholders produced by the retired v6.3
  // auto-dispatch migration. Require the old migration's date marker to match the
  // generated row as well as its complete template; unrelated records stay untouched.
  if(!db.meta.eqaAutoDispatchCleanupV69275){
    const migrationDate=db.meta.eqaAwaitingV63;
    if(migrationDate){
      const legacyFields=['analytes','code','delivered','id','kpiBasis','note','overall',
        'program','reported','scorePublished','scoring','stage','tested'];
      db.eqa=db.eqa.filter(e=>{
        if(!e||typeof e.id!=='string'||!e.id||Object.keys(e).length!==legacyFields.length
           ||legacyFields.some(key=>!Object.prototype.hasOwnProperty.call(e,key))
           ||e.kpiBasis!=='dispatch'||!['Hematology','Biochemistry'].includes(e.program)
           ||e.code!=='Q3 2026/27'||e.scoring!=='SD'||e.stage!=='awaiting'
           ||!e.delivered||e.delivered!==migrationDate||e.tested!==e.delivered
           ||e.reported!==null||e.scorePublished!==null||e.overall!==''
           ||!e.analytes||typeof e.analytes!=='object'||Array.isArray(e.analytes)
           ||Object.keys(e.analytes).length!==0) return true;
        return e.note!=='Material received and tested on '+e.delivered+' — awaiting the provider report.';
      });
    }
    db.meta.eqaAutoDispatchCleanupV69275=1;
  }
  // v6.4: curative maintenance. Every asset gets a role and a service email, and
  // a small backup pool is registered so a breakdown can be covered the same day.
  // No maintenance event is invented — the log starts empty and is filled by the lab.
  if(!db.meta.equipmentV64){
    db.equipment.forEach(e=>{
      e.role=e.role||'primary';
      e.services=e.services||[];
      e.downtime=e.downtime||[];
      e.pmIntervalDays=e.pmIntervalDays||180;
      e.vendor=e.vendor||e.manufacturer||'';
      if(e.vendorEmail==null) e.vendorEmail='';
      if(e.status==='deployed'&&!e.deployedTo) e.status='standby';
    });
    const hasBackup=db.equipment.some(e=>e.role==='backup');
    if(!hasBackup){
      const today64=U.todayISO();
      db.equipment.push(
        {id:'eqb1',name:'Backup hematology analyser',model:'Sysmex KX-21N',manufacturer:'Sysmex',serial:'KX21N-BK01',
         location:'Equipment store',role:'backup',status:'standby',uptime:100,lastPM:null,nextPM:null,installed:null,
         pmIntervalDays:180,vendor:'Sysmex',vendorEmail:'',services:[],downtime:[],
         note:'Loan unit held at Ruli for hematology breakdowns; released on return of the primary analyser.'},
        {id:'eqb2',name:'Backup chemistry analyser',model:'Mindray BA-88A',manufacturer:'Mindray',serial:'BA88-BK02',
         location:'Equipment store',role:'backup',status:'standby',uptime:100,lastPM:null,nextPM:null,installed:null,
         pmIntervalDays:180,vendor:'Mindray',vendorEmail:'',services:[],downtime:[],
         note:'Semi-automatic backup for chemistry when the BS-240 is off site.'}
      );
      db.meta.equipmentV64=today64;
    } else {
      db.meta.equipmentV64=1;
    }
  }
  // audit seed
  if(!db.audit.length){
    DB=db;
    db.audit=[
      {id:U.uid('au'), ts:new Date(Date.now()-3600e3*2).toISOString(), actor:'Kelvin SAMAHANI', role:'Admin', action:'system.migrate', entity:'system', entityId:'v6', detail:'Console upgraded to Lab Systems v6 · register data preserved'},
      {id:U.uid('au'), ts:new Date(Date.now()-3600e3*7).toISOString(), actor:'Beatrice NGEZEKURE', role:'Technologist', action:'stock.receive', entity:'stock', entityId:'c2', detail:'VTM 40 vials received from RBC'},
      {id:U.uid('au'), ts:new Date(Date.now()-3600e3*22).toISOString(), actor:'Kelvin SAMAHANI', role:'Admin', action:'leaverequest.approve', entity:'leave', entityId:'l1', detail:'Annual leave approved for Patrick ISHIMWE'},
      {id:U.uid('au'), ts:new Date(Date.now()-3600e3*30).toISOString(), actor:'Jean Paul NSENGIYUMVA', role:'Technologist', action:'sample.result', entity:'samples', entityId:'sm1', detail:'Result verified and released'}
    ];
  }
  return db;
}

function load(){
  let raw=null;
  try{ raw=localStorage.getItem(DB_KEY); }catch(e){}
  let db=null;
  if(raw){ try{ db=JSON.parse(raw); }catch(e){ console.warn('Corrupt store, restoring seed'); } }
  const seeded=!db||!db.staff;
  if(seeded){ db=JSON.parse(JSON.stringify(window.LS_SEED)); }
  DB=normalize(db);
  /* A register read from this device, or pulled from the shared copy, is checked for
     names on the way in — see S.harvestNames. The mask migration above is one-way and
     only ever runs once, so this is the guard that keeps a name from coming back in. */
  try{ S.harvestNames(DB); }catch(e){}
  /* Writing the register back on every start is a freeze on a phone — a few hundred
     kilobytes serialised and stored before the first screen, and a broadcast that wakes
     every other open tab to read it too. The write only happens when what came out of the
     repair differs from what was read, or when the seed had to be laid down. */
  const next=JSON.stringify(DB);
  if(seeded||next!==raw) S._persist(next);
  else dirty=false;
  return DB;
}
S.EQA_MIN=EQA_MIN; S.PBF_MIN=PBF_MIN;
S.init=function(){ if(!DB) load(); return DB; };
S.db=function(){
  if(!DB) load();
  /* A visitor reads the register through the redaction, never around it. */
  const v=visitorView();
  return v||DB;
};
/* ——— What a visitor may read ————————————————————————————
   The public view is a real register at a public URL, so a stranger's screen must not
   carry what a signed-in bench screen may: staff full names, sample reference numbers,
   patient identifiers, transporters, and the live feed of who did what. Everything a
   visitor reads passes through this redaction — one choke point, applied to a clone,
   so the stored register is untouched and a later sign-in shows the whole truth.
   Counts, charts, dates and status stay exactly as they are: redaction is not invention. */
S.redact=function(db){
  let c;
  try{ c=JSON.parse(JSON.stringify(db||{})); }catch(e){ return db; }
  const ini=name=>{
    const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
    return parts.length?parts.map(p=>p[0].toUpperCase()+'.').join(' '):'Staff';
  };
  (c.staff||[]).forEach(s=>{ s.name=ini(s.name); s.phone=''; s.email=''; s.dob=''; });
  (c.samples||[]).forEach((s,i)=>{ s.sampleId='REF-'+String(i+1).padStart(4,'0'); s.patientId=''; s.patientName='Confidential'; s.dob=''; s.transporter=s.transporter?ini(s.transporter):''; s.barcode=''; });
  /* The working plan and unit rosters hold names as keys and cells. */
  Object.values(c.workingPlans||{}).forEach(plan=>{
    const p=plan&&plan.primary; if(!p) return;
    (p.staff||[]).forEach(r=>{ r.name=ini(r.name); });
  });
  Object.values(c.unitRosters||{}).forEach(ur=>{
    const a=ur&&ur.assignments; if(!a) return;
    Object.keys(a).forEach(day=>{ const m=a[day]||{}; Object.keys(m).forEach(post=>{ m[post]=ini(m[post]); }); });
  });
  (c.leaves||[]).forEach(l=>{ if(l&&l.staffName) l.staffName=ini(l.staffName); });
  /* The activity feed names who did what — the one surface a stranger must never see. */
  c.audit=[]; c.loginHistory=[]; c.sessions=[];
  return c;
};
let redactedCache=null;
S.invalidateRedaction=function(){ redactedCache=null; };
function visitorView(){
  if(!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor())) return null;
  return redactedCache||(redactedCache=S.redact(DB));
}
S.dbVisitorView=visitorView;
S.data=S.db;
S.settings=()=>S.db().settings;
S._persist=function(prepared){
  try{
    const json=prepared||JSON.stringify(DB);
    localStorage.setItem(DB_KEY,json);
    dirty=false;
    try{ window.dispatchEvent(new CustomEvent('ls:saved',{detail:{bytes:json.length}})); }catch(e){}
    try{ const ch=new BroadcastChannel('lab-systems'); ch.postMessage({type:'saved',at:Date.now()}); ch.close(); }catch(e){}
    return true;
  }catch(e){ console.warn('save failed',e.message); try{ window.dispatchEvent(new CustomEvent('ls:saveerror',{detail:e})); }catch(_){} return false; }
};
/* The storage key, and a way to adopt what another tab wrote. Without this two windows
   of the same browser quietly diverge until one is closed. */
S.STORAGE_KEY=DB_KEY;
S.reloadFromStorage=function(){
  try{
    const raw=localStorage.getItem(DB_KEY); if(!raw) return false;
    const next=JSON.parse(raw);
    DB=normalize(next); dirty=false; redactedCache=null;
    S.emit('tab');
    return true;
  }catch(e){ return false; }
};
S.save=function(immediate){
  clearTimeout(saveTimer); saveTimer=null;
  if(immediate) return S._persist();
  saveTimer=setTimeout(()=>{ saveTimer=null; S._persist(); },220);
};
/* A navigation or a backgrounded mobile tab can interrupt the debounce. */
function flushPendingSave(){ if(saveTimer!==null) S.save(true); }
window.addEventListener('pagehide',flushPendingSave);
document.addEventListener('visibilitychange',()=>{ if(document.hidden) flushPendingSave(); });
S.subscribe=function(fn){ listeners.push(fn); return ()=>{ listeners=listeners.filter(f=>f!==fn); }; };
S.emit=function(reason){ redactedCache=null; listeners.forEach(f=>{ try{ f(reason); }catch(e){ console.warn('listener',e); } }); window.dispatchEvent(new CustomEvent('ls:changed',{detail:reason})); };
/* Local edits waiting to reach the shared copy. The sync layer reads this to know
   whether a pull would overwrite work that has not been pushed yet. */
let pending=0;
try{ pending=Number(localStorage.getItem('labSystems.pending.v1')||0)||0; }catch(e){}
function setPending(n){ pending=Math.max(0,n|0); try{ localStorage.setItem('labSystems.pending.v1',String(pending)); }catch(e){} }
S.pendingChanges=()=>pending;
S.clearPending=()=>setPending(0);
S.commit=function(mutator, audit){
  /* Local guard only: server authorization is still needed for direct API calls.
     A reviewer may run the specific roster generators, not generic edits. */
  const generatedRoster=audit && LS.auth && LS.auth.can('roster_generate') &&
    ((audit.entity==='workingPlans' && ['roster.generate','roster.regenerate.official'].includes(audit.action)) ||
     (audit.entity==='unitRosters' && ['roster.allocate.auto','roster.night.auto'].includes(audit.action)));
  if(LS.auth && LS.auth.user && !LS.auth.can('edit') && !generatedRoster){
    try{ LS.ui.toast('This is a read-only view — sign in to make changes',{type:'warn'}); }catch(e){}
    return false;
  }
  const db=S.db(); mutator(db);
  if(audit){ S.audit(audit); }
  delete db.meta.syncedAt;
  S.save();
  setPending(pending+1);
  S.emit(audit&&audit.action||'commit');
};
S.audit=function(entry){
  const db=S.db();
  const who=(LS.auth&&LS.auth.user&&LS.auth.user.name)||entry.actor||'System';
  const role=(LS.auth&&LS.auth.user&&LS.auth.user.role)||entry.role||'System';
  db.audit.unshift({ id:U.uid('au'), ts:U.nowISO(), actor:who, role, action:entry.action||'update', entity:entry.entity||'', entityId:entry.entityId||'', detail:entry.detail||'' });
  if(db.audit.length>600) db.audit.length=600;
};

/* ——— Selectors ————————————————————————————————— */
S.staff=()=>S.db().staff;
/* ——— The order the roster is read in —————————————————————
   The manager signs the plan, so his row is first; then the two technologists who
   hold a post; then the bench in the order the department calls it; and the weekend
   technologist last, because her row only ever carries Saturday and Sunday. A name
   nobody has placed yet joins at the end of the weekday staff — never above a named
   row, never below the weekend one. */
S.ROSTER_ORDER=['Kelvin SAMAHANI','Jean Paul NSENGIYUMVA','Dieudonne NIYIDUHABYOSE',
  'Beatrice NGEZEKURE','Patrick ISHIMWE','Bernadette MUHAWENIMANA',
  'Jeanne Claudine UWAYISABA','Aurelie YANSONEYE'];
S.rosterRank=function(staff){
  if(!staff) return 999;
  if(staff.weekendOnly || staff.pattern==='weekendonly') return 900;   // always the last row
  if(staff.order!=null && staff.order>0) return staff.order;
  const i=S.ROSTER_ORDER.indexOf(staff.name);
  if(i>=0) return i+1;
  return 500;                                                          // somebody new
};
S.rosterSorted=function(list){
  return (list||[]).slice().sort((a,b)=>S.rosterRank(a)-S.rosterRank(b)
    || String(a.name||'').localeCompare(String(b.name||'')));
};
S.activeStaff=()=>S.rosterSorted(S.db().staff.filter(s=>s.status==='active'));
/* ——— Who requests the lab commodities ———————————————
   Every Monday the department sends its week's request for reagents and
   consumables to the main pharmacy. The manager signs that request for as long as
   he is on the premises; a month he is away for the whole of (or any part of) is
   answered for by the person acting for him — in November 2026, Jean Paul. */
S.requisitionOfficer=function(monthKey){
  const mk=monthKey||U.monthKey();
  const days=U.monthRange(mk);
  const from=days[0], to=days[days.length-1];
  const staff=S.activeStaff();
  const mgr=staff.filter(s=>s.pattern==='manager')[0]||null;
  const away=mgr&&S.leaveInForce().some(l=>l.staffId===mgr.id && !(l.to<from||l.from>to));
  if(mgr && !away) return {name:mgr.name, id:mgr.id, acting:false, monthKey:mk};
  const act=staff.filter(s=>s.actingManager)[0]||null;
  if(act) return {name:act.name, id:act.id, acting:true, forName:mgr?mgr.name:null, monthKey:mk};
  return mgr?{name:mgr.name, id:mgr.id, acting:false, monthKey:mk}:null;
};
/* What the requisition means, in one line, wherever it is shown. */
S.REQUISITION_NOTE='Lab commodities are requested from the main pharmacy every Monday, for the whole week.';
/* The test menu is the department's, not the seed's. A test can be switched off
   (kept for history, gone from every picker) or deleted outright. */
S.allTests=()=>S.db().catalog.tests.filter(t=>!t.deleted);
// Retire this referral choice without deleting historical samples or catalogue data.
const retiredHep=t=>String(t&&t.name||'').trim().toLowerCase()==='hepatitis (hep)';
S.tests=()=>S.allTests().filter(t=>t.active!==false&&!retiredHep(t));
S.testByName=n=>(S.db().catalog.tests||[]).find(t=>t.name===n)||null;
S.staffById=id=>S.db().staff.find(s=>s.id===id);
S.staffByName=n=>S.db().staff.find(s=>s.name===n);
/* A plan row carrying an ID is the identity authority for that date. Name-only
   fallback made an old duplicate staff record inherit someone else's D shift,
   inflating duty counts and tripping the weekly allocator's five-person review. */
const staffNameKey=name=>String(name||'').trim().toLowerCase();
S.staffForPlanName=function(name,iso){
  const day=String(iso||U.todayISO()), key=staffNameKey(name);
  if(!key||!S.planForMonth) return undefined;
  const p=S.planForMonth(day.slice(0,7));
  if(!p||(p.dates||[]).indexOf(day)<0) return undefined;
  const rows=(p.staff||[]).filter(row=>staffNameKey(row.name)===key);
  if(!rows.length) return undefined;
  if(rows.length!==1) return null; /* the saved plan itself is ambiguous */
  const row=rows[0];
  if(row.id!=null&&String(row.id).trim()) return S.staffById(row.id)||null;
  const matches=(S.db().staff||[]).filter(staff=>staffNameKey(staff.name)===key);
  return matches[0]||null; /* legacy plan without IDs; on-duty names are deduplicated */
};
S.staffForWho=function(who,iso){
  if(!who) return null;
  if(typeof who!=='string') return who;
  const byId=S.staffById(who); if(byId) return byId;
  const planned=S.staffForPlanName(who,iso);
  return planned===undefined?(S.staffByName(who)||null):planned;
};

/* ——— Orientation ———————————————————————————————————————————
   A new technologist spends the first 30 days rotating through the benches in four
   weeks, then sits an end-of-orientation assessment on the Wednesday (or Thursday)
   of week 4 — always before the thirtieth day.

     W1  Phlebotomy for the first three working days, then Reception
     W2  Haematology · Parasitology · TB
     W3  Biochemistry · Serology
     W4  works as a full member of staff and is assessed Wed or Thu */
const ORIENT_WEEKS=[
  {n:1, label:'Week 1 · Phlebotomy, then Reception',
   days:['Phlebotomy','Phlebotomy','Phlebotomy','Reception','Reception']},
  {n:2, label:'Week 2 · Haematology, Parasitology, TB', benches:['Hematology','Parasitology','TB/Molecular']},
  {n:3, label:'Week 3 · Biochemistry, Serology', benches:['Biochemistry','Serology']},
  {n:4, label:'Week 4 · full staff, end-of-orientation assessment', benches:[]}
];
S.orientationStart=function(st){
  if(!st) return null;
  const v=st.orientationStart||st.joinDate;
  return v?String(v).slice(0,10):null;
};
/* working days only — a weekend day does not count toward the five-day rotation */
S.workingDaysBetween=function(from,to){
  const out=[]; let d=U.parseISO(from), guard=0;
  while(U.isoLocal(d)<=to&&guard++<400){
    const dow=U.dow(U.isoLocal(d));
    if(dow<5) out.push(U.isoLocal(d));
    d=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1);
  }
  return out;
};
S.orientationPlan=function(st, iso){
  iso=iso||U.todayISO();
  const start=S.orientationStart(st);
  if(!start) return null;
  const day0=U.parseISO(start), target=U.parseISO(iso);
  const elapsed=Math.round((target-day0)/86400000);
  if(elapsed<0||elapsed>=30) return null;
  /* which five-day block is this date in, counting working days from the start */
  const worked=S.workingDaysBetween(start,iso).filter(d=>d<iso).length;
  const week=Math.min(4,Math.floor(worked/5)+1);
  const inWeek=worked%5;
  let benches=[];
  if(week===1){ benches=[ORIENT_WEEKS[0].days[Math.min(4,inWeek)]]; }
  else if(week===2){ benches=[ORIENT_WEEKS[1].benches[Math.min(2,inWeek%3)]]; }
  else if(week===3){ benches=[ORIENT_WEEKS[2].benches[Math.min(1,inWeek%2)]]; }
  else { benches=[]; }                       /* week 4: a full member of staff */
  /* the assessment falls on the Wednesday of week 4, Thursday if the Wednesday
     would land on or after the thirtieth day */
  let exam=null;
  const w4=S.workingDaysBetween(start, U.addDays(start,29));
  const idx=w4.findIndex(d=>Math.floor((U.parseISO(d)-day0)/86400000)>=21);
  const block=w4.slice(idx<0?w4.length:idx, (idx<0?w4.length:idx)+5);
  const pick=(dow)=>block.find(d=>U.dow(d)===dow);
  exam=pick(2)||pick(3)||null;
  return {start,week,weekLabel:ORIENT_WEEKS[week-1].label,benches,exam,
    dayNo:elapsed+1, remaining:30-(elapsed+1),
    weeks:ORIENT_WEEKS};
};
/* Every active person still inside their first thirty days. */
S.onOrientation=function(){
  return S.activeStaff().map(st=>({staff:st, plan:S.orientationPlan(st, U.todayISO())}))
    .filter(x=>x.plan);
};
S.consumables=()=>S.db().catalog.consumables.filter(c=>!c.deleted);
S.consumable=id=>S.db().catalog.consumables.find(c=>c.id===id&&!c.deleted);
S.batchesFor=cid=>S.db().stock.batches.filter(b=>b.cid===cid && (b.qty||0)>0);
S.onHand=cid=>U.sum(S.batchesFor(cid),b=>b.qty||0);
/* Item 12 — the user must be able to delete a consumable line by hand.
   Soft delete keeps the audit trail and any historical movements intact. */
S.deleteConsumable=function(id,reason){
  const db=S.db(), c=db.catalog.consumables.find(x=>x.id===id);
  if(!c) return false;
  c.deleted=true; c.deletedAt=U.nowISO(); c.deletedBy=(LS.auth&&LS.auth.user?LS.auth.user.name:'User');
  db.stock.deleted=db.stock.deleted||[];
  db.stock.deleted.push({id, name:c.name, at:c.deletedAt, by:c.deletedBy, reason:reason||'Deleted by user'});
  S.audit({action:'stock.consumable_delete',entity:'stock',entityId:id,detail:'Deleted '+c.name+(reason?' · '+reason:'')});
  S.save(); S.emit('stock');
  return true;
};
S.restoreConsumable=function(id){
  const db=S.db(), c=db.catalog.consumables.find(x=>x.id===id);
  if(!c) return false;
  delete c.deleted; delete c.deletedAt; delete c.deletedBy;
  db.stock.deleted=(db.stock.deleted||[]).filter(x=>x.id!==id);
  S.audit({action:'stock.consumable_restore',entity:'stock',entityId:id,detail:'Restored '+c.name});
  S.save(); S.emit('stock'); return true;
};
S.deletedConsumables=()=>S.db().catalog.consumables.filter(c=>c.deleted);
S.leaves=()=>S.db().leaves||[];
S.holiday=(iso)=>(S.db().holidays||[]).find(h=>h.date===iso);
/* ——— Posts that are held by name, not by turns ————————————————
   The laboratory manager, the laboratory quality manager and the laboratory
   safety officer hold a post. Training aimed at one of those posts is not a
   turn in the FIFO queue: the person who holds it goes. */
S.ROLE_POSTS={manager:'Laboratory Manager',qualityManager:'Lab Quality Manager',
  safetyOfficer:'Lab Safety Officer'};
S.postOf=function(staff){
  if(!staff) return '';
  if(staff.post) return staff.post;
  const key=staff.duty||(staff.pattern==='manager'?'manager':'');
  return S.ROLE_POSTS[key]||staff.role||'';
};
S.dutyKeyOf=function(staff){ return (staff&&(staff.duty||(staff.pattern==='manager'?'manager':'')))||''; };
S.isRolePost=function(staff){ return !!S.dutyKeyOf(staff); };
S.tatTarget=test=>sampleTAT(test,S.db().settings);
S.testNamesOf=testNamesOf;
S.standardTAT=standardTAT;
/* The target a sample carries: the longest of the tests on it. One sample can hold
   several examinations, and it is not on time until the slowest of them is back. */
S.tatTargetForTests=function(names){
  const list=(names||[]).filter(Boolean);
  if(!list.length) return null;
  return list.reduce((a,n)=>Math.max(a,S.tatTarget(n)),0)||null;
};
/* Every sample re-reads its target from the test menu. A sample that a person gave
   its own figure keeps it (`tatManual`). */
S.reapplyTAT=function(){
  const db=S.db();
  let touched=0;
  (db.samples||[]).forEach(s=>{
    if(!s || s.tatManual) return;
    const names=testNamesOf(s);
    const t=S.tatTargetForTests(names.length?names:[s.test]);
    if(t!=null && s.tatTargetDays!==t){ s.tatTargetDays=t; touched++; }
  });
  /* Writes immediately, so the new figures survive a reload even when a caller
     reaches for this outside a commit. */
  if(touched) S.save();
  return touched;
};
/* ——— Monthly HMIS report ————————————————————————————————————
   The district hospital reports the laboratory month to the ministry on the HMIS
   form: the same numbered lines every month, each with positives, negatives and,
   for the malaria and stool sections, the age split. Those lines are DATA, not code:
   they are seeded once from the form, and an examination added to the test menu
   later appears on the report by itself, under its own section — so the sheet grows
   as the laboratory grows instead of needing a new build.

   A line is recorded as: pos, neg, a0, a1, a2, total.
     · pn      positives and negatives   → total = pos + neg
     · pn2     the same, plus <5yrs / 5yrs+
     · posage3 positives split 0–4 / 5–15 / 16+
     · quant   one figure (full blood count, creatinine, ALAT …)
     · band    a heading row, no numbers
   Blood supply is kept apart, per group type, exactly as the form prints it. */
const REPORT_SECTIONS=[
  {key:'malaria',no:'1',title:'Blood Smears Plasmodium'},
  {key:'rdt',no:'2',title:'Rapid Diagnostic Tests for Malaria'},
  {key:'stool',no:'3',title:'Stool samples'},
  {key:'urine',no:'4',title:'Urine'},
  {key:'bacteriology',no:'5',title:'Bacteriology'},
  {key:'blood',no:'6',title:'Blood'},
  {key:'csf',no:'7',title:'Cerebrospinal fluid'},
  {key:'other',no:'8',title:'Other laboratory tests'},
  {key:'outbreak',no:'9',title:'Outbreak & surveillance samples'}
];
const REPORT_GROUPS=['A-','A+','AB-','AB+','B+','B-','O+','O-'];
const REPORT_BLOOD_FIELDS=[['open','Present at the beginning'],['req','Requested'],['recv','Received'],
  ['used','Used'],['expired','Expired / damaged / lost'],['returned','Returned']];
/* id · number · label · section · mode · indent
   `breakdown` marks a row that details the row above it (the malaria species); it is
   printed and never counted twice. The outbreak section is reported on its own line,
   below the total — the form does the same, and October's figures then reconcile
   exactly with the 10,855 on the signed sheet. */
const REPORT_LINES=(function(){
  const L=(id,no,label,section,mode,indent)=>({id,no,label,section,mode:mode||'pn',indent:indent||0});
  const out=[];
  /* 1 · malaria */
  out.push(L('m1','1.','Blood Smears Plasmodium','malaria','pn2',0));
  [['m11','1.1','Blood Smears Plasmodium Falciparum'],
   ['m12','1.2','Blood Smears Plasmodium Malariae'],
   ['m13','1.3','Blood Smears Plasmodium Vivax'],
   ['m14','1.4','Blood Smears Plasmodium Knowlesi'],
   ['m15','1.5','Blood Smears Plasmodium Ovale']].forEach(x=>{
     /* a species row is a breakdown of line 1 — printed, never added to the total again */
     const l=L(x[0],x[1],x[2],'malaria','pn2',1); l.breakdown=true; out.push(l);
   });
  /* 2 · rapid test */
  out.push(L('r1','2.','Rapid Diagnostic Tests for Malaria','rdt','pn2',0));
  /* 3 · stool — the total counts samples, the species count positives */
  out.push(L('s1','3.','Stool Samples TOTAL (samples analysed)','stool','quant',0));
  [['s31','3.1','Ascaris'],['s32','3.2','Trichuris (Tricocephale)'],
   ['s33','3.3','Ankylostoma (hookworms)'],['s34','3.4','Schistosoma in stool'],
   ['s35','3.5','Taenia (solium and saginata)'],['s36','3.6','Entamoeba histolytica'],
   ['s37','3.7','Giardia lamblia / intestinalis'],['s38','3.8','Enterobius vermicularis (Oxyure)'],
   ['s39','3.9','Strongyloides stercoralis (Anguille)'],['s310','3.10','Trichomonas intestinalis'],
   ['s311','3.11','Other parasites in stools']].forEach(x=>{
     /* a species found in the 268 stool samples examined: it is a result inside that
        count, not another test on top of it */
     const l=L(x[0],x[1],x[2],'stool','posage3',1); l.breakdown=true; out.push(l);
   });
  /* 4 · urine */
  out.push(L('u1','4.','Urine','urine','band',0));
  [['u41','4.1','Sugar / Sucre'],['u42','4.2','Albumin'],['u43','4.3','Pregnancy test']]
    .forEach(x=>out.push(L(x[0],x[1],x[2],'urine','pn',1)));
  /* 5 · bacteriology */
  out.push(L('b1','5.','Bacteriology','bacteriology','band',0));
  [['b51','5.1','Vaginal swab'],['b52','5.2','Urethral swab'],['b53','5.3','Urine']].forEach(grp=>{
    out.push(L(grp[0],grp[1],grp[2],'bacteriology','band',1));
    const lead=grp[0];
    const rows=[['a','Fresh'],['b','Gram'],['c','of which diplococcus gram (−)']];
    rows.forEach(r=>out.push(L(lead+r[0],grp[1]+'.'+r[0],r[1],'bacteriology',r[0]==='c'?'quant':'pn',2)));
  });
  /* 6 · blood */
  out.push(L('x61','6.1','RPR','blood','pn',0));
  out.push(L('x62','6.2','HIV final result','blood','pn',0));
  [['x63','6.3','ESR'],['x64','6.4','Full Blood Count (FBC/NFS)'],['x65','6.5','ALAT (GPT)'],
   ['x66','6.6','Creatinine'],['x67','6.7','Blood glucose'],['x68','6.8','Amylase'],
   ['x69','6.9','CD4']].forEach(x=>out.push(L(x[0],x[1],x[2],'blood','quant',0)));
  out.push(L('x610','6.10','Pregnancy test','blood','pn',0));
  out.push(L('x611','6.11','CRAG (Serum Cryptococcal Antigen)','blood','pn',0));
  out.push(L('x612','6.12','HBV (Hepatitis B Virus)','blood','pn',0));
  out.push(L('x613','6.13','HCV (Hepatitis C Virus)','blood','pn',0));
  /* 7 · cerebrospinal fluid */
  out.push(L('c7','7.','Cerebrospinal fluid','csf','quant',0));
  /* 8 · other laboratory tests — the long list the department keeps adding to */
  [['oUrea','Urea'],['oAsat','ASAT'],['oNa','Na+'],['oK','K+'],['oCl','Cl−'],['oCa','Ca+'],
   ['oDB','DB (direct bilirubin)'],['oTB','TB (total bilirubin)'],['oRF','RF'],['oCRP','CRP'],
   ['oASLO','ASLO'],['oGGT','GGT'],['oCHO','CHO (cholesterol)'],['oTrig','Triglycerides'],
   ['oTP','T.P (total protein)'],['oEID','EID'],['oRecency','Recency'],['oHBVVL','HBV VL'],
   ['oHCVVL','HCV VL'],['oCompat','Compatibility'],['oBGRh','Blood group & Rh'],
   ['oTransfusion','Transfusion'],['oTBGXP','TB-GXP (GeneXpert)'],['oTBLAM','TB-LAM'],
   ['oTBSmear','TB smears'],['oSperm','Spermogram'],['oHPylori','H. pylori'],
   ['oBleeding','Bleeding time'],['oKetone','Ketone (urine)'],['oClotting','Clotting time'],
   ['oIAT','IAT'],['oEffusion','Effusion'],['oCovid','COVID-19'],['oNitrites','Nitrites'],
   ['oUrinalysis','Urinalysis'],['oCapSugar','Capillary blood sugar'],['oSerumAlb','Serum albumin']
  ].forEach(x=>out.push(L(x[0],'',x[1],'other','pn',1)));
  // Leukocytes recorded as a urine biochemistry test in the source workbook.
  const urineLeukocytes=L('oUrineLeukocytes','','Leukocytes (urine)','other','pn',1);
  urineLeukocytes.alias=['Leukocytes']; out.push(urineLeukocytes);
  /* blood cultures that leave the hospital for a reference laboratory — counted here,
     because a specimen that is referred is still an examination the department did */
  out.push(L('oBloodCultureOut','','Blood cultures transferred (referred out)','other','pn',1));
  /* 9 · outbreak & surveillance */
  [['xMpox','M-Pox','MonkeyPox PCR'],['xMeasles','Measles / Rubella','Measles & Rubella PCR']]
    .forEach(x=>{ const l=L(x[0],'',x[1],'outbreak','pn',1); if(x[2]) l.alias=[x[2]]; out.push(l); });
  /* The district\u2019s sheet does not always use the form\u2019s own wording. These are the
     names a month of their workbook is known to use for the same examination, so a
     sheet read back in lands on the right line instead of creating a second one. */
  const SAY={
    x64:['Full Blood Count','FBC','NFS','FBC/NFS','NFS (FBC)','Hemogramme'],
    x65:['ALAT','ALT','GPT','SGPT','Transaminases ALAT'],
    x66:['Creatinine','Creatinine serum','Serum creatinine'],
    x67:['Blood Glucose','Blood sugar','Glycemia','Glycemie','Random blood sugar','Fasting blood sugar'],
    x68:['Amylase','Serum amylase'],
    x63:['ESR','VS','Vitesse de sedimentation'],
    x62:['HIV','HIV final','HIV test'],
    x61:['RPR','VDRL','Syphilis'],
    x612:['HBV','HBsAg','Hepatitis B'], x613:['HCV','Hepatitis C'],
    x611:['CRAG','CrAg','Cryptococcal antigen'],
    m1:['Malaria smears','Malaria smear','Blood smear for malaria','Blood smears for malaria','Goutte epaisse','GE'],
    r1:['RDT','MRDT','Malaria RDT','Rapid diagnostic test','TDR'],
    c7:['CSF','Cerebro spinal fluid','LCR'],
    oUrea:['Urea','Blood urea','Uree'],
    oAsat:['ASAT','AST','SGOT'],
    oKetone:['Ketones','Ketone'],
    oBGRh:['Blood group','Grouping and Rh','Blood grouping','BG&Rh'],
    oDB:['DB','BD'], oTB:['TB','BT'], oCHO:['CHO'], oTrig:['Trig'], oTP:['T.P'],
    oTBGXP:['TB-GXP','GXP','TB Smears & GXP'], xMeasles:['Measles'],
    xMpox:['Mpox','M-POX','Monkey pox']
  };
  out.forEach(l=>{ if(SAY[l.id]) l.alias=(l.alias||[]).concat(SAY[l.id]); });
  return out;
})();
function reportBlank(key){
  return {month:key,meta:{},values:{},blood:{},notes:'',
    lines:null};
}
S.REPORT_SECTIONS=REPORT_SECTIONS;
S.REPORT_GROUPS=REPORT_GROUPS;
S.REPORT_BLOOD_FIELDS=REPORT_BLOOD_FIELDS;
S.reportSeedLines=()=>REPORT_LINES;
/* The lines the report shows for a month: the form's own lines, then anything the
   department added, then a line for every examination on the test menu that no line
   covers yet. Nothing has to be re-coded when a new test is introduced. */
S.reportLines=function(){
  const db=S.db();
  const rows=REPORT_LINES.map(r=>Object.assign({},r));
  const reg=(db.reporting&&db.reporting.lines)||[];
  reg.forEach(c=>rows.push(Object.assign({},c)));
  /* A form line and a test on the menu can be the same examination under two
     names — the form says “M-Pox”, the menu says “MonkeyPox PCR”. `alias` holds
     those pairs so the sheet never prints the same examination twice. Matching is
     on the whole normalised name: “Blood Culture” and “Blood cultures transferred
     (referred out)” are different examinations and stay apart. */
  const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
  /* An examination that was renamed here must not appear twice on the form — once
     under the name the district has always seen and once under the new one. The
     renames are remembered when the name is changed, so the form keeps the line it
     already had and the figures typed against it stay where they were typed. */
  const renames=(db.reporting&&db.reporting.renames)||{};
  const resolveName=function(n){
    let out=n;
    for(let i=0;i<6 && renames[out];i++) out=renames[out];
    return out;
  };
  rows.forEach(r=>{ if(r.test) r.test=resolveName(r.test); });
  const seen={};
  rows.forEach(r=>{
    seen[norm(r.label)]=1;
    if(r.test) seen[norm(r.test)]=1;
    (r.alias||[]).forEach(a=>{ seen[norm(a)]=1; });
  });
  (db.catalog.tests||[]).forEach(t=>{
    const key=String(t.name||'');
    if(!key || seen[norm(key)]) return;
    // Do not create the obsolete referral row, but keep it visible if a month
    // actually contains recorded figures against its stable auto-generated ID.
    if(retiredHep(t)){
      const id='auto:'+key.toLowerCase().replace(/[^a-z0-9]+/g,'-');
      const months=Object.values((db.reporting&&db.reporting.months)||{}).concat(Object.values(reportSource),Object.values(reportVaultSource));
      if(!months.some(m=>m&&m.values&&m.values[id]&&Object.values(m.values[id]).some(v=>v!=null))) return;
    }
    rows.push({id:'auto:'+key.toLowerCase().replace(/[^a-z0-9]+/g,'-'),no:'',label:key,
      section:/outbreak|surveil/i.test(t.cat||'')?'outbreak':'other',mode:'pn',indent:1,
      auto:true,test:key});
  });
  return rows;
};
// The protected workbook snapshot is held only during the private session; raw
// workbook cells are never retained by this store.
let reportSource={}, reportRaw={};
// Conflicting shared-vault workbook rows stay in memory as a read-only preview; they
// are never inserted into, or published with, the device's reporting register.
let reportVaultSource={};
const sourceMonthKey=/^\d{4}-(0[1-9]|1[0-2])$/;
const sourceMetricId=/^(?:[a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$/i;
const sourceMetricField=/^(?:pos|neg|a0|a1|a2|total|open|req|recv|used|expired|returned)$/;
const sourceBloodGroups=new Set(['A-','A+','AB-','AB+','B-','B+','O-','O+']);
const sourceCount=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=1000000000;
const sourceCell=x=>typeof x==='string'&&/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(x);
const sourceTabName=x=>typeof x==='string'&&x.length>0&&x.length<=128&&!/[\u0000-\u001f\u007f]/.test(x);
function sourcePopulationRecord(p,key){
  if(!p||typeof p!=='object'||Array.isArray(p)||!['value','tab','status'].every(k=>Object.hasOwn(p,k))||
      Object.keys(p).some(k=>!['value','sourceCell','cell','tab','status','sourceMonth'].includes(k)))return null;
  const hasSourceCell=Object.hasOwn(p,'sourceCell'),hasCell=Object.hasOwn(p,'cell');
  if(!hasSourceCell&&!hasCell||hasSourceCell&&hasCell&&p.sourceCell!==p.cell)return null;
  const sourceCellValue=hasSourceCell?p.sourceCell:p.cell;
  if(sourceCellValue!==null&&!sourceCell(sourceCellValue))return null;
  if(p.tab!==null&&!sourceTabName(p.tab))return null;
  const sourceMonth=p.sourceMonth==null?undefined:p.sourceMonth;
  if(p.status==='missing')return p.value===null&&sourceMonth===undefined
    ?{value:null,sourceCell:sourceCellValue,tab:p.tab,status:'missing'}:null;
  if(!sourceCount(p.value)||!sourceTabName(p.tab)||!sourceCell(sourceCellValue))return null;
  if(p.status==='stated')return sourceMonth===undefined
    ?{value:p.value,sourceCell:sourceCellValue,tab:p.tab,status:'stated'}:null;
  const keyValid=typeof key==='string'&&sourceMonthKey.test(key);
  const earlierSource=keyValid&&sourceMonthKey.test(sourceMonth)&&sourceMonth<key;
  const januaryLookAhead=keyValid&&sourceMonthKey.test(sourceMonth)&&key.slice(5,7)==='01'
    &&sourceMonth.slice(0,4)===key.slice(0,4)&&sourceMonth.slice(5,7)>='02';
  return p.status==='carried'&&(earlierSource||januaryLookAhead)
    ?{value:p.value,sourceCell:sourceCellValue,tab:p.tab,status:'carried',sourceMonth}:null;
}
function sourcePopulation(p,key){ return sourcePopulationRecord(p,key)!==null; }
function sourceMetricMap(value,blood){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  return Object.entries(value).every(([id,row])=>{
    if(blood?!sourceBloodGroups.has(id):!sourceMetricId.test(id))return false;
    if(!row||typeof row!=='object'||Array.isArray(row))return false;
    return Object.entries(row).every(([field,n])=>sourceMetricField.test(field)&&sourceCount(n));
  });
}
function sourceReviewIsSafe(item){
  if(!item||typeof item!=='object'||Array.isArray(item))return false;
  /* Older source snapshots recorded this informational age-split note before it was
     retired. Accept its bounded shape so the read path can suppress it without
     rejecting an otherwise valid month. */
  if(item.kind==='malaria-negative-meaning'){
    const allowed=new Set(['kind','label','lineId','pos','neg','under5','over5']);
    return Object.keys(item).every(k=>allowed.has(k))&&(item.label===undefined||typeof item.label==='string'&&item.label.length<=256)&&item.lineId==='m1'&&
      ['pos','neg','under5','over5'].every(k=>sourceCount(item[k]));
  }
  if(item.kind==='source-conflict')return ['values','blood'].includes(item.group)&&(item.group==='blood'?sourceBloodGroups.has(item.id):sourceMetricId.test(item.id||''))&&sourceMetricField.test(item.field||'')&&sourceCount(item.originalValue)&&sourceCount(item.incomingValue)&&Object.keys(item).every(k=>['kind','group','id','field','originalValue','incomingValue'].includes(k));
  if(item.kind==='population-conflict'){
    const allowed=new Set(['kind','originalValue','incomingValue','originalSourceCell','incomingSourceCell','originalTab','incomingTab']);
    const cell=value=>value===null||sourceCell(value),tab=value=>value===null||sourceTabName(value);
    return Object.keys(item).every(k=>allowed.has(k))&&sourceCount(item.originalValue)&&sourceCount(item.incomingValue)&&
      item.originalValue!==item.incomingValue&&cell(item.originalSourceCell)&&cell(item.incomingSourceCell)&&
      tab(item.originalTab)&&tab(item.incomingTab);
  }
  if(!['total-mismatch','source-warning'].includes(item.kind))return false;
  const allowed=new Set(['kind','label','lineId','pos','neg','sourceTotal','calculated','under5','over5','sourceRow']);
  return Object.keys(item).every(k=>allowed.has(k))&&(item.label===undefined||typeof item.label==='string'&&item.label.length<=256)&&
    Object.entries(item).every(([k,v])=>k==='kind'||k==='label'||(k==='lineId'&&(v===null||typeof v==='string'&&sourceMetricId.test(v)))||sourceCount(v));
}
function safeSourceMonth(key,m){
  if(!sourceMonthKey.test(key)||!m||typeof m!=='object'||Array.isArray(m)||m.month!==key)return false;
  const allowed=new Set(['month','meta','values','blood','sourceReview','unmatched','population']);
  if(!Object.keys(m).every(k=>allowed.has(k))||!sourceMetricMap(m.values,false)||!sourceMetricMap(m.blood,true))return false;
  const population=m.population===undefined?undefined:sourcePopulationRecord(m.population,key);
  if(m.population!==undefined&&!population)return false;
  if(m.unmatched!==undefined&&(!Array.isArray(m.unmatched)||m.unmatched.length))return false;
  const meta=m.meta||{};
  const metaKeys=new Set(['source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount','unclearCount','duplicateTabs','catchment','workbookTab','monthIdentitySource','yearCell','monthCell','tabMonth','populationAmbiguous','populationChangeCount']);
  if(typeof meta!=='object'||Array.isArray(meta)||Object.keys(meta).some(k=>!metaKeys.has(k)))return false;
  if(meta.catchment!==undefined&&!sourceCount(meta.catchment))return false;
  /* data.population is authoritative when present. Older workbook rows may still
     carry a compatibility meta.catchment value, but the report view must not let
     that legacy alias override the per-month population record. */
  if(meta.workbookTab!==undefined&&!sourceTabName(meta.workbookTab))return false;
  if(meta.monthIdentitySource!==undefined&&!['identification','tab-name','manual'].includes(meta.monthIdentitySource))return false;
  if(meta.yearCell!==undefined&&meta.yearCell!==null&&!sourceCell(meta.yearCell))return false;
  if(meta.monthCell!==undefined&&meta.monthCell!==null&&!sourceCell(meta.monthCell))return false;
  if(meta.tabMonth!==undefined&&meta.tabMonth!==null&&!sourceMonthKey.test(meta.tabMonth))return false;
  if(meta.populationAmbiguous!==undefined&&meta.populationAmbiguous!==true)return false;
  if(meta.populationChangeCount!==undefined&&!sourceCount(meta.populationChangeCount))return false;
  if(meta.source!==undefined&&meta.source!=='District monthly workbook')return false;
  if(meta.tab!==undefined&&meta.tab!=='month:'+key)return false;
  if(meta.sourceStatus!==undefined&&!['ok','partial'].includes(meta.sourceStatus))return false;
  for(const k of ['rowCount','sourceWarningCount','unmappedCount','unclearCount','duplicateTabs'])if(meta[k]!==undefined&&!sourceCount(meta[k]))return false;
  if(meta.source==='District monthly workbook'){
    if(meta.tab!=='month:'+key||!['ok','partial'].includes(meta.sourceStatus)||
        !['rowCount','sourceWarningCount','unmappedCount','unclearCount'].every(k=>sourceCount(meta[k])))return false;
    const populationConflict=Array.isArray(m.sourceReview)&&m.sourceReview.some(item=>item&&item.kind==='population-conflict');
    const needsReview=meta.sourceWarningCount>0||meta.unmappedCount>0||meta.unclearCount>0||(meta.duplicateTabs||0)>0||meta.populationAmbiguous===true||(meta.populationChangeCount||0)>0||populationConflict||meta.monthIdentitySource==='manual'||(meta.tabMonth&&meta.tabMonth!==key);
    if(meta.sourceStatus!==(needsReview?'partial':'ok'))return false;
  }
  return m.sourceReview===undefined||Array.isArray(m.sourceReview)&&m.sourceReview.every(sourceReviewIsSafe);
}
S.setReportSource=function(months,raw){
  if(!months||typeof months!=='object'||Array.isArray(months)||!Object.keys(months).length)return false;
  /* Raw worksheet cells, formulas and unmatched labels are never retained in the UI. */
  if(raw!==undefined&&raw!==null&&(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length))return false;
  const clean={};
  for(const [key,m] of Object.entries(months)){
    if(!safeSourceMonth(key,m))return false;
    clean[key]=JSON.parse(JSON.stringify(m));
    if(clean[key].population!==undefined)clean[key].population=sourcePopulationRecord(clean[key].population,key);
  }
  reportSource=clean; reportRaw={}; S.emit('report.source'); return true;
};
S.clearReportSource=function(){reportSource={};reportRaw={};S.emit('report.source');};
/* Rows read from the online report vault are an in-memory view only. Keep them apart
   from the device's register so a conflicting or zero-only local month is never
   overwritten merely because the online copy has figures. */
S.setReportVaultSource=function(months){
  if(!months||typeof months!=='object'||Array.isArray(months))return false;
  const clean={};
  for(const [key,m] of Object.entries(months)){
    if(m&&m.meta&&m.meta.source==='District monthly workbook'&&safeSourceMonth(key,m)){
      clean[key]=JSON.parse(JSON.stringify(m));
      if(clean[key].population!==undefined)clean[key].population=sourcePopulationRecord(clean[key].population,key);
    }
  }
  reportVaultSource=clean; S.emit('report.vault.source'); return true;
};
S.clearReportVaultSource=function(){reportVaultSource={};S.emit('report.vault.source');};
S.reportVaultSourceMonths=()=>Object.keys(reportVaultSource);
S.reportVaultSourceMonth=key=>reportVaultSource[key]?JSON.parse(JSON.stringify(reportVaultSource[key])):null;
S.reportSourceSheets=()=>Object.keys(reportRaw);
S.reportSourceCells=name=>Array.isArray(reportRaw[name])?reportRaw[name]:[];
S.hasReportSource=()=>Object.keys(reportSource).length>0;
S.hasProtectedReportMonth=key=>!!reportSource[key];
S.hasReportVaultSourceMonth=key=>!!reportVaultSource[key];
S.hasReportSourceMonth=key=>S.hasProtectedReportMonth(key)||S.hasReportVaultSourceMonth(key);
S.reportLocalMonths=function(){
  const r=S.db().reporting||{};
  return Object.keys(r.months||{}).sort().reverse();
};
S.reportLocalMonth=function(key){
  const local=((S.db().reporting||{}).months||{})[key];
  return local||reportBlank(key);
};
function sourceMapHasValues(map){
  return Object.values(map||{}).some(row=>Object.values(row||{}).some(v=>v!=null&&v!==''&&Number.isFinite(+v)));
}
function reportSourceHasFigures(month){ return !!(month&&(sourceMapHasValues(month.values)||sourceMapHasValues(month.blood))); }
function reportSourceSelection(key){
  const protectedMonth=reportSource[key],cloudMonth=reportVaultSource[key];
  if(protectedMonth&&!reportSourceHasFigures(protectedMonth)&&reportSourceHasFigures(cloudMonth))return cloudMonth;
  return protectedMonth||cloudMonth||null;
}
S.reportMonthSource=function(key){
  const source=reportSourceSelection(key);
  if(source)return source===reportVaultSource[key]?'cloud':'protected';
  return S.reportLocalMonths().indexOf(key)>=0?'local':'missing';
};
function legacyPopulationValue(value){
  if(typeof value==='number')return sourceCount(value)?value:null;
  if(typeof value!=='string')return null;
  const raw=value.trim().replace(/\u00a0/g,' ');
  const grouped=/^\d{1,3}(?:,\d{3})+$/.test(raw)||/^\d{1,3}(?: \d{3})+$/.test(raw);
  const digits=/^\d+$/.test(raw)?raw:grouped?raw.replace(/[ ,]/g,''):'';
  if(!digits)return null;
  const number=Number(digits);return sourceCount(number)?number:null;
}
function reportManualPopulationRecord(candidate){
  if(!candidate||!candidate.meta||candidate.meta.populationManuallyEntered!==true)return null;
  const value=legacyPopulationValue(candidate.meta.catchment);
  return value===null?null:{value,sourceCell:null,tab:'Manual entry',status:'stated'};
}
function reportPopulationRecord(key,candidate){
  if(!candidate)return null;
  const manual=reportManualPopulationRecord(candidate);
  if(manual)return manual;
  const stored=sourcePopulationRecord(candidate.population,key);
  if(stored)return stored;
  const legacy=legacyPopulationValue(candidate.meta&&candidate.meta.catchment);
  return legacy===null?null:{value:legacy,sourceCell:null,tab:null,status:'stated'};
}
function reportPopulationForMonth(key,source,local){
  /* An explicit workbook blank stays authoritative over stale cloud/device values,
     but a deliberate device entry may fill that blank. Older snapshots without a
     population object can still recover provenance from the alternate source copy. */
  const stored=sourcePopulationRecord(source&&source.population,key);
  if(stored){
    if(stored.value===null)return reportManualPopulationRecord(local)||stored;
    return stored;
  }
  if(source){
    const value=legacyPopulationValue(source.meta&&source.meta.catchment);
    if(value!==null)return {value,sourceCell:null,tab:null,status:'stated'};
  }
  const alternate=source===reportSource[key]?reportVaultSource[key]:reportSource[key];
  const alternatePopulation=reportPopulationRecord(key,alternate);
  if(alternatePopulation)return alternatePopulation;
  const manual=reportManualPopulationRecord(local);
  if(manual)return manual;
  const localPopulation=reportPopulationRecord(key,local);
  return localPopulation||{value:null,sourceCell:null,tab:null,status:'missing'};
}
const reportReviewKey=x=>JSON.stringify([x.kind,x.lineId,x.sourceRow,x.field,x.pos,x.neg,x.sourceTotal,x.under5,x.over5,x.sourceValue,x.deviceValue]);
S.reportMonths=function(){
  const r=S.db().reporting||{};
  return Array.from(new Set(Object.keys(r.months||{}).concat(Object.keys(reportSource),Object.keys(reportVaultSource)))).sort().reverse();
};
S.reportMonth=function(key){
  const local=((S.db().reporting||{}).months||{})[key];
  const src=reportSourceSelection(key);
  if(!src){
    if(local&&Array.isArray(local.sourceReview)&&local.sourceReview.some(x=>x.kind==='malaria-negative-meaning'))
      return Object.assign({},local,{sourceReview:local.sourceReview.filter(x=>x.kind!=='malaria-negative-meaning')});
    return local||reportBlank(key);
  }
  const out=JSON.parse(JSON.stringify(src));
  const own=local||reportBlank(key),localMeta=Object.assign({},own.meta||{});
  ['source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount','unclearCount','duplicateTabs','catchment',
    'workbookTab','monthIdentitySource','yearCell','monthCell','tabMonth','populationAmbiguous','populationChangeCount','populationManuallyEntered'].forEach(field=>delete localMeta[field]);
  out.meta=Object.assign({},out.meta||{},localMeta);
  out.population=reportPopulationForMonth(key,src,own);
  if(out.population.value===null)delete out.meta.catchment;
  else out.meta.catchment=out.population.value;
  out._sourceOrigin=src===reportVaultSource[key]?'cloud':'protected';
  out.notes=own.notes||out.notes||'';
  // Age splits and positivity are parallel HMIS dimensions; preserve the source
  // warning in the immutable snapshot but do not flag it as an error.
  const flags=(out.sourceReview||[]).filter(x=>x.kind!=='malaria-negative-meaning');
  // Compare the device copy against the source without changing either one. A
  // device month containing only zeros is not a useful substitute for the workbook:
  // show the source copy in the report view, while keeping every saved zero intact.
  const rowHasValues=row=>Object.values(row||{}).some(v=>v!=null&&v!==''&&Number.isFinite(+v));
  const rowHasNonZero=row=>Object.values(row||{}).some(v=>v!=null&&v!==''&&Number.isFinite(+v)&&Number(v)!==0);
  const mapHasValues=map=>Object.values(map||{}).some(rowHasValues);
  const mapHasNonZeroValues=map=>Object.values(map||{}).some(rowHasNonZero);
  const localHasValues=mapHasValues(local&&local.values)||mapHasValues(local&&local.blood);
  const localHasNonZeroValues=mapHasNonZeroValues(local&&local.values)||mapHasNonZeroValues(local&&local.blood);
  let deviceConflictCount=0;
  const merge=(kind,base,over)=>{
    base=base||{};
    Object.keys(over||{}).forEach(id=>{
      const before=base[id]||{}, incoming=over[id]||{};
      Object.keys(incoming).forEach(field=>{
        if(incoming[field]!=null&&before[field]!=null&&Number(incoming[field])!==Number(before[field])){
          deviceConflictCount++;
          flags.push({kind:'device-conflict',lineId:kind==='examination'?id:null, label:kind==='blood'?'Blood group '+id:id,
            field,sourceValue:before[field],deviceValue:incoming[field]});
        }
      });
      base[id]=Object.assign({},before,incoming);
    });
    return base;
  };
  const mergedValues=merge('examination',out.values,own.values);
  const mergedBlood=merge('blood',out.blood,own.blood);
  const sourceViewGroups=[];
  const sourceHasValues=mapHasValues(src.values)||mapHasValues(src.blood);
  const useWorkbookView=!localHasNonZeroValues&&sourceHasValues;
  if(useWorkbookView){
    out.values=JSON.parse(JSON.stringify(src.values||{}));
    out.blood=JSON.parse(JSON.stringify(src.blood||{}));
    if(mapHasValues(src.values))sourceViewGroups.push('examination figures');
    if(mapHasValues(src.blood))sourceViewGroups.push('blood supply figures');
    out._sourceView='workbook-copy';
    out._sourceViewLocalState=localHasValues?'zero-only':'blank';
    out._sourceViewGroups=sourceViewGroups;
  }else{
    out.values=mergedValues; out.blood=mergedBlood;
  }
  if(deviceConflictCount)out._deviceConflictCount=deviceConflictCount;
  const reviewed=own.reviewedSource||{};
  out.sourceReview=flags.concat((own.sourceReview||[]).filter(x=>x.kind!=='malaria-negative-meaning')).map(x=>{
    const v=Object.assign({},x); if(reviewed[reportReviewKey(x)]) v.reviewedAt=reviewed[reportReviewKey(x)]; return v;
  });
  return out;
};
S.reportPopulation=function(key){
  const month=S.reportMonth(key),stored=sourcePopulationRecord(month.population,key);
  if(stored){
    if(stored.value===null&&month.meta&&month.meta.populationManuallyEntered===true){
      const manual=legacyPopulationValue(month.meta.catchment);
      if(manual!==null)return {value:manual,sourceCell:null,tab:'Manual entry',status:'stated'};
    }
    return stored;
  }
  if(month.population&&month.population.status==='stated'&&month.population.tab==='Manual entry'
      &&month.population.sourceCell===null&&sourceCount(month.population.value))return JSON.parse(JSON.stringify(month.population));
  if(month.meta&&month.meta.populationManuallyEntered===true){
    const manual=legacyPopulationValue(month.meta.catchment);
    if(manual!==null)return {value:manual,sourceCell:null,tab:'Manual entry',status:'stated'};
  }
  const legacy=legacyPopulationValue(month.meta&&month.meta.catchment);
  return legacy===null?{value:null,sourceCell:null,tab:null,status:'missing'}
    :{value:legacy,sourceCell:null,tab:null,status:'stated'};
};
S.reportPopulationSet=function(key,value){
  if(!sourceMonthKey.test(String(key||'')))return false;
  const clearing=value===''||value===null||value===undefined,number=clearing?null:Number(value);
  if(!clearing&&!sourceCount(number))return false;
  const local=((S.db().reporting||{}).months||{})[key],manualAlready=!!(local&&reportManualPopulationRecord(local));
  if(S.hasReportSourceMonth(key)&&S.reportPopulation(key).value!==null&&!manualAlready)return false;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const record=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    record.meta=record.meta||{};
    if(clearing){delete record.meta.catchment;delete record.meta.populationManuallyEntered;}
    else{record.meta.catchment=number;record.meta.populationManuallyEntered=true;}
    record.touchedAt=U.nowISO();
  },{action:'report.population.manual',entity:'reporting',entityId:key,detail:'Manually recorded catchment population for '+key});
  return true;
};
S.reportEnsure=function(key){
  const db=S.db();
  db.reporting=db.reporting||{lines:[],months:{}};
  if(!db.reporting.months[key]) db.reporting.months[key]=reportBlank(key);
  return db.reporting.months[key];
};
S.reportSet=function(key,lineId,field,value){
  if(S.hasReportSourceMonth(key)) return false; // Source edits need a private, conflict-safe sync path.
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const m=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    m.values=m.values||{};
    const v=m.values[lineId]||(m.values[lineId]={});
    /* Clearing a cell returns it to blank — the form does not write 0 where nobody
       wrote anything. A typed 0 is kept, and stays a 0. */
    if(value===''||value==null){
      if(reportSource[key] && reportSource[key].values && reportSource[key].values[lineId] && reportSource[key].values[lineId][field]!=null) v[field]=null;
      else delete v[field];
      if(!Object.keys(v).length) delete m.values[lineId];
    } else {
      v[field]=Math.max(0,Math.round(+value||0));
    }
    m.touchedAt=U.nowISO();
  },{action:'report.edit',entity:'reporting',entityId:key,detail:'Monthly report '+key+' · '+lineId+' '+field});
  return true;
};
S.reportMeta=function(key,field,value){
  if(S.hasReportSourceMonth(key)) return false;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const m=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    m.meta=m.meta||{}; m.meta[field]=value;
  },{action:'report.meta',entity:'reporting',entityId:key,detail:'Report identification · '+field});
};
S.reportBlood=function(key,group,field,value){
  if(S.hasReportSourceMonth(key)) return false;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const m=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    m.blood=m.blood||{};
    const g=m.blood[group]||(m.blood[group]={});
    if(value===''||value==null){ if(reportSource[key]&&reportSource[key].blood&&reportSource[key].blood[group]&&reportSource[key].blood[group][field]!=null) g[field]=null; else delete g[field]; if(!Object.keys(g).length) delete m.blood[group]; }
    else g[field]=Math.max(0,Math.round(+value||0));
  },{action:'report.blood',entity:'reporting',entityId:key,detail:'Blood supply '+group+' '+field});
};
S.reportAddLine=function(def){
  const d=def||{};
  const label=String(d.label||'').trim(); if(!label) return false;
  const id='c:'+label.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+Date.now().toString(36).slice(-4);
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    db.reporting.lines.push({id,no:d.no||'',label,section:d.section||'other',
      mode:d.mode||'pn',indent:d.indent==null?1:d.indent,custom:true,test:d.test||null});
  },{action:'report.line',entity:'reporting',entityId:id,detail:'Examination added to the monthly report · '+label});
  return id;
};
S.reportRemoveLine=function(id){
  const r=S.db().reporting||{};
  // A definition is needed to display its historical figures. Never remove it
  // while any month holds a value (including an explicitly recorded zero).
  if(Object.values(r.months||{}).some(m=>m&&m.values&&Object.prototype.hasOwnProperty.call(m.values,id))) return false;
  if(!(r.lines||[]).some(line=>line.id===id)) return false;
  if(LS.auth && LS.auth.user && !LS.auth.can('edit')) return false;
  S.commit(db=>{ db.reporting.lines=(db.reporting.lines||[]).filter(x=>x.id!==id); },
    {action:'report.line.delete',entity:'reporting',entityId:id,detail:'Unused line removed from the monthly report'});
  return true;
};
/* ——— Renaming an examination ————————————————————————————
   The name on the menu is written into every sample that carries it, so a typo
   lives in the register for ever unless it can be corrected once, everywhere. This
   changes the name (and the code, if one is given), then follows it through the
   records that quote it: the samples already registered, the target turnaround that
   was typed for the old name, and the figures already on the monthly return. The
   identifiers that were issued — RDH sample numbers, manifest numbers — are never
   rewritten: an ID is a label that was printed and sent, not a description. */
S.renameTest=function(id, patch){
  const d=patch||{};
  const db=S.db();
  const t=(db.catalog.tests||[]).find(x=>x.id===id);
  if(!t) return {ok:false, reason:'That examination is no longer on the menu.'};
  const name=String(d.name==null?t.name:d.name).trim();
  if(!name) return {ok:false, reason:'An examination needs a name.'};
  const code=(d.code==null?t.code:String(d.code)).trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6);
  const cat=(d.cat==null?(t.cat||'General'):String(d.cat)).trim()||'General';
  if(name===t.name && code===t.code && cat===(t.cat||'General')) return {ok:false, reason:'Nothing was changed.'};
  if((db.catalog.tests||[]).some(x=>x.id!==id && !x.deleted &&
      String(x.name||'').trim().toLowerCase()===name.toLowerCase()))
    return {ok:false, reason:'Another examination on the menu is already called “'+name+'”.'};
  const old=t.name;
  const slug=n=>'auto:'+String(n||'').toLowerCase().replace(/[^a-z0-9]+/g,'-');
  let samples=0, months=0;
  S.commit(x=>{
    const tt=(x.catalog.tests||[]).find(y=>y.id===id); if(!tt) return;
    tt.name=name; tt.code=code; tt.cat=cat;
    const newCode=String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,3)||'GEN';
    (x.samples||[]).forEach(s=>{
      if(!s) return;
      let hit=false;
      if(s.test===old){ s.test=name; hit=true; }
      if(Array.isArray(s.tests)){
        if(s.tests.indexOf(old)>=0){ s.tests=s.tests.map(v=>v===old?name:v); hit=true; }
      } else if(typeof s.tests==='string' && s.tests){
        const parts=s.tests.split(' · ');
        if(parts.indexOf(old)>=0){ s.tests=parts.map(v=>v===old?name:v).join(' · '); hit=true; }
      }
      /* the code printed beside the sample follows the code on the menu, unless a
         person typed one on that sample by hand */
      if(hit){ samples++; if(!s.testCodeManual) s.testCode=newCode; }
    });
    const tat=x.settings&&x.settings.tat;
    if(tat && tat[old]!=null && tat[name]==null){ tat[name]=tat[old]; delete tat[old]; }
    /* the monthly return: figures typed against the old name move to the new one,
       and the form line that was counting the old name counts the new one */
    x.reporting=x.reporting||{lines:[],months:{}};
    x.reporting.renames=x.reporting.renames||{};
    const from=slug(old), to=slug(name);
    Object.keys(x.reporting.months||{}).forEach(k=>{
      const vals=x.reporting.months[k]&&x.reporting.months[k].values;
      if(!vals||!vals[from]) return;
      const v=vals[to]||{};
      Object.keys(vals[from]).forEach(f=>{ if(v[f]==null) v[f]=vals[from][f]; });
      vals[to]=v; delete vals[from]; months++;
    });
    (x.reporting.lines||[]).forEach(l=>{
      if(l.test===old){ l.test=name; if(l.label===old) l.label=name; }
    });
    if(old!==name) x.reporting.renames[old]=name;
  },{action:'settings.test.rename',entity:'catalog',entityId:id,
     detail:old+' → '+name+(code?' ('+code+')':'')+' · '+samples+' sample'+(samples===1?'':'s')});
  try{ S.reapplyTAT(); }catch(e){}
  return {ok:true, old, name, code, cat, samples, months};
};

/* One row, read back: what was typed, and the total that follows from it. */
S.reportRow=function(m,line){
  const v=((m&&m.values)||{})[line.id]||{};
  const n=x=>Math.max(0,Math.round(+x||0));
  const r={id:line.id,pos:n(v.pos),neg:n(v.neg),a0:n(v.a0),a1:n(v.a1),a2:n(v.a2),total:n(v.total)};
  /* Which of those the sheet actually carries. A blank cell and a cell holding 0 are
     two different things on the paper form — one says nothing, the other says something
     and it is nothing — so the form printed here must not turn either into the other. */
  r.present={pos:v.pos!=null,neg:v.neg!=null,a0:v.a0!=null,a1:v.a1!=null,a2:v.a2!=null,total:v.total!=null};
  r.any=r.present.pos||r.present.neg||r.present.a0||r.present.a1||r.present.a2||r.present.total;
  if(line.mode==='pn'){ r.total=r.pos+r.neg; r.qual=true; }
  else if(line.mode==='pn2'){ r.total=r.pos+r.neg; r.qual=true; r.ages=r.a0+r.a1; }
  else if(line.mode==='posage3'){ const ages=r.a0+r.a1+r.a2; r.total=r.pos||ages; r.qual=r.pos>0; }
  else if(line.mode==='quant'){ r.qual=false; }
  else { r.total=0; r.band=true; }
  return r;
};
/* Blood-bank figures are measurements from the source return, not assumed zeros.
   A group balance exists only when all five movement fields were recorded. */
const reportBloodCellBlank=value=>value==null||value===''||(typeof value==='string'&&!value.trim());
S.reportBloodReading=function(key){
  const raw=S.reportMonth(key).blood||{};
  const value=(group,field)=>{
    const source=(raw[group]||{})[field];
    if(reportBloodCellBlank(source)||typeof source==='boolean'||typeof source==='object')return null;
    const number=Number(source);
    return Number.isSafeInteger(number)&&number>=0?number:null;
  };
  const groups=REPORT_GROUPS.map(group=>{
    const row={group};
    REPORT_BLOOD_FIELDS.forEach(field=>{row[field[0]]=value(group,field[0]);});
    row.any=REPORT_BLOOD_FIELDS.some(field=>row[field[0]]!==null);
    row.rawEnd=['open','recv','used','expired','returned'].every(field=>row[field]!==null)
      ?row.open+row.recv-row.used-row.expired-row.returned:null;
    row.end=row.rawEnd===null?null:Math.max(0,row.rawEnd);
    row.shortfall=row.rawEnd!==null&&row.rawEnd<0?-row.rawEnd:0;
    return row;
  });
  const metrics={};
  REPORT_BLOOD_FIELDS.forEach(field=>{
    const known=groups.filter(row=>row[field[0]]!==null);
    metrics[field[0]]={value:known.length?U.sum(known,row=>row[field[0]]):null,
      known:known.length,complete:known.length===REPORT_GROUPS.length};
  });
  const closing=groups.filter(row=>row.end!==null);
  metrics.end={value:closing.length?U.sum(closing,row=>row.end):null,
    known:closing.length,complete:closing.length===REPORT_GROUPS.length};
  const cells=groups.reduce((total,row)=>total+REPORT_BLOOD_FIELDS.filter(field=>row[field[0]]!==null).length,0);
  const total=REPORT_GROUPS.length*REPORT_BLOOD_FIELDS.length;
  return {key,groups,metrics,hasAny:cells>0,
    coverage:{cells,total,groupsWithAny:groups.filter(row=>row.any).length,
      completeGroups:groups.filter(row=>REPORT_BLOOD_FIELDS.every(field=>row[field[0]]!==null)).length,
      percent:total?Math.round(cells/total*100):0}};
};
/* The previous month's calculated closing stock is the current month's expected
   opening stock. Keep this as a read-only reconciliation: never overwrite either
   recorded figure, and do not treat a shortfall-clamped zero as a verified balance. */
S.reportBloodCarryForward=function(key){
  const match=String(key||'').match(/^(\d{4})-(\d{2})$/);
  if(!match||+match[2]<1||+match[2]>12)return {key,previousKey:null,previousRecorded:false,groups:[]};
  const date=new Date(Date.UTC(+match[1],+match[2]-2,1));
  const previousKey=date.getUTCFullYear()+'-'+String(date.getUTCMonth()+1).padStart(2,'0');
  const previousRecorded=S.reportMonths().indexOf(previousKey)>=0;
  const prior=S.reportBloodReading(previousKey),current=S.reportBloodReading(key),rawCurrent=S.reportMonth(key).blood||{};
  const groups=REPORT_GROUPS.map(group=>{
    const before=prior.groups.find(row=>row.group===group),now=current.groups.find(row=>row.group===group);
    const expected=before&&before.end!==null&&!before.shortfall?before.end:null;
    const opening=now?now.open:null,rawOpening=((rawCurrent[group]||{}).open),openingBlank=reportBloodCellBlank(rawOpening);
    const openingInvalid=!openingBlank&&opening===null;
    let status;
    if(!previousRecorded)status='no-previous-return';
    else if(before&&before.shortfall)status='prior-shortfall';
    else if(!before||before.end===null)status='prior-closing-missing';
    else if(openingBlank)status='opening-missing';
    else if(openingInvalid)status='opening-invalid';
    else status=opening===expected?'matches':'mismatch';
    return {group,previousKey,previousClosing:before?before.end:null,previousShortfall:before?before.shortfall:0,
      expectedOpening:expected,opening,openingBlank,openingInvalid,variance:expected!==null&&opening!==null?opening-expected:null,status};
  });
  const count=status=>groups.filter(row=>row.status===status).length;
  return {key,previousKey,previousRecorded,groups,summary:{matches:count('matches'),mismatches:count('mismatch'),
    openingsMissing:count('opening-missing'),invalidOpenings:count('opening-invalid'),priorClosingsMissing:count('prior-closing-missing'),
    priorShortfalls:count('prior-shortfall'),noPreviousReturn:count('no-previous-return')}};
};
/* Explicitly carry forward only known, non-shortfall closing balances into blank
   opening fields. Recorded openings are never replaced; unknown balances stay blank. */
S.reportBloodCarryForwardApply=function(key){
  if(S.hasReportSourceMonth&&S.hasReportSourceMonth(key))return {ok:false,reason:'read-only',groups:[]};
  const check=S.reportBloodCarryForward(key);
  const eligible=(check.groups||[]).filter(row=>row.status==='opening-missing'&&row.expectedOpening!==null);
  if(!eligible.length)return {ok:false,reason:'none',previousKey:check.previousKey,groups:[]};
  const applied=[];
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const month=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    month.blood=month.blood||{};
    eligible.forEach(row=>{
      const group=month.blood[row.group]||(month.blood[row.group]={});
      if(reportBloodCellBlank(group.open)){group.open=row.expectedOpening;applied.push(row.group);}
    });
  },{action:'report.blood.carry-forward',entity:'reporting',entityId:key,
    detail:'Opening stock carried from '+check.previousKey+' calculated closing · '+applied.join(', ')});
  return applied.length?{ok:true,previousKey:check.previousKey,groups:applied}:{ok:false,reason:'none',previousKey:check.previousKey,groups:[]};
};
/* The whole month, grouped the way the form prints it, with the figures the charts
   and the export both read. */
S.reportSummary=function(key){
  const m=S.reportMonth(key);
  const lines=S.reportLines();
  const sections=REPORT_SECTIONS.map(sec=>{
    const rows=lines.filter(l=>l.section===sec.key).map(l=>{
      const row=S.reportRow(m,l);
      return Object.assign({line:l,review:((m.sourceReview||[]).filter(x=>x.lineId===l.id&&!x.reviewedAt))},row);
    });
    const counted=rows.filter(r=>!r.band && !r.line.breakdown);
    return {key:sec.key,no:sec.no,title:sec.title,rows,
      total:U.sum(counted,r=>r.total), positives:U.sum(counted,r=>r.pos), negatives:U.sum(counted,r=>r.neg),
      tests:counted.length};
  });
  const flat=[].concat.apply([],sections.map(s=>s.rows.filter(r=>!r.band)));
  const counted=flat.filter(r=>!r.line.breakdown);
  const qual=counted.filter(r=>r.line.mode!=='quant');
  const routine=counted.filter(r=>r.line.section!=='outbreak');
  const bloodReading=S.reportBloodReading(key),blood={};
  bloodReading.groups.forEach(row=>{
    blood[row.group]={open:row.open,req:row.req,recv:row.recv,used:row.used,
      expired:row.expired,returned:row.returned,end:row.end,shortfall:row.shortfall};
  });
  const bloodTotals={};
  Object.keys(bloodReading.metrics).forEach(field=>{
    const metric=bloodReading.metrics[field];
    bloodTotals[field]=metric.complete?metric.value:null;
  });
  const outbreak=counted.filter(r=>r.line.section==='outbreak');
  return {key,meta:m.meta||{},population:S.reportPopulation(key),notes:m.notes||'',sections,
    lines:flat,
    totals:{tests:U.sum(routine,r=>r.total), positives:U.sum(routine,r=>r.pos), negatives:U.sum(routine,r=>r.neg),
      qualTests:U.sum(qual,r=>r.total), qualPositives:U.sum(qual,r=>r.pos),
      outbreakTests:U.sum(outbreak,r=>r.total), outbreakPositives:U.sum(outbreak,r=>r.pos),
      samples:(m.values&&m.values.s1&&m.values.s1.total)||0,
      examinations:flat.length, entered:flat.filter(r=>r.total>0).length},
    blood, bloodTotals, bloodMetrics:bloodReading.metrics, bloodCoverage:bloodReading.coverage};
};
/* The rankings the analysis is built on. One list, three readings: most requested,
   least requested, and — among the examinations whose result is qualitative — the
   ones that came back positive most often. */
S.reportRankings=function(summary){
  const base={};
  (summary.lines||[]).forEach(r=>{
    if(r.line.breakdown||r.band) return;
    if(base[r.line.section]==null && r.total>0) base[r.line.section]=r.total;
  });
  const rows=(summary.lines||[]).filter(r=>!r.band && (r.total>0||r.pos>0)).map(r=>{
    const denom=r.line.breakdown?(base[r.line.section]||0):r.total;
    return {id:r.id,label:r.line.label,section:r.line.section,
      breakdown:!!r.line.breakdown, total:r.line.breakdown?denom:r.total, figure:r.total, pos:r.pos, neg:r.neg,
      rate:(r.line.mode==='quant'||!denom)?null:Math.round(r.pos/denom*1000)/10};
  });
  const byTotal=rows.slice().sort((a,b)=>b.figure-a.figure||b.total-a.total);
  const byLeast=rows.slice().sort((a,b)=>a.figure-b.figure||a.total-b.total);
  const qualitative=rows.filter(r=>r.rate!=null && r.pos>0).sort((a,b)=>b.pos-a.pos);
  return {requested:byTotal, least:byLeast, positives:qualitative, all:rows};
};
/* ——— Reading the returns as a series ————————————————————————————
   One month is a return; many months are a history. Everything here is computed
   from the month documents that are actually on file — nothing interpolated, and a
   month that was never entered is simply absent rather than a zero. */
S.reportSeries=function(){
  return S.reportMonths().slice().sort().map(k=>{
    const sm=S.reportSummary(k),blood=S.reportBloodReading(k),sections={};
    sm.sections.forEach(x=>{ sections[x.key]=x.total; });
    return {key:k, year:+k.slice(0,4), month:+k.slice(5,7),
      label:(U.M3&&U.M3[+k.slice(5,7)-1]||'')+' '+k.slice(2,4),
      tests:sm.totals.tests, positives:sm.totals.qualPositives, negatives:sm.totals.negatives,
      qualTests:sm.totals.qualTests, samples:sm.totals.samples,
      /* Trends use complete eight-group totals only. Partial measurements remain
         available as labelled subtotals on the monthly report and ledger. */
      bloodRecv:blood.metrics.recv.complete?blood.metrics.recv.value:null,
      bloodUsed:blood.metrics.used.complete?blood.metrics.used.value:null,
      bloodEnd:blood.metrics.end.complete?blood.metrics.end.value:null,
      bloodKnown:blood.hasAny,bloodCoverage:blood.coverage,sections,summary:sm};
  });
};
/* One examination, month by month — the trend of full blood counts, amylase or
   anything else, from the returns on file. */
S.reportTestSeries=function(lineId){
  const line=S.reportLines().find(x=>x.id===lineId);
  return S.reportMonths().slice().sort().map(key=>{
    const row=line?S.reportRow(S.reportMonth(key),line):null;
    let total=null;
    if(row){
      const p=row.present||{};
      if(line.mode==='quant'&&p.total) total=row.total;
      else if(line.mode==='posage3'&&p.pos) total=row.total;
      else if(line.breakdown&&p.pos) total=row.total;
      else if((line.mode==='pn'||line.mode==='pn2')&&p.pos&&p.neg) total=row.total;
    }
    return {key,label:(U.M3&&U.M3[+key.slice(5,7)-1]||'')+' '+key.slice(2,4),total,pos:row&&row.present.pos?row.pos:null};
  });
};

/* A blood group is a row in each month. Preserve missing fields as gaps, not zero. */
S.reportBloodGroupSeries=function(group){
  if(REPORT_GROUPS.indexOf(group)<0) return [];
  return S.reportMonths().slice().sort().map(key=>{
    const source=S.reportBloodReading(key).groups.find(row=>row.group===group)||{group};
    const row={key,label:(U.M3&&U.M3[+key.slice(5,7)-1]||'')+' '+key.slice(2,4)};
    REPORT_BLOOD_FIELDS.forEach(field=>{row[field[0]]=source[field[0]];});
    return row;
  });
};
/* Year comparisons use the same calendar month, and never fill absent months with 0. */
S.reportTestYearSeries=function(lineId,year){
  const byKey={}; S.reportTestSeries(lineId).forEach(x=>{byKey[x.key]=x;});
  return Array.from({length:12},(_,i)=>{
    const key=String(year)+'-'+String(i+1).padStart(2,'0'), row=byKey[key];
    return {key,label:(U.M3&&U.M3[i])||String(i+1),total:row?row.total:null,pos:row?row.pos:null};
  });
};
/* Everything that moved between two months, biggest change first. A test that
   appears or disappears shows as its whole figure, which is what a new examination
   looks like in the first month it is used. */
S.reportMovers=function(fromKey, toKey){
  const a=S.reportSummary(fromKey), b=S.reportSummary(toKey);
  const index=sm=>{ const o={}; (sm.lines||[]).forEach(r=>{ if(r.band||r.line.breakdown) return; o[r.id]=r; }); return o; };
  const A=index(a), B=index(b), ids=U.uniq(Object.keys(A).concat(Object.keys(B)));
  return ids.map(id=>{
    const x=A[id]||{total:0,pos:0,line:(B[id]||{}).line}, y=B[id]||{total:0,pos:0,line:(A[id]||{}).line};
    return {id, label:((y.line&&y.line.label)||''),
      from:x.total||0, to:y.total||0, change:(y.total||0)-(x.total||0),
      fromPos:x.pos||0, toPos:y.pos||0};
  }).filter(r=>r.change!==0).sort((p,q)=>Math.abs(q.change)-Math.abs(p.change));
};
/* A month against the month before it and against the same month a year earlier.
   The two comparisons answer different questions and both are kept: “are we busier
   than last month” and “are we busier than this time last year”. */
S.reportCompare=function(key){
  const all=S.reportSeries();
  const at=k=>all.find(m=>m.key===k)||null;
  const idx=all.findIndex(m=>m.key===key);
  const y=+String(key).slice(0,4), m=String(key).slice(5,7);
  /* “last month” is the month before this one on the calendar. If that month was never
     entered the comparison is absent — the month before it is a different question. */
  const back=new Date(Date.UTC(y,+m-2,1));
  const prevKey=back.getUTCFullYear()+'-'+String(back.getUTCMonth()+1).padStart(2,'0');
  const prev=at(prevKey);
  const lastYear=at((y-1)+'-'+m);
  const pct=(now,then)=>then?(Math.round((now-then)/then*1000)/10):null;
  const now=at(key);
  return {now,prev,lastYear,
    vsPrev:prev?{tests:pct(now.tests,prev.tests),positives:pct(now.positives,prev.positives),delta:now.tests-prev.tests}:null,
    vsYear:lastYear?{tests:pct(now.tests,lastYear.tests),positives:pct(now.positives,lastYear.positives),delta:now.tests-lastYear.tests}:null};
};
/* By calendar year and by financial year (July–June), from the returns on file. */
S.reportRollup=function(){
  const all=S.reportSeries();
  const group=(fn)=>{
    const g={};
    all.forEach(m=>{ const k=fn(m); (g[k]=g[k]||[]).push(m); });
    return Object.keys(g).sort().map(k=>{
      const list=g[k];
      const tests=U.sum(list,x=>x.tests), pos=U.sum(list,x=>x.positives);
      const qual=U.sum(list,x=>x.qualTests);
      const bloodMetric=field=>{
        const known=list.map(row=>row[field]).filter(value=>value!==null&&value!==undefined);
        return {value:known.length?U.sum(known):null,known:known.length,months:list.length,complete:known.length===list.length};
      };
      const bloodRecv=bloodMetric('bloodRecv'),bloodUsed=bloodMetric('bloodUsed');
      return {key:k, months:list.length, tests, positives:pos,
        avg:list.length?Math.round(tests/list.length):0,
        positivity:qual?Math.round(pos/qual*1000)/10:0,
        bloodRecv:bloodRecv.value, bloodUsed:bloodUsed.value,bloodMetrics:{recv:bloodRecv,used:bloodUsed},
        from:list[0].key, to:list[list.length-1].key, list};
    });
  };
  const fyOf=k=>{ const y=+String(k).slice(0,4), m=+String(k).slice(5,7); return m>=7?(y+'/'+(y+1)):((y-1)+'/'+y); };
  return {years:group(m=>String(m.year)), fy:group(m=>fyOf(m.key))};
};
/* The change from one month to the month before it, for every month on file — the
   shape of the year, not just one step of it. A month with no predecessor has no
   change, which is why the first entry carries null rather than a zero. */
S.reportDeltaSeries=function(){
  const all=S.reportSeries();
  const pct=(now,then)=>(then==null||then===0)?null:Math.round((now-then)/then*1000)/10;
  return all.map((m,i)=>{
    const prev=(function(){
      const back=new Date(Date.UTC(m.year,m.month-2,1));
      const k=back.getUTCFullYear()+'-'+String(back.getUTCMonth()+1).padStart(2,'0');
      return all.find(x=>x.key===k)||null;
    })();
    return {key:m.key,label:m.label,tests:m.tests,prevKey:prev?prev.key:null,prev:prev?prev.tests:null,
      change:prev?m.tests-prev.tests:null,pct:pct(m.tests,prev?prev.tests:null),
      positives:m.positives,positivesChange:prev?m.positives-prev.positives:null,
      positivity:prev&&prev.qualTests?Math.round((m.positives/m.qualTests-prev.positives/prev.qualTests)*1000)/10:null};
  });
};
/* The same calendar month across every year on file — October 2024, October 2025,
   October 2026 — which is the year-over-year question asked of one month. */
S.reportAcrossYears=function(key){
  const m=+String(key).slice(5,7);
  return S.reportSeries().filter(x=>x.month===m);
};
/* Bulk load of one month — used by the import screen and by anything else that has
   a month of figures in hand. */
S.reportImportConflicts=function(key,values,extra){
  const hasLocal=((S.db().reporting||{}).months||{})[key];
  if(!hasLocal&&!S.hasReportSourceMonth(key)) return [];
  const existing=S.reportMonth(key);
  const vals=(values&&values.values)?values.values:(values||{}), ex=extra||{};
  const conflicts=[];
  const compare=(kind,source,target,fields)=>Object.keys(source||{}).forEach(id=>{
    const prior=(target||{})[id]||{}, incoming=source[id]||{};
    fields.forEach(f=>{
      if(incoming[f]==null||incoming[f]===''||!isFinite(+incoming[f])) return;
      if(prior[f]!=null&&prior[f]!==''&&Number(prior[f])!==Math.max(0,Math.round(+incoming[f])))
        conflicts.push({kind,id,field:f,existing:prior[f],incoming:incoming[f]});
    });
  });
  compare('examination',vals,existing.values,['pos','neg','a0','a1','a2','total']);
  compare('blood',ex.blood||{},existing.blood,REPORT_BLOOD_FIELDS.map(f=>f[0]));
  if(ex.population&&sourcePopulation(ex.population,key)){
    const prior=S.reportPopulation(key),incoming=ex.population;
    if(prior.value!==incoming.value&&(prior.value!==null||incoming.value!==null))
      conflicts.push({kind:'population',existing:prior.value,incoming:incoming.value});
  }
  return conflicts;
};
S.reportImportMonth=function(key, values, extra){
  if(S.hasReportSourceMonth(key)) return false;
  if(!sourceMonthKey.test(String(key))) return false;
  const vals=(values&&values.values)?values.values:(values||{});
  const ex=extra||{};
  if(ex.population!==undefined&&!sourcePopulation(ex.population,key))return false;
  if(S.reportImportConflicts(key,vals,ex).length) return false;
  if(LS.auth && LS.auth.user && !LS.auth.can('edit')) return false;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const m=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    m.meta=Object.assign({},m.meta||{},ex.meta||{});
    if(Array.isArray(ex.unclearRows))m.unclearRows=JSON.parse(JSON.stringify(ex.unclearRows));
    if(ex.population){
      m.population=JSON.parse(JSON.stringify(ex.population));
      if(ex.population.value===null)delete m.meta.catchment;
      else m.meta.catchment=ex.population.value;
    }
    m.values=m.values||{};
    /* section VIII — the blood bank travels with the month, group by group */
    if(ex.blood&&Object.keys(ex.blood).length){
      m.blood=m.blood||{};
      Object.keys(ex.blood).forEach(g=>{
        if(REPORT_GROUPS.indexOf(g)<0) return;
        const gv=ex.blood[g]||{}, clean={};
        REPORT_BLOOD_FIELDS.forEach(f=>{ if(gv[f[0]]!=null&&gv[f[0]]!==''&&isFinite(+gv[f[0]])) clean[f[0]]=Math.max(0,Math.round(+gv[f[0]])); });
        if(Object.keys(clean).length) m.blood[g]=Object.assign({},m.blood[g]||{},clean);
      });
    }
    Object.keys(vals).forEach(id=>{
      const v=vals[id]||{};
      const clean={};
      /* 0 is a figure the laboratory wrote down; a missing field is not */
      ['pos','neg','a0','a1','a2','total'].forEach(f=>{ if(v[f]!=null&&v[f]!==''&&isFinite(+v[f])) clean[f]=Math.max(0,Math.round(+v[f])); });
      if(Object.keys(clean).length) m.values[id]=Object.assign({},m.values[id]||{},clean);
    });
    if(Array.isArray(ex.sourceReview)&&ex.sourceReview.length){
      m.sourceReview=m.sourceReview||[];
      const existing=new Set(m.sourceReview.map(x=>JSON.stringify([x.kind,x.label,x.sourceRow,x.pos,x.neg,x.sourceTotal,x.under5,x.over5])));
      ex.sourceReview.forEach(x=>{const k=JSON.stringify([x.kind,x.label,x.sourceRow,x.pos,x.neg,x.sourceTotal,x.under5,x.over5]);if(!existing.has(k)){m.sourceReview.push(JSON.parse(JSON.stringify(x)));existing.add(k);}});
    }
    m.touchedAt=U.nowISO();
  },{action:'report.import',entity:'reporting',entityId:key,
     detail:'Monthly return loaded for '+key+' · '+Object.keys(vals).length+' examinations'
       +(ex.blood&&Object.keys(ex.blood).length?' · '+Object.keys(ex.blood).length+' blood groups':'')});
  return true;
};
S.reportMarkReviewed=function(key,index){
  if(S.hasReportSourceMonth(key)) return false;
  const item=(S.reportMonth(key).sourceReview||[])[index];
  if(!item||item.reviewedAt) return false;
  if(LS.auth&&LS.auth.user&&!LS.auth.can('edit')) return false;
  const fingerprint=reportReviewKey(item);
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const month=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    month.reviewedSource=month.reviewedSource||{}; month.reviewedSource[fingerprint]=U.nowISO();
    if(!S.hasReportSourceMonth(key)&&month.sourceReview&&month.sourceReview[index]) month.sourceReview[index].reviewedAt=U.nowISO();
  },{action:'report.source.review',entity:'reporting',entityId:key,detail:'Source discrepancy reviewed; original figures retained'});
  return true;
};

/* A wording the reader has already matched by hand is remembered, so the same row in
   next month’s sheet is placed without asking again. */
const reportNorm=x=>String(x==null?'':x).toLowerCase().replace(/[^a-z0-9]+/g,'');
S.reportAliases=function(){ const r=S.db().reporting||{}; return r.aliases||{}; };
/* Rows that carried figures but matched no line are kept, not dropped: they are the
   one place a month can be short, and the mapping screen works from this list. */
S.reportUnmatched=function(key){ const r=S.db().reporting||{}; return (((reportSource[key]||{}).unmatched)||[]).concat(((r.unmatched||{})[key])||[]); };
S.reportStashUnmatched=function(key,rows){
  const incoming=Array.isArray(rows)?rows:[];
  if(!incoming.length) return;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    db.reporting.unmatched=db.reporting.unmatched||{};
    const list=db.reporting.unmatched[key]||[];
    const seen=new Set(list.map(r=>JSON.stringify(r)));
    incoming.forEach(r=>{const k=JSON.stringify(r);if(!seen.has(k)){list.push(r);seen.add(k);}});
    db.reporting.unmatched[key]=list;
  },{action:'report.unmatched',entity:'reporting',entityId:key,
     detail:incoming.length+' source rows need review'});
};
/* Place rows by hand: the figures go into the month, and the wording is remembered as
   an alias of that line for every month that follows. */
S.reportPlaceRows=function(key,places){
  if(S.hasReportSourceMonth(key)) return 0;
  const list=(places||[]).filter(p=>p&&p.lineId&&p.label);
  if(!list.length) return 0;
  const lines=S.reportLines(), prepared=[], targets={};
  for(const p of list){
    const line=lines.find(l=>l.id===p.lineId); if(!line||line.mode==='band') return 0;
    const nums=(p.nums||[]).map(n=>n==null||n===''||!isFinite(+n)?null:Math.max(0,Math.round(+n)));
    const v={};
    if(line.mode==='quant') v.total=nums.filter(n=>n!=null).slice(-1)[0];
    else if(line.mode==='posage3'){ v.pos=nums[0]; v.a0=nums[1]; v.a1=nums[2]; v.a2=nums[3]; }
    else if(line.mode==='pn2'){ v.pos=nums[0]; v.neg=nums[1]; v.a0=nums[2]; v.a1=nums[3]; }
    else { v.pos=nums[0]; v.neg=nums[1]; }
    const clean={}; Object.keys(v).forEach(f=>{if(v[f]!=null&&v[f]!=='') clean[f]=v[f];});
    if(!Object.keys(clean).length||targets[p.lineId]) return 0;
    targets[p.lineId]=clean; prepared.push({p,clean});
  }
  if(S.reportImportConflicts(key,targets,{}).length) return 0;
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    const m=db.reporting.months[key]||(db.reporting.months[key]=reportBlank(key));
    m.values=m.values||{};
    prepared.forEach(({p,clean})=>{
      m.values[p.lineId]=Object.assign({},m.values[p.lineId]||{},clean);
      // Other-exams duplicates may use the same words as a different HMIS line.
      // Do not turn that ambiguous decision into a global alias.
      if(p.source!=='district-other'){
        db.reporting.aliases=db.reporting.aliases||{};
        db.reporting.aliases[reportNorm(p.label)]=p.lineId;
      }
    });
    const left=((db.reporting.unmatched||{})[key]||[]).filter(r=>!list.some(p=>p.label===r.label && JSON.stringify(p.nums||[])===JSON.stringify(r.nums||[])));
    db.reporting.unmatched=db.reporting.unmatched||{};
    if(left.length) db.reporting.unmatched[key]=left; else delete db.reporting.unmatched[key];
    m.touchedAt=U.nowISO();
  },{action:'report.map',entity:'reporting',entityId:key,
     detail:list.length+' rows of the sheet placed by hand'});
  return list.length;
};

/* What a month actually holds — the figures a delete would discard. Read from the
   month itself so a confirmation can never claim an empty month that is not. */
S.reportMonthStats=function(key){
  const sm=S.reportSummary(key);
  const filled=Object.keys((S.reportMonth(key).values)||{}).length;
  return {key, examinations:filled, entered:sm.totals.entered, tests:sm.totals.tests,
    positives:sm.totals.qualPositives, bloodGroups:Object.keys(S.reportMonth(key).blood||{}).length,
    empty:filled===0&&sm.totals.tests===0&&Object.keys(S.reportMonth(key).blood||{}).length===0};
};
/* Remove a month from the record.
   A month opened by mistake has to be removable, or the history carries it for ever and
   every comparison below it is drawn against a blank. Two refusals, both deliberate:
   a month carrying nothing that is the only month on file is not deleted (the module
   would have nothing to show), and the store never writes without the audit entry that
   says what was discarded. What the month held is returned, so the caller can tell the
   person, and the cloud row is removed by the caller through SY.vaultForget. */
S.reportDeleteMonth=function(key){
  const months=S.reportMonths();
  if(months.indexOf(key)<0) return {ok:false, reason:'That month is not on file.'};
  if(S.hasReportSourceMonth(key)) return {ok:false, reason:'This month comes from a workbook source and cannot be deleted here.'};
  const stats=S.reportMonthStats(key);
  if(stats.empty&&months.length===1)
    return {ok:false, reason:'This is the only month on file and it holds nothing — there would be nothing left to show.'};
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    delete (db.reporting.months||{})[key];
    if(db.reporting.unmatched) delete db.reporting.unmatched[key];
  },{action:'report.delete',entity:'reporting',entityId:key,
     detail:'Monthly return deleted for '+key+' · '+stats.examinations+' examination'
       +(stats.examinations===1?'':'s')+' and '+stats.bloodGroups+' blood group'
       +(stats.bloodGroups===1?'':'s')+' discarded'});
  return {ok:true, stats};
};
/* ——— Patient names, kept apart from the register ————————————————
   A name is the one thing in this system that can be read maliciously, so it is not kept
   where everything else is kept. The register is a single document that travels to the
   cloud and back; the names live in their own store on this device, keyed by order, and
   are never part of the document that is pushed. Reading one aloud takes a password, and
   each reading leaves a line in the audit trail.
   `S.names()` is the whole map, `S.patientName(rec)` is the one lookup the screen uses. */
const NAMES_KEY='labSystems.names.v1';
let NAMES=null;
function loadNames(){
  if(NAMES) return NAMES;
  try{ NAMES=JSON.parse(localStorage.getItem(NAMES_KEY)||'{}')||{}; }catch(e){ NAMES={}; }
  return NAMES;
}
function saveNames(){
  try{ localStorage.setItem(NAMES_KEY,JSON.stringify(NAMES||{})); return true; }
  catch(e){ console.warn('names not saved',e.message); return false; }
}
S.NAMES_KEY=NAMES_KEY;
S.names=function(){ return loadNames(); };
S.patientName=function(rec){
  const v=loadNames()[(rec&&rec.id)||'']||null;
  if(v&&v.name) return v.name;
  /* a name typed before the vault existed is still on the order; read it, never move it */
  const n=rec&&rec.patientName;
  return (n&&n!==U.CONFIDENTIAL)?n:null;
};
/* ——— A name found in a register is moved to the name store, at once ————
   Every build before 6.9.96 kept the patient name on the sample itself, inside the
   document that syncs. The 6.9.30 mask erased those names on the device, but a shared
   copy — or an older restore point, or a backup file — can still carry them, and any of
   those arriving here would put a name back into a document that travels.
   So the name is taken out of the record and kept in the name store, where it belongs,
   every single time a register is read. Nothing is lost and nothing leaks. */
S.harvestNames=function(db){
  if(!db||!Array.isArray(db.samples)) return 0;
  loadNames();
  const before=Object.assign({},NAMES); let moved=0;
  const named=db.samples.filter(rec=>rec&&rec.id&&rec.patientName&&rec.patientName!==U.CONFIDENTIAL);
  named.forEach(rec=>{
    const recovered=String(rec.patientName).trim();
    if(!NAMES[rec.id]){ NAMES[rec.id]={name:recovered,at:U.nowISO(),by:'recovered from the register'}; moved++; }
    else if(NAMES[rec.id].name!==recovered){
      /* Keep both versions if the local vault already has a different name; never
         silently replace either one when importing an older register. */
      const prior=NAMES[rec.id].previousNames||[];
      if(!prior.includes(recovered)) NAMES[rec.id]=Object.assign({},NAMES[rec.id],{previousNames:prior.concat([recovered])});
    }
  });
  /* The copy must be durable before the original is masked. */
  if(named.length&&!saveNames()){ NAMES=before; return 0; }
  named.forEach(rec=>{rec.patientName=U.CONFIDENTIAL;});
  if(moved) try{ console.info('Lab Systems: '+moved+' patient name(s) moved into the local name store'); }catch(e){}
  return moved;
};
/* The name as recorded, without asking whether the column is open. Only the manifest
   and the record view use this — the register column still answers through U.ptName. */
S.recordedName=function(rec){
  /* Nobody without the right to see names gets one out of here, whichever surface is
     asking — the manifest, a printed sheet, an export or the record view. */
  if(!(typeof LS!=='undefined'&&LS.auth&&LS.auth.can&&LS.auth.can('patient_names'))) return null;
  const v=loadNames()[(rec&&rec.id)||'']||null;
  if(v&&v.name) return v.name;
  const n=rec&&rec.patientName;
  return (n&&n!==U.CONFIDENTIAL)?n:null;
};
S.setPatientName=function(sampleId,name,opts){
  opts=opts||{};
  if(!sampleId) return false;
  const v=String(name==null?'':name).trim();
  loadNames();
  const old=NAMES[sampleId];
  if(!v) delete NAMES[sampleId];
  else {
    const previous=(old&&Array.isArray(old.previousNames)?old.previousNames.slice():[]);
    if(old&&old.name&&old.name!==v&&!previous.includes(old.name)) previous.push(old.name);
    NAMES[sampleId]={name:v,at:U.nowISO(),by:(opts.actor||(LS.auth&&LS.auth.user&&LS.auth.user.name)||'')};
    if(previous.length) NAMES[sampleId].previousNames=previous;
  }
  if(!saveNames()){ if(old) NAMES[sampleId]=old; else delete NAMES[sampleId]; return false; }
  if(LS.privateNames&&LS.privateNames.schedule) LS.privateNames.schedule();
  return true;
};
S.patientNameCount=function(){ return Object.keys(loadNames()).length; };
S.and=()=>{};
S.leaveTypeLabel=t=>LS_TYPES[S.leaveCode(t)]||t||'Leave';
S.leaveTypes=()=>LS_TYPES;

/* Leave that is in force — anything not declined/rejected. Approvals can be
   entered weeks ahead and are applied as an overlay; the stored working plan is
   never rewritten (register data stays exactly as signed). */
S.leaveInForce=()=>S.leaves().filter(l=>!/declin|reject/i.test(l.status||''));
/* `who` is a staff record, an id or a name — the working plan only ever has the
   name on a row, and the leave register only ever has the id. */
/* ——— A newcomer ——————————————————————————————————————————
   Somebody's first thirty days in the department are day shifts only: they carry the
   bench on a weekday and are exempt from the weekend rota and from nights until the
   month of induction is over. `newcomerUntil` is the last day of that month; after it
   they are an ordinary member of the roster. `joinDate` is the first day they can be
   on a plan at all — before it, the sheet is hatched, not blank. */
S.newcomerUntil=newcomerUntilOf; S.isNewcomer=isNewcomerAt; S.joinedBy=joinedBy;
S.leaveFor=function(who,iso){
  const staff=S.staffForWho(who,iso);
  if(!staff) return null;
  return S.leaveInForce().find(l=>l.staffId===staff.id && iso>=l.from && iso<=l.to)||null;
};
/* Printed documents carry approved leave only — a pending request is never
   signed onto the sheet. The screen uses the broader helper above. */
S.approvedLeaveFor=function(who,iso){
  const staff=S.staffForWho(who,iso);
  if(!staff) return null;
  return S.leaves().find(l=>l.staffId===staff.id && /^(approved|planned)$/i.test(l.status||'Approved') && iso>=l.from && iso<=l.to)||null;
};
S.approvedLeaveCodeFor=function(who,iso){
  const lv=S.approvedLeaveFor(who,iso); if(!lv) return '';
  return S.leaveCode(lv.type);
};
/* Working-plan code for an approved/pending leave, in the printed vocabulary. */
S.leaveCodeFor=function(who,iso){
  const lv=S.leaveFor(who,iso); if(!lv) return '';
  return S.leaveCode(lv.type);
};
/* Contract terms: under statute 30 calendar days a year, contractual 21 working
   days (Mon–Fri). Sponsor names who pays: Global Fund, own revenue, MoH, partner. */
S.CONTRACTS=['statute','contractual'];
S.SPONSORS=['Government of Rwanda','Global Fund','Own revenue','MoH / RBC','Partner / NGO'];
S.contractOf=function(staff){ return (staff&&staff.contract==='contractual')?'contractual':'statute'; };
/* ——— Training organisers ——————————————————————————————
   A short, growable picklist: the bodies and hotels that run the sessions this
   department sends staff to. Adding one from the form adds it for good. */
S.trainingOrganizers=function(){
  const db=S.db();
  db.trainingOrganizers=db.trainingOrganizers||[];
  (db.trainings||[]).forEach(t=>{
    const n=String(t.organizer||'').trim();
    if(n && db.trainingOrganizers.map(x=>x.toLowerCase()).indexOf(n.toLowerCase())<0) db.trainingOrganizers.push(n);
  });
  return db.trainingOrganizers.slice().sort((a,b)=>String(a).localeCompare(String(b)));
};
S.addTrainingOrganizer=function(name){
  name=String(name||'').trim(); if(!name) return false;
  const db=S.db(); db.trainingOrganizers=db.trainingOrganizers||[];
  if(db.trainingOrganizers.map(x=>x.toLowerCase()).indexOf(name.toLowerCase())>=0) return false;
  db.trainingOrganizers.push(name); db.trainingOrganizers.sort((a,b)=>String(a).localeCompare(String(b)));
  try{ S.save(); }catch(e){}
  return true;
};

S.leaveEntitlement=function(staff, fy){
  const kind=S.contractOf(staff);
  return {kind, label:kind==='contractual'?'Contractual':'Under statute',
    days:kind==='contractual'?21:30, workingDays:kind==='contractual',
    sponsor:(staff&&staff.sponsor)||'Government of Rwanda'};
};
S.leaveUsed=function(staff, fy){
  fy=fy||U.fyLabel();
  const rows=S.leaveInForce().filter(l=>l.staffId===staff.id && S.leaveCountsAgainstEntitlement(l.type) && chargedFy(l)===fy);
  const days=U.sum(rows,l=>{
    if(S.contractOf(staff)!=='contractual') return U.daysBetween(l.from,l.to)+1;
    let n=0; const d=U.parseISO(l.from), end=U.parseISO(l.to);
    while(d<=end){ const w=d.getDay(); if(w!==0&&w!==6) n++; d.setDate(d.getDate()+1); }
    return n;
  });
  return {days,records:rows.length};
};
/* Absence forecast built from the register, not from invented data: monthly
   leave/absence rates observed across every stored month plus recorded leave. */
S.absenceHistory=function(){
  const months=S.planMonths();
  const out=[];
  months.forEach(k=>{
    const p=S.planForMonth(k); if(!p||!p.staff||!p.staff.length) return;
    let abs=0, cells=0;
    p.staff.forEach(r=>(r.codes||[]).forEach(c=>{ if(!c) return; cells++; if(S.isLeaveCode(c)) abs++; }));
    if(cells) out.push({month:k,rate:abs/cells,abs,cells,staff:p.staff.length});
  });
  const leaveRows=S.leaveInForce();
  const byMonth={};
  leaveRows.forEach(l=>{ const k=String(l.from).slice(0,7); byMonth[k]=(byMonth[k]||0)+(U.daysBetween(l.from,l.to)+1); });
  const leaveMonths=Object.keys(byMonth).length;
  const avgRate=out.length?U.avg(out.map(o=>o.rate)):0;
  const avgLeaveDays=leaveMonths?U.avg(Object.values(byMonth)):0;
  return {months:out.length, from:out.length?out[0].month:null, to:out.length?out[out.length-1].month:null,
    rate:avgRate, leaveMonths, avgLeaveDays, leaveRecords:leaveRows.length, series:out};
};
/* Expected absences in the next N days: the historical rate applied to the
   staff × day count, floored at nothing and labelled with its own basis. */
S.absenceForecast=function(days){
  const h=S.absenceHistory();
  const n=days||30;
  const planned=S.leaveInForce().filter(l=>l.to>=U.todayISO()&&l.from<=U.addDays(U.todayISO(),n));
  const plannedDays=U.sum(planned,l=>{
    const from=l.from<U.todayISO()?U.todayISO():l.from, to=l.to>U.addDays(U.todayISO(),n)?U.addDays(U.todayISO(),n):l.to;
    return to>=from?U.daysBetween(from,to)+1:0;
  });
  const staffCount=S.activeStaff().length;
  const expected=Math.round(h.rate*staffCount*n*10)/10;
  return {days:n, expected, plannedDays, planned:planned.length, history:h,
    hasHistory:h.months>0||h.leaveRecords>0};
};

/* ——— v6.5 vocabulary + planning helpers ————————————————————— */
S.SHIFT=SHIFT; S.SHIFT_LINE=SHIFT_LINE;
S.shiftLabel=kind=>(SHIFT[kind]||SHIFT.day).label;

/* Leave vocabulary: annual leave and other AUTHORISED leave are recorded
   entitlements. "Absent" is deliberately reserved for an unexplained absence —
   it is an offence under Rwandan labour law and is never inferred from a plan. */
/* Only annual leave (AL) comes out of the thirty days. Sick, maternal, paternal,
   circumstantial, authorised leave and a public holiday are given, not drawn from the
   entitlement. Work desertion is recorded, but it is not leave and it is not granted. */
const LEAVE_KIND={AL:'annual',ML:'authorised',PL:'authorised',SL:'authorised',CL:'authorised',
  AA:'authorised',H:'authorised',TR:'authorised',WD:'unauthorised',BE:'none'};
S.leaveKind=type=>LEAVE_KIND[S.leaveCode(type)]||'annual';
S.leaveKindLabel=type=>{ const k=S.leaveKind(type);
  return k==='annual'?'Annual leave':k==='unauthorised'?'Unauthorised absence':k==='none'?'Not yet employed':'Authorised leave'; };
S.leaveCountsAgainstEntitlement=type=>S.leaveKind(type)==='annual' && S.leaveCode(type)==='AL';

/* A leave plan is a block of days charged to a fiscal year. It can be entered
   for a past FY (a carry-over still being taken) or for a future month. */
/* The fiscal year of a leave record is decided by its dates, never by a label
   typed on it. A block that starts in August 2026 is 2026/2027 whatever was
   written in the form — that is what stops a record appearing under the wrong
   year when you toggle between them. */
function fyOf(l){ return U.fyInfo(l.from||l.to||U.todayISO()).label; }
/* The year a block is CHARGED to. It is the year the leave falls in — except for a
   block that is being taken out of last year's balance, which says so on the record
   and is charged back to the year it was earned. The dates never move; only the
   book the days come out of does. */
function chargedFy(l){ return l&&l.chargedFy && /^\d{4}\/\d{4}$/.test(l.chargedFy) ? l.chargedFy : fyOf(l); }
function leaveDays(staff,l){
  if(S.contractOf(staff)!=='contractual') return U.daysBetween(l.from,l.to)+1;
  let n=0; const d=U.parseISO(l.from), end=U.parseISO(l.to);
  while(d<=end){ const w=d.getDay(); if(w!==0&&w!==6) n++; d.setDate(d.getDate()+1); }
  return n;
}
S.leaveDays=leaveDays;
S.leaveChargedFy=function(l){ return chargedFy(l); };
/* The annual-leave plan is the authority the working plan reads. This writes every
   block in the register onto the cells it covers, on a plan that may be blank or
   hand-edited — used when a month is created, and by the button on the roster. */
S.applyLeaveToPlan=function(plan,opts){
  if(!plan||!Array.isArray(plan.dates)||!Array.isArray(plan.staff)) return 0;
  const preserveCarried=!!(opts&&opts.preserveCarried);
  const carriedFrom=preserveCarried&&plan.meta&&plan.meta.carriedFrom;
  const carriedThrough=preserveCarried&&plan.meta&&plan.meta.carriedThrough;
  let written=0;
  plan.staff.forEach(row=>{
    plan.dates.forEach((iso,di)=>{
      if(carriedFrom&&carriedThrough&&iso>=carriedFrom&&iso<=carriedThrough) return;
      const lv=S.leaveCodeFor(row.name,iso);
      if(lv && row.codes[di]!==lv){ row.codes[di]=lv; written++; }
    });
  });
  return written;
};
S.leaveRowsFor=function(staff,fy){
  return S.leaveInForce().filter(l=>l.staffId===staff.id && chargedFy(l)===fy)
    .sort((a,b)=>String(a.from).localeCompare(String(b.from)));
};
/* Everything the annual-leave plan book needs for one person: entitlement,
   days charged to the FY, days still to come, and the balance. */
/* Unused annual leave does not evaporate at the year boundary: it is carried into
   the next fiscal year and taken there. The carry is capped at one year's
   entitlement and only counts leave already in the past — a block planned for a
   future month is not "unused". */
S.leaveCarryOver=function(staff,fy){
  fy=fy||U.fyLabel();
  const prevLabel=(function(){
    /* 2026/2027 begins in 2026, so the year before it is 2025/2026 — both
       halves move back, which is what makes the previous-year lookup find
       anything at all. */
    const m=String(fy).match(/^(\d{4})\/(\d{4})$/); if(m) return (+m[1]-1)+'/'+(+m[2]-1);
    const info=U.fyInfo(U.addDays(U.todayISO(),-400)); return info.label;
  })();
  if(prevLabel===fy) return {prevFy:null,days:0,taken:0,entitlement:0};
  const ent=S.leaveEntitlement(staff,prevLabel);
  const prevRows=S.leaveRowsFor(staff,prevLabel);
  /* A carry-over is only real when that year was actually being recorded. If the
     register holds nothing at all for the person in the previous fiscal year, no
     leave was being tracked then, and turning that silence into "thirty days
     unused" would invent a balance — so nothing is carried. */
  if(!prevRows.length) return {prevFy:prevLabel,days:0,taken:0,entitlement:ent.days,unrecorded:true};
  const rows=prevRows.filter(l=>S.leaveCountsAgainstEntitlement(l.type));
  const taken=U.sum(rows,l=>leaveDays(staff,l));
  const days=Math.max(0,Math.min(ent.days,ent.days-taken));
  return {prevFy:prevLabel,days,taken,entitlement:ent.days};
};
/* Everything the plan book needs for one person, for one fiscal year — read from
   two angles that must not be confused:
     · what is TAKEN in the year — the blocks whose dates fall inside it, which is
       what a reader looking at November needs to see on the row;
     · what is CHARGED to the year — the blocks whose days come out of that year's
       entitlement, which is what the balance is counted from.
   A carry-over taken in November belongs to both books: it is taken in 2026/27 and
   charged to 2025/26. Showing only the charge hid the manager's own thirty days
   from the year he is actually away in. */
S.leaveBook=function(staff,fy){
  fy=fy||U.fyLabel();
  const e=S.leaveEntitlement(staff,fy);
  const chargedRows=S.leaveRowsFor(staff,fy);
  const datedRows=S.leaveInForce().filter(l=>l.staffId===staff.id && fyOf(l)===fy);
  const byId={}; datedRows.concat(chargedRows).forEach(l=>{ byId[l.id]=l; });
  const rows=Object.keys(byId).map(id=>byId[id])
    .sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  const annual=datedRows.filter(l=>S.leaveCountsAgainstEntitlement(l.type))
    .sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  const taken=U.sum(annual.filter(l=>l.to<U.todayISO()),l=>leaveDays(staff,l));
  const running=U.sum(annual.filter(l=>l.from<=U.todayISO()&&l.to>=U.todayISO()),l=>leaveDays(staff,l));
  const planned=U.sum(annual.filter(l=>l.from>U.todayISO()),l=>leaveDays(staff,l));
  const charged=U.sum(chargedRows.filter(l=>S.leaveCountsAgainstEntitlement(l.type)),l=>leaveDays(staff,l));
  /* a block that is taken here but charged to the year it was earned in */
  const chargedElsewhere=annual.filter(l=>chargedFy(l)!==fy)
    .map(l=>({id:l.id, from:l.from, to:l.to, fy:chargedFy(l), days:leaveDays(staff,l)}));
  const authorised=rows.filter(l=>S.leaveKind(l.type)==='authorised' && l.type!=='W');
  const carry=S.leaveCarryOver(staff,fy);
  const pool=e.days+carry.days;
  return {staff, fy, entitlement:e, rows, annual, chargedRows, chargedElsewhere,
    taken, running, planned, charged, carry, pool,
    authorisedDays:U.sum(authorised,l=>leaveDays(staff,l)),
    balance:Math.max(0,pool-charged),
    over:charged>pool?charged-pool:0};
};
/* Fiscal years that have leave attached, newest first, always including the
   current one and the one before it. */
S.leaveFys=function(){
  const set={}; set[U.fyLabel()]=1; set[U.fyInfo(U.addDays(U.todayISO(),-400)).label]=1;
  S.leaves().forEach(l=>{ set[chargedFy(l)]=1; });
  return Object.keys(set).sort().reverse();
};
/* Authorised-leave forecast for one person, built only from their own records.
   The console will not label anybody absent without an unexcused-absence record. */
S.staffLeaveForecast=function(staff,days){
  const n=days||180;
  const fy=U.fyLabel();
  const book=S.leaveBook(staff,fy);
  const prevFy=U.fyInfo(U.addDays(U.todayISO(),-400)).label;
  const prev=S.leaveBook(staff,prevFy);
  const horizon=U.addDays(U.todayISO(),n);
  const upcoming=S.leaveInForce().filter(l=>l.staffId===staff.id && l.from>U.todayISO() && l.from<=horizon)
    .sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  const unexcused=(S.db().absences||[]).filter(a=>a.staffId===staff.id);
  const unexcusedDays=U.sum(unexcused,a=>a.days||(a.from?U.daysBetween(a.from,a.to||a.from)+1:1));
  const basis={
    annual:book.charged>0||book.planned>0,
    authorised:book.authorisedDays>0,
    unexcused:unexcused.length>0
  };
  let label, tone, detail;
  if(unexcused.length){
    label='Unexcused absence on record'; tone='rose';
    detail=unexcusedDays+' day(s) flagged as unexcused — this is a disciplinary matter, not leave.';
  } else if(upcoming.length){
    const next=upcoming[0];
    label=S.leaveKindLabel(next.type)+' planned'; tone='blue';
    detail='Next block '+U.fmtDateShort(next.from)+' – '+U.fmtDateShort(next.to)+' ('+leaveDays(staff,next)+'d, charged to FY '+fyOf(next)+').';
  } else if(book.balance>0){
    label='Annual leave available'; tone='teal';
    detail=book.balance+' day(s) still available in FY '+fy+'. No block planned yet.';
  } else if(book.charged>=book.entitlement.days){
    label='Annual leave used up'; tone='slate';
    detail='All '+book.entitlement.days+' days of FY '+fy+' are already charged. Further leave needs approval as exceptional.';
  } else {
    label='Nothing on record'; tone='slate';
    detail='No annual leave, authorised leave or unexcused absence recorded for FY '+fy+'.';
  }
  return {staff,n,fy,prevFy,book,prev,upcoming,unexcused,unexcusedDays,basis,label,tone,detail};
};

/* ——— Referral TAT, per receiving laboratory ————————————————— */
/* Samples that were actually sent out. In-house work (Ruli DH bench, GeneXpert
   at Ruli) is not a referral, so it never counts towards referral TAT. */
S.referralLabNames=()=>['NRL','Kibagabaga','CHUK'];
S.referredSamples=function(){
  const labs=S.referralLabNames();
  return S.db().samples.filter(s=>s.source!=='telemetry' && s.hospital && labs.includes(s.hospital));
};
S.receivingLabs=function(){
  const db=S.db();
  return U.uniq((db.catalog.hospitals||[]).map(h=>typeof h==='string'?h:h.name)
    .concat(S.referredSamples().map(s=>s.hospital))).filter(Boolean).filter(n=>S.referralLabNames().includes(n));
};
/* 12 months of registered → resulted compliance per receiving laboratory. */
S.referralTAT=function(months){
  const n=months||12;
  const from=U.addDays(U.todayISO(),-(n*30));
  const rows=S.referredSamples().filter(s=>String(s.collectionDate||'')>=from);
  const byLab={};
  rows.forEach(s=>{
    const lab=s.hospital||'Unassigned';
    const g=byLab[lab]=byLab[lab]||{lab,registered:0,resulted:0,compliant:0,sumH:0,sumTargetH:0,open:0,unreceived:0};
    g.registered++;
    const t=S.tatFor(s);
    g.sumTargetH+=t.targetH;
    if(s.resultedAt){ g.resulted++; g.sumH+=t.elapsedH; if(t.elapsedH<=t.targetH) g.compliant++; }
    /* An open sample whose clock has not started yet — nothing has been received
       at this laboratory — cannot be compliant or late. It is counted apart. */
    else { g.open++; if(t.from!=='reception') g.unreceived=(g.unreceived||0)+1; }
  });
  return Object.keys(byLab).map(k=>{
    const g=byLab[k];
    return {...g,
      compliance:g.resulted?Math.round(g.compliant/g.resulted*1000)/10:null,
      avgH:g.resulted?Math.round(g.sumH/g.resulted):null,
      targetH:g.registered?Math.round(g.sumTargetH/g.registered):null,
      monthsBackfill:null};
  }).sort((a,b)=>b.registered-a.registered);
};
/* Month-by-month compliance for one laboratory (or all), 12 buckets. */
S.referralTATSeries=function(lab,months){
  const n=months||12, out=[];
  const today=U.parseISO(U.todayISO());
  for(let i=n-1;i>=0;i--){
    const d=new Date(today.getFullYear(),today.getMonth()-i,1);
    const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    const rows=S.referredSamples().filter(s=>String(s.collectionDate||'').slice(0,7)===key && (!lab||s.hospital===lab));
    const res=rows.filter(s=>s.resultedAt);
    const ok=res.filter(s=>{ const t=S.tatFor(s); return t.elapsedH<=t.targetH; });
    out.push({key,label:U.M3[d.getMonth()],registered:rows.length,resulted:res.length,
      compliance:res.length?Math.round(ok.length/res.length*100):null});
  }
  return out;
};

/* ——— Stock: consumption trend, not money ————————————————————— */
/* Days of cover at the observed pace. The trend compares the last 30 days with
   the 90 days before it, so a rising burn shortens the projection. */
S.stockTrend=function(){
  const db=S.db(), today=U.todayISO();
  const win=(cid,a,b)=>U.sum(db.stock.entries.filter(e=>e.cid===cid && e.type!=='received' && e.date>=U.addDays(today,-a) && e.date<(b===0?U.addDays(today,1):U.addDays(today,-b))),e=>e.qty);
  return S.consumables().map(c=>{
    const onHand=S.onHand(c.id);
    const last30=win(c.id,30,0), prev60=win(c.id,90,30);
    const burn30=last30/30, burnPrev=prev60/60;
    let burn=burn30>0?burn30:(burnPrev>0?burnPrev:0);
    // A fairer pace: blend the recent month with the ninety-day average.
    const burn90=(win(c.id,90,0))/90;
    if(burn90>0) burn=burn30>0?(burn30*0.6+burn90*0.4):burn90;
    const daysLeft=burn>0?Math.floor(onHand/burn):null;
    const lastIssue=(db.stock.entries||[]).filter(e=>e.cid===c.id&&e.type!=='received').map(e=>e.date).sort().pop()||null;
    const trend=burnPrev>0?Math.round((burn30-burnPrev)/burnPrev*100):(burn30>0?100:0);
    return {id:c.id,name:c.name,unit:c.unit,threshold:c.threshold||0,onHand,burn,burn30,burn90,trend,
      daysLeft,stockOut:daysLeft!=null?U.addDays(today,daysLeft):null,lastIssue,
      low:onHand<=(c.threshold||0), none:onHand<=0};
  }).sort((a,b)=>(a.daysLeft==null?1e9:a.daysLeft)-(b.daysLeft==null?1e9:b.daysLeft));
};
/* Days of cover for the whole list: the median line, and the soonest stock-out. */
S.stockCover=function(){
  const list=S.stockTrend().filter(x=>x.daysLeft!=null);
  const days=list.map(x=>x.daysLeft).sort((a,b)=>a-b);
  return {median:days.length?days[Math.floor(days.length/2)]:null,
    soonest:list[0]||null, lines:list.length, noConsumption:S.stockTrend().filter(x=>x.daysLeft==null).length};
};

/* ——— EQA score series (the dashboard chart) ——————————————————— */
S.eqaScoreOf=function(e){
  if(!e||String(e.stage||'').trim().toLowerCase()==='awaiting') return null;
  const numeric=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value));
  if(numeric(e.scorePercent)) return Math.round(Number(e.scorePercent)*10)/10;
  const analytes=Object.entries(e.analytes||{}).filter(([name,value])=>
    !(String(e.program||'').trim().toLowerCase()==='hematology'&&String(name).trim().toLowerCase()==='mcv')&&numeric(value));
  const raw=analytes.map(([,value])=>Number(value));
  if(e.scoring==='%') return raw.length?Math.round(U.avg(raw)*10)/10:null;
  const zs=raw.map(Math.abs);
  if(!Object.keys(e.analytes||{}).length&&numeric(e.score)) zs.push(Math.abs(Number(e.score)));
  if(!zs.length) return null;
  /* PT SDI results use the provider's bands, not a made-up linear percentage:
     |z|≤2 acceptable, 2<|z|<3 review, and |z|≥3 unsatisfactory. */
  const max=Math.max.apply(null,zs);
  return max>=3?0:max>2?50:100;
};
S.eqaSeries=function(program){
  const rows=(S.db().eqa||[]).filter(e=>!program||program==='__all'||e.program===program)
    .filter(e=>S.eqaScoreOf(e)!=null)
    .slice().sort((a,b)=>String(a.reported||a.delivered||'').localeCompare(String(b.reported||b.delivered||'')));
  return rows.map(e=>({id:e.id,program:e.program,code:e.code,score:S.eqaScoreOf(e),
    at:e.reported||e.delivered,label:e.program.split(' ')[0]+' '+String(e.code).replace(/ /g,'')}));
};
S.eqaPrograms=()=>U.uniq((S.db().eqa||[]).map(e=>e.program)).sort();

/* Every path that produces a plan goes through here, so the leave register is
   always written over the grid it returns — a generated month, a rebuilt draft, a
   month created from the console. */
S.buildPlan=mk=>{ const p=generatePlan(mk,S.db()); S.applyLeaveToPlan(p,{preserveCarried:true}); return p; };
S.ensurePlan=function(mk){ const db=S.db(); return db.workingPlans[mk]||null; };
S.hasPlan=mk=>!!(S.db().workingPlans[mk]&&S.db().workingPlans[mk].primary);
S.createPlan=function(mk){
  const db=S.db();
  /* the register is written over the generated grid, so a month created today
     never shows a person at work through leave that is already on the books */
  const plan=S.buildPlan(mk);
  db.workingPlans[mk]={ primary:plan, versions:[] };
  S.save(); return db.workingPlans[mk];
};
S.planMonths=function(){ return Object.keys(S.db().workingPlans||{}).filter(k=>S.db().workingPlans[k]&&S.db().workingPlans[k].primary).sort(); };
S.planFor=mk=>S.db().workingPlans[mk]||null;

/* TAT computation */
/* The clock starts when the specimen is received at this laboratory — not when it
   was collected at the health centre. A sample that travelled overnight must not
   spend those hours against the receiving laboratory's target. Where a reception
   stamp exists it is used; where it does not, the collection time is the only
   honest fallback, and the selector says which one it used. */
S.tatStartOf=function(s){
  const at=(s&&s.receivedAt)||null;
  if(at) return {at:U.parseKigaliDateTime(at), from:'reception'};
  const c=(s&&(s.collectionAt||s.collectionDate))||null;
  if(c) return {at:U.parseKigaliDateTime(c), from:'collection'};
  return {at:new Date(), from:'unknown'};
};
/* Records written before the reception stamp existed have none. Their status and
   their dispatch date prove the specimen was received, so the clock is running and
   the earliest defensible start — collection — is used. Nothing is invented: an
   order that is still only Registered has no clock at all. */
S.receivedEvidence=function(s){
  if(!s) return false;
  if(s.receivedAt||s.resultedAt||s.sentDate) return true;
  return /^(Received|Pending|Resulting|Resulted|Done|Positive|Negative)$/i.test(String(s.status||''));
};
S.tatFor=function(s){
  const target=s.tatTargetDays||S.tatTarget(s.test);
  const from=S.tatStartOf(s), start=from.at;
  const started=from.from==='reception'||S.receivedEvidence(s);
  const end=s.resultedAt?U.parseKigaliDateTime(s.resultedAt):new Date();
  const hours=(end-start)/3600000;
  const elapsedH=s.resultedAt? hours : (Date.now()-start.getTime())/3600000;
  return { targetH:target*24, elapsedH, remainingH:target*24-elapsedH, ratio:elapsedH/(target*24),
    /* A clock that has not started cannot have run out. Until reception stamps the
       specimen, the order is underlined as "awaiting reception", never as late. */
    breached:started && elapsedH>target*24, done:!!s.resultedAt, started, startFrom:from.from,
    awaitingReception:!started, dueAt:new Date(start.getTime()+target*86400000) };
};

/* ——— Consumables an order actually draws ——————————————————————
   A blood-culture order takes one bottle off the shelf and no other registration
   takes anything. The bottle is the neonatal/paediatric one when the patient is
   fifteen or younger and the adult one after that. The movement carries the order's
   id, so deleting the order puts the same bottle back; nothing is ever invented. */
S.BOTTLE_TEST='Blood Culture';
S.bottleAgeGroup=function(sample){
  let age=sample&&sample.age!==''&&sample.age!=null?parseFloat(sample.age):NaN;
  if(isNaN(age)&&sample&&sample.dob) age=parseFloat(U.ageFromDob(sample.dob));
  if(isNaN(age)) return null;                        // age unknown: no guess
  return age<=15?'Pediatric/Neonatal':'Adult';
};
S.bloodCultureOf=function(sample){
  const tests=(sample&&sample.tests&&sample.tests.length?sample.tests:[sample&&sample.test]).filter(Boolean);
  return tests.indexOf(S.BOTTLE_TEST)>=0;
};
S.drawBottle=function(d,sample){
  if(!sample||!S.bloodCultureOf(sample)) return null;
  // Retrying the same registration must not consume a second bottle.
  const existing=(d.stock&&d.stock.entries||[]).find(e=>e.type==='used'&&sample.id&&e.sampleId===sample.id);
  if(existing)return existing;
  const c=(d.catalog.consumables||[]).find(x=>/blood culture/i.test(x.name||''))||null;
  if(!c) return null;
  d.stock=d.stock||{batches:[],entries:[]};
  const want=S.bottleAgeGroup(sample);
  const lots=(d.stock.batches||[]).filter(b=>b.cid===c.id&&(b.qty||0)>0);
  let lot=want?lots.filter(b=>(b.ageGroup||'')===want).sort((a,b)=>String(a.expiry).localeCompare(String(b.expiry)))[0]:null;
  let note='Drawn for order '+sample.sampleId;
  if(!lot){ lot=lots.sort((a,b)=>String(a.expiry).localeCompare(String(b.expiry)))[0]||null;
    if(lot&&want&&(lot.ageGroup||'')!==want) note+=' · no '+want+' bottle on the shelf, took '+(lot.ageGroup||'unlabelled'); }
  if(lot) lot.qty=Math.max(0,(lot.qty||0)-1);
  const entry={id:U.uid('e'),cid:c.id,date:U.todayISO(),type:'used',ageGroup:lot?(lot.ageGroup||want||null):want,
    qty:1,batch:lot?lot.id:null,sampleId:sample.id,order:sample.sampleId,note};
  d.stock.entries=d.stock.entries||[]; d.stock.entries.push(entry);
  return entry;
};
/* Deleting an order returns its bottle, and only its own bottle. */
S.restoreBottle=function(d,sampleId){
  d.stock=d.stock||{batches:[],entries:[]};
  const mine=(d.stock.entries||[]).filter(e=>e.type==='used'&&e.sampleId===sampleId);
  mine.forEach(e=>{
    const b=(d.stock.batches||[]).find(x=>x.id===e.batch);
    if(b) b.qty=(b.qty||0)+(e.qty||1);
    d.stock.entries=d.stock.entries.filter(x=>x!==e);
  });
  return mine.length;
};

/* Stock selectors */
S.stockOverview=function(){
  const db=S.db();
  return S.consumables().map(c=>{
    const batches=db.stock.batches.filter(b=>b.cid===c.id && (b.qty||0)>0);
    const onHand=U.sum(batches,b=>b.qty);
    const nearest=batches.slice().sort((a,b)=>String(a.expiry).localeCompare(String(b.expiry)))[0];
    const used90=db.stock.entries.filter(e=>e.cid===c.id && e.type==='used' && e.date>=U.addDays(U.todayISO(),-90));
    const burn90=U.sum(used90,e=>e.qty)/90;
    const burn=burn90;
    /* Consumption is also stated in months, because that is how the bench plans:
       "no more than five blood-culture bottles in a month". `monthlyCap` is that
       ceiling; `perMonth` is what the issue log says is actually used. */
    const usedIn=days=>U.sum(db.stock.entries.filter(e=>e.cid===c.id && e.type==='used' && e.date>=U.addDays(U.todayISO(),-days)),e=>e.qty);
    const used30=usedIn(30), used90Total=U.sum(used90,e=>e.qty);
    /* The real 90-day average, not the floored burn used for days-of-cover. No
       issues at all means no monthly usage — never a nominal 1.5 a month. */
    const perMonth=Math.round((used90Total/3)*10)/10;
    const cap=+c.monthlyCap||null;
    /* The ceiling is checked against the last thirty days, which is the month the
       bench is standing in. Blood culture is also split by bottle, because the
       ceiling is two paediatric and one adult. */
    const since30=U.addDays(U.todayISO(),-30);
    const useByAge=g=>U.sum(db.stock.entries.filter(e=>e.cid===c.id&&e.type==='used'&&e.date>=since30&&((e.ageGroup||'')===g)),e=>e.qty);
    const byAge=c.capSplit?Object.keys(c.capSplit).map(g=>({group:g,used:useByAge(g),cap:c.capSplit[g]})):null;
    return { ...c, onHand, batches, nearest, burn, daysLeft: burn? Math.round(onHand/burn) : null,
      used30, perMonth, cap, capPct: cap? Math.min(999,Math.round(perMonth/cap*100)) : null,
      usedMonth:used30, overCap: !!(cap&&used30>cap), byAge,
      monthsLeft: perMonth? Math.round(onHand/perMonth*10)/10 : null,
      value: onHand*(c.unitCost||0), low: onHand <= (c.threshold||0), expiring: nearest && U.daysBetween(U.todayISO(),nearest.expiry)<=30 };
  });
};
S.sampleStats=function(){
  const db=S.db(); const samples=S.referredSamples();
  const active=samples.filter(s=>!s.resultedAt);
  const today=U.todayISO();
  const todays=samples.filter(s=>s.collectionDate===today);
  const overdue=active.filter(s=>S.tatFor(s).breached);
  const stat=active.filter(s=>s.priority==='STAT');
  /* Compliance is measured on results that actually came back. A 30-day window
     with no results would read as 0 %, which is a lie about the laboratory, so
     the window widens to 90 days and then to every result on the register — and
     the window used is reported with the number. */
  const windowed=(days)=>{
    const rows=samples.filter(s=>s.resultedAt && s.resultedAt>=U.addDays(today,-days));
    const ok=rows.filter(s=>{ const t=S.tatFor(s); return t.elapsedH<=t.targetH; });
    return {rows:rows.length, ok:ok.length};
  };
  let win=30, w=windowed(win);
  if(!w.rows){ win=90; w=windowed(win); }
  if(!w.rows){ win=3650; w=windowed(win); }
  const rejected=samples.filter(s=>s.rejected||s.flag==='Rejected'||s.status==='Rejected').length;
  const repeated=samples.filter(s=>s.repeat||s.repeated).length;
  return {
    total:samples.length, active:active.length, today:todays.length, overdue:overdue.length, stat:stat.length,
    pending:active.length, resulted30:w.rows,
    tatWindow:win,
    tatCompliance: w.rows? Math.round(w.ok/w.rows*1000)/10 : null,
    rejectionRate: rejected? Math.round(rejected/samples.length*1000)/10 : null,
    repeatRate: repeated? Math.round(repeated/samples.length*1000)/10 : null,
    inTransit: active.filter(s=>s.status==='Received').length
  };
};
S.throughput=function(days){
  const out=[]; const ref=S.referredSamples();
  const resultDate=s=>s.resultDate||U.kigaliISO(U.parseKigaliDateTime(s.resultedAt));
  for(let i=(days||14)-1;i>=0;i--){
    const d=U.addDays(U.todayISO(),-i);
    const day=ref.filter(s=>s.collectionDate===d);
    const resulted=ref.filter(s=>s.resultedAt && resultDate(s)===d);
    out.push({date:d, registered:day.length, resulted:resulted.length, stat:day.filter(s=>s.priority==='STAT').length});
  }
  return out;
};
/* Monthly throughput — the unit only refers a few samples a month, and slow
   assays (TB culture, viral load) finish months later, so daily buckets hide them. */
S.monthlyThroughput=function(months){
  const db=S.db(); const n=months||12; const out=[]; const today=U.parseISO(U.todayISO());
  const ref=S.referredSamples();
  const catOf=s=>s.cat||'Other';
  const resultDate=s=>s.resultDate||U.kigaliISO(U.parseKigaliDateTime(s.resultedAt));
  for(let i=n-1;i>=0;i--){
    const d=new Date(today.getFullYear(),today.getMonth()-i,1);
    const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    const reg=ref.filter(s=>String(s.collectionDate||'').slice(0,7)===key);
    const res=ref.filter(s=>s.resultedAt&&String(resultDate(s)).slice(0,7)===key);
    const byCat={};
    const bump=(s,field)=>{ const c=catOf(s); byCat[c]=byCat[c]||{registered:0,resulted:0}; byCat[c][field]++; };
    reg.forEach(s=>bump(s,'registered'));
    res.forEach(s=>bump(s,'resulted'));
    out.push({key, label:U.M3[d.getMonth()]+' '+(''+d.getFullYear()).slice(2), year:d.getFullYear(),
      registered:reg.length, resulted:res.length, stat:reg.filter(s=>s.priority==='STAT').length, byCat});
  }
  return out;
};
S.throughputCats=function(){ return U.uniq(S.referredSamples().map(s=>s.cat||'Other')).sort(); };

/* Plan lookups — a stored plan is the only source of truth for a day. */
S.planForMonth=function(mk){ const e=S.db().workingPlans[mk]; return e&&e.primary?e.primary:null; };
function planRowForStaff(p,staff){
  if(!p||!staff) return null;
  const rows=p.staff||[], key=staffNameKey(staff.name), id=staff.id==null?'':String(staff.id).trim();
  if(id){
    const exact=rows.find(row=>row.id!=null&&String(row.id).trim()===id);
    if(exact) return exact;
    /* Older plans did not save IDs; allow a unique, ID-less name match only. */
    const legacy=rows.filter(row=>!(row.id!=null&&String(row.id).trim())&&staffNameKey(row.name)===key);
    return legacy.length===1?legacy[0]:null;
  }
  const named=rows.filter(row=>staffNameKey(row.name)===key);
  return named.length===1?named[0]:null;
}
S.codeFor=function(who, iso){
  const staff=typeof who==='string'?S.staffForWho(who,iso):who;
  if(!staff) return null;
  const p=S.planForMonth(String(iso).slice(0,7)); if(!p) return null;
  const idx=(p.dates||[]).indexOf(iso); if(idx<0) return null;
  const row=planRowForStaff(p,staff); if(!row) return null;
  return (row.codes&&row.codes[idx])||'';
};
/* Is this person's row actually on the plan for that day? A blank cell and a person
   who is not on the plan at all both read as '' from codeFor, and they are different
   facts: one was left off the duty, the other was never drawn into the month. */
S.planRowFor=function(staff, iso){
  if(!staff) return null;
  const p=S.planForMonth(String(iso).slice(0,7)); if(!p) return null;
  if((p.dates||[]).indexOf(iso)<0) return null;
  return planRowForStaff(p,staff);
};
S.planCovers=function(iso){
  const p=S.planForMonth(String(iso).slice(0,7));
  return !!(p&&(p.dates||[]).indexOf(iso)>=0&&(p.staff||[]).length);
};

/* Status is derived from dates without modifying offline records. A manager can
   explicitly hold a scheduled session or cancel/postpone it. */
S.trainingEffectiveStatus=function(t,today){
  const raw=String((t&&t.status)||'').trim().toLowerCase(),end=String((t&&(t.end||t.start))||'');
  if((raw==='scheduled'||raw==='planned')&&!t.holdScheduled&&end&&end<(today||U.todayISO()))return 'completed';
  return raw;
};
S.trainingFor=function(who,iso){
  const st=S.staffForWho(who,iso);
  if(!st)return null;
  return (S.db().trainings||[]).find(t=>t&&!t.deleted&&!/^(cancelled|canceled|postponed)$/.test(S.trainingEffectiveStatus(t))&&t.start&&iso>=t.start&&iso<=String(t.end||t.start)&&(t.attendees||[]).includes(st.id))||null;
};
/* One vocabulary for "where is this person today" — used by dashboard, roster, staff. */
S.shiftState=function(who, iso){
  iso=iso||U.todayISO();
  /* A name resolves through the plan's saved ID for this date. Duplicate staff
     records must not borrow each other's day/night code by matching on name. */
  const staff=S.staffForWho(who,iso);
  const blank={code:'',kind:'unknown',label:'Unknown',tone:'slate',source:'none'};
  if(!staff) return blank;
  if(staff.status!=='active') return {code:'',kind:'exited',label:'Exited',tone:'slate',source:'record',
    note:staff.exitDate?'exited '+U.fmtDate(staff.exitDate):'no longer on the establishment'};
  const lv=S.leaves().find(l=>l.staffId===staff.id && !/declin|reject/i.test(l.status||'') && iso>=l.from && iso<=l.to);
  if(lv) return {code:lv.type||'AL',kind:'leave',label:S.leaveTypeLabel(lv.type)+(lv.status==='Pending'?' (pending)':''),
    tone:lv.status==='Pending'?'amber':'blue',source:'leave',requestId:lv.id};
  const training=S.trainingFor(staff,iso);
  if(training) return {code:'TR',kind:'training',label:'Training · '+(training.title||'scheduled session'),tone:'gold',source:'training',trainingId:training.id};
  const code=S.codeFor(staff,iso);
  if(code){
    if(code==='2C') return {code,kind:'secondcall',label:'Second call · at home near hospital',tone:'amber',source:'plan'};
    if(code==='D')  return {code,kind:'day',label:'On duty · day 08:00–17:00',tone:'teal',source:'plan'};
    if(code==='N')  return {code,kind:'night',label:'On duty · night 17:00–08:00 next day',tone:'blue',source:'plan'};
    if(code==='DN') return {code,kind:'daynight',label:'On duty · day + night',tone:'teal',source:'plan'};
    if(code==='TR') return {code,kind:'training',label:'Training',tone:'gold',source:'plan'};
    if(S.isLeaveCode(code)) return {code,kind:'leave',label:S.leaveTypeLabel(code),tone:'blue',source:'plan'};
    if(code==='BE') return {code,kind:'off',label:'Before employment',tone:'slate',source:'plan'};
    if(code==='MS') return {code,kind:'training',label:'Mentorship — outbreaks surveillance and HIV service delivery',tone:'gold',source:'plan'};
    if(code==='OFF'||code==='W') return {code,kind:'off',label:'At home',tone:'slate',source:'plan'};
    if(code==='UO') return {code,kind:'off',label:'Unattended off',tone:'slate',source:'plan'};
    if(code==='RBW') return {code,kind:'off',label:'Rest before work',tone:'slate',source:'plan'};

  }
  /* A blank cell in a plan that covers the day is not a missing answer — it is the
     answer. The person is at home: the plan drew the duty and left them off it, so
     they must not appear as day cover on the strength of their contract. Someone who
     has no row on that plan at all is in the same position — they are not on the
     duty that was drawn — so the plan speaks for them too. Only when no plan covers
     the day does the contract get to speak. */
  if(S.planCovers(iso)){
    const listed=!!S.planRowFor(staff,iso);
    return {code:'',kind:'off',label:'At home',tone:'slate',source:'plan',blank:!listed,
      note:listed?'blank cell on the working plan':'not on the published working plan'};
  }
  // No plan published for that day: fall back to the contract, clearly labelled.
  const dow=U.dow(iso);
  if(staff.weekendOnly) return dow>=5?{code:'DN',kind:'daynight',label:'On duty · day + night',tone:'teal',source:'pattern'}:{code:'OFF',kind:'off',label:'At home',tone:'slate',source:'pattern'};
  if(staff.pattern==='manager'){
    /* The manager is reserve cover: never on the grid, only called in when a
       weekday would otherwise be down to two people or fewer. */
    if(dow>=5) return {code:'OFF',kind:'off',label:'At home',tone:'slate',source:'pattern'};
    const peers=S.activeStaff().filter(s=>s.id!==staff.id && s.pattern!=='manager');
    const atHome=(s)=>{ if(s.weekendOnly) return true; if(s.pattern==='dayonly') return false; return false; };
    const available=peers.filter(s=>!atHome(s)).length;
    return available<=2
      ? {code:'D',kind:'day',label:'Reserve cover · day',tone:'teal',source:'pattern'}
      : {code:'OFF',kind:'off',label:'At home · reserve only',tone:'slate',source:'pattern'};
  }
  if(staff.pattern==='dayonly') return dow>=5?{code:'OFF',kind:'off',label:'At home',tone:'slate',source:'pattern'}:{code:'D',kind:'day',label:'On duty · day 08:00–17:00',tone:'teal',source:'pattern'};
  if(dow>=5) return {code:'OFF',kind:'off',label:'At home',tone:'slate',source:'pattern'};
  // weekday: the night block alternates every two days across eligible staff
  const eligible=S.activeStaff().filter(s=>!s.weekendOnly && s.nightPref!=='no' && (s.maxNights||0)>0);
  if(staff.nightPref!=='no' && eligible.length){
    const dayIndex=Math.floor(U.parseISO(iso)/86400000);
    const crew=eligible[(Math.floor(dayIndex/2))%eligible.length];
    if(crew && crew.id===staff.id) return {code:'N',kind:'night',label:'On duty · night 17:00–08:00',tone:'blue',source:'pattern'};
  }
  return {code:'D',kind:'day',label:'On duty · day 08:00–17:00',tone:'teal',source:'pattern'};
};
S.isOnDuty=function(who,iso){ const st=S.shiftState(who,iso); return st.kind==='day'||st.kind==='night'||st.kind==='daynight'; };
S.onDuty=function(iso){
  iso=iso||U.todayISO();
  const source=S.planCovers(iso)?'plan':'pattern', seenNames=new Set();
  return S.activeStaff().map(s=>({staff:s, state:S.shiftState(s,iso)})).filter(x=>S.isOnDuty(x.staff,iso))
    .filter(x=>{
      /* A legacy name-only plan, or an imported duplicate staff row, must not count
         the same printable roster name twice or trigger the 2C review. */
      const key=staffNameKey(x.staff.name); if(!key||seenNames.has(key)) return false;
      seenNames.add(key); return true;
    })
    .map(x=>({staff:x.staff, shift:x.state.label, kind:x.state.kind, code:x.state.code, source, since:x.state.kind==='night'?'17:00':'08:00', until:x.state.kind==='night'?'08:00':'17:00'}));
};
S.offDuty=function(iso){
  iso=iso||U.todayISO();
  return S.activeStaff().map(s=>({staff:s,state:S.shiftState(s,iso)})).filter(x=>x.state.kind==='off');
};

/* Laboratory services and weekly allocation (roster module). */
const DEFAULT_SERVICES=[
  {id:'svc1', name:'Reception', code:'REC', min:1, note:'Registration, accessioning, referral dispatch'},
  {id:'svc2', name:'Phlebotomy', code:'PHL', min:1, note:'Bleeding bay and sample collection'},
  {id:'svc3', name:'Hematology', code:'HAE', min:1, note:'CBC, ESR, malaria slides'},
  {id:'svc4', name:'Biochemistry', code:'BIO', min:1, note:'Glucose, creatinine, ALT, electrolytes'},
  {id:'svc5', name:'Serology', code:'SER', min:1, note:'HIV, syphilis, hepatitis'},
  {id:'svc6', name:'Parasitology', code:'PAR', min:1, note:'Stool, urine and malaria microscopy'},
  {id:'svc7', name:'TB/Molecular', code:'TBM', min:1, note:'GeneXpert MTB/RIF, TB culture, viral load'}
];
S.services=function(){ const db=S.db(); db.services=db.services||DEFAULT_SERVICES.map(x=>({...x})); return db.services; };
S.weekStart=function(iso){ const d=U.parseISO(iso||U.todayISO()); const dow=U.dow(U.isoLocal(d)); return U.addDays(U.isoLocal(d),-dow); };
S.weekDates=function(start){ return Array.from({length:7},(_,i)=>U.addDays(start,i)); };
S.unitWeek=function(start){ const db=S.db(); db.unitRosters=db.unitRosters||{}; if(!db.unitRosters[start]) db.unitRosters[start]={weekStart:start,assignments:{}}; const w=db.unitRosters[start]; w.assignments=w.assignments||{}; return w; };
S.unitNight=function(start,date){
  const w=S.db().unitRosters&&S.db().unitRosters[start];
  return (w&&w.night&&w.night[date])||'';
};
S.unitNightIsAuto=function(start,date){
  const w=S.db().unitRosters&&S.db().unitRosters[start];
  return !!(w&&w.nightAuto&&w.nightAuto[date]);
};
S.unitSetNight=function(start,date,name){
  const w=S.unitWeek(start); w.night=w.night||{};
  if(name) w.night[date]=name; else delete w.night[date];
  if(w.nightAuto) delete w.nightAuto[date];
  return w;
};
/* Who is on nights on a date. The working plan is the source of truth: a night code
   (N) or a day+night code (DN) names the person, and that name is what the roster
   shows. A hand-entered unit-roster override wins. Auto-generated weekly cover may
   fill a blank plan cell, but never hide an assignment already written in the plan;
   without a plan, the contract pattern is labelled so it is not mistaken for one. */
S.nightCover=function(iso){
  const start=S.weekStart(iso), manual=S.unitNight(start,iso), auto=S.unitNightIsAuto(start,iso);
  const validateOverride=name=>{
    if(S.codeFor(name,iso)==='UO') return {name:'',source:'uo-conflict',conflictName:name,code:''};
    if(S.trainingFor(name,iso)) return {name:'',source:'training-conflict',conflictName:name,code:''};
    return {name,source:auto?'auto':'manual',code:'N'};
  };
  if(manual&&!auto) return validateOverride(manual);
  const p=S.planForMonth(String(iso).slice(0,7));
  if(p&&(p.dates||[]).indexOf(iso)>=0){
    const di=p.dates.indexOf(iso);
    const nightRows=(p.staff||[]).filter(st=>{ const c=(st.codes||[])[di]; return c==='N'||c==='DN'; });
    const row=nightRows.find(st=>!S.trainingFor(st.name,iso));
    if(!row&&nightRows.length) return {name:'',source:'training-conflict',conflictName:nightRows[0].name,code:''};
    if(row) return {name:row.name, source:'plan', code:(row.codes||[])[di], staff:row.id?S.staffById(row.id):S.staffForWho(row.name,iso)||null};
    if(manual&&auto) return validateOverride(manual);
    return {name:'', source:'plan', code:''};
  }
  if(manual&&auto) return validateOverride(manual);
  const pat=S.activeStaff().find(st=>{ const k=S.shiftState(st,iso).kind; return k==='night'||k==='daynight'; });
  return pat?{name:pat.name, source:'pattern', code:'N', staff:pat}:{name:'', source:'none', code:''};
};
S.unitAssign=function(start,date,service){ const w=S.db().unitRosters&&S.db().unitRosters[start]; return w&&w.assignments&&w.assignments[date]?w.assignments[date][service]||'':''; };

S.eqaLatest=function(){
  const db=S.db(), byProg={};
  const orderKey=e=>{
    const date=String(e.reported||e.scorePublished||e.tested||e.delivered||'').trim();
    /* Explicit report dates outrank undated legacy rounds; the label is only a
       deterministic fallback when no record date was saved. */
    return date?'1|'+date:'0|'+String(e.code||'').trim();
  };
  (db.eqa||[]).forEach(e=>{
    if(!e||!e.program||S.eqaScoreOf(e)==null) return; /* pending rounds don't replace the last score */
    const cur=byProg[e.program];
    if(!cur||orderKey(e)>orderKey(cur)||(orderKey(e)===orderKey(cur)&&String(e.code||'')>String(cur.code||''))) byProg[e.program]=e;
  });
  return byProg;
};
S.compliance=function(){
  const list=S.db().checklist||[]; const tw=U.sum(list,c=>c.weight); const dw=U.sum(list.filter(c=>c.done),c=>c.weight);
  return { pct: tw? Math.round(dw/tw*100):0, done:list.filter(c=>c.done).length, total:list.length };
};
/* Final seven calendar days of the current July–June fiscal quarter. */
S.cqiQuarterWindow=function(iso){
 const d=U.parseISO(iso||U.todayISO());if(!d||isNaN(d.getTime()))return null;
 const endMonth=Math.floor(d.getMonth()/3)*3+3;
 const end=U.isoLocal(new Date(d.getFullYear(),endMonth,0));
 const start=U.addDays(end,-6);return {start,end,active:(iso||U.todayISO())>=start&&(iso||U.todayISO())<=end};
};
S.cqiQuarterReminder=function(iso){
 const day=iso||U.todayISO(),window=S.cqiQuarterWindow(day);
 if(!window||!window.active)return null;
 const pending=(S.db().cqiRecommendations||[]).filter(r=>!r.deleted&&r.status!=='Fully implemented');
 return pending.length?{start:window.start,end:window.end,count:pending.length}:null;
};
S.notifications=function(){
  const db=S.db(); const out=[]; const today=U.todayISO();
  const stats=S.sampleStats();
  if(stats.overdue) out.push({id:'n-overdue',group:'Operations',tone:'rose',title:stats.overdue+' referred samples past their TAT target',detail:'Open Referred Samples and triage by priority',ts:new Date(Date.now()-1000*60*12).toISOString(),href:'#/samples?filter=overdue',icon:'timer'});
  const low=S.stockOverview().filter(x=>x.low);
  low.slice(0,3).forEach(x=>out.push({id:'n-low-'+x.id,group:'Supply chain',tone:'amber',title:x.name+' below reorder threshold',detail:x.onHand+' '+x.unit+' on hand · '+Math.round(x.burn*10)/10+'/day burn',ts:new Date(Date.now()-1000*60*60*2).toISOString(),href:'#/stock',icon:'package'}));
  const exp=S.stockOverview().filter(x=>x.expiring).slice(0,2);
  exp.forEach(x=>out.push({id:'n-exp-'+x.id,group:'Supply chain',tone:'amber',title:x.name+' batch expires in '+U.daysBetween(today,x.nearest.expiry)+' days',detail:'Lot expires '+U.fmtDate(x.nearest.expiry)+' · qty '+x.nearest.qty,ts:new Date(Date.now()-1000*60*60*5).toISOString(),href:'#/stock?tab=expiry',icon:'alert-triangle'}));
  const pending=S.db().leaves.filter(l=>l.status==='Pending');
  if(pending.length) out.push({id:'n-leave',group:'People',tone:'blue',title:pending.length+' leave request'+(pending.length>1?'s':'')+' awaiting approval',detail:'Conflict check completed · no coverage block',ts:new Date(Date.now()-1000*60*60*8).toISOString(),href:'#/leave?tab=requests',icon:'calendar-clock'});
  /* Planned supervision surfaces as an upcoming live event, so a health centre
     visit never arrives unannounced. */
  const todayISO=U.todayISO();
  (S.db().pbfSchedule||[]).filter(sc=>sc.status==='scheduled'&&sc.plannedDate&&sc.plannedDate>=todayISO&&sc.plannedDate<=U.addDays(todayISO,45))
    .sort((a,b)=>String(a.plannedDate).localeCompare(String(b.plannedDate))).slice(0,4)
    .forEach(sc=>{ const inDays=U.daysBetween(todayISO,sc.plannedDate);
      out.push({id:'n-pbf-'+sc.id,group:'Quality',tone:inDays<=7?'amber':'blue',
        title:'Supervision due · '+sc.hcName,
        detail:(sc.quarter||'')+' '+(sc.fy||'')+' · '+(inDays===0?'today':inDays===1?'tomorrow':'in '+inDays+' days')+' · '+U.fmtDate(sc.plannedDate),
        ts:new Date(sc.plannedDate+'T08:00:00').toISOString(),href:'#/pbf',icon:'calendar-check'}); });
  const cqi=LS.auth&&LS.auth.can('edit')?S.cqiQuarterReminder(today):null;
  if(cqi)out.push({id:'n-cqi-quarter-'+cqi.end+'-'+today,group:'Quality',tone:'amber',title:'Review TB CQI recommendations',detail:cqi.count+' recommendation'+(cqi.count===1?'':'s')+' not fully implemented · quarter ends '+U.fmtDate(cqi.end),ts:U.nowISO(),href:'#/eqa?tab=cqi',icon:'clipboard-check'});
  const nc=S.realIncidents().filter(i=>i.status!=='Closed').slice(0,2);
  nc.forEach(i=>out.push({id:'n-'+i.id,group:'Quality',tone:i.severity==='Critical'?'rose':'blue',title:i.ref+' · '+i.title,detail:i.severity+' · owner '+i.owner+' · due '+U.fmtDate(i.due),ts:i.opened,href:'#/quality?tab=incidents',icon:'shield-alert'}));
  out.sort((a,b)=>String(b.ts).localeCompare(String(a.ts)));
  return out.map(n=>Object.assign(n,{read:(db.notifRead||[]).includes(n.id)}));
};
S.markNotifsRead=function(ids){ const db=S.db(); ids.forEach(id=>{ if(!db.notifRead.includes(id)) db.notifRead.push(id); }); S.save(); };
/* Live activity reads the referral register in both directions: a sample being
   registered and a result being released are separate events with separate
   timestamps, so the feed shows the same registered → resulted story the
   throughput chart draws. */
S.feed=function(){
  const db=S.db();
  const fromAudit=(db.audit||[]).slice(0,8).map(a=>({icon:a.action.startsWith('stock')?'package':a.action.startsWith('sample')?'flask-conical':a.action.startsWith('leave')?'calendar-clock':'check-circle', tone:a.action.includes('reject')?'rose':a.action==='sample.result'?'teal':a.action.startsWith('sample')?'gold':'gold', text:'<b>'+U.esc(a.actor||'System')+'</b> — '+U.esc(a.detail||a.action), ts:a.ts}));
  const ref=S.referredSamples();
  const resultDate=s=>s.resultDate||U.kigaliISO(U.parseKigaliDateTime(s.resultedAt));
  const registered=ref.filter(s=>String(s.collectionDate||'')>=U.addDays(U.todayISO(),-2)).slice(-5).reverse().map(s=>({
    icon:'flask-conical', tone:'gold',
    text:'<b>'+U.esc(s.sampleId)+'</b> registered · '+U.esc(s.test)+' · '+U.esc(s.priority)+' → '+U.esc(s.hospital||'referral'),
    ts:U.parseKigaliDateTime(s.collectionAt||s.collectionDate).toISOString()}));
  const resulted=ref.filter(s=>s.resultedAt && String(resultDate(s))>=U.addDays(U.todayISO(),-3)).slice(-5).reverse().map(s=>({
    icon:'check-circle', tone:'teal',
    text:'Result back on <b>'+U.esc(s.sampleId)+'</b> · '+U.esc(s.test)+' · '+U.esc(s.resultValue||'released'),
    ts:U.parseKigaliDateTime(s.resultedAt).toISOString()}));
  return fromAudit.concat(registered,resulted).sort((a,b)=>String(b.ts).localeCompare(String(a.ts))).slice(0,10);
};

/* ——— Backup / restore ——————————————————————— */
const RESTORE_PREFIX='labSystems.restore.', RESTORE_DB='labSystems.restore.points.v1', RESTORE_STORE='points';
let restoreSeq=0;
function restoreKey(){ return RESTORE_PREFIX+Date.now()+'.'+(++restoreSeq)+'-'+Math.random().toString(36).slice(2,8); }
function restoreKeys(){
  const out=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(key&&key.indexOf(RESTORE_PREFIX)===0) out.push(key);
  }
  return out;
}
function openRestoreDB(){
  if(!window.indexedDB) return Promise.reject(new Error('IndexedDB is not available'));
  return new Promise((resolve,reject)=>{
    let req;
    try{ req=window.indexedDB.open(RESTORE_DB,1); }
    catch(e){ reject(e); return; }
    req.onupgradeneeded=()=>{
      const db=req.result;
      if(!db.objectStoreNames.contains(RESTORE_STORE)) db.createObjectStore(RESTORE_STORE,{keyPath:'key'});
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error||new Error('Could not open the local backup store'));
    req.onblocked=()=>reject(new Error('The local backup store is busy in another tab'));
  });
}
function restoreDBRequest(mode,action){
  return openRestoreDB().then(db=>new Promise((resolve,reject)=>{
    let tx, req, result, settled=false;
    const finishError=e=>{
      if(settled) return;
      settled=true; try{db.close();}catch(_){}
      reject(e instanceof Error?e:new Error((e&&e.message)||'Local backup storage failed'));
    };
    try{ tx=db.transaction(RESTORE_STORE,mode); req=action(tx.objectStore(RESTORE_STORE)); }
    catch(e){ finishError(e); return; }
    if(req){
      req.onsuccess=()=>{ result=req.result; };
      req.onerror=()=>finishError(req.error||new Error('Local backup request failed'));
    }
    tx.oncomplete=()=>{
      if(settled) return;
      settled=true; try{db.close();}catch(_){} resolve(result);
    };
    tx.onerror=()=>finishError(tx.error||new Error('Local backup transaction failed'));
    tx.onabort=()=>finishError(tx.error||new Error('Local backup transaction was aborted'));
  }));
}
function restoreAt(raw){
  try{ const obj=JSON.parse(raw); return obj&&obj.at||''; }catch(e){ return ''; }
}
function backupListItem(key,raw,storage,at){
  return {key,at:at||restoreAt(raw),bytes:String(raw||'').length,storage};
}
S.restorePoints=async function(){
  const byKey={};
  try{
    const rows=await restoreDBRequest('readonly',store=>store.getAll());
    (rows||[]).forEach(row=>{ if(row&&typeof row.key==='string'&&typeof row.raw==='string')
      byKey[row.key]=backupListItem(row.key,row.raw,'backup database',row.at); });
  }catch(e){}
  try{
    restoreKeys().forEach(key=>{
      const raw=localStorage.getItem(key);
      if(raw!==null) byKey[key]=backupListItem(key,raw,'local storage');
    });
  }catch(e){}
  return Object.values(byKey).sort((a,b)=>String(b.at).localeCompare(String(a.at))||b.key.localeCompare(a.key));
};
S.restorePointData=async function(key){
  if(typeof key!=='string'||key.indexOf(RESTORE_PREFIX)!==0) throw new Error('Invalid restore point');
  let raw=null;
  try{ raw=localStorage.getItem(key); }catch(e){}
  if(raw===null){
    const row=await restoreDBRequest('readonly',store=>store.get(key));
    raw=row&&typeof row.raw==='string'?row.raw:null;
  }
  if(raw===null) throw new Error('Restore point not found');
  return JSON.parse(raw);
};
/* Move legacy localStorage restore points into IndexedDB without deleting the source
   until every copied value has been read back and verified byte-for-byte. This frees
   the small localStorage quota used by the live register while retaining every old
   snapshot in the browser's larger structured store. */
async function archiveLocalRestorePoints(){
  const keys=restoreKeys();
  for(const key of keys){
    const raw=localStorage.getItem(key);
    if(raw===null) continue;
    let row=await restoreDBRequest('readonly',store=>store.get(key));
    if(!row||row.raw!==raw){
      await restoreDBRequest('readwrite',store=>store.put({key,at:restoreAt(raw),raw}));
      row=await restoreDBRequest('readonly',store=>store.get(key));
    }
    if(!row||row.raw!==raw) throw new Error('A previous restore point could not be verified');
    localStorage.removeItem(key);
    if(localStorage.getItem(key)!==null) throw new Error('A verified restore point could not be moved out of local storage');
  }
}
S.createRestorePoint=async function(){
  if(!window.indexedDB) return S.restorePoint();
  try{
    await archiveLocalRestorePoints();
    S.save(true); // A failed local write does not affect the in-memory copy archived below.
    const key=restoreKey(), raw=JSON.stringify({at:U.nowISO(),db:S.db()});
    await restoreDBRequest('readwrite',store=>store.put({key,at:restoreAt(raw),raw}));
    const row=await restoreDBRequest('readonly',store=>store.get(key));
    if(!row||row.raw!==raw) throw new Error('Snapshot verification failed');
    return key;
  }catch(e){
    throw new Error('Could not save a verified local restore point. No data was replaced. '+((e&&e.message)||'Check browser storage and try again.'));
  }
};
S.exportJSON=function(){
  const db=S.db();
  const appVersion=LS.shell&&typeof LS.shell.version==='function'?LS.shell.version():'unknown';
  return JSON.stringify(Object.assign({},db,{meta:Object.assign({},db.meta,{exportedAt:U.nowISO(),appVersion})}),null,1);
};
S.importJSON=function(obj){
  if(!obj || !obj.staff || !obj.meta) throw new Error('Not a Lab Systems backup');
  const previous=DB, wasDirty=dirty;
  DB=normalize(obj);
  /* A copy pulled from the cloud — or read back from a backup file — may still carry
     the names an older build put on the samples. They are moved to the name store
     before the copy is written, so the document that travels stays clean. */
  try{ S.harvestNames(DB); }catch(e){}
  const saved=S.save(true)!==false;
  if(!saved){ DB=previous; dirty=wasDirty; redactedCache=null; return false; }
  S.emit('import');
  return true;
};
S.reset=function(){ const s=JSON.parse(JSON.stringify(window.LS_SEED)); DB=normalize(s); S.save(true); S.emit('reset'); };
S.restorePoint=function(){
  S.save(true);
  const key=restoreKey(), snapshot=JSON.stringify({at:U.nowISO(),db:S.db()});
  try{ localStorage.setItem(key,snapshot); if(localStorage.getItem(key)!==snapshot) throw new Error('Snapshot verification failed'); }
  catch(e){ throw new Error('Could not save a local restore point. Free storage or export the register before replacing data.'); }
  return key;
};
})();
