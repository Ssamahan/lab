'use strict';

const ENDPOINT='https://lkjwztvhmzhasclmlocx.supabase.co/functions/v1/lab-auth/report-feed-stage';
const API_KEY='sb_publishable_6OQVktnGsJo_RPpZfGtITQ_pt3NCdgJ';

function makeFeedTransport({fetch,secret,endpoint=ENDPOINT,apiKey=API_KEY}){
  let url;
  try{url=new URL(endpoint);}catch(_){throw Error('Monthly report feed endpoint is invalid');}
  if(url.protocol!=='https:'||url.hostname!=='lkjwztvhmzhasclmlocx.supabase.co'||
      url.pathname!=='/functions/v1/lab-auth/report-feed-stage'||url.search||url.hash||url.username||url.password)
    throw Error('Monthly report feed endpoint must be the fixed app Edge Function');
  if(typeof fetch!=='function'||typeof secret!=='string'||secret.length<32||typeof apiKey!=='string'||!apiKey)
    throw Error('Monthly report feed credentials are not configured');

  const call=async(method,body)=>{
    const headers={apikey:apiKey,Authorization:'Bearer '+apiKey,'x-report-feed-secret':secret};
    const options={method,headers,signal:AbortSignal.timeout(30000),redirect:'error',cache:'no-store'};
    if(body!==undefined){headers['Content-Type']='application/json';options.body=JSON.stringify(body);}
    const response=await fetch(url.href,options);
    if(!response||!response.ok)throw Error('Monthly report feed service returned HTTP '+(response&&response.status||0));
    let result;
    try{result=await response.json();}catch(_){throw Error('Monthly report feed service returned an invalid response');}
    if(!result||typeof result!=='object'||Array.isArray(result))throw Error('Monthly report feed service returned an invalid response');
    return result;
  };

  return {
    existingMonths:async()=>{
      const result=await call('GET');
      if(!Array.isArray(result.existingMonths)||!result.existingMonths.every(key=>typeof key==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(key)))
        throw Error('Monthly report feed returned an invalid month list');
      return result.existingMonths;
    },
    stage:candidate=>call('POST',candidate)
  };
}

module.exports={makeFeedTransport,ENDPOINT,API_KEY};
