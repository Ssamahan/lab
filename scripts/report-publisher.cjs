'use strict';
const {createHash}=require('node:crypto');
const {gunzipSync,gzipSync}=require('node:zlib');
const {mergeSnapshots,validSnapshot}=require('./report-source-merge.cjs');
const hash=b=>createHash('sha256').update(b).digest('hex');

async function publishOnce({read,parse,write,dryRun=false,sourceReviewApproved=false}){
  /* Parse and evaluate the gate before even reading the remote copy. A blocked or
     unapproved workbook must not reach the merge or the write transport. */
  const candidate=await parse();
  if(!candidate||!candidate.months||!Object.keys(candidate.months).length)throw Error('Empty source is not publishable');
  if(!validSnapshot(candidate))throw Error('Invalid aggregate-only source snapshot');
  if(candidate.privacy.status==='blocked'||candidate.privacy.patientIdentifierFindings>0)
    throw Error('Privacy gate blocked; no report data published');
  const summary={
    months:Object.keys(candidate.months).length,
    issues:candidate.issues.length,
    tabs:candidate.tabs.length,
    partialMonths:candidate.quality.partialMonths,
    unclearCount:candidate.quality.unclearCount,
    privacyFindings:candidate.privacy.patientIdentifierFindings+candidate.privacy.ambiguousLabelFindings
  };
  if(sourceReviewApproved!==true)return Object.assign({status:'blocked',reason:'source-review-approval-required'},summary);

  const approved=JSON.parse(JSON.stringify(candidate));
  approved.privacy.status='approved';approved.quality.status='approved';
  const old=await read();
  if(!old||!/^[a-f0-9]{64}$/.test(old.sha256||'')||typeof old.gzip_base64!=='string')throw Error('Protected snapshot unavailable');
  if(old.gzip_base64.length>16*1024*1024)throw Error('Protected snapshot exceeds size limit');
  const bytes=Buffer.from(old.gzip_base64,'base64');
  if(hash(bytes)!==old.sha256)throw Error('Protected snapshot integrity check failed');
  let before;
  try{before=JSON.parse(gunzipSync(bytes,{maxOutputLength:40*1024*1024}).toString('utf8'));}
  catch(_){throw Error('Protected snapshot could not be decoded');}
  const merged=mergeSnapshots(before,approved);
  /* Rewrites happen when aggregate content changes, or at most every six hours so
     the last-read time stays truthful without one backup row per scheduled run. */
  const content=x=>JSON.stringify({schemaVersion:x.schemaVersion,months:x.months,issues:x.issues,tabs:x.tabs,privacy:x.privacy,quality:x.quality});
  const prior=Date.parse(before.fetchedAt||'')||0,now=Date.parse(merged.fetchedAt||'')||Date.now();
  const changed=content(merged)!==content(before),stale=!prior||now-prior>=6*60*60*1000;
  if(!changed&&!stale)return Object.assign({status:'unchanged'},summary);
  if(dryRun)return Object.assign({status:'would-save'},summary);
  const compressed=gzipSync(Buffer.from(JSON.stringify(merged)),{level:9});
  const result=await write({expected:old.sha256,sha256:hash(compressed),gzip_base64:compressed.toString('base64')});
  if(!result||result.status==='conflict')throw Error('Protected snapshot changed during import; nothing published');
  if(result.status!=='saved')throw Error('Protected snapshot was not saved');
  return Object.assign({status:'saved'},summary);
}
module.exports={publishOnce};
