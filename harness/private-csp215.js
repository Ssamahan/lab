'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const source=fs.readFileSync(path.join(root,'assets/js/core/private-names.js'),'utf8');
const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i);
assert(policy,'CSP must exist');
const directive=policy[1].split(';').map(x=>x.trim()).find(x=>x.startsWith('connect-src '));
const origins=directive.split(/\s+/).slice(1),project=source.match(/const URL='(https:\/\/[^']+)'/);
assert(project,'private API project must be configured');
assert(!origins.includes(project[1]),'deferred private-name project must not be reachable from the BFF browser build');
assert(/name="lab-auth-provider" content="supabase-bff"/.test(html),'the main app uses the server-backed provider');
assert(!origins.includes('*')&&!origins.includes('https:'),'do not allow arbitrary remote servers');
assert(!origins.includes('https://lkjwztvhmzhasclmlocx.supabase.co'),
  'register data cannot be fetched directly from the browser; it must use the authenticated BFF');
assert(origins.includes('https://lab.smhnklvn.workers.dev'),'the same-origin auth and register BFF remains reachable');
console.log('private-csp215: private-name Auth and direct register origins are blocked; only the same-origin BFF is allowed for register access');
