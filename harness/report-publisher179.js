const assert=require('node:assert/strict'),{gzipSync,gunzipSync}=require('node:zlib'),{createHash}=require('node:crypto');
const {publishOnce}=require('../scripts/report-publisher.cjs');
const makeSnapshot=(pos,{privacyStatus='screened',patientFindings=0,ambiguousFindings=0,qualityStatus='complete',fetchedAt='2026-12-09T10:00:00.000Z'}={})=>({
 schemaVersion:2,
 months:{'2025-01':{month:'2025-01',meta:{source:'District monthly workbook',tab:'month:2025-01',sourceStatus:'ok',rowCount:10,sourceWarningCount:0,unmappedCount:0,unclearCount:0},values:{m1:{pos}},blood:{},sourceReview:[]}},
 issues:[],tabs:['month:2025-01'],fetchedAt,
 privacy:{status:privacyStatus,patientIdentifierFindings:patientFindings,ambiguousLabelFindings:ambiguousFindings,rawCellsIncluded:false,findings:[...Array.from({length:patientFindings},(_,i)=>({sheetIndex:1,row:i+1,column:'A',kind:'patient-identifier-label'})),...Array.from({length:ambiguousFindings},(_,i)=>({sheetIndex:1,row:patientFindings+i+1,column:'B',kind:'ambiguous-identifier-label'}))]},
 quality:{status:qualityStatus,months:1,partialMonths:0,issueCount:0,warningCount:0,unmappedCount:0,unclearCount:0}
});
const pack=o=>{const b=gzipSync(Buffer.from(JSON.stringify(o)));return {gzip_base64:b.toString('base64'),sha256:createHash('sha256').update(b).digest('hex')}};
(async()=>{
 const prior=pack(makeSnapshot(2));let calls=0,saved;
 const result=await publishOnce({read:async()=>prior,parse:async()=>makeSnapshot(8),sourceReviewApproved:true,write:async v=>{calls++;saved=v;return {status:'saved'};}});
 assert.equal(calls,1);assert.equal(saved.expected,prior.sha256);
 const combined=JSON.parse(gunzipSync(Buffer.from(saved.gzip_base64,'base64')));
 assert.equal(combined.months['2025-01'].values.m1.pos,2);
 assert(combined.months['2025-01'].sourceReview.some(x=>x.kind==='source-conflict'&&x.incomingValue===8));
 assert.equal(combined.privacy.status,'approved');assert.equal(combined.quality.status,'approved');
 assert.equal(Object.hasOwn(combined,'workbookCells'),false);assert.equal(result.status,'saved');
 /* fresh “last read” time, unchanged aggregate: no write */
 const freshJson=JSON.parse(gunzipSync(Buffer.from(saved.gzip_base64,'base64')).toString('utf8'));freshJson.fetchedAt=new Date().toISOString();saved=pack(freshJson);
 const same=await publishOnce({read:async()=>saved,parse:async()=>makeSnapshot(8,{fetchedAt:new Date().toISOString()}),sourceReviewApproved:true,write:async()=>{throw Error('unexpected write')}});
 assert.equal(same.status,'unchanged');
 let reads=0,writes=0;
 const held=await publishOnce({read:async()=>{reads++;return prior;},parse:async()=>makeSnapshot(3,{privacyStatus:'review-required',ambiguousFindings:1,qualityStatus:'review-required'}),write:async()=>{writes++;return {status:'saved'};}});
 assert.equal(held.status,'blocked');assert.equal(reads,0);assert.equal(writes,0);
 await assert.rejects(()=>publishOnce({read:async()=>{reads++;return prior;},parse:async()=>makeSnapshot(3,{privacyStatus:'blocked',patientFindings:1}),write:async()=>{writes++;}}),/Privacy gate blocked/i);
 assert.equal(reads,0);assert.equal(writes,0);
 await assert.rejects(()=>publishOnce({read:async()=>({...prior,sha256:'0'.repeat(64)}),parse:async()=>makeSnapshot(3),sourceReviewApproved:true,write:async()=>{throw Error('unexpected write')}}),/integrity/i);
 await assert.rejects(()=>publishOnce({read:async()=>prior,parse:async()=>makeSnapshot(3),sourceReviewApproved:true,write:async()=>({status:'conflict'})}),/changed/i);
 await assert.rejects(()=>publishOnce({read:async()=>prior,parse:async()=>({months:{}}),sourceReviewApproved:true,write:async()=>{throw Error('unexpected write')}}),/empty/i);
 const legacy=pack({months:{'2025-01':{month:'2025-01',values:{},blood:{}}},workbookCells:{tab:[['legacy raw cell']]}});
 await assert.rejects(()=>publishOnce({read:async()=>legacy,parse:async()=>makeSnapshot(1),sourceReviewApproved:true,write:async()=>{throw Error('unexpected write')}}),/aggregate-only/i);
 console.log('report-publisher179: explicit review gate, integrity, aggregate-only merge, no-op and concurrent-change checks passed');
})().catch(e=>{console.error(e);process.exit(1)});
