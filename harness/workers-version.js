'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),tmp=path.join(os.tmpdir(),`lab-version-${process.pid}.json`),sha='a'.repeat(40);
try{
 const result=spawnSync(process.execPath,[path.join(root,'scripts/build-version.cjs')],{cwd:root,encoding:'utf8',env:{...process.env,CF_BUILD_COMMIT_SHA:sha,LAB_VERSION_FILE:tmp}});
 if(result.status!==0) throw new Error(result.stderr||'version build script failed');
 const version=JSON.parse(fs.readFileSync(tmp,'utf8')),pkg=require(path.join(root,'package.json'));
 assert.deepEqual(Object.keys(version).sort(),['builtAt','commit','version']);
 assert.equal(version.version,pkg.version);assert.equal(version.commit,sha);assert(Number.isFinite(Date.parse(version.builtAt)));
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),shell=fs.readFileSync(path.join(root,'assets/js/core/shell.js'),'utf8');
 assert(html.includes(`Lab Systems v${version.version}`));assert(shell.includes(`const APP_VERSION='${version.version}'`));
 const headers=fs.readFileSync(path.join(root,'_headers'),'utf8');
 for(const file of ['/','/index.html','/version.json']) assert.match(headers,new RegExp(`${file.replace('/','\\/')}[\\s\\S]*?Cache-Control: no-cache, no-store, must-revalidate`));
 console.log('workers-version: build metadata, shell/footer version and uncached route headers pass');
}finally{try{fs.unlinkSync(tmp)}catch(_){}}
