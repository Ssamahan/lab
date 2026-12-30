/* ============================================================================
   LAB SYSTEMS · SYNC — shared register over Supabase (optional, off by default)
   ----------------------------------------------------------------------------
   The console is offline-first: the register lives in localStorage and saving
   never waits for the network. This module is the shared copy that lets a phone
   and a PC see the same work.

   Transport: Supabase REST (PostgREST) with the project URL + anon key that the
   laboratory pastes into Settings → Cloud sync. Table: see supabase/schema.sql.

   Conflict model: one document, revision numbers. A pull only replaces the local
   register when the device has nothing unpushed; otherwise the user is asked. A
   restore point is written before anything is overwritten.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, S=LS.store;
const SY=window.LS.sync={};
const TABLE='lab_registers';
const ROW_ID='ruli-dh';
function authProviderMode(){
  if(LS.authAdapter&&typeof LS.authAdapter.provider==='string') return LS.authAdapter.provider.toLowerCase();
  try{
    const flag=document.querySelector('meta[name="lab-auth-provider"]');
    return String((flag&&flag.content)||'local').trim().toLowerCase()||'local';
  }catch(_){return 'local';}
}
const serverAuthMode=()=>authProviderMode()!=='local';
const bffAuthMode=()=>authProviderMode()==='supabase-bff';
const DEVICE_KEY='labSystems.deviceId.v1';
const STATE_KEY='labSystems.syncState.v1';
let busy=false, timer=null, listeners=[], syncSeq=0;
/* How long one network step may take, headers AND body, and how long the whole sync may
   hold the lock before it is stopped. A network that never answers must not hold the sync
   lock for ever: that is what "Syncing…" for the rest of the day was. Aborting a write
   does not prove the server rejected it, so the local queue is left intact either way. */
const NET_TIMEOUT_MS=10000, SYNC_CAP_MS=45000, MAX_TRIES=5;
SY.NET_TIMEOUT_MS=NET_TIMEOUT_MS; SY.SYNC_CAP_MS=SYNC_CAP_MS; SY.MAX_TRIES=MAX_TRIES;   /* tests may shorten them */
function networkError(){
  const e=new Error('The shared copy did not answer within '+Math.round((Number(SY.NET_TIMEOUT_MS)||NET_TIMEOUT_MS)/1000)+' seconds. Check this device’s connection — the changes stay queued and go when it answers.');
  e.timeout=true; return e;
}
/* "No connection" is a request that could not be made at all (DNS, refused, dropped).
   A request that was made and did not answer in time is a timeout: it is a failure with a
   cause, not proof that the device is offline. */
function isNetworkError(e){ return !!(e&&(e.connection||(e&&e.name==='TypeError'&&/fetch|network/i.test(e.message||'')))); }
function isTimeout(e){ return !!(e&&e.timeout); }
async function syncFetch(url, opts){
  opts=opts||{};
  const controller=new AbortController();
  const clock=setTimeout(()=>controller.abort(),Number(SY.NET_TIMEOUT_MS)||NET_TIMEOUT_MS);
  const stop=()=>clearTimeout(clock);
  let r;
  try{ r=await fetch(url,Object.assign({},opts,{signal:controller.signal})); }
  catch(e){ stop(); if(controller.signal.aborted) throw networkError();
    if(e&&e.name==='TypeError'){ const c=new Error('This device could not reach the shared copy. Check the connection — the changes stay queued and go when it returns.'); c.connection=true; throw c; }
    throw e; }
  /* The clock keeps running until the body has been read: headers that arrive and a body
     that stalls (a thick register on a weak signal) held every sync before this. */
  const guarded=read=>()=>{
    if(controller.signal.aborted) return Promise.reject(networkError());
    return Promise.race([read(),new Promise((_,rej)=>controller.signal.addEventListener('abort',()=>rej(networkError()),{once:true}))]).finally(stop);
  };
  try{ r.text=guarded(r.text.bind(r)); r.json=guarded(r.json.bind(r)); }catch(e){}
  return r;
}

/* The only thing the console needs is the PROJECT address:
     https://abcdefgh.supabase.co
   People paste all sorts of things — the REST endpoint shown under "API", a link to
   the dashboard, an address with no scheme. Sent unchanged, `…/rest/v1` ends up in
   front of `/auth/v1/token`, PostgREST answers that path with
   `404 PGRST125 Invalid path specified in request URL`, and it looks like a password
   problem when it is only a pasted path. So the address is reduced to its origin. */
function baseUrl(raw){
  let u=String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  if(!/^https?:\/\//i.test(u)) u='https://'+u;
  let parsed;
  try{ parsed=new URL(u); }catch(e){ return u.replace(/\/+$/,''); }
  /* a project on a custom domain keeps its path prefix; a supabase.co host does not */
  let path=parsed.pathname.replace(/\/+$/,'');
  if(/\/(rest|auth|storage|realtime|graphql|functions)\/v[0-9]+/i.test(path)){
    path=path.replace(/\/(rest|auth|storage|realtime|graphql|functions)\/v[0-9]+.*$/i,'');
  }
  if(/supabase\.(co|in)$/i.test(parsed.hostname)) path='';
  return parsed.origin+path;
}
SY.baseUrl=baseUrl;

/* Deep links into the Supabase dashboard. The project reference is the first label of
   a *.supabase.co host, so the app can point straight at the switch that is missing
   instead of describing where it lives. Custom domains get no link. */
function projectRef(){
  const u=cfg().url; if(!u) return null;
  try{
    const h=new URL(u).hostname;
    const m=/\.supabase\.(co|in)$/i.test(h)?h.split('.')[0]:null;
    return m&&/^[a-z0-9]{10,}$/i.test(m)?m:null;
  }catch(e){ return null; }
}
SY.projectRef=projectRef;
SY.dashboardUrl=function(path){
  const ref=projectRef();
  return ref?'https://supabase.com/dashboard/project/'+ref+'/'+(path||''):null;
};
SY.authProvidersUrl=()=>SY.dashboardUrl('auth/providers');
SY.authUsersUrl=()=>SY.dashboardUrl('auth/users');
SY.sqlEditorUrl=()=>SY.dashboardUrl('sql/new');

/* A visitor reads the shared register with the public coordinates in shared.js —
   no account of their own, no settings saved on their device, and a mode that can
   only pull. That is why a fresh or incognito window shows the real PBF marks
   instead of the built-in sample register. */
function sharedForVisitor(){
  const v=window.LS_SHARED;
  if(!v||!v.endpoint||!v.key) return null;
  if(!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor())) return null;
  return v;
}
/* A device that has never been set up still has to reach the live register: the
   deployment carries its own coordinates (shared.js), and those are what a fresh phone
   uses until somebody types something different into Settings → Cloud sync. Without
   this, every new device was "Local only" and the cloud copy was invisible to it —
   which is not syncing, it is one browser with a backup. */
function deployment(){
  const v=window.LS_SHARED;
  if(!v||!v.endpoint||!v.key) return null;
  return {endpoint:v.endpoint, key:v.key, extra:v.device||{}};
}
function cfg(){
  const vis=sharedForVisitor();
  if(vis) return {url:baseUrl(vis.endpoint), raw:vis.endpoint, key:String(vis.key).trim(),
    email:'', password:'', anonAuth:false, live:true, pollMs:15000, pushMs:700,
    /* A visitor is a key-alone reader by design: the publishable key in the header,
       no session, nothing signed in. Since the project closed anonymous writes, a
       visitor session would only be refused — and the failed sign-in attempt would
       slow the first read for nothing. Read-only is the whole mode. */
    mode:'pull', enabled:true, visitor:true, source:'visitor'};
  const c=S.settings().cloud||{};
  const bff=serverAuthMode();
  const own=!bff&&!!(c.endpoint&&c.anonKey);
  const dep=own?null:deployment();
  const endpoint=own?c.endpoint:(dep?dep.endpoint:'');
  const key=own?c.anonKey:(dep?dep.key:'');
  const base=own?c:(dep?Object.assign({},dep.extra):{});
  return {url:baseUrl(endpoint), raw:endpoint, key:String(key||'').trim(),
    /* Legacy project credentials may remain on a device after upgrading, but the
       BFF provider must never read or send them. */
    email:bff?'':(c.email||'').trim(), password:bff?'':(c.password||''), anonAuth:bff?false:!!c.anonAuth,
    live:(own?c.live!==false:(base.live!==false)),
    pollMs:Math.max(800,Number(own?c.pollMs:base.pollMs)||2500),
    pushMs:Math.max(150,Number(own?c.pushMs:base.pushMs)||700),
    mode:own?(c.mode||'push-pull'):(base.mode||'push-pull'),
    enabled:!!(endpoint&&key), source:own?'device':(dep?'deployment':'none'), deployment:!own&&!!dep}; }
SY.config=cfg;
SY.configured=()=>{ const c=cfg(); return !!(c.url&&c.key); };

function deviceId(){
  try{ let d=localStorage.getItem(DEVICE_KEY); if(!d){ d='dev-'+Math.random().toString(36).slice(2,10); localStorage.setItem(DEVICE_KEY,d); } return d; }catch(e){ return 'dev-anon'; }
}
SY.deviceId=deviceId;

function state(){ try{ return JSON.parse(localStorage.getItem(STATE_KEY)||'{}')||{}; }catch(e){ return {}; } }
function setState(patch){ const next=Object.assign(state(),patch); try{ localStorage.setItem(STATE_KEY,JSON.stringify(next)); }catch(e){} SY.emit(); return next; }
SY.state=state;
/* The shell is allowed to clear the backoff when a person presses "send now": a fresh
   instruction from a human outranks a timer set by a failure. */
SY.setState=function(patch){ try{ setState(patch||{}); return true; }catch(e){ return false; } };

/* Supabase row-level policies grant the table to the `authenticated` role, so the
   API key alone is not enough — the console needs a session. Two honest ways to get
   one, and neither is the login you use on supabase.com:

     1. a user created in Authentication → Users (email + password), or
     2. an anonymous session (Authentication → Sign In / Providers → Allow anonymous
        sign-ins), which Supabase treats as `authenticated` but which anyone holding
        the publishable key could also create.

   The session is kept in localStorage so a page reload reuses it instead of minting a
   new anonymous user every time (anonymous sign-ups are rate limited per IP). An
   expiring session is refreshed with its refresh token before the password is used. */
const SESSION_KEY='labSystems.syncSession.v1';
let session={token:null, exp:0, who:null, refresh:null, anonymous:false};
function loadSession(){
  try{ const j=JSON.parse(localStorage.getItem(SESSION_KEY)||'null'); if(j&&j.token) session=Object.assign(session,j); }catch(e){}
  return session;
}
function saveSession(){
  try{ localStorage.setItem(SESSION_KEY,JSON.stringify(session)); }catch(e){}
}
function forgetSession(){ session={token:null,exp:0,who:null,refresh:null,anonymous:false}; try{ localStorage.removeItem(SESSION_KEY); }catch(e){} }
SY.forgetSession=forgetSession;
if(serverAuthMode()){
  /* The old browser-sync tokens are no longer valid credentials for this build.
     Remove only that legacy session record; keep the register, settings and pending queue. */
  forgetSession();
}else loadSession();

function adopt(j, fallbackWho){
  session.token=j.access_token||null;
  session.refresh=j.refresh_token||session.refresh||null;
  session.anonymous=!!(j.user&&j.user.is_anonymous);
  session.who=(j.user&&j.user.email)||fallbackWho||(session.anonymous?'anonymous':null);
  session.exp=Date.now()+Math.max(60,(j.expires_in||3600)-90)*1000;
  saveSession(); SY.emit();
  return session.token;
}

async function authError(r, body, c, mode){
  let msg=body.slice(0,180), code='';
  try{ const j=JSON.parse(body); msg=j.error_description||j.msg||j.error||j.message||msg; code=j.code||j.code_error||''; }catch(e){}
  if(r.status===404||code==='PGRST125'){
    return authErr('Supabase sign-in failed (404) — there is no auth service at '+c.url+'/auth/v1/token. Either the project address is wrong, or it has a path on the end (use only https://<project>.supabase.co).');
  }
  if(/email_not_confirmed/i.test(code)||/email not confirmed/i.test(msg)){
    return authErr('Supabase found that user but it was never confirmed, so it refuses the sign-in. In Authentication → Users open the user and press Confirm, or untick "Confirm email" in Authentication → Sign In / Providers → Email. Supabase only shows the "Auto Confirm User" switch while email confirmations are ON.');
  }
  if(r.status===422&&/anonymous/i.test(msg)){
    return authErr('This project has anonymous sign-ins switched off, so Supabase refuses to create a session. Turn it on here: '
      +(SY.authProvidersUrl()||'Supabase dashboard → Authentication → Sign In / Providers')
      +' — the switch is called “Allow anonymous sign-ins”. Or fill in a project user email and password instead.');
  }
  if(r.status===422&&/signups? (are )?(not allowed|disabled)|signup is disabled/i.test(msg)){
    return authErr('This project has sign-ups disabled, so no session can be created from the app. Either turn on “Allow anonymous sign-ins” in Authentication → Sign In / Providers, or create a user in Authentication → Users and type its email and password.');
  }
  if(r.status===400&&/invalid login credentials/i.test(msg)){
    let anonymousAllowed=null;
    try{ const st=await SY.authSettings(false); if(st&&st.external) anonymousAllowed=!!st.external.anonymous_users; }catch(e){}
    const e=authErr('Supabase does not recognise that email and password. This is the app user from Authentication → Users, not the login you use on supabase.com. Create one there (Add user → Auto confirm), or use the same route as the other device — if that one runs on an anonymous session, this one needs the same.');
    e.badCredentials=true;
    e.anonymousAllowed=anonymousAllowed;
    return e;
  }
  if(r.status===422&&/email/i.test(msg)){
    return authErr('Supabase rejected the sign-in: '+msg+'. Use a real-looking address such as lab@rulidh.rw.');
  }
  if(r.status===401&&/api key/i.test(msg)){
    const e=authErr('Supabase sign-in failed (401) — the project does not accept the shared key in this build. '
      +'The app is sending '+keyFingerprint(c.key)+' to '+c.url.replace(/^https?:\/\//,'')+', and the project answered “'+msg+'”. '
      +'That key is not one this project issued: check it in Supabase → Project Settings → API keys → publishable key. If the project was migrated to the new key format, the publishable key replaces the old anon key everywhere.');
    e.keyRejected=true;
    return e;
  }
  const err=new Error('Supabase sign-in failed ('+r.status+') — '+msg);
  err.auth=true;
  return err;
}
function authErr(msg){ const e=new Error(msg); e.auth=true; return e; }

/* `/auth/v1/settings` is public and reports the project's Auth switches. Asking it
   first turns "Anonymous sign-ins are disabled" from a surprise into a sentence with a
   link, and it costs one request that is cached for a minute. */
let settingsCache={at:0, val:null};
SY.authSettings=async function(force){
  if(serverAuthMode()) return null;
  const c=cfg();
  if(!c.url||!c.key) return null;
  if(!force && settingsCache.val && Date.now()-settingsCache.at<60000) return settingsCache.val;
  try{
    const r=await syncFetch(c.url+'/auth/v1/settings',{headers:{'apikey':c.key}});
    if(!r.ok) return settingsCache.val;
    const j=await r.json();
    settingsCache={at:Date.now(), val:j};
    return j;
  }catch(e){ return settingsCache.val; }
};

/* 1 — anonymous session. POST /auth/v1/signup with an empty body. */
async function anonymousSignIn(force){
  const c=cfg();
  /* An explicit test must not be answered from a minute-old cache: the operator may
     have flipped the toggle ten seconds ago. */
  const st=await SY.authSettings(!!force);
  if(st&&st.external&&st.external.anonymous_users===false){
    throw authErr('This project has anonymous sign-ins switched off, so Supabase refuses to create a session. Turn it on here: '
      +(SY.authProvidersUrl()||'Supabase dashboard → Authentication → Sign In / Providers')
      +' (the switch is called “Allow anonymous sign-ins”; it takes effect immediately). Or use the other route: create a user in Authentication → Users and type its email and password above.');
  }
  const attempt=async(extra)=>syncFetch(c.url+'/auth/v1/signup',{
    method:'POST',
    headers:Object.assign({'apikey':c.key,'Content-Type':'application/json'},extra||{}),
    body:'{}'
  });
  let r=await attempt();
  let body=await r.text();
  /* Two conventions are in the wild: the key in `apikey` alone, and the key as the
     bearer token. A publishable key is public, so trying the second shape after the
     first is refused costs one request and removes a whole class of 401s. */
  if((r.status===401||r.status===403)&&/api key|jwt|apikey/i.test(body||'')){
    try{
      const r2=await attempt({Authorization:'Bearer '+c.key});
      const b2=await r2.text();
      if(r2.ok){ r=r2; body=b2; } else { r=r2; body=b2; }
    }catch(e){}
  }
  if(!r.ok) throw await authError(r, body, c, 'anonymous');
  let j={}; try{ j=JSON.parse(body); }catch(e){}
  if(!j.access_token) throw authErr('Supabase answered but created no session. Check that “Allow anonymous sign-ins” is on in '
    +(SY.authProvidersUrl()||'Authentication → Sign In / Providers')+'.');
  return adopt(j);
}

/* 2 — refresh an expiring session with its refresh token. Never throws: a failed
   refresh just means "sign in again". */
async function refreshSession(){
  const c=cfg();
  if(!session.refresh) return null;
  try{
    const r=await syncFetch(c.url+'/auth/v1/token?grant_type=refresh_token',{
      method:'POST',
      headers:{'apikey':c.key,'Content-Type':'application/json'},
      body:JSON.stringify({refresh_token:session.refresh})
    });
    if(!r.ok) return null;
    const j=await r.json();
    return adopt(j, session.who);
  }catch(e){ return null; }
}

async function signIn(force){
  const c=cfg();
  if(!force && session.token && Date.now()<session.exp) return session.token;
  if(!force && session.refresh && Date.now()>=session.exp){
    const t=await refreshSession();
    if(t) return t;
  }
  if(c.anonAuth) return anonymousSignIn(force);
  if(!c.email||!c.password) return null;
  const r=await syncFetch(c.url+'/auth/v1/token?grant_type=password',{
    method:'POST',
    headers:{'apikey':c.key,'Content-Type':'application/json'},
    /* A password pasted from a note can carry a trailing space or newline; Supabase
       compares it exactly, so trim the invisible ends and keep everything else. */
    body:JSON.stringify({email:c.email, password:String(c.password).replace(/^[\s"']+|[\s"']+$/g,'')})
  });
  const body=await r.text();
  if(!r.ok) throw await authError(r, body, c, 'password');
  let j={}; try{ j=JSON.parse(body); }catch(e){}
  return adopt(j, c.email);
}
SY.signIn=signIn;
SY.session=()=>session;
/* Supabase now issues two key shapes. The legacy anon key is a JWT and may travel in
   both headers; the new `sb_publishable_…` / `sb_secret_…` keys are opaque strings
   that belong in `apikey` ONLY — send one as a Bearer token and the gateway rejects
   the request as an invalid JWT. `sb_secret_…` bypasses row-level security and must
   never be pasted into a browser at all. */
function keyKind(k){
  k=k||'';
  if(/^sb_publishable_/.test(k)) return 'publishable';
  if(/^sb_secret_/.test(k)) return 'secret';
  if(/^eyJ/.test(k)) return 'jwt';
  return k?'other':'none';
}
SY.keyKind=keyKind;
/* What a person can compare against the dashboard without ever seeing the key in a
   message: the shape, the length and the last four characters. A key pasted with a
   trailing space is trimmed by cfg() before it is used, so never blame the whitespace. */
function keyFingerprint(k){
  k=String(k||'');
  if(!k) return 'no key at all';
  const head=k.slice(0,14), tail=k.slice(-4);
  return head+'…'+tail+' ('+k.length+' characters)';
}
SY.keyFingerprint=keyFingerprint;
async function headers(extra){
  const c=cfg();
  const h={'apikey':c.key, 'Content-Type':'application/json'};
  let sessionJWT=null;
  if((c.email&&c.password)||c.anonAuth) sessionJWT=await signIn(false);   /* a real sign-in error must be seen */
  /* Authorization carries the signed-in user's JWT and nothing else. With no session
     only a legacy anon JWT may double as the bearer; a publishable key may not. */
  if(sessionJWT) h.Authorization='Bearer '+sessionJWT;
  else if(keyKind(c.key)==='jwt') h.Authorization='Bearer '+c.key;
  return Object.assign(h, extra||{});
}
/* One retry with a fresh token: access tokens expire after an hour. */
/* A device can carry its own key, pasted once into Settings, and that key can be
   wrong — one character misread from a screenshot and every request answers
   401 "Invalid API key" for ever. The deployment ships a known-good publishable key,
   so a rejected device key is dropped in favour of it and the request is retried once.
   Only the exact "invalid key" answer triggers this: a key that is merely not allowed
   to write stays, and says so. */
function dropDeviceKey(){
  try{
    const c=S.settings().cloud||{};
    if(!(c.anonKey||c.endpoint)) return false;
    const dep=deployment();
    if(!dep||!dep.key) return false;
    if(String(c.anonKey||'').trim()===String(dep.key||'').trim()) return false;
    S.commit(d=>{ d.settings.cloud=d.settings.cloud||{}; d.settings.cloud.anonKey=''; d.settings.cloud.endpoint=''; },
      {action:'sync.key.builtin',entity:'settings',detail:'A saved key was rejected by the project — this device now uses the built-in shared key'});
    forgetSession();
    try{ S.save(true); }catch(e){}
    setState({keyRepairedAt:U.nowISO(),
      keyRepairedNote:'The key saved on this device was rejected by the project. It has been replaced with the built-in shared key.'});
    return true;
  }catch(e){ return false; }
}
async function request(path, opts){
  opts=opts||{};
  const visitor=!!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor());
  if(!visitor&&serverAuthMode()){
    if(!bffAuthMode()) throw new Error('The configured server sign-in provider is unavailable. Direct Supabase access is disabled.');
    if(!window.LSBff||!LS.authAdapter||!LS.authAdapter.hasServerSession||!LS.authAdapter.hasServerSession())
      throw new Error('Sign in to the shared sync service first. Local changes remain queued on this device.');
    const method=String(opts.method||'GET').toUpperCase();
    const retrySafe=method==='GET';
    let response,lastError;
    for(let attempt=0;attempt<(retrySafe?2:1);attempt++){
      try{response=await window.LSBff.rest(path,opts);lastError=null;}
      catch(error){
        lastError=error;
        if(attempt===0&&retrySafe){await new Promise(resolve=>setTimeout(resolve,300));continue;}
        throw error;
      }
      if(response&&response.ok!==false) return response;
      if(attempt===0&&retrySafe){
        try{if(response&&response.body)await response.body.cancel();}catch(_){}
        await new Promise(resolve=>setTimeout(resolve,300));
        continue;
      }
      return response;
    }
    if(lastError) throw lastError;
    return response;
  }
  const send=async()=>syncFetch(endpoint(path), Object.assign({},opts,{headers:await headers(opts.extra)}));
  let r=await send();
  if((r.status===401||r.status===403) && ((cfg().email&&cfg().password)||cfg().anonAuth)){
    try{ forgetSession(); await signIn(true); r=await send(); }catch(e){}
  }
  if(r.status===401||r.status===403){
    let body='';
    try{ body=await r.clone().text(); }catch(e){}
    if(/invalid api key|invalid jwt|no api key|jwt malformed/i.test(body) && dropDeviceKey()) r=await send();
  }
  return r;
}
/* The one sentence a person can act on when the project refuses the key. */
/* What a person can act on when the project refuses an anonymous write. Closing
   anonymous writes is deliberate (anyone holding the publishable key could otherwise
   overwrite the register), so the sentence tells them the one thing that fixes it. */
function rlsRefusal(body){
  if(/row-level security|42501|permission denied/i.test(body||''))
    return 'The shared copy refused this write: the project now accepts writes only from a signed-in project user. Fill in the email and password from Supabase → Authentication → Users in Settings → Cloud sync, then press Test connection.';
  return null;
}
function keyRefusal(status, body){
  const k=cfg();
  if(/invalid api key|no api key|jwt malformed/i.test(body||'')){
    return 'The project refused the API key ('+status+' Invalid API key). This device is using '
      +(k.source==='device'?'the key saved under Settings → Cloud sync':'the built-in shared key')
      +' — '+keyFingerprint(k.key)+'. A publishable key is case-sensitive: O and 0, p and P, Z and z are different characters. Publishable keys can be re-copied from the Supabase dashboard → Project Settings → API Keys.';
  }
  if(/invalid jwt/i.test(body||'')) return 'The project refused the sign-in token ('+status+'). The saved Supabase login has probably been changed or deleted — clear it, or leave it empty so the shared key is used.';
  return null;
}
function endpoint(path){ return cfg().url+'/rest/v1/'+path; }

/* ——— Low level ————————————————————————————————————— */
SY.ping=async function(){
  const c=cfg();
  const bffMode=serverAuthMode();
  if(!c.url||!c.key) return {ok:false, reason:bffMode?'The shared sync service is not configured in this build.':'Add the project URL and the API key first.'};
  if(bffMode&&!bffAuthMode()) return {ok:false,reason:'The configured server sign-in provider is unavailable; direct Supabase access is disabled.'};
  if(bffMode){
    if(!LS.authAdapter||!LS.authAdapter.hasServerSession||!LS.authAdapter.hasServerSession())
      return {ok:false,reason:'Sign in first. The register service will not use project email or password values saved on this device.'};
    try{
      const path=TABLE+'?id=eq.'+encodeURIComponent(ROW_ID)+'&select=id,revision,updated_at&limit=1';
      const response=await request(path);
      if(response.status===401)return {ok:false,reason:'The register check was refused (401). Your sign-in remains active; the next poll will retry. Support code: POLL-401.'};
      if(response.status===403)return {ok:false,reason:'This account is not authorized to sync the shared register.'};
      if(!response.ok)return {ok:false,reason:'The server-backed sync check returned '+response.status+'.'};
      const rows=await response.json();
      return {ok:true,remote:rows[0]||null};
    }catch(error){return {ok:false,reason:(error&&error.message)||'Could not reach the server-backed sync service.'};}
  }
  if(keyKind(c.key)==='secret') return {ok:false, reason:'That is the secret key (sb_secret_…). It bypasses every access rule, so it must never be in a browser. Copy the publishable key instead.'};
  try{
    /* Test connection must prove the login, not reuse a token from an hour ago. */
    if(c.email&&c.password){ forgetSession(); await signIn(true); }
    else if(c.anonAuth) await signIn(true);
    const r=await request(TABLE+'?select=id,revision,updated_at&limit=1');
    if(r.status===404){
      /* PostgREST answers 404 both for "no such table" (PGRST205) and for a path that
         does not exist. The body tells us which: a missing table is a five-second fix,
         a wrong address is not, and they must not read the same. */
      const body=(await r.text())||'';
      const missing=/PGRST20[0-9]|Could not find the table|relation .* does not exist/i.test(body);
      if(missing) return {ok:false, tableMissing:true, reason:'Your project answered and accepted the key — but the table lab_registers does not exist yet. Open '+(SY.sqlEditorUrl()||'Supabase → SQL Editor')+' → New query, paste the schema, press Run, then test again. The app can copy the SQL: press "Copy the table SQL" below.'};
      return {ok:false, reason:'Supabase answered 404 at '+c.url+' — the address must be only https://<project>.supabase.co, with no path. ('+body.slice(0,120)+')'};
    }
    if(r.status===401||r.status===403) return {ok:false, reason:'Supabase said no ('+r.status+'). '+(cfg().email?'Check the login email and password from Authentication → Users, and that schema.sql was run.':'The table only allows signed-in users, so fill the login email and password as well — or the publishable key runs as anonymous.')};
    if(!r.ok) return {ok:false, reason:'Supabase answered '+r.status+'. '+((await r.text())||'').slice(0,140)};
    const rows=await r.json();
    return {ok:true, remote:rows[0]||null};
  }catch(e){
    if(e&&e.auth) return {ok:false, reason:e.message, badCredentials:!!e.badCredentials, anonymousAllowed:e.anonymousAllowed===undefined?null:e.anonymousAllowed};
    if(/^Supabase (sign-in failed|refused|does not recognise|rejected|created no session)/.test(e.message||'')) return {ok:false, reason:e.message};
    return {ok:false, reason:'Could not reach Supabase — is this device online? ('+e.message+')'};
  }
};

SY.pull=async function(){
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  const q=s=>TABLE+'?id=eq.'+encodeURIComponent(ROW_ID)+'&select='+s;
  let r=await request(q(COLS_FULL));
  let body='';
  if(!r.ok){
    body=(await r.text())||'';
    if(missingColumn(r,body)){
      r=await request(q(COLS_LEAN));
      if(!r.ok){
        const lean=(await r.text())||'';
        const human=keyRefusal(r.status, lean);
        throw new Error(human||('Pull failed ('+r.status+') '+lean.slice(0,140)));
      }
      const rows=await r.json();
      setState({schemaNote:'The table is missing the client_id column — run supabase/schema.sql again to add it.'});
      return noteRow(rows[0]||null);
    }
    body=body.slice(0,140);
  }
  if(r.status===404) throw new Error('The lab_registers table does not exist yet');
  if(!r.ok){ const human=keyRefusal(r.status, body); throw new Error(human||('Pull failed ('+r.status+') '+body)); }
  const rows=await r.json();
  return noteRow(rows[0]||null);
};

/* A read with the key alone — no session, no bearer token. Some projects leave the
   register readable by whoever holds the publishable key. When the sign-in route is
   refused, this is the last honest way to put the real register in front of a visitor
   instead of the sample copy: the key goes where Supabase says it goes and nothing is
   invented if the answer is still a refusal. */
SY.pullBare=async function(){
  if(serverAuthMode()&&!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()))
    throw new Error('Direct Supabase reads are disabled in the server-backed sign-in build.');
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  const q=s=>TABLE+'?id=eq.'+encodeURIComponent(ROW_ID)+'&select='+s;
  const send=s=>syncFetch(c.url+'/rest/v1/'+q(s),{headers:{'apikey':c.key,'Content-Type':'application/json'}});
  let r=await send(COLS_FULL), body='';
  if(!r.ok){
    body=(await r.text())||'';
    if(missingColumn(r,body)){
      r=await send(COLS_LEAN);
      if(!r.ok){
        const lean=(await r.text())||'';
        const human=keyRefusal(r.status, lean);
        throw new Error(human||('Read failed ('+r.status+') '+lean.slice(0,140)));
      }
      return noteRow((await r.json())[0]||null);
    }
    if(r.status===404) throw new Error('The lab_registers table does not exist yet');
    throw new Error('Read failed ('+r.status+') '+body.slice(0,140));
  }
  return noteRow((await r.json())[0]||null);
};

SY.push=async function(opts){
  opts=opts||{};
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) throw new Error('This is a read-only visitor view — nothing is published from here.');
  if(serverAuthMode()&&(!bffAuthMode()||!LS.authAdapter||
     !(LS.authAdapter.hasServerSession&&LS.authAdapter.hasServerSession())))
    throw new Error(bffAuthMode()?'Sign in to the shared sync service first. Local changes remain queued on this device.':'The configured server sign-in provider is unavailable. Direct Supabase access is disabled.');
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  await repairLocalDeletionTombstones();
  /* A device showing the built-in sample register must never publish it over a real
     cloud copy: it has nothing of the laboratory's in it, and the mistake cannot be
     undone from the device that made it. It pulls first, and only publishes if the
     cloud is empty. */
  const never = !state().lastRevision && !state().lastPullAt && !state().lastPushAt;
  if(never && !opts.allowPristine){
    const remote=await SY.remoteVersion();
    if(remote){
      setState({pristineBlockedAt:U.nowISO()});
      throw new Error('This device is still showing the sample register, so nothing was published over the shared copy. It pulls the shared register instead.');
    }
  }
  let expectedRevision=null;
  const useBff=serverAuthMode();
  if(useBff){
    if(!bffAuthMode()) throw new Error('The configured server sign-in provider is unavailable. Direct Supabase access is disabled.');
    const latest=await SY.remoteVersion();
    const current=latest&&Number(latest.revision);
    const known=Number(state().lastRevision||state().remoteRevision||0);
    if(!Number.isSafeInteger(current)||current<1)
      throw new Error('The shared register revision could not be confirmed. Nothing was sent; changes remain queued.');
    if(!known||current!==known)
      throw new Error('The shared register changed since this device last reconciled it. Refresh first; nothing was overwritten.');
    expectedRevision=current;
  }
  const db=S.db();
  /* Do not leak an old name if this device could not safely move it to its private
     store. Leave the original and the pending work untouched. */
  if((db.samples||[]).some(x=>x&&x.patientName&&x.patientName!==U.CONFIDENTIAL))
    throw new Error('Patient names could not be moved safely to this device’s name store. Sync is paused to protect them; export a private backup and check device storage.');
  const pendingAtSend=S.pendingChanges?S.pendingChanges():null;
  const snapshot=JSON.stringify(db);
  const payload=[{id:ROW_ID, data:JSON.parse(snapshot), client_id:deviceId(), updated_by:(LS.auth.user&&LS.auth.user.name)||'device'}];
  const r=await request(TABLE+'?on_conflict=id',{
    method:'POST',
    extra:Object.assign({'Prefer':'resolution=merge-duplicates,return=representation'},expectedRevision?{'If-Match':String(expectedRevision)}:{}),
    body:JSON.stringify(payload),
    keepalive:!!opts.keepalive
  });
  if(!r.ok){ const body=(await r.text())||''; const human=keyRefusal(r.status, body)||rlsRefusal(body); throw new Error(human||('Push failed ('+r.status+') '+body.slice(0,160))); }
  const rows=await r.json();
  const row=rows[0]||{};
  setState({lastPushAt:U.nowISO(), lastRevision:row.revision||null, pushedRevision:row.revision||null,
    lastRemoteAt:row.updated_at||state().lastRemoteAt||null, lastError:null});
  /* Never acknowledge edits made after the snapshot was serialized. Keeping the
     whole count in that case is conservative: the next cycle sends them all. */
  if(S.clearPending && (pendingAtSend===null || S.pendingChanges()===pendingAtSend) && JSON.stringify(S.db())===snapshot) S.clearPending();
  const st=S.settings(); st.cloud.lastSync=U.nowISO(); S.save(true);
  return row;
};

/* The schema lives in the repository and is served next to the app, so the setup screen
   can hand the operator the exact SQL without them opening GitHub. */
SY.schemaSQL=async function(){
  const paths=['supabase/schema.sql','./supabase/schema.sql','/lab/supabase/schema.sql'];
  for(const p of paths){
    try{
      const r=await syncFetch(p,{cache:'no-cache'});
      if(r.ok){ const t=await r.text(); if(/create table/i.test(t)) return t; }
    }catch(e){}
  }
  return null;
};
SY.diagnose=SY.diagnose; /* keep name */
/* ——— The visitor's read —————————————————————————————
   One pull, silent, and it reports what arrived so the strip can say it out loud.
   Nothing is written back: the role has no `edit`, push refuses, and the mode is
   `pull`, so three separate things would have to break before a visitor could
   overwrite the register. */
SY.visitorRead=async function(){
  if(!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor())) return {ok:false, reason:'not a visitor'};
  const v=sharedForVisitor();
  if(!v) return {ok:false, reason:'No shared register is configured for visitors.'};
  try{
    const row=await SY.pull();
    if(!row||!row.data) return {ok:true, empty:true, counts:SY.tally(null)};
    const before=SY.tally(S.db());
    await applyRemote(row);
    const after=SY.tally(S.db());
    setState({lastPullAt:U.nowISO(), lastRevision:row.revision||null,
      lastRemoteAt:row.updated_at||null, lastError:null});
    return {ok:true, before:before, after:after, revision:row.revision||null,
      updated_at:row.updated_at||null, updated_by:row.updated_by||null};
  }catch(e){
    /* The sign-in may be refused while the register itself is readable with the key
       alone. Try that before falling back to the sample copy, and say in the strip
       which of the two routes answered. */
    const looksAuth=e&&(e.auth||e.keyRejected||/\b40[13]\b|api key|jwt|not signed in|permission denied/i.test(String(e.message||'')));
    if(looksAuth){
      try{
        const row=await SY.pullBare();
        if(row&&row.data){
          const before=SY.tally(S.db());
          await applyRemote(row);
          setState({lastPullAt:U.nowISO(), lastRevision:row.revision||null,
            lastRemoteAt:row.updated_at||null, lastError:null, plainRead:true});
          return {ok:true, plain:true, before:before, after:SY.tally(S.db()), revision:row.revision||null,
            updated_at:row.updated_at||null, updated_by:row.updated_by||null};
        }
      }catch(e2){}
    }
    return {ok:false, reason:(e&&e.message)||'Could not read the shared register',
      anonymousAllowed:(e&&e.anonymousAllowed)===undefined?null:e.anonymousAllowed};
  }
};
/* One press — or one page becoming visible — asks the shared copy whether it moved and
   takes it if it did. Quiet by default; `loud` puts a toast up when the answer is
   'nothing new' too, so a phone can be checked without guessing. */
SY.refresh=async function(opts){
  opts=opts||{};
  if(!SY.configured()) return {ok:false, reason:'Cloud sync is off'};
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()){
    const res=await SY.visitorSync();
    if(res&&res.ok) { try{ refreshScreen(); }catch(e){} }
    if(opts.loud&&res&&res.ok) UI.toast(res.action==='pulled'?'Register updated from the shared copy':'Already up to date',{type:'ok'});
    return res;
  }
  const res=await SY.sync({auto:true, quiet:!opts.loud});
  if(opts.loud&&res&&res.ok){
    const pulled=res.action==='pulled';
    UI.toast(pulled?'Register updated from the shared copy':(res.action==='noop'?'Already up to date':'Synced'),{type:'ok'});
  }
  return res;
};
/* 'Show me what the other device has' — an explicit pull that does not weigh local edits.
   A restore point of this device is written first (inside applyRemote), so the press can
   always be undone from Data & sync. This is what the freshness chip calls. */
SY.pullLatest=async function(){
  if(!SY.configured()) return {ok:false, reason:'Cloud sync is off'};
  try{
    const row=await SY.pull();
    if(!row||!row.data) return {ok:false, reason:'The shared copy is empty — there is nothing to read yet.'};
    const before=SY.tally(S.db());
    await applyRemote(row);
    return {ok:true, action:'pulled', before:before, after:SY.tally(S.db()),
      revision:row.revision||null, updated_at:row.updated_at||null, updated_by:row.updated_by||null};
  }catch(e){
    return {ok:false, reason:(e&&e.message)||'Could not read the shared copy'};
  }
};
/* How old is the shared copy itself — not this device, the copy in the cloud? A register
   nobody has published to since a date is a different problem from a device that cannot
   reach it, and they need different answers. */
SY.sharedAge=function(){
  const st=state();
  if(!st.lastRemoteAt) return {known:false, ms:null, at:null};
  const ms=Math.max(0,Date.now()-new Date(st.lastRemoteAt).getTime());
  return {known:true, ms, at:st.lastRemoteAt, by:st.lastRemoteBy||null,
    mine:st.remoteIsMine===undefined?null:st.remoteIsMine,
    days:ms/86400000, text:U.relTime(st.lastRemoteAt)};
};
/* How stale is what is on this screen? Used by the header chip. */
SY.freshness=function(){
  const st=state();
  const at=st.lastPullAt||st.lastCheckAt||st.lastPushAt;
  if(!at) return {known:false, ms:null, text:'not synced yet'};
  const ms=Date.now()-new Date(at).getTime();
  return {known:true, ms:ms, at:at, text:U.relTime(at)};
};
/* A visitor's poll: ask for the revision, pull only when it moved. Reading the whole
   document every fifteen seconds would be wasteful and would fight the browser cache. */
SY.visitorSync=async function(){
  if(!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor())) return {ok:false, reason:'not a visitor'};
  let v=null;
  try{ v=await SY.remoteVersion(); }catch(e){ return {ok:false, reason:(e&&e.message)||'Could not reach the shared copy'}; }
  if(!v) return {ok:true, action:'noop'};
  if(!remoteMoved(v)) { setState({lastCheckAt:U.nowISO()}); return {ok:true, action:'noop'}; }
  return SY.visitorRead();
};
SY.visitorReady=function(){ return !!sharedForVisitor(); };

/* ——— What is actually in each copy ———————————————————————————
   "My PBF marks are gone on the other browser" is always one question: what does the
   shared copy hold? These counts answer it without moving a record. A browser that has
   never been given the project URL and key can only show the built-in seed, so the
   counts differ for a reason the card can state. */
SY.tally=function(db){
  db=db||{};
  const n=a=>(a&&a.length)||0;
  const marks=((db.pbfVisits)||[]).reduce((t,v)=>{
    const a=(v&&v.answers)||{};
    Object.keys(a).forEach(k=>{ if(a[k]!=null&&a[k]!=='') t++; });
    return t;
  },0);
  /* The training ledger is two lists — the sessions in the roster, and the revenue rows
     that carry the expenses and the reimbursements. Both are counted, because "my
     training is not synced" and "its expenses are not synced" were reported as one. */
  const ledger=(db.trainingExpenses)||[];
  const lines=ledger.reduce((t,r)=>t+((r.expenses||[]).length),0);
  const reimb=ledger.reduce((t,r)=>t+((r.reimbursements||[]).length),0);
  return {samples:n(db.samples), staff:n(db.staff), leaves:n(db.leaves), referrals:n(db.referrals),
    equipment:n(db.equipment), trainings:n(db.trainings), trainingSessions:n(ledger),
    trainingExpenses:lines, trainingReimbursements:reimb,
    pbfVisits:n(db.pbfVisits), pbfMarks:marks, pbfQuestions:n(db.pbfQuestions), audit:n(db.audit)};
};
SY.localTally=function(){ return SY.tally(S.db()); };

/* The shared copy, read in full once, for the comparison table. This runs on
   Compare, so it must only *read*: it goes through the bare fetch, never through the
   path that applies, merges or publishes. Pressing Compare can never change either copy. */
SY.remoteTally=async function(){
  const c=cfg(); if(!c.url||!c.key) return {ok:false, reason:'Cloud sync is off — add the project URL and the API key.', counts:null};
  try{
    const useServerAuth=serverAuthMode();
    const row=useServerAuth?await SY.pull():(SY.pullBare?await SY.pullBare():await SY.pull());
    if(!row||!row.data) return {ok:true, empty:true, counts:SY.tally(null), revision:null, updated_at:null};
    return {ok:true, counts:SY.tally(row.data), revision:row.revision||null,
      updated_at:row.updated_at||null, updated_by:row.updated_by||null,
      bytes:JSON.stringify(row.data).length};
  }catch(e){
    return {ok:false, reason:(e&&e.message)||'Could not read the shared copy', counts:null};
  }
};

/* Publish the WHOLE register on demand — every sample, every roster, every PBF mark.
   The automatic loop already pushes the whole document; this exists because "is it
   really all up there?" deserves a button that answers with the revision it wrote. */
SY.publishAll=async function(){
  try{
    return await SY.push();
  }catch(e){
    /* A device that has never read the shared copy is, by design, not allowed to write
       over it — the sample register must never land on the laboratory's real one. But
       that same device may be the one holding a training recorded while the network was
       down, and "Push everything now" is exactly what a person presses then. In that
       case the two copies are combined first and the combined register is published, so
       the button does what it says without overwriting anything. */
    const blocked=/showing the sample register/i.test((e&&e.message)||'');
    if(blocked && hasOwnWork()){
      const remote=await SY.pull();
      if(remote&&remote.data){
        const res=await SY.combine(remote);
        if(res&&res.ok) return {revision:res.revision!=null?res.revision:null, combined:true};
        if(res&&res.mergeConflict) throw new Error(res.reason);
      }
    }
    throw e;
  }
};

/* The other direction, named for what it does: replace this browser with the cloud. */
SY.replaceFromCloud=async function(){
  const row=await SY.pull();
  if(!row||!row.data) return {ok:false, reason:'The shared copy is empty — nothing to download.'};
  const before=SY.tally(S.db());
  await applyRemote(row);
  return {ok:true, before:before, after:SY.tally(S.db()), revision:row.revision||null,
    updated_at:row.updated_at||null, updated_by:row.updated_by||null};
};

/* ——— Setup code —————————————————————————————————————
   Moving to another browser — a new phone, an incognito window, a second PC — needs the
   four values again. A code carries the non-secret ones (address, publishable key, mode,
   anonymous flag) as text the operator can carry himself. No password is ever in it. */
SY.setupCode=function(){
  const c=cfg(); if(!c.url||!c.key) return null;
  const pack={v:1,u:c.url,k:c.key,m:c.mode||'push-pull',a:!!c.anonAuth};
  try{ return btoa(unescape(encodeURIComponent(JSON.stringify(pack)))); }catch(e){ return null; }
};
SY.applySetupCode=function(code){
  let txt=String(code||'').trim();
  if(!txt) return {ok:false, reason:'Paste the code first.'};
  let pack=null;
  try{ pack=JSON.parse(decodeURIComponent(escape(atob(txt)))); }catch(e){ pack=null; }
  if(!pack){ try{ pack=JSON.parse(txt); }catch(e){} }   /* tolerate a raw JSON block */
  if(!pack||!pack.u||!pack.k) return {ok:false, reason:'That does not look like a setup code.'};
  const url=baseUrl(pack.u);
  if(!/^https?:\/\//i.test(String(url||''))) return {ok:false, reason:'The code has no usable project address.'};
  if(keyKind(pack.k)==='secret') return {ok:false, reason:'That code carries the secret key — never put it in a browser.'};
  return {ok:true, url:url, key:String(pack.k).trim(), mode:pack.m||'push-pull', anonAuth:!!pack.a};
};

/* ——— Setup diagnosis ————————————————————————————————
   "Test connection" answers one question. This answers all of them at once, in the
   order they fail, so a setup mistake is named instead of guessed at. `/auth/v1/settings`
   is a public endpoint: it reports whether email confirmations are on and whether
   anonymous sign-ins are allowed, without revealing anything about the data. */
SY.diagnose=async function(){
  const c=cfg(), out=[];
  const row=(label,ok,detail)=>out.push({label:label, ok:!!ok, detail:detail||''});
  const bffMode=serverAuthMode();
  if(!c.url||!c.key){ row('Project address and key',false,bffMode?'The deployment does not include the shared register coordinates.':'Fill in the project URL and the publishable key first.'); return out; }
  if(bffMode){
    if(!bffAuthMode()||!LS.authAdapter){
      row('Server-backed service',false,'The configured sign-in provider is unavailable. Direct Supabase access is disabled.');
      return out;
    }
    row('Server-backed service',!!(window.LSBff&&window.LSBff.base),window.LSBff&&window.LSBff.base?window.LSBff.base():'The sign-in service is not available in this build.');
    const session=LS.authAdapter.getSession?LS.authAdapter.getSession():{};
    const active=!!(LS.authAdapter.hasServerSession&&LS.authAdapter.hasServerSession());
    row('Verified sign-in',active,active?('Signed in as '+String(session.user&&session.user.name||'staff')+' · '+String(session.role||'role unavailable')):'Sign in to the shared sync service first. No project credentials are requested here.');
    if(active){
      try{
        const path=TABLE+'?id=eq.'+encodeURIComponent(ROW_ID)+'&select=id,revision,updated_at&limit=1';
        const response=await request(path);
        if(response.status===401)row('Register endpoint',false,'The register check returned 401. Only an explicit /session 401 signed_out or access_revoked ends the sign-in.');
        else if(response.status===403)row('Register endpoint',false,'The signed-in role is not permitted to sync this register.');
        else if(!response.ok)row('Register endpoint',false,'The server-backed register route answered '+response.status+'.');
        else{
          const rows=await response.json();
          row('Register endpoint',true,rows.length?'The shared register is reachable at revision '+rows[0].revision+'.':'Reachable; no register row was returned.');
        }
      }catch(error){row('Register endpoint',false,(error&&error.message)||'The server-backed register could not be reached.');}
    }else row('Register endpoint',false,'A verified server session is required before the register route is tested.');
    setState({diagnosedAt:U.nowISO()});
    return out;
  }
  row('Project address',true,c.url+(baseUrl(c.raw)!==String(c.raw||'').trim()?'  (repaired from "'+String(c.raw).trim()+'")':''));

  let settings=null;
  try{
    const r=await syncFetch(c.url+'/auth/v1/settings',{headers:{'apikey':c.key}});
    if(r.ok){ settings=await r.json(); row('Auth service reachable',true,''); }
    else row('Auth service reachable',false,'GET '+c.url+'/auth/v1/settings answered '+r.status+'. Check the project address and the publishable key.');
  }catch(e){ row('Auth service reachable',false,'Network: '+e.message); }

  if(settings){
    if(settings.mailer_autoconfirm){
      row('Email confirmation',true,'Confirmations are OFF in this project, so every new user is confirmed automatically — that is why there is no "Auto Confirm user" switch to look for.');
    } else {
      row('Email confirmation',false,'Confirmations are ON, so a new user waits for a confirmation that never comes. Tick "Auto Confirm User" in the Add-user dialog, or open the user and press Confirm.');
    }
    const anon=!!(settings.external&&settings.external.anonymous_users);
    row('Anonymous sign-ins',anon,anon?'Allowed — the "Anonymous session" route will work.':'Off. Turn it on at '+(SY.authProvidersUrl()||'Authentication → Sign In / Providers → Allow anonymous sign-ins')+', or use a project user.');
    /* Anonymous sessions are real sessions: row-level security cannot tell them apart from
       a person. With the door open, anyone holding the publishable key could read or replace
       this register. Say so in the same breath as "it works", while there is still time. */
    if(anon){
      let patients=0;
      try{ patients=(S.db().samples||[]).filter(x=>x&&x.patientName).length; }catch(e){}   /* records, not names — every name is already 'Confidential' */
      row('Register privacy',patients===0,
        patients===0
          ? 'Anonymous sessions are on. This register holds no patient names yet — fine for now, but close this door before it does: create a user in Authentication → Users, switch every device to it, then turn Allow anonymous sign-ins off.'
          : 'Anonymous sessions are on and this register already holds '+patients+' patient name'+(patients===1?'':'s')+'. The publishable key is public by design, so anyone holding it could open a session and read or replace the register. Create a user in Authentication → Users, switch every device to it, then turn Allow anonymous sign-ins off.');
    }
    if(settings.disable_signup && !anon) row('Sign-ups',false,'Sign-ups are disabled and there is no anonymous route, so only a user you create in Authentication → Users can sign in.');
  }

  if(c.email&&c.password){
    try{ forgetSession(); await signIn(true); row('Project user sign-in',true,(session.who||c.email)+' — accepted'); }
    catch(e){ row('Project user sign-in',false,e.message); }
  } else if(c.anonAuth){
    try{ await signIn(false); row('Anonymous session',true,'Session created'); }
    catch(e){ row('Anonymous session',false,e.message); }
  } else {
    row('Session',false,'Neither a project user nor an anonymous session is configured. Fill the email and password, or tick "Anonymous session".');
  }

  /* Probe the table with whatever credential we hold, so a failed sign-in still shows
     whether the table itself exists — those are two different mistakes. */
  try{
    const h={'apikey':c.key};
    if(session.token) h.Authorization='Bearer '+session.token;
    else if(keyKind(c.key)==='jwt') h.Authorization='Bearer '+c.key;
    const r=await syncFetch(endpoint(TABLE+'?select=id&limit=1'),{headers:h});
    if(r.status===404){
      const body=(await r.text().catch(()=>''))||'';
      if(/PGRST20[0-9]|Could not find the table|does not exist/i.test(body)) row('Table lab_registers',false,'The table does not exist yet. SQL Editor → New query → paste the schema → Run.');
      else row('Table lab_registers',false,'Answered 404 for a path that is not a table — check the project address has no path on the end ('+c.url+').');
    }
    else if(r.status===401||r.status===403) row('Table lab_registers',false,'The table answered '+r.status+': it exists, but this request was not signed in.');
    else if(r.ok){ const rows=await r.json(); row('Table lab_registers',true,rows.length?'The shared register exists and is readable.':'Empty and ready for the first push.'); }
    else row('Table lab_registers',false,'Answered '+r.status+'.');
  }catch(e){ row('Table lab_registers',false,e.auth?e.message:'Network: '+e.message); }

  /* The route a fresh phone in incognito actually takes: the coordinates published in
     shared.js, an anonymous session, then one read. It is a different key from the one
     in Settings, so it is checked on its own line — and its answer is what the visitor
     strip will say on that phone. */
  const v=sharedForVisitor();
  if(v){
    const vu=baseUrl(v.endpoint), vk=String(v.key||'').trim();
    row('Visitor route · key',!!vk,vk?('shared.js carries '+keyFingerprint(vk)+' for '+vu.replace(/^https?:\/\//,'')):'shared.js has no key.');
    try{
      const r=await syncFetch(vu+'/auth/v1/signup',{method:'POST',headers:{'apikey':vk,'Content-Type':'application/json'},body:'{}'});
      const body=(await r.text())||'';
      if(r.ok) row('Visitor route · anonymous session',true,'A session was created with the shared key — a phone in incognito can read the register.');
      else if(r.status===422&&/anonymous/i.test(body)) row('Visitor route · anonymous session',false,'The project refuses the anonymous session: “'+body.slice(0,120)+'”. Turn on Authentication → Sign In / Providers → Allow anonymous sign-ins.');
      else if(r.status===401||r.status===403) row('Visitor route · anonymous session',false,'The project rejected the shared key ('+r.status+'): “'+body.slice(0,140)+'”. '+keyFingerprint(vk)+' is not a key this project issued — compare it with Project Settings → API keys.');
      else row('Visitor route · anonymous session',false,'Answered '+r.status+': “'+body.slice(0,140)+'”.');
    }catch(e){ row('Visitor route · anonymous session',false,'Network: '+e.message); }
    try{
      const r=await syncFetch(vu+'/rest/v1/'+TABLE+'?select=id&limit=1',{headers:{'apikey':vk}});
      if(r.ok) row('Visitor route · key-only read',true,'The register answers a request that carries only the key, so a visitor reads it even when the session route is refused.');
      else row('Visitor route · key-only read',false,'The register answered '+r.status+' to a key-only read — the visitor depends on the anonymous session.');
    }catch(e){}
  }

  const bad=out.filter(x=>!x.ok).length;
  setState({diagnosedAt:U.nowISO()});
  return out;
};

/* ——— Applying a remote register —————————————————————— */
async function importWithRestorePoint(data){
  const before=JSON.stringify(S.db()), pendingBefore=S.pendingChanges?S.pendingChanges():null;
  const key=S.createRestorePoint?await S.createRestorePoint():S.restorePoint();
  if(JSON.stringify(S.db())!==before||(pendingBefore!==null&&S.pendingChanges()!==pendingBefore))
    throw new Error('This device changed while its recovery snapshot was being saved. Nothing was replaced; retry sync so the latest local work is protected.');
  let saved=false, failure=null;
  applyingRemote=true;
  try{ saved=S.importJSON(data)!==false; }catch(e){ failure=e; }
  finally{ applyingRemote=false; }
  if(saved) return key;
  /* setItem is atomic: on a quota error the previous localStorage value is still
     there. Put the in-memory view back too, and keep the pending counter untouched. */
  try{ S.importJSON(JSON.parse(before)); }catch(e){}
  throw new Error('The shared copy was read, but this device could not save it. The local register was left in place and a recovery snapshot was kept ('+key+'). '+((failure&&failure.message)||'Free browser storage or export the register, then retry.'));
}
async function applyRemote(remote){
  if(!remote||!remote.data) return false;
  /* Audit removals are durable deletion intent. Never pull a stale array row back
     onto a device when either copy's audit says that row was removed. */
  const cleaned=stripAuditedDeletions(remote.data,S.db());
  await importWithRestorePoint(cleaned.data);
  if(S.clearPending) S.clearPending();   // this device now matches the pulled copy
  /* What the shared copy put on this device is recorded next to the revision. A
     device that is later reset, restored from an old snapshot or re-seeded keeps a
     stale revision in its sync state — and would then sit for ever on a register with
     fewer records than the cloud, telling itself it is up to date. The counts are how
     that is caught instead of guessed at. */
  setState({lastPullAt:U.nowISO(), lastRevision:remote.revision||null,
    lastRemoteAt:remote.updated_at||null, lastRemoteBy:remote.updated_by||null,
    remoteIsMine:remote.client_id?remote.client_id===deviceId():null,
    lastError:null, appliedCounts:SY.tally(S.db())});
  /* Keep the repair queued for the ordinary sync path to correct the shared copy.
     Read-only roles may display the audited result but never write it back. */
  queueDeletionRepair(cleaned);
  SY.emit('pulled');
  refreshScreen();
  return true;
}
/* Explicit migration path: no legacy table fallback and no automatic overwrite of
   a device's pre-cutover queue. Only a server-verified Admin token can use the RPCs.
   This does not enable the cutover or replace the existing sync cycle yet. */
/* The verified read anchors a revision to both project and authenticated subject.
   The server still validates every token and authorizes every request; these
   untrusted decoded fields are only a client-side safeguard against wrong baselines. */
function mfaBaselineIdentity(token,endpoint){
  try{
    const part=String(token).split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const claims=JSON.parse(atob(part));const url=new URL(endpoint);
    if(typeof claims.sub!=='string'||!claims.sub||claims.aal!=='aal2'||url.protocol!=='https:')return null;
    return {subject:claims.sub,endpoint:url.origin};
  }catch(_){return null;}
}
// jsonb does not preserve object-key order. An order-sensitive comparison can
// strand an otherwise identical register after a server round trip. Arrays do
// retain order: treating them as sets could silently lose meaningful edits.
function sameJsonValue(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameJsonValue(v,b[i]));
  const keys=Object.keys(a),other=Object.keys(b);
  return keys.length===other.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameJsonValue(a[k],b[k]));
}
// For the staged MFA path, never acknowledge a queue using a baseline that was
// merely computed in memory. A failed write/read-back must leave work pending.
function persistMfaBaseline(patch){
  try{
    const raw=localStorage.getItem(STATE_KEY),previous=raw===null?{}:JSON.parse(raw);
    if(!previous||typeof previous!=='object'||Array.isArray(previous))throw Error('invalid state');
    const encoded=JSON.stringify(Object.assign({},previous,patch));
    localStorage.setItem(STATE_KEY,encoded);
    if(localStorage.getItem(STATE_KEY)!==encoded)throw Error('state not stored');
    SY.emit();
  }catch(_){const e=new Error('The protected sync revision could not be saved. Pending work was retained for review.');e.code='local_durability';throw e;}
}
function persistMfaSnapshot(snapshot){
  try{
    // Never force-save here: another tab may have a newer persisted document.
    if(!S.STORAGE_KEY||localStorage.getItem(S.STORAGE_KEY)!==snapshot)throw Error('snapshot not stored');
  }catch(_){const e=new Error('The device copy could not be verified. Pending work was retained for review.');e.code='local_durability';throw e;}
}
async function guardedAdminSync(token,strictMfa){
  if(busy) return {ok:false,reason:'busy'};
  if(serverAuthMode())return {ok:false,reason:'Direct Supabase admin sync is disabled in the server-backed sign-in build.'};
  const c=cfg();
  if(!window.LSAdminTransport||!c.url||!c.key) throw new Error('Secure sync is not configured');
  const factory=strictMfa?window.LSAdminTransport.createMfaAdminTransport:window.LSAdminTransport.createAdminTransport;
  if(typeof factory!=='function') throw new Error('Secure sync is not configured');
  const transport=factory({endpoint:c.url,key:c.key,fetch:window.fetch.bind(window)});
  const baseKey=strictMfa?'mfaSecureBaseRevision':'secureBaseRevision';
  const identity=strictMfa?mfaBaselineIdentity(token,c.url):null;
  if(strictMfa&&!identity) return {ok:false,reason:'invalid_session'};
  busy=true;
  try{
    const pending=S.pendingChanges?S.pendingChanges():0;
    if(pending){
      const stored=state()[baseKey];
      const base=strictMfa&&stored&&stored.subject===identity.subject&&stored.endpoint===identity.endpoint?stored.revision:strictMfa?null:stored;
      if(!Number.isSafeInteger(base)||base<1) return {ok:false,reason:'needs_reconciliation'};
      const snapshot=JSON.stringify(S.db());
      // Do not send a document that is not already the saved device copy.
      // A failed save or a different tab's newer copy must stop before network I/O.
      if(strictMfa)persistMfaSnapshot(snapshot);
      const data=JSON.parse(snapshot);
      if((data.samples||[]).some(x=>x&&x.patientName&&x.patientName!==U.CONFIDENTIAL))
        throw new Error('Patient names must be moved to private storage before sync.');
      let revision,verifiedAfterTimeout=false;
      try{ revision=await transport.write(token,base,data,deviceId()); }
      catch(e){
        // A lost response does not say whether the CAS committed. Only an MFA
        // read showing this exact document at a later revision can confirm it.
        // Never guess, retry blindly, or fall back to the legacy table.
        if(!strictMfa||!e||e.code!=='unknown_write')throw e;
        let observed;try{ observed=await transport.read(token); }catch(_){ throw e; }
        if(!observed||!Number.isSafeInteger(observed.revision)||observed.revision<=base||!sameJsonValue(observed.data,data))throw e;
        revision=observed.revision;verifiedAfterTimeout=true;
      }
      // In the MFA path, persist and verify the sent snapshot and baseline
      // before acknowledging it. In-flight edits are never acknowledged.
      const patch={[baseKey]:strictMfa?Object.assign({revision},identity):revision,lastRevision:revision,lastPushAt:U.nowISO(),lastError:null};
      if(strictMfa){
        if(S.pendingChanges()===pending&&JSON.stringify(S.db())===snapshot)persistMfaSnapshot(snapshot);
        persistMfaBaseline(patch);
        if(S.clearPending&&S.pendingChanges()===pending&&JSON.stringify(S.db())===snapshot)S.clearPending();
      }else{
        if(S.clearPending&&S.pendingChanges()===pending&&JSON.stringify(S.db())===snapshot)S.clearPending();
        setState(patch);
      }
      return {ok:true,action:'written',revision,verifiedAfterTimeout};
    }
    const before=JSON.stringify(S.db());
    const remote=await transport.read(token);
    if((S.pendingChanges&&S.pendingChanges())||JSON.stringify(S.db())!==before)
      return {ok:false,reason:'local_changed'};
    // An empty queue alone does not prove this device has every remote record.
    // Do not choose either document until a human-safe reconciliation exists.
    if(strictMfa){
      if(!sameJsonValue(remote.data,JSON.parse(before))) return {ok:false,reason:'needs_reconciliation'};
      // Identical data need no import: retain the exact device register and queue.
    }else{
      if(JSON.stringify(remote.data)!==before) return {ok:false,reason:'needs_reconciliation'};
      await applyRemote(remote);
    }
    const patch={[baseKey]:strictMfa?Object.assign({revision:remote.revision},identity):remote.revision};
    if(strictMfa)persistMfaBaseline(patch);else setState(patch);
    return {ok:true,action:'read',revision:remote.revision};
  }finally{busy=false;}
}
SY.secureAdminSync=token=>guardedAdminSync(token,false);
/* Staged only: never fall back to legacy RPCs, and never trust their revision baseline. */
SY.secureMfaAdminSync=token=>guardedAdminSync(token,true);

/* A pulled change should be on screen at once — but never under the user's fingers.
   If a field has focus, the redraw waits for the field to lose it. */
let pendingRender=false;
function editable(el){
  if(!el) return false;
  const t=(el.tagName||'').toLowerCase();
  return t==='input'||t==='textarea'||t==='select'||el.isContentEditable;
}
function refreshScreen(){
  if(typeof document==='undefined') return;
  try{
    const active=document.activeElement;
    if(editable(active)){ pendingRender=true; return; }
    if(document.body.classList.contains('modal-open')) return;   // do not fight a dialog
    if(window.LS&&LS.shell&&LS.shell.route) LS.shell.route({keepScroll:true});
  }catch(e){}
}
if(typeof document!=='undefined'){
  document.addEventListener('focusout',()=>{
    if(!pendingRender) return;
    pendingRender=false;
    setTimeout(()=>{ if(!editable(document.activeElement)) refreshScreen(); },60);
  },true);
}
SY.applyRemote=applyRemote;

/* Has the shared copy moved since this device last read it? The revision is the first
   answer, but it is not the only one: a table built from an older schema carries the
   `revision` column without the trigger that increments it, so the number stays at 1
   for ever while the document underneath changes on every write. Trusting the number
   alone is how a training published from one device stayed invisible on the other and
   looked like "not synced". The server stamps `updated_at` on every insert and update,
   so the exact timestamp is the second, independent answer — compared for equality, not
   for order, so a device with a wrong clock is not fooled. */
function remoteMoved(remote){
  if(!remote) return false;
  const st=state();
  if(!st.lastRevision) return true;
  if(Number(remote.revision||0) > Number(st.lastRevision||0)) return true;
  if(st.lastRemoteAt && remote.updated_at && String(remote.updated_at)!==String(st.lastRemoteAt)) return true;
  return false;
}
function newer(remote){ return remoteMoved(remote); }

/* ——— Is this device still what the shared copy gave it? ————————
   Everything the console holds is one document in localStorage, and that document can be
   replaced by a restore point, a reset, or a fresh install. None of those touch the sync
   state, so `lastRevision` keeps saying "I am on revision 1" while the register underneath
   has lost the visits, samples or marks that revision carried. Comparing the recorded
   counts with what is actually here makes that visible, and the only way back is to take
   the shared copy again — which is safe, because this only ever reports a *loss*. */
const COUNTED=['samples','staff','leaves','referrals','equipment','trainings','trainingSessions','trainingExpenses','pbfVisits','pbfMarks'];
function losses(){
  const was=state().appliedCounts; if(!was) return {total:0, parts:{}};
  const now=SY.tally(S.db()); const parts={}; let total=0;
  COUNTED.forEach(k=>{
    const d=(Number(was[k])||0)-(Number(now[k])||0);
    if(d>0){ parts[k]=d; total+=d; }
  });
  return {total, parts, was, now};
}
SY.losses=losses;

/* Is this device still only showing the built-in sample register — or does it hold
   records of its own? Counting records answers nothing (the seed carries staff, samples
   and a training ledger), and asking the store whether anything is "pending" answers
   wrongly in both directions: a fresh install writes a few upgrade records on its first
   boot, and an expense added to an existing revenue row changes no top-level record at
   all. So the question is asked the only way it can be asked honestly: **is there a
   record here that the seed did not install?** Ids are compared, including the ones
   inside the training ledger, because the ledger's expense and reimbursement lines are
   records a person typed even when the row around them is the seed's. A device that
   has only lost records is *not* treated as having work: the shared copy is what
   brings those back. */
function idSet(list){
  const out={};
  (list||[]).forEach(x=>{ const k=(x&&(x.id!=null?x.id:x.key!=null?x.key:x.ts))||null; if(k!=null) out[String(k)]=1; });
  return out;
}
function addedIds(now, seed){
  const was=idSet(seed), out=[];
  Object.keys(now).forEach(k=>{ if(!was[k]) out.push(k); });
  return out;
}
function ledgerIds(list){
  const out={};
  (list||[]).forEach(r=>{
    const rk=(r&&r.id!=null)?String(r.id):null;
    (r&&r.expenses||[]).forEach(x=>{ if(x&&x.id!=null) out['x:'+x.id]=1; else if(rk) out['x@'+rk]=1; });
    (r&&r.reimbursements||[]).forEach(x=>{ if(x&&x.id!=null) out['r:'+x.id]=1; else if(rk) out['r@'+rk]=1; });
    (r&&r.attendees||[]).forEach(()=>{});
  });
  return out;
}
function hasOwnWork(){
  try{
    const seed=window.LS_SEED;
    if(!seed) return true;
    const db=S.db();
    const lists=['samples','staff','leaves','referrals','equipment','trainings','trainingExpenses','pbfVisits'];
    for(let i=0;i<lists.length;i++){
      const k=lists[i];
      if(addedIds(idSet(db[k]), idSet(seed[k])).length) return true;
    }
    /* expense and reimbursement lines typed into a revenue row that already existed */
    if(addedIds(ledgerIds(db.trainingExpenses), ledgerIds(seed.trainingExpenses)).length) return true;
    return false;
  }catch(e){ return true; }
}
SY.hasOwnWork=hasOwnWork;

/* ——— Two registers, both with real work in them ————————————————
   A device can hold genuinely new work while the shared copy has also moved, so neither
   whole document may simply replace the other. New rows are combined. For an existing
   leave or working-plan record, the audit trail decides which side changed it since the
   copies last overlapped; if both sides changed it (or the audit cannot prove a winner),
   automatic merge stops before writing. This prevents an older computer copy from
   silently publishing over a newer phone edit. Explicit leave-deletion audit entries
   remain tombstones, and a restore point is kept before a safe merge is applied. */
function isPlainObj(x){ return !!x && typeof x==='object' && !Array.isArray(x); }
function rowKey(x){
  if(!isPlainObj(x)) return null;
  if(x.id!=null) return 'id:'+x.id;
  if(x.key!=null) return 'key:'+x.key;
  if(x.ts!=null) return 'ts:'+x.ts+'|'+(x.action||'');
  if(x.name!=null) return 'name:'+x.name;
  return null;
}
function unionRows(local, remote){
  const out=(local||[]).slice(); const seen={};
  out.forEach(x=>{ const k=rowKey(x); if(k) seen[k]=1; });
  (remote||[]).forEach(y=>{ const k=rowKey(y); if(!k){ if(!out.some(x=>JSON.stringify(x)===JSON.stringify(y))) out.push(y); return; } if(seen[k]) return; seen[k]=1; out.push(y); });
  return out;
}
/* A whole-document array union can preserve new rows, but plain absence cannot
   represent a deliberate delete. The leave editor records a stable row ID in this
   audit action, so that explicit removal wins over stale copies of that same row. */
const AUDITED_ROW_DELETES=[
  {action:'leave.plan.remove',entity:'leave',field:'leaves'},
  {action:'sync.leave.delete.reconcile',entity:'leave',field:'leaves'}
];
function auditEntryKey(entry){
  if(entry&&entry.id!=null) return 'id:'+String(entry.id);
  return [entry&&entry.action||'',entry&&entry.entity||'',entry&&entry.entityId||'',
    entry&&entry.ts||'',entry&&entry.detail||''].join('|');
}
function auditedLeaveDeletionIds(data){
  const ids=new Set();
  (data&&Array.isArray(data.audit)?data.audit:[]).forEach(entry=>{
    if(!entry||entry.entityId==null||String(entry.entityId)==='') return;
    if(AUDITED_ROW_DELETES.some(item=>item.action===entry.action&&item.entity===entry.entity))
      ids.add(String(entry.entityId));
  });
  return ids;
}
function stripAuditedDeletions(data){
  if(!isPlainObj(data)) return {data:data,removed:[],addedTombstones:[],changed:false};
  const sources=[data].concat(Array.prototype.slice.call(arguments,1));
  const idsByField=Object.create(null), tombstones=[], seenTombstones=new Set();
  sources.forEach(source=>{
    (source&&Array.isArray(source.audit)?source.audit:[]).forEach(entry=>{
      if(!entry||entry.entityId==null||String(entry.entityId)==='') return;
      const rule=AUDITED_ROW_DELETES.find(item=>item.action===entry.action&&item.entity===entry.entity);
      if(!rule) return;
      const key=auditEntryKey(entry);
      if(!seenTombstones.has(key)){ seenTombstones.add(key); tombstones.push(entry); }
      (idsByField[rule.field]||(idsByField[rule.field]=new Set())).add(String(entry.entityId));
    });
  });
  let out=data;
  const removed=[];
  Object.keys(idsByField).forEach(field=>{
    const rows=data[field],ids=idsByField[field];
    if(!Array.isArray(rows)) return;
    const kept=rows.filter(row=>!row||row.id==null||!ids.has(String(row.id)));
    if(kept.length===rows.length) return;
    if(out===data) out=Object.assign({},data);
    out[field]=kept;
    rows.forEach(row=>{ if(row&&row.id!=null&&ids.has(String(row.id))) removed.push({field:field,id:String(row.id)}); });
  });
  const currentAudit=Array.isArray(data.audit)?data.audit:[];
  const currentKeys=new Set(currentAudit.map(auditEntryKey));
  const addedTombstones=tombstones.filter(entry=>{
    const key=auditEntryKey(entry);
    if(currentKeys.has(key)) return false;
    currentKeys.add(key); return true;
  });
  if(addedTombstones.length){
    if(out===data) out=Object.assign({},data);
    out.audit=currentAudit.concat(addedTombstones);
  }
  return {data:out,removed:removed,addedTombstones:addedTombstones,changed:out!==data};
}
function canQueueDeletionRepair(){
  const auth=LS.auth;
  if(auth&&auth.isVisitor&&auth.isVisitor()) return false;
  if(auth&&auth.user&&!(typeof auth.can==='function'&&auth.can('edit'))) return false;
  return true;
}
function queueDeletionRepair(cleaned){
  if(!cleaned||!cleaned.changed||!canQueueDeletionRepair()) return false;
  const ids=new Set(cleaned.ids||[]);
  (cleaned.removed||[]).forEach(row=>ids.add(String(row.id)));
  (cleaned.addedTombstones||[]).forEach(entry=>{
    if(entry&&entry.entityId!=null&&String(entry.entityId)!=='') ids.add(String(entry.entityId));
  });
  if(!ids.size) return false;
  ids.forEach(id=>S.commit(()=>{},{action:'sync.leave.delete.reconcile',entity:'leave',entityId:id,
    detail:'Reconciled the audited removal of leave plan '+id+' against a stale register copy'}));
  return true;
}
async function repairLocalDeletionTombstones(){
  const cleaned=stripAuditedDeletions(S.db());
  if(!cleaned.changed) return cleaned;
  await importWithRestorePoint(cleaned.data);
  queueDeletionRepair(cleaned);
  return cleaned;
}
const MERGE_AUDIT_RULES={
  leaves:{entity:'leave',actions:new Set(['leave.plan.add','leave.plan.edit','leave.plan.remove','leave.approve','leave.decline','leave.undo','leave.request'])},
  workingPlans:{entity:'workingPlans',actions:new Set(['roster.restore','roster.second_call','roster.assign','roster.assign.run','roster.leave.fill',
    'roster.pattern','roster.publish','roster.revision','roster.regenerate.official','roster.generate','roster.blank','roster.drag'])}
};
function mergeAuditEntries(doc,collection,entityId){
  const rule=MERGE_AUDIT_RULES[collection],wanted=String(entityId==null?'':entityId),entries=new Map();
  (doc&&Array.isArray(doc.audit)?doc.audit:[]).forEach(entry=>{
    if(!entry||!rule||entry.entity!==rule.entity||String(entry.entityId==null?'':entry.entityId)!==wanted) return;
    if(!rule.actions.has(entry.action)) return;
    const key=auditEntryKey(entry);
    if(!entries.has(key)) entries.set(key,entry);
  });
  return entries;
}
/* updated_at covers the whole register, while audit entries name one record. A stale
   whole-document push can advance updated_at without carrying a fresh edit for the plan
   it overwrote. Trust the remote side only when its audit for that exact record is
   within one day of the shared-row timestamp; uncertainty stops automatic merge. */
const MERGE_AUDIT_MAX_AGE_MS=24*60*60*1000;
function remoteAuditIsStale(doc,updatedAt,collection,entityId){
  const rowTime=Date.parse(String(updatedAt||'')),rule=MERGE_AUDIT_RULES[collection];
  const wanted=String(entityId==null?'':entityId);
  const auditTimes=(doc&&Array.isArray(doc.audit)?doc.audit:[]).filter(entry=>entry&&rule&&entry.entity===rule.entity
    &&String(entry.entityId==null?'':entry.entityId)===wanted&&rule.actions.has(entry.action))
    .map(entry=>Date.parse(String(entry.ts||''))).filter(Number.isFinite);
  if(!Number.isFinite(rowTime)||!auditTimes.length) return true;
  const latest=Math.max.apply(null,auditTimes);
  return Math.abs(rowTime-latest)>MERGE_AUDIT_MAX_AGE_MS;
}
function mergeAuditWinner(local,remote,collection,entityId,opts){
  /* A one-sided event is only directional if both copies share an earlier event for the
     same record. Without that anchor, or with a stale remote audit, neither side wins. */
  if(opts&&remoteAuditIsStale(remote,opts.remoteUpdatedAt,collection,entityId)) return 'untrusted';
  const localEntries=mergeAuditEntries(local,collection,entityId),remoteEntries=mergeAuditEntries(remote,collection,entityId);
  const localOnly=[],remoteOnly=[],commonTimes=[];
  let invalidCommon=false;
  localEntries.forEach((entry,key)=>{
    const shared=remoteEntries.get(key);
    if(!shared){ localOnly.push(entry); return; }
    const localAt=Date.parse(String(entry.ts||'')),remoteAt=Date.parse(String(shared.ts||''));
    if(!Number.isFinite(localAt)||localAt!==remoteAt) invalidCommon=true;
    else commonTimes.push(localAt);
  });
  remoteEntries.forEach((entry,key)=>{ if(!localEntries.has(key)) remoteOnly.push(entry); });
  if(localOnly.length&&remoteOnly.length) return 'conflict';
  if(!commonTimes.length||invalidCommon) return 'unknown';
  const latestCommon=Math.max.apply(null,commonTimes);
  const laterThanCommon=entries=>entries.map(entry=>Date.parse(String(entry.ts||''))).filter(Number.isFinite)
    .some(at=>at>latestCommon);
  if(localOnly.length) return laterThanCommon(localOnly)?'local':'unknown';
  if(remoteOnly.length) return laterThanCommon(remoteOnly)?'remote':'unknown';
  return 'unknown';
}
function addMergeConflict(conflicts,entity,id,winner){
  if(!Array.isArray(conflicts)) return;
  if(conflicts.some(item=>item.entity===entity&&String(item.id)===String(id))) return;
  conflicts.push({entity,id:String(id),reason:winner==='conflict'?'both_changed':'audit_unavailable'});
}
function unionAuditedRows(localRows,remoteRows,localDoc,remoteDoc,entity,conflicts,opts){
  const remoteByKey=new Map(),seen=new Set(),out=[];
  const deletedLeaveIds=entity==='leaves'?new Set(Array.from(auditedLeaveDeletionIds(localDoc)).concat(Array.from(auditedLeaveDeletionIds(remoteDoc)))):new Set();
  (remoteRows||[]).forEach(row=>{ const key=rowKey(row); if(key&&!remoteByKey.has(key)) remoteByKey.set(key,row); });
  (localRows||[]).forEach(localRow=>{
    const key=rowKey(localRow);
    if(!key){ if(!out.some(row=>sameJsonValue(row,localRow))) out.push(localRow); return; }
    const remoteRow=remoteByKey.get(key);
    if(!remoteRow){ out.push(localRow); seen.add(key); return; }
    seen.add(key);
    if(entity==='leaves'&&localRow.id!=null&&deletedLeaveIds.has(String(localRow.id))){ out.push(localRow); return; }
    if(sameJsonValue(localRow,remoteRow)){ out.push(localRow); return; }
    const id=localRow&&localRow.id!=null?String(localRow.id):key;
    const winner=mergeAuditWinner(localDoc,remoteDoc,entity,id,opts);
    if(winner==='remote') out.push(remoteRow);
    else{
      out.push(localRow);
      if(winner!=='local') addMergeConflict(conflicts,entity,id,winner);
    }
  });
  (remoteRows||[]).forEach(remoteRow=>{
    const key=rowKey(remoteRow);
    if(key){ if(seen.has(key)) return; seen.add(key); out.push(remoteRow); return; }
    if(!out.some(row=>sameJsonValue(row,remoteRow))) out.push(remoteRow);
  });
  return out;
}
function mergeWorkingPlans(localPlans,remotePlans,localDoc,remoteDoc,conflicts,opts){
  const out=Object.assign({},remotePlans,localPlans);
  Object.keys(remotePlans).forEach(month=>{
    if(!Object.prototype.hasOwnProperty.call(localPlans,month)) return;
    const localPlan=localPlans[month],remotePlan=remotePlans[month];
    if(sameJsonValue(localPlan,remotePlan)){ out[month]=localPlan; return; }
    const winner=mergeAuditWinner(localDoc,remoteDoc,'workingPlans',month,opts);
    if(winner==='remote') out[month]=remotePlan;
    else{
      out[month]=localPlan;
      if(winner!=='local') addMergeConflict(conflicts,'workingPlans',month,winner);
    }
  });
  return out;
}
function mergeDoc(local, remote, conflictsOut, mergeOpts){
  if(!isPlainObj(local)) return isPlainObj(remote)?stripAuditedDeletions(remote).data:remote;
  if(!isPlainObj(remote)) return stripAuditedDeletions(local).data;
  const trackConflicts=Array.isArray(conflictsOut),conflicts=trackConflicts?conflictsOut:[],opts=mergeOpts||{};
  const out=Object.assign({},remote,local);
  Object.keys(remote).forEach(k=>{
    const l=local[k], r=remote[k];
    if(Array.isArray(l)&&Array.isArray(r)) out[k]=k==='leaves'
      ?unionAuditedRows(l,r,local,remote,'leaves',conflicts,opts)
      :unionRows(l,r);
  });
  if(isPlainObj(local.workingPlans)&&isPlainObj(remote.workingPlans))
    out.workingPlans=mergeWorkingPlans(local.workingPlans,remote.workingPlans,local,remote,conflicts,opts);
  if(isPlainObj(local.catalog)&&isPlainObj(remote.catalog)){
    out.catalog=Object.assign({},remote.catalog,local.catalog);
    ['tests','healthCenters'].forEach(k=>{
      if(Array.isArray(local.catalog[k])&&Array.isArray(remote.catalog[k])) out.catalog[k]=unionRows(local.catalog[k],remote.catalog[k]);
    });
  }
  /* the questionnaire and the domains are lists of objects with a key: same rule */
  ['pbfQuestions','pbfDomains','services'].forEach(k=>{
    if(Array.isArray(local[k])&&Array.isArray(remote[k])) out[k]=unionRows(local[k],remote[k]);
  });
  const merged=stripAuditedDeletions(out,local,remote).data;
  if(!trackConflicts&&conflicts.length){
    const e=new Error('Overlapping leave or working-plan edits need an explicit sync decision; no merged document was returned.');
    e.mergeConflicts=conflicts;
    throw e;
  }
  return merged;
}
SY.mergeDoc=mergeDoc;
function blockedMerge(conflicts){
  const rows=conflicts||[],months=Array.from(new Set(rows.filter(item=>item.entity==='workingPlans').map(item=>String(item.id))));
  const leaveCount=rows.filter(item=>item.entity==='leaves').length,scope=[];
  if(months.length) scope.push('Working Plan month(s): '+months.slice(0,3).map(month=>U.monthLabel?U.monthLabel(month):month).join(', ')+(months.length>3?' and '+(months.length-3)+' more':''));
  if(leaveCount) scope.push(leaveCount+' existing leave-plan row'+(leaveCount===1?'':'s'));
  const reason='A leave/Working Plan overlap'+(scope.length?' ('+scope.join('; ')+')':'')+
    ' cannot be safely resolved from the available audit history. No automatic merge was saved or published. Both copies and this device’s queued work are preserved; press Sync now to review the shared and local versions.';
  const maxTries=Number(SY.MAX_TRIES)||MAX_TRIES;
  setState({running:false,asking:false,lastError:reason,failCount:maxTries,nextTryAt:null,gaveUp:true,
    conflictAt:U.nowISO(),conflictNote:null,mergeBlockedAt:U.nowISO(),mergeConflictCount:(conflicts||[]).length});
  return {ok:false,reason:reason,mergeConflict:true,kept:true,conflicts:(conflicts||[]).map(item=>({entity:item.entity,id:item.id,reason:item.reason}))};
}
/* Combine this device with a shared-copy row, keep a restore point, and publish the
   result — so from the next second on both copies hold everything. */
SY.combine=async function(remote){
  if(!remote||!remote.data) return {ok:false, reason:'The shared copy is empty'};
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return {ok:false, reason:'This is a read-only visitor view.'};
  const localDoc=S.db(), before=SY.tally(localDoc);
  const localTombstones=auditedLeaveDeletionIds(localDoc);
  const remoteTombstones=auditedLeaveDeletionIds(remote.data);
  const tombstoneIds=new Set(Array.from(localTombstones).concat(Array.from(remoteTombstones)));
  const staleRows=(localDoc.leaves||[]).concat(remote.data.leaves||[]);
  const repairIds=Array.from(tombstoneIds).filter(id=>staleRows.some(row=>row&&String(row.id)===id)
    ||(localTombstones.has(id)&&!remoteTombstones.has(id)));
  const conflicts=[];
  const merged=mergeDoc(localDoc,remote.data,conflicts,{remoteUpdatedAt:remote.updated_at});
  if(conflicts.length) return blockedMerge(conflicts);
  // Do not replace or publish if the recovery copy or local write cannot be verified.
  await importWithRestorePoint(merged);
  try{ S.save(true); }catch(e){}
  /* The device has just proved it holds the laboratory's own work, so it is no longer
     "showing the sample register" and may publish the combined copy. The revision it
     read is recorded first, so the very next quiet check does not think the cloud moved
     again and start over. */
  setState({lastPullAt:U.nowISO(), lastRevision:remote.revision||null,
    lastRemoteAt:remote.updated_at||null, lastError:null,
    appliedCounts:SY.tally(S.db())});
  queueDeletionRepair({changed:repairIds.length>0,ids:repairIds});
  const after=SY.tally(S.db());
  /* A failed write is not a successful sync. Let the caller record the error and
     retry; the combined local register and its pending counter remain on the device. */
  const pushed=await SY.push({allowPristine:true});
  setState({conflictAt:U.nowISO(), combinedAt:U.nowISO(),
    conflictNote:'Both copies held records the other did not, so they were combined: what this device recorded was kept, and what only the shared copy had was added.'});
  refreshScreen();
  return {ok:true, before, after, merged:true, pushed:!!pushed, revision:pushed&&pushed.revision};
};

/* ——— Publishing must never be refused for a device that holds real work ——————
   The pristine guard exists so a browser showing the built-in sample register cannot
   write over the laboratory's. But a phone that recorded a full day offline is also
   "never pulled" — it has no sync history at all — and it used to hit that guard on its
   first exchange and fail, quietly, on every poll for ever. The work stayed on the phone
   and the computer never saw it, which is exactly the complaint. So: if the guard refuses
   and this device holds records of its own, the two copies are combined and published
   instead. A device with nothing of its own is still refused, exactly as before. */
async function publish(){
  try{
    return await SY.push();
  }catch(e){
    const blocked=/showing the sample register/i.test((e&&e.message)||'');
    if(blocked && hasOwnWork()){
      const remote=await SY.pull();
      if(remote&&remote.data){
        const res=await SY.combine(remote);
        if(res&&res.ok) return {revision:res.revision==null?null:res.revision, combined:true};
        if(res&&res.mergeConflict) throw new Error(res.reason);
      }
    }
    throw e;
  }
}

/* Does this device hold edits the cloud has not seen? The store tracks a dirty
   counter on every commit; we compare it with the last successful push. */
function hasLocalChanges(){
  /* The store counts commits that have not reached the cloud. That counter is the
     truth; "never pushed" is only a fallback for a register that has never synced and
     must not be treated as a pending edit once a pull has brought us up to date. */
  const pending=S.pendingChanges?S.pendingChanges():null;
  if(pending!==null) return pending>0;
  return !state().lastPushAt;
}

/* The table keeps the writing device in `client_id` (see supabase/schema.sql). Asking
   for a column that does not exist makes PostgREST answer 42703 and the whole pull fails,
   which is exactly what "column lab_registers.device_id does not exist" was. One list, in
   one place, and a fallback that still works on a table built from an older schema. */
const COLS_FULL='id,data,revision,updated_at,client_id,updated_by';
const COLS_LEAN='id,data,revision,updated_at,updated_by';
const COLS_VERSION='revision,updated_at,client_id,updated_by';
const COLS_VERSION_LEAN='revision,updated_at,updated_by';
function noteRow(row){
  if(!row) return row;
  /* accept either spelling so an old or a hand-made table keeps working */
  if(row.client_id==null && row.device_id!=null) row.client_id=row.device_id;
  if(row.device_id==null && row.client_id!=null) row.device_id=row.client_id;
  return row;
}
function missingColumn(r, body){
  return r.status===400 && /42703|does not exist/i.test(body||'');
}

/* The poll asks only for the revision: a few dozen bytes instead of the whole register.
   The full document is fetched only when the number moved. */
SY.remoteVersion=async function(){
  const c=cfg(); if(!c.url||!c.key) return null;
  const q=s=>TABLE+'?id=eq.'+encodeURIComponent(ROW_ID)+'&select='+s;
  let r=await request(q(COLS_VERSION));
  if(!r.ok){
    const body=(await r.text())||'';
    if(missingColumn(r,body)) r=await request(q(COLS_VERSION_LEAN));
  }
  if(r.status===404) return null;
  if(!r.ok){ const body=await r.text().catch(()=>''); const human=keyRefusal(r.status, body); throw new Error(human||('Version check failed ('+r.status+')')); }
  const rows=await r.json();
  return noteRow(rows[0]||null);
};

/* Replacing the register must not look like a local edit: without this flag the import
   would schedule a push straight back at the cloud (an echo loop between two devices). */
let applyingRemote=false;
async function resolveManualConflict(remote,seq){
  setState({running:false,asking:true});
  let choice='keep';
  try{ choice=await conflictChoice(remote); }catch(e){ choice='keep'; }
  if(seq!==syncSeq) return {ok:false,reason:'This sync was superseded'};
  if(choice==='remote'){
    await applyRemote(remote);
    UI.toast('Register updated from the other device',{type:'ok'});
    return {ok:true,action:'pulled'};
  }
  if(choice==='local'){
    /* The person has explicitly chosen this device. Anchor the guarded publish to the
       revision just read; if the cloud moves again, the server-side revision check stops it. */
    setState({lastRevision:remote.revision||null,remoteRevision:remote.revision||null,
      lastRemoteAt:remote.updated_at||state().lastRemoteAt||null,
      lastRemoteBy:remote.updated_by||state().lastRemoteBy||null,
      remoteIsMine:remote.client_id?remote.client_id===deviceId():state().remoteIsMine});
    const row=await publish();
    UI.toast('This device published its register',{type:'ok'});
    return {ok:true,action:row&&row.combined?'combined':'pushed'};
  }
  return {ok:false,reason:'Kept this device unchanged — the shared copy was not taken, and the changes here still wait',kept:true};
}
/* ——— The sync cycle ————————————————————————————————— */
SY.sync=async function(opts){
  opts=opts||{};
  if(busy) return {ok:false, reason:'A sync is already running'};
  if(!SY.configured()) return {ok:false, reason:'Cloud sync is off — add the project URL and the API key.'};
  /* A visitor only ever reads — never through the staff cycle, which can push. */
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()){
    busy=true;
    try{ return await SY.visitorSync(); }
    finally{ busy=false; }
  }
  if(opts.auto && typeof navigator!=='undefined' && navigator.onLine===false) return {ok:false, reason:'Offline'};
  if(serverAuthMode()&&(!bffAuthMode()||!LS.authAdapter||
     !(LS.authAdapter.hasServerSession&&LS.authAdapter.hasServerSession())))
    return {ok:false,reason:bffAuthMode()?'Sign in to the shared sync service first. Local changes remain queued on this device.':'The configured server sign-in provider is unavailable. Direct Supabase access is disabled.'};
  busy=true; setState({running:true, asking:false});
  const quiet=!!opts.quiet;
  /* The whole cycle is capped too. Every step below has its own clock, but a step added
     later must not be able to bring back a lock that never opens: when the cap fires the
     lock is released and the state says what happened, and a late finish from the old
     cycle is ignored (seq) rather than allowed to unlock a newer one. */
  const seq=++syncSeq;
  const cap=setTimeout(()=>{
    if(seq!==syncSeq||!busy) return;
    busy=false;
    setState({running:false, asking:false, lastError:'The sync did not finish within '+Math.max(1,Math.round((Number(SY.SYNC_CAP_MS)||SYNC_CAP_MS)/1000))+' seconds and was stopped. Nothing is lost — the changes stay queued.', failCount:Math.min(MAX_TRIES,(Number(state().failCount)||0)+1)});
    SY.emit('capped');
  },Number(SY.SYNC_CAP_MS)||SYNC_CAP_MS);
  try{
    const c=cfg();
    /* A stale local array can keep a removed plan visible even when the cloud has not
       moved. Apply its own audit tombstones before comparing or publishing either copy. */
    await repairLocalDeletionTombstones();
    /* In a background poll, ask for the revision first and stop if nothing moved. */
    if(c.mode!=='push' && opts.auto){
      const v=await SY.remoteVersion();
      if(!v){                                   // nothing in the cloud yet
        if(hasLocalChanges()) { await SY.push(); return {ok:true, action:'created'}; }
        return {ok:true, action:'noop'};
      }
      if(!remoteMoved(v) && !hasLocalChanges()){
        /* Nothing moved in the cloud and nothing is waiting to go up — but this device
           may no longer hold what the cloud last gave it. Nothing typed here is at risk
           (there are no unpushed edits in this branch), so it takes the shared copy
           again, and says so instead of reporting a quiet no-op. */
        const lost=losses();
        if(lost.total>0){
          const again=await SY.pull();
          if(again&&again.data){
            await applyRemote(again);
            setState({conflictAt:U.nowISO(), restoredAt:U.nowISO(),
              conflictNote:'This device had fewer records than the shared copy ('+lost.total+' missing) — the register was taken from the cloud again, and the copy it was showing is in restore points.'});
            if(!quiet) UI.toast('The register on this device had lost records the shared copy still holds — it has been brought back',{type:'ok',duration:6000});
            return {ok:true, action:'restored', lost};
          }
        }
        setState({lastCheckAt:U.nowISO(), running:false, lastError:null, failCount:0, nextTryAt:null, gaveUp:false, netDown:false,
          lastRemoteAt:v.updated_at||state().lastRemoteAt||null,
          lastRemoteBy:v.updated_by||state().lastRemoteBy||null,
          remoteIsMine:v.client_id?v.client_id===deviceId():state().remoteIsMine,
          remoteRevision:v.revision==null?state().remoteRevision:v.revision});
        return {ok:true, action:'noop'};
      }
    }
    const remote=await SY.pull();
    if(!remote){
      // nothing in the cloud yet — this device publishes the register
      await SY.push();
      if(!quiet) UI.toast('Register published to the shared cloud',{type:'ok'});
      return {ok:true, action:'created'};
    }
    if(newer(remote)){
      if(c.mode==='push' && !opts.force){
        setState({running:false});
        return {ok:false, reason:'Cloud copy is newer but this device is set to push only.'};
      }
      if(hasLocalChanges() && !opts.force){
        /* A background tick must never stop and ask: an edit typed here is the one the
           person can see, so it is published, and the other copy stays in restore points. */
        if(!state().lastPullAt){
          /* This browser has never received the shared register, and it holds work of
             its own — a training recorded while the network was down, and the expenses
             that go with it. Neither copy may be thrown away, so they are combined:
             this device keeps what it recorded, the shared copy's records it never had
             are added, and the result is published. A device with nothing of its own
             still simply takes the shared copy (the branch below). */
          const hasWork=hasOwnWork();
          if(hasWork){
            const res=await SY.combine(remote);
            if(res&&res.mergeConflict){
              if(!opts.auto) return resolveManualConflict(remote,seq);
              return {ok:false,action:'merge-blocked',reason:res.reason,mergeConflict:true,kept:true,conflicts:res.conflicts};
            }
            if(!res||!res.ok) throw new Error((res&&res.reason)||'The two registers could not be safely combined.');
            if(!quiet) UI.toast('This device and the shared copy were combined — your work is kept and theirs was added',{type:'ok',duration:7000});
            return {ok:true, action:'combined', counts:res.after};
          }
          await applyRemote(remote);
          setState({conflictAt:U.nowISO(),
            conflictNote:'This device had not yet received the shared register. It now shows it; what it was showing was kept in restore points.'});
          if(!quiet) UI.toast('The shared register is on this device now — the copy it was showing is in restore points',{type:'ok',duration:6000});
          return {ok:true, action:'pulled', adopted:true};
        }
        if(opts.auto){
          /* Both copies moved. Combine only when the audit trail can establish a safe
             winner for every overlapping leave or monthly-plan edit. */
          const res=await SY.combine(remote);
          if(res&&res.mergeConflict) return {ok:false,action:'merge-blocked',reason:res.reason,mergeConflict:true,kept:true,conflicts:res.conflicts};
          if(!res||!res.ok) throw new Error((res&&res.reason)||'The two registers could not be safely combined.');
          if(!quiet) UI.toast('Both copies had new records, so they were combined — nothing typed here was lost',{type:'warn',duration:7000});
          return {ok:true, action:'combined', conflict:true, counts:res.after};
        }
        /* A question is not a sync in progress: the badge says a decision is waiting, and
           the question settles whichever way it is closed (see UI.confirm). */
        return await resolveManualConflict(remote,seq);
      }
      await applyRemote(remote);
      if(!quiet) UI.toast('Register updated from the shared cloud',{type:'ok'});
      return {ok:true, action:'pulled'};
    }
    if(hasLocalChanges() || opts.force){
      const row=await publish();
      if(state().failCount||state().nextTryAt||state().gaveUp||state().netDown) setState({failCount:0, nextTryAt:null, gaveUp:false, netDown:false});
      return {ok:true, action:row&&row.combined?'combined':'pushed'};
    }
    if(state().failCount||state().nextTryAt||state().lastError||state().gaveUp||state().netDown) setState({failCount:0, nextTryAt:null, lastError:null, gaveUp:false, netDown:false});
    setState({lastCheckAt:U.nowISO(), running:false,
      remoteRevision:remote.revision==null?state().remoteRevision:remote.revision});
    return {ok:true, action:'noop'};
  }catch(e){
    const msg=(e&&e.message)||'Sync did not finish';
    const schemaIssue=/42703|column .* does not exist/i.test(msg);
    /* A device that cannot reach the shared copy retries on its own — but not every
       two seconds for ever on a dead link: the wait doubles from two seconds up to
       thirty, and any success puts it back to the normal rhythm. The count of changes
       still waiting is reported by SY.pendingInfo() so the header can say it. */
    /* Backoff with jitter — half to one and a half times a doubling wait — and a hard cap:
       after MAX_TRIES failed attempts the loop stops trying by itself and the badge says
       Failed with a Retry button, instead of retrying every few seconds for ever. Coming
       back online, returning to the tab, a manual retry or a reopen starts again. */
    const maxTries=Number(SY.MAX_TRIES)||MAX_TRIES;
    const fails=Math.min(maxTries,(Number(state().failCount)||0)+1);
    const base=Math.min(30000,2000*Math.pow(2,fails-1));
    const wait=Math.round(base*(0.5+Math.random()));
    const gaveUp=fails>=maxTries;
    setState({running:false, asking:false, lastError:msg, failCount:fails, nextTryAt:gaveUp?null:Date.now()+wait, gaveUp,
      netDown:isNetworkError(e),
      schemaNote:schemaIssue?'The table does not match schema.sql — re-run it.':state().schemaNote});
    return {ok:false, reason:msg, retryIn:gaveUp?null:wait, gaveUp, network:isNetworkError(e), timeout:isTimeout(e), schemaIssue:schemaIssue, badCredentials:!!(e&&e.badCredentials), anonymousAllowed:(e&&e.anonymousAllowed)===undefined?null:e.anonymousAllowed};
  }finally{
    clearTimeout(cap);
    if(seq===syncSeq){ busy=false; setState({running:false, asking:false}); }
  }
};

/* ——— Bringing the PBF marks back, without replacing the register ————————
   "Download the shared copy" replaces everything on this device, which is the right
   tool when the device is empty and the wrong one when it holds real work. The marks a
   supervisor entered live in the same document, so they can be lifted out on their own:
   every visit the shared copy holds that this device does not, and every visit this
   device has with no marks on it, takes the shared copy's answers. Nothing that already
   carries marks here is touched, and a restore point is written first.

   A question that a recovered mark refers to and this device no longer has is restored
   to the bank as retired — it is not put back on the printed form, but the mark given
   against it keeps its maximum, so the old score is still a real score. */
function markCount(a){ return Object.keys(a||{}).filter(k=>a[k]!=null&&a[k]!=='').length; }
SY.pbfMarks=function(db){ return ((db||S.db()).pbfVisits||[]).reduce((t,v)=>t+markCount(v.answers),0); };
SY.recoverPbf=async function(row){
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return {ok:false, reason:'This is a read-only visitor view.'};
  const c=cfg();
  let remote=row||null;
  if(!remote){
    if(!c.url||!c.key) return {ok:false, reason:'Cloud sync is not configured on this device.'};
    try{ remote=await SY.pull(); }
    catch(e){
      /* The sign-in route is refused on some projects while the register itself still
         answers a request that carries only the key — the same fallback the visitor view
         uses, so a recovery is not blocked by a session problem. */
      const looksAuth=e&&(e.auth||e.keyRejected||/\b40[13]\b|api key|jwt|not signed in|permission denied/i.test(String(e.message||'')));
      if(!looksAuth||serverAuthMode()) return {ok:false, reason:(e&&e.message)||'Could not read the shared copy'};
      try{ remote=await SY.pullBare(); }
      catch(e2){ return {ok:false, reason:(e2&&e2.message)||(e&&e.message)||'Could not read the shared copy'}; }
    }
  }
  if(!remote||!remote.data) return {ok:false, reason:'The shared copy is empty — there is nothing to bring back.'};
  const src=remote.data;
  const remoteVisits=Array.isArray(src.pbfVisits)?src.pbfVisits:[];
  if(!remoteVisits.length) return {ok:false, reason:'The shared copy holds no PBF visits.'};
  const bank={}; (src.pbfQuestions||[]).forEach(q=>{ if(q&&q.id) bank[q.id]=q; });
  const before=SY.pbfMarks();
  let added=0, filled=0, marksAdded=0, questionsAdded=0, slotsAdded=0;
  try{ if(S.createRestorePoint) await S.createRestorePoint(); else S.restorePoint(); }catch(e){ return {ok:false,reason:(e&&e.message)||'Could not create a restore point.'}; }
  S.commit(d=>{
    d.pbfVisits=d.pbfVisits||[]; d.pbfQuestions=d.pbfQuestions||[]; d.pbfSchedule=d.pbfSchedule||[];
    remoteVisits.forEach(v=>{
      const answers=v.answers||{};
      const remoteMarks=markCount(answers);
      if(!remoteMarks) return;                       // an empty visit adds nothing
      /* the marks need a maximum to be worth anything: restore any question they name */
      Object.keys(answers).forEach(id=>{
        if(answers[id]==null||answers[id]==='') return;
        if(d.pbfQuestions.some(q=>q.id===id)) return;
        const q=bank[id]; if(!q) return;
        d.pbfQuestions.push(Object.assign({},q,{deleted:true,recoveredFromShared:true}));
        questionsAdded++;
      });
      /* Three ways to recognise the same supervision: the id it was saved under, the
         centre + quarter + date, or — for a placeholder written by the seed with no date
         and no marks — the centre and quarter alone. Without the last one, a recovered
         visit would sit beside the empty placeholder for the same supervision and the
         centre would read as visited twice. */
      const same=d.pbfVisits.find(x=>x.id===v.id)
        || d.pbfVisits.find(x=>x.hcName===v.hcName&&String(x.quarter||'')===String(v.quarter||'')&&String(x.date||'')===String(v.date||''))
        || d.pbfVisits.find(x=>x.hcName===v.hcName&&String(x.quarter||'')===String(v.quarter||'')
             &&!String(x.date||'')&&markCount(x.answers)===0);
      if(!same){
        d.pbfVisits.push(Object.assign({},v));
        added++; marksAdded+=remoteMarks;
      } else if(markCount(same.answers)===0){
        same.answers=Object.assign({},answers);
        if(Array.isArray(v.qids)&&v.qids.length) same.qids=v.qids.slice();
        if(v.qmax&&typeof v.qmax==='object') same.qmax=Object.assign({},v.qmax);
        if(v.recommendations) same.recommendations=v.recommendations;
        if(v.assessor) same.assessor=v.assessor;
        if(v.date) same.date=v.date;
        same.pending=false;
        filled++; marksAdded+=remoteMarks;
      }
      /* a recovered visit gets the plan slot that says it happened */
      const slot=d.pbfSchedule.find(x=>x.hcName===v.hcName&&String(x.quarter||'')===String(v.quarter||''));
      if(slot){ if(slot.status!=='visited'){ slot.status='visited'; slot.visitedAt=v.date||slot.visitedAt; slot.assessor=v.assessor||slot.assessor; slotsAdded++; } }
      else {
        d.pbfSchedule.push({id:U.uid('pbfs'),hcName:v.hcName,quarter:v.quarter||'Q1',fy:v.fy||U.fyLabel(),
          plannedDate:String(v.date||'').slice(0,10)||null,status:'visited',visitId:v.id,visitedAt:String(v.date||'').slice(0,10),
          compliance:'onTime',lateDays:0,assessor:v.assessor||''});
        slotsAdded++;
      }
    });
    /* the domains the shared copy reports, only if this device has none of its own */
    if(Array.isArray(src.pbfDomains)&&src.pbfDomains.length&&!(d.pbfDomains||[]).length) d.pbfDomains=src.pbfDomains.slice();
  },{action:'pbf.recover',entity:'pbf',
     detail:'PBF marks brought back from the shared copy · '+added+' visit'+(added===1?'':'s')+' added, '+filled+' filled in, '+marksAdded+' marks'});
  try{ S.save(true); }catch(e){}
  const after=SY.pbfMarks();
  return {ok:true, added, filled, questionsAdded, slotsAdded, marksAdded, before, after,
    revision:remote.revision||null, updated_at:remote.updated_at||null, updated_by:remote.updated_by||null};
};

/* ——— The month vault ————————————————————————————————
   The register is one document: useful for today's work, but it is rewritten whole on
   every push, and a register can be reset. The laboratory's monthly returns are not
   today's work — they are the record. They therefore live in their own table, one row
   per month, written once and kept: a month saved here survives a cleared browser, a
   new phone, and a register that was started again. */
const VAULT='lab_report_months';
const VAULT_DISABLED='Online monthly report history is disabled in the Phase 1 server-backed build. Local months remain on this device; report-table access is deferred to Phase 2 pending a reviewed server authorization path.';
SY.vaultConfigured=()=>SY.configured()&&(!serverAuthMode()||bffAuthMode());
SY.vaultReadOnly=()=>serverAuthMode();
function requireVaultAccess(){ if(serverAuthMode()) throw new Error(VAULT_DISABLED); }
function requireVaultReadAccess(){
  if(serverAuthMode()&&(!bffAuthMode()||!LS.authAdapter||
     !(LS.authAdapter.hasServerSession&&LS.authAdapter.hasServerSession())))
    throw new Error(VAULT_DISABLED);
}
SY.vaultPushMonth=async function(ym,doc){
  requireVaultAccess();
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  const send=async()=>syncFetch(c.url+'/rest/v1/'+VAULT,{
    method:'POST',
    headers:await headers({'Prefer':'return=minimal'}),
    body:JSON.stringify([{ym, data:doc, updated_by:(LS.auth.user&&LS.auth.user.name)||'device'}])
  });
  let r=await send();
  if(r.status===401||r.status===403){
    /* no session, or the key alone: try the bare route before giving up */
    r=await syncFetch(c.url+'/rest/v1/'+VAULT,{
      method:'POST', headers:{'apikey':c.key,'Content-Type':'application/json','Prefer':'return=minimal'},
      body:JSON.stringify([{ym, data:doc, updated_by:(LS.auth.user&&LS.auth.user.name)||'device'}])});
  }
  if(!r.ok){
    const body=(await r.text())||'';
    if(r.status===409) throw new Error('A month already exists online; it was not overwritten.');
    if(r.status===404||/PGRST20[0-9]/.test(body)) throw new Error('VAULT_TABLE_MISSING');
    throw new Error('Vault write failed ('+r.status+') '+body.slice(0,140));
  }
  return true;
};
SY.vaultPull=async function(){
  if(serverAuthMode()){
    requireVaultReadAccess();
    if(!window.LSBff||typeof window.LSBff.rest!=='function') throw new Error(VAULT_DISABLED);
    const path=VAULT+'?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100';
    const response=await window.LSBff.rest(path,{method:'GET'});
    if(!response||!response.ok){
      const status=Number(response&&response.status)||0;
      throw new Error(status===401||status===403?'The server did not authorize the monthly workbook read.':'Vault read failed ('+status+')');
    }
    const rows=await response.json();
    if(!Array.isArray(rows)||rows.length>100) throw new Error('Vault returned an invalid monthly workbook response.');
    return rows;
  }
  requireVaultAccess();
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  const q=VAULT+'?select=ym,data,updated_at,updated_by&order=ym.asc';
  let r=await syncFetch(c.url+'/rest/v1/'+q,{headers:await headers()});
  if(r.status===401||r.status===403) r=await syncFetch(c.url+'/rest/v1/'+q,{headers:{'apikey':c.key}});
  if(r.status===404) throw new Error('VAULT_TABLE_MISSING');
  if(!r.ok) throw new Error('Vault read failed ('+r.status+')');
  return r.json();
};
/* Insert months only. An existing key is reported as a failure; it is never replaced. */
SY.vaultPushAll=async function(){
  if(serverAuthMode()) return {ok:false, reason:VAULT_DISABLED};
  if(S.hasReportSource&&S.hasReportSource()) return {ok:false, reason:'Private source months cannot be copied to the shared vault.'};
  const months=S.reportLocalMonths?S.reportLocalMonths():S.reportMonths();
  if(!months.length) return {ok:false, reason:'No months on file yet'};
  let done=0, failed=0;
  for(const ym of months){
    try{ await SY.vaultPushMonth(ym, S.reportMonth(ym)); done++; }
    catch(e){ failed++; if(e.message==='VAULT_TABLE_MISSING') return {ok:false, tableMissing:true, done, failed}; }
  }
  setState({vaultAt:U.nowISO(), vaultMonths:done});
  SY.emit('vault');
  return {ok:failed===0, done, failed};
};
/* Add months this device does not have. Different existing documents require review. */
SY.vaultMerge=async function(){
  const serverReadOnly=serverAuthMode();
  if(serverReadOnly&&!bffAuthMode()) throw new Error(VAULT_DISABLED);
  const rows=await SY.vaultPull();
  /* Keep shape-checked workbook-tagged rows available as a read-only in-memory
     preview. A differing local month stays intact; the view can then show the online
     copy without silently replacing anything on the device. */
  const workbook={};
  rows.forEach(row=>{
    if(row&&typeof row.ym==='string'&&row.data&&row.data.month===row.ym&&row.data.meta&&row.data.meta.source==='District monthly workbook')
      workbook[row.ym]=row.data;
  });
  if(S.setReportVaultSource) S.setReportVaultSource(workbook);
  const localMonths=S.reportLocalMonths?S.reportLocalMonths():S.reportMonths();
  if(serverReadOnly){
    /* The Phase 1 BFF route is read-only. Show the signed-in Admin the workbook row
       as an in-memory overlay, but never copy a month into the shared register or
       schedule a register write from this refresh. */
    const conflicts=[];
    rows.forEach(row=>{
      if(!row||typeof row.ym!=='string'||!row.data||localMonths.indexOf(row.ym)<0)return;
      const local=S.reportLocalMonth?S.reportLocalMonth(row.ym):S.reportMonth(row.ym);
      if(JSON.stringify(local)!==JSON.stringify(row.data))conflicts.push(row.ym);
    });
    return {ok:true,added:0,updated:0,conflicts,total:rows.length,readOnly:true};
  }
  const have=S.reportMonths();
  const add=[], newer=[];
  rows.forEach(row=>{
    if(!row||!row.ym||!row.data) return;
    const local=localMonths.indexOf(row.ym)>=0&&S.reportLocalMonth?S.reportLocalMonth(row.ym):S.reportMonth(row.ym);
    const same=JSON.stringify(local)===JSON.stringify(row.data);
    if(have.indexOf(row.ym)<0) add.push(row.ym);
    /* Never overwrite a different month merely because of a timestamp. */
    else if(!same) newer.push(row.ym);
  });
  // Different copies require review: timestamps cannot prove which is safe to overwrite.
  const take=rows.filter(r=>add.indexOf(r.ym)>=0);
  if(!take.length){ setState({vaultAt:U.nowISO(), vaultCount:rows.length}); return {ok:true, added:0, updated:0, conflicts:newer, total:rows.length}; }
  S.commit(db=>{
    db.reporting=db.reporting||{lines:[],months:{}};
    take.forEach(row=>{ db.reporting.months[row.ym]=row.data; });
  },{action:'report.vault',entity:'reporting',
     detail:take.length+' month'+(take.length===1?'':'s')+' restored from the online record ('+take.map(r=>r.ym).join(', ')+')'});
  setState({vaultAt:U.nowISO(), vaultCount:rows.length});
  SY.emit('vault');
  return {ok:true, added:add.length, updated:0, conflicts:newer, total:rows.length};
};
/* Removing a month from the online record. A delete that only cleared this browser
   would be undone by the next Fetch — the month would come back from the vault — so the
   row goes with it. The register keeps its own history of every write it replaced; the
   vault is the list of months the laboratory keeps, and a month that was deleted is not
   one of them. */
SY.vaultDeleteMonth=async function(ym){
  requireVaultAccess();
  const c=cfg(); if(!c.url||!c.key) throw new Error('Sync is not configured');
  const url=c.url+'/rest/v1/'+VAULT+'?ym=eq.'+encodeURIComponent(ym);
  let r=await syncFetch(url,{method:'DELETE',headers:await headers()});
  if(r.status===401||r.status===403) r=await syncFetch(url,{method:'DELETE',headers:{'apikey':c.key}});
  if(r.status===404) throw new Error('VAULT_TABLE_MISSING');
  if(!r.ok) throw new Error('Vault delete failed ('+r.status+')');
  return true;
};
SY.vaultForget=async function(ym){
  try{ await SY.vaultDeleteMonth(ym); return {ok:true}; }
  catch(e){
    return {ok:false, reason:/VAULT_TABLE_MISSING/.test(e.message)
      ? 'the online table has no delete rule yet — run the new statements in supabase/schema.sql'
      : e.message};
  }
};

SY.vaultStatus=function(){
  const st=state();
  return {configured:SY.vaultConfigured(), at:st.vaultAt||null, months:st.vaultMonths||st.vaultCount||null,
    local:S.reportMonths().length};
};

/* Both copies changed at once: show what is at stake and let the operator choose.
   Nothing is overwritten until they do. */
/* The question is answered one of three ways, and every way of leaving it counts:
     'local'  — Publish this device (overwrites the shared copy; the other version is kept
                in the register history);
     'remote' — Use the other device (this device takes the shared copy; what it showed is
                kept in restore points);
     'keep'   — the X, Escape, a tap outside, a route change: nothing is replaced, the
                changes here keep waiting, and the sync ends instead of hanging.
   Before v6.9.212 the third way left the promise open and the sync lock held. */
function conflictChoice(remote){
  const localStamp=state().lastPushAt||'never';
  return new Promise(res=>{
    let answered=false;
    const answer=v=>{ if(answered) return; answered=true; res(v); };
    UI.modal({title:'Two devices changed the register',
      sub:'<p class="small">The shared copy was updated '+U.relTime(remote.updated_at)+' by '+U.esc(remote.updated_by||'another device')+', and this device has changes the cloud has not seen ('+(state().lastPushAt?'last published '+U.relTime(localStamp):'never published')+').</p>'
        +'<p class="small" style="margin-top:8px">A snapshot of this device is taken before anything is replaced, so the other version can always be restored.</p>'
        +'<ul class="small" style="margin:10px 0 0 16px;line-height:1.7"><li><b>Use the other device</b> — pull the shared copy over this one.</li><li><b>Publish this device</b> — overwrite the shared copy with this one.</li><li><b>Decide later</b> — nothing changes now; your changes stay queued.</li></ul>',
      foot:'<button class="btn" data-keep>Decide later</button>'
        +'<button class="btn" data-remote>Use the other device</button>'
        +'<button class="btn primary" data-local>Publish this device</button>',
      onClose:()=>answer('keep'),
      onMount:(el,close)=>{ el.querySelector('[data-local]').onclick=()=>{ answer('local'); close(); };
        el.querySelector('[data-remote]').onclick=()=>{ answer('remote'); close(); };
        el.querySelector('[data-keep]').onclick=()=>{ answer('keep'); close(); }; }});
  });
}

/* ——— Wiring ————————————————————————————————————— */
/* ——— What is still owed to the shared copy, in words a person can act on ————
   "Did my phone send it?" is the only question that matters when two devices disagree,
   so it is answered from state rather than left to be inferred: how many edits are
   waiting, when the next attempt is, and why the last one failed. */
SY.pendingInfo=function(){
  const st=state();
  const count=S.pendingChanges?S.pendingChanges():0;
  const nextTryAt=Number(st.nextTryAt||0);
  const ago=iso=>iso?Math.max(0,Date.now()-new Date(iso).getTime()):null;
  /* Three different facts were being shown as one, and that is what made the header look
     like a lie: *when this device last sent or received*, *when it last asked*, and *when
     the shared copy itself last changed*. A computer can be checking every two seconds and
     still correctly print a date from a week ago — because nothing has been published to
     the shared copy since. Separated, each one can be trusted. */
  /* A successful send or receive is also proof the link works, so 'checked' is the most
     recent of the three — otherwise a device that had just published would say it had
     never checked anything. */
  const contact=[st.lastCheckAt,st.lastPushAt,st.lastPullAt].filter(Boolean).sort().pop()||null;
  return {count, lastError:st.lastError||null, lastPushAt:st.lastPushAt||null,
    lastPullAt:st.lastPullAt||null, lastCheckAt:st.lastCheckAt||null,
    lastContactAt:contact, checkedAgo:ago(contact), lastRemoteAt:st.lastRemoteAt||null,
    lastRemoteBy:st.lastRemoteBy||null, remoteIsMine:st.remoteIsMine===undefined?null:st.remoteIsMine,
    remoteAge:ago(st.lastRemoteAt), nextTryAt:nextTryAt||null,
    retryIn:nextTryAt?Math.max(0,nextTryAt-Date.now()):0,
    failCount:Number(st.failCount)||0, live:!!liveTimer, running:busy, asking:!!st.asking,
    gaveUp:!!st.gaveUp, netDown:!!st.netDown, offline:SY.offline(),
    /* the last time this device and the shared copy actually exchanged something */
    lastSyncedAt:[st.lastPushAt,st.lastPullAt].filter(Boolean).sort().pop()||null,
    waiting:count>0};
};

/* ——— Can this device actually WRITE to the shared copy? ————————————————
   "Synced" only ever meant "I read the shared copy". A project that allows SELECT and
   refuses INSERT/UPDATE looks exactly like a healthy one from the reading side, which is
   how a device can report a date from a week ago and mean it. This does the one thing the
   poll never does: it writes, and reports the exact answer. */
SY.writeTest=async function(){
  const out={ok:false, steps:[]};
  if(serverAuthMode())
    return Object.assign(out,{step:'safe-test',reason:'A live write test would advance the shared register and its history. It is disabled; use an isolated test register for transport checks.'});
  if(!SY.configured()) return Object.assign(out,{step:'config', reason:'Cloud sync is off on this device — there is nowhere to write.'});
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return Object.assign(out,{step:'role', reason:'This is the read-only visitor view; it never writes.'});
  if(S.pendingChanges&&S.pendingChanges()) return Object.assign(out,{step:'pending',
    reason:'This device still has '+S.pendingChanges()+' change'+(S.pendingChanges()===1?'':'s')+' to send — press the sync button instead of testing.'});
  let v=null;
  try{ v=await SY.remoteVersion(); }
  catch(e){ out.steps.push({name:'Read the shared copy',ok:false,detail:(e&&e.message)||'failed'});
    return Object.assign(out,{step:'read', reason:(e&&e.message)||'Could not reach the shared copy'}); }
  out.steps.push({name:'Read the shared copy', ok:true,
    detail:v?('revision '+(v.revision==null?'—':v.revision)+' · last changed '+U.relTime(v.updated_at)+' by '+(v.updated_by||'another device')+(v.client_id&&v.client_id===deviceId()?' (this device)':''))
           :'nothing has been published yet'});
  /* Never write over a copy that is newer here: that is the one way this test could lose
     somebody's work. The test refuses instead and says which button to press. */
  if(v&&newer(v)) return Object.assign(out,{step:'newer',
    reason:'The shared copy moved since this device last read it ('+U.relTime(v.updated_at)+'). Refresh first — then test.'});
  out.steps.push({name:'Compare this device with the shared copy', ok:true, detail:'this device is level or ahead'});
  try{
    const row=await SY.push();
    out.steps.push({name:'Write to the shared copy', ok:true,
      detail:'stored as revision '+(row&&row.revision==null?'—':row&&row.revision)+' at '+new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Kigali'})});
    out.ok=true;
    setState({lastPushAt:U.nowISO(), lastCheckAt:U.nowISO(), lastError:null, failCount:0, nextTryAt:null,
      lastRemoteAt:(row&&row.updated_at)||state().lastRemoteAt||null,
      remoteIsMine:true, remoteRevision:(row&&row.revision)||state().remoteRevision});
  }catch(e){
    out.steps.push({name:'Write to the shared copy', ok:false, detail:(e&&e.message)||'refused'});
    return Object.assign(out,{step:'write', reason:(e&&e.message)||'The shared copy refused the write'});
  }
  return out;
};

/* A blind keepalive write cannot first compare the shared revision and can overwrite
   another device's newer work. Keep the queue locally; normal sync compares copies
   when the page is active again. */
SY.flush=function(){ return false; };

/* Two rhythms keep a room of devices on one register:

   • push — a local commit schedules a push after `pushMs` (0.7 s by default), so the
     change leaves the device almost as soon as the finger lifts;
   • poll — a background tick asks only for the revision number every `pollMs` (2.5 s),
     and pulls the document the moment it differs from the one this device last saw.

   Both are silent: no toasts, no dialogs, no redrawing under a focused field. Anything
   the person needs to know is shown once, at the moment it happens. */
SY.pushSoon=function(delay){
  if(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor()) return;
  const c=cfg();
  clearTimeout(timer);
  timer=setTimeout(()=>{
    if(applyingRemote) return;
    SY.sync({auto:true, quiet:true}).catch(()=>{});
  }, delay==null?c.pushMs:delay);
};
SY.schedule=function(delay){ SY.pushSoon(delay); };

let liveTimer=null;
function serverSessionReadyForPolling(){
  const visitor=!!(LS.auth&&LS.auth.isVisitor&&LS.auth.isVisitor());
  if(!serverAuthMode()||visitor) return true;
  return !!(bffAuthMode()&&LS.authAdapter&&LS.authAdapter.hasServerSession&&LS.authAdapter.hasServerSession());
}
SY.liveState=function(){ return {on:!!liveTimer, busy:busy, last:state().lastCheckAt||null}; };
SY.startLive=function(){
  clearInterval(liveTimer);
  const c=cfg();
  if(!c.live||!SY.configured()||!serverSessionReadyForPolling()){ liveTimer=null; SY.emit('live'); return; }
  liveTimer=setInterval(()=>{
    if(busy) return;
    if(typeof navigator!=='undefined' && navigator.onLine===false) return;
    if(typeof document!=='undefined' && document.visibilityState==='hidden') return;
    const st=state();
    const nt=Number(st.nextTryAt||0);
    if(nt && Date.now()<nt) return;                 /* waiting out a failure, not asleep */
    if(st.gaveUp) return;                           /* tried MAX_TRIES times: waits for a person, or for the link to come back */
    SY.sync({auto:true, quiet:true}).catch(()=>{});
  }, c.pollMs);
  SY.emit('live');
};
SY.stopLive=function(){ clearInterval(liveTimer); liveTimer=null; SY.emit('live'); };

/* Signing in on a device is the moment the live register must appear: pull it now,
   bring in any months kept online, and start the loop. Waiting for a timer is how a
   person concludes the app "did not sync". */
SY.onSession=async function(){
  if(!SY.configured()) return {ok:false, reason:'Cloud sync is not configured'};
  SY.restart();
  const pulled=await SY.sync({auto:true, quiet:true}).catch(e=>({ok:false, reason:e.message}));
  let vault=null;
  try{ vault=await SY.vaultMerge(); onVaultMonths(vault); }
  catch(e){ vault={ok:false, reason:e.message}; }
  return {ok:!!(pulled&&pulled.ok), sync:pulled, vault};
};
let vaultAnnounced=false;
function onVaultMonths(v){
  if(!v||!v.ok||!(v.added||v.updated)||vaultAnnounced) return;
  vaultAnnounced=true;
  try{ UI.toast((v.added+v.updated)+' month'+(v.added+v.updated===1?'':'s')+' restored from the online record',{type:'ok'}); }catch(e){}
  try{ if(window.LS&&LS.shell&&LS.shell.route) LS.shell.route({keepScroll:true}); }catch(e){}
}
SY.onSessionReady=onVaultMonths;

/* Called whenever the session changes (sign in, sign out, enter as visitor): the loop is
   rebuilt from the current configuration instead of the one at boot. */
SY.restart=function(){
  SY.stopLive();
  if(SY.configured()) SY.startLive();
};
/* Run something when the browser is not busy drawing. Falls back to a timer. */
function idle(fn,fallbackMs){
  try{
    if(typeof requestIdleCallback==='function'){ requestIdleCallback(()=>fn(),{timeout:fallbackMs||2000}); return; }
  }catch(e){}
  setTimeout(fn,fallbackMs||1200);
}
SY.start=function(){
  if(SY._started) return; SY._started=true;
  window.addEventListener('online',()=>{
    if(!SY.configured()) return;
    /* a fresh link deserves an immediate try — and is one of the things that starts a
       device back up after it had given up */
    setState({nextTryAt:null, failCount:0, gaveUp:false, netDown:false});
    SY.startLive(); SY.schedule(300);
  });
  window.addEventListener('offline',()=>{});
  /* Leaving the page — closed, backgrounded, or swiped away — is the last chance to
     send what was just typed. See SY.flush. */
  if(typeof window.addEventListener==='function'){
    window.addEventListener('pagehide',()=>{ try{ SY.flush(); }catch(e){} });
    window.addEventListener('beforeunload',()=>{ try{ SY.flush(); }catch(e){} });
  }
  /* a tab that becomes visible again catches up immediately */
  if(typeof document!=='undefined'&&document.addEventListener){
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible'&&SY.configured()){ setState({nextTryAt:null, failCount:0, gaveUp:false, netDown:navigator.onLine===false}); SY.sync({auto:true, quiet:true}).catch(()=>{}); }
      else if(document.visibilityState==='hidden'){ try{ SY.flush(); }catch(e){} }
    });
  }
  /* another tab of the same browser wrote to localStorage: take its copy */
  window.addEventListener('storage',ev=>{
    if(!ev||ev.key!==(S.STORAGE_KEY||'labSystems.v1')) return;
    try{ S.reloadFromStorage&&S.reloadFromStorage(); SY.emit('tab'); refreshScreen(); }catch(e){}
  });
  if(S.subscribe) S.subscribe(reason=>{
    if(applyingRemote) return;
    if(reason==='import'||reason==='reset') return;          /* those came from elsewhere */
    if(SY.configured()) SY.pushSoon();
  });
  /* The first exchange waits for the device to be idle. Pulling a few hundred kilobytes
     while the first screen is still being drawn is what a slow phone shows as a freeze;
     the register is already on the device, so nothing is late by a second. */
  if(SY.configured()) idle(()=>{
    if(!serverSessionReadyForPolling()) return;
    SY.startLive();
    SY.sync({auto:true, quiet:true}).then(()=>SY.vaultMerge().then(onVaultMonths)).catch(()=>{});
  },1200);
  /* A migration must never publish a whole stale register in the background.
     Sync follows the ordinary compare/conflict path, not an unconditional write. */
};
SY.emit=function(kind){ listeners.forEach(fn=>{ try{ fn(kind,state()); }catch(e){} }); };
SY.onChange=function(fn){ listeners.push(fn); return ()=>{ listeners=listeners.filter(x=>x!==fn); }; };
/* Offline is two facts, not one: what the browser says (navigator.onLine, which can be
   wrong on a phone that has a Wi-Fi icon and no internet) and what the last real request
   said. Either one being "no" is enough to show Offline. */
SY.offline=function(){
  if(typeof navigator!=='undefined'&&navigator.onLine===false) return true;
  return !!state().netDown;
};
/* The one badge every surface shows, from the same four words: Offline / Syncing /
   Synced / Failed (plus "N to sync" when work is queued and nothing is wrong). cause is
   plain words for a person; lastSyncedAt is the last real exchange with the shared copy. */
SY.badge=function(){
  if(!SY.configured()) return {tone:'local', label:'On this device', cause:null, retryIn:null, queued:0, lastSyncedAt:null};
  const st=state();
  const info=SY.pendingInfo();
  const base={cause:st.lastError||null, retryIn:info.retryIn||null, queued:info.count, lastSyncedAt:info.lastSyncedAt, gaveUp:!!st.gaveUp};
  if(SY.offline()) return Object.assign(base,{tone:'offline', label:'Offline', cause:base.cause||'This device has no connection right now. Everything you record is kept here and goes to the shared copy when the connection returns.'});
  if(st.running) return Object.assign(base,{tone:'syncing', label:'Syncing…'});
  if(st.asking) return Object.assign(base,{tone:'failed', label:'Needs your decision', cause:'Two devices changed the register. Answer the question on screen to finish this sync.'});
  if(st.lastError) return Object.assign(base,{tone:'failed', label:'Failed', retryIn:st.gaveUp?null:base.retryIn});
  if(info.count>0) return Object.assign(base,{tone:'pending', label:info.count+' to sync'});
  if(base.lastSyncedAt) return Object.assign(base,{tone:'synced', label:'Synced'});
  if(st.lastCheckAt) return Object.assign(base,{tone:'synced', label:'Synced · checked '+U.relTime(st.lastCheckAt)});
  return Object.assign(base,{tone:'pending', label:'Not synced yet'});
};
/* A manual retry starts the count again: a person pressing Retry is a fresh decision. */
SY.retryNow=function(opts){ setState({nextTryAt:null, failCount:0, gaveUp:false, netDown:false, lastError:null}); return SY.sync(Object.assign({auto:false, quiet:false}, opts||{})); };
SY.statusText=function(){
  const st=state();
  if(!SY.configured()) return 'Local only';
  if(st.running) return 'Syncing…';
  if(st.asking) return 'Waiting for your decision';
  if(st.lastError) return st.gaveUp?'Sync failed · Retry now':'Last sync failed';
  /* 'Synced <date>' was the phrase that started this: it read as "your data is from that
     day" when it only ever meant "this device last exchanged something then". */
  if(st.lastCheckAt) return 'Checked '+U.relTime(st.lastCheckAt);
  if(st.lastPushAt) return 'Sent '+U.relTime(st.lastPushAt);
  if(st.lastPullAt) return 'Received '+U.relTime(st.lastPullAt);
  return 'Connected · not yet checked';
};
/* One line for the header: what is true right now, not what happened last. */
SY.liveLabel=function(){
  if(!SY.configured()) return null;
  const st=state();
  const b=SY.badge();
  const toneOf={offline:'warn', syncing:'teal', failed:'rose', pending:'slate', synced:'teal', local:'slate'};
  if(b.tone==='offline') return {tone:'warn', text:'Offline — queued'};
  if(b.tone==='failed') return {tone:'rose', text:b.label};
  if(b.tone==='syncing') return {tone:'teal', text:'Syncing…'};
  if(b.tone==='pending') return {tone:'slate', text:b.label};
  if(liveTimer) return {tone:'teal', text:'Live · '+SY.statusText()};
  return {tone:'slate', text:SY.statusText()};
};
})();
