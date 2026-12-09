'use strict';
const fs=require('node:fs');

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const expectedSha=String(process.env.GITHUB_SHA||'').toLowerCase();
const repo=process.env.GITHUB_REPOSITORY||'Ssamahan/lab';
const token=process.env.GITHUB_TOKEN||'';
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const origin='https://lab.smhnklvn.workers.dev';
const deadline=Date.now()+5*60*1000;
let attempt=0,last=null,lastWorkerBuild=null,lastWrangler=null;

function headersOf(res){
 return {
  cfCacheStatus:res.headers.get('cf-cache-status')||'(absent)',
  age:res.headers.get('age')||'(absent)',
  etag:res.headers.get('etag')||'(absent)',
  cacheControl:res.headers.get('cache-control')||'(absent)'
 };
}
async function getWorkerCheck(){
 if(!token||!expectedSha) return null;
 try{
  const res=await fetch(`https://api.github.com/repos/${repo}/commits/${expectedSha}/check-runs?per_page=100`,{
   headers:{authorization:`Bearer ${token}`,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},
   signal:AbortSignal.timeout(10000)
  });
  if(!res.ok) return {error:`GitHub check API ${res.status}`};
  const data=await res.json();
  const check=(data.check_runs||[]).find(item=>item.name==='Workers Builds: lab');
  return check?{name:check.name,status:check.status,conclusion:check.conclusion,headSha:check.head_sha,summary:check.output&&check.output.summary||'',detailsUrl:check.details_url}:null;
 }catch(e){return {error:String(e.message||e)}}
}
function readWrangler(){
 for(const file of ['wrangler.jsonc','wrangler.json','wrangler.toml']){
  if(!fs.existsSync(file)) continue;
  const text=fs.readFileSync(file,'utf8');
  const name=(text.match(/(?:"name"\s*:\s*"([^"]+)"|^\s*name\s*=\s*"([^"]+)")/m)||[]).slice(1).find(Boolean)||'(not parsed)';
  const assets=(text.match(/(?:"directory"\s*:\s*"([^"]+)"|^\s*directory\s*=\s*"([^"]+)")/m)||[]).slice(1).find(Boolean)||'(not declared)';
  return {file,name,assets};
 }
 return null;
}
function appendSummary(text){
 if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+'\n');
}
(async()=>{
 if(!/^[a-f0-9]{40}$/.test(expectedSha)) throw new Error('GITHUB_SHA must be a full commit SHA.');
 lastWrangler=readWrangler();lastWorkerBuild=await getWorkerCheck();
 console.log(`Probe target: ${origin}/version.json; expected version=${version}, commit=${expectedSha}`);
 console.log('Production Worker check:',JSON.stringify(lastWorkerBuild));
 console.log('Root Wrangler config:',JSON.stringify(lastWrangler));

 while(Date.now()<deadline){
  attempt++;
  const cb=Date.now();
  try{
   const res=await fetch(`${origin}/version.json?cb=${cb}`,{
    cache:'no-store',headers:{'cache-control':'no-cache','pragma':'no-cache'},signal:AbortSignal.timeout(12000)
   });
   const headers=headersOf(res);
   let body=null;
   try{body=await res.json()}catch(_){body=null}
   last={status:res.status,headers,body};
   console.log(`poll ${attempt} HTTP ${res.status} cf-cache-status=${headers.cfCacheStatus} age=${headers.age} etag=${headers.etag} cache-control=${headers.cacheControl} body=${JSON.stringify(body)}`);
   if(res.ok&&body&&body.version===version&&String(body.commit||'').toLowerCase()===expectedSha&&Number.isFinite(Date.parse(body.builtAt))){
    const report={attempt,expected:{version,commit:expectedSha},actual:body,headers,workerBuild:lastWorkerBuild,rootWrangler:lastWrangler};
    console.log('PASS production version matches:',JSON.stringify(report));
    const annotation=`Production Worker returned ${body.version} / ${body.commit} at ${body.builtAt}; HTTP ${res.status}; cf-cache-status=${headers.cfCacheStatus}; age=${headers.age}; etag=${headers.etag}; Cache-Control=${headers.cacheControl}; poll=${attempt}`;
    console.log(`::notice title=Workers production response headers::${annotation.replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A')}`);
    appendSummary(`## Cloudflare Workers production version\n\n- Result: **PASS** on poll ${attempt}\n- Expected: \`${version}\` / \`${expectedSha}\`\n- Received: \`${body.version}\` / \`${body.commit}\`\n- Built at: \`${body.builtAt}\`\n- Response: HTTP ${res.status}; cf-cache-status \`${headers.cfCacheStatus}\`; age \`${headers.age}\`; etag \`${headers.etag}\`; Cache-Control \`${headers.cacheControl}\`\n- Workers Builds main check: \`${lastWorkerBuild&&lastWorkerBuild.conclusion||'not available'}\`\n`);
    return;
   }
  }catch(e){
   last={error:String(e.message||e)};
   console.log(`poll ${attempt} request error: ${last.error}`);
  }
  if(attempt%2===0) lastWorkerBuild=await getWorkerCheck();
  const remaining=deadline-Date.now();if(remaining>0) await wait(Math.min(15000,remaining));
 }
 lastWorkerBuild=await getWorkerCheck();
 const workerConclusion=lastWorkerBuild&&lastWorkerBuild.conclusion;
 const checks=workerConclusion==='failure'||workerConclusion==='cancelled'
  ?'b) the main Workers Builds check failed'
  :workerConclusion==='success'
   ?'b) the main Workers Builds check succeeded; the version endpoint did not match'
   :'b) the main Workers Builds check was unavailable or did not complete';
 const cacheStatus=last&&last.headers&&last.headers.cfCacheStatus||'(no response header)';
 const age=last&&last.headers&&last.headers.age||'(no response header)';
 const classification=`a) main-branch deployment identity is ${lastWorkerBuild?'Workers Builds: lab for '+lastWorkerBuild.headSha:'not confirmed'}; root Wrangler config is ${lastWrangler?`${lastWrangler.file} (name=${lastWrangler.name}, assets=${lastWrangler.assets})`:'not present in repository'}; ${checks}; c) this Node HTTP probe bypasses the browser service worker; d) last cf-cache-status=${cacheStatus}, age=${age} (inspect CDN only if the response was cached).`;
 const report={expected:{version,commit:expectedSha},last,workerBuild:lastWorkerBuild,rootWrangler:lastWrangler,classification};
 console.error('FAIL: production version did not match within five minutes:',JSON.stringify(report));
 appendSummary(`## Cloudflare Workers production version\n\n- Result: **FAIL after five minutes**\n- Expected: \`${version}\` / \`${expectedSha}\`\n- Last response: \`${JSON.stringify(last)}\`\n- Workers check: \`${JSON.stringify(lastWorkerBuild)}\`\n- Root Wrangler config: \`${JSON.stringify(lastWrangler)}\`\n- Triage: ${classification}\n`);
 process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
