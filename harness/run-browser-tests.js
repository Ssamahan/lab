'use strict';
const {spawn}=require('node:child_process');
const net=require('node:net');
const path=require('node:path');

const root=path.resolve(__dirname,'..');
const scripts=[
 'browser-population153.js',
 'browser-design165.js',
 'browser-private-results166.js',
 'browser-operational174.js',
 'browser-mobile-roster-training219.js',
 'browser-report-live175.js',
 'browser-reviewer-permissions186.js',
 'browser-visitor-snapshot188.js',
 'browser-retired-auth-routes.js',
 'browser-signed-out-privacy.js'
];
const host='127.0.0.1',port=8000;
let server=null;
function canConnect(){return new Promise(resolve=>{
 const socket=net.connect({host,port});
 socket.once('connect',()=>{socket.destroy();resolve(true);});
 socket.once('error',()=>resolve(false));
});}
async function waitForServer(){
 const deadline=Date.now()+10000;
 while(Date.now()<deadline){
  if(server.exitCode!==null)throw Error('Static test server exited before accepting connections');
  if(await canConnect())return;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw Error('Static test server did not listen on '+host+':'+port);
}
function runScript(script){return new Promise((resolve,reject)=>{
 const env={...process.env,AWS_EXECUTION_ENV:'AWS_Lambda_nodejs22.x'};
 const child=spawn(process.execPath,[path.join(__dirname,script)],{cwd:root,env,stdio:'inherit'});
 child.once('error',reject);
 child.once('exit',(code,signal)=>{
  if(code===0)return resolve();
  reject(Error(script+' failed'+(signal?' with signal '+signal:' with exit code '+code)));
 });
});}
function stopServer(){
 if(!server||server.exitCode!==null)return Promise.resolve();
 return new Promise(resolve=>{
  server.once('exit',resolve);
  server.kill('SIGTERM');
  setTimeout(()=>{if(server&&server.exitCode===null)server.kill('SIGKILL');},2000).unref();
 });
}
(async()=>{
 server=spawn(process.env.PYTHON||'python3',[
  '-m','http.server',String(port),'--bind',host,'--directory',root
 ],{cwd:root,stdio:'ignore'});
 try{
  await waitForServer();
  for(const script of scripts)await runScript(script);
 }finally{
  await stopServer();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
