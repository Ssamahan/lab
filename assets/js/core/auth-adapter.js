/* Lab Systems sign-in boundary.
   Every screen signs in, signs out and reads the session through window.LS.authAdapter:
     signIn(username, password, options) → {ok, user} | {ok:false, reason, throttled?}
     signOut()                                  → {ok}
     getSession()                               → {user, role, expired}
     role                                       → the signed-in role, or null
     firstRouteFor(user)                        → the screen a fresh sign-in opens
   The cloud Auth users/profiles are not live in this deployment, so the existing
   device-local provider remains selected. Switch the <meta name="lab-auth-provider">
   flag to "supabase" only once a cloud provider and a trusted role lookup have been
   installed and verified; the adapter never silently falls back from cloud to local.
   Passwords pass through this file in memory only: never logged, never persisted,
   never echoed in a result. */
(function(){
'use strict';
const LS=window.LS||{},auth=LS.auth;
if(!auth) return;
const flag=document.querySelector('meta[name="lab-auth-provider"]');
const provider=String((flag&&flag.content)||'local').toLowerCase()==='supabase'?'supabase':'local';
const localSignIn=auth.login.bind(auth);

/* Tells the sign-in page a credential check has finished. Only ok / not ok travels —
   never the credentials, a code, or a reason that might echo them. */
function announce(result){
  try{ document.dispatchEvent(new CustomEvent('lab:auth-result',{detail:{ok:!!(result&&result.ok)}})); }catch(e){}
  return result;
}
/* The laboratory's wording for the two refusals a user can act on. The internal
   auth.login reasons stay as they are; the adapter presents these. */
function presentable(result){
  if(!result||result.ok!==false||result.needRotate||result.needEnroll) return result;
  const reason=String(result.reason||'');
  const out={...result};
  if(/no account matches|incorrect password/i.test(reason)) out.reason='Username or password is incorrect.';
  const wait=reason.match(/wait\s+(\d+)\s+(minute|second)/i);
  if(result.throttled||/too many tries/i.test(reason)){
    const n=wait?Number(wait[1]):1;
    const minutes=wait&&wait[2].toLowerCase().startsWith('second')?Math.max(1,Math.ceil(n/60)):Math.max(1,n);
    out.reason=`Too many attempts, try again in ${minutes} minute${minutes===1?'':'s'}.`;
    out.throttled=true;
  }
  return out;
}

const adapter={
  provider,
  async signIn(username,password,options){
    if(provider==='supabase'){
      // Cloud sign-in maps the username to username@lab.local once accounts exist.
      return announce({ok:false,reason:'Cloud sign-in is not enabled for this workspace yet.'});
    }
    const result=await localSignIn({...(options||{}),username,password});
    return announce(presentable(result));
  },
  getSession(){
    let expired=false;
    try{
      const raw=localStorage.getItem('labSystems.session.v2')||sessionStorage.getItem('labSystems.session.v2');
      const saved=raw?JSON.parse(raw):null;
      expired=!!(saved&&saved.expires&&saved.expires<=Date.now()&&!saved.visitor);
    }catch(e){}
    return {user:auth.user||null,role:auth.user&&auth.user.role||null,expired};
  },
  async signOut(){auth.logout();return {ok:true};},
  get role(){return auth.user&&auth.user.role||null;},
  /* Where a fresh sign-in lands: the administrator's Command Center, otherwise the
     first screen in navigation order the role may open (or the console route already
     in the address bar, when that role may open it). */
  firstRouteFor(user){
    const routes=(LS.shell&&LS.shell.ROUTES)||{};const ids=Object.keys(routes);
    const permitted=id=>auth.canAs(user&&user.role,routes[id].permission);
    if(/^(admin|sysadmin)$/i.test(String(user&&user.role||''))) return 'dash';
    const hash=String(location.hash||'').replace(/^#\/?/,'').split('?')[0];
    if(routes[hash]&&permitted(hash)) return hash;
    return ids.find(id=>id!=='dash'&&permitted(id))||'dash';
  }
};
window.LS.authAdapter=adapter;
/* The existing MFA and password-rotation steps still run through auth.login /
   confirmEnrollment / completeRotation; each now announces that it has finished so the
   sign-in page can re-enable the form. Their reasons are unchanged for other callers. */
auth.login=async function(options){ return announce(await localSignIn(options)); };
['confirmEnrollment','completeRotation'].forEach(name=>{
  const step=auth[name];
  if(typeof step!=='function') return;
  auth[name]=async function(o){ return announce(await step.call(auth,o)); };
});
})();
