/* Encrypted, export-only device snapshot. No network calls or local writes.
   This is not an automatic restore or sync format. */
(function(root){
'use strict';
const ITERATIONS=310000,FORMAT='lab-device-backup-v1',MAX_BYTES=25*1024*1024;
function engine(){
 const c=root.crypto;if(!c||!c.subtle||typeof c.getRandomValues!=='function')throw Error('Secure encryption requires HTTPS and WebCrypto on this device.');return c;
}
function encode(bytes){let result='';for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));return root.btoa(result);}
function decode(s,limit){
 if(typeof s!=='string'||s.length>Math.ceil(limit/3)*4+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Invalid backup format.');
 let raw;try{raw=root.atob(s);}catch(_){throw Error('Invalid backup format.');}
 if(raw.length>limit)throw Error('Backup is too large.');return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function keyFor(c,phrase,salt){
 const material=await c.subtle.importKey('raw',new TextEncoder().encode(phrase),'PBKDF2',false,['deriveKey']);
 return c.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function encrypt(payload,phrase){
 if(typeof phrase!=='string'||phrase.length<12||phrase.length>1024)throw Error('Use a backup passphrase of at least 12 characters.');
 const c=engine(),text=JSON.stringify(payload);if(typeof text!=='string')throw Error('Invalid backup data.');
 const bytes=new TextEncoder().encode(text);if(bytes.length>MAX_BYTES)throw Error('This device snapshot is too large to export safely.');
 const salt=c.getRandomValues(new Uint8Array(16)),iv=c.getRandomValues(new Uint8Array(12)),key=await keyFor(c,phrase,salt);
 const aad=new TextEncoder().encode(FORMAT),encrypted=await c.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,bytes);
 const check=new Uint8Array(await c.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,encrypted));
 if(check.length!==bytes.length||!check.every((x,i)=>x===bytes[i]))throw Error('Backup verification failed.');
 return {format:FORMAT,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:encode(salt),iv:encode(iv),data:encode(new Uint8Array(encrypted))};
}
async function decrypt(file,phrase){
 if(!file||file.format!==FORMAT||file.kdf!=='PBKDF2-SHA256'||file.cipher!=='AES-256-GCM'||file.iterations!==ITERATIONS||typeof phrase!=='string'||phrase.length>1024)throw Error('Invalid backup format.');
 const salt=decode(file.salt,16),iv=decode(file.iv,12),data=decode(file.data,MAX_BYTES+16);if(salt.length!==16||iv.length!==12||data.length<16)throw Error('Invalid backup format.');
 const c=engine(),key=await keyFor(c,phrase,salt);let plain;
 try{plain=await c.subtle.decrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(FORMAT),tagLength:128},key,data);}catch(_){throw Error('Incorrect passphrase or damaged backup.');}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));}catch(_){throw Error('Invalid backup data.');}
}
if(typeof module==='object'&&module.exports)module.exports={encrypt,decrypt};else root.LSDeviceBackup={encrypt,decrypt};
})(typeof window==='undefined'?globalThis:window);
