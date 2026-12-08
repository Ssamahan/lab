/* Isolated authentication preview. Never creates a legacy local session or writes register data. */
(function(){
'use strict';
const EMAIL='smhnklvn@gmail.com',cfg=window.LS_SHARED||{},doc=document;
const login=doc.querySelector('#login'),verify=doc.querySelector('#verify'),enroll=doc.querySelector('#enrollment'),success=doc.querySelector('#success'),status=doc.querySelector('#status');
const username=doc.querySelector('#username'),password=doc.querySelector('#password'),code=doc.querySelector('#code'),secret=doc.querySelector('#secret'),qr=doc.querySelector('#qr'),manual=doc.querySelector('#manual-key'),copyStatus=doc.querySelector('#copy-status');
let base='',token='',factor='',busy=false,generation=0,newFactor=false,verifying=false;
try{const u=new URL(cfg.endpoint);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||!cfg.key)throw Error('config');base=u.origin;}catch(_){status.textContent='Authentication is not configured.';login.querySelector('button').disabled=true;return;}
const serverSession=window.LSMfaSession.createSession({endpoint:base,key:cfg.key,email:EMAIL,fetch:(...args)=>fetch(...args)});
const common={apikey:cfg.key,'Content-Type':'application/json'},opts={cache:'no-store',credentials:'omit',redirect:'error'};
async function request(path,method,body,bearer){
 const headers=Object.assign({},common,bearer?{Authorization:'Bearer '+bearer}:{});
 const res=await fetch(base+path,Object.assign({},opts,{method,headers},body===undefined?{}:{body:JSON.stringify(body)}));
 if(!res.ok)throw Error('request');return res.json();
}
async function checkedUser(t){
 const user=await request('/auth/v1/user','GET',undefined,t);
 if(!user||user.is_anonymous!==false||String(user.email||'').toLowerCase()!==EMAIL||!user.email_confirmed_at)throw Error('identity');
 if(await request('/rest/v1/rpc/lab_my_access_role','POST',{},t)!=='Admin')throw Error('role');
 return user;
}
function clear(){generation++;serverSession.clear();doc.querySelector('#finance-result').replaceChildren();doc.querySelector('#finance-status').textContent='';const comparison=doc.querySelector('#compare-result'),comparisonStatus=doc.querySelector('#compare-status');if(comparison)comparison.replaceChildren();if(comparisonStatus)comparisonStatus.textContent='';token='';factor='';newFactor=false;password.value='';code.value='';secret.value='';manual.hidden=true;copyStatus.textContent='';qr.removeAttribute('src');qr.hidden=true;enroll.hidden=true;verify.hidden=true;success.hidden=true;login.hidden=false;doc.querySelector('#reset-link').hidden=false;}
async function discardUnverified(t,id){
 if(!t||!id)return;
 try{await fetch(base+'/auth/v1/factors/'+encodeURIComponent(id),Object.assign({},opts,{method:'DELETE',headers:Object.assign({},common,{Authorization:'Bearer '+t})}));}catch(_){}
}
function aal(t){try{const part=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(part)).aal;}catch(_){return '';}}
// The reset targets the fixed owner address; only the existing, allowlisted
// recovery page handles the one-time link and sets the password. This does not
// remove an enrolled factor or establish an authenticated session.
doc.querySelector('#reset-password').onclick=async()=>{
 const button=doc.querySelector('#reset-password'),notice=doc.querySelector('#reset-status');
 if(busy)return;
 const destinations=new Map([
  ['https://lab.smhnklvn.workers.dev','/staff-password-reset'],
  ['https://ssamahan.github.io','/lab/staff-password-reset.html']
 ]);
 const destination=destinations.get(location.origin);
 if(!destination){notice.textContent='Password reset is not configured on this site.';return;}
 busy=true;button.disabled=true;notice.textContent='Requesting a reset link…';
 try{
  const response=await fetch(base+'/auth/v1/recover?redirect_to='+encodeURIComponent(location.origin+destination),Object.assign({},opts,{method:'POST',headers:common,body:JSON.stringify({email:EMAIL})}));
  if(!response.ok)throw Error('request');
  notice.textContent='If the administrator account is available, a reset link has been sent to its registered email. Check your inbox and spam folder.';
 }catch(_){notice.textContent='Could not request a reset link. Check your connection and try again later.';}
 finally{busy=false;button.disabled=false;}
};
login.addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;if(username.value.trim().toLowerCase()!=='sysadmin'){status.textContent='Incorrect username or password.';password.value='';return;}
 busy=true;const started=generation;login.querySelector('button').disabled=true;status.textContent='Checking account…';
 try{
  const session=await request('/auth/v1/token?grant_type=password','POST',{email:EMAIL,password:password.value});password.value='';
  if(!session.access_token)throw Error('session');
  const user=await checkedUser(session.access_token);if(started!==generation)return;token=session.access_token;
  const factors=(user.factors||[]).filter(f=>f.factor_type==='totp'&&f.status==='verified');
  login.hidden=true;doc.querySelector('#reset-link').hidden=true;
  if(factors.length){factor=factors[0].id;verify.hidden=false;status.textContent='Enter the six-digit code from your authenticator.';code.focus();}
  else{enroll.hidden=false;doc.querySelector('#start-enrollment').hidden=false;status.textContent='Choose to set up an authenticator.';}

 }catch(_){if(started===generation){clear();status.textContent='Sign-in or account verification failed. Check your credentials and connection.';}}
 finally{password.value='';busy=false;login.querySelector('button').disabled=false;}
});
doc.querySelector('#copy-secret').onclick=async()=>{
 const value=secret.value,started=generation;
 if(!value||manual.hidden)return;
 try{
  if(!navigator.clipboard||typeof navigator.clipboard.writeText!=='function')throw Error('clipboard unavailable');
  await navigator.clipboard.writeText(value);
  if(started===generation&&secret.value===value)copyStatus.textContent='Setup key copied. Paste it into your authenticator app.';
 }catch(_){
  if(started===generation&&secret.value===value){secret.focus();secret.select();copyStatus.textContent='Copy is unavailable. The setup key is selected; copy it manually.';}
 }
};
doc.querySelector('#start-enrollment').onclick=async()=>{
 if(busy||!token)return;busy=true;const started=generation,current=token;const button=doc.querySelector('#start-enrollment');button.disabled=true;
 try{
  await checkedUser(current);if(started!==generation)return;
  const data=await request('/auth/v1/factors','POST',{factor_type:'totp',friendly_name:'System administrator',issuer:'Ruli Laboratory'},current);
  if(started!==generation){if(data.id)void discardUnverified(current,data.id);return;}
  if(!data.id||!data.totp||!data.totp.secret){if(data.id)void discardUnverified(current,data.id);throw Error('enrollment');}factor=data.id;newFactor=true;secret.value=data.totp.secret;manual.hidden=false;copyStatus.textContent='';
  // Build the standard TOTP URI locally from the enrolled secret. No QR
  // generation service or external image receives this credential.
  try{
   const key=String(data.totp.secret).replace(/=+$/,'').toUpperCase();
   if(!/^[A-Z2-7]{8,128}$/.test(key)||typeof window.qrcode!=='function')throw Error('QR unavailable');
   const uri='otpauth://totp/'+encodeURIComponent('Ruli Laboratory:sysadmin')+'?secret='+encodeURIComponent(key)+'&issuer='+encodeURIComponent('Ruli Laboratory')+'&algorithm=SHA1&digits=6&period=30';
   const image=window.qrcode(0,'M');image.addData(uri);image.make();
   qr.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(image.createSvgTag({cellSize:4,margin:16}));qr.hidden=false;
  }catch(_){qr.removeAttribute('src');qr.hidden=true;}
  button.hidden=true;verify.hidden=false;status.textContent=qr.hidden?'QR code unavailable. Enter the setup key manually in your authenticator, then enter its code.':'Scan the QR code or enter the setup key in your authenticator, then enter its code.';code.focus();
 }catch(_){if(started===generation)status.textContent='Could not create an authenticator key. Check the connection and account, then try again.';}
 finally{busy=false;button.disabled=false;}
};
verify.addEventListener('submit',async event=>{
 event.preventDefault();if(busy||!token||!factor)return;
 if(!/^[0-9]{6}$/.test(code.value)){status.textContent='Enter the six-digit code.';return;}
 busy=true;verifying=true;const started=generation,current=token,selected=factor,otp=code.value;verify.querySelector('button').disabled=true;status.textContent='Checking code…';
 try{
  const challenge=await request('/auth/v1/factors/'+encodeURIComponent(selected)+'/challenge','POST',{},current);
  if(started!==generation)return;if(!challenge.id)throw Error('challenge');
  const result=await request('/auth/v1/factors/'+encodeURIComponent(selected)+'/verify','POST',{challenge_id:challenge.id,code:otp},current);
  if(!result.access_token||aal(result.access_token)!=='aal2')throw Error('assurance');
  await checkedUser(result.access_token);if(started!==generation)return;await serverSession.adopt(result);if(started!==generation){serverSession.clear();return;}token=result.access_token;newFactor=false;code.value='';secret.value='';manual.hidden=true;copyStatus.textContent='';qr.removeAttribute('src');qr.hidden=true;enroll.hidden=true;verify.hidden=true;success.hidden=false;status.textContent='Two-factor authentication verified.';
 }catch(_){if(started===generation){code.value='';status.textContent='The code could not be verified. Check the code and connection, then try again.';}}
 finally{busy=false;verifying=false;verify.querySelector('button').disabled=false;}
});
// This preview reads the live snapshot only on explicit request. It does not
// initialize the console, alter localStorage, reconcile queues or publish data.
let financeBusy=false;
doc.querySelector('#load-finance').onclick=async()=>{
 if(financeBusy||success.hidden)return;
 financeBusy=true;const started=generation,button=doc.querySelector('#load-finance'),notice=doc.querySelector('#finance-status'),out=doc.querySelector('#finance-result');
 button.disabled=true;notice.textContent='Reading the protected snapshot…';out.replaceChildren();
 try{
  const active=await serverSession.token();if(started!==generation)return;
  const snapshot=await request('/rest/v1/rpc/lab_mfa_admin_read_register','POST',{},active);if(started!==generation)return;
  if(!snapshot||!snapshot.data||!Array.isArray(snapshot.data.trainingExpenses)||!Number.isSafeInteger(snapshot.revision))throw Error('snapshot');
  const records=snapshot.data.trainingExpenses.filter(t=>t&&typeof t==='object'&&!t.deleted);
  let expenses=0,received=0,gap=0,incomplete=0;
  for(const row of records){
   let e=0,r=0;
   for(const [lines,kind] of [[row.expenses,'expense'],[row.reimbursements,'received']]){
    if(lines!=null&&!Array.isArray(lines)){incomplete++;continue;}
    for(const line of lines||[]){if(!line||line.deleted)continue;const n=line.amount;if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0){incomplete++;continue;}if(kind==='expense')e+=n;else r+=n;}
   }
   expenses+=e;received+=r;gap+=Math.max(0,e-r);
  }
  if(![expenses,received,gap].every(Number.isSafeInteger))throw Error('amount');
  const add=(label,value)=>{const p=doc.createElement('p'),strong=doc.createElement('strong');strong.textContent=label+': ';p.append(strong,doc.createTextNode(value));out.appendChild(p);};
  const fmt=n=>new Intl.NumberFormat('en').format(n)+' RWF';
  add('Sessions',String(records.length));add('Recorded expenses',fmt(expenses));add('Reimbursements received',fmt(received));add('Received minus expenses',fmt(received-expenses));add('Uncovered expenses by session',fmt(gap));
  if(incomplete)add('Warning',incomplete+' invalid or incomplete amount entries were excluded; totals may be incomplete.');
  notice.textContent='Read-only server snapshot · revision '+snapshot.revision+'. No device data or pending work was changed.';
 }catch(_){if(started===generation){out.replaceChildren();notice.textContent='Could not read the protected snapshot. Check your session and connection; no data was changed.';}}
 finally{financeBusy=false;button.disabled=false;}
};
// Compare the persisted register from this origin, never the live in-memory
// register in another tab. No local values are transmitted, persisted or rendered.
let comparing=false;
const compareButton=doc.querySelector('#compare-register');
if(compareButton)compareButton.onclick=async()=>{
 if(comparing||success.hidden)return;
 comparing=true;
 const started=generation,button=doc.querySelector('#compare-register'),notice=doc.querySelector('#compare-status'),out=doc.querySelector('#compare-result');
 button.disabled=true;out.replaceChildren();notice.textContent='Checking saved device and server copies…';
 try{
  const raw=localStorage.getItem('labSystems.v1'),pending=localStorage.getItem('labSystems.pending.v1');
  if(!raw){notice.textContent='No saved register was found in this browser on this site. Other devices, browsers and app storage are not checked.';return;}
  const local=JSON.parse(raw);
  if(!local||typeof local!=='object'||Array.isArray(local)||!local.meta||!Array.isArray(local.staff))throw Error('invalid_local');
  if(!window.LSMfaReconciliation)throw Error('unavailable');
  const active=await serverSession.token();if(started!==generation)return;
  const remote=await request('/rest/v1/rpc/lab_mfa_admin_read_register','POST',{},active);if(started!==generation)return;
  if(localStorage.getItem('labSystems.v1')!==raw||localStorage.getItem('labSystems.pending.v1')!==pending){
   notice.textContent='The saved device copy changed during comparison. Run it again; nothing was changed.';return;
  }
  if(!remote||!Number.isSafeInteger(remote.revision)||remote.revision<1||!remote.data||typeof remote.data!=='object'||Array.isArray(remote.data)||!remote.data.meta||!Array.isArray(remote.data.staff))throw Error('invalid_remote');
  const diff=window.LSMfaReconciliation.describe(local,remote.data);
  const n=pending===null?null:Number(pending);
  const pendingText=n!==null&&Number.isSafeInteger(n)&&n>=0?'Recorded pending changes: '+n+'.':'Pending count unavailable; do not assume there are no unsent changes.';
  notice.textContent=(diff.identical?'Saved register copies match at this check.':'Saved register copies differ.')+' Server revision '+remote.revision+'. '+pendingText+' This is not a migration or proof of a common ancestor.';
  const list=doc.createElement('ul');
  for(const section of diff.sections){
   const item=doc.createElement('li');
   // Only known section names are rendered; arbitrary top-level keys could be sensitive.
   const known=['staff','trainings','trainingExpenses','samples','workingPlans','unitRosters','leave','settings','meta','audit','sessions','loginHistory','equipment','stock','pbf','qc','tests','sops','incidents'];
   const name=known.includes(section.name)?section.name:'Other section';
   const states={same:'matches',different:'differs',only_local:'only on device',only_remote:'only on server'};
   item.textContent=name+': '+states[section.status];list.appendChild(item);
  }
  out.appendChild(list);
 }catch(_){if(started===generation){out.replaceChildren();notice.textContent='Comparison could not be completed. Check your connection and saved register; no data was changed.';}}
 finally{comparing=false;button.disabled=false;}
};
doc.querySelector('#cancel').onclick=doc.querySelector('#cancel-enrollment').onclick=()=>{const t=token,id=newFactor&&!verifying?factor:'';clear();if(id)void discardUnverified(t,id);status.textContent='Sign-in cancelled.';};
doc.querySelector('#signout').onclick=async()=>{const signingOut=serverSession.signOut();clear();status.textContent='Signed out.';await signingOut;};
})();
