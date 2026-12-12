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
async function jsonRequest(path,options){
  const rootUrl=base();
  if(!rootUrl) throw new Error('Sign-in service is not configured.');
  const opts=Object.assign({cache:'no-store',credentials:'include',redirect:'error'},options||{});
  const timeoutMs=opts.timeoutMs;delete opts.timeoutMs;
  opts.headers=Object.assign({'apikey':String(shared.key||''),'Content-Type':'application/json'},opts.headers||{});
  let response;
  try{response=await timedFetch(rootUrl+path,opts,timeoutMs);}
  catch(_){throw new Error('Could not reach the sign-in service. Your local work is still on this device.');}
  let data=null;
  try{data=await response.json();}
  catch(error){
    if(error&&(error.name==='TimeoutError'||error.name==='AbortError'))
      throw new Error('Could not reach the sign-in service. Your local work is still on this device.');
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
  if(result.response.ok&&result.data&&result.data.ok&&result.data.user) return result.data;
  const code=result.data&&result.data.error;
  if(result.response.status===429||code==='try_later') throw new Error('Too many attempts. Wait a few minutes, then try again.');
  if((result.response.status===401||result.response.status===403)&&code!=='auth_service_unavailable')
    throw new Error('Username or password is incorrect.');
  if(result.response.status===503||code==='auth_service_unavailable'||code==='session_storage_unavailable'||code==='service_unavailable')
    throw new Error('The sign-in service is temporarily unavailable. Try again later; your local work is still on this device.');
  throw new Error('Sign-in could not be completed. Try again; your saved register was not changed.');
}
async function restore(){
  try{
    /* Startup must not hold the offline-first shell behind a long network wait. */
    const result=await jsonRequest('/session',{method:'GET',timeoutMs:3000});
    if(result.response.ok&&result.data&&result.data.ok&&result.data.user) return {ok:true,user:result.data.user,expires_at:result.data.expires_at||null};
    return {ok:false,code:result.data&&result.data.error||'signed_out',status:result.response.status};
  }catch(error){return {ok:false,code:'network',reason:error.message};}
}
async function signOut(){
  try{
    const result=await jsonRequest('/logout',{method:'POST',body:'{}'});
    return {ok:!!result.response.ok,status:result.response.status};
  }catch(_){return {ok:false,reason:'Server session revocation could not be confirmed.'};}
}
function rest(path,options){
  const route=String(path||'').replace(/^\/+/, '');
  if(!/^lab_registers(?:\?|$)/.test(route)||/[\\\r\n]/.test(route))
    return Promise.reject(new Error('The secure sync endpoint refused this request.'));
  const rootUrl=base();
  if(!rootUrl) return Promise.reject(new Error('Secure sync is not configured.'));
  options=options||{};
  const headers={'apikey':String(shared.key||''),'Content-Type':'application/json'};
  const extra=options.extra||{};
  /* The BFF accepts only the optimistic-lock header from callers. Supabase's REST
     `Prefer` header has no meaning on the server RPC route, and an arbitrary browser
     Authorization header must never become an alternate credential path. */
  const ifMatch=extra['If-Match']||extra['if-match'];
  if(ifMatch)headers['If-Match']=String(ifMatch);
  return timedFetch(rootUrl+'/rest/v1/'+route,{
    method:options.method||'GET',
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
