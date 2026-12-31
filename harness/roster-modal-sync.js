'use strict';
/* A first shared-register refresh can land while roster dialogs are open. Keep both
   the Working Plan revision form and a staff shift picker usable through that refresh. */
const assert=require('node:assert/strict');
const {boot}=require('./env');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const clone=value=>JSON.parse(JSON.stringify(value));

(async()=>{
  const {w,dom,go,errors}=await boot('#/roster?month=2031-05&tab=grid');
  try{
    const d=w.document,S=w.LS.store,SY=w.LS.sync,month='2031-05';
    SY.stopLive();
    SY.configured=()=>false; // keep this synthetic refresh isolated from network polling
    const dates=Array.from({length:7},(_,i)=>month+'-'+String(13+i).padStart(2,'0'));
    S.db().workingPlans[month]={primary:{dates,staff:[
      {id:'modal-plan-editor',name:'Working Plan Editor',codes:Array(dates.length).fill('')},
      {id:'modal-shift-editor',name:'Shift Editor',codes:['D',...Array(dates.length-1).fill('')]}
    ],meta:{draft:true}},versions:[]};
    await go('#/roster?month='+month+'&tab=grid');
    let routeCalls=0;
    const route=w.LS.shell.route;
    w.LS.shell.route=function(){ routeCalls++; return route.apply(this,arguments); };

    let refreshNumber=0;
    async function syncWhileOpen(modal,blurTo){
      const started=Date.now(),routesBefore=routeCalls,remote=clone(S.db());
      remote.settings=Object.assign({},remote.settings||{},{labName:'Modal sync fixture '+(++refreshNumber)});
      const refresh=new Promise((resolve,reject)=>setTimeout(()=>{
        SY.applyRemote({data:remote,revision:700+refreshNumber,updated_at:new Date().toISOString(),updated_by:'synthetic sync fixture'})
          .then(resolve,reject);
      },1200));
      await wait(1450);
      await refresh;
      if(blurTo) blurTo.focus(); // exercise the focusout/deferred-redraw path in the form dialog
      await wait(100);
      const remainder=2300-(Date.now()-started);
      if(remainder>0) await wait(remainder);
      assert(Date.now()-started>=2200,'the modal was observed beyond the reported two-second window');
      assert(modal.isConnected,'a shared refresh must not route away from an open roster dialog');
      assert.equal(routeCalls,routesBefore,'the screen does not reroute while a roster dialog is open');
      assert(d.body.classList.contains('modal-open'),'the open layer is visible to the sync refresh guard');
    }

    // The Working Plan revision form has editable fields, so blur its focused field
    // after sync to exercise the exact path that used to reroute the page.
    d.querySelector('[data-revision]').click();
    await wait(90);
    const revisionModal=d.querySelector('#layer .modal');
    assert(revisionModal&&revisionModal.querySelector('#revisionDetail'),'Working Plan revision dialog opened');
    const detail=revisionModal.querySelector('#revisionDetail');
    detail.value='Saved after a shared refresh';
    detail.focus();
    const saveRevision=revisionModal.querySelector('[data-revision-save]');
    await syncWhileOpen(revisionModal,saveRevision);
    const routesBeforeRevisionSave=routeCalls;
    saveRevision.click();
    await wait(450);
    assert(routeCalls>routesBeforeRevisionSave,'the deferred screen refresh runs after the revision dialog closes');
    assert.equal(S.db().workingPlans[month].primary.meta.revisions.length,1,'revision details save against the refreshed plan');
    assert.equal(S.db().workingPlans[month].primary.meta.revisions[0].detail,'Saved after a shared refresh','the entered details are retained');
    assert.equal(d.querySelectorAll('#layer .modal').length,0,'saving the revision closes its dialog as intended');
    assert(!d.body.classList.contains('modal-open'),'closing the last dialog releases the sync guard');
    assert(!d.body.classList.contains('scroll-lock'),'closing the last dialog releases the page scroll lock');

    // A shift cell uses the same shared modal layer but has no editable input to keep
    // focus in it; the old missing guard therefore closed this dialog on the first pull.
    const p=S.planForMonth(month),si=p.staff.findIndex(row=>row.name==='Shift Editor'),di=p.dates.indexOf(dates[0]);
    assert(si>=0&&di>=0,'synthetic staff row and plan date exist');
    const cell=d.querySelector('[data-cell="'+si+'-'+di+'"]');
    assert(cell,'editable staff shift cell is rendered');
    cell.click();
    await wait(90);
    const shiftModal=d.querySelector('#layer .modal');
    assert(shiftModal&&shiftModal.querySelector('[data-code="OFF"]'),'staff shift editor opened');
    await syncWhileOpen(shiftModal);
    const routesBeforeShiftSave=routeCalls;
    shiftModal.querySelector('[data-code="OFF"]').click();
    await wait(450);
    assert(routeCalls>routesBeforeShiftSave,'the deferred screen refresh runs after the shift dialog closes');
    assert.equal(S.planForMonth(month).staff[si].codes[di],'OFF','the intended shift edit saves after refresh');
    assert.equal(d.querySelectorAll('#layer .modal').length,0,'saving the shift closes its dialog as intended');
    assert(!d.body.classList.contains('modal-open'),'the shift dialog releases the sync guard');
    assert(!d.body.classList.contains('scroll-lock'),'the shift dialog releases page scrolling');
    assert(!errors.length,'no runtime errors',errors.join(' | '));
    console.log('roster-modal-sync: Working Plan revision and staff shift dialogs survive a first shared refresh, save correctly, and close through their intended actions');
  }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
