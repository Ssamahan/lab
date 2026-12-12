const assert=require('node:assert/strict');
const {buildSnapshot,scanPatientIdentifierColumns,scanAmbiguousIdentifierLabels}=require('../scripts/report-source-build.cjs');
const row=['Examination',7];row._sourceRow=12;row._formulas={1:'=3+4'};
const sheets=[{name:'Jan 25',rows:[row]},{name:'Data',rows:[['reference']]}];
const filled=r=>r.some(x=>Array.isArray(x)&&x.some(c=>c!==null&&c!==undefined&&String(c).trim()!==''));
const reader={
  districtSchema:r=>({ok:filled(r),empty:!filled(r),missing:filled(r)?[]:['the results heading “Exams · Positive · Negative”'],identification:['6. Month','5. Year']}),
  monthFromName:n=>/^Jan (25|2025)$/.test(n)?'2025-01':null,
  monthFromRows:()=>null,
  matchSheet:()=>({values:{exam:{total:7}},blood:{},sourceWarnings:[{kind:'total-mismatch',label:'PRIVATE TEST LABEL',lineId:'exam',sourceTotal:8,calculated:7,sourceRow:12,formulas:{1:'=3+4'}}],unmatched:[{label:'PRIVATE UNMATCHED LABEL',nums:[2,3]}]})
};
const out=buildSnapshot(sheets,reader,{fetchedAt:'2026-12-09T10:00:00.000Z'});
assert.equal(out.schemaVersion,2);
assert.equal(out.months['2025-01'].values.exam.total,7);
assert.equal(out.months['2025-01'].meta.sourceStatus,'partial');
assert.equal(out.months['2025-01'].meta.unmappedCount,1);
assert.deepEqual(out.months['2025-01'].sourceReview[0],{kind:'total-mismatch',lineId:'exam',sourceTotal:8,calculated:7,sourceRow:12});
assert.equal(out.months['2025-01'].sourceReview[0].label,undefined);
assert.equal(out.months['2025-01'].sourceReview[0].formulas,undefined);
assert.equal(out.privacy.rawCellsIncluded,false);
assert.equal(out.privacy.status,'screened');
assert.equal(out.privacy.ambiguousLabelFindings,0);
assert.equal(out.quality.status,'review-required');
assert.equal(out.issues[0].kind,'unrecognized-tab');
assert.equal(out.issues[0].tab,'sheet-02');
assert.equal(out.issues[0].message,'No report month could be resolved; the tab was skipped.');
assert.equal(Object.hasOwn(out,'workbookCells'),false);
assert.equal(Object.hasOwn(out.months['2025-01'],'unmatched'),false);
assert(!JSON.stringify(out).includes('PRIVATE'));
assert(!JSON.stringify(out).includes('=3+4'));
assert.deepEqual(out.tabs,['month:2025-01','sheet-02']);
assert.match(out.fetchedAt,/^\d{4}-\d{2}-\d{2}T/);

/* Per-month counters must not leak cumulative values into later months. */
let matchIndex=0;
const multiReader={
  ...reader,
  monthFromName:n=>n==='Jan 25'?'2025-01':n==='Feb 25'?'2025-02':null,
  matchSheet:()=>[
    {values:{exam:{pos:2}},blood:{},sourceWarnings:[],unmatched:[{label:'PRIVATE FIRST MONTH LABEL',nums:[1]}],unclear:3},
    {values:{exam:{pos:4}},blood:{},sourceWarnings:[],unmatched:[],unclear:0}
  ][matchIndex++]
};
const multi=buildSnapshot([{name:'Jan 25',rows:[row]},{name:'Feb 25',rows:[row]}],multiReader);
assert.equal(multi.months['2025-01'].meta.unmappedCount,1);
assert.equal(multi.months['2025-02'].meta.unmappedCount,0);
assert.equal(multi.months['2025-01'].meta.unclearCount,3);
assert.equal(multi.months['2025-02'].meta.unclearCount,0);
assert.equal(multi.months['2025-01'].meta.sourceStatus,'partial');
assert.equal(multi.months['2025-02'].meta.sourceStatus,'ok');
assert.equal(multi.quality.unmappedCount,1);
assert.equal(multi.quality.unclearCount,3);
assert.equal(multi.quality.partialMonths,1);

/* A privacy hit is recorded only as a coordinate and blocks publication later. */
const risky=[{name:'Jan 25',rows:[['Patient ID',42],row]}];
const hits=scanPatientIdentifierColumns(risky);
assert.equal(hits.length,1);
assert.deepEqual(hits[0],{sheetIndex:1,row:1,column:'A',kind:'patient-identifier-label'});
assert.equal(hits[0].label,undefined);
assert.equal(buildSnapshot(risky,reader).privacy.status,'blocked');
const ambiguous=scanAmbiguousIdentifierLabels([{name:'Data',rows:[['Sample',2]]}]);
assert.deepEqual(ambiguous,[{sheetIndex:1,row:1,column:'A',kind:'ambiguous-identifier-label'}]);

/* Duplicate month tabs are reported without persisting their source labels. */
const twin=buildSnapshot([sheets[0],{name:'Jan 2025',rows:[row]}],reader);
assert.equal(twin.months['2025-01'].meta.tab,'month:2025-01');
assert.equal(twin.months['2025-01'].meta.sourceStatus,'partial');
assert.equal(twin.issues[0].kind,'duplicate-month');
assert.equal(twin.issues[0].tab,'month:2025-01');
assert(!JSON.stringify(twin).includes('Jan 2025'));
const empty=buildSnapshot([sheets[0],{name:'Feb 25',rows:[[],[]]}],reader);
assert.equal(empty.issues[0].kind,'empty-tab');
assert.throws(()=>buildSnapshot([{name:'Feb 25',rows:[row]}],reader),/No readable monthly report tabs/);
console.log('report-build178: aggregate-only v2 builder redacts source text, flags review holds, and detects identifier labels without returning their values');
