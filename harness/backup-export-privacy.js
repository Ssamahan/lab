'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  const {w,dom}=await boot('#/dash');
  const originalConfirm=w.LS.ui.confirm, originalDownload=w.LSU.download;
  try{
    w.LS.sync.stopLive();
    const S=w.LS.store,U=w.LSU;
    const key=S.NAMES_KEY;
    w.localStorage.setItem(key,JSON.stringify({synthetic:'Synthetic Private Name 181'}));
    const registerBefore=JSON.stringify(S.db()), pendingBefore=S.pendingChanges();
    w.LS.auth.user={id:'synthetic-viewer',name:'Synthetic Viewer',role:'Viewer'};
    const action=w.LS.shell._commandItems().find(x=>x.label==='Export register JSON');
    assert(action,'a role with the existing export permission can reach register export');
    const downloads=[];
    U.download=(...args)=>downloads.push(args);
    let confirmation=null;
    w.LS.ui.confirm=async options=>{confirmation=options;return false;};
    await action.run();
    assert.match(confirmation.title,/Export register JSON/);
    assert.match(confirmation.body,/unencrypted JSON/i);
    assert.match(confirmation.body,/private names/i);
    assert.match(confirmation.body,/separate device records/i);
    assert.equal(downloads.length,0,'cancelled privacy confirmation does not create an export');

    w.LS.ui.confirm=async()=>true;
    await action.run();
    assert.equal(downloads.length,1,'confirmed action downloads a single register file');
    assert.match(downloads[0][0],/^lab-systems-register-.*\.json$/);
    assert.equal(downloads[0][2],'application/json');
    const payload=JSON.parse(downloads[0][1]);
    assert.equal(payload.meta.appVersion,w.LS.shell.version(),'export identifies the running version');
    assert(!downloads[0][1].includes('Synthetic Private Name 181'),'separately stored private names are not included');
    assert.equal(JSON.stringify(S.db()),registerBefore,'export does not mutate the saved register');
    assert.equal(S.pendingChanges(),pendingBefore,'export does not change the synchronization queue');
    assert(w.localStorage.getItem(key).includes('Synthetic Private Name 181'),'export leaves the separate names store untouched');
    console.log('backup-export-privacy: permission, confirmation, inclusions, exclusions and no-write behavior passed');
  }finally{
    w.LS.ui.confirm=originalConfirm;
    w.LSU.download=originalDownload;
    const key=w.LS.store.NAMES_KEY;
    // jsdom is discarded after the test; no workspace or application data is persisted.
    if(key) w.localStorage.removeItem(key);
    dom.window.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
