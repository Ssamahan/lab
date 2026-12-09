'use strict';
/* v6.9.212 — "sync never finishes". Reproduced against the real app with a stubbed network,
   then held in place: a sync must always end, say why in plain words, offer Retry now, and
   never retry for ever by itself. The badge is one of four words on every surface. */
const assert=require('node:assert/strict');
const {boot,ok,done}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const SETTLE=ms=>Promise.race([ms, new Promise((_,rej)=>setTimeout(()=>rej(new Error('did not settle in time')),ms))]).then(()=>true,()=>false);
const remoteRow=(o)=>Object.assign({id:'ruli-dh',revision:200,client_id:'dev-other',updated_by:'Other device',updated_at:new Date(Date.now()-60e3).toISOString(),data:{}},o||{});
function resp(status,body){ return {ok:status>=200&&status<300,status,headers:{get:()=>'application/json'},
  text:async()=>typeof body==='string'?body:JSON.stringify(body), json:async()=>typeof body==='string'?JSON.parse(body):body, clone(){ return this; }}; }
/* A network that answers like the project does: a newer shared copy, every time. */
function newerEveryTime(w){
  w.fetch=(url,opts)=>{ const u=String(url); const method=(opts&&opts.method)||'GET';
    if(/rest\/v1\/lab_registers/.test(u)){
      /* the shared copy is the same register, changed a minute ago by another device */
      return Promise.resolve(resp(200,[remoteRow({data:JSON.parse(JSON.stringify(w.LS.store.db()))})]));
    }
    return Promise.resolve(resp(404,{message:'not found'})); };
}
function stallBody(w){
  newerEveryTime(w);
  const inner=w.fetch;
  w.fetch=(url,opts)=>inner(url,opts).then(r=>{ r.json=()=>new Promise(()=>{}); r.text=()=>new Promise(()=>{}); return r; });
}
function refuse(w,status,body){
  w.fetch=()=>Promise.resolve(resp(status,body||{message:'permission denied for table lab_registers',code:'42501'}));
}
function drop(w){
  w.fetch=()=>Promise.reject(new TypeError('Failed to fetch'));
}
function setOnline(w,v){ try{ Object.defineProperty(w.navigator,'onLine',{value:v,configurable:true}); }catch(e){} }

(async()=>{
  /* ── 1 · the conflict question, closed with Escape ───────────────────────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync, S=w.LS.store;
    SY.stopLive(); newerEveryTime(w);
    SY.setState({lastPullAt:new Date(Date.now()-3600e3).toISOString(),lastPushAt:new Date(Date.now()-7200e3).toISOString(),nextTryAt:null,failCount:0,lastError:null});
    S.commit(d=>{ d.settings.__t=(d.settings.__t||0)+1; },{action:'test',entity:'settings',detail:'test'});
    const p=SY.sync({auto:false,quiet:false});
    await wait(300);
    ok(!!w.document.querySelector('#layer .modal'),'the question "Two devices changed the register" is asked');
    ok(SY.state().asking===true&&SY.state().running===false,'the badge does not say Syncing while a person is being asked',JSON.stringify(SY.badge().label));
    ok(SY.badge().label==='Needs your decision','it says a decision is waiting',SY.badge().label);
    w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    const settled=await Promise.race([p.then(r=>r),wait(1500).then(()=>null)]);
    ok(!!settled,'Escape settles the sync (the promise used to stay open for the rest of the session)');
    ok(settled&&settled.ok===false&&/Kept this device unchanged/.test(settled.reason),'and the register here is kept',settled&&settled.reason);
    ok(SY.liveState().busy===false&&SY.state().running===false,'the lock is released');
    ok(S.pendingChanges()>=1,'the local changes are still queued');
    const next=await Promise.race([SY.sync({auto:true,quiet:true}),wait(1500).then(()=>'<pending>')]);
    ok(next!=='<pending>'&&next.ok!==undefined,'a background sync runs again at once',JSON.stringify(next));
    /* the scrim and UI.closeAll() end the question the same way */
    SY.setState({lastError:null,failCount:0,gaveUp:false,nextTryAt:null});
    const p2=SY.sync({auto:false,quiet:false}); await wait(200);
    w.LS.ui.closeAll();
    const s2=await Promise.race([p2.then(r=>r),wait(1500).then(()=>null)]);
    ok(!!s2,'UI.closeAll() settles it too');
    /* UI.confirm itself: every way of closing resolves */
    let answered='pending'; const q=w.LS.ui.confirm({title:'Q',confirm:'Yes',cancel:'No'}).then(v=>{answered=v;});
    await wait(50); w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await wait(100);
    ok(answered===false,'UI.confirm answers false on Escape',String(answered));
    let answered2='pending'; w.LS.ui.confirm({title:'Q2'}).then(v=>{answered2=v;}); await wait(50);
    const scrim=w.document.querySelector('#layer .modal-scrim'); scrim.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true})); await wait(100);
    ok(answered2===false,'and false on a tap outside',String(answered2));
  }

  /* ── 2 · headers arrive, the body stalls ─────────────────────────────────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync;
    SY.stopLive(); SY.NET_TIMEOUT_MS=300; SY.SYNC_CAP_MS=1500;
    stallBody(w);
    SY.setState({nextTryAt:null,failCount:0,lastError:null,gaveUp:false});
    const t0=Date.now();
    const res=await Promise.race([SY.sync({auto:true,quiet:true}).then(r=>r),wait(5000).then(()=>null)]);
    const took=Date.now()-t0;
    ok(!!res,'a stalled body ends the sync (it used to hold the lock for ever)',took+'ms');
    ok(res&&res.ok===false&&/did not answer within/.test(res.reason),'with the cause in plain words',res&&res.reason);
    ok(took<2000,'within a few seconds, not 25',took+'ms');
    ok(SY.liveState().busy===false,'and the lock is free');
    ok(SY.badge().tone==='failed'&&SY.badge().label==='Failed','the badge says Failed',JSON.stringify(SY.badge()));
    ok(/did not answer/.test(SY.badge().cause||''),'the badge carries the cause',SY.badge().cause);
    ok(SY.state().netDown!==true,'a timeout is a failure, not "offline"');
  }

  /* ── 3 · no connection at all ────────────────────────────────────────────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync;
    SY.stopLive(); drop(w);
    SY.setState({nextTryAt:null,failCount:0,lastError:null,gaveUp:false});
    const res=await SY.sync({auto:true,quiet:true});
    ok(res.ok===false&&/could not reach/.test(res.reason),'a dropped request says so',res.reason);
    ok(SY.badge().tone==='offline'&&SY.badge().label==='Offline','the badge says Offline (a real request agreed with the browser)',JSON.stringify(SY.badge()));
    setOnline(w,false);
    ok(SY.badge().tone==='offline','navigator.onLine=false alone is enough for Offline');
    setOnline(w,true);
    /* coming back online is a fresh start */
    newerEveryTime(w);
    w.dispatchEvent(new w.Event('online'));
    ok(SY.state().gaveUp===false&&SY.state().failCount===0,'the online event starts the count again');
  }

  /* ── 4 · a refused write: backoff with jitter, a hard cap, Retry now ─────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync, S=w.LS.store;
    SY.stopLive(); refuse(w,403);
    SY.setState({nextTryAt:null,failCount:0,lastError:null,gaveUp:false,lastPullAt:new Date(Date.now()-3600e3).toISOString()});
    const waits=[];
    for(let i=0;i<5;i++){
      const r=await SY.sync({auto:true,quiet:true});
      ok(r.ok===false&&/refused|permission|403/i.test(r.reason),'attempt '+(i+1)+' is refused and reported',r.reason);
      waits.push(SY.state().nextTryAt?SY.state().nextTryAt-Date.now():null);
    }
    ok(SY.state().failCount===5,'the count stops at '+SY.MAX_TRIES,String(SY.state().failCount));
    ok(SY.state().gaveUp===true&&SY.state().nextTryAt===null,'after '+SY.MAX_TRIES+' attempts it gives up instead of retrying for ever');
    const base=[2000,4000,8000,16000];
    const inRange=waits.slice(0,4).every((x,i)=>x!==null&&x>=base[i]*0.45&&x<=base[i]*1.55);
    ok(inRange,'each wait doubles, with jitter (half to one and a half times)',JSON.stringify(waits));
    ok(SY.badge().tone==='failed'&&SY.badge().gaveUp===true,'the badge says Failed, waiting for a person',JSON.stringify(SY.badge()));
    /* the live loop leaves it alone once it has given up */
    SY.startLive(); await wait(SY.state().nextTryAt?0:600);
    ok(SY.state().failCount===5,'the background loop does not add attempts after giving up',String(SY.state().failCount));
    SY.stopLive();
    /* Retry now is a person's decision: it runs at once, and a now-working link clears everything */
    newerEveryTime(w);
    const r=await SY.retryNow({auto:true,quiet:true});
    ok(SY.state().gaveUp===false&&SY.state().lastError===null,'Retry now runs and clears the failure',JSON.stringify(r));
    ok(SY.liveState().busy===false,'and ends');
  }

  /* ── 5 · the four badge states ───────────────────────────────────────────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync, S=w.LS.store;
    SY.stopLive(); newerEveryTime(w);
    SY.setState({running:true});
    ok(SY.badge().label==='Syncing…','Syncing while running');
    SY.setState({running:false,lastError:null,gaveUp:false,failCount:0,nextTryAt:null});
    const sync=await SY.sync({auto:true,quiet:true});
    ok(sync.ok===true,'a plain sync succeeds',JSON.stringify(sync));
    ok(SY.badge().tone==='synced','Synced after an exchange',JSON.stringify(SY.badge()));
    ok(!!SY.badge().lastSyncedAt,'and knows when the last exchange was');
    setOnline(w,false); ok(SY.badge().label==='Offline','Offline'); setOnline(w,true);
    SY.setState({lastError:'Boom'}); ok(SY.badge().label==='Failed','Failed');
  }

  /* ── 6 · the sync cap: nothing can hold the lock for ever ─────────────────────── */
  {
    const {w}=await boot('#/dash'); const SY=w.LS.sync;
    SY.stopLive(); SY.NET_TIMEOUT_MS=100000; SY.SYNC_CAP_MS=400;
    /* a body that never comes, with the network clock disabled: only the cap can end it */
    stallBody(w);
    SY.setState({nextTryAt:null,failCount:0,lastError:null,gaveUp:false});
    const res=await Promise.race([SY.sync({auto:true,quiet:true}).then(r=>r),wait(3000).then(()=>null)]);
    /* the stalled call itself never settles (the stub never answers) — what must end is the lock */
    for(let i=0;i<20&&SY.liveState().busy;i++) await wait(100);
    ok(res===null&&SY.liveState().busy===false,'the cap releases a sync that nothing else can end',JSON.stringify(res)+' busy='+SY.liveState().busy);
    ok(/did not finish within/.test(SY.state().lastError||''),'and says so',SY.state().lastError);
    ok(SY.badge().tone==='failed','the badge says Failed afterwards',SY.badge().label);
  }
  done('sync-limits');
})().catch(e=>{ console.error('SUITE THREW',e); process.exit(1); });
