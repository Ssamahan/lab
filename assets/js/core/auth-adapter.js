/* Adapter between the existing role-oriented console and the server-backed BFF auth.
   Supabase identity tokens and email stay on the server; local data is never cleared. */
(function(){
'use strict';
const LS=window.LS||{},auth=LS.auth;
if(!auth)return;
const flag=document.querySelector('meta[name="lab-auth-provider"]');
const requestedProvider=String((flag&&flag.content)||'local').trim().toLowerCase()||'local';
const provider=requestedProvider==='local'||requestedProvider==='supabase-bff'?requestedProvider:'unavailable';
const localSignIn=auth.login.bind(auth);
const SESSION_KEY='labSystems.session.v2';
let serverSession=false;
let restoreNotice=null;
function hasSavedServerMarker(){
  try{
    const raw=localStorage.getItem(SESSION_KEY)||sessionStorage.getItem(SESSION_KEY);
    const saved=raw?JSON.parse(raw):null;
    return !!(saved&&saved.method==='supabase-bff'&&Number(saved.expires)>Date.now());
  }catch(_){return false;}
}

function announce(result){
  try{document.dispatchEvent(new CustomEvent('lab:auth-result',{detail:{ok:!!(result&&result.ok)}}));}catch(_){}
  return result;
}
function presentable(result){
  if(!result||result.ok!==false||result.needRotate||result.needEnroll)return result;
  const reason=String(result.reason||'');
  const out={...result};
  if(/no account matches|incorrect password|invalid credentials/i.test(reason))out.reason='Username or password is incorrect.';
  const wait=reason.match(/wait\s+(\d+)\s+(minute|second)/i);
  if(result.throttled||/too many tries/i.test(reason)){
    const n=wait?Number(wait[1]):1;
    const minutes=wait&&wait[2].toLowerCase().startsWith('second')?Math.max(1,Math.ceil(n/60)):Math.max(1,n);
    out.reason=`Too many attempts, try again in ${minutes} minute${minutes===1?'':'s'}.`;
    out.throttled=true;
  }
  return out;
}
function mapServerUser(remote){
  if(!remote||typeof remote.username!=='string'||typeof remote.role!=='string')return null;
  const username=remote.username.trim().toLowerCase();
  const role=String(remote.role);
  if(!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(username)||auth.ROLES.indexOf(role)<0)return null;
  /* Never inherit device-local account IDs or fields. In particular, the local seed
     ID `u1` carries local-only name visibility and administrator affordances. */
  return {
    id:'server-'+username,
    username,
    name:String(remote.name||username),
    role,
    email:'',
    title:'Server-managed account'
  };
}
function writeLocalMarker(user,expiresAt,persist){
  const now=Date.now();
  auth.user=user;
  auth.session={userId:user.id,started:now,last:now,expires:expiresAt||now+12*60*60*1000,
    persist:!!persist,method:'supabase-bff'};
  try{
    localStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_KEY);
    (persist?localStorage:sessionStorage).setItem(SESSION_KEY,JSON.stringify(auth.session));
  }catch(_){}
}
function applyServerSession(result){
  const user=mapServerUser(result&&result.user);
  if(!user)return false;
  const expiry=Date.parse(result.expires_at||'');
  if(!Number.isFinite(expiry)||expiry<=Date.now())return false;
  try{if(auth.closeNames)auth.closeNames();}catch(_){}
  writeLocalMarker(user,expiry,expiry-Date.now()>24*60*60*1000);
  serverSession=true;
  return true;
}
function clearLocalMarker(){
  try{localStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_KEY);}catch(_){}
}
function clearInMemoryUser(){
  serverSession=false;
  auth.user=null;
  auth.session=null;
  try{if(auth.closeNames)auth.closeNames();}catch(_){}
  try{if(LS.store&&LS.store.clearReportVaultSource)LS.store.clearReportVaultSource();}catch(_){}
  clearLocalMarker();
}
function expireServerSession(){
  if(provider!=='supabase-bff'||!serverSession)return false;
  clearInMemoryUser();
  try{document.dispatchEvent(new CustomEvent('lab:auth-expired'));}catch(_){}
  try{if(LS.ui&&LS.ui.toast)LS.ui.toast('Server sign-in expired. Your local records and queued changes are still here; sign in again before syncing.',{type:'warn',duration:9000});}catch(_){}
  let routed=false;
  try{if(LS.landing&&LS.landing.signIn){LS.landing.signIn();routed=true;}}catch(_){}
  if(!routed)try{if(LS.shell&&LS.shell.refresh)LS.shell.refresh();}catch(_){}
  return true;
}

const adapter={
  provider,
  async signIn(username,password,options){
    restoreNotice=null;
    if(provider==='local')return announce(presentable(await localSignIn({...(options||{}),username,password})));
    if(provider!=='supabase-bff')return announce({ok:false,reason:'This build requests an unsupported sign-in provider. Local sign-in is disabled.'});
    try{
      if(!window.LSBff)throw new Error('Sign-in service is not available in this build.');
      const result=await window.LSBff.signIn({username,password,remember:!!(options&&options.remember)});
      if(!applyServerSession(result))throw new Error('Sign-in service returned an invalid session.');
      try{
        if(auth.logAttempt)auth.logAttempt(true,auth.user);
        if(LS.store){
          LS.store.audit({action:'auth.login',entity:'security',entityId:auth.user.id,detail:auth.user.name+' signed in · '+auth.user.role});
          LS.store.save();
        }
      }catch(_){}
      restoreNotice=null;
      return announce({ok:true,user:auth.user});
    }catch(error){
      clearInMemoryUser();
      return announce({ok:false,reason:(error&&error.message)||'Sign-in failed. Try again.',retryable:!!(error&&error.retryable)});
    }
  },
  async restore(){
    if(provider==='local')return {ok:true,user:auth.user||null,local:true};
    if(provider!=='supabase-bff'){clearInMemoryUser();return {ok:false,code:'provider_unavailable'};}
    const hadMarker=hasSavedServerMarker();
    if(!window.LSBff){
      const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
      restoreNotice=hadMarker?{message:'The saved session could not be checked. It has not been cleared. Support code: SESSION-CLIENT.',retryable:true}:null;
      return {ok:false,code:offline?'network':'service_unavailable',offline,retryable:true};
    }
    const result=await window.LSBff.restore();
    if(result&&result.ok&&applyServerSession(result)){
      restoreNotice=null;
      return {ok:true,user:auth.user,server:true};
    }
    const explicitSignOut=!!(result&&result.signedOut&&Number(result.status)===401&&
      (result.code==='signed_out'||result.code==='access_revoked'));
    if(explicitSignOut){
      clearInMemoryUser();
      restoreNotice=hadMarker?{
        message:result.code==='access_revoked'
          ?'The server revoked this session. Sign in again. Support code: SESSION-REVOKED.'
          :'Session cookie was not accepted. Sign in again. Support code: SESSION-401.',
        retryable:false
      }:null;
      return {ok:false,code:result.code,signedOut:true};
    }
    if(serverSession&&auth.user)
      return {ok:true,user:auth.user,server:true,temporarilyUnverified:true,reason:result&&result.reason};
    if(!hadMarker&&!serverSession&&auth.user&&!String(auth.user.id||'').startsWith('server-'))
      clearInMemoryUser();
    const offline=!!(result&&result.code==='network')||typeof navigator!=='undefined'&&navigator.onLine===false;
    const code=result&&result.status?`SESSION-${result.status}`:'SESSION-NETWORK';
    restoreNotice=hadMarker?{
      message:`The session could not be verified and was not cleared. Retry when the service is reachable. Support code: ${code}.`,
      retryable:true
    }:null;
    return {ok:false,code:result&&result.code||'session_unavailable',offline,retryable:true,reason:restoreNotice&&restoreNotice.message};
  },
  getRestoreNotice(){return restoreNotice?Object.assign({},restoreNotice):null;},
  hasServerSession(){return provider==='supabase-bff'&&serverSession;},
  clearServerSession(){
    serverSession=false;
    try{if(LS.store&&LS.store.clearReportVaultSource)LS.store.clearReportVaultSource();}catch(_){}
  },
  expireServerSession,
  async signOut(){
    serverSession=false;
    return (await auth.logout())||{ok:true};
  },
  getSession(){
    let expired=false;
    try{
      const raw=localStorage.getItem(SESSION_KEY)||sessionStorage.getItem(SESSION_KEY);
      const saved=raw?JSON.parse(raw):null;
      expired=!!(saved&&saved.expires&&saved.expires<=Date.now()&&!saved.visitor);
    }catch(_){}
    return {user:auth.user||null,role:auth.user&&auth.user.role||null,expired,server:serverSession};
  },
  get role(){return auth.user&&auth.user.role||null;},
  firstRouteFor(user){
    const routes=(LS.shell&&LS.shell.ROUTES)||{};const ids=Object.keys(routes);
    const permitted=id=>auth.canAs(user&&user.role,routes[id].permission);
    if(/^(admin|sysadmin)$/i.test(String(user&&user.role||'')))return 'dash';
    const hash=String(location.hash||'').replace(/^#\/?/,'').split('?')[0];
    if(routes[hash]&&permitted(hash))return hash;
    return ids.find(id=>id!=='dash'&&permitted(id))||'dash';
  }
};
window.LS.authAdapter=adapter;
auth.login=async function(options){
  options=options||{};
  return adapter.signIn(options.username,options.password,options);
};
['confirmEnrollment','completeRotation'].forEach(name=>{
  const step=auth[name];
  if(typeof step!=='function')return;
  auth[name]=async function(options){return announce(await step.call(auth,options));};
});
if(provider==='supabase-bff'){
  const unavailable=()=>({ok:false,reason:'This device-local account control is disabled in the server-backed sign-in build.'});
  auth.verifyCredentials=async()=>unavailable();
  auth.setPassword=async()=>unavailable();
  auth.setRole=()=>unavailable();
  auth.setTwoFactor=()=>false;
  auth.enrollTwoFactor=()=>null;
  auth.confirmTwoFactor=async()=>unavailable();
  auth.disableTwoFactor=()=>unavailable();
  auth.toggle2FA=async()=>unavailable();
  auth.confirmEnrollment=async()=>unavailable();
  auth.completeRotation=async()=>unavailable();
  auth.askNamesPassword=()=>false;
  auth.setNamesPasswordPolicy=()=>({ok:false,reason:'Password re-entry is unavailable in the server-backed sign-in build.'});
}
})();
