'use strict';
const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go,errors}=await boot('#/staff',{authProvider:'supabase-bff',seed(win){
  win.localStorage.setItem('labSystems.syncSession.v1',JSON.stringify({token:'legacy-access-token',refresh:'legacy-refresh-token',exp:Date.now()+3600000,who:'old@example.test'}));
 }});
 const SY=w.LS.sync,S=w.LS.store,calls=[],direct=[];
 const authAdapter=w.LS.authAdapter;
 ok(w.document.getElementById('app').hidden&&w.document.getElementById('auth').hidden&&
  !w.document.getElementById('landing').hidden,
  'an unauthenticated BFF boot remains on the static landing');
 let bootReadDenied=false;
 try{await SY.pull();}catch(error){bootReadDenied=/authorised account/.test(error.message);}
 ok(bootReadDenied,'an unauthenticated BFF boot cannot read register data');
 const serverSignIn=authAdapter.signIn.bind(authAdapter);
 const serverHasSession=authAdapter.hasServerSession.bind(authAdapter);
 SY.stopLive();
 ok(!SY.liveState().on,'BFF background polling stays stopped until /session verifies a server identity');
 ok(w.localStorage.getItem('labSystems.syncSession.v1')===null,'BFF boot removes obsolete browser-held Supabase sync tokens without touching the register or pending queue');
 S.settings().cloud=S.settings().cloud||{};
 S.settings().cloud.email='private@example.test';
 S.settings().cloud.password='legacy-password-must-not-be-sent';
 w.sessionStorage.setItem('labSystems.names.open.v1',JSON.stringify({until:Date.now()+60000,by:'kelvin'}));
 w.fetch=async(url,options)=>{direct.push({url:String(url),options});throw Error('unexpected direct network call');};
 const reportMonth={month:'2026-11',meta:{source:'District monthly workbook',tab:'month:2026-11',sourceStatus:'partial',rowCount:77,sourceWarningCount:0,unmappedCount:1,unclearCount:15},values:{x64:{total:1364}},blood:{},sourceReview:[]};
 w.LSBff={base:()=>'/api/lab-auth',signIn:async()=>({ok:true,user:{username:'kelvin',name:'Server Kelvin',role:'Admin'},expires_at:new Date(Date.now()+3600000).toISOString()}),signOut:async()=>({ok:true}),rest:async(path,options)=>{
  calls.push({path,options});
  if(String(path).startsWith('lab_report_months?'))return {ok:true,status:200,json:async()=>[{ym:'2026-11',data:reportMonth,updated_at:'2026-12-10T19:05:40Z'}],text:async()=>''};
  return {ok:true,status:200,json:async()=>[{id:'ruli-dh',data:S.db(),revision:42,updated_at:'2026-10-20T00:00:00Z'}],text:async()=>''};
 }};
 const authenticated=await serverSignIn('kelvin','test-password',{remember:false});
 ok(authenticated.ok&&w.LS.auth.user.id==='server-kelvin','BFF sync is bound to a server identity instead of the matching device-local owner account');
 ok(!('passHash' in w.LS.auth.user)&&!('totpSecret' in w.LS.auth.user),'BFF identity does not inherit local password or TOTP material');
 ok(!w.LS.auth.namesOpen()&&w.sessionStorage.getItem('labSystems.names.open.v1')===null,'BFF sign-in closes an old device-local patient-name unlock');
 ok(serverHasSession(),'the verified server login activates the guarded BFF sync capability');
 const registerBeforeReports=JSON.stringify(S.db()),queueBeforeReports=S.pendingChanges();
 const reportMerge=await SY.vaultMerge();
 ok(reportMerge.readOnly&&reportMerge.added===0&&reportMerge.updated===0,'server-backed report history is exposed only as a read-only overlay');
 ok(calls.some(call=>call.path==='lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100'),
  'the official monthly report is requested through the strict BFF projection');
 ok(S.reportMonthSource('2026-11')==='cloud'&&S.reportMonth('2026-11').values.x64.total===1364,
  'a partial workbook row is displayed with its mapped figures');
 ok(S.reportMonth('2026-11').meta.unmappedCount===1&&S.reportMonth('2026-11').meta.unclearCount===15,
  'review counts remain visible alongside the mapped source month');
 ok(JSON.stringify(S.db())===registerBeforeReports&&S.pendingChanges()===queueBeforeReports,
  'the read-only source fetch changes neither the shared register nor its pending queue');
 SY.startLive();
 ok(SY.liveState().on,'background polling can start after the server session is verified');
 SY.stopLive();
 const config=SY.config();
 ok(config.email===''&&config.password==='', 'BFF sync config never exposes legacy browser email/password values');
 ok(SY.vaultConfigured()===true,'the server-backed report table is available only through the authenticated BFF route');
 ok(SY.vaultStatus().configured===true,'the report UI can distinguish its BFF source from direct-REST settings');
 const vaultSave=await SY.vaultPushAll();
 ok(vaultSave.ok===false&&/Phase 2/.test(vaultSave.reason),'report-vault save fails closed without a BFF route');
 const ping=await SY.ping();
 ok(ping.ok&&ping.remote.revision===42,'connection test uses the guarded BFF register route');
 ok(calls.some(call=>call.path.includes('id=eq.ruli-dh')&&call.path.includes('select=id,revision,updated_at')),'BFF version-check request matches the Edge Function route contract');
 const diagnosed=await SY.diagnose();
 ok(diagnosed.some(row=>row.label==='Verified sign-in'&&row.ok)&&diagnosed.some(row=>row.label==='Register endpoint'&&row.ok),'BFF setup check verifies the server session and register route');
 w.LS.authAdapter.hasServerSession=()=>false;
 await SY.vaultMerge().then(()=>{throw Error('BFF report refresh unexpectedly worked without a server session');},error=>ok(/Phase 2/.test(error.message),'report-vault fetch still fails closed until the server session is verified'));
 const noSession=await SY.diagnose();
 ok(noSession.some(row=>row.label==='Verified sign-in'&&!row.ok),'BFF diagnostics refuse register access without a verified server session');
 w.LS.authAdapter=null;
 const unsupported=await SY.diagnose();
 ok(unsupported.some(row=>row.label==='Server-backed service'&&!row.ok&&/unavailable/.test(row.detail)),'a BFF deployment without its adapter fails closed instead of enabling direct Supabase access');
 w.LS.authAdapter=authAdapter;
 w.LS.authAdapter.hasServerSession=serverHasSession;
 const directAdmin=await SY.secureAdminSync('legacy-browser-token');
 const directMfa=await SY.secureMfaAdminSync('legacy-browser-token');
 ok(!directAdmin.ok&&/Direct Supabase admin sync is disabled/.test(directAdmin.reason),'staged admin sync cannot bypass the BFF through a browser-held Supabase token');
 ok(!directMfa.ok&&/Direct Supabase admin sync is disabled/.test(directMfa.reason),'staged strict-MFA sync cannot bypass the BFF in the server-auth build');
  let staffBareDenied=false;
  try{await SY.pullBare();}catch(error){staffBareDenied=/Anonymous register reads are disabled/.test(error.message);}
 ok(staffBareDenied,'staff cannot fall back to an anonymous direct register read in BFF mode');
 ok(direct.length===0,'blocked staged admin transports and staff bare reads make no direct network calls');
 const tally=await SY.remoteTally();
 ok(tally.ok&&tally.revision===42&&calls.some(call=>call.path.includes('select=id,data,revision')),'register comparison reads through the BFF instead of the anonymous direct route');
 ok(direct.length===0,'no Supabase Auth or REST call bypasses the BFF during BFF-mode checks',JSON.stringify(direct));
 await go('#/staff');
 const dataTab=w.document.querySelector('[data-st-tab="data"]');
 if(dataTab)dataTab.click();
 await new Promise(resolve=>setTimeout(resolve,100));
 ok(!w.document.querySelector('#cloudEmail')&&!w.document.querySelector('#cloudPass'),'BFF settings do not render browser email/password inputs');
 ok(!w.document.querySelector('[data-cloud-code]')&&!w.document.querySelector('[data-cloud-write]'),'BFF settings hide legacy setup-code and live-write-test actions');
 await go('#/samples');
 w.LS.auth.user={id:'u1',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};
 const directBeforePrivateNotice=direct.length;
 w.LS.modules.samples.privateNamesModal();
 const privateDialog=w.document.querySelector('[role="dialog"]');
 ok(privateDialog&&/deferred from Phase 1/.test(privateDialog.textContent),'separate private-name authentication is explicitly deferred in the BFF build');
 ok(!w.document.querySelector('#pnEmail')&&!w.document.querySelector('#pnPassword'),'private-name email/password inputs are not exposed in the BFF build');
 let privateSignInBlocked=false;
 try{await w.LS.privateNames.signIn('private@example.test','test-only-password');}catch(error){privateSignInBlocked=/deferred/.test(error.message);}
 ok(privateSignInBlocked,'the private-name module rejects direct sign-in in BFF mode');
 ok(direct.length===directBeforePrivateNotice,'the private-name deferred notice does not start a direct Auth request');
 const closePrivate=w.document.querySelector('[role="dialog"] [data-close]');if(closePrivate)closePrivate.click();
 await go('#/security');
 const security=w.document.querySelector('#secBody');
 ok(security&&/no server-verified MFA challenge is configured/i.test(security.textContent),'Security Center clearly warns that BFF sign-in has no server MFA');
 ok(security&&!security.querySelector('[data-role],[data-2fa],[data-rotate],[data-names-policy]'),'BFF mode hides local-only role, TOTP, password and names-re-auth controls');
 const idleToggle=w.document.querySelector('#secIdleLock');
 ok(!idleToggle,'the security UI does not imply that BFF account security includes a device-local idle-lock setting');
 w.LS.auth.user={id:'server-kelvin',username:'kelvin',name:'Kelvin SAMAHANI',role:'Admin'};
 w.LS.auth.session={userId:'server-kelvin',persist:true};
 w.LS.authAdapter.signIn=async(username,password,options)=>{
  ok(username==='kelvin'&&password==='unlock-password'&&options.remember===true,'idle-lock unlock requests a fresh server sign-in, not a local password check');
  return {ok:true,user:w.LS.auth.user};
 };
 w.LS.shell.lock();
 const idle=w.document.querySelector('#idlePass');
 ok(idle&&/Server account password/.test(idle.placeholder),'BFF idle-lock prompt identifies server account reauthentication');
 idle.value='unlock-password';
 w.document.querySelector('#idleUnlock').click();
 await new Promise(resolve=>setTimeout(resolve,0));
 ok(!w.document.querySelector('#idleLock'),'successful server reauthentication releases the local idle lock');
 w.LS.authAdapter.signIn=serverSignIn;
 const savedClient=w.LSBff;
 w.LSBff=null;
 const missingClientLogout=await w.LS.auth.logout();
 const missingClientResult=await missingClientLogout;
 ok(missingClientResult.ok===false&&!serverHasSession(),'logout without the BFF client fails visibly and immediately clears the local server-session capability');
 w.LSBff=savedClient;
  await serverSignIn('kelvin','test-password',{remember:false});
  const verifiedUser=w.LS.auth.user;
  const refusedGuestEntry=w.LS.auth.enterAsVisitor();
  ok(refusedGuestEntry.ok===false&&w.LS.auth.user===verifiedUser&&!w.LS.auth.isVisitor()&&serverHasSession(),
    'the legacy guest action cannot discard or weaken a verified staff session');
  const directBeforeGuestAttempts=direct.length;
  const deniedVisitorRead=await SY.visitorRead();
  const deniedVisitorPoll=await SY.visitorSync();
  let bareReadDenied=false;
  try{await SY.pullBare();}catch(error){bareReadDenied=/Anonymous register reads are disabled/.test(error.message);}
  ok(!deniedVisitorRead.ok&&!deniedVisitorPoll.ok&&bareReadDenied,
    'anonymous register reads and polling are retired even for a verified staff session');
  const verifiedCheck=authAdapter.hasServerSession;
  authAdapter.hasServerSession=()=>false;
  w.LS.auth.user={id:'u1',username:'kelvin',name:'Local seed owner',role:'Admin'};
  w.location.hash='#/samples';
  await w.LS.shell.route();
  let localUserReadDenied=false;
  try{await SY.pull();}catch(error){localUserReadDenied=/Sign in to the shared sync service first/.test(error.message);}
  ok(w.document.getElementById('app').hidden&&w.document.getElementById('auth').hidden&&
    !w.document.getElementById('landing').hidden,
    'an unverified device-local Admin cannot open a BFF deep link and is returned to the static landing');
  w.LS.auth.user=Object.assign({},w.LS.auth.VISITOR,{visitor:true});
  await w.LS.shell.route();
  let spoofedReadDenied=false;
  try{await SY.pull();}catch(error){spoofedReadDenied=/authorised account/.test(error.message);}
  authAdapter.hasServerSession=verifiedCheck;
  w.LS.auth.user=verifiedUser;
  await go('#/samples');
  ok(localUserReadDenied&&spoofedReadDenied&&direct.length===directBeforeGuestAttempts,
    'a device-local Admin or legacy visitor marker cannot bypass BFF authentication or trigger direct Supabase traffic');
  w.fetch=async(url,options)=>{direct.push({url:String(url),options});throw Error('unexpected direct network call');};
 let failedPollCalls=0;
 w.LSBff.rest=async(path,options)=>{
  failedPollCalls++;
  return {ok:false,status:401,json:async()=>({ok:false,error:'signed_out'}),text:async()=>'{"ok":false,"error":"signed_out"}'};
 };
 const failedPoll=await SY.ping();
 ok(!failedPoll.ok&&/register check was refused \(401\)/.test(failedPoll.reason),'a register 401 is reported as a poll failure, not a signed-out session');
 ok(failedPollCalls===2,'a failed BFF GET poll is retried once with backoff');
 ok(w.LS.auth.user&&w.LS.auth.user.id==='server-kelvin'&&serverHasSession(),'one or repeated register poll 401 responses do not clear the verified server identity');
 ok(!w.document.getElementById('app').hidden&&w.document.getElementById('auth').hidden,'a failed poll leaves the signed-in application visible');
 ok(!errors.length,'no runtime errors',errors.join(' | '));
 done('lab-auth-bff-sync');
})().catch(error=>{console.error(error);process.exit(1);});
