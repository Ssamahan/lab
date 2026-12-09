'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const commit=String(process.env.CF_BUILD_COMMIT_SHA||process.env.CF_PAGES_COMMIT_SHA||process.env.GITHUB_SHA||'').trim()
  ||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
if(!/^[a-f0-9]{40}$/i.test(commit)) throw new Error('Build commit must be a full 40-character Git SHA.');
const version={version:pkg.version,commit,builtAt:new Date().toISOString()};
const output=process.env.LAB_VERSION_FILE||path.join(root,'version.json');
fs.writeFileSync(output,JSON.stringify(version)+'\n',{encoding:'utf8',mode:0o644});
console.log(`Generated ${path.relative(root,output)} for ${version.version} at ${version.commit}`);
