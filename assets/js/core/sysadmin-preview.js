/* Isolated authentication preview. Never creates a legacy local session or reads/writes register data. */
(function(){
'use strict';
const EMAIL='smhnklvn@gmail.com',cfg=window.LS_SHARED||{},doc=document;
const login=doc.querySelector('#login'),verify=doc.querySelector('#verify'),enroll=doc.querySelector('#enrollment'),success=doc.querySelector('#success'),status=doc.querySelector('#status');
const username=doc.querySelector('#username'),password=doc.querySelector('#password'),code=doc.querySelector('#code'),secret=doc.querySelector('#secret'),qr=doc.querySelector('#qr'),manual=doc.querySelector('#manual-key'),copyStatus=doc.querySelector('#copy-status');
let base='',token='',factor='',busy=false,generation=0,newFactor=false,verifying=false;
try{const u=new URL(cfg.endpoint);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||!cfg.key)throw Error('config');base=u.origin;}catch(_){status.textContent='Authentication is not configured.';login.querySelector('button').disabled=true;return;}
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
function clear(){generation++;token='';factor='';newFactor=false;password.value='';code.value='';secret.value='';manual.hidden=true;copyStatus.textContent='';qr.removeAttribute('src');qr.hidden=true;enroll.hidden=true;verify.hidden=true;success.hidden=true;login.hidden=false;doc.querySelector('#reset-link').hidden=false;}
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
  if(typeof data.totp.qr_code==='string'&&data.totp.qr_code.length<300000&&/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(data.totp.qr_code)){qr.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(data.totp.qr_code);qr.hidden=false;}
  button.hidden=true;verify.hidden=false;status.textContent='Add the key to your authenticator, then enter its code.';code.focus();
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
  await checkedUser(result.access_token);if(started!==generation)return;token=result.access_token;newFactor=false;code.value='';secret.value='';manual.hidden=true;copyStatus.textContent='';qr.removeAttribute('src');qr.hidden=true;enroll.hidden=true;verify.hidden=true;success.hidden=false;status.textContent='Two-factor authentication verified.';
 }catch(_){if(started===generation){code.value='';status.textContent='The code could not be verified. Check the code and connection, then try again.';}}
 finally{busy=false;verifying=false;verify.querySelector('button').disabled=false;}
});
doc.querySelector('#cancel').onclick=doc.querySelector('#cancel-enrollment').onclick=()=>{const t=token,id=newFactor&&!verifying?factor:'';clear();if(id)void discardUnverified(t,id);status.textContent='Sign-in cancelled.';};
doc.querySelector('#signout').onclick=async()=>{const t=token;clear();status.textContent='Signed out.';if(t)try{await fetch(base+'/auth/v1/logout',Object.assign({},opts,{method:'POST',headers:Object.assign({},common,{Authorization:'Bearer '+t})}));}catch(_){} };
})();
