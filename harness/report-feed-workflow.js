'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/monthly-reports.yml'),'utf8');
const runner=fs.readFileSync(path.join(__dirname,'../scripts/report-feed-runner.cjs'),'utf8');
const handler=fs.readFileSync(path.join(__dirname,'../supabase/functions/lab-auth/handler.mjs'),'utf8');
const ui=fs.readFileSync(path.join(__dirname,'../assets/js/modules/report.js'),'utf8');
assert.match(workflow,/workflow_dispatch:/,'the workbook workflow remains manually invokable');
assert.doesNotMatch(workflow,/^\s*schedule\s*:/m,'the dormant cron is not enabled');
assert.match(workflow,/default:\s*true/,'manual workflow dispatch defaults to dry-run');
assert.match(workflow,/REPORT_WORKBOOK_SOURCE_APPROVED:\s*\$\{\{\s*vars\.REPORT_WORKBOOK_SOURCE_APPROVED\s*\}\}/,
 'the runner receives only an explicit repository source-approval variable');
assert.match(runner,/env\.REPORT_WORKBOOK_SOURCE_APPROVED!=='true'/,'candidate staging fails closed until source approval is explicit');
assert.match(handler,/reportWorkbookSourceApproved\s*=\s*String\(env\.REPORT_WORKBOOK_SOURCE_APPROVED\s*\|\|\s*''\)\s*===\s*'true'/,
 'the Edge Function enforces the independent source-approval gate');
assert.match(ui,/manual-only/,'Admin review UI says there is no automatic cron');
assert.match(ui,/sourceHash,monthKeys:\[key\]/,'Admin decisions are bound to the candidate hash shown in the queue');
console.log('report-feed-workflow: dormant cron remains disabled; manual dry-run, source approval gates and hash-bound Admin review are enforced');
