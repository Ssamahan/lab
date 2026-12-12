/* Login-page presentation and focus states. Authentication remains behind authAdapter. */
(function(){
'use strict';
const LS=window.LS||{},auth=LS.auth,d=document;
if(!auth) return;
function visibleState(offlineNow){
  const adapter=LS.authAdapter;
  const session=adapter&&adapter.getSession?adapter.getSession():{expired:false};
  const offline=d.getElementById('authOffline'),expired=d.getElementById('authSessionExpired');
  /* The browser's own online/offline events decide; before any has fired, navigator.onLine does. */
  if(offline) offline.hidden=!(typeof offlineNow==='boolean'?offlineNow:navigator.onLine===false);
  if(expired) expired.hidden=!session.expired;
}
function cleanError(text){
  const msg=String(text||'').trim();
  if(/no account matches|incorrect password/i.test(msg)) return 'Username or password is incorrect.';
  const wait=msg.match(/(?:wait|in)\s+(\d+)\s+(minute|second)/i);
  if(/too many tries|too many attempts/i.test(msg)){
    const n=wait?Number(wait[1]):1;
    const minutes=wait&&wait[2].toLowerCase().startsWith('second')?Math.max(1,Math.ceil(n/60)):Math.max(1,n);
    return `Too many attempts, try again in ${minutes} minute${minutes===1?'':'s'}.`;
  }
  return msg;
}
function bindScreen(){
  const screen=d.getElementById('auth'),form=d.getElementById('authForm');
  if(!screen||!form||form.dataset.loginPresentation==='ready') return;
  form.dataset.loginPresentation='ready';
  const error=d.getElementById('authErr'),errorMessage=d.getElementById('authErrMessage'),submit=d.getElementById('authSubmit');
  const pass=d.getElementById('authPass'),user=d.getElementById('authUser');
  const notice=LS.authAdapter&&LS.authAdapter.getRestoreNotice?LS.authAdapter.getRestoreNotice():null;
  if(notice&&notice.message){
    if(errorMessage) errorMessage.textContent=String(notice.message);
    const feedback=d.getElementById('authFeedback');
    if(feedback) feedback.hidden=false;
    if(error) error.hidden=false;
    const retry=d.getElementById('authRetry');if(retry) retry.hidden=true;
  }
  const tabs=[...screen.querySelectorAll('[data-auth-tab]')];
  const controls=[...form.querySelectorAll('input,select,textarea,button[type="button"]')];
  let busy=false;
  const setBusy=state=>{
    busy=!!state;form.setAttribute('aria-busy',String(busy));
    controls.forEach(el=>{el.disabled=busy;});
    tabs.forEach(el=>{el.disabled=busy;});
    if(submit){
      submit.disabled=busy;submit.classList.toggle('is-loading',busy);
      submit.innerHTML=busy?'<span class="login-spinner" aria-hidden="true"></span><span>Signing in…</span>':'<span class="login-submit-label">Sign in</span>';
    }
  };
  /* Every credential check ends by announcing its result (lab:auth-result, carrying
     only ok/not ok), which is what re-enables the form — never the error text, since
     the flow clears the message before it starts and again when it changes step. */
  d.addEventListener('lab:auth-result',event=>{
    if(event&&event.detail&&event.detail.ok===true)return;
    setBusy(false);
  });
  const normalizeError=()=>{
    const target=errorMessage||error;
    if(!target) return;
    const message=cleanError(target.textContent);
    if(!message) return;
    if(target.textContent!==message) target.textContent=message;
    const creds=/username or password is incorrect/i.test(message);
    [user,pass].forEach(field=>{
      if(!field) return;
      if(creds){field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby','authErr');}
      else field.removeAttribute('aria-invalid');
    });
  };
  form.addEventListener('submit',event=>{
    if(busy){event.preventDefault();event.stopImmediatePropagation();return;}
    [user,pass].forEach(field=>field&&field.removeAttribute('aria-invalid'));
    setBusy(true);
    window.setTimeout(()=>{if(busy&&!screen.hidden)setBusy(false);},30000);
  },true);
  if(errorMessage||error){
    const observer=new MutationObserver(normalizeError);
    observer.observe(errorMessage||error,{subtree:true,childList:true,characterData:true});
  }
  const screenObserver=new MutationObserver(()=>{if(screen.hidden)setBusy(false);});
  screenObserver.observe(screen,{attributes:true,attributeFilter:['hidden']});
  const eye=d.getElementById('authShowPw');
  if(eye) eye.addEventListener('click',()=>{
    const shown=pass&&pass.type==='text';eye.setAttribute('aria-label',shown?'Hide password':'Show password');eye.setAttribute('aria-pressed',String(!!shown));
  });
  tabs.forEach(tab=>tab.addEventListener('click',()=>{
    tabs.forEach(item=>item.setAttribute('aria-selected',String(item===tab)));
  }));
  form.addEventListener('input',event=>{
    if(event.target===user||event.target===pass) event.target.removeAttribute('aria-invalid');
  });
  visibleState();
}
const mount=auth.mount.bind(auth);
let successHandler=null;
/* The sign-in screen is mounted once; every later showing (sign-out, “Overview” and
   back, #/login) re-uses the same wiring and only swaps the success callback, so a
   submit can never start two sign-in attempts at once. */
auth.mount=function(onSuccess){
  successHandler=onSuccess||null;
  const screen=d.getElementById('auth');if(!screen) return;
  /* The page's own palette follows the device's theme setting (auto → light unless the
     device asks for dark), instead of the dark default baked into <html>. */
  try{ if(LS.shell&&LS.shell.applyTheme) LS.shell.applyTheme(); }catch(e){}
  const focusFirst=()=>{const userField=d.getElementById('authUser');if(userField)window.requestAnimationFrame(()=>{if(!userField.value)userField.focus({preventScroll:true});});};
  if(screen.dataset.loginMounted==='1'){screen.hidden=false;bindScreen();visibleState();focusFirst();return;}
  screen.dataset.loginMounted='1';
  mount(user=>{
    const route=LS.authAdapter&&LS.authAdapter.firstRouteFor?LS.authAdapter.firstRouteFor(user):'dash';
    if(successHandler) successHandler(user);
    const current=String(location.hash||'').replace(/^#\/?/,'').split('?')[0]||'dash';
    if(LS.shell&&LS.shell.go&&route!==current) window.setTimeout(()=>{LS.shell.go(route);},0);
  });
  bindScreen();visibleState();focusFirst();
};
window.addEventListener('online',()=>visibleState(false));
window.addEventListener('offline',()=>visibleState(true));
})();
