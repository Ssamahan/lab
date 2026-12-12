'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'.worker-assets');
const files=[
  '_headers','.nojekyll','index.html','check.html','email-login.html','invite.html',
  'reset.html','staff-access.html','staff-catalog.html','staff-password-reset.html',
  'sysadmin-preview.html','visitor-view.html','manifest.json','sw.js'
];
function copyFile(relative){
  const source=path.join(root,relative);
  if(!fs.existsSync(source)||!fs.statSync(source).isFile())return;
  const target=path.join(out,relative);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(source,target);
}
function copyDir(relative){
  const source=path.join(root,relative);
  if(!fs.existsSync(source)||!fs.statSync(source).isDirectory())return;
  fs.cpSync(source,path.join(out,relative),{recursive:true,filter:src=>{
    const name=path.basename(src);
    return name!=='.DS_Store'&&name!=='Thumbs.db'&&name!=='node_modules';
  }});
}
fs.rmSync(out,{recursive:true,force:true});
fs.mkdirSync(out,{recursive:true});
files.forEach(copyFile);
['assets','docs','login','preview'].forEach(copyDir);
copyFile('supabase/schema.sql');
copyFile('version.json');
console.log(`Prepared Worker static assets in ${path.relative(root,out)}.`);
