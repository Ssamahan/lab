'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../supabase/email-templates/invite.html'),'utf8');
assert.equal((html.match(/\{\{\s*\.ConfirmationURL\s*\}\}/g)||[]).length,1);
assert.match(html,/href="\{\{ \.ConfirmationURL \}\}"/);assert.match(html,/Keep this link private/);assert(!/OTP|valid 5 minutes/i.test(html));assert(!/<script\b/i.test(html));
console.log('invitation-email-template: single Supabase confirmation URL, privacy guidance and no OTP claim');
