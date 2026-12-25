const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const html=fs.readFileSync(path.resolve(__dirname,'../check.html'),'utf8');
function checkLayoutAndBuild(){
 const dom=new JSDOM(html),d=dom.window.document;
 const panels=d.querySelector('#connectionBlocks');
 assert(panels,'the three connection-check cards share one responsive grid');
 assert.deepEqual(Array.from(panels.children).map(card=>card.querySelector('h2')?.textContent.trim()),
  ['What this connection does','Verdict','This device'],'the three cards stay in the intended order');
 const css=d.querySelector('style')?.textContent||'';
 assert.match(css,/\.columns\{display:grid;grid-template-columns:minmax\(0,1fr\)/,'small screens use one stacked column');
 assert.match(css,/@media\(min-width:900px\)\{\.columns\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\}/,
  'desktop widths place all three cards on one row');
 const shell=fs.readFileSync(path.resolve(__dirname,'../assets/js/core/shell.js'),'utf8');
 const appVersion=(shell.match(/const APP_VERSION='(\d+\.\d+\.\d+)'/)||[])[1];
 const checkVersion=(html.match(/var VERSION = 'v(\d+\.\d+\.\d+)'/)||[])[1];
 assert.equal(checkVersion,appVersion,'connection-check probes follow the current app build');
 dom.window.close();
}
async function run(registerOK,privateOK,registerFailure=503,privateFailure=503){
 const calls=[]; const dom=new JSDOM(html,{url:'https://example.test/lab/check.html',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
  w.fetch=async(url,opts)=>{calls.push({url:String(url),opts});const reg=String(url).includes('/lab_registers?'), priv=String(url).includes('/auth/v1/settings');const status=reg&&!registerOK?registerFailure:priv&&!privateOK?privateFailure:200;return {ok:status===200,status,text:async()=>priv?'PRIVATE_RESPONSE_SHOULD_NOT_APPEAR':'v6.9.120'};};
 }});
 await new Promise(r=>setTimeout(r,100));return {w:dom.window,calls,report:dom.window.__lsReport};
}
(async()=>{
 checkLayoutAndBuild();
 for(const [reg,priv] of [[true,true],[false,true],[true,false]]){
  const x=await run(reg,priv), {w,calls,report}=x;
  if(!report)throw Error('no report');
  if(!report.includes((reg?'ok  ':'FAIL')+'  The shared register (Supabase)'))throw Error('wrong register result');
  if(!report.includes((priv?'ok  ':'FAIL')+'  Private names authentication (Supabase)'))throw Error('wrong private result');
  if(report.includes('PRIVATE_RESPONSE_SHOULD_NOT_APPEAR'))throw Error('response body leaked');
  if(calls.some(c=>c.opts.method && c.opts.method!=='GET'))throw Error('not read-only');
  if(reg&&priv&&!w.document.querySelector('#verdict').textContent.includes('does not test sign-in'))throw Error('misleading verdict');
  w.close();console.log('passed register='+reg+' private='+priv);
 }
 const denied=await run(false,true,401);
 const verdict=denied.w.document.getElementById('verdict').textContent;
 if(!verdict.includes('authorization response, not a connectivity timeout'))throw Error('401 was not distinguished from a network timeout');
 if(!verdict.includes('shared register (Supabase)'))throw Error('401 verdict omitted the rejected service');
 denied.w.close();
 console.log('passed shared-register 401 guidance and responsive three-card layout');
})().catch(e=>{console.error(e);process.exit(1)});
