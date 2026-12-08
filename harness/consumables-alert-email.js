'use strict';
const assert=require('node:assert/strict'),{renderConsumablesAlert}=require('../scripts/email/consumables-alert.cjs');
const result=renderConsumablesAlert({items:[{name:'Blood culture bottles <test>',detail:'Two batches require expiry review & action.'},{name:'Transport medium',detail:'Below threshold'}],generatedAt:'20 October 2026 · Kigali'});
assert.match(result.subject,/2 items need review/);assert.match(result.html,/Blood culture bottles &lt;test&gt;/);assert.match(result.html,/review &amp; action/);assert(!result.html.includes('<test>'));assert(!/valid 5 minutes|your otp code/i.test(result.html));assert.match(result.text,/Below threshold/);assert.throws(()=>renderConsumablesAlert({items:[],generatedAt:'today'}));assert.throws(()=>renderConsumablesAlert({items:[{name:'x',detail:'y'}],generatedAt:''}));
console.log('consumables-alert-email: safe rendering, full alert detail, text fallback and invalid input passed');
