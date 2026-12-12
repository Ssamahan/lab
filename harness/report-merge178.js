const assert=require('node:assert/strict');
const {mergeSnapshots,validSnapshot}=require('../scripts/report-source-merge.cjs');
const month=(key,values={},blood={},overrides={})=>({
  month:key,
  meta:Object.assign({source:'District monthly workbook',tab:'month:'+key,sourceStatus:'ok',rowCount:10,sourceWarningCount:0,unmappedCount:0,unclearCount:0},overrides),
  values,blood,sourceReview:[]
});
const snapshot=(months,{fetchedAt='2026-12-09T10:00:00.000Z',issues=[],tabs=Object.keys(months).map(k=>'month:'+k),privacyStatus='screened',qualityStatus='complete',partialMonths=0,warningCount=0,unmappedCount=0,unclearCount=0}={})=>({
  schemaVersion:2,months,issues,tabs,fetchedAt,
  privacy:{status:privacyStatus,patientIdentifierFindings:0,ambiguousLabelFindings:0,rawCellsIncluded:false,findings:[]},
  quality:{status:qualityStatus,months:Object.keys(months).length,partialMonths,issueCount:issues.length,warningCount,unmappedCount,unclearCount}
});
const old=snapshot({
  '2024-08':month('2024-08',{test:{pos:2,neg:7}},{'O+':{used:3}},{catchment:113292}),
  '2026-10':month('2026-10',{test:{pos:4}})
});
for(const invalid of [-1,1.25,'2',NaN,Infinity]){
  assert.equal(validSnapshot(snapshot({'2024-08':month('2024-08',{}, {},{unclearCount:invalid})})),false,'reject invalid month unclearCount '+String(invalid));
  assert.equal(validSnapshot(snapshot({'2024-08':month('2024-08')} ,{unclearCount:invalid})),false,'reject invalid quality unclearCount '+String(invalid));
  assert.equal(validSnapshot(snapshot({'2024-08':month('2024-08',{}, {},{catchment:invalid})})),false,'reject invalid catchment population '+String(invalid));
}
assert.equal(validSnapshot(snapshot({'2024-08':month('2024-08',{}, {},{unclearCount:1})})),false,'unclear source month cannot be marked complete');
const partial=month('2024-08',{test:{pos:8,neg:7,total:9}},{'O+':{used:4,req:6}},{sourceStatus:'partial',sourceWarningCount:1,unmappedCount:1});
partial.sourceReview=[{kind:'total-mismatch',lineId:'test',pos:8,neg:7,sourceTotal:16,calculated:15}];
const incoming=snapshot({
  '2024-08':partial,
  '2025-01':month('2025-01',{test:{pos:1}})
},{fetchedAt:'2026-12-09T10:30:00.000Z',qualityStatus:'review-required',partialMonths:1,warningCount:1,unmappedCount:1});
const oldBefore=JSON.stringify(old),newBefore=JSON.stringify(incoming),out=mergeSnapshots(old,incoming);
assert.equal(JSON.stringify(old),oldBefore);assert.equal(JSON.stringify(incoming),newBefore);
assert.equal(out.months['2024-08'].values.test.pos,2);assert.equal(out.months['2024-08'].values.test.total,9);
assert.equal(out.months['2024-08'].blood['O+'].used,3);assert.equal(out.months['2024-08'].blood['O+'].req,6);
assert(out.months['2024-08'].sourceReview.some(x=>x.kind==='source-conflict'&&x.field==='pos'&&x.originalValue===2&&x.incomingValue===8));
assert(out.months['2024-08'].sourceReview.some(x=>x.kind==='source-conflict'&&x.field==='used'));
assert(out.months['2024-08'].sourceReview.some(x=>x.kind==='total-mismatch'));
assert.equal(out.months['2024-08'].meta.unmappedCount,1);
assert.equal(out.months['2024-08'].meta.catchment,113292,'a legacy source read with no population record does not erase stored catchment metadata');
assert(out.months['2026-10']&&out.months['2025-01']);
const explicitPrevious=month('2024-08',{}, {},{catchment:113292});
explicitPrevious.population={value:113292,sourceCell:'B14',tab:'Aug 24',status:'stated'};
const explicitNext=month('2024-08');
explicitNext.population={value:null,sourceCell:'B14',tab:'Aug 24',status:'missing'};
const explicitMerged=mergeSnapshots(snapshot({'2024-08':explicitPrevious}),snapshot({'2024-08':explicitNext}));
assert.equal(explicitMerged.months['2024-08'].population.status,'missing','a new explicit blank population record replaces a formerly stated value');
assert.equal(explicitMerged.months['2024-08'].meta.catchment,undefined,'the explicit blank also removes stale legacy catchment metadata');
const priorPopulationMonth=month('2024-08',{}, {},{catchment:110745});
priorPopulationMonth.population={value:110745,sourceCell:'B14',tab:'Nov 24',status:'stated'};
const incomingPopulationMonth=month('2024-08',{}, {},{catchment:113292});
incomingPopulationMonth.population={value:113292,sourceCell:'B14',tab:'Nov 24',status:'stated'};
const populationConflict=mergeSnapshots(snapshot({'2024-08':priorPopulationMonth}),snapshot({'2024-08':incomingPopulationMonth}));
assert.equal(populationConflict.months['2024-08'].population.value,113292,'the latest stated population is retained');
assert(populationConflict.months['2024-08'].sourceReview.some(item=>item.kind==='population-conflict'&&item.originalValue===110745&&item.incomingValue===113292&&item.originalTab==='Nov 24'&&item.incomingSourceCell==='B14'));
assert.equal(populationConflict.months['2024-08'].meta.sourceStatus,'partial','a same-month population revision is held for review');
assert.equal(populationConflict.quality.status,'review-required');
assert.equal(populationConflict.quality.partialMonths,1);
assert(validSnapshot(populationConflict));
const inconsistentPopulation=JSON.parse(JSON.stringify(populationConflict));
inconsistentPopulation.months['2024-08'].meta.catchment=110745;
assert.equal(validSnapshot(inconsistentPopulation),false,'the population record and compatibility catchment field cannot disagree');
const equalConflict=JSON.parse(JSON.stringify(populationConflict));
equalConflict.months['2024-08'].sourceReview.find(item=>item.kind==='population-conflict').incomingValue=110745;
assert.equal(validSnapshot(equalConflict),false,'population conflict metadata must retain two genuinely different values');
const privatePopulationConflict=JSON.parse(JSON.stringify(populationConflict));
privatePopulationConflict.months['2024-08'].sourceReview.find(item=>item.kind==='population-conflict').worksheetText='PRIVATE';
assert.equal(validSnapshot(privatePopulationConflict),false,'population conflict metadata cannot retain worksheet text');
assert.deepEqual(mergeSnapshots(populationConflict,snapshot({'2024-08':incomingPopulationMonth})),populationConflict,'re-merging the same revision is idempotent');
assert.deepEqual(out.tabs,incoming.tabs);assert.equal(out.fetchedAt,incoming.fetchedAt);
assert.equal(Object.hasOwn(out,'workbookCells'),false);
assert(!JSON.stringify(out).includes('PRIVATE'));
const repeat=mergeSnapshots(out,incoming);assert.deepEqual(repeat,out);
assert.throws(()=>mergeSnapshots(old,Object.assign({},incoming,{workbookCells:{raw:[['cell']]}})),/invalid aggregate-only/i);
const hostile=JSON.parse('{"schemaVersion":2,"months":{"2024-08":{"month":"2024-08","meta":{"source":"District monthly workbook","tab":"month:2024-08","sourceStatus":"ok","rowCount":1,"sourceWarningCount":0,"unmappedCount":0,"unclearCount":0},"values":{"__proto__":{"polluted":1}},"blood":{},"sourceReview":[]}},"issues":[],"tabs":["month:2024-08"],"fetchedAt":"2026-12-09T10:00:00.000Z","privacy":{"status":"screened","patientIdentifierFindings":0,"ambiguousLabelFindings":0,"rawCellsIncluded":false,"findings":[]},"quality":{"status":"complete","months":1,"partialMonths":0,"issueCount":0,"warningCount":0,"unmappedCount":0,"unclearCount":0}}');
assert.throws(()=>mergeSnapshots(old,hostile),/invalid aggregate-only/i);assert.equal({}.polluted,undefined);
console.log('report-merge178: validates aggregate-only v2 snapshots, redacts raw workbook cells, preserves existing figures, flags conflicts, and merges idempotently');
