/* Regression coverage for offline PBF/sample drafts and user-controlled SW updates. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {indexedDB}=require('fake-indexeddb');
const {boot,ok,done}=require('./env');
const tick=ms=>new Promise(resolve=>setTimeout(resolve,ms||150));
function click(el,w){
  assert(el,'expected a clickable element');
  el.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true}));
}
function input(el,value,w){
  assert(el,'expected an input control');
  el.value=value;
  el.dispatchEvent(new w.Event('input',{bubbles:true}));
}
function blurToBody(w){
  const doc=w.document;
  if(doc.activeElement&&doc.activeElement.blur) doc.activeElement.blur();
  doc.body.tabIndex=-1;doc.body.focus();
}
async function waitFor(test,label,timeout=3500){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    if(test()) return;
    await tick(25);
  }
  throw new Error('Timed out waiting for '+label);
}
async function waitForAsync(test,label,timeout=3500){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    if(await test()) return;
    await tick(25);
  }
  throw new Error('Timed out waiting for '+label);
}
async function openNewVisit(w){
  const doc=w.document;
  const button=doc.querySelector('[data-new-visit]');
  click(button,w);
  await waitFor(()=>doc.querySelector('.modal-scrim #pvRec'),'PBF visit form');
  await tick(30);
}
async function openSample(w,id){
  const doc=w.document;
  const row=doc.querySelector('#smpBody [data-row="'+id+'"]');
  click(row,w);
  await waitFor(()=>doc.querySelector('.drawer #resWhen'),'sample result panel');
  await tick(30);
}

(async()=>{
  const {w,go,errors}=await boot('#/pbf',{seed(window){ window.indexedDB=indexedDB; }});
  const doc=w.document, S=w.LS.store, SY=w.LS.sync, drafts=w.LS.formDrafts;
  const userId=w.LS.auth.user.id;
  let routeCalls=0;
  const originalRoute=w.LS.shell.route;
  w.LS.shell.route=function(){ routeCalls++; return originalRoute.apply(this,arguments); };

  /* Anonymous polling is denied without disturbing a blurred PBF modal. */
  await openNewVisit(w);
  const pbfRec=doc.querySelector('#pvRec');
  input(pbfRec,'Keep this visit open while sync checks run.',w);
  blurToBody(w);
  const pbfKey='pbf.visit:'+userId+':new';
  assert.equal(await drafts.flushAll(),true,'PBF draft flush should succeed');
  const deniedPoll=await SY.visitorSync();
  ok(!deniedPoll.ok&&/sign in/i.test(deniedPoll.reason),'the retired anonymous poll fails closed');
  ok(!!doc.querySelector('.modal-scrim #pvRec')&&pbfRec.value==='Keep this visit open while sync checks run.','denied anonymous polling preserves a blurred PBF form');

  /* A verified remote refresh must wait until the editable layer is closed. The
     transport is mocked by applying a fixture directly; no live register is touched. */
  SY.setState({lastRevision:31,lastRemoteAt:'2026-10-19T10:00:00.000Z'});
  const pbfRemote=JSON.parse(JSON.stringify(S.db()));
  pbfRemote.meta=pbfRemote.meta||{};pbfRemote.meta.formDraftProbe='pbf-pull';
  const beforeChangedRoute=routeCalls;
  const pulled=await SY.applyRemote({data:pbfRemote,revision:32,updated_at:'2026-10-20T10:00:00.000Z',updated_by:'mock remote'});
  ok(pulled,'authenticated remote fixture applies successfully');
  ok(!!doc.querySelector('.modal-scrim #pvRec')&&doc.querySelector('#pvRec').value==='Keep this visit open while sync checks run.','changed revision keeps the blurred PBF form open');
  ok(routeCalls===beforeChangedRoute,'remote refresh defers routing while a layer is open');
  ok(SY.state().lastRevision===32,'remote revision is recorded even while screen refresh is deferred');

  click(doc.querySelector('.modal-scrim [data-close]'),w);
  await waitFor(()=>!doc.querySelector('.modal-scrim'),'PBF layer close');
  await tick(350);
  ok(routeCalls>beforeChangedRoute,'closing the UI layer resumes the deferred route refresh');
  assert.equal(await drafts.flushAll(),true,'closed PBF form draft flush succeeds');
  const savedPbfDraft=await drafts.read(pbfKey);
  ok(savedPbfDraft&&savedPbfDraft.fields['id:pvRec'].value==='Keep this visit open while sync checks run.','blurred PBF values are stored locally after close');

  /* Reopen and explicitly restore; then verify Continue current discards that recovery. */
  await openNewVisit(w);
  await waitFor(()=>!!doc.querySelector('.modal-scrim [data-draft-restore]'),'PBF restore offer');
  click(doc.querySelector('.modal-scrim [data-draft-restore]'),w);
  await tick(40);
  ok(doc.querySelector('#pvRec').value==='Keep this visit open while sync checks run.','PBF draft restores into the reopened form');
  click(doc.querySelector('.modal-scrim [data-close]'),w);
  await waitFor(()=>!doc.querySelector('.modal-scrim'),'restored PBF form close');
  await openNewVisit(w);
  await waitFor(()=>!!doc.querySelector('.modal-scrim [data-draft-continue]'),'second PBF restore offer');
  click(doc.querySelector('.modal-scrim [data-draft-continue]'),w);
  await waitForAsync(async()=>!(await drafts.read(pbfKey)),'Continue current removes the old PBF draft');
  ok(!(await drafts.read(pbfKey)),'Continue current clears the saved PBF draft');
  click(doc.querySelector('.modal-scrim [data-close]'),w);
  await waitFor(()=>!doc.querySelector('.modal-scrim'),'PBF form close after discarding draft');

  /* A failed persistence must keep the PBF visit draft. Retrying the same form must
     update one stable visit rather than create duplicates. */
  await openNewVisit(w);
  click(doc.querySelector('.modal-scrim [data-all-max]'),w);
  input(doc.querySelector('#pvRec'),'Completed visit recommendation.',w);
  await drafts.flushAll();
  const countBeforeSave=S.db().pbfVisits.length;
  const originalPersist=S._persist;
  S._persist=()=>false;
  click(doc.querySelector('.modal-scrim [data-save]'),w);
  await tick(80);
  ok(!!doc.querySelector('.modal-scrim #pvRec'),'failed PBF persistence leaves the form open');
  ok((await drafts.read(pbfKey))?.fields['id:pvRec'].value==='Completed visit recommendation.','failed PBF persistence keeps its draft');
  S._persist=originalPersist;
  click(doc.querySelector('.modal-scrim [data-save]'),w);
  await waitFor(()=>!doc.querySelector('.modal-scrim'),'successful PBF save');
  await tick(50);
  ok(S.db().pbfVisits.length===countBeforeSave+1,'retrying the visit save creates one record');
  assert.equal(await drafts.read(pbfKey),null,'successful PBF save clears its local draft');

  /* Prepare a fully received sample with a numeric referred test, then open its result
     drawer, blur it, and pull a changed revision through the same mocked sync path. */
  await go('#/samples');
  const sampleId=S.db().samples[0].id;
  S.commit(db=>{
    const sample=db.samples.find(x=>x.id===sampleId);
    sample.test='Serum Creatinine';sample.testCode='CRE';sample.status='Testing';
    sample.receivedAt=new Date(Date.now()-60*60*1000).toISOString();sample.receivedBy='Test reception';
    sample.resultValue='';sample.resultedAt=null;sample.resultDate=null;sample.resultBy='';sample.resultComment='';
    delete sample.resultedAt;delete sample.resultDate;delete sample.resultComment;
  },{action:'test.form-draft-sample',entity:'samples',entityId:sampleId,detail:'isolated draft fixture'});
  await go('#/samples');
  const sample=S.db().samples.find(x=>x.id===sampleId);
  const sampleKey='sample.result:'+userId+':'+sampleId;
  await openSample(w,sampleId);
  input(doc.querySelector('#resVal'),'77',w);
  input(doc.querySelector('#resNote'),'Repeat after quality control.',w);
  blurToBody(w);
  assert.equal(await drafts.flushAll(),true,'sample result draft flush should succeed');
  const deniedSamplePoll=await SY.visitorSync();
  ok(!deniedSamplePoll.ok&&/sign in/i.test(deniedSamplePoll.reason),'anonymous sample polling is also denied');
  SY.setState({lastRevision:41,lastRemoteAt:'2026-10-20T11:00:00.000Z'});
  const sampleRemote=JSON.parse(JSON.stringify(S.db()));
  sampleRemote.meta.formDraftProbe='sample-pull';
  const sampleRouteBefore=routeCalls;
  const samplePulled=await SY.applyRemote({data:sampleRemote,revision:42,updated_at:'2026-10-20T11:30:00.000Z',updated_by:'mock remote'});
  ok(samplePulled,'the authenticated sample refresh fixture applies successfully');
  ok(!!doc.querySelector('.drawer #resVal')&&doc.querySelector('#resVal').value==='77','changed revision preserves blurred sample result input');
  ok(doc.querySelector('#resNote').value==='Repeat after quality control.','sample comment remains in the open drawer');
  ok(routeCalls===sampleRouteBefore,'sample refresh also defers while its drawer is open');
  click(doc.querySelector('.drawer [data-close]'),w);
  await waitFor(()=>!doc.querySelector('.drawer'),'sample drawer close');
  await tick(350);
  ok(routeCalls>sampleRouteBefore,'closing the sample drawer resumes deferred rendering');
  assert.equal(await drafts.flushAll(),true,'closed sample result draft flush succeeds');
  const savedSampleDraft=await drafts.read(sampleKey);
  ok(savedSampleDraft&&savedSampleDraft.fields['id:resVal'].value==='77'
    &&savedSampleDraft.fields['id:resNote'].value==='Repeat after quality control.','sample result and comment are saved locally');

  await openSample(w,sampleId);
  await waitFor(()=>!!doc.querySelector('.drawer [data-draft-restore]'),'sample restore offer');
  click(doc.querySelector('.drawer [data-draft-restore]'),w);
  await tick(40);
  ok(doc.querySelector('#resVal').value==='77'&&doc.querySelector('#resNote').value==='Repeat after quality control.','sample result draft restores after the remote refresh');

  /* Persistence failure keeps the result draft; a successful retry writes the result
     and the comment, then removes the recovery copy. */
  const persist=S._persist;
  S._persist=()=>false;
  click(doc.querySelector('.drawer [data-save-result]'),w);
  await tick(80);
  ok(!!doc.querySelector('.drawer #resVal'),'failed result persistence keeps the result panel open');
  ok(!!(await drafts.read(sampleKey)),'failed result persistence keeps the local sample draft');
  S._persist=persist;
  click(doc.querySelector('.drawer [data-save-result]'),w);
  await waitFor(()=>!doc.querySelector('.drawer'),'successful sample result save');
  await tick(80);
  const savedSample=S.db().samples.find(x=>x.id===sampleId);
  ok(savedSample.status==='Reported'&&savedSample.resultValue==='77','sample result saves after retry');
  ok(savedSample.resultComment==='Repeat after quality control.','sample comment is committed with the result');
  assert.equal(await drafts.read(sampleKey),null,'successful result save clears the local recovery draft');

  ok(!errors.length,'the app reported no runtime errors',errors.slice(0,3).join(' | '));
  const yesPromise=w.LS.ui.confirm({title:'Confirm the update test'});
  await waitFor(()=>!!doc.querySelector('.modal-scrim [data-yes]'),'confirmation dialog');
  await tick(20); // UI.modal binds onMount after inserting the layer.
  click(doc.querySelector('.modal-scrim [data-yes]'),w);
  ok(await yesPromise===true&&!w.LS.ui.hasOpenLayer(),'Yes resolves true and closes the confirmation layer');
  await waitFor(()=>!doc.querySelector('.modal-scrim'),'yes animation close');
  const noPromise=w.LS.ui.confirm({title:'Cancel the update test'});
  await waitFor(()=>!!doc.querySelector('.modal-scrim [data-close]'),'cancel dialog');
  await tick(20);
  click(doc.querySelector('.modal-scrim [data-close]'),w);
  ok(await noPromise===false&&!w.LS.ui.hasOpenLayer(),'Cancel resolves false and closes the confirmation layer');

  /* The replacement worker does not activate on install. Its only skipWaiting path is
     the explicit message sent after the user presses the update action. */
  const workerSource=fs.readFileSync(path.resolve(__dirname,'../sw.js'),'utf8');
  const handlers={};let skipWaitingCalls=0;
  const cache={add:async()=>{},match:async()=>null,put:async()=>{}};
  const workerSelf={
    location:{origin:'https://lab.test'},
    registration:{navigationPreload:{enable:async()=>{}}},
    clients:{claim:async()=>{}},
    addEventListener:(type,handler)=>{handlers[type]=handler;},
    skipWaiting:()=>{skipWaitingCalls++;}
  };
  vm.runInNewContext(workerSource,{
    self:workerSelf,caches:{open:async()=>cache,match:async()=>null,keys:async()=>[]},
    Request:class{constructor(url,options){this.url=url;this.options=options;}},
    URL,fetch:async()=>({ok:true,clone(){return this;}}),Response:{error:()=>({})},
    setTimeout,clearTimeout,console
  });
  let installWait;
  handlers.install({waitUntil:p=>{installWait=p;}});
  await installWait;
  ok(skipWaitingCalls===0,'installing an update does not call skipWaiting automatically');
  handlers.message({data:{type:'SKIP_WAITING'}});
  ok(skipWaitingCalls===1,'the worker activates only after the explicit SKIP_WAITING message');

  /* Exercise the app-side prompt with a deferred registration: the update arrives while
     a dirty PBF layer is open, waits for it to close, and sends no message until chosen. */
  let finishRegistration,messages=[];
  const registrationPromise=new Promise(resolve=>{ finishRegistration=resolve; });
  const updateWorker={scriptURL:'https://localhost/sw.js',postMessage:data=>messages.push(data)};
  const registration={waiting:updateWorker,installing:null,update(){},addEventListener(){}};
  const serviceWorker={controller:{},addEventListener(){},register:()=>registrationPromise};
  const updateEnv=await boot('#/pbf',{seed(window){
    Object.defineProperty(window.navigator,'serviceWorker',{configurable:true,value:serviceWorker});
  }});
  const wu=updateEnv.w, updateDoc=wu.document;
  await openNewVisit(wu);
  input(updateDoc.querySelector('#pvRec'),'Do not auto-update over open work.',wu);
  finishRegistration(registration);
  await tick(80);
  ok(![...updateDoc.querySelectorAll('.toast .tmsg')].some(node=>/An update is ready/.test(node.textContent)),'update prompt waits while a form layer is open');
  ok(messages.length===0,'waiting update receives no automatic activation message');
  click(updateDoc.querySelector('.modal-scrim [data-close]'),wu);
  await waitFor(()=>!updateDoc.querySelector('.modal-scrim'),'update-test form close');
  await waitFor(()=>[...updateDoc.querySelectorAll('.toast .tmsg')].some(node=>/An update is ready/.test(node.textContent)),'deferred update prompt');
  const fallbackKey='pbf.visit:'+wu.LS.auth.user.id+':new';
  ok(!!wu.localStorage.getItem('labSystems.formDrafts.v1:'+encodeURIComponent(fallbackKey)),'the localStorage fallback stores a closed form when IndexedDB is unavailable');
  await openNewVisit(wu);
  await waitFor(()=>!!updateDoc.querySelector('.modal-scrim [data-draft-restore]'),'localStorage fallback restore offer');
  click(updateDoc.querySelector('.modal-scrim [data-draft-restore]'),wu);
  await tick(40);
  ok(updateDoc.querySelector('#pvRec').value==='Do not auto-update over open work.','the localStorage fallback restores PBF form values');
  click(updateDoc.querySelector('.modal-scrim [data-close]'),wu);
  await waitFor(()=>!updateDoc.querySelector('.modal-scrim'),'fallback restored form close');
  await tick(250);
  const updateToast=[...updateDoc.querySelectorAll('.toast')].find(node=>/An update is ready/.test(node.textContent));
  click(updateToast.querySelector('[data-ta="0"]'),wu);
  await waitFor(()=>messages.length>0,'explicit service-worker update choice');
  ok(messages.length===1&&messages[0].type==='SKIP_WAITING','only the user action sends SKIP_WAITING to the waiting worker');
  done('form-drafts');
})().catch(error=>{ console.error(error);process.exit(1); });
