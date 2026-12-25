/* Month-to-month night-policy regression. Build each month in sequence so the
   next draft honors carry-forward assignments, keeps valid blocks together, and
   leaves unresolved weekdays open rather than assigning an unauthorized third night. */
const {boot,ok,done}=require('./env');

(async()=>{
  const {w,errors}=await boot('#/roster');
  const S=w.LS.store, U=w.LSU, db=S.db();
  const warmup='2026-08', lastMonth='2028-01';
  Object.keys(db.workingPlans||{}).forEach(key=>{
    if(key>=warmup&&key<=lastMonth) delete db.workingPlans[key];
  });

  const months=[]; let month=warmup;
  while(month<=lastMonth){
    months.push(month);
    month=U.monthKey(U.addDays(month+'-01',32));
  }
  const plans=[];
  months.forEach(key=>{
    const plan=S.buildPlan(key);
    plans.push({key,plan});
    db.workingPlans[key]={primary:plan,versions:[]};
  });

  const checked=plans.filter(({key})=>key>='2026-09'&&key<='2027-12');
  const from=checked[0].plan.dates[0];
  const through=checked[checked.length-1].plan.dates[checked[checked.length-1].plan.dates.length-1];
  const uncovered=[], duplicates=[], overlapping=new Map();
  checked.forEach(({key,plan})=>{
    plan.dates.forEach((iso,index)=>{
      const holders=plan.staff.filter(row=>['N','DN'].includes(row.codes[index]))
        .map(row=>row.name).sort();
      if(!holders.length) uncovered.push(key+' '+iso);
      if(holders.length>1) duplicates.push(key+' '+iso+' '+holders.join(', '));
      const entries=overlapping.get(iso)||[];
      entries.push({key,holders});
      overlapping.set(iso,entries);
    });
  });
  const disagreements=[];
  overlapping.forEach((entries,iso)=>{
    const baseline=JSON.stringify(entries[0].holders);
    if(entries.some(entry=>JSON.stringify(entry.holders)!==baseline))
      disagreements.push(iso+' '+entries.map(x=>x.key+':'+(x.holders.join('/')||'none')).join(' | '));
  });

  /* The August and January plans are boundary buffers for the target range. */
  const nightsByDate=new Map();
  plans.forEach(({plan})=>plan.dates.forEach((iso,index)=>{
    if(nightsByDate.has(iso)) return;
    nightsByDate.set(iso,plan.staff.filter(row=>['N','DN'].includes(row.codes[index]))
      .map(row=>row.name));
  }));
  const dates=[...nightsByDate.keys()].sort();
  const targetDates=dates.filter(iso=>iso>=from&&iso<=through);
  const weekendHoles=uncovered.filter(iso=>U.dow(iso)>=5);
  const isolated=[], overlong=[], unauthorizedThree=[];
  for(let i=0;i<dates.length;){
    const iso=dates[i], holders=nightsByDate.get(iso);
    if(holders.length!==1){ i++; continue; }
    const holder=holders[0]; let j=i+1;
    while(j<dates.length&&U.addDays(dates[j-1],1)===dates[j]){
      const next=nightsByDate.get(dates[j]);
      if(next.length!==1||next[0]!==holder) break;
      j++;
    }
    const runLength=j-i;
    if(dates[j-1]>=from&&iso<=through){
      if(runLength===1&&iso>=from&&iso<=through) isolated.push(iso+' '+holder);
      if(runLength>3) overlong.push(iso+' '+holder+' ('+runLength+' nights)');
      if(runLength===3&&holder!=='Patrick ISHIMWE'
        &&S.staffByName(holder)?.threeNightVolunteer!==true)
        unauthorizedThree.push(iso+' '+holder);
    }
    i=j;
  }

  const holidayViolations=[];
  const weekdayHolidays=(db.holidays||[]).filter(h=>h.date>=from&&h.date<=through
    &&U.dow(h.date)<5);
  weekdayHolidays.forEach(holiday=>{
    const entry=plans.find(({plan})=>plan.dates.includes(holiday.date));
    if(!entry){ holidayViolations.push(holiday.date+' absent from generated plans'); return; }
    const index=entry.plan.dates.indexOf(holiday.date);
    const dayWorkers=entry.plan.staff.filter(row=>['D','DN'].includes(row.codes[index]));
    const nightWorkers=entry.plan.staff.filter(row=>['N','DN'].includes(row.codes[index]));
    if(dayWorkers.length!==1||nightWorkers.length!==1||dayWorkers[0]?.name===nightWorkers[0]?.name){
      holidayViolations.push(holiday.date+' day '+dayWorkers.map(x=>x.name).join('/')
        +' night '+nightWorkers.map(x=>x.name).join('/'));
      return;
    }
    const holder=nightWorkers[0].name;
    let run=1, cursor=holiday.date;
    while(nightsByDate.get(U.addDays(cursor,-1))?.[0]===holder){
      cursor=U.addDays(cursor,-1); run++;
    }
    cursor=holiday.date;
    while(nightsByDate.get(U.addDays(cursor,1))?.[0]===holder){
      cursor=U.addDays(cursor,1); run++;
    }
    if(run<2||run>3) holidayViolations.push(holiday.date+' night block '+run);
  });

  const restrictedNightAssignments=[];
  ['Beatrice NGEZEKURE','Kelvin SAMAHANI'].forEach(name=>{
    plans.forEach(({key,plan})=>plan.staff.filter(row=>row.name===name).forEach(row=>
      row.codes.forEach((code,index)=>{
        if(['N','DN'].includes(code)&&plan.dates[index]>=from&&plan.dates[index]<=through)
          restrictedNightAssignments.push(key+' '+plan.dates[index]+' '+name);
      })
    ));
  });

  ok(checked.length===16,'the scan rebuilds all 16 target months in sequence');
  ok(uncovered.length<targetDates.length*0.1&&weekendHoles.length===0,
    'any unresolved night slots remain limited to weekdays for review, not auto-filled by unauthorized three-night blocks ('+
      uncovered.length+' dates: '+uncovered.slice(0,8).join('; ')+')');
  ok(duplicates.length===0,'no target date has duplicate night holders ('+duplicates.slice(0,8).join('; ')+')');
  ok(disagreements.length===0,'adjacent plans agree on every overlapping night ('+
    disagreements.slice(0,8).join('; ')+')');
  ok(isolated.length===0&&overlong.length===0,
    'night blocks across the continuous range are 2–3 nights ('+
      isolated.slice(0,5).concat(overlong.slice(0,5)).join('; ')+')');
  ok(unauthorizedThree.length===0,
    'only Patrick or a staff member with a recorded declaration gets an automatic three-night block ('+
      unauthorizedThree.slice(0,8).join('; ')+')');
  ok(holidayViolations.length===0,
    'weekday holidays have a distinct day worker and a 2–3-night holder ('+
      holidayViolations.slice(0,8).join('; ')+')');
  ok(restrictedNightAssignments.length===0,
    'Beatrice and Kelvin stay off all night assignments ('+
      restrictedNightAssignments.slice(0,5).join('; ')+')');
  ok(errors.length===0,'no console errors during the multi-month scan',errors.join(' | '));
  w.close();
  done('night-continuity');
})().catch(error=>{ console.error(error); process.exit(1); });
