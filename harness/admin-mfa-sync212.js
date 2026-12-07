'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env'),{createMfaAdminTransport}=require('../assets/js/core/admin-transport.js');
(async()=>{
 const token=(subject,aal='aal2')=>'e30.'+Buffer.from(JSON.stringify({sub:subject,aal})).toString('base64url')+'.signature',admin=token('admin-one');
 let calls=[],response={ok:true,json:async()=>({revision:3,data:{samples:[]}})};
 const transport=createMfaAdminTransport({endpoint:'https://example.supabase.co',key:'public',fetch:async(url,opts)=>{calls.push({url,opts});return response;}});
 await transport.read('aal2-token');assert.match(calls[0].url,/\/lab_mfa_admin_read_register$/);assert.equal(calls[0].opts.headers.Authorization,'Bearer aal2-token');assert.equal(calls[0].opts.credentials,'omit');
 response={ok:true,json:async()=>4};await transport.write('aal2-token',3,{samples:[]},'device');assert.match(calls[1].url,/\/lab_mfa_admin_write_register$/);
 response={ok:false,status:403,json:async()=>({code:'42501'})};await assert.rejects(transport.read('aal1-token'),e=>e.code==='denied');
 const {dom,w}=await boot('#/dash');try{
 const S=w.LS.store,sy=w.LS.sync;sy.stopLive();w.fetch=async()=>{throw Error('unexpected network');};let legacy=0,writes=0,hook=null;
 let remote={revision:80,updated_at:'2026-01-01',data:JSON.parse(JSON.stringify(S.db()))};
 w.LSAdminTransport={createAdminTransport:()=>{legacy++;throw Error('legacy forbidden');},createMfaAdminTransport:()=>({read:async()=>remote,write:async(token,revision)=>{writes++;assert.equal(token,admin);assert.equal(revision,80);if(hook)hook();return 81;}})};
 sy.setState({secureBaseRevision:80});S.commit(d=>{d.settings.pending='keep';});let count=S.pendingChanges();
 let r=await sy.secureMfaAdminSync(admin);assert.equal(r.reason,'needs_reconciliation');assert.equal(S.pendingChanges(),count);assert.equal(writes,0);assert.equal(legacy,0);
 S.clearPending();remote.data=JSON.parse(JSON.stringify(S.db()));remote.data.settings.remoteOnly='other';
 r=await sy.secureMfaAdminSync(admin);assert.equal(r.reason,'needs_reconciliation');assert.equal(S.settings().pending,'keep');assert.equal(sy.state().mfaSecureBaseRevision,undefined);
 remote.data=JSON.parse(JSON.stringify(S.db()));r=await sy.secureMfaAdminSync(admin);assert.equal(r.action,'read');assert.equal(sy.state().mfaSecureBaseRevision.revision,80);
 S.commit(d=>{d.settings.pending='first';});hook=()=>S.commit(d=>{d.settings.pending='edited-during-send';});r=await sy.secureMfaAdminSync(admin);assert.equal(r.revision,81);assert(S.pendingChanges()>0);assert.equal(S.settings().pending,'edited-during-send');assert.equal(legacy,0);
 r=await sy.secureMfaAdminSync(token('admin-two'));assert.equal(r.reason,'needs_reconciliation');assert.equal(S.settings().pending,'edited-during-send');
 r=await sy.secureMfaAdminSync(token('admin-one','aal1'));assert.equal(r.reason,'invalid_session');
 w.LSAdminTransport.createMfaAdminTransport=()=>({write:async()=>{const e=Error('denied');e.code='denied';throw e;}});count=S.pendingChanges();await assert.rejects(sy.secureMfaAdminSync(admin),e=>e.code==='denied');assert.equal(S.pendingChanges(),count);assert.equal(S.settings().pending,'edited-during-send');assert.equal(legacy,0);
 console.log('admin-mfa-sync212: separate MFA endpoint, no legacy fallback, queue and in-flight edits preserved');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
