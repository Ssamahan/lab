'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..');
const VERSION=require(path.join(ROOT,'package.json')).version;
const source=fs.readFileSync(path.join(ROOT,'assets/js/core/github-pages-redirect.js'),'utf8');
function redirects(url,isOnline=true){
 const destinations=[];
 vm.runInNewContext(source,{
  URL,
  window:{location:{href:url,replace(destination){destinations.push(destination);}}},
  navigator:{onLine:isOnline}
 });
 return destinations;
}
assert.deepEqual(redirects('https://ssamahan.github.io/lab/#/samples'),[
 'https://lab.smhnklvn.workers.dev/#/samples'
],'the GitHub Pages app root redirects to the Worker and keeps its hash');
assert.deepEqual(redirects('https://ssamahan.github.io/lab/?diag=1#/samples?tab=queue'),[
 'https://lab.smhnklvn.workers.dev/?diag=1#/samples?tab=queue'
],'app query and nested hash are preserved');
assert.deepEqual(redirects('https://ssamahan.github.io/lab/?local-export=1&diag=1#/samples'),[
 'https://ssamahan.github.io/lab/reset.html?diag=1#/samples'
],'the explicit export escape stays on the GitHub Pages origin and retains the hash');
assert.deepEqual(redirects('https://ssamahan.github.io/lab/reset.html'),[],
 'the standalone on-origin register export page is never redirected');
assert.deepEqual(redirects('https://lab.smhnklvn.workers.dev/#/samples'),[],
 'the Worker-hosted app is not redirected');
assert.deepEqual(redirects('https://ssamahan.github.io/lab/other.html'),[],
 'other GitHub Pages utilities are not redirected');
assert.deepEqual(redirects('https://ssamahan.github.io/lab/#/samples',false),[],
 'offline GitHub Pages visits keep the local-first app available');
const index=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
assert(index.indexOf('assets/js/core/github-pages-redirect.js')<index.indexOf('assets/js/core/css-late.js'),
 'the redirect runs before the console boot scripts');
const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
assert(sw.includes(`'./assets/js/core/github-pages-redirect.js?v=${VERSION}'`),
 'the offline shell caches the redirect decision script');
const reset=fs.readFileSync(path.join(ROOT,'reset.html'),'utf8');
assert(reset.includes('id="backup"')&&reset.includes('localStorage.getItem'),
 'reset.html continues to offer same-origin local register export');
console.log('github-pages-redirect: same-site redirect, hash/query preservation, offline fallback and local export escape passed');
