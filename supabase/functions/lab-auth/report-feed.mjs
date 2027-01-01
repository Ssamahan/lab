const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=value=>object(value)&&Object.keys(value).every(key=>!['__proto__','prototype','constructor'].includes(key));
const monthKey=/^\d{4}-(0[1-9]|1[0-2])$/;
const metricId=/^(?:[a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$/i;
const fieldName=/^(?:pos|neg|a0|a1|a2|total|open|req|recv|used|expired|returned)$/;
const bloodGroups=new Set(['A-','A+','AB-','AB+','B-','B+','O-','O+']);
const cell=/^[A-Z]{1,3}[1-9][0-9]{0,6}$/;
const count=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=1_000_000_000;
const utcTimestamp=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(value))return false;
  const parsed=Date.parse(value);
  return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,19)===value.slice(0,19);
};
const monthMetaKeys=new Set(['source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount','unclearCount','duplicateTabs','catchment','monthIdentitySource','yearCell','monthCell','tabMonth','populationAmbiguous','populationChangeCount']);

function metricMap(value,blood=false){
  if(!exact(value))return false;
  return Object.entries(value).every(([id,row])=>{
    if(blood?!bloodGroups.has(id):!metricId.test(id))return false;
    if(!exact(row))return false;
    return Object.entries(row).every(([field,n])=>fieldName.test(field)&&count(n));
  });
}
function safeReview(item){
  if(!exact(item)||!['total-mismatch','source-warning'].includes(item.kind))return false;
  const allowed=new Set(['kind','lineId','pos','neg','sourceTotal','calculated','under5','over5','sourceRow']);
  if(Object.keys(item).some(key=>!allowed.has(key)))return false;
  if(item.lineId!==undefined&&!metricId.test(item.lineId))return false;
  return Object.entries(item).every(([key,value])=>key==='kind'||key==='lineId'&&typeof value==='string'||count(value));
}
function safePopulation(population,key){
  if(!exact(population)||Object.keys(population).some(k=>!['value','sourceCell','tab','status','sourceMonth'].includes(k))||
      !['value','sourceCell','tab','status'].every(k=>Object.hasOwn(population,k)))return false;
  if(population.tab!=='month:'+key)return false;
  if(population.sourceCell!==null&&!cell.test(population.sourceCell))return false;
  if(population.status==='missing')return population.value===null&&population.sourceMonth===undefined;
  if(!count(population.value)||!cell.test(population.sourceCell||''))return false;
  if(population.status==='stated')return population.sourceMonth===undefined;
  if(population.status!=='carried'||!monthKey.test(population.sourceMonth||'')||population.sourceMonth===key)return false;
  const priorMonth=population.sourceMonth<key;
  const januaryLookahead=key.slice(5,7)==='01'&&population.sourceMonth.slice(0,4)===key.slice(0,4)&&population.sourceMonth.slice(5,7)>='02';
  return priorMonth||januaryLookahead;
}
function safeMonth(key,month){
  if(!monthKey.test(key)||!exact(month)||
      Object.keys(month).some(k=>!['month','meta','values','blood','sourceReview','population'].includes(k))||
      month.month!==key||!exact(month.meta)||Object.keys(month.meta).some(k=>!monthMetaKeys.has(k))||
      !metricMap(month.values)||!metricMap(month.blood,true)||!Array.isArray(month.sourceReview)||
      !month.sourceReview.every(safeReview))return false;
  const meta=month.meta;
  if(meta.source!=='District monthly workbook'||meta.tab!=='month:'+key||!['ok','partial'].includes(meta.sourceStatus)||
      !['rowCount','sourceWarningCount','unmappedCount','unclearCount'].every(k=>count(meta[k])))return false;
  for(const field of ['duplicateTabs','catchment','populationChangeCount'])
    if(meta[field]!==undefined&&!count(meta[field]))return false;
  if(meta.catchment!==undefined&&month.population&&month.population.value!==meta.catchment)return false;
  if(meta.workbookTab!==undefined)return false;
  if(meta.monthIdentitySource!==undefined&&!['identification','tab-name','manual'].includes(meta.monthIdentitySource))return false;
  if(meta.yearCell!==undefined&&meta.yearCell!==null&&!cell.test(meta.yearCell))return false;
  if(meta.monthCell!==undefined&&meta.monthCell!==null&&!cell.test(meta.monthCell))return false;
  if(meta.tabMonth!==undefined&&meta.tabMonth!==null&&!monthKey.test(meta.tabMonth))return false;
  if(meta.populationAmbiguous!==undefined&&meta.populationAmbiguous!==true)return false;
  if(month.population!==undefined&&!safePopulation(month.population,key))return false;
  const needsReview=meta.sourceWarningCount>0||meta.unmappedCount>0||meta.unclearCount>0||
    (meta.duplicateTabs||0)>0||meta.populationAmbiguous===true||(meta.populationChangeCount||0)>0||
    meta.monthIdentitySource==='manual'||(meta.tabMonth&&meta.tabMonth!==key);
  return meta.sourceStatus===(needsReview?'partial':'ok')&&month.sourceReview.length===meta.sourceWarningCount;
}

export function validateFeedCandidate(candidate){
  if(!exact(candidate)||Object.keys(candidate).some(k=>!['fetchedAt','months','privacy','quality'].includes(k))||
      !utcTimestamp(candidate.fetchedAt)||
      !exact(candidate.months)||!Object.keys(candidate.months).length||Object.keys(candidate.months).length>120||
      !Object.entries(candidate.months).every(([key,month])=>safeMonth(key,month)))return false;
  const privacy=candidate.privacy,quality=candidate.quality;
  if(!exact(privacy)||Object.keys(privacy).some(k=>!['status','patientIdentifierFindings','ambiguousLabelFindings','rawCellsIncluded'].includes(k))||
      !['status','patientIdentifierFindings','ambiguousLabelFindings','rawCellsIncluded'].every(k=>Object.hasOwn(privacy,k))||
      !['screened','review-required'].includes(privacy.status)||!count(privacy.patientIdentifierFindings)||
      privacy.patientIdentifierFindings!==0||!count(privacy.ambiguousLabelFindings)||privacy.rawCellsIncluded!==false||
      privacy.status!==(privacy.ambiguousLabelFindings?'review-required':'screened'))return false;
  if(!exact(quality)||Object.keys(quality).some(k=>!['status','months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount'].includes(k))||
      !['status','months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount'].every(k=>Object.hasOwn(quality,k))||
      !['complete','review-required'].includes(quality.status)||
      !['months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount'].every(k=>count(quality[k])))return false;
  const months=Object.values(candidate.months);
  const partialMonths=months.filter(month=>month.meta.sourceStatus==='partial').length;
  const warningCount=months.reduce((sum,month)=>sum+month.meta.sourceWarningCount,0);
  const unmappedCount=months.reduce((sum,month)=>sum+month.meta.unmappedCount,0);
  const unclearCount=months.reduce((sum,month)=>sum+month.meta.unclearCount,0);
  if(quality.months<months.length||quality.partialMonths<partialMonths||quality.warningCount<warningCount||
      quality.unmappedCount<unmappedCount||quality.unclearCount<unclearCount||quality.partialMonths>quality.months)return false;
  const needsReview=quality.partialMonths>0||quality.issueCount>0||privacy.ambiguousLabelFindings>0;
  return quality.status===(needsReview?'review-required':'complete');
}

function stableJson(value){
  if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
  if(object(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stableJson(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
async function sha256Stable(value){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stableJson(value)));
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');
}
export async function feedCandidateHash(candidate){
  return sha256Stable({months:candidate.months,privacy:candidate.privacy,quality:candidate.quality});
}
export async function feedMonthHash(key,month){
  return sha256Stable({month:key,data:month});
}
