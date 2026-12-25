const {boot,ok,done}=require('./env');

function nightRuns(plan,row){
  const runs=[]; let start=-1;
  for(let i=0;i<plan.dates.length;i++){
    const isNight=row.codes[i]==='N'||row.codes[i]==='DN';
    if(isNight&&start<0) start=i;
    if(!isNight&&start>=0){ runs.push({start,end:i-1,len:i-start}); start=-1; }
  }
  if(start>=0) runs.push({start,end:plan.dates.length-1,len:plan.dates.length-start});
  return runs.map(r=>Object.assign(r,{from:plan.dates[r.start],to:plan.dates[r.end]}));
}
function codeAt(plan,name,iso){
  const row=plan.staff.find(r=>r.name===name), i=plan.dates.indexOf(iso);
  return row&&i>=0?row.codes[i]:'';
}

(async()=>{
  const {w,errors}=await boot('#/roster');
  const S=w.LS.store,U=w.LSU;
  const names={
    kelvin:'Kelvin SAMAHANI',beatrice:'Beatrice NGEZEKURE',patrick:'Patrick ISHIMWE',
    weekend:'Aurelie YANSONEYE'
  };
  const db=S.db();
  const kelvin=db.staff.find(s=>s.name===names.kelvin);
  const beatrice=db.staff.find(s=>s.name===names.beatrice);
  ok(kelvin&&kelvin.nightPref==='no','Kelvin’s stored preference excludes night shifts');
  ok(beatrice&&beatrice.nightPref==='no','Beatrice’s stored preference excludes night shifts');

  const march=S.buildPlan('2027-03');
  const restricted=march.staff.filter(r=>r.name===names.kelvin||r.name===names.beatrice);
  ok(restricted.length===2&&restricted.every(r=>r.codes.every(c=>c!=='N'&&c!=='DN')),
    'Kelvin and Beatrice receive no night assignments in the generated plan');

  const weekdayHolidays=march.dates.filter(iso=>S.holiday(iso)&&U.dow(iso)<5);
  const holidayLoad={}, marchHolidayLoad={};
  weekdayHolidays.forEach(iso=>{
    const i=march.dates.indexOf(iso);
    const day=march.staff.filter(r=>r.codes[i]==='D'||r.codes[i]==='DN');
    const night=march.staff.filter(r=>r.codes[i]==='N'||r.codes[i]==='DN');
    const distinct=day.length===1&&night.length===1&&day[0].name!==night[0].name;
    ok(distinct,iso+' has one day worker and a different night worker ('+
      day.map(r=>r.name.split(' ')[0]).join(', ')+' / '+night.map(r=>r.name.split(' ')[0]).join(', ')+')');
    if(day.length===1){
      holidayLoad[day[0].name]=(holidayLoad[day[0].name]||0)+1;
      if(iso.slice(0,7)==='2027-03')marchHolidayLoad[day[0].name]=(marchHolidayLoad[day[0].name]||0)+1;
    }
    if(night.length===1){
      holidayLoad[night[0].name]=(holidayLoad[night[0].name]||0)+1;
      if(iso.slice(0,7)==='2027-03')marchHolidayLoad[night[0].name]=(marchHolidayLoad[night[0].name]||0)+1;
    }
    if(night.length===1){
      const block=nightRuns(march,night[0]).find(run=>run.start<=i&&run.end>=i);
      ok(!!block&&block.len>=2&&block.len<=3,iso+' night belongs to a 2–3 consecutive-night block');
    }
    if(iso<='2027-03-31'&&day.length===1){
      const record=(march.meta.holidayCompOffs||[]).find(x=>x.name===day[0].name&&x.earnedOn===iso);
      const rest=record&&record.date;
      ok(!!record&&!record.pending&&!!rest&&U.dow(rest)<5&&!S.holiday(rest),
        day[0].name.split(' ')[0]+' receives a working-day holiday rest for '+iso);
      ok(['OFF','RBW'].includes(codeAt(march,day[0].name,rest)),
        'the compensatory day is shown as rest on '+rest);
    }
  });
  const holidayShares=Object.values(holidayLoad),marchShares=Object.values(marchHolidayLoad);
  ok(marchShares.length>0&&Math.max(...marchShares)-Math.min(...marchShares)<=1,
    'March public-holiday day/night duties rotate evenly ('+
      Object.entries(marchHolidayLoad).map(([n,v])=>n.split(' ')[0]+' '+v).join(', ')+')');
  ok(holidayShares.length>0&&Math.max(...holidayShares)-Math.min(...holidayShares)<=2,
    'the consecutive April holiday block keeps the full preview close to even ('+
      Object.entries(holidayLoad).map(([n,v])=>n.split(' ')[0]+' '+v).join(', ')+')');
  ok(!(march.meta.holidayCompOffs||[]).some(x=>x.name===names.weekend),
    'the weekend-only technologist is not given a holiday compensatory weekday');

  ok(['2027-03-01','2027-03-02','2027-03-03'].every(iso=>
    !march.staff.some(row=>['N','DN'].includes(codeAt(march,row.name,iso)))),
    'when Patrick is on leave and nobody else has opted in, the three-night block stays open');
  const aprilDefault=S.buildPlan('2027-04');
  const aprilMonWed=aprilDefault.staff.filter(row=>
    ['2027-04-12','2027-04-13','2027-04-14'].every(iso=>codeAt(aprilDefault,row.name,iso)==='N'));
  const aprilThuFri=aprilDefault.staff.filter(row=>
    ['2027-04-15','2027-04-16'].every(iso=>codeAt(aprilDefault,row.name,iso)==='N'));
  ok(aprilMonWed.length===1&&aprilThuFri.length===1
    &&aprilMonWed[0].name!==aprilThuFri[0].name,
    'the regular Monday–Wednesday block and Thursday–Friday block go to different staff');
  const monWedHolder=aprilMonWed[0]?.name;
  ok(!!monWedHolder&&['2027-04-15','2027-04-16'].every(iso=>codeAt(aprilDefault,monWedHolder,iso)==='OFF')
    &&['2027-04-17','2027-04-18'].every(iso=>codeAt(aprilDefault,names.weekend,iso)==='DN')
    &&['D','N','DN'].includes(codeAt(aprilDefault,monWedHolder,'2027-04-19')),
    'after Monday–Wednesday nights, the worker rests Thursday–Friday, the weekend rota covers, and they return Monday');
  const patRuns=nightRuns(march,march.staff.find(r=>r.name===names.patrick));
  const wedFri=patRuns.filter(r=>r.len===3&&U.dow(r.from)===2&&r.from.slice(0,7)==='2027-03');
  ok(wedFri.length===1&&wedFri[0].from==='2027-03-17'&&wedFri[0].to==='2027-03-19',
    'Patrick uses the Wednesday–Friday alternative once in March when leave blocks Monday–Wednesday');
  ok(['2027-03-22','2027-03-23','2027-03-24'].every(iso=>codeAt(march,names.patrick,iso)==='N')
    &&codeAt(march,names.patrick,'2027-03-25')!=='N',
    'when available, Patrick takes Monday–Wednesday and another staff member takes Thursday–Friday');
  const weekdayThreeBlocks=march.staff.flatMap(row=>nightRuns(march,row)
    .filter(run=>run.len===3&&U.dow(run.from)<5&&run.from.slice(0,7)==='2027-03')
    .map(()=>row.name));
  ok(weekdayThreeBlocks.length>0&&weekdayThreeBlocks.every(name=>name===names.patrick),
    'Patrick alone receives automatic three-night weekday blocks unless another person opts in ('+
      [...new Set(weekdayThreeBlocks)].map(n=>n.split(' ')[0]).join(', ')+')');
  const marchLast=march.dates[march.dates.length-1];
  const singleRuns=march.staff.flatMap(row=>nightRuns(march,row)
    .filter(run=>run.len===1&&run.from!==marchLast)
    .map(run=>row.name+' '+run.from));
  ok(singleRuns.length===0,'the March draft assigns no isolated one-night blocks except its final carry-forward night'+
    (singleRuns.length?' ('+singleRuns.join(', ')+')':''));

  w.eval("LS.store.commit(d=>{ d.leaves.push({id:'test-patrick-wedfri-1',staffId:'s5',type:'AL',from:'2027-06-14',to:'2027-06-15',status:'Planned'},{id:'test-patrick-wedfri-2',staffId:'s5',type:'AL',from:'2027-06-21',to:'2027-06-22',status:'Planned'}); },{action:'test.patrick.wedfri'});");
  const june=S.buildPlan('2027-06');
  const junePatrick=june.staff.find(r=>r.name===names.patrick);
  const juneWedFri=nightRuns(june,junePatrick).filter(r=>r.len===3&&U.dow(r.from)===2&&r.from.slice(0,7)==='2027-06');
  ok(juneWedFri.length===1&&juneWedFri[0].from==='2027-06-16'&&juneWedFri[0].to==='2027-06-18',
    'Patrick’s Wednesday–Friday alternative is limited to once in a month even when two weeks are constrained');
  const monTueHolder=june.staff.find(row=>codeAt(june,row.name,'2027-06-14')==='N'
    &&codeAt(june,row.name,'2027-06-15')==='N');
  ok(!!monTueHolder&&codeAt(june,monTueHolder.name,'2027-06-16')==='OFF'
    &&codeAt(june,monTueHolder.name,'2027-06-17')==='OFF'
    &&codeAt(june,monTueHolder.name,'2027-06-18')==='D',
    'after Monday–Tuesday nights, the worker rests Wednesday–Thursday and returns Friday');

  const dieudonne=db.staff.find(s=>s.name==='Dieudonne NIYIDUHABYOSE');
  const actualPatrick=db.staff.find(s=>s.name===names.patrick);
  const savedPatrickMax=actualPatrick&&actualPatrick.maxNights;
  const savedVolunteer=dieudonne&&dieudonne.threeNightVolunteer;
  const savedMarchPlan=db.workingPlans['2027-03'];
  if(actualPatrick) actualPatrick.maxNights=0;
  if(dieudonne) dieudonne.threeNightVolunteer=true;
  delete db.workingPlans['2027-03'];
  const optedInApril=S.buildPlan('2027-04');
  const optedInThreeBlocks=optedInApril.staff.flatMap(row=>nightRuns(optedInApril,row)
    .filter(run=>run.len===3&&U.dow(run.from)<5&&run.from.slice(0,7)==='2027-04')
    .map(()=>row.name));
  ok(!!dieudonne&&optedInThreeBlocks.length>0
    &&optedInThreeBlocks.every(name=>name===dieudonne.name),
    'a staff declaration allows that person to receive three-night blocks when Patrick is unavailable ('+
      [...new Set(optedInThreeBlocks)].map(n=>n.split(' ')[0]).join(', ')+')');
  if(actualPatrick) actualPatrick.maxNights=savedPatrickMax;
  if(dieudonne){ if(savedVolunteer===undefined) delete dieudonne.threeNightVolunteer;
    else dieudonne.threeNightVolunteer=savedVolunteer; }
  if(savedMarchPlan) db.workingPlans['2027-03']=savedMarchPlan;
  else delete db.workingPlans['2027-03'];

  const trainees=['Kelvin SAMAHANI','Patrick ISHIMWE'].map(name=>S.staffByName(name));
  S.db().trainings.push({id:'test-training-jan2027',title:'Test scheduled training',
    start:'2027-01-10',end:'2027-01-15',status:'scheduled',attendees:trainees.map(person=>person.id)});
  const savedJanuary={label:'Existing January plan',dates:['2027-01-10'],staff:[
    {id:trainees[0].id,name:trainees[0].name,codes:['D']}
  ],meta:{official:true}};
  S.db().workingPlans['2027-01']={primary:savedJanuary,versions:[]};
  const savedJanuaryBefore=JSON.stringify(savedJanuary);
  const december=S.buildPlan('2026-12');
  S.db().workingPlans['2026-12']={primary:december,versions:[]};
  const carryDate='2027-01-04',carryIndex=december.dates.indexOf(carryDate);
  const leaveConflict=december.staff.find(row=>['D','N'].includes(row.codes[carryIndex]));
  if(leaveConflict){
    const person=S.db().staff.find(st=>st.id===leaveConflict.id);
    S.db().leaves.push({id:'test-carry-leave-overlay',staffId:person.id,type:'AL',
      from:carryDate,to:carryDate,status:'Planned'});
  }
  const january=S.buildPlan('2027-01');
  const carryChanges=[];
  ['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06','2027-01-07']
    .forEach(iso=>{
      const pi=december.dates.indexOf(iso),ji=january.dates.indexOf(iso);
      december.staff.forEach(previous=>{
        const current=january.staff.find(row=>row.id===previous.id||row.name===previous.name);
        if(pi>=0&&ji>=0&&current&&(previous.codes[pi]||'')!==(current.codes[ji]||''))
          carryChanges.push(iso+' '+previous.name);
      });
    });
  ok(carryChanges.length===0,
    'January 1–7 carries every December cell unchanged, including blanks ('+carryChanges.join(', ')+')');
  ok(!leaveConflict||codeAt(january,leaveConflict.name,carryDate)===leaveConflict.codes[carryIndex],
    'a later leave overlay does not repaint a date already owned by the December plan');
  ok(trainees.every(person=>['2027-01-10','2027-01-11','2027-01-12','2027-01-13','2027-01-14','2027-01-15']
    .every(iso=>codeAt(january,person.name,iso)==='TR')),
    'a new January draft records Kelvin and Patrick as TR for every scheduled training day');
  ok(trainees.every(person=>!['2027-01-10','2027-01-11','2027-01-12','2027-01-13','2027-01-14','2027-01-15']
    .some(iso=>['D','N','DN'].includes(codeAt(january,person.name,iso)))),
    'training attendees receive no day or night duty during the recorded session');
  ok(JSON.stringify(S.db().workingPlans['2027-01'].primary)===savedJanuaryBefore,
    'generating the training-aware draft leaves the already saved January plan unchanged');
  const newYearIndex=january.dates.indexOf('2027-01-01');
  const newYearDayWorkers=january.staff.filter(r=>r.codes[newYearIndex]==='D');
  const newYearNightWorkers=january.staff.filter(r=>r.codes[newYearIndex]==='N');
  const newYearDay=newYearDayWorkers[0],newYearNight=newYearNightWorkers[0];
  ok(newYearDayWorkers.length===1&&newYearNightWorkers.length===1
    &&newYearDay.name!==newYearNight.name,
    'the carried New Year weekday holiday has one day worker and a different night worker');
  ok(january.dates[newYearIndex-1]==='2026-12-31'&&newYearDay&&newYearNight
    &&newYearDay.name!==newYearNight.name,
    'a holiday on the first of the month is bridged by the preceding night');
  ok(newYearNight&&codeAt(january,newYearNight.name,'2026-12-31')==='N',
    'New Year’s night is attached to the same holder’s preceding consecutive night');
  const newYearRest=(january.meta.holidayCompOffs||[]).find(x=>x.earnedOn==='2027-01-01'&&x.name===newYearDay?.name);
  ok(!!newYearRest&&!!newYearRest.date&&U.dow(newYearRest.date)<5&&!S.holiday(newYearRest.date)
    &&['OFF','RBW'].includes(codeAt(january,newYearDay.name,newYearRest.date)),
    'the New Year day worker receives a working-day compensatory rest');

  w.eval("LS.store.commit(d=>{ d.workingPlans['2027-03']={primary:LS.store.buildPlan('2027-03'),versions:[]}; },{action:'test.holiday.comp'});");
  const marchTail=S.planFor('2027-03').primary;
  const april=S.buildPlan('2027-04');
  const tailDate=marchTail.dates[marchTail.dates.length-1];
  const tailHolder=marchTail.staff.find(r=>r.codes[marchTail.dates.length-1]==='N');
  const continuedRun=tailHolder&&nightRuns(april,april.staff.find(r=>r.name===tailHolder.name))
    .find(run=>run.from<=tailDate&&run.to>=tailDate);
  ok(!!continuedRun&&continuedRun.len>=2&&continuedRun.len<=3,
    'the final preview night continues as a real 2–3-night block in the next plan ('+
      (continuedRun?continuedRun.from+'–'+continuedRun.to:'no continuation')+')');
  const carriedRests=(april.meta.holidayCompOffs||[]).filter(x=>
    ['2027-04-07','2027-04-08','2027-04-09'].includes(x.earnedOn));
  ok(carriedRests.length===3&&carriedRests.every(x=>!x.pending&&!!x.date),
    'carried weekday holiday duties receive their compensatory days in the next plan');
  ok(carriedRests.every(x=>['OFF','RBW'].includes(codeAt(april,x.name,x.date))),
    'each carried holiday compensation is written into the following plan');

  ok(errors.length===0,'no console errors during the rule checks',errors.join(' | '));
  done('night-block-rules');
})();
