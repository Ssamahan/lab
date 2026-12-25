const {boot,ok,done}=require('./env');

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
  const {w,errors,go}=await boot('#/roster',{now:'2027-04-19T12:00:00.000Z'});
  const S=w.LS.store, doc=w.document;
  const weeklyTab=doc.querySelector('[data-view="week"]');
  if(weeklyTab) weeklyTab.click();
  await wait(250);
  const patrick=S.staffByName('Patrick ISHIMWE');
  const legacyThreeNight=S.staffByName('Jean Paul NSENGIYUMVA');
  const dieudonne=S.staffByName('Dieudonne NIYIDUHABYOSE');
  const clickAuto=async()=>{
    const button=doc.querySelector('[data-auto-nights]');
    if(button) button.click();
    await wait(300);
  };
  const gotoNextWeek=async()=>{
    const button=doc.querySelector('[data-wknav="1"]');
    if(button) button.click();
    await wait(250);
  };

  /* Start on the week of 12 April, which has no saved working plan. */
  const previous=doc.querySelector('[data-wknav="-1"]');
  if(previous) previous.click();
  await wait(250);
  const april12='2027-04-12';
  await clickAuto();
  const defaultBlock=['2027-04-12','2027-04-13','2027-04-14']
    .map(iso=>S.unitNight(april12,iso));
  ok(defaultBlock.length===3&&defaultBlock.every(name=>name==='Patrick ISHIMWE'),
    'weekly auto nights give the default Monday–Wednesday three-night block to Patrick');
  ok(S.unitNightIsAuto(april12,'2027-04-12')
    &&S.nightCover('2027-04-12').source==='auto',
    'auto-generated weekly cover is tracked separately from a manual override');

  /* The old threeNight flag is legacy eligibility, not a volunteer declaration.
     With Patrick unavailable and no volunteer, the auto tool must leave the three
     weekdays open rather than fall back to Jean Paul or another eligible name. */
  patrick.maxNights=0;
  await clickAuto();
  ok(['2027-04-12','2027-04-13','2027-04-14'].every(iso=>!S.unitNight(april12,iso)),
    're-running auto nights removes its stale three-night block when Patrick is unavailable');
  await gotoNextWeek();
  const april19='2027-04-19', manualDate='2027-04-20';
  S.commit(db=>{
    db.unitRosters=db.unitRosters||{};
    db.unitRosters[april19]=db.unitRosters[april19]||{weekStart:april19,assignments:{}};
    db.unitRosters[april19].night=db.unitRosters[april19].night||{};
    db.unitRosters[april19].night[manualDate]=dieudonne.name;
  },{action:'test.manual-night-override',entity:'unitRosters',entityId:april19,
    detail:'Manual night override fixture'});
  await clickAuto();
  const manualCover=S.nightCover(manualDate);
  ok(manualCover.source==='manual'&&manualCover.name===dieudonne.name,
    'auto nights preserve an existing by-hand override for a non-default three-night holder');
  ok(!S.unitNight(april19,'2027-04-19')&&!S.unitNight(april19,'2027-04-21'),
    'without Patrick or a declaration, auto nights leave the other Mon–Wed slots open');
  ok(legacyThreeNight.threeNight===true&&legacyThreeNight.threeNightVolunteer!==true,
    'a legacy threeNight flag alone is not treated as a staff declaration');

  /* Record the explicit opt-in through the staff editor; it remains subject to the
     member’s consecutive-night cap and monthly night limit. */
  await go('#/staff');
  const personCard=doc.querySelector('[data-person="'+dieudonne.id+'"]');
  if(personCard) personCard.click();
  await wait(200);
  doc.querySelector('[data-edit-person]')?.click();
  await wait(200);
  const volunteerCheck=doc.querySelector('#sfThreeNightVolunteer');
  ok(!!volunteerCheck&&!volunteerCheck.checked,
    'the staff editor exposes a distinct, initially unchecked three-night declaration');
  if(volunteerCheck) volunteerCheck.checked=true;
  doc.querySelector('[data-save]')?.click();
  await wait(250);
  ok(dieudonne.threeNightVolunteer===true,
    'saving the staff declaration records explicit three-night consent');
  await go('#/roster?tab=week');
  await gotoNextWeek();
  const april26='2027-04-26';
  await clickAuto();
  const declaredBlock=['2027-04-26','2027-04-27','2027-04-28']
    .map(iso=>S.unitNight(april26,iso));
  ok(declaredBlock.length===3&&declaredBlock.every(name=>name===dieudonne.name),
    'a recorded declaration allows that eligible staff member to take the automatic three-night block');

  /* A single by-hand night is not blanket permission for Auto nights to extend an
     unconsenting member into a three-night run, even when the contract cap allows it. */
  const savedNightState=S.db().staff.map(st=>({st,maxNights:st.maxNights,
    maxConsecN:st.maxConsecN,threeNightVolunteer:st.threeNightVolunteer}));
  S.db().staff.forEach(st=>{st.maxNights=st.id===dieudonne.id?12:0;});
  dieudonne.maxConsecN=3;dieudonne.threeNightVolunteer=false;
  await gotoNextWeek();
  const may03='2027-05-03',manualWednesday='2027-05-05';
  S.commit(db=>{
    db.unitRosters=db.unitRosters||{};
    db.unitRosters[may03]=db.unitRosters[may03]||{weekStart:may03,assignments:{}};
    db.unitRosters[may03].night=db.unitRosters[may03].night||{};
    db.unitRosters[may03].night[manualWednesday]=dieudonne.name;
  },{action:'test.manual-night-boundary',entity:'unitRosters',entityId:may03,
    detail:'Manual night adjacent to proposed automatic cover'});
  await clickAuto();
  const autoBoundary=['2027-05-06','2027-05-07'].map(iso=>S.unitNight(may03,iso));
  ok(S.unitNight(may03,manualWednesday)===dieudonne.name&&autoBoundary.every(name=>!name),
    'Auto nights do not extend a hand-entered Wednesday into an unauthorized three-night Wed–Fri run despite a cap of three',
    JSON.stringify(autoBoundary));
  savedNightState.forEach(saved=>{
    saved.st.maxNights=saved.maxNights;saved.st.maxConsecN=saved.maxConsecN;
    if(saved.threeNightVolunteer===undefined) delete saved.st.threeNightVolunteer;
    else saved.st.threeNightVolunteer=saved.threeNightVolunteer;
  });
  ok(errors.length===0,'no console errors during three-night policy checks',errors.join(' | '));
  w.close();
  done('night-three-night-policy');
})().catch(error=>{ console.error(error); process.exit(1); });
