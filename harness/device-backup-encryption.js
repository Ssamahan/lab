'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
const backup=require('../assets/js/core/device-backup.js');
(async()=>{
 const pass='a deliberately long passphrase',plain={private:'patient Jane',register:{nested:[1,2,3]},pending:2};
 const first=await backup.encrypt(plain,pass),second=await backup.encrypt(plain,pass);
 assert(!JSON.stringify(first).includes('patient Jane'));assert.notEqual(first.salt,second.salt);assert.notEqual(first.iv,second.iv);assert.notEqual(first.data,second.data);assert.deepEqual(await backup.decrypt(first,pass),plain);
 await assert.rejects(()=>backup.decrypt(first,'wrong passphrase'),/Incorrect passphrase/);
 const bad=JSON.parse(JSON.stringify(first)),bytes=Buffer.from(bad.data,'base64');bytes[0]^=1;bad.data=bytes.toString('base64');await assert.rejects(()=>backup.decrypt(bad,pass),/damaged/);
 await assert.rejects(()=>backup.encrypt(plain,'too short'),/at least 12/);await assert.rejects(()=>backup.decrypt({...first,iterations:1},pass),/Invalid backup format/);
 console.log('device-backup-encryption: AES-GCM round trip, tampering, random salts and wrong passphrase passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
