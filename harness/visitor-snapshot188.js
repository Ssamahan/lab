'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'visitor-view.html'),'utf8');
const source=fs.readFileSync(path.join(root,'assets/js/core/visitor-view.js'),'utf8');
assert.match(html,/<meta http-equiv="refresh" content="0;url=\.\/#\/signin">/i,
  'the retired snapshot document redirects to the sign-in route without running code');
assert.match(html,/<meta http-equiv="Content-Security-Policy" content="default-src 'none'/i,
  'the retired page blocks network, scripts, forms and embedded objects');
assert.match(html,/Sign-in required/i,'the document explains that authenticated access is required');
assert.doesNotMatch(html,/LS_SHARED|supabase\.co|lab_read_public_snapshot|<script\b/i,
  'the static retired page contains no data source, remote endpoint or script');

const redirects=[];
vm.runInNewContext(source,{location:{pathname:'/visitor-view.html',replace:target=>redirects.push(target)}});
assert.deepEqual(redirects,['./#/signin'],'a legacy script load redirects to the sign-in surface');
const otherPath=[];
vm.runInNewContext(source,{location:{pathname:'/index.html',replace:target=>otherPath.push(target)}});
assert.equal(otherPath.length,0,'the legacy guard does not redirect unrelated app routes');
console.log('visitor-snapshot188: retired standalone visitor page performs no data fetch and redirects to staff sign-in');
