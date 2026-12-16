'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const REMOTE_AT='2026-12-16T08:00:00.000Z';
(async()=>{
 let fetches=[],writes=0;
 const {w,dom}=await boot('#/dash',{authProvider:'supabase-bff',seed(window){
  window.localStorage.setItem('labSystems.session.v2',JSON.stringify({userId:'server-viewer',started:Date.now(),last:Date.now(),
   expires:Date.now()+3600000,persist:true,method:'supabase-bff'}));
  window.fetch=async(url,opts)=>{
   opts=opts||{};const path=String(url),method=opts.method||'GET';
   fetches.push({path,method});
   if(path.includes('/api/lab-auth/session')){
    const result={ok:true,user:{username:'viewer',name:'Startup viewer',role:'Viewer'},expires_at:new Date(Date.now()+3600000).toISOString()};
    return {ok:true,status:200,json:async()=>result,text:async()=>JSON.stringify(result)};
   }
   if(path.includes('/rest/v1/lab_report_months')){
    return {ok:true,status:200,json:async()=>[],text:async()=>'[]'};
   }
   if(path.includes('/rest/v1/lab_registers')){
    if(method==='POST'){writes++;return {ok:true,status:201,json:async()=>[],text:async()=>'[]'};}
    const match=/select=([^&]+)/.exec(path),cols=match?decodeURIComponent(match[1]):'';
    const row={id:'ruli-dh',revision:8,updated_at:REMOTE_AT,client_id:'other-device',updated_by:'another device'};
    if(cols.includes('data')){
     row.data=JSON.parse(JSON.stringify(window.LS_SEED));
     row.data.samples=(row.data.samples||[]).concat([{id:'startup-open-fetch',sampleId:'BC261216777',patientName:'Confidential',
      test:'Blood Culture',healthFacility:'Ruli DH',collectionDate:'2026-12-15',status:'Pending'}]);
    }
    const rows=[row],text=JSON.stringify(rows);
    return {ok:true,status:200,json:async()=>rows,text:async()=>text,clone(){return {text:async()=>text};}};
   }
   return {ok:false,status:404,json:async()=>({ok:false,error:'not_found'}),text:async()=>'{}'};
  };
 }});
 try{
  const SY=w.LS.sync,S=w.LS.store;
  const deadline=Date.now()+6000;
  while(Date.now()<deadline&&!(S.db().samples||[]).some(x=>x.id==='startup-open-fetch'))await wait(50);
  SY.stopLive();
  assert(fetches.some(x=>x.path.includes('/api/lab-auth/session')),'the saved server session is restored on open');
  assert(fetches.some(x=>x.method==='GET'&&x.path.includes('/rest/v1/lab_registers')),'opening a restored authenticated app reads the shared register');
  assert(fetches.some(x=>x.method==='GET'&&x.path.includes('select=')&&decodeURIComponent(x.path).includes('data')),
   'it fetches the register document, not only the revision');
  assert((S.db().samples||[]).some(x=>x.id==='startup-open-fetch'),'the shared record is in the app as it opens');
  assert(SY.state().lastPullAt,'the startup pull is recorded');
  assert.equal(writes,0,'startup retrieval does not publish over the shared register');
  console.log('startup-sync-open: restored authenticated app startup retrieves and applies the shared register');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
