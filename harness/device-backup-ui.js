'use strict';
const {boot,ok,done}=require('./env'),{webcrypto}=require('node:crypto');
(async()=>{
 const {w,go,errors}=await boot('#/staff',{seed(w){Object.defineProperty(w,'crypto',{value:webcrypto,configurable:true});w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;}}),S=w.LS.store,d=w.document;
 w.LS.sync.stopLive();S.db().settings.cloud.password='SENSITIVE-CLOUD-PASSWORD';S.setPatientName('sm-test','PRIVATE PERSON');S.commit(db=>{db.trainings.push({id:'backup-test',title:'LOCAL TRAINING'});},{action:'test'});
 w.localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify([{id:'travel',title:'LOCAL TRAVEL'}]));
 const pending=S.pendingChanges(),before=JSON.stringify(S.db()),nameBefore=JSON.stringify(S.names());
 let file=null;w.LSU.download=(name,data)=>{file={name,data};};await go('#/staff?tab=data');
 const open=d.querySelector('[data-encrypted-backup]');ok(!!open,'encrypted backup available to local administrator');open.click();await new Promise(r=>setTimeout(r,20));
 d.querySelector('#backupPass').value='a long strong passphrase';d.querySelector('#backupConfirm').value='a long strong passphrase';d.querySelector('[data-create-backup]').click();
 for(let i=0;i<80&&!file;i++)await new Promise(r=>setTimeout(r,25));
 ok(!!file,'starts encrypted file download');
 if(file){
  ok(!file.data.includes('PRIVATE PERSON')&&!file.data.includes('LOCAL TRAINING'),'encrypted file contains no plaintext names or register');
  const result=await w.LSDeviceBackup.decrypt(JSON.parse(file.data),'a long strong passphrase');
  ok(result.names['sm-test'].name==='PRIVATE PERSON'&&result.travel[0].title==='LOCAL TRAVEL','captures separately stored names and travel');
  ok(result.pendingChanges===pending&&result.register.trainings.some(t=>t.id==='backup-test'),'captures unsent register and pending count');
  ok(result.register.settings.cloud.password==='','cloud password excluded');
 }

 await new Promise(r=>setTimeout(r,200));
 d.querySelector('[data-verify-backup]').click();await new Promise(r=>setTimeout(r,20));
 const input=d.querySelector('#verifyBackupFile');Object.defineProperty(input,'files',{value:[new w.File([file.data],file.name,{type:'application/json'})],configurable:true});
 d.querySelector('#verifyBackupPass').value='a long strong passphrase';d.querySelector('[data-verify-file]').click();
 for(let i=0;i<80&&!/integrity verified/.test(d.querySelector('[data-verify-status]').textContent);i++)await new Promise(r=>setTimeout(r,25));
 ok(/integrity verified.*1 local name entries.*1 travel records/.test(d.querySelector('[data-verify-status]').textContent),'backup file verifies without importing');
 d.querySelector('#verifyBackupPass').value='incorrect passphrase';d.querySelector('[data-verify-file]').click();
 for(let i=0;i<80&&!/Could not verify/.test(d.querySelector('[data-verify-status]').textContent);i++)await new Promise(r=>setTimeout(r,25));
 ok(/Could not verify/.test(d.querySelector('[data-verify-status]').textContent),'wrong passphrase rejected');
 ok(JSON.stringify(S.db())===before&&JSON.stringify(S.names())===nameBefore&&S.pendingChanges()===pending,'backup does not change register, names or queue');
 d.querySelector('[data-verify-file]').closest('.modal-scrim').querySelector('[data-close]').click();await new Promise(r=>setTimeout(r,200));
 let release,started;const gate=new Promise(r=>{release=r;}),begun=new Promise(r=>{started=r;}),encrypt=w.LSDeviceBackup.encrypt;
 w.LSDeviceBackup.encrypt=async(...args)=>{started();await gate;return encrypt(...args);};file=null;
 d.querySelector('[data-encrypted-backup]').click();await new Promise(r=>setTimeout(r,20));
 d.querySelector('#backupPass').value='a long strong passphrase';d.querySelector('#backupConfirm').value='a long strong passphrase';d.querySelector('[data-create-backup]').click();
 await begun;w.localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify([{id:'changed'}]));release();
 for(let i=0;i<80&&!/changed during encryption/.test(d.querySelector('[data-backup-status]').textContent);i++)await new Promise(r=>setTimeout(r,25));
 ok(!file&&/changed during encryption/.test(d.querySelector('[data-backup-status]').textContent),'concurrent device edits prevent stale backup download');w.LSDeviceBackup.encrypt=encrypt;

 ok(!errors.length,'no runtime errors',errors.join(' | '));done('device-backup-ui');
})().catch(e=>{console.error(e);process.exit(1)});
