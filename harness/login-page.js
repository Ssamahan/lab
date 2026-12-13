'use strict';
/* Sign-in page + auth adapter contract: markup, states, routing, and the rule that no
   credential is ever logged, persisted, or echoed in a result. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM,VirtualConsole}=require('jsdom');
const ROOT=path.resolve(__dirname,'..');
const VERSION=require(path.join(ROOT,'package.json')).version;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
(async()=>{
  const errors=[];const vc=new VirtualConsole();
  vc.on('jsdomError',e=>{ if(!/Not implemented: (navigation|window.scrollTo|window.scroll|window.open)/.test(e.message)) errors.push('jsdom: '+e.message); });
  vc.on('error',(...a)=>errors.push('console.error: '+a.join(' ')));
  const dom=new JSDOM(read('index.html'),{url:'http://localhost/#/login',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window,d=w.document;
  /* Every signed-out address opens the static landing; the visitor must explicitly choose Sign in. */
  const bootErrors=[];const bootDom=new JSDOM('<!doctype html><div id="boot"><span id="bootStatus"></span></div><div id="landing" hidden></div><div id="auth" hidden></div><div id="app" hidden></div>',{url:'http://localhost/',runScripts:'outside-only',virtualConsole:new VirtualConsole()});
  const bw=bootDom.window;let shown=0,signedIn=0;
  bw.LSU={esc:s=>String(s)};bw.localStorage.setItem('labSystems.v1','{}');
  bw.LS={store:{init(){}},i18n:{init(){}},sync:{start(){}},auth:{user:null,init(){}},ui:{toast(){}},shell:{ROUTES:{},afterAuth(){},route(){},version(){return 'test';}},landing:{show(){shown++;},signIn(){signedIn++;},enterAsVisitor(){}}};
  bw.fetch=async()=>({ok:false});bw.eval(read('assets/js/core/boot.js'));await new Promise(r=>setTimeout(r,400));
  assert.equal(signedIn,0,'boot never opens the sign-in form automatically');assert.equal(shown,1,'the static landing is the signed-out default');
  bootDom.window.close();

  /* Adapter + page wiring, with the real modules. */
  w.matchMedia=w.matchMedia||(()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
  w.ResizeObserver=w.ResizeObserver||class{observe(){} unobserve(){} disconnect(){}};
  w.eval(read('assets/js/core/icons.js'));w.eval(read('assets/js/core/seed.js'));w.eval(read('assets/js/core/utils.js'));w.eval(read('assets/js/core/store.js'));w.eval(read('assets/js/core/ui.js'));
  w.eval(read('assets/js/core/crypto.js'));w.eval(read('assets/js/core/shell.js'));w.eval(read('assets/js/core/auth.js'));
  try{ w.LS.store.init(); }catch(e){}
  assert.equal(d.querySelector('meta[name="lab-auth-provider"]').content,'supabase-bff','production index selects the server-side BFF provider');
  /* The rest of this harness exercises the retained local adapter contract in isolation. */
  d.querySelector('meta[name="lab-auth-provider"]').content='local';
  w.eval(read('assets/js/core/auth-adapter.js'));w.eval(read('assets/js/core/login-page.js'));
  const A=w.LS.auth,AD=w.LS.authAdapter;assert(AD,'auth adapter is installed');
  for(const k of ['signIn','signOut','getSession','firstRouteFor']) assert.equal(typeof AD[k],'function','adapter.'+k);
  assert('role' in AD,'adapter.role');assert.equal(AD.provider,'local','default provider is the local adapter');
  assert.equal(d.querySelector('meta[name="lab-auth-provider"]').content,'local','provider flag is switchable in one place');
  const css=read('assets/css/auth-page.css'),tokens=read('assets/css/lab-tokens.css');
  assert(/--lab-canvas:#FAFAF9/.test(tokens)&&/--lab-accent:#0F766E/.test(tokens)&&/--lab-ok:#15803D/.test(tokens)&&/--lab-ink:#1C1917/.test(tokens),'shared design tokens');
  assert(/\[data-theme="ink"\]/.test(tokens)&&/--lab-accent:#5EEAD4/.test(tokens),'dark theme through tokens');
  /* the Command Center sheet is requested by css-late.js (same ?v= as the page), after the first paint */
  assert(new RegExp(`assets\\/css\\/lab-tokens\\.css\\?v=${VERSION}`).test(read('index.html'))&&/assets\/css\/command-center\.css'\+suffix/.test(read('assets/js/core/css-late.js')),'both pages load the shared tokens');
  assert(/\.login-submit\{[^}]*height:48px!important/.test(css),'48px primary button');assert(/font-size:16px/.test(css),'sign-in inputs avoid mobile browser zoom');
  assert(/@media\(max-width:1023px\)/.test(css)&&/\.auth-trust\{display:none\}/.test(css),'single-column sign-in and hidden trust card below 1024px');
  assert(/prefers-reduced-motion/.test(css),'reduced motion');
  for(const f of ['assets/js/core/auth-adapter.js','assets/js/core/login-page.js'])
    assert(!/console\./.test(read(f)),f+' must not log');
  assert(!/setItem\(/.test(read('assets/js/core/login-page.js')),'the sign-in page must not persist credentials');

  w.LS.landing={show(){d.getElementById('auth').hidden=true;},signIn(){d.getElementById('auth').hidden=false;w.LS.auth.mount(()=>{});}};
  A.user=null;
  const restoreNotice=AD.getRestoreNotice;
  AD.getRestoreNotice=()=>({message:'Session cookie was not accepted. Sign in again. Support code: SESSION-401.',retryable:false});
  w.LS.landing.signIn();
  const screen=d.getElementById('auth'),form=d.getElementById('authForm'),user=d.getElementById('authUser'),pass=d.getElementById('authPass'),err=d.getElementById('authErr');
  assert.equal(screen.hidden,false);
  assert.equal(err.textContent.trim(),'Session cookie was not accepted. Sign in again. Support code: SESSION-401.','session verification failures are shown with a short support code');
  AD.getRestoreNotice=restoreNotice;
  assert.equal(d.querySelector('label[for="authUser"]').textContent.trim(),'Username');assert.equal(d.querySelector('label[for="authPass"]').textContent.trim(),'Password');
  assert.equal(d.querySelectorAll('#auth .auth-tabs, #auth [role="tab"]').length,0,'the stray Password tab is removed from the form header');
  assert.equal(user.compareDocumentPosition(pass)&w.Node.DOCUMENT_POSITION_FOLLOWING,w.Node.DOCUMENT_POSITION_FOLLOWING,'Username precedes Password');
  assert.equal(user.getAttribute('autocomplete'),'username');assert.equal(user.getAttribute('autocapitalize'),'none');
  assert.equal(pass.getAttribute('autocomplete'),'current-password');assert.equal(pass.getAttribute('type'),'password');
  assert.equal(d.getElementById('authShowPw').getAttribute('aria-label'),'Show password');
  assert.equal(err.getAttribute('role'),'alert');assert.equal(d.getElementById('authSubmit').getAttribute('type'),'submit');
  assert.equal(d.querySelectorAll('#auth .auth-trust li').length,3,'three trust points');
  assert.match(d.querySelector('#auth .login-standard').textContent,/Offline-first\s*·\s*ISO 15189 aligned/);
  assert.match(d.querySelector('#auth .login-help').textContent,/Need account help or a password reset\? Contact the laboratory manager/);
  assert.doesNotMatch(d.querySelector('#auth .login-help').innerHTML,/email-login|staff-password-reset|sysadmin-preview|staff-catalog/);
  assert.match(d.querySelector('#auth .login-foot').textContent,new RegExp(`v${VERSION}`));
  assert.equal(d.getElementById('authSessionExpired').hidden,true);assert.equal(d.getElementById('authOffline').hidden,true);

  /* Double submit is suppressed at the form boundary until the pending auth result settles. */
  const originalAdapterSignIn=AD.signIn;let pendingAttempts=0,releasePending;
  AD.signIn=()=>{pendingAttempts++;return new Promise(resolve=>{releasePending=resolve;});};
  user.value='kelvin';pass.value='test-only-password';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(pendingAttempts,1,'a second submit cannot start another login request');
  assert.equal(d.getElementById('authSubmit').disabled,true,'Sign in stays disabled while authentication is pending');
  releasePending({ok:false,reason:'Sign-in service is temporarily unavailable.'});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(form.getAttribute('aria-busy'),'false','the form unlocks when the pending request settles');
  AD.signIn=originalAdapterSignIn;

  /* Wrong credentials: one message, fields flagged, form re-enabled. */
  w.localStorage.removeItem('labSystems.attempts.v1');
  user.value='nobody';pass.value='test-only-password';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(form.getAttribute('aria-busy'),'true');assert.equal(pass.disabled,true);
  await new Promise(r=>setTimeout(r,500));
  assert.equal(d.getElementById('authFeedback').hidden,false);assert.equal(err.textContent.trim(),'Username or password is incorrect.');
  assert.equal(d.getElementById('authRetry').hidden,true,'incorrect credentials do not offer a misleading service retry');
  assert.equal(user.getAttribute('aria-invalid'),'true');assert.equal(pass.getAttribute('aria-invalid'),'true');
  assert.equal(form.getAttribute('aria-busy'),'false');assert.equal(pass.disabled,false);assert.equal(pass.value,'test-only-password','the typed password is left to the user');
  assert(!/nobody|test-only-password/.test(err.textContent),'error never echoes input');

  /* Service outages show a distinct cause and Retry reruns the same sign-in form. */
  const retry=d.getElementById('authRetry'),originalSignIn=AD.signIn;let retryAttempts=0;
  AD.signIn=async()=>{
    retryAttempts++;
    const result=retryAttempts===1
      ?{ok:false,reason:'Sign-in service is not reachable (route error). Support code: SERVICE-503.',retryable:true}
      :{ok:false,reason:'Username or password is incorrect.',retryable:false};
    d.dispatchEvent(new w.CustomEvent('lab:auth-result',{detail:{ok:false}}));
    return result;
  };
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await new Promise(r=>setTimeout(r,20));
  assert.match(err.textContent,/sign-in service is not reachable \(route error\)/i,'service failure is not presented as bad credentials');
  assert.match(err.textContent,/Support code: SERVICE-503/,'support code is shown with the route error');
  assert.equal(retry.hidden,false,'retryable service failure offers Retry');
  retry.click();await new Promise(r=>setTimeout(r,30));
  assert.equal(retryAttempts,2,'Retry makes a second request with the current form values');
  assert.equal(err.textContent.trim(),'Username or password is incorrect.');assert.equal(retry.hidden,true,'credential failure hides service retry');
  AD.signIn=originalSignIn;

  /* Direct adapter calls: no credential in the result; lock-out message in minutes. */
  w.localStorage.removeItem('labSystems.attempts.v1');
  const bad=await AD.signIn('nobody','test-only-password');assert.equal(bad.ok,false);assert(!('password' in bad),'result carries no password');
  w.localStorage.setItem('labSystems.attempts.v1',JSON.stringify({nobody:{count:4,until:Date.now()+2*60000}}));
  const locked=await AD.signIn('nobody','x');assert.equal(locked.ok,false);assert.match(locked.reason,/^Too many attempts, try again in \d+ minutes\.$/);
  w.localStorage.removeItem('labSystems.attempts.v1');

  /* Offline and expired-session banners. */
  w.dispatchEvent(new w.Event('offline'));assert.equal(d.getElementById('authOffline').hidden,false);
  w.dispatchEvent(new w.Event('online'));assert.equal(d.getElementById('authOffline').hidden,true);
  w.localStorage.setItem('labSystems.session.v2',JSON.stringify({userId:'u1',expires:Date.now()-1000}));
  assert.equal(AD.getSession().expired,true);w.dispatchEvent(new w.Event('online'));assert.equal(d.getElementById('authSessionExpired').hidden,false);
  w.localStorage.removeItem('labSystems.session.v2');w.dispatchEvent(new w.Event('online'));assert.equal(d.getElementById('authSessionExpired').hidden,true);

  /* Routing after success and the session view. */
  assert.equal(AD.firstRouteFor({role:'Admin'}),'dash','sysadmin lands on the Command Center');
  assert.equal(AD.firstRouteFor({role:'Technologist'}),'samples');assert.equal(AD.firstRouteFor({role:'Viewer'}),'samples');
  w.location.hash='#/revenue';assert.equal(AD.firstRouteFor({role:'Viewer'}),'samples','a route the role may not open is skipped');
  w.location.hash='#/eqa';assert.equal(AD.firstRouteFor({role:'Viewer'}),'eqa','an open console route is kept');
  w.location.hash='#/login';
  A.user={id:'u1',role:'Admin',name:'Kelvin'};assert.equal(AD.role,'Admin');assert.equal(AD.getSession().role,'Admin');
  await AD.signOut();assert.equal(A.user,null);assert.equal(AD.role,null);assert.equal(AD.getSession().user,null);

  /* Showing the page again must not add a second submit path. */
  const before=A.login;w.LS.landing.signIn();assert.equal(A.login,before);assert.equal(screen.dataset.loginMounted,'1');
  if(errors.length) throw Error(errors.join(' | '));
  console.log('login-page: static landing is the signed-out default; explicit sign-in adapter contract, states, routing and no-credential rules hold');
  dom.window.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
setTimeout(()=>{console.error('login-page: timed out');process.exit(1);},20000).unref?.();
