/* Same-origin BFF client. The browser receives only a HttpOnly opaque session cookie;
   Supabase email/access/refresh credentials stay on the server. */
(function(root){
'use strict';
const shared=window.LS_SHARED||{};
function base(){
  const configured=String(shared.authEndpoint||'').trim();
  if(!configured) return '/api/lab-auth';
  try{
    const url=new URL(configured,location.href);
    if(url.protocol!=='https:'&&url.hostname!=='localhost') return null;
    return url.origin===location.origin?'/api/lab-auth':url.origin+url.pathname.replace(/\/$/,'');
  }catch(_){ return null; }
}
function timedFetch(url,options,timeoutMs){
  const controller=typeof AbortController==='function'?new AbortController():null;
  const limit=Number.isFinite(Number(timeoutMs))&&Number(timeoutMs)>0?Number(timeoutMs):10000;
  const timedOut=()=>Object.assign(new Error('The sign-in service did not answer before the request timed out.'),{name:'TimeoutError'});
  let rejectTimeout;
  const timeoutPromise=new Promise((_,reject)=>{rejectTimeout=reject;});
  const timer=setTimeout(()=>{if(controller)controller.abort();rejectTimeout(timedOut());},limit);
  const stop=()=>clearTimeout(timer);
  const opts=Object.assign({},options||{});
  if(controller) opts.signal=controller.signal;
  return Promise.race([fetch(url,opts),timeoutPromise]).then(response=>{
    const guard=read=>()=>{
      if(controller&&controller.signal.aborted){stop();return Promise.reject(timedOut());}
      return Promise.race([read(),timeoutPromise]).finally(stop);
    };
    try{
      response.json=guard(response.json.bind(response));
      response.text=guard(response.text.bind(response));
    }catch(_){}
    return response;
  },error=>{
    stop();
    if(controller&&controller.signal.aborted)throw timedOut();
    throw error;
  });
}
function signInError(message,retryable,code){
  const error=new Error(message);
  error.retryable=!!retryable;
  if(code) error.code=code;
  return error;
}
function retryBackoff(){return new Promise(resolve=>setTimeout(resolve,250));}
async function readSession(timeoutMs){
  for(let attempt=0;attempt<2;attempt++){
    let result;
    try{result=await jsonRequest('/session',{method:'GET',timeoutMs});}
    catch(error){
      if(attempt===0){await retryBackoff();continue;}
      return {ok:false,code:'network',status:0,reason:(error&&error.message)||'network',retryable:true};
    }
    const status=Number(result.response.status)||0;
    const code=result.data&&result.data.error;
    if(result.response.ok&&result.data&&result.data.ok&&result.data.user)
      return {ok:true,user:result.data.user,expires_at:result.data.expires_at||null,status};
    if(status===401&&(code==='signed_out'||code==='access_revoked'))
      return {ok:false,code,status,signedOut:true,retryable:false};
    if(attempt===0){await retryBackoff();continue;}
    return {ok:false,code:code||`http_${status||'unknown'}`,status,signedOut:false,retryable:true};
  }
  return {ok:false,code:'session_unavailable',status:0,signedOut:false,retryable:true};
}
async function jsonRequest(path,options){
  const rootUrl=base();
  if(!rootUrl) throw signInError('Sign-in service is not configured. Support code: CONFIG.',false,'not_configured');
  const opts=Object.assign({cache:'no-store',credentials:'include',redirect:'error'},options||{});
  const timeoutMs=opts.timeoutMs;delete opts.timeoutMs;
  opts.headers=Object.assign({'apikey':String(shared.key||''),'Content-Type':'application/json'},opts.headers||{});
  let response;
  try{response=await timedFetch(rootUrl+path,opts,timeoutMs);}
  catch(_){throw signInError('Sign-in service is not reachable. Check your connection and try again. Support code: NETWORK.',true,'network');}
  let data=null;
  try{data=await response.json();}
  catch(error){
    if(error&&(error.name==='TimeoutError'||error.name==='AbortError'))
      throw signInError('Sign-in service is not reachable. Check your connection and try again. Support code: NETWORK.',true,'network');
    data=null;
  }
  return {response,data};
}
async function signIn(credentials){
  credentials=credentials||{};
  const result=await jsonRequest('/login',{method:'POST',body:JSON.stringify({
    username:String(credentials.username||''),
    password:String(credentials.password||''),
    remember:!!credentials.remember
  })});
  if(!result.response.ok||!result.data||!result.data.ok||!result.data.user){
    const code=result.data&&result.data.error;
    const status=Number(result.response.status)||0;
    if(status===401) throw signInError('Username or password is incorrect. Support code: AUTH-401.',false,'invalid_credentials');
    if(status===429||code==='try_later') throw signInError('Too many attempts. Wait a few minutes, then try again. Support code: RATE-429.',false,'try_later');
    if(status===404) throw signInError('Sign-in service is not reachable (route error). Support code: ROUTE-404.',true,'route_404');
    if(status>=500||code==='auth_service_unavailable'||code==='session_storage_unavailable'||code==='service_unavailable')
      throw signInError(`Sign-in service is not reachable (route error). Support code: SERVICE-${status||'UNKNOWN'}.`,true,code||'service_unavailable');
    if(status===403) throw signInError('Sign-in request is not authorized. Contact support. Support code: AUTH-403.',false,'not_authorized');
    const retryable=status>=500;
    throw signInError(`Sign-in request could not be completed. Support code: AUTH-${status||'UNKNOWN'}.`,retryable,code||`http_${status}`);
  }
  const session=await readSession();
  if(session.ok){
    const loginUsername=String(result.data.user.username||'').trim().toLowerCase();
    const sessionUsername=String(session.user.username||'').trim().toLowerCase();
    if(!loginUsername||sessionUsername!==loginUsername)
      throw signInError('The confirmed session does not match the account you signed in as. Support code: SESSION-MISMATCH.',false,'session_mismatch');
    return session;
  }
  if(session.signedOut){
    const revoked=session.code==='access_revoked';
    throw signInError(revoked
      ?'The server rejected this session. Sign in again. Support code: SESSION-REVOKED.'
      :'Session cookie was not accepted. Sign in again. Support code: SESSION-401.',false,
      revoked?'session_revoked':'session_cookie_not_accepted');
  }
  throw signInError(`Could not confirm the sign-in session. Please retry. Support code: SESSION-${session.status||'NETWORK'}.`,true,'session_unavailable');
}
async function restore(){
  /* A transient response is retried once; only the two explicit 401 session codes
     are authoritative sign-out signals. */
  const result=await readSession(3000);
  if(result.ok) return {ok:true,user:result.user,expires_at:result.expires_at};
  return {ok:false,code:result.code,status:result.status,signedOut:!!result.signedOut,
    retryable:!!result.retryable,reason:result.signedOut
      ?(result.code==='access_revoked'?'The server revoked this session.':'Session cookie was not accepted.')
      :'The session could not be verified; it has not been cleared.'};
}
async function signOut(){
  try{
    const result=await jsonRequest('/logout',{method:'POST',body:'{}'});
    return {ok:!!result.response.ok,status:result.response.status};
  }catch(_){return {ok:false,reason:'Server session revocation could not be confirmed.'};}
}
function rest(path,options){
  const route=String(path||'').replace(/^\/+/, '');
  options=options||{};
  const method=String(options.method||'GET').toUpperCase();
  const reportQuery='lab_report_months?select=ym,data,updated_at,updated_by&order=ym.asc&limit=100';
  const isRegister=/^lab_registers(?:\?|$)/.test(route);
  const isReportRead=route===reportQuery&&method==='GET'&&options.body===undefined;
  const isReportImportRead=route==='lab_report_imports'&&method==='GET'&&options.body===undefined;
  const isReportImportReview=route==='lab_report_imports'&&method==='POST'&&typeof options.body==='string'&&options.body.length<=12000;
  if((!isRegister&&!isReportRead&&!isReportImportRead&&!isReportImportReview)||/[\\\r\n]/.test(route))
    return Promise.reject(new Error('The secure sync endpoint refused this request.'));
  const rootUrl=base();
  if(!rootUrl) return Promise.reject(new Error('Secure sync is not configured.'));
  const headers={'apikey':String(shared.key||''),'Content-Type':'application/json'};
  const extra=options.extra||{};
  /* The BFF accepts only the optimistic-lock header from callers. Supabase's REST
     `Prefer` header has no meaning on the server RPC route, and an arbitrary browser
     Authorization header must never become an alternate credential path. */
  const ifMatch=extra['If-Match']||extra['if-match'];
  if(ifMatch)headers['If-Match']=String(ifMatch);
  return timedFetch(rootUrl+'/rest/v1/'+route,{
    method,
    headers,
    body:options.body,
    cache:'no-store',
    credentials:'include',
    redirect:'error',
    keepalive:!!options.keepalive
  });
}
root.LSBff={signIn,restore,signOut,rest,base};
})(window);
