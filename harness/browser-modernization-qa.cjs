/*
 * Synthetic-only real-browser review for the Lab Systems modernization.
 *
 * Safety properties:
 * - Replaces the application seed and local authentication catalog at the local
 *   HTTP boundary; repository seed records and real login identities are never
 *   served to Chromium.
 * - Uses one isolated browser context and a synthetic Admin identity only.
 * - Blocks every browser request that is not served by this temporary local server.
 * - Launches Chromium with its sandbox enabled; no --no-sandbox or equivalent flags.
 * - Uses no live service, production endpoint, external browser service or account.
 *
 * Run from the repository root:
 *   LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-/tmp/al2023/lib}" \
 *     CHROMIUM_PATH=/tmp/chromium node harness/browser-modernization-qa.cjs
 *
 * Screenshots and print/XLSX artifacts are written to
 * docs/modernization/visual-evidence/ (or LAB_QA_OUT when set) for review.
 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const {PDFParse}=require('pdf-parse');
const readExcel=require('read-excel-file/node');
const ROOT=path.resolve(__dirname,'..');
const OUT=path.resolve(process.env.LAB_QA_OUT||path.join(ROOT,'docs/modernization/visual-evidence'));
// Stable screenshot fixture only; never use this as a checkpoint or current app date.
const FIXTURE_CLOCK_UTC='2026-10-20T12:00:00Z';
const FIXTURE_DATE=FIXTURE_CLOCK_UTC.slice(0,10);
const BROWSER_TIMEZONE='Africa/Kigali';
const WEEKLY_FIXTURE_START='2026-10-19';
const EXECUTION_STARTED_AT_UTC=new Date().toISOString();
const APPLICATION_VERSION=require('../package.json').version;
const SOURCE_REFERENCE=(()=>{try{return execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim();}catch(_){return 'unavailable';}})();
const SOURCE_BRANCH=(()=>{try{return execFileSync('git',['branch','--show-current'],{cwd:ROOT,encoding:'utf8'}).trim();}catch(_){return 'unavailable';}})();
const SOURCE_WORKTREE_MODIFIED=(()=>{try{return !!execFileSync('git',['status','--porcelain'],{cwd:ROOT,encoding:'utf8'}).trim();}catch(_){return null;}})();
function operationalDateAtUtc(value){
  const p={};new Intl.DateTimeFormat('en-GB',{timeZone:BROWSER_TIMEZONE,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(new Date(value)).forEach(item=>{if(item.type!=='literal')p[item.type]=item.value;});
  return p.year+'-'+p.month+'-'+p.day;
}
const AXE_PATH=require.resolve('axe-core/axe.min.js');

const iso=(d)=>d.toISOString().slice(0,10);
const addDays=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);};
const monthDates=(key)=>{
  const [y,m]=key.split('-').map(Number),start=new Date(Date.UTC(y,m-1,1)),end=new Date(Date.UTC(y,m,0));
  const out=[];for(let d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1))out.push(iso(d));
  return out;
};
const normalizedText=value=>String(value==null?'':value).replace(/\r\n?/g,'\n').replace(/\s+/g,' ').trim();
function contrastRatio(foreground,background){
  const channels=value=>{const match=String(value||'').match(/rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/i);return match?match.slice(1,4).map(Number):null;};
  const linear=value=>{const rgb=channels(value);if(!rgb)return null;const values=rgb.map(channel=>{const normalized=channel/255;return normalized<=.04045?normalized/12.92:((normalized+.055)/1.055)**2.4;});return values[0]*.2126+values[1]*.7152+values[2]*.0722;};
  const fg=linear(foreground),bg=linear(background);if(fg===null||bg===null)return null;
  return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
}
async function inspectProjectionArrow(page,theme){
  const evidence=await page.locator('#gridProjection').evaluate(el=>{const s=getComputedStyle(el);return {theme:document.documentElement.getAttribute('data-theme'),backgroundImage:s.backgroundImage,backgroundColor:s.backgroundColor,color:s.color};});
  const expectedStroke=theme==='ink'?'%23A3A3A3':'%23606060';
  const arrowColor=theme==='ink'?'rgb(163, 163, 163)':'rgb(96, 96, 96)';
  assert.equal(evidence.theme,theme,'The document theme should match the projection-arrow check.');
  assert(evidence.backgroundImage.includes(expectedStroke),theme+' theme should use its high-contrast projection select arrow. '+JSON.stringify(evidence));
  evidence.arrowContrastRatio=contrastRatio(arrowColor,evidence.backgroundColor);
  assert(evidence.arrowContrastRatio!==null&&evidence.arrowContrastRatio>=3,theme+' projection-arrow graphic needs at least 3:1 contrast against the select background. '+JSON.stringify(evidence));
  evidence.arrowContrastRatio=Number(evidence.arrowContrastRatio.toFixed(2));
  return evidence;
}
async function inspectAttentionBadge(page,theme){
  const locator=page.locator('.cc-chip b');
  await locator.first().waitFor({state:'visible',timeout:3000});
  const badges=await locator.evaluateAll(elements=>elements.map(el=>{const s=getComputedStyle(el);return {color:s.color,backgroundColor:s.backgroundColor,text:el.innerText};}));
  const measured=badges.map(badge=>({...badge,contrastRatio:contrastRatio(badge.color,badge.backgroundColor)}));
  const evidence={theme:await page.locator('html').getAttribute('data-theme'),badges:measured};
  assert.equal(evidence.theme,theme,'The document theme should match the attention badge check.');
  assert(measured.length>0&&measured.every(badge=>badge.contrastRatio!==null&&badge.contrastRatio>=4.5),theme+' attention badge text needs at least 4.5:1 contrast. '+JSON.stringify(evidence));
  evidence.minimumContrastRatio=Number(Math.min(...measured.map(badge=>badge.contrastRatio)).toFixed(2));
  measured.forEach(badge=>{badge.contrastRatio=Number(badge.contrastRatio.toFixed(2));});
  return evidence;
}
async function extractPdf(filePath){
  const parser=new PDFParse({data:fs.readFileSync(filePath)});
  try{
    const info=await parser.getInfo();
    const extracted=await parser.getText();
    return {pages:extracted.pages?.length??info.total,info:info.info||{},text:extracted.text||''};
  }finally{await parser.destroy();}
}
async function readWorkbook(filePath){
  const sheets=await readExcel(filePath);
  assert.equal(sheets.length,1,'synthetic workbook should have one sheet: '+path.basename(filePath));
  return sheets[0];
}
function verifyMonthlyWorkbook(sheet,source,label){
  const rows=sheet.data,dates=source.dates||[],staffRows=source.staff||[],mismatches=[];
  const add=(row,column,expected,actual)=>{if(normalizedText(expected)!==normalizedText(actual))mismatches.push({row:row+1,column:column+1,expected:normalizedText(expected),actual:normalizedText(actual)});};
  const period=source.meta?.period||source.label||'';
  if(sheet.sheet!=='Working Plan')mismatches.push({sheet:sheet.sheet,expectedSheet:'Working Plan'});
  add(5,0,'Working Plan — '+period,rows[5]?.[0]);
  if(rows[8]?.length!==dates.length+1)mismatches.push({row:9,expectedColumns:dates.length+1,actualColumns:rows[8]?.length||0});
  if(rows[9]?.length!==dates.length+1)mismatches.push({row:10,expectedColumns:dates.length+1,actualColumns:rows[9]?.length||0});
  if(rows.length<10+staffRows.length)mismatches.push({expectedRowsAtLeast:10+staffRows.length,actualRows:rows.length});
  dates.forEach((date,i)=>{
    const d=new Date(date+'T12:00:00Z');
    const letter=['S','M','T','W','T','F','S'][d.getUTCDay()];
    add(8,i+1,letter,rows[8]?.[i+1]);
    add(9,i+1,+date.slice(8,10),rows[9]?.[i+1]);
  });
  staffRows.forEach((person,i)=>{
    const rowIndex=10+i;add(rowIndex,0,person.name,rows[rowIndex]?.[0]);
    dates.forEach((date,j)=>add(rowIndex,j+1,person.codes[j]||'',rows[rowIndex]?.[j+1]));
  });
  return {label,sheet:sheet.sheet,days:dates.length,staff:staffRows.length,mismatchCount:mismatches.length,mismatches:mismatches.slice(0,80)};
}
function verifyWeeklySource(week,roster,label,recordKey){
  const mismatches=[],dates=week.dates||[],services=week.services||[];
  if(recordKey!==week.weekStart)mismatches.push({recordKey,expectedExactMondayKey:week.weekStart});
  if(week.weekStart!==roster.weekStart)mismatches.push({recordWeekStart:roster.weekStart,displayedWeekStart:week.weekStart});
  if(dates.length!==7||dates[0]!==week.weekStart)mismatches.push({expectedMondayStart:week.weekStart,dates});
  services.forEach(service=>dates.forEach(date=>{
    const source=((roster.assignments||{})[date]||{})[service.name]||'';
    const effective=((week.alloc||{})[date]||{})[service.name]||'';
    if(normalizedText(source)!==normalizedText(effective))mismatches.push({date,service:service.name,source:normalizedText(source),effective:normalizedText(effective)});
  }));
  const unexpectedDates=Object.keys(roster.assignments||{}).filter(date=>!dates.includes(date));
  if(unexpectedDates.length)mismatches.push({unexpectedAssignmentDates:unexpectedDates});
  return {label,recordWeekStart:roster.weekStart,displayedWeekStart:week.weekStart,dates,
    mismatchCount:mismatches.length,mismatches:mismatches.slice(0,100)};
}
function verifyWeeklyUi(week,ui,label){
  const mismatches=[],dates=week.dates||[],services=week.services||[];
  const startDate=new Date(week.weekStart+'T12:00:00Z');
  const shortMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const expectedLabelStart=startDate.getUTCDate()+' '+shortMonths[startDate.getUTCMonth()];
  if(!normalizedText(ui.weekLabel).includes(expectedLabelStart))mismatches.push({weekLabel:ui.weekLabel,expectedLabelStart});
  const expectedHeaders=dates.map(date=>{
    const d=new Date(date+'T12:00:00Z');return ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][(d.getUTCDay()+6)%7]+' '+d.getUTCDate();
  });
  if(JSON.stringify((ui.headers||[]).map(normalizedText))!==JSON.stringify(expectedHeaders.map(normalizedText)))
    mismatches.push({headers:ui.headers,expectedHeaders});
  dates.forEach(date=>{
    const unit=!!(week.weekend||{})[date]||[0,6].includes(new Date(date+'T12:00:00Z').getUTCDay());
    for(const service of services){
      const expected=unit?'':(((week.alloc||{})[date]||{})[service.name]||'');
      const actual=(((ui.allocations||{})[date]||{})[service.name]||'');
      if(normalizedText(expected)!==normalizedText(actual))mismatches.push({date,service:service.name,expected:normalizedText(expected),actual:normalizedText(actual)});
    }
    const expectedDuty=(week.dayDuty||{})[date]||[],actualDuty=(ui.unitDuties||{})[date]||[];
    if(unit&&JSON.stringify(expectedDuty.map(normalizedText))!==JSON.stringify(actualDuty.map(normalizedText)))mismatches.push({date,kind:'unit-duty',expected:expectedDuty,actual:actualDuty});
    const expectedTemp=String((week.temperature||{})[date]||'').split(' · ').filter(Boolean).map(normalizedText);
    const actualTemp=((ui.temperature||{})[date]||[]).map(normalizedText);
    if(JSON.stringify(expectedTemp)!==JSON.stringify(actualTemp))mismatches.push({date,kind:'temperature',expected:expectedTemp,actual:actualTemp});
    const expectedNight=(week.night||{})[date]||'',actualNight=(ui.night||{})[date]||'';
    if(normalizedText(expectedNight)!==normalizedText(actualNight))mismatches.push({date,kind:'night',expected:normalizedText(expectedNight),actual:normalizedText(actualNight)});
  });
  const expectedOverrides=Object.entries(week.overrides||{}).flatMap(([date,map])=>Object.keys(map||{}).map(service=>({date,service})));
  if(JSON.stringify(expectedOverrides)!==JSON.stringify(ui.overrides||[]))mismatches.push({expectedOverrides,actualOverrides:ui.overrides||[]});
  return {label,weekStart:week.weekStart,dates,headerCount:(ui.headers||[]).length,mismatchCount:mismatches.length,mismatches:mismatches.slice(0,100)};
}
function verifyWeeklyWorkbook(sheet,week,roster,label,recordKey){
  const rows=sheet.data,dates=week.dates||[],services=week.services||[],staffRows=staff,mismatches=[];
  const add=(row,column,expected,actual)=>{if(normalizedText(expected)!==normalizedText(actual))mismatches.push({row:row+1,column:column+1,expected:normalizedText(expected),actual:normalizedText(actual)});};
  const shortMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const start=new Date((week.weekStart||'')+'T12:00:00Z');
  const title='Weekly Unit Roster — Week of '+start.getUTCDate()+' '+shortMonths[start.getUTCMonth()]+' '+start.getUTCFullYear();
  if(sheet.sheet!=='Weekly Roster')mismatches.push({sheet:sheet.sheet,expectedSheet:'Weekly Roster'});
  add(3,0,title,rows[3]?.[0]);
  if(dates.length!==7)mismatches.push({expectedDays:7,actualDays:dates.length});
  if((rows[5]||[]).length!==dates.length+1)mismatches.push({row:6,expectedColumns:dates.length+1,actualColumns:rows[5]?.length||0});
  if((rows[6]||[]).length!==dates.length+1)mismatches.push({row:7,expectedColumns:dates.length+1,actualColumns:rows[6]?.length||0});
  dates.forEach((date,i)=>{
    const d=new Date(date+'T12:00:00Z');
    add(5,i+1,['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][((d.getUTCDay()+6)%7)],rows[5]?.[i+1]);
    add(6,i+1,d.getUTCDate(),rows[6]?.[i+1]);
  });
  services.forEach((service,serviceIndex)=>{
    const rowIndex=7+serviceIndex;add(rowIndex,0,service.name,rows[rowIndex]?.[0]);
    dates.forEach((date,columnIndex)=>{
      const unitDuty=!!(week.weekend||{})[date]||new Date(date+'T12:00:00Z').getUTCDay()===0||new Date(date+'T12:00:00Z').getUTCDay()===6;
      const expected=unitDuty?(serviceIndex===0?((week.dayDuty||{})[date]||[]).join(' '):''):
        (((week.alloc||{})[date]||{})[service.name]||'');
      add(rowIndex,columnIndex+1,expected,rows[rowIndex]?.[columnIndex+1]);
      const original=((roster.assignments||{})[date]||{})[service.name]||'';
      const rendered=(((week.alloc||{})[date]||{})[service.name]||'');
      if(normalizedText(original)!==normalizedText(rendered))mismatches.push({sourceDate:date,service:service.name,source:normalizedText(original),effective:normalizedText(rendered)});
    });
  });
  const temperatureRow=7+services.length,nightRow=temperatureRow+1;
  add(temperatureRow,0,'Temperature monitoring — additional day task (record on log sheets)',rows[temperatureRow]?.[0]);
  add(nightRow,0,'Night Shift',rows[nightRow]?.[0]);
  dates.forEach((date,columnIndex)=>{
    const temp=String((week.temperature||{})[date]||'').split(' · ').filter(Boolean).join(' ');
    add(temperatureRow,columnIndex+1,temp,rows[temperatureRow]?.[columnIndex+1]);
    add(nightRow,columnIndex+1,(week.night||{})[date]||'',rows[nightRow]?.[columnIndex+1]);
  });
  if(recordKey!==week.weekStart)mismatches.push({recordKey,expectedExactMondayKey:week.weekStart});
  if(Object.keys(roster.assignments||{}).some(date=>!dates.includes(date)))mismatches.push({unexpectedAssignmentDates:Object.keys(roster.assignments||{}).filter(date=>!dates.includes(date))});
  if(roster.weekStart!==week.weekStart)mismatches.push({recordWeekStart:roster.weekStart,displayedWeekStart:week.weekStart});
  return {label,sheet:sheet.sheet,weekStart:week.weekStart,dates,services:services.length,mismatchCount:mismatches.length,mismatches:mismatches.slice(0,120),exactRecordKey:recordKey};
}
function staffNameOccurrences(text,staffRows){
  const found=[];
  staffRows.forEach(person=>{
    const token=normalizedText(person.name);if(!token)return;
    let from=0,at;
    while((at=text.indexOf(token,from))>=0){found.push({at,name:person.name});from=at+token.length;}
  });
  return found.sort((a,b)=>a.at-b.at);
}
function compareNameSequence(text,expected,staffRows,label){
  const actual=staffNameOccurrences(text,staffRows).map(item=>item.name);
  const normalizedExpected=expected.map(normalizedText),normalizedActual=actual.map(normalizedText);
  return {label,expected:normalizedExpected,actual:normalizedActual,matches:JSON.stringify(normalizedExpected)===JSON.stringify(normalizedActual)};
}
function verifyMonthlyPdf(pdf,source,label){
  const text=normalizedText(pdf.text),mismatches=[],staffRows=source.staff||[];
  const title='Working Plan — '+(source.meta?.period||source.label||'');
  if(!text.includes(normalizedText(title)))mismatches.push({missingTitle:title});
  if(!text.includes('DRAFT — for review, not yet published'))mismatches.push({missingDraftNotice:true});
  const firstStaff=staffRows.length?text.indexOf(normalizedText(staffRows[0].name)):-1;
  const datesRegion=text.slice(Math.max(0,text.indexOf('Names')),firstStaff<0?undefined:firstStaff);
  const headerDates=datesRegion.match(/(?:^| )([0-9]{1,2})(?= |$)/g)||[];
  const expectedDateCount=(source.dates||[]).length;
  if(headerDates.length<expectedDateCount)mismatches.push({headerDatesFound:headerDates.length,expectedDateCount});
  const rowChecks=[],namesStart=Math.max(0,text.indexOf('Names'));
  const footerCandidates=['Keys','Staff contacts','Prepared by'].map(marker=>text.indexOf(marker,namesStart)).filter(pos=>pos>=0);
  const footerStart=footerCandidates.length?Math.min(...footerCandidates):text.length;
  const staffStarts=staffRows.map(person=>({name:person.name,at:text.indexOf(normalizedText(person.name),namesStart)}))
    .filter(item=>item.at>=0&&item.at<footerStart).sort((a,b)=>a.at-b.at);
  staffRows.forEach((person,index)=>{
    const name=normalizedText(person.name),start=text.indexOf(name,namesStart);
    if(start<0||start>=footerStart){mismatches.push({staff:person.name,missing:true});return;}
    const next=staffStarts.find(item=>item.at>start);
    const end=next?next.at:footerStart;
    const rowText=text.slice(start+name.length,end);
    const tokens=rowText.match(/\b(?:2C|DN|OFF|UO|AL|ML|PL|SL|CL|AA|H|WD|MS|BE|TR|D|N|RBW)\b/g)||[];
    const expected=(person.codes||[]).filter(Boolean).map(normalizedText);
    const matches=JSON.stringify(tokens)===JSON.stringify(expected);
    rowChecks.push({staff:person.name,expectedCodes:expected,actualCodes:tokens,matches});
    if(!matches)mismatches.push({staff:person.name,expectedCodes:expected,actualCodes:tokens});
  });
  return {label,pages:pdf.pages,title:pdf.info.Title||'',creationDate:pdf.info.CreationDate||'',modificationDate:pdf.info.ModDate||'',textLength:pdf.text.length,
    mismatchCount:mismatches.length,mismatches:mismatches.slice(0,80),staffRows:rowChecks};
}
function verifyWeeklyPlanDuties(week,planByMonth,label){
  const mismatches=[];
  (week.dates||[]).forEach(date=>{
    const plan=planByMonth[date.slice(0,7)];
    if(!plan){mismatches.push({date,missingPlanMonth:date.slice(0,7)});return;}
    const dayIndex=(plan.dates||[]).indexOf(date);
    if(dayIndex<0){mismatches.push({date,missingDateInPlan:true});return;}
    const rows=plan.staff||[];
    const expectedDay=rows.filter(row=>{
      const onLeave=(seed.leaves||[]).some(leave=>leave.staffId===row.id&&!/declin|reject/i.test(leave.status||'')&&date>=leave.from&&date<=leave.to);
      const inTraining=(seed.trainings||[]).some(training=>training&&(training.attendees||[]).includes(row.id)&&!training.deleted&&!/^(cancelled|canceled|postponed)$/i.test(training.status||'')&&training.start&&date>=training.start&&date<=String(training.end||training.start));
      return !onLeave&&!inTraining&&['D','DN'].includes((row.codes||[])[dayIndex]);
    }).map(row=>row.name);
    const actualDay=(week.dayDuty||{})[date]||[];
    const sortedNames=names=>names.map(normalizedText).sort((a,b)=>a.localeCompare(b));
    if(JSON.stringify(sortedNames(expectedDay))!==JSON.stringify(sortedNames(actualDay)))mismatches.push({date,kind:'day-duty',expected:expectedDay,actual:actualDay});
    const expectedNight=rows.filter(row=>{
      const onLeave=(seed.leaves||[]).some(leave=>leave.staffId===row.id&&!/declin|reject/i.test(leave.status||'')&&date>=leave.from&&date<=leave.to);
      const inTraining=(seed.trainings||[]).some(training=>training&&(training.attendees||[]).includes(row.id)&&!training.deleted&&!/^(cancelled|canceled|postponed)$/i.test(training.status||'')&&training.start&&date>=training.start&&date<=String(training.end||training.start));
      return !onLeave&&!inTraining&&['N','DN'].includes((row.codes||[])[dayIndex]);
    }).map(row=>row.name);
    const actualNight=(week.night||{})[date]||'';
    if(JSON.stringify(sortedNames(expectedNight))!==JSON.stringify(sortedNames(actualNight?[actualNight]:[])))mismatches.push({date,kind:'night-duty',expected:expectedNight,actual:actualNight});
  });
  return {label,mismatchCount:mismatches.length,mismatches:mismatches.slice(0,100)};
}
function verifyWeeklyPdf(pdf,week,label){
  const text=normalizedText(pdf.text),mismatches=[],staffRows=staff;
  const start=new Date(week.weekStart+'T12:00:00Z'),shortMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const expectedTitle='Weekly Unit Roster — Week of '+start.getUTCDate()+' '+shortMonths[start.getUTCMonth()]+' '+start.getUTCFullYear();
  if(!text.includes(normalizedText(expectedTitle)))mismatches.push({missingTitle:expectedTitle});
  if(!text.includes('SYNTHETIC QA HOLIDAY (NOT AN OFFICIAL NOTICE)'))mismatches.push({missingSyntheticHolidayLabel:true});
  const headerStart=text.indexOf('Unit / Day'),firstService=text.indexOf(normalizedText(week.services?.[0]?.name||''),headerStart);
  const header=text.slice(Math.max(0,headerStart),firstService<0?undefined:firstService);
  (week.dates||[]).forEach(date=>{
    const d=new Date(date+'T12:00:00Z'),day=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][(d.getUTCDay()+6)%7];
    if(!header.includes(day+' '+d.getUTCDate()))mismatches.push({missingHeaderDate:date,expected:day+' '+d.getUTCDate()});
  });
  if(!text.includes('SATURDAY')||!text.includes('SUNDAY'))mismatches.push({missingWeekendLabels:true});
  const serviceRows=[];
  (week.services||[]).forEach((service,index)=>{
    const marker=normalizedText(service.name),start=text.indexOf(marker),next=(week.services[index+1]&&text.indexOf(normalizedText(week.services[index+1].name),start+marker.length));
    const end=next>=0?next:text.indexOf('Temperature monitoring',start);
    const section=text.slice(start+marker.length,end<0?text.length:end);
    const expected=[];
    (week.dates||[]).forEach(date=>{
      const day=new Date(date+'T12:00:00Z').getUTCDay(),unit=!!(week.weekend||{})[date]||day===0||day===6;
      if(unit){if(index===0)expected.push(...(((week.dayDuty||{})[date]||[])));}
      else if(((week.alloc||{})[date]||{})[service.name])expected.push(week.alloc[date][service.name]);
    });
    const check=compareNameSequence(section,expected,staffRows,'service/'+service.name);
    serviceRows.push(check);if(!check.matches)mismatches.push(check);
  });
  const tempStart=text.indexOf('Temperature monitoring'),nightStart=text.indexOf('Night Shift',tempStart);
  const nightEnd=text.indexOf('Prepared by',nightStart);
  const tempSection=text.slice(tempStart,nightStart<0?text.length:nightStart);
  const nightSection=text.slice(nightStart,nightEnd<0?text.length:nightEnd);
  const expectedTemperature=(week.dates||[]).flatMap(date=>String((week.temperature||{})[date]||'').split(' · ').filter(Boolean));
  const expectedNight=(week.dates||[]).map(date=>(week.night||{})[date]||'').filter(Boolean);
  const temperatureCheck=compareNameSequence(tempSection,expectedTemperature,staffRows,'temperature-monitoring');
  const nightCheck=compareNameSequence(nightSection,expectedNight,staffRows,'night-shift');
  if(!temperatureCheck.matches)mismatches.push(temperatureCheck);
  if(!nightCheck.matches)mismatches.push(nightCheck);
  (week.dates||[]).forEach(date=>{if(!text.includes(String(new Date(date+'T12:00:00Z').getUTCDate())))mismatches.push({missingDayNumber:date});});
  return {label,pages:pdf.pages,title:pdf.info.Title||'',creationDate:pdf.info.CreationDate||'',modificationDate:pdf.info.ModDate||'',textLength:pdf.text.length,
    serviceRows,temperature:temperatureCheck,night:nightCheck,mismatchCount:mismatches.length,mismatches:mismatches.slice(0,100)};
}
const staff=[
  {id:'demo-staff-01',name:'Alexandra Synthetic Longname',role:'Laboratory Manager',duty:'manager',post:'Synthetic laboratory manager',sex:'Other',dob:'1990-01-01',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'manager',nightPref:'no',maxNights:0,maxConsecN:0,status:'active',joinDate:'2020-01-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-02',name:'Jordan Example-Surname With-Hyphen',role:'Laboratory Technologist',duty:'qualityManager',post:'Synthetic quality lead',sex:'Other',dob:'1991-02-02',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'normal',nightPref:'yes',maxNights:8,maxConsecN:2,status:'active',joinDate:'2020-02-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-03',name:'Samira Synthetic Example Person',role:'Laboratory Technologist',duty:'safetyOfficer',post:'Synthetic safety lead',sex:'Other',dob:'1992-03-03',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'normal',nightPref:'yes',maxNights:8,maxConsecN:2,status:'active',joinDate:'2020-03-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-04',name:'Taylor Sample-Only Longlastname',role:'Laboratory Technologist',post:'Synthetic bench lead',sex:'Other',dob:'1993-04-04',phone:'0000000000',email:'qa@example.invalid',contract:'contractual',pattern:'normal',nightPref:'yes',maxNights:6,maxConsecN:2,status:'active',joinDate:'2020-04-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-05',name:'Morgan Example Longname',role:'Laboratory Technologist',post:'Synthetic weekend cover',sex:'Other',dob:'1994-05-05',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'weekendonly',weekendOnly:true,weekendPattern:'DN',nightPref:'yes',maxNights:8,maxConsecN:2,status:'active',joinDate:'2020-05-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-06',name:'Riley Synthetic Staff Member',role:'Laboratory Technologist',post:'Synthetic bench colleague',sex:'Other',dob:'1995-06-06',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'normal',nightPref:'yes',maxNights:6,maxConsecN:2,status:'active',joinDate:'2020-06-01',note:'Synthetic browser-test record.'},
  {id:'demo-staff-07',name:'Casey Example Long-Surname',role:'Laboratory Technologist',post:'Synthetic bench colleague',sex:'Other',dob:'1996-07-07',phone:'0000000000',email:'qa@example.invalid',contract:'statute',pattern:'normal',nightPref:'yes',maxNights:6,maxConsecN:2,status:'active',joinDate:'2020-07-01',note:'Synthetic browser-test record.'}
];
const services=[
  {id:'demo-svc-1',name:'Reception',code:'REC',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-2',name:'Phlebotomy',code:'PHL',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-3',name:'Hematology',code:'HAE',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-4',name:'Biochemistry',code:'BIO',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-5',name:'Serology',code:'SER',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-6',name:'Parasitology',code:'PAR',min:1,note:'Synthetic duty fixture.'},
  {id:'demo-svc-7',name:'TB/Molecular',code:'TBM',min:1,note:'Synthetic duty fixture.'}
];
const weekdayOffById={'demo-staff-02':3,'demo-staff-03':2,'demo-staff-04':4,'demo-staff-06':5,'demo-staff-07':1};
function planForMonth(key){
  const dates=monthDates(key),codesFor=person=>dates.map((day,j)=>{
    const dow=new Date(day+'T12:00:00Z').getUTCDay();
    /* This is an explicit, synthetic presentation fixture, not the plan generator.
       Weekends follow the documented one-person day+night pattern; weekdays have
       one rotating bench-technologist rest day, with the manager on reserve. */
    if(dow===0||dow===6)return person.id==='demo-staff-05'?'DN':'OFF';
    if(day==='2026-10-23')return person.id==='demo-staff-02'?'N':person.id==='demo-staff-03'?'D':'OFF';
    if(person.id==='demo-staff-01')return 'D';
    if(person.id==='demo-staff-05')return 'OFF';
    if(person.id==='demo-staff-04'&&['2026-10-26','2026-10-27','2026-10-28'].includes(day))return 'AL';
    if(person.id==='demo-staff-03'&&day==='2026-10-09')return 'UO';
    if(person.id==='demo-staff-04'&&day==='2026-10-13')return 'TR';
    if(person.id==='demo-staff-06'&&day==='2026-10-16')return '2C';
    if(weekdayOffById[person.id]===dow)return 'OFF';
    return 'D';
  });
  return {dates,staff:staff.map(person=>({id:person.id,name:person.name,codes:codesFor(person)})),
    meta:{period:new Date(key+'-01T12:00:00Z').toLocaleString('en-US',{month:'long',timeZone:'UTC'})+' '+key.slice(0,4),fy:'2026/2027',date:key+'-01',official:false,draft:true,label:'Synthetic QA draft · not approved'}};
}
const pbfQuestions=[
  ['syn-q1','quality','Synthetic QC records reviewed',5],['syn-q2','quality','Synthetic corrective actions tracked',3],
  ['syn-q3','tat','Synthetic referral turnaround recorded',3.5],['syn-q4','tat','Synthetic sample dispatch recorded',2],
  ['syn-q5','stock','Synthetic tracer stock reviewed',2],['syn-q6','stock','Synthetic lot records reviewed',2],
  ['syn-q7','data','Synthetic reporting completeness reviewed',3],['syn-q8','hr','Synthetic competency records current',2.5],
  ['syn-q9','infra','Synthetic maintenance record reviewed',2]
].map(([id,domain,text,max],i)=>({id,domain,text,max,active:true,order:(i+1)*10}));
const reportingMonths={};
const blood={};
for(const [i,group] of ['A-','A+','AB-','AB+','B-','B+','O-','O+'].entries())
  blood[group]={open:6+i,req:5+i,recv:4+i,used:3+i,expired:0,returned:0};
reportingMonths['2026-09']={month:'2026-09',meta:{monthName:'September',year:'2026',fy:'2026/2027',district:'Synthetic District',sector:'Synthetic Sector',service:'Laboratory',charge:'Synthetic QA Preparer',qualification:'Synthetic QA fixture',sentDate:'2026-10-05'},
  values:{m1:{pos:4,neg:32,a0:12,a1:24},r1:{pos:2,neg:20,a0:8,a1:14},b1:{total:9},x64:{pos:1,neg:7,a0:3,a1:5}},blood,notes:'Synthetic preview values only.',sourceReview:[]};
const storeText=fs.readFileSync(path.join(ROOT,'assets/js/core/store.js'),'utf8');
const normalizeText=storeText.slice(storeText.indexOf('function normalize(db){'),storeText.indexOf('\nfunction load(){'));
const migrationFlags=[...normalizeText.matchAll(/!db\.meta\.([A-Za-z0-9_]+)/g)].map(match=>match[1]);
const meta=Object.fromEntries([...new Set(migrationFlags)].map(flag=>[flag,true]));
Object.assign(meta,{version:6,schema:6,planArchiveStamps:{},seeded:true,created:'2026-10-20',appVersion:'6.9.273',
  provenance:'Synthetic browser QA fixtures only.',pbfQ66:true,pbfQ692:true,pbfMarks694:true,
  pbfAssessor692:true,pbfVisitsSeeded:true,pbfScheduleSeeded:true,patientNamesMasked:true,
  themeChosen:true,reportingV691:true});
const seed={
  meta,
  settings:{hospital:'Ruli District Hospital',dept:'Laboratory Department',labName:'Ruli District Hospital Laboratory',email:'qa@example.invalid',phone:'000-000-0000',
    fyStart:'july',fyLabel:'2026/2027',nightStaffPerShift:1,minStaffPerWeekend:2,manifestPrefix:'SYN',samplePrefix:'SYN',prepared:'Synthetic QA Preparer',preparedRole:'Synthetic QA role',
    verified:'Synthetic QA Verifier',verifiedRole:'Synthetic QA role',approved:'Synthetic QA Approver',approvedRole:'Synthetic QA role',theme:'porcelain',density:'comfortable',lang:'en',
    tat:{'Synthetic Assay':3,default:3},cloud:{enabled:false,endpoint:'',anonKey:'',email:'',password:'',anonAuth:false,live:false,pollMs:2500,pushMs:700,mode:'push-pull'},features:{qc:true,pbf:true,equipment:true,cloud:false}},
  staff,
  catalog:{hospitals:[{id:'demo-hospital-1',name:'Synthetic Reference Laboratory',type:'Reference'},{id:'demo-hospital-2',name:'Synthetic Regional Hospital',type:'Hospital'}],
    tests:[{id:'demo-test-1',name:'Synthetic Assay',cat:'General',code:'SYN',tat:3},{id:'demo-test-2',name:'Synthetic Culture',cat:'General',code:'SCU',tat:5}],
    consumables:[{id:'demo-cons-1',name:'Synthetic Reagent Kit',unit:'kits',threshold:10,ageGroup:false,linked:false},{id:'demo-cons-2',name:'Synthetic Control Vials',unit:'vials',threshold:8,ageGroup:false,linked:false}],
    healthCenters:[{id:'demo-hc-1',name:'Synthetic Centre Alpha'},{id:'demo-hc-2',name:'Synthetic Centre Beta'},{id:'demo-hc-3',name:'Synthetic Centre Gamma'},{id:'demo-hc-4',name:'Synthetic Centre Delta'}]},
  samples:[
    {id:'demo-sample-1',sampleId:'SYN-2026-001',patientName:'Synthetic Patient Alpha',patientId:'SYNTH-001',dob:'1990-01-01',sex:'Other',test:'Synthetic Assay',hospital:'Synthetic Reference Laboratory',healthFacility:'Ruli District Hospital',district:'Synthetic District',collectionDate:'2026-10-16',sentDate:'2026-10-17',transporter:'Synthetic Courier',status:'Pending',resultDate:null,barcode:'SYN-2026-001',notes:'Synthetic pending referral.',manifestId:'demo-manifest-1',priority:'Routine'},
    {id:'demo-sample-2',sampleId:'SYN-2026-002',patientName:'Synthetic Patient Beta',patientId:'SYNTH-002',dob:'1988-02-02',sex:'Other',test:'Synthetic Culture',hospital:'Synthetic Regional Hospital',healthFacility:'Ruli District Hospital',district:'Synthetic District',collectionDate:'2026-10-14',sentDate:'2026-10-15',transporter:'Synthetic Courier',status:'Resulted',resultDate:'2026-10-19',barcode:'SYN-2026-002',notes:'Synthetic completed referral.',manifestId:null,priority:'STAT'}
  ],
  manifests:[{id:'demo-manifest-1',manifestId:'SYN-2026-10-A001',createdAt:'2026-10-17T09:00:00Z',samples:['demo-sample-1'],status:'Open',testingHospital:'Synthetic Reference Laboratory',title:'Synthetic daily dispatch',type:'routine'}],
  trainings:[
    {id:'demo-training-1',title:'Synthetic Laboratory Quality Workshop',trainer:'Synthetic Trainer',organizer:'Synthetic Training Institute',fundingPartner:'Synthetic Grant',location:'Synthetic Training Hall',start:'2026-09-10',end:'2026-09-12',status:'completed',completionDate:'2026-09-12',attendees:['demo-staff-02','demo-staff-03'],certificateGiven:true,certificate:'Certificate issued',countsForFifo:true,labTraining:true,note:'Synthetic training record.'},
    {id:'demo-training-2',title:'Synthetic Molecular Methods Course',trainer:'Synthetic Trainer',organizer:'Synthetic Training Institute',fundingPartner:'Synthetic Grant',location:'Synthetic Training Hall',start:'2026-11-20',end:'2026-11-22',status:'scheduled',attendees:['demo-staff-02'],certificateGiven:false,certificate:'',countsForFifo:true,labTraining:true,note:'Synthetic upcoming training record.'},
    {id:'demo-training-3',title:'Synthetic Hematology Refresher',trainer:'Synthetic Trainer',organizer:'Synthetic Training Institute',fundingPartner:'Synthetic Grant',location:'Synthetic Training Hall',start:'2026-10-13',end:'2026-10-13',status:'completed',completionDate:'2026-10-13',attendees:['demo-staff-04'],certificateGiven:false,certificate:'',countsForFifo:true,labTraining:true,note:'Synthetic completion aligned with the plan training code.'}
  ],
  trainingExpenses:[{id:'demo-ledger-1',title:'Synthetic Laboratory Quality Workshop',organizer:'Synthetic Training Institute',location:'Synthetic Training Hall',start:'2026-09-10',end:'2026-09-12',linkedTraining:'demo-training-1',attendees:['demo-staff-02','demo-staff-03'],expenses:[{id:'demo-expense-1',cat:'Transport',desc:'Synthetic transport',amount:24000,date:'2026-09-10'},{id:'demo-expense-2',cat:'Meals',desc:'Synthetic meals',amount:12000,date:'2026-09-11'}],reimbursements:[{id:'demo-reimb-1',amount:30000,date:'2026-09-25',source:'Synthetic Grant',note:'Synthetic reimbursement record.'}],note:'Synthetic training finance record.'}],
  leaves:[{id:'demo-leave-1',staffId:'demo-staff-04',type:'AL',from:'2026-10-26',to:'2026-10-28',backOn:'2026-10-29',fy:'2026/2027',chargedFy:'2026/2027',status:'Approved',note:'Synthetic annual-leave fixture.'},{id:'demo-leave-2',staffId:'demo-staff-03',type:'SL',from:'2026-10-21',to:'2026-10-21',backOn:'2026-10-22',fy:'2026/2027',status:'Pending',note:'Synthetic pending leave fixture.'}],
  holidays:[{id:'demo-holiday-1',date:'2026-10-23',name:'Synthetic QA holiday (not an official notice)',official:false}],
  absences:[],offWishes:[],offExceptions:[],
  workingPlans:Object.fromEntries(['2026-02','2026-04','2026-10','2026-11','2026-12','2028-02'].map(key=>[key,{primary:planForMonth(key),versions:[]} ])),
  unitRosters:{[WEEKLY_FIXTURE_START]:{weekStart:WEEKLY_FIXTURE_START,assignments:{
    /* Exact Monday-start key: 18 Oct is Sunday in the preceding week. Every
       populated weekday, deliberate blank, public holiday and weekend is a
       synthetic source record; no neighboring-key fallback is part of the test. */
    '2026-10-19':{Reception:staff[3].name,Phlebotomy:staff[1].name,Hematology:staff[2].name,
      Biochemistry:staff[5].name},
    '2026-10-20':{Reception:staff[1].name,Phlebotomy:staff[3].name,Hematology:staff[5].name,
      Biochemistry:staff[6].name},
    '2026-10-21':{Reception:staff[6].name,Hematology:staff[3].name,Biochemistry:staff[5].name,
      Parasitology:staff[5].name,'TB/Molecular':staff[5].name},
    '2026-10-22':{Reception:staff[2].name,Phlebotomy:staff[5].name,Hematology:staff[6].name,
      Biochemistry:staff[1].name}},
    night:{},overrides:{'2026-10-19':{Reception:{by:'Synthetic Admin',at:'2026-10-20T12:00:00Z',why:'Synthetic QA recorded override.'}}},orientation:{}},
    '2026-10-26':{weekStart:'2026-10-26',assignments:{
      '2026-10-26':{Reception:staff[1].name,Phlebotomy:staff[2].name,Hematology:staff[5].name},
      '2026-10-27':{Reception:staff[6].name,Phlebotomy:staff[1].name,Biochemistry:staff[5].name},
      '2026-10-28':{Reception:staff[2].name,Phlebotomy:staff[6].name,Biochemistry:staff[5].name},
      '2026-10-29':{Reception:staff[6].name,Phlebotomy:staff[1].name,Hematology:staff[2].name,Biochemistry:staff[5].name},
      '2026-10-30':{Reception:staff[3].name,Phlebotomy:staff[6].name,Hematology:staff[1].name,Biochemistry:staff[2].name}},
      night:{},overrides:{},orientation:{}}
  },
  services,
  suppliers:[{id:'demo-supplier-1',name:'Synthetic Supplier Alpha',leadDays:8,fillRate:92,priceVariance:1.5,region:'Synthetic Region',rating:92}],
  stock:{batches:[{id:'demo-lot-1',cid:'demo-cons-1',ageGroup:null,qty:22,received:'2026-09-01',expiry:'2026-11-30',note:'Synthetic in-date lot.'},{id:'demo-lot-2',cid:'demo-cons-1',ageGroup:null,qty:5,received:'2026-06-01',expiry:'2026-10-25',note:'Synthetic near-expiry lot.'},{id:'demo-lot-3',cid:'demo-cons-2',ageGroup:null,qty:2,received:'2026-09-15',expiry:'2027-01-20',note:'Synthetic low-stock lot.'}],entries:[{id:'demo-stock-entry-1',cid:'demo-cons-1',date:'2026-09-01',type:'received',qty:30,batch:'demo-lot-1',expiry:'2026-11-30',note:'Synthetic receipt.'},{id:'demo-stock-entry-2',cid:'demo-cons-1',date:'2026-10-16',type:'used',qty:8,batch:'demo-lot-1',note:'Synthetic use.'},{id:'demo-stock-entry-3',cid:'demo-cons-2',date:'2026-09-15',type:'received',qty:5,batch:'demo-lot-3',expiry:'2027-01-20',note:'Synthetic receipt.'}]},
  eqa:[{id:'demo-eqa-1',code:'Synthetic Q1 2026/27',program:'Hematology',scoring:'SD',delivered:'2026-08-10',tested:'2026-08-12',reported:'2026-08-13',scorePublished:'2026-08-20',score:0.6,scorePercent:null,analytes:{WBC:0.4,RBC:0.7,HCT:0.5},overall:'Pass',note:'Synthetic proficiency-testing result.'},{id:'demo-eqa-2',code:'Synthetic Q2 2026/27',program:'Biochemistry',scoring:'%',delivered:'2026-10-10',tested:'2026-10-12',reported:'2026-10-13',scorePublished:'2026-10-18',score:null,scorePercent:96,analytes:{Glucose:96,Creatinine:97},overall:'Pass',note:'Synthetic proficiency-testing result.'}],
  equipment:[{id:'demo-equipment-1',name:'Synthetic Chemistry Analyzer',model:'Synthetic Model A',manufacturer:'Synthetic Vendor',serial:'SYN-EQ-001',location:'Synthetic Chemistry Bench',role:'primary',status:'operational',uptime:98.5,lastPM:'2026-09-01',nextPM:'2026-11-14',pmIntervalDays:180,downtime:[{date:'2026-09-05',type:'Breakdown',hours:3,note:'Synthetic downtime event.'}],services:[{id:'demo-maint-1',date:'2026-09-01',type:'Preventive maintenance',kind:'preventive',hours:1,by:'Synthetic Technician',note:'Synthetic maintenance record.'}]},{id:'demo-equipment-2',name:'Synthetic Backup Analyzer',model:'Synthetic Model B',manufacturer:'Synthetic Vendor',serial:'SYN-EQ-002',location:'Synthetic Equipment Store',role:'backup',status:'standby',uptime:100,lastPM:'2026-09-02',nextPM:'2027-03-01',pmIntervalDays:180,downtime:[],services:[]}],
  sops:[{id:'demo-sop-1',code:'SYN-SOP-001',title:'Synthetic sample handling procedure',name:'Synthetic sample handling procedure',section:'Synthetic pre-examination',version:'1.0',status:'Approved',owner:'Synthetic QA Owner',effective:'2026-09-01',review:'2027-09-01',due:'No',notes:'Synthetic procedure record.'}],
  sopIssueActions:[],incidents:[{id:'demo-incident-1',code:'SYN-NC-001',title:'Synthetic temperature-monitoring review',type:'Non-conformance',opened:'2026-10-02',due:'2026-10-31',status:'Open',severity:'Minor',owner:'Synthetic Quality Lead',area:'Synthetic storage',description:'Synthetic quality record.',correctiveAction:'Synthetic action under review.'}],
  checklist:[{id:'demo-check-1',section:'Synthetic document control',item:'Synthetic controlled procedure current',done:true,weight:1},{id:'demo-check-2',section:'Synthetic equipment records',item:'Synthetic maintenance entry reviewed',done:false,weight:1}],
  competency:[{id:'demo-competency-1',staffId:'demo-staff-02',testCode:'SYN',level:'full',expires:'2027-09-01',assessor:'Synthetic QA Assessor',assessed:'2026-09-01'}],
  qc:{analytes:[{key:'demo-qc-1',name:'Synthetic control',analyzer:'Synthetic Chemistry Analyzer',unit:'arbitrary units',target:5,sd:0.5}],runs:{'demo-qc-1':{points:[{date:'2026-09-01',value:5.1},{date:'2026-09-08',value:4.8},{date:'2026-09-15',value:5.2}]}}},
  sessions:[],loginHistory:[{id:'demo-login-1',user:'synthetic-admin',ok:true,ts:'2026-10-20T08:00:00Z',device:'Synthetic QA browser',where:'Local synthetic test'}],
  audit:[{id:'demo-audit-1',ts:'2026-10-20T08:00:00Z',actor:'Synthetic Admin',role:'Admin',action:'qa.synthetic.fixture',entity:'system',entityId:'browser-qa',detail:'Synthetic-only browser QA fixture initialized.'}],
  notifications:[],notifRead:[],trainingOrganizers:['Synthetic Training Institute'],pbfDomains:[{key:'quality',label:'Quality management',weight:20},{key:'tat',label:'Turnaround & referral',weight:20},{key:'stock',label:'Commodity security',weight:15},{key:'data',label:'Data quality & reporting',weight:15},{key:'hr',label:'Staffing & competency',weight:15},{key:'infra',label:'Infrastructure & safety',weight:15}],
  pbfQuestions,pbfAssessors:['Synthetic QA Assessor'],pbfVisits:[
    {id:'demo-pbf-1',hcName:'Synthetic Centre Alpha',quarter:'Q1',fy:'2026/2027',date:'2026-09-12',submitted:'2026-09-12',assessor:'Synthetic QA Assessor',answers:Object.fromEntries(pbfQuestions.map((q,i)=>[q.id,i%3===0?q.max:Math.max(0,q.max-0.5)])),qids:pbfQuestions.map(q=>q.id),qmax:Object.fromEntries(pbfQuestions.map(q=>[q.id,q.max])),pending:false,confirmed:true},
    {id:'demo-pbf-2',hcName:'Synthetic Centre Beta',quarter:'Q1',fy:'2026/2027',date:'2026-09-15',submitted:'2026-09-15',assessor:'Synthetic QA Assessor',answers:{},pending:true,confirmed:true},
    // These four names mirror the app's built-in confirmed-visit baseline. Supplying
    // explicit synthetic-browser placeholders prevents the route from auto-inserting
    // baseline visits while the read-only screen is being characterized.
    ...['Coko HC','Minazi HC','Rwankuba HC','Muhondo HC'].map((hcName,i)=>({id:'demo-app-baseline-'+(i+1),hcName,quarter:'Q1',fy:'2026/2027',date:'',assessor:'Synthetic QA Assessor',answers:{},qids:[],qmax:{},pending:true,confirmed:true,note:'App baseline placeholder in isolated synthetic QA fixture; not a test result.'}))
  ],pbfSchedule:[{id:'demo-pbf-schedule-1',hcName:'Synthetic Centre Delta',quarter:'Q2',fy:'2026/2027',plannedDate:'2026-11-15',status:'scheduled',assessor:'Synthetic QA Assessor'},
    ...['Coko HC','Minazi HC','Rwankuba HC','Muhondo HC'].map((hcName,i)=>({id:'demo-app-baseline-schedule-'+(i+1),hcName,quarter:'Q1',fy:'2026/2027',plannedDate:'',status:'visited',visitId:'demo-app-baseline-'+(i+1),assessor:'Synthetic QA Assessor'}))],pbf:[],
  reporting:{lines:[],months:reportingMonths,renames:{},unmatched:{}},
  leavePlans:{fy:'2026/2027'},swaps:[],versions:[],savedViews:[],coldChain:[],stockEntriesMeta:{},
  unitRosterMeta:{},travelClearances:[]
};
const travelFixtures=[{id:'demo-travel-1',purpose:'Synthetic specimen transport training',traveller:'Alexandra Synthetic',origin:'Synthetic District Laboratory',destination:'Synthetic Regional Centre',start:'2026-10-25',end:'2026-10-26',cost:18000,expectedReimbursement:15000,actualReimbursement:12000,note:'Synthetic travel clearance only.'}];

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon','.webmanifest':'application/manifest+json; charset=utf-8'};
function localAuthSource(source){
  const start=source.indexOf('const USERS=[');
  if(start<0)throw new Error('Could not locate the local authentication catalog for synthetic replacement.');
  const end=source.indexOf('];',start);
  if(end<0)throw new Error('Could not locate the end of the local authentication catalog.');
  const safe="const USERS=[{id:'visual-synthetic-admin',name:'Synthetic Admin',role:'Admin',username:'synthetic-admin',passHash:'',email:'',staffId:'demo-staff-01',title:'Synthetic QA',twoFactor:false}];";
  return source.slice(0,start)+safe+source.slice(end+2);
}
function staticServer(){
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    let pathname;
    try{pathname=decodeURIComponent(url.pathname);}catch(_){res.writeHead(400).end('Bad request');return;}
    if(pathname==='/')pathname='/index.html';
    const send=(body,type,status=200)=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff'});res.end(body);};
    if(pathname==='/index.html'){
      let html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
      html=html.replace(/(<meta name="lab-auth-provider" content=")[^"]+("\s*>)/,'$1local$2');
      send(html,'text/html; charset=utf-8');return;
    }
    if(pathname==='/assets/js/core/seed.js'){
      send('window.LS_SEED='+JSON.stringify(seed)+';','text/javascript; charset=utf-8');return;
    }
    if(pathname==='/assets/js/core/auth.js'){
      send(localAuthSource(fs.readFileSync(path.join(ROOT,'assets/js/core/auth.js'),'utf8')),'text/javascript; charset=utf-8');return;
    }
    if(pathname==='/assets/js/core/shared.js'){
      send('window.LS_SHARED={};','text/javascript; charset=utf-8');return;
    }
    if(pathname==='/__qa/axe.min.js'){
      send(fs.readFileSync(AXE_PATH),'text/javascript; charset=utf-8');return;
    }
    if(pathname==='/assets/data/plan-archive.js'){
      send('window.LS_PLAN_ARCHIVE={};','text/javascript; charset=utf-8');return;
    }
    if(pathname.startsWith('/assets/data/')){send('Not found','text/plain; charset=utf-8',404);return;}
    const file=path.resolve(ROOT,'.'+pathname);
    if(!file.startsWith(ROOT+path.sep)){send('Not found','text/plain; charset=utf-8',404);return;}
    let body;try{body=fs.readFileSync(file);}catch(_){send('Not found','text/plain; charset=utf-8',404);return;}
    send(body,mime[path.extname(file).toLowerCase()]||'application/octet-stream');
  });
  return server;
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitForBoot(page){
  await page.waitForLoadState('load').catch(()=>{});
  for(let attempt=0;attempt<40;attempt++){
    const ready=await page.evaluate(()=>!!(window.LSU&&window.LS&&window.LS.auth&&window.LS.shell&&window.LS.store&&window.__lsBooted===true));
    if(ready)return;
    await page.waitForTimeout(100);
  }
  throw new Error('The application did not finish its local synthetic boot sequence.');
}
const viewportMatrix=[
  {name:'mobile-320x568',width:320,height:568,mobile:true},
  {name:'mobile-360x800',width:360,height:800,mobile:true},
  {name:'mobile-390x844',width:390,height:844,mobile:true},
  {name:'mobile-412x915',width:412,height:915,mobile:true},
  {name:'tablet-768x1024-portrait',width:768,height:1024,mobile:false},
  {name:'tablet-1024x768-landscape',width:1024,height:768,mobile:false},
  {name:'desktop-1280x720',width:1280,height:720,mobile:false},
  {name:'desktop-1366x768',width:1366,height:768,mobile:false},
  {name:'desktop-1440x900',width:1440,height:900,mobile:false},
  {name:'desktop-1536x864',width:1536,height:864,mobile:false},
  {name:'desktop-1920x1080',width:1920,height:1080,mobile:false},
  {name:'mobile-landscape-844x390',width:844,height:390,mobile:true},
  {name:'mobile-landscape-915x412',width:915,height:412,mobile:true}
];
const protectedKeys=['workingPlans','unitRosters','trainings','trainingExpenses','trainingOrganizers','pbfQuestions','pbfVisits','pbfSchedule','pbfDomains','leaves','leavePlans','absences','stock','catalog','eqa','equipment','incidents','sops','checklist','competency','qc','samples','manifests','services','reporting','travelClearances','swaps','holidays'];
const modules=[
  ['dash','#/dash','command-center-desktop.png'],['roster','#/roster?tab=grid&month=2026-10','working-plan-desktop.png'],
  ['training','#/training','training-roster-desktop.png'],['quality','#/quality','quality-compliance-desktop.png'],
  ['pbf','#/pbf','pbf-evaluation-desktop.png'],['samples','#/samples','referred-samples-desktop.png'],
  ['stock','#/stock','stock-supplies-desktop.png'],['reports','#/reports?month=2026-09','monthly-reports-desktop.png'],
  ['transfusion','#/transfusion?month=2026-09','blood-transfusion-desktop.png'],['revenue','#/revenue','training-finance-desktop.png'],
  ['leave','#/leave','leave-timeline-desktop.png'],['eqa','#/eqa','eqa-pt-desktop.png'],
  ['equipment','#/equipment','equipment-facilities-desktop.png'],['staff','#/staff','staff-settings-desktop.png'],
  ['security','#/security','security-center-desktop.png'],['design','#/design','design-system-desktop.png'],['roadmap','#/roadmap','modernization-roadmap-desktop.png']
];
async function routeTo(page,hash){
  await page.evaluate(async h=>{history.replaceState(null,'',h);await window.LS.shell.route();},hash);
  await page.waitForTimeout(80);
}
async function metrics(page){
  return page.evaluate(()=>{
    const horizontalDocumentOverflow=document.documentElement.scrollWidth>innerWidth+1;
    const overflowCandidates=horizontalDocumentOverflow?[...document.body.querySelectorAll('*')].map(el=>{
      const r=el.getBoundingClientRect(),s=getComputedStyle(el),clippedBy=[];
      for(let parent=el.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
        const ps=getComputedStyle(parent);if(['auto','scroll','hidden','clip'].includes(ps.overflowX))clippedBy.push({tag:parent.tagName.toLowerCase(),id:parent.id,className:String(parent.className||''),overflowX:ps.overflowX,scrollWidth:parent.scrollWidth,clientWidth:parent.clientWidth});
      }
      return {el,rect:{left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width)},display:s.display,visibility:s.visibility,overflowX:s.overflowX,
        scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,clippedBy,text:(el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,90)};
    }).filter(x=>x.rect.width&&x.rect.right>innerWidth+1&&x.display!=='none'&&x.visibility!=='hidden'):[];
    const describeOverflow=({el,...info})=>({tag:el.tagName.toLowerCase(),id:el.id,className:String(el.className||''),...info});
    const overflowElements=overflowCandidates.slice().sort((a,b)=>b.rect.right-a.rect.right).slice(0,24).map(describeOverflow);
    const unclippedOverflow=overflowCandidates.filter(x=>x.clippedBy.length===0).sort((a,b)=>b.rect.right-a.rect.right).slice(0,15).map(describeOverflow);
    const rootGeometry=horizontalDocumentOverflow?['.app','#content','.content','#page','.page-head','.filters','.bottomnav'].map(sel=>{const el=document.querySelector(sel);if(!el)return {sel,missing:true};const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {sel,className:String(el.className||''),left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,overflowX:s.overflowX};}):[];
    return {viewport:{innerWidth,innerHeight,visualWidth:visualViewport&&visualViewport.width},
      docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,horizontalDocumentOverflow,overflowElements,unclippedOverflow,rootGeometry,
      heading:(document.querySelector('#content h1,#app h1,.page-head h1')||{}).textContent?.trim()||'',
      mainVisible:!!document.querySelector('#content')&&!document.querySelector('#content').hidden,
      route:location.hash,theme:document.documentElement.getAttribute('data-theme'),timing:LS.shell.timings[LS.shell.current()]||null};
  });
}
async function accessibilitySmoke(page){
  return page.evaluate(()=>{
    const visible=el=>{
      if(el.hidden||el.closest('[hidden]'))return false;
      try{if(el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;}catch(_){try{if(el.checkVisibility&&!el.checkVisibility())return false;}catch(__){}}
      for(let node=el;node&&node.nodeType===1;node=node.parentElement){const s=getComputedStyle(node);if(s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse')return false;}
      const r=el.getBoundingClientRect();return r.width>0&&r.height>0;
    };
    const name=el=>{
      const labelledBy=(el.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById(id)?.innerText||'').join(' ').trim();
      return Boolean((el.getAttribute('aria-label')||labelledBy||el.getAttribute('title')||el.innerText||el.value||el.getAttribute('placeholder')||'').trim());
    };
    const buttons=[...document.querySelectorAll('#page button, #navItems button, #bottomNav button')].filter(visible);
    const inputs=[...document.querySelectorAll('#page input, #page select, #page textarea')].filter(visible);
    const unlabeledButtons=buttons.filter(el=>!name(el)).map(el=>({text:(el.innerText||'').trim().slice(0,60),className:String(el.className||''),id:el.id||'',title:el.getAttribute('title')||'',ariaLabel:el.getAttribute('aria-label')||'',parentClass:String(el.parentElement?.className||''),data:Object.fromEntries([...el.attributes].filter(a=>a.name.startsWith('data-')).map(a=>[a.name,a.value]))}));
    const unlabeledInputs=inputs.filter(el=>!name(el)&&!el.labels?.length).map(el=>({type:el.type||el.tagName,id:el.id||'',placeholder:el.placeholder||''}));
    const tables=[...document.querySelectorAll('#page table')].filter(visible).map(t=>({caption:t.querySelector('caption')?.textContent?.trim()||'',rows:t.querySelectorAll('tbody tr').length,headers:t.querySelectorAll('thead th').length,hasScope:[...t.querySelectorAll('th')].some(th=>th.hasAttribute('scope'))}));
    const headings=[...document.querySelectorAll('#page h1,#page h2,#page h3')].filter(visible).map(h=>({level:Number(h.tagName.slice(1)),text:h.textContent.trim().slice(0,100)}));
    const main=document.querySelector('main,[role="main"]');
    return {mainLandmark:!!main,mainLabel:main?.getAttribute('aria-label')||'',headings,tables,visibleButtons:buttons.length,unlabeledButtons,visibleInputs:inputs.length,unlabeledInputs,
      imagesWithoutAlt:[...document.querySelectorAll('#page img:not([alt])')].length,dialogs:[...document.querySelectorAll('[role="dialog"]')].filter(visible).map(el=>({label:el.getAttribute('aria-label')||'',labelledBy:el.getAttribute('aria-labelledby')||'',modal:el.getAttribute('aria-modal')}))};
  });
}
async function runAxe(page,view){
  if(!(await page.evaluate(()=>typeof window.axe==='object'))){
    const localAxeUrl=new URL('/__qa/axe.min.js',page.url()).toString();
    await page.addScriptTag({url:localAxeUrl});
  }
  const result=await page.evaluate(async()=>{
    const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}});
    const describeNode=n=>{
      let el=null;
      for(const selector of n.target||[]){try{el=document.querySelector(selector);if(el)break;}catch(_){}}
      const checks={};
      ['any','all','none'].forEach(key=>{if(n[key]?.length)checks[key]=n[key].map(check=>({message:check.message||'',data:check.data||null}));});
      const labelledBy=el?.getAttribute('aria-labelledby')||'';
      const labelledByParts=labelledBy.split(/\s+/).filter(Boolean).map(id=>{const ref=document.getElementById(id);return {id,found:!!ref,text:ref?.innerText||'',textContent:ref?.textContent||'',hidden:!!ref?.hidden,ariaHidden:ref?.getAttribute('aria-hidden')||''};});
      const style=el?(()=>{const s=getComputedStyle(el),backgroundAncestors=[];for(let p=el.parentElement;p&&backgroundAncestors.length<6;p=p.parentElement){const ps=getComputedStyle(p);backgroundAncestors.push({tag:p.tagName.toLowerCase(),id:p.id||'',className:String(p.className||''),backgroundColor:ps.backgroundColor,backgroundImage:ps.backgroundImage});if(ps.backgroundColor!=='rgba(0, 0, 0, 0)'&&ps.backgroundColor!=='transparent')break;}const rect=el.getBoundingClientRect();return {color:s.color,fill:s.fill,backgroundColor:s.backgroundColor,backgroundImage:s.backgroundImage,fontSize:s.fontSize,fontWeight:s.fontWeight,opacity:s.opacity,backgroundAncestors,rect:{x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)}};})():null;
      return {target:n.target,html:n.html,summary:n.failureSummary||'',text:el?.innerText||'',style,ariaLabel:el?.getAttribute('aria-label')||'',labelledBy,labelledByParts,checks};
    };
    return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,help:v.help,helpUrl:v.helpUrl,totalNodes:v.nodes.length,nodes:v.nodes.slice(0,40).map(describeNode)})),
      passes:r.passes.length,incomplete:r.incomplete.map(v=>({id:v.id,impact:v.impact,totalNodes:v.nodes.length,nodes:v.nodes.slice(0,8).map(describeNode)}))};
  });
  const selectors=result.violations.flatMap(item=>item.nodes.map(node=>({item,node,selector:node.target?.[0]}))).filter(x=>x.selector);
  if(selectors.length){
    let client;
    try{
      client=await page.context().newCDPSession(page);await client.send('Accessibility.enable');
      for(const item of selectors){
        const evaluated=await client.send('Runtime.evaluate',{expression:'document.querySelector('+JSON.stringify(item.selector)+')',returnByValue:false});
        const objectId=evaluated.result?.objectId;if(!objectId)continue;
        try{
          const tree=await client.send('Accessibility.getPartialAXTree',{objectId,fetchRelatives:false});
          item.node.axTree=(tree.nodes||[]).map(node=>({role:node.role?.value||'',name:node.name?.value||'',description:node.description?.value||'',ignored:!!node.ignored}));
        }finally{await client.send('Runtime.releaseObject',{objectId}).catch(()=>{});}
      }
    }catch(error){result.accessibilityTreeDiagnosticError=String(error&&error.message||error);}
    finally{if(client)await client.detach().catch(()=>{});}
  }
  return {view,...result};
}
async function main(){
  fs.mkdirSync(OUT,{recursive:true});
  fs.writeFileSync(path.join(OUT,'browser-qa-run-status.json'),JSON.stringify({status:'running',runStartedAtUtc:EXECUTION_STARTED_AT_UTC,
    kigaliOperationalDateAtStart:operationalDateAtUtc(EXECUTION_STARTED_AT_UTC),fixtureClockUtc:FIXTURE_CLOCK_UTC,fixtureDate:FIXTURE_DATE,
    applicationVersion:APPLICATION_VERSION,sourceReference:SOURCE_REFERENCE,sourceBranch:SOURCE_BRANCH,sourceWorktreeModified:SOURCE_WORKTREE_MODIFIED},null,2));
  const binary=process.env.CHROMIUM_PATH||'/tmp/chromium';
  if(!fs.existsSync(binary))throw new Error('CHROMIUM_PATH does not point to a Chromium binary. Install a supported browser locally; do not disable sandboxing.');
  const server=staticServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port=server.address().port,origin='http://127.0.0.1:'+port;
  let browser;const externalRequests=[],consoleErrors=[],pageErrors=[],requestFailures=[],measurements=[],accessibilityChecks=[];
  const interactionChecks={};
  const themeVisualChecks={projectionArrow:{},attentionBadge:{}};
  const axeChecks=[];
  try{
    browser=await chromium.launch({executablePath:binary,headless:true,chromiumSandbox:true,args:['--headless=new','--disable-dev-shm-usage','--no-first-run'],timeout:20000});
    const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,isMobile:false,hasTouch:false,serviceWorkers:'block',reducedMotion:'reduce',colorScheme:'light',timezoneId:BROWSER_TIMEZONE});
    await context.addInitScript(({initialSeed,travel,now})=>{
      try{if(location.protocol==='http:'&&location.hostname==='127.0.0.1'&&location.pathname==='/'){localStorage.setItem('labSystems.v1',JSON.stringify(initialSeed));localStorage.removeItem('labSystems.names.v1');localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify(travel));}}catch(_){}
      const NativeDate=window.Date, fixed=new NativeDate(now).getTime(), perfOrigin=performance.now();
      class FixedDate extends NativeDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return Math.round(fixed+(performance.now()-perfOrigin));}}
      window.Date=FixedDate;
    },{initialSeed:seed,travel:travelFixtures,now:FIXTURE_CLOCK_UTC});
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){externalRequests.push({url:url.origin+url.pathname,resource:route.request().resourceType()});await route.abort('blockedbyclient');return;}
      await route.continue();
    });
    const page=await context.newPage();
    page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
    page.on('pageerror',error=>pageErrors.push(String(error&&error.stack||error)));
    page.on('requestfailed',request=>requestFailures.push({url:request.url(),error:request.failure()?.errorText||'failed'}));
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await waitForBoot(page);
    await page.evaluate(async(keys)=>{
      window.LS.store.init();
      window.LS.auth.user={id:'visual-synthetic-admin',username:'synthetic-admin',name:'Synthetic Admin',role:'Admin',staffId:'demo-staff-01',email:'qa@example.invalid'};
      for(const id of ['auth','landing']){const node=document.getElementById(id);if(node)node.hidden=true;}
      const app=document.getElementById('app');if(app)app.hidden=false;
      const db=window.LS.store.db();
      const baseline=Object.fromEntries(keys.map(key=>[key,JSON.stringify(db[key])]));
      const missing=keys.filter(key=>typeof baseline[key]!=='string');
      if(missing.length)throw new Error('Protected-state baseline is incomplete; refusing to run read-only QA: '+missing.join(', '));
      window.__qaProtectedBaseline=baseline;
      window.LS.shell.applyTheme();
      window.LS.shell.build();
      await window.LS.shell.route();
      if(window.LS.shell.ensureCore)await window.LS.shell.ensureCore('sheets');
    },protectedKeys);
    await page.waitForTimeout(450);
    const identity=await page.evaluate(()=>{const db=LS.store.db();return {route:location.hash,user:LS.auth.user&&LS.auth.user.name,
      staffCount:(db.staff||[]).length,staffSyntheticOnly:(db.staff||[]).every(x=>/Synthetic|Example|Sample/.test(x.name||'')),
      staffCheck:(db.staff||[]).map(x=>({idSynthetic:/^demo-/.test(x.id||''),namePresent:typeof x.name==='string'&&!!x.name.trim(),nameLength:String(x.name||'').length,syntheticName:/Synthetic|Example|Sample/.test(x.name||'')})),
      sampleCount:(db.samples||[]).length,sampleIdsSyntheticOnly:(db.samples||[]).every(x=>/^SYN-/.test(x.sampleId||'')),
      sampleNamesMasked:(db.samples||[]).every(x=>x.patientName===LSU.CONFIDENTIAL),patientVaultCount:Object.keys(LS.store.names()||{}).length,
      patientNamesInVaultSyntheticOnly:Object.values(LS.store.names()||{}).every(x=>/^Synthetic Patient/.test(x.name||'')),seedPresent:typeof LS_SEED!=='undefined',
      dbProvenance:db.meta&&db.meta.provenance||''};});
    assert.equal(identity.user,'Synthetic Admin');
    if(!identity.staffSyntheticOnly)console.error('Synthetic fixture staff check:',JSON.stringify({staffCount:identity.staffCount,staffCheck:identity.staffCheck,seedPresent:identity.seedPresent,dbProvenance:identity.dbProvenance}));
    assert(identity.staffSyntheticOnly,'Only synthetic staff identities may be loaded into the browser');
    assert(identity.sampleIdsSyntheticOnly,'Only synthetic sample identifiers may be loaded into the browser');
    assert(identity.sampleNamesMasked,'Patient names should remain masked in the synced register during QA.');
    assert(identity.patientNamesInVaultSyntheticOnly,'Only synthetic patient placeholders may be present in the isolated local name vault.');

    await page.setViewportSize({width:1440,height:900});
    for(const [id,hash,file] of modules){
      await routeTo(page,hash);
      const m=await metrics(page);m.id=id;
      m.protectedChanges=await page.evaluate(keys=>keys.filter(key=>window.__qaProtectedBaseline&&window.__qaProtectedBaseline[key]!==JSON.stringify(LS.store.db()[key])),protectedKeys);
      measurements.push(m);
      await page.screenshot({path:path.join(OUT,file),animations:'disabled',caret:'hide'});
      if(id==='roster'){
        themeVisualChecks.projectionArrow.porcelain=await inspectProjectionArrow(page,'porcelain');
        await page.locator('#gridProjection').screenshot({path:path.join(OUT,'grid-projection-select-porcelain.png'),animations:'disabled',caret:'hide'});
      }
      if(id==='leave')accessibilityChecks.push({view:'leave-plan-book-desktop',...await accessibilitySmoke(page)});
      if(['dash','roster','training','samples','leave'].includes(id))axeChecks.push(await runAxe(page,'desktop/'+id));
    }
    await routeTo(page,'#/roster?tab=week&month=2026-10');
    const weekMetrics=await metrics(page);weekMetrics.id='weekly-unit-roster';measurements.push(weekMetrics);
    await page.screenshot({path:path.join(OUT,'weekly-unit-roster-desktop.png'),animations:'disabled',caret:'hide'});
    axeChecks.push(await runAxe(page,'desktop/weekly-unit-roster'));

    await routeTo(page,'#/dash');
    themeVisualChecks.attentionBadge.porcelain=await inspectAttentionBadge(page,'porcelain');
    await page.screenshot({path:path.join(OUT,'desktop-navigation.png'),animations:'disabled',caret:'hide'});
    await page.evaluate(()=>{LS.store.settings().theme='ink';LS.store.save();LS.shell.applyTheme();});
    await page.waitForTimeout(120);
    await routeTo(page,'#/roster?tab=grid&month=2026-10');
    themeVisualChecks.projectionArrow.ink=await inspectProjectionArrow(page,'ink');
    await page.locator('#gridProjection').screenshot({path:path.join(OUT,'grid-projection-select-ink.png'),animations:'disabled',caret:'hide'});
    await routeTo(page,'#/dash');
    themeVisualChecks.attentionBadge.ink=await inspectAttentionBadge(page,'ink');
    await page.screenshot({path:path.join(OUT,'command-center-dark-theme.png'),animations:'disabled',caret:'hide'});
    axeChecks.push(await runAxe(page,'desktop/dash-dark-theme'));
    await page.evaluate(()=>{LS.store.settings().theme='porcelain';LS.store.save();LS.shell.applyTheme();});
    await page.waitForTimeout(120);
    await page.screenshot({path:path.join(OUT,'command-center-light-theme.png'),animations:'disabled',caret:'hide'});

    // Exercise actual desktop navigation and the keyboard-first module/action palette.
    await page.locator('#navItems [data-tab="samples"]').click();
    await page.waitForTimeout(300);
    interactionChecks.desktopNavigation={clicked:'samples',route:await page.evaluate(()=>LS.shell.current()),heading:(await metrics(page)).heading};
    assert.equal(interactionChecks.desktopNavigation.route,'samples','The desktop rail navigation should reach Referred Samples.');
    await page.screenshot({path:path.join(OUT,'desktop-navigation-click-samples.png'),animations:'disabled',caret:'hide'});
    accessibilityChecks.push({view:'referred-samples',...await accessibilitySmoke(page)});
    await page.locator('#cmdkTrigger').click();
    await page.locator('[role="dialog"][aria-label="Module and action search"]').waitFor({state:'visible',timeout:5000});
    interactionChecks.commandPalette={opened:true,label:await page.locator('[role="dialog"][aria-label="Module and action search"]').getAttribute('aria-label'),modal:await page.locator('[role="dialog"][aria-label="Module and action search"]').getAttribute('aria-modal')};
    await page.screenshot({path:path.join(OUT,'command-palette-dialog.png'),animations:'disabled',caret:'hide'});
    axeChecks.push(await runAxe(page,'desktop/command-palette'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    interactionChecks.commandPalette.closedByEscape=await page.locator('[role="dialog"][aria-label="Module and action search"]').count()===0;
    assert(interactionChecks.commandPalette.closedByEscape,'Escape should close the command palette.');
    await page.locator('#cmdkTrigger').click();
    await page.locator('#palInput').waitFor({state:'visible',timeout:5000});
    await page.locator('#palInput').fill('Working plan');
    await page.keyboard.press('ArrowDown');
    const activeOption=await page.evaluate(()=>{
      const input=document.getElementById('palInput'),id=input&&input.getAttribute('aria-activedescendant'),option=id&&document.getElementById(id);
      return {id:id||'',selected:option?.getAttribute('aria-selected')||'',label:option?.innerText?.trim()||'',options:document.querySelectorAll('#palList [role="option"]').length};
    });
    interactionChecks.commandPalette.keyboardNavigation=activeOption;
    assert(activeOption.id&&activeOption.selected==='true'&&/Working plan/i.test(activeOption.label),'ArrowDown keeps the active route announced by the combobox.');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    interactionChecks.commandPalette.enterRoute=await page.evaluate(()=>LS.shell.current());
    assert.equal(interactionChecks.commandPalette.enterRoute,'roster','Enter opens the selected module route.');

    // Mobile navigation is tested in a native mobile viewport, separately from desktop-site mode.
    const mobile=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce',colorScheme:'light'});
    await mobile.addInitScript(({initialSeed,travel,now})=>{
      try{if(location.protocol==='http:'&&location.hostname==='127.0.0.1'&&location.pathname==='/'){localStorage.setItem('labSystems.v1',JSON.stringify(initialSeed));localStorage.removeItem('labSystems.names.v1');localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify(travel));}}catch(_){}
      const NativeDate=window.Date,fixed=new NativeDate(now).getTime(),perfOrigin=performance.now();class FixedDate extends NativeDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return Math.round(fixed+(performance.now()-perfOrigin));}}window.Date=FixedDate;
    },{initialSeed:seed,travel:travelFixtures,now:FIXTURE_CLOCK_UTC});
    await mobile.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin){externalRequests.push({url:url.origin+url.pathname,resource:route.request().resourceType()});await route.abort('blockedbyclient');return;}await route.continue();});
    const mp=await mobile.newPage();
    mp.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});mp.on('pageerror',error=>pageErrors.push(String(error&&error.stack||error)));
    await mp.goto(origin+'/',{waitUntil:'domcontentloaded'});await waitForBoot(mp);
    await mp.evaluate(async()=>{LS.store.init();LS.auth.user={id:'visual-synthetic-admin',username:'synthetic-admin',name:'Synthetic Admin',role:'Admin',staffId:'demo-staff-01',email:'qa@example.invalid'};['auth','landing'].forEach(id=>{const e=document.getElementById(id);if(e)e.hidden=true;});document.getElementById('app').hidden=false;LS.shell.applyTheme();LS.shell.build();await LS.shell.route();if(LS.shell.ensureCore)await LS.shell.ensureCore('sheets');});
    await mp.waitForTimeout(300);await routeTo(mp,'#/dash');
    await mp.screenshot({path:path.join(OUT,'mobile-navigation-native-390x844.png'),animations:'disabled',caret:'hide'});
    const nativeNav=await mp.evaluate(()=>({viewport:innerWidth,layout:document.documentElement.clientWidth,nav:document.querySelectorAll('#bottomNav .bnav-item').length,horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1}));
    accessibilityChecks.push({view:'command-center-native-mobile',...await accessibilitySmoke(mp)});
    axeChecks.push(await runAxe(mp,'native-mobile/command-center'));
    await mp.locator('#cmdkTrigger').click();await mp.waitForTimeout(100);
    interactionChecks.mobileCommandPaletteFocus={openFocus:await mp.evaluate(()=>({activeId:document.activeElement?.id,triggerFocused:document.activeElement?.id==='cmdkTrigger',dialog:document.querySelector('[role="dialog"][aria-label="Module and action search"]')?.getAttribute('aria-modal')||null}))};
    await mp.keyboard.press('Escape');await mp.waitForTimeout(250);
    interactionChecks.mobileCommandPaletteFocus.afterEscape=await mp.evaluate(()=>({activeId:document.activeElement?.id,triggerFocused:document.activeElement?.id==='cmdkTrigger',visibleDialogs:[...document.querySelectorAll('[role="dialog"]')].filter(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';}).length}));
    interactionChecks.mobileCommandPaletteFocus.triggerFocused=interactionChecks.mobileCommandPaletteFocus.afterEscape.triggerFocused;
    assert(interactionChecks.mobileCommandPaletteFocus.triggerFocused,'Mobile command palette Escape must restore focus to its trigger.');
    await mp.locator('#bottomNav [data-more]').click();await mp.waitForTimeout(120);
    const moreDialog=await mp.evaluate(()=>{const d=[...document.querySelectorAll('[role="dialog"]')].find(x=>getComputedStyle(x).display!=='none');return d?{label:d.getAttribute('aria-label'),labelledBy:d.getAttribute('aria-labelledby'),modal:d.getAttribute('aria-modal')}:null;});
    interactionChecks.nativeMobileMore={opened:!!moreDialog,dialog:moreDialog};
    await mp.screenshot({path:path.join(OUT,'mobile-all-modules-more-390x844.png'),animations:'disabled',caret:'hide'});
    axeChecks.push(await runAxe(mp,'native-mobile/more-drawer'));
    const moreDialogIdentity=await mp.evaluate(()=>{const d=[...document.querySelectorAll('[role="dialog"]')].find(x=>{const r=x.getBoundingClientRect(),s=getComputedStyle(x);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';});return d?{ariaLabel:d.getAttribute('aria-label'),ariaLabelledBy:d.getAttribute('aria-labelledby'),id:d.id,heading:d.querySelector('h1,h2,h3')?.innerText?.trim()||''}:null;});
    interactionChecks.nativeMobileMore.dialog=moreDialogIdentity;
    assert(moreDialogIdentity&&(moreDialogIdentity.ariaLabel||moreDialogIdentity.ariaLabelledBy),'Mobile More dialog should have an accessible name.');
    await mp.keyboard.press('Escape');await mp.waitForTimeout(250);
    interactionChecks.nativeMobileMore.closedByEscape=!(await mp.evaluate(()=>[...document.querySelectorAll('[role="dialog"]')].some(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';})));
    interactionChecks.nativeMobileMore.focusRestored=await mp.evaluate(()=>document.activeElement?.dataset.more!==undefined);
    assert(interactionChecks.nativeMobileMore.closedByEscape,'Mobile More must close on Escape.');
    assert(interactionChecks.nativeMobileMore.focusRestored,'Mobile More Escape must restore focus to its trigger.');

    // Real mobile-device emulation (touch + mobile viewport) across phone sizes and landscape.
    const nativeMobileSizes=[
      {name:'native-320x568',width:320,height:568},
      {name:'native-360x800',width:360,height:800},
      {name:'native-390x844',width:390,height:844},
      {name:'native-412x915',width:412,height:915},
      {name:'native-landscape-844x390',width:844,height:390}
    ];
    for(const size of nativeMobileSizes){
      await mp.setViewportSize({width:size.width,height:size.height});
      for(const [id,hash] of modules.map(([moduleId,route])=>[moduleId,route]).concat([['weekly-unit-roster','#/roster?tab=week&month=2026-10']])){
        await routeTo(mp,hash);
        const m=await metrics(mp);m.id=id;m.size=size.name;m.mobileContext=true;measurements.push(m);
        if(id==='leave'&&size.name==='native-390x844')axeChecks.push(await runAxe(mp,'native-mobile/leave'));
      }
      if(size.name==='native-320x568')await mp.screenshot({path:path.join(OUT,'native-mobile-320x568-weekly-roster.png'),animations:'disabled',caret:'hide'});
      if(size.name==='native-412x915'){
        await routeTo(mp,'#/dash');await mp.screenshot({path:path.join(OUT,'native-mobile-412x915-command-center.png'),animations:'disabled',caret:'hide'});
      }
      if(size.name==='native-landscape-844x390'){
        await routeTo(mp,'#/roster?tab=week&month=2026-10');
        await mp.screenshot({path:path.join(OUT,'weekly-unit-roster-mobile-landscape-844x390.png'),animations:'disabled',caret:'hide'});
      }
    }

    // Desktop-site mode is a distinct emulation: a mobile device context with a 980 CSS-pixel viewport.
    const desktopSite=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    await desktopSite.addInitScript(({initialSeed,travel,now})=>{try{if(location.protocol==='http:'&&location.hostname==='127.0.0.1'&&location.pathname==='/'){localStorage.setItem('labSystems.v1',JSON.stringify(initialSeed));localStorage.removeItem('labSystems.names.v1');localStorage.setItem('labSystems.travelClearances.local.v1',JSON.stringify(travel));}}catch(_){}const NativeDate=window.Date,fixed=new NativeDate(now).getTime(),perfOrigin=performance.now();class FixedDate extends NativeDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return Math.round(fixed+(performance.now()-perfOrigin));}}window.Date=FixedDate;},{initialSeed:seed,travel:travelFixtures,now:FIXTURE_CLOCK_UTC});
    await desktopSite.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin){externalRequests.push({url:url.origin+url.pathname,resource:route.request().resourceType()});await route.abort('blockedbyclient');return;}await route.continue();});
    const dp=await desktopSite.newPage();await dp.goto(origin+'/',{waitUntil:'domcontentloaded'});await waitForBoot(dp);
    await dp.evaluate(async()=>{LS.store.init();LS.auth.user={id:'visual-synthetic-admin',username:'synthetic-admin',name:'Synthetic Admin',role:'Admin',staffId:'demo-staff-01',email:'qa@example.invalid'};['auth','landing'].forEach(id=>{const e=document.getElementById(id);if(e)e.hidden=true;});document.getElementById('app').hidden=false;LS.shell.applyTheme();LS.shell.build();await LS.shell.route();});
    await dp.addStyleTag({content:'meta[name="viewport"]{content:"width=980, initial-scale=1"}'}).catch(()=>{});
    await dp.evaluate(()=>{const v=document.querySelector('meta[name="viewport"]');if(v)v.content='width=980, initial-scale=1';});
    await routeTo(dp,'#/dash');await dp.waitForTimeout(120);
    const desktopSiteMetrics=await dp.evaluate(()=>({innerWidth,clientWidth:document.documentElement.clientWidth,visualWidth:visualViewport&&visualViewport.width,scrollWidth:document.documentElement.scrollWidth}));
    await dp.screenshot({path:path.join(OUT,'mobile-desktop-site-mode-emulated-390x844.png'),animations:'disabled',caret:'hide'});
    await desktopSite.close();

    // Responsive matrix for every visible operational module at representative widths.
    const matrixRoutes=modules.map(([id,hash])=>[id,hash]).concat([['weekly-unit-roster','#/roster?tab=week&month=2026-10']]);
    for(const size of viewportMatrix){
      await page.setViewportSize({width:size.width,height:size.height});
      for(const [id,hash] of matrixRoutes){
        await routeTo(page,hash);
        const m=await metrics(page);m.id=id;m.size=size.name;m.mobileContext=!!size.mobile;
        measurements.push(m);
        if(id==='leave'&&size.name==='mobile-320x568'){
          await page.screenshot({path:path.join(OUT,'leave-phone-320x568.png'),animations:'disabled',caret:'hide'});
          accessibilityChecks.push({view:'leave-plan-book-mobile-320',...await accessibilitySmoke(page)});
        }
        if(id==='leave'&&size.name==='mobile-360x800')await page.screenshot({path:path.join(OUT,'leave-phone-360x800.png'),animations:'disabled',caret:'hide'});
      }
      if(['mobile-320x568','mobile-390x844','tablet-768x1024-portrait','tablet-1024x768-landscape','desktop-1280x720','desktop-1440x900','desktop-1920x1080','mobile-landscape-844x390'].includes(size.name))
        await page.screenshot({path:path.join(OUT,'matrix-'+size.name+'.png'),animations:'disabled',caret:'hide'});
    }
    const phoneOverflow=measurements.filter(m=>m.horizontalDocumentOverflow&&m.viewport.innerWidth<=412);
    assert.equal(phoneOverflow.length,0,'Phone-width document overflow: '+JSON.stringify(phoneOverflow.map(m=>({id:m.id,viewport:m.viewport.innerWidth,docWidth:m.docWidth,unclipped:m.unclippedOverflow}))));

    // Attempt real browser zoom; if Chromium ignores its keyboard shortcuts, record
    // that limitation instead of labelling a normal-size screenshot as zoom evidence.
    const zoomRecords=[],zoomEquivalentViewport=[];
    await page.setViewportSize({width:1440,height:900});await routeTo(page,'#/dash');
    let baseZoomMetrics=null;
    for(const factor of [1,1.25,1.5,2]){
      if(factor>1){await page.keyboard.press('Control+0').catch(()=>{});for(let step=1;step<Math.round((factor-1)/0.25)+1;step++)await page.keyboard.press('Control+Plus').catch(()=>page.keyboard.press('Control+Shift+Equal').catch(()=>{}));}
      await sleep(80);
      const record=await page.evaluate(()=>({devicePixelRatio,innerWidth,clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,bodyFont:getComputedStyle(document.body).fontSize}));
      if(factor===1)baseZoomMetrics=record;
      zoomRecords.push({requestedBrowserZoom:factor,observedScaleChange:!!(baseZoomMetrics&&((record.devicePixelRatio!==baseZoomMetrics.devicePixelRatio)||(record.innerWidth!==baseZoomMetrics.innerWidth)||(record.bodyFont!==baseZoomMetrics.bodyFont))),...record});
    }
    await page.keyboard.press('Control+0').catch(()=>{});
    // A smaller CSS viewport approximates the responsive pressure of desktop zoom,
    // but it is explicitly not recorded as a browser zoom measurement.
    const zoomEquivalentRoutes=[['dash','#/dash'],['roster','#/roster?tab=grid&month=2026-10'],['samples','#/samples'],['reports','#/reports?month=2026-09'],['security','#/security']];
    for(const factor of [1.25,1.5,2]){
      const width=Math.round(1440/factor);await page.setViewportSize({width,height:900});
      for(const [id,hash] of zoomEquivalentRoutes){await routeTo(page,hash);const m=await metrics(page);m.id=id;m.equivalentBrowserZoom=factor;m.cssViewport=width;zoomEquivalentViewport.push(m);}
      if(factor===2){await routeTo(page,'#/dash');await page.screenshot({path:path.join(OUT,'command-center-720css-px-zoom-equivalent.png'),animations:'disabled',caret:'hide'});}
    }

    // Build official sheets from the saved synthetic schedule only; compare hashes before/after.
    await page.setViewportSize({width:1440,height:900});await routeTo(page,'#/roster?tab=week&month=2026-10');
    const printData=await page.evaluate(async()=>{
      const S=LS.store,SH=LS.sheets;
      const before=JSON.stringify(S.db().workingPlans);
      const monthKeys=['2026-02','2028-02','2026-04','2026-10','2026-12'];
      const sheetPlanFor=plan=>Object.assign({},plan,{displayHolidays:Object.fromEntries((plan.dates||[]).flatMap(date=>{
        const holiday=(S.db().holidays||[]).find(item=>item.date===date);return holiday?[[date,holiday.name]]:[];
      }))});
      const months=[];
      for(const key of monthKeys){const p=S.db().workingPlans[key].primary,sheetPlan=sheetPlanFor(p);const svg=SH.monthlySVG(sheetPlan);const xlsx=SH.monthlyXLSX(sheetPlan);months.push({key,days:p.dates.length,source:JSON.parse(JSON.stringify(sheetPlan)),svg,workbook:Array.from(new Uint8Array(await xlsx.arrayBuffer()))});}
      const plan=S.db().workingPlans['2026-10'].primary,monthlySheetSource=sheetPlanFor(plan);
      const beforeCheck=JSON.stringify(S.db().workingPlans);
      const monthlySVG=SH.monthlySVG(monthlySheetSource);
      const monthlyXLSX=Array.from(new Uint8Array(await SH.monthlyXLSX(monthlySheetSource).arrayBuffer()));
      const crossYear=JSON.parse(JSON.stringify(S.db().workingPlans['2026-12'].primary));
      crossYear.dates=Array.from({length:38},(_,i)=>LSU.addDays('2026-12-01',i));
      crossYear.staff.forEach((row,i)=>{const base=row.codes.slice();row.codes=Array.from({length:38},(_,j)=>base[j%base.length]||'');});
      crossYear.meta=Object.assign({},crossYear.meta,{period:'December 2026 – January 2027 · synthetic 38-day sheet case'});
      const crossYearSVG=SH.monthlySVG(crossYear);
      const crossYearXLSX=Array.from(new Uint8Array(await SH.monthlyXLSX(crossYear).arrayBuffer()));
      const readWeeklyUI=()=>{
        const table=document.querySelector('#page .weekly-desktop table.cal');
        const getNames=el=>[...el.querySelectorAll('.weekly-name')].map(node=>node.textContent.trim()).filter(Boolean);
        const headers=[...(table?.querySelectorAll('thead tr th')||[])].slice(1).map(th=>{
          const day=[...th.childNodes].filter(node=>node.nodeType===3&&node.textContent.trim()).map(node=>node.textContent.trim()).join('');
          const date=th.querySelector('div')?.textContent?.trim()||'';return day+' '+date;
        });
        const allocations={},unitDuties={},temperature={},night={},overrides=[];
        [...(document.querySelectorAll('#page .weekly-desktop [data-wcell]')||[])].forEach(cell=>{
          const [date,service]=cell.dataset.wcell.split('|');allocations[date]=allocations[date]||{};
          allocations[date][service]=getNames(cell)[0]||'';
          if([...cell.querySelectorAll('.pill')].some(pill=>pill.textContent.trim()==='override'))overrides.push({date,service});
        });
        [...(document.querySelectorAll('#page .weekly-desktop [data-unit-duty]')||[])].forEach(cell=>unitDuties[cell.dataset.unitDuty]=getNames(cell));
        const tempRow=document.querySelector('#page .weekly-desktop tr[data-temperature-row]');
        [...(tempRow?.querySelectorAll('td')||[])].slice(1).forEach((cell,i)=>{const date=(window.__qaCurrentWeekDates||[])[i];if(date)temperature[date]=getNames(cell);});
        [...(document.querySelectorAll('#page .weekly-desktop tr.night-row [data-night]')||[])].forEach(cell=>night[cell.dataset.night]=getNames(cell)[0]||'');
        return {weekLabel:document.querySelector('#page [data-wknav="0"]')?.textContent?.trim()||'',headers,allocations,unitDuties,temperature,night,overrides};
      };
      window.__qaWeeklyInputs=[];
      const originalWeeklySVG=SH.weeklySVG;
      SH.weeklySVG=function(data,opts){window.__qaWeeklyInputs.push(JSON.parse(JSON.stringify(data)));return originalWeeklySVG.call(this,data,opts);};
      const weekButton=document.querySelector('[data-view="week"]');if(weekButton)weekButton.click();
      await new Promise(resolve=>setTimeout(resolve,120));
      const boundaryNext=document.querySelector('#page [data-wknav="1"]');if(boundaryNext)boundaryNext.click();
      await new Promise(resolve=>setTimeout(resolve,120));
      window.__qaCurrentWeekDates=Array.from({length:7},(_,i)=>LSU.addDays('2026-10-26',i));
      const boundaryUi=readWeeklyUI();
      document.querySelector('#page [data-week-sheet]')?.click();
      await new Promise(resolve=>setTimeout(resolve,120));
      const boundaryWeek=window.__qaWeeklyInputs.at(-1)||null;
      const boundaryRecord=JSON.parse(JSON.stringify(S.db().unitRosters['2026-10-26']||{}));
      const boundaryRecordKey=Object.keys(S.db().unitRosters||{}).find(key=>S.db().unitRosters[key]===S.db().unitRosters['2026-10-26'])||'';
      const boundaryPlanMonths=['2026-10','2026-11'].map(key=>({key,source:JSON.parse(JSON.stringify(S.db().workingPlans[key]?.primary||null))}));
      document.querySelector('.modal [data-close]')?.click();
      await new Promise(resolve=>setTimeout(resolve,240));
      const boundaryPreviewClosed=!document.querySelector('.modal');
      document.querySelector('#page [data-wknav="-1"]')?.click();
      await new Promise(resolve=>setTimeout(resolve,120));
      window.__qaCurrentWeekDates=Array.from({length:7},(_,i)=>LSU.addDays('2026-10-19',i));
      const weeklyUi=readWeeklyUI();
      const weeklyRecord=JSON.parse(JSON.stringify(S.db().unitRosters['2026-10-19']||{}));
      const weeklyRecordKey=Object.keys(S.db().unitRosters||{}).find(key=>S.db().unitRosters[key]===S.db().unitRosters['2026-10-19'])||'';
      const weeklyRecordKeys=Object.keys(S.db().unitRosters||{}).sort();
      document.querySelector('#page [data-week-sheet]')?.click();
      await new Promise(resolve=>setTimeout(resolve,120));
      const weeklyData=window.__qaWeeklyInputs.at(-1)||null;
      const weeklySVG=document.querySelector('.modal svg')?.outerHTML||'';
      const monthlyPNG=Array.from(new Uint8Array(await (await SH.toPNG(monthlySVG,1)).arrayBuffer()));
      const weeklyPNG=Array.from(new Uint8Array(await (await SH.toPNG(weeklySVG,1)).arrayBuffer()));
      const boundaries=['2026-10-18','2026-10-19','2026-10-25','2026-10-26','2026-11-01'].map(date=>{
        const start=S.weekStart(date);return {date,start,dates:S.weekDates(start)};
      });
      const savedAfter=JSON.stringify(S.db().workingPlans);
      return {monthSummaries:months.map(({key,days,source,svg,workbook})=>({key,days,source,svgLength:svg.length,xlsxBytes:workbook.length,workbook})),monthlySVG,monthlySource:JSON.parse(JSON.stringify(monthlySheetSource)),monthlyXLSX,crossYearSVG,crossYearXLSX,crossYearSource:crossYear,monthlyPNG,weeklyPNG,weeklySVG,weeklyData,weeklyUi,weeklyRecord,weeklyRecordKey,weeklyRecordKeys,
        weeklyBoundary:{ui:boundaryUi,data:boundaryWeek,record:boundaryRecord,recordKey:boundaryRecordKey,planMonths:boundaryPlanMonths,weekStartChecks:boundaries,previewClosed:boundaryPreviewClosed},printDataBefore:before,
        scheduleBefore:before,scheduleBeforeRender:beforeCheck,scheduleAfter:savedAfter,readOnly:before===beforeCheck&&beforeCheck===savedAfter,
        monthSections:monthKeys.map(key=>({key,dates:S.db().workingPlans[key].primary.dates,calendarDays:new Date(+key.slice(0,4),+key.slice(5,7),0).getDate()})),crossYear:{days:crossYear.dates.length,first:crossYear.dates[0],last:crossYear.dates.at(-1),svgLength:crossYearSVG.length,xlsxBytes:crossYearXLSX.length}};
    });
    assert(printData.readOnly,'Rendering the monthly and weekly print previews must not change a saved schedule.');
    assert(printData.weeklySVG.includes('Synthetic'),'The weekly unit roster preview must contain synthetic fixture staff.');
    const writeBytes=(filename,arr)=>fs.writeFileSync(path.join(OUT,filename),Buffer.from(arr));
    for(const item of printData.monthSummaries)writeBytes('synthetic-working-plan-'+item.key+'.xlsx',item.workbook);
    writeBytes('synthetic-monthly-working-plan-2026-10.xlsx',printData.monthlyXLSX);
    writeBytes('synthetic-working-plan-cross-year-38-day.xlsx',printData.crossYearXLSX);
    fs.writeFileSync(path.join(OUT,'synthetic-monthly-working-plan-preview.svg'),printData.monthlySVG,'utf8');
    fs.writeFileSync(path.join(OUT,'synthetic-weekly-unit-roster-preview.svg'),printData.weeklySVG,'utf8');
    fs.writeFileSync(path.join(OUT,'synthetic-working-plan-cross-year-38-day.svg'),printData.crossYearSVG,'utf8');
    writeBytes('synthetic-monthly-working-plan-preview.png',printData.monthlyPNG);
    writeBytes('synthetic-weekly-unit-roster-preview.png',printData.weeklyPNG);
    // Reopen through a real pointer action so Escape can be checked for name,
    // dismissal and focus return (the export below then uses a fresh preview).
    await page.keyboard.press('Escape');await page.waitForTimeout(250);
    await page.locator('#page [data-week-sheet]').click();
    await page.locator('.modal [data-wprint]').waitFor({state:'visible',timeout:5000});
    await page.screenshot({path:path.join(OUT,'weekly-unit-roster-sheet-preview.png'),animations:'disabled',caret:'hide'});
    interactionChecks.weeklyPreview=await page.evaluate(()=>{const d=document.querySelector('.modal[role="dialog"]'),svg=d?.querySelector('svg'),box=svg?.parentElement;
      const sr=svg?.getBoundingClientRect(),br=box?.getBoundingClientRect(),weeklyData=window.__qaWeeklyInputs?.at(-1)||null;
      return {opened:!!d,label:d?.getAttribute('aria-label')||'',modal:d?.getAttribute('aria-modal')||'',
        previewFit:!!(svg&&box&&sr.width<=br.width+1&&box.scrollWidth<=box.clientWidth+1),previewSvgWidth:sr?Math.round(sr.width):null,previewContainerWidth:box?box.clientWidth:null,
        weekStart:weeklyData?.weekStart||'',holidayMarkers:[...(svg?.querySelectorAll('[data-holiday-date]')||[])].map(node=>node.getAttribute('data-holiday-date')),
        hasSyntheticStaff:!!svg?.textContent?.includes('Synthetic'),hasHolidayText:!!svg?.textContent?.includes('Synthetic QA holiday')};});
    const weeklyA11y=await accessibilitySmoke(page);
    accessibilityChecks.push({view:'weekly-unit-roster-sheet-preview',...weeklyA11y});
    axeChecks.push(await runAxe(page,'desktop/weekly-preview-dialog'));
    assert(interactionChecks.weeklyPreview.opened&&interactionChecks.weeklyPreview.label&&interactionChecks.weeklyPreview.modal==='true','Weekly preview must be an accessibly named modal dialog.');
    assert(interactionChecks.weeklyPreview.previewFit,'Weekly preview SVG should fit its scroll container without horizontal clipping.');
    assert.equal(interactionChecks.weeklyPreview.weekStart,'2026-10-19','Weekly preview must use the Monday-start source record.');
    assert(interactionChecks.weeklyPreview.holidayMarkers.includes('2026-10-23')&&interactionChecks.weeklyPreview.hasHolidayText,'Weekly preview should label the synthetic holiday.');
    assert(interactionChecks.weeklyPreview.hasSyntheticStaff,'Weekly preview should contain synthetic staff names.');
    assert(weeklyA11y.tables.length>0&&weeklyA11y.tables[0].hasScope,'The weekly schedule table needs scoped column headers.');
    await page.keyboard.press('Escape');await page.waitForTimeout(250);
    interactionChecks.weeklyPreview.closedByEscape=await page.locator('.modal').count()===0;
    interactionChecks.weeklyPreview.focusRestored=await page.evaluate(()=>document.activeElement?.dataset.weekSheet!==undefined);
    assert(interactionChecks.weeklyPreview.closedByEscape,'Weekly preview must close on Escape.');
    assert(interactionChecks.weeklyPreview.focusRestored,'Weekly preview Escape must restore focus to its trigger.');
    await page.locator('#page [data-week-sheet]').click();
    await page.locator('.modal [data-wprint]').waitFor({state:'visible',timeout:5000});
    const popupPromise=page.waitForEvent('popup',{timeout:5000}).catch(()=>null);
    await page.locator('.modal [data-wprint]').click();
    const popup=await popupPromise;
    let pdfResult={generated:false,reason:'The weekly print action did not expose a browser popup.'};
    if(popup){
      await popup.waitForLoadState('domcontentloaded').catch(()=>{});await popup.waitForTimeout(250);await popup.emulateMedia({media:'print'});
      const pdf=await popup.pdf({format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true});
      fs.writeFileSync(path.join(OUT,'synthetic-weekly-unit-roster-a4-landscape.pdf'),pdf);
      await popup.screenshot({path:path.join(OUT,'synthetic-weekly-unit-roster-print-preview.png'),fullPage:true,animations:'disabled'});
      pdfResult={generated:true,bytes:pdf.length,pages:(pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,title:await popup.title(),writtenAtUtc:new Date().toISOString()};
      await popup.close();
    }
    await routeTo(page,'#/roster?tab=grid&month=2026-10');
    await page.locator('#page [data-sheet]').click();
    await page.locator('.modal [data-export-print]').waitFor({state:'visible',timeout:5000});
    await page.screenshot({path:path.join(OUT,'monthly-working-plan-sheet-preview.png'),animations:'disabled',caret:'hide'});
    const monthlyA11y=await accessibilitySmoke(page);
    accessibilityChecks.push({view:'monthly-working-plan-sheet-preview',...monthlyA11y});
    const monthlyPreviewFacts=await page.evaluate(()=>{const svg=document.querySelector('.modal svg');return {holidayMarkers:[...(svg?.querySelectorAll('[data-holiday-date]')||[])].map(node=>node.getAttribute('data-holiday-date')),
      hasSyntheticHoliday:!!svg?.textContent?.includes('Synthetic QA holiday'),hasAnnualLeaveCode:!!svg?.textContent?.includes('AL'),
      hasSyntheticStaff:!!svg?.textContent?.includes('Alexandra Synthetic Longname')};});
    axeChecks.push(await runAxe(page,'desktop/monthly-preview-dialog'));
    const monthlyDialog=monthlyA11y.dialogs.find(x=>x.modal==='true');
    assert(monthlyDialog&&monthlyDialog.label,'Monthly preview must be an accessibly named modal dialog.');
    await page.keyboard.press('Escape');await page.waitForTimeout(250);
    interactionChecks.monthlyPreview={closedByEscape:await page.locator('.modal').count()===0,focusRestored:await page.evaluate(()=>document.activeElement?.dataset.sheet!==undefined),...monthlyPreviewFacts};
    assert(interactionChecks.monthlyPreview.closedByEscape,'Monthly preview must close on Escape.');
    assert(interactionChecks.monthlyPreview.focusRestored,'Monthly preview Escape must restore focus to its trigger.');
    assert(interactionChecks.monthlyPreview.holidayMarkers.includes('2026-10-23')&&interactionChecks.monthlyPreview.hasSyntheticHoliday,
      'Monthly preview should carry the synthetic public-holiday reference.');
    assert(interactionChecks.monthlyPreview.hasAnnualLeaveCode&&interactionChecks.monthlyPreview.hasSyntheticStaff,
      'Monthly preview should retain the synthetic leave code and staff row.');
    await page.locator('#page [data-sheet]').click();
    await page.locator('.modal [data-export-print]').waitFor({state:'visible',timeout:5000});
    const monthlyPopupPromise=page.waitForEvent('popup',{timeout:5000}).catch(()=>null);
    await page.locator('.modal [data-export-print]').click();
    const monthlyPopup=await monthlyPopupPromise;
    let monthlyPdf={generated:false,reason:'The monthly print action did not expose a browser popup.'};
    if(monthlyPopup){await monthlyPopup.waitForLoadState('domcontentloaded').catch(()=>{});await monthlyPopup.waitForTimeout(250);await monthlyPopup.emulateMedia({media:'print'});const pdf=await monthlyPopup.pdf({format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true});fs.writeFileSync(path.join(OUT,'synthetic-monthly-working-plan-a4-landscape.pdf'),pdf);await monthlyPopup.close();monthlyPdf={generated:true,bytes:pdf.length,pages:(pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,title:await monthlyPopup.title().catch(()=>null),writtenAtUtc:new Date().toISOString()};}
    await routeTo(page,'#/roster?tab=week&month=2026-10');
    const weeklyXlsxDownload=page.waitForEvent('download',{timeout:12000});
    await page.locator('#page [data-week-xlsx]').click();
    const weeklyXlsxFile=await weeklyXlsxDownload;
    const weeklyXlsxPath=path.join(OUT,'synthetic-weekly-unit-roster-ui.xlsx');await weeklyXlsxFile.saveAs(weeklyXlsxPath);
    const weeklyXlsx={filename:weeklyXlsxFile.suggestedFilename(),bytes:fs.statSync(weeklyXlsxPath).size};
    await routeTo(page,'#/roster?tab=grid&month=2026-10');await page.locator('#page [data-sheet]').click();
    await page.locator('.modal [data-export-xlsx]').waitFor({state:'visible',timeout:5000});
    const monthlyXlsxDownload=page.waitForEvent('download',{timeout:12000});
    await page.locator('.modal [data-export-xlsx]').click();
    const monthlyXlsxFile=await monthlyXlsxDownload;
    const monthlyXlsxPath=path.join(OUT,'synthetic-monthly-working-plan-ui.xlsx');await monthlyXlsxFile.saveAs(monthlyXlsxPath);
    const monthlyXlsx={filename:monthlyXlsxFile.suggestedFilename(),bytes:fs.statSync(monthlyXlsxPath).size};

    // Verify exports against the exact synthetic source records. Monthly workbooks
    // are compared cell-for-cell; PDFs are independently text-extracted and checked
    // for each printed staff/code row and the weekly duty rows.
    const monthlyWorkbookChecks=[];
    for(const item of printData.monthSummaries){
      const workbookPath=path.join(OUT,'synthetic-working-plan-'+item.key+'.xlsx');
      monthlyWorkbookChecks.push(verifyMonthlyWorkbook(await readWorkbook(workbookPath),item.source,'month/'+item.key));
    }
    const monthlyDirectCheck=verifyMonthlyWorkbook(await readWorkbook(path.join(OUT,'synthetic-monthly-working-plan-2026-10.xlsx')),printData.monthlySource,'monthly-direct/2026-10');
    const monthlyUiCheck=verifyMonthlyWorkbook(await readWorkbook(monthlyXlsxPath),printData.monthlySource,'monthly-ui/2026-10');
    const crossYearCheck=verifyMonthlyWorkbook(await readWorkbook(path.join(OUT,'synthetic-working-plan-cross-year-38-day.xlsx')),printData.crossYearSource,'cross-year/38-day');
    const weeklySheet=await readWorkbook(weeklyXlsxPath);
    const weeklySourceCheck=verifyWeeklySource(printData.weeklyData,printData.weeklyRecord,'weekly-source/2026-10-19',printData.weeklyRecordKey);
    const weeklyUiCheck=verifyWeeklyUi(printData.weeklyData,printData.weeklyUi,'weekly-ui/2026-10-19');
    const weeklyWorkbookCheck=verifyWeeklyWorkbook(weeklySheet,printData.weeklyData,printData.weeklyRecord,'weekly-xlsx/2026-10-19',printData.weeklyRecordKey);
    const weeklyPlanDutyCheck=verifyWeeklyPlanDuties(printData.weeklyData,{'2026-10':printData.monthlySource},'weekly-plan-duties/2026-10-19');
    const boundary=printData.weeklyBoundary;
    const boundarySourceCheck=verifyWeeklySource(boundary.data,boundary.record,'weekly-boundary-source/2026-10-26',boundary.recordKey);
    const boundaryUiCheck=verifyWeeklyUi(boundary.data,boundary.ui,'weekly-boundary-ui/2026-10-26');
    const boundaryPlanSources=Object.fromEntries(boundary.planMonths.map(item=>[item.key,item.source]));
    const boundaryDutyCheck=verifyWeeklyPlanDuties(boundary.data,boundaryPlanSources,'weekly-boundary-duties/2026-10-26');
    const expectedWeekStarts={'2026-10-18':'2026-10-12','2026-10-19':'2026-10-19','2026-10-25':'2026-10-19','2026-10-26':'2026-10-26','2026-11-01':'2026-10-26'};
    const weekBoundaryCheck=boundary.weekStartChecks.map(item=>({date:item.date,expected:expectedWeekStarts[item.date],actual:item.start,
      datesMatch:item.dates.length===7&&item.dates[0]===item.start&&item.dates[6]===addDays(item.start,6),matches:item.start===expectedWeekStarts[item.date]}));
    const weeklyFixtureKeyCheck={expectedMondayKey:'2026-10-19',actualKey:printData.weeklyRecordKey,recordWeekStart:printData.weeklyRecord.weekStart,
      forbiddenSundayKeyPresent:printData.weeklyRecordKeys.includes('2026-10-18'),keys:printData.weeklyRecordKeys};
    const holiday=seed.holidays.find(item=>item.date==='2026-10-23');
    const leave=seed.leaves.find(item=>item.id==='demo-leave-1');
    const leaveRow=printData.monthlySource.staff.find(row=>row.id===leave.staffId);
    const leaveCells=printData.monthlySource.dates.filter(date=>date>=leave.from&&date<=leave.to).map(date=>({date,code:leaveRow?.codes?.[printData.monthlySource.dates.indexOf(date)]||''}));
    const domainFixtureChecks={holiday:{date:holiday.date,name:holiday.name,recorded:printData.monthlySource.displayHolidays?.[holiday.date]||'',weeklyDisplay:printData.weeklyData.displayHolidays?.[holiday.date]||'',unitDuty:!!(printData.weeklyData.weekend||{})[holiday.date],dayDuty:printData.weeklyData.dayDuty?.[holiday.date]||[],night:printData.weeklyData.night?.[holiday.date]||''},
      annualLeave:{id:leave.id,staffId:leave.staffId,from:leave.from,to:leave.to,status:leave.status,cells:leaveCells,
        assignedDuringBoundaryLeave:printData.weeklyBoundary.data?.dates?.filter(date=>date>=leave.from&&date<=leave.to).flatMap(date=>Object.entries(printData.weeklyBoundary.data.alloc?.[date]||{}).filter(([,name])=>name===leaveRow?.name).map(([service])=>({date,service})))||[]},
      override:{record:printData.weeklyRecord.overrides?.['2026-10-19']?.Reception||null,visibleInUI:(printData.weeklyUi.overrides||[]).some(item=>item.date==='2026-10-19'&&item.service==='Reception'),exportName:printData.weeklyData.alloc?.['2026-10-19']?.Reception||''},
      weekendDates:['2026-10-24','2026-10-25'].map(date=>({date,unitDuty:!!(printData.weeklyData.weekend||{})[date],dayDuty:printData.weeklyData.dayDuty?.[date]||[],night:printData.weeklyData.night?.[date]||'',sourceAssignments:Object.keys(printData.weeklyRecord.assignments?.[date]||{}).length}))};
    const weeklyPdfParsed=await extractPdf(path.join(OUT,'synthetic-weekly-unit-roster-a4-landscape.pdf'));
    const monthlyPdfParsed=await extractPdf(path.join(OUT,'synthetic-monthly-working-plan-a4-landscape.pdf'));
    const weeklyPdfCheck=verifyWeeklyPdf(weeklyPdfParsed,printData.weeklyData,'weekly-pdf/2026-10-19');
    const monthlyPdfCheck=verifyMonthlyPdf(monthlyPdfParsed,printData.monthlySource,'monthly-pdf/2026-10');
    const paritySummary={monthlyWorkbooks:monthlyWorkbookChecks,monthlyDirect:monthlyDirectCheck,monthlyUI:monthlyUiCheck,crossYearWorkbook:crossYearCheck,
      weeklySource:weeklySourceCheck,weeklyUI:weeklyUiCheck,weeklyWorkbook:weeklyWorkbookCheck,weeklyPlanDuties:weeklyPlanDutyCheck,
      weeklyBoundary:{source:boundarySourceCheck,ui:boundaryUiCheck,planDuties:boundaryDutyCheck,weekStarts:weekBoundaryCheck,recordKey:boundary.recordKey,
        planMonths:boundary.planMonths.map(item=>({key:item.key,period:item.source?.meta?.period||'',days:item.source?.dates?.length||0})),planLabel:boundary.data?.planLabel||'',previewClosed:boundary.previewClosed},
      fixtureKeys:weeklyFixtureKeyCheck,fixtureConsistency:domainFixtureChecks,weeklyPDF:weeklyPdfCheck,monthlyPDF:monthlyPdfCheck};
    assert.deepEqual([weeklySourceCheck.mismatchCount,weeklyUiCheck.mismatchCount,weeklyWorkbookCheck.mismatchCount,weeklyPlanDutyCheck.mismatchCount,
      boundarySourceCheck.mismatchCount,boundaryUiCheck.mismatchCount,boundaryDutyCheck.mismatchCount,monthlyDirectCheck.mismatchCount,monthlyUiCheck.mismatchCount,
      crossYearCheck.mismatchCount,...monthlyWorkbookChecks.map(x=>x.mismatchCount),weeklyPdfCheck.mismatchCount,monthlyPdfCheck.mismatchCount],
      Array(12+monthlyWorkbookChecks.length).fill(0),'Synthetic source-to-output parity mismatch: '+JSON.stringify(paritySummary));
    assert.equal(weeklyFixtureKeyCheck.actualKey,weeklyFixtureKeyCheck.expectedMondayKey,'Weekly roster must use the exact Monday-start source key.');
    assert.equal(weeklyFixtureKeyCheck.recordWeekStart,weeklyFixtureKeyCheck.expectedMondayKey,'Weekly record weekStart must match the displayed Monday.');
    assert.equal(weeklyFixtureKeyCheck.forbiddenSundayKeyPresent,false,'Do not add a Sunday-key fallback record.');
    assert(weekBoundaryCheck.every(item=>item.matches&&item.datesMatch),'Monday week-start/month-boundary checks failed: '+JSON.stringify(weekBoundaryCheck));
    assert.equal(boundary.recordKey,'2026-10-26','Cross-month boundary fixture must use its exact Monday key.');
    assert(boundary.data.planLabel.includes('October')&&boundary.data.planLabel.includes('November'),'Boundary week must read both month plans: '+boundary.data.planLabel);
    assert(boundary.previewClosed,'Boundary-week sheet preview must close before the primary export comparison.');
    assert.equal(domainFixtureChecks.holiday.recorded,holiday.name,'The synthetic holiday should be attached to the October sheet without claiming official status.');
    assert(domainFixtureChecks.holiday.unitDuty,'The synthetic public holiday should follow the one-duty rule.');
    assert.equal(domainFixtureChecks.holiday.dayDuty.length,1,'The holiday should show one day-duty name.');
    assert(domainFixtureChecks.annualLeave.cells.length===3&&domainFixtureChecks.annualLeave.cells.every(cell=>cell.code==='AL'),'Approved synthetic leave must match the plan codes.');
    assert.equal(domainFixtureChecks.annualLeave.assignedDuringBoundaryLeave.length,0,'Boundary weekly allocation must not assign the approved leave-holder.');
    assert(domainFixtureChecks.override.record&&domainFixtureChecks.override.visibleInUI,'Synthetic manual override should remain visible in the editable weekly UI.');
    assert.equal(domainFixtureChecks.override.exportName,domainFixtureChecks.override.record&&printData.weeklyRecord.assignments['2026-10-19'].Reception,
      'Export should retain the overridden assignment itself.');
    assert(domainFixtureChecks.weekendDates.every(item=>item.unitDuty&&item.dayDuty.length===1&&item.sourceAssignments===0),'Weekend unit duty should replace individual bench rows.');
    const integrity=await page.evaluate(keys=>{
      const db=LS.store.db(),after=Object.fromEntries(keys.map(key=>[key,JSON.stringify(db[key])]));
      const before=window.__qaProtectedBaseline;
      const missing=keys.filter(key=>!before||typeof before[key]!=='string');
      if(missing.length)throw new Error('Protected-state comparison baseline missing or invalid: '+missing.join(', '));
      const changed=keys.filter(key=>before[key]!==after[key]);
      let sampleChanges=[];try{const oldRows=JSON.parse(before.samples||'[]'),newRows=db.samples||[];sampleChanges=oldRows.flatMap(old=>{const fresh=newRows.find(row=>row.id===old.id);if(!fresh)return [{id:old.id,change:'missing-after'}];const fields=[...new Set([...Object.keys(old),...Object.keys(fresh)])].filter(field=>JSON.stringify(old[field])!==JSON.stringify(fresh[field]));return fields.length?[{id:old.id,fields}]:[];});}catch(_){}
      return {captured:keys.filter(key=>Object.prototype.hasOwnProperty.call(before,key)),changed,unchanged:keys.filter(key=>before[key]===after[key]),sampleChanges,
        baselineKeys:keys.length,criticalChanged:changed.filter(key=>['workingPlans','unitRosters','trainings','trainingExpenses','pbfVisits','pbfSchedule','leaves','samples','manifests','reporting','stock','equipment','eqa'].includes(key))};
    },protectedKeys);
    if(integrity.criticalChanged.length)console.error('Protected state field-level delta:',JSON.stringify({changed:integrity.criticalChanged,sampleChanges:integrity.sampleChanges,firstRouteChanges:measurements.slice(0,modules.length).map(x=>({id:x.id,changed:x.protectedChanges}))}));
    assert(!integrity.criticalChanged.length,'Read-only navigation, preview, print and export changed protected operational state: '+integrity.criticalChanged.join(', '));
    const sampleA11y=accessibilityChecks.find(x=>x.view==='referred-samples');
    assert(sampleA11y&&sampleA11y.tables.length>0&&sampleA11y.tables.every(table=>table.hasScope),'Visible sample tables need scoped column headers.');
    const leaveA11y=accessibilityChecks.find(x=>x.view==='leave-plan-book-mobile-320');
    assert(leaveA11y&&leaveA11y.tables.length>0&&leaveA11y.tables.every(table=>table.hasScope),'The mobile leave plan book needs scoped column headers.');
    accessibilityChecks.forEach(check=>{
      assert.equal(check.unlabeledButtons.length,0,check.view+' has unnamed visible buttons: '+JSON.stringify(check.unlabeledButtons));
      assert.equal(check.unlabeledInputs.length,0,check.view+' has unnamed visible inputs: '+JSON.stringify(check.unlabeledInputs));
      assert(check.dialogs.every(dialog=>dialog.modal==='true'&&(dialog.label||dialog.labelledBy)),check.view+' has an unnamed modal dialog.');
    });

    const byModule={};
    measurements.filter(x=>x.timing).forEach(x=>{(byModule[x.id]=byModule[x.id]||[]).push(x.timing);});
    const percentile=(values,p)=>{const sorted=values.slice().sort((a,b)=>a-b);return sorted.length?sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*p)-1)]:null;};
    const performanceSummary={source:'LS.shell.timings from local headless Chromium; route module-load/render timings only, not a production or target-device benchmark.',
      perModule:Object.fromEntries(Object.entries(byModule).map(([id,rows])=>[id,{samples:rows.length,loadMsMedian:percentile(rows.map(x=>x.loadMs),.5),loadMsP95:percentile(rows.map(x=>x.loadMs),.95),renderMsMedian:percentile(rows.map(x=>x.renderMs),.5),renderMsP95:percentile(rows.map(x=>x.renderMs),.95)}]))};
    const runFinishedAtUtc=new Date().toISOString();
    const checkpoint={runStartedAtUtc:EXECUTION_STARTED_AT_UTC,runFinishedAtUtc,
      kigaliOperationalDate:operationalDateAtUtc(runFinishedAtUtc),kigaliOperationalDateAtStart:operationalDateAtUtc(EXECUTION_STARTED_AT_UTC),
      fixtureDate:FIXTURE_DATE,fixtureClockUtc:FIXTURE_CLOCK_UTC,applicationVersion:APPLICATION_VERSION,sourceReference:SOURCE_REFERENCE,
      sourceBranch:SOURCE_BRANCH,sourceWorktreeModified:SOURCE_WORKTREE_MODIFIED};
    const timestampProvenance=Object.assign({},checkpoint,{harnessExecutionStartUtc:EXECUTION_STARTED_AT_UTC,
      syntheticApplicationClockUtc:FIXTURE_CLOCK_UTC,browserTimezone:BROWSER_TIMEZONE,
      weeklyPdf:{creationDate:weeklyPdfParsed.info.CreationDate||'',modificationDate:weeklyPdfParsed.info.ModDate||'',writtenAtUtc:pdfResult.writtenAtUtc||''},
      monthlyPdf:{creationDate:monthlyPdfParsed.info.CreationDate||'',modificationDate:monthlyPdfParsed.info.ModDate||'',writtenAtUtc:monthlyPdf.writtenAtUtc||''},
      interpretation:'The fixtureDate/fixtureClockUtc is a deterministic historical application clock for repeatable synthetic screenshots, not the current date. The checkpoint date is derived from actual UTC process times in Africa/Kigali. PDF CreationDate/ModDate are preserved as emitted by Chromium/Skia and are not source-record dates; no PDF metadata was rewritten.'});
    assert(axeChecks.length>0,'Axe checks were not executed.');
    const axeSummary=axeChecks.map(check=>({view:check.view,passes:check.passes,violations:check.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.totalNodes})),incomplete:check.incomplete}));
    const report={browser:browser.version(),sandboxEnabled:true,unsafeSandboxFlagsUsed:[],origin,syntheticIdentity:identity,
      desktopSiteMetrics,nativeMobileNavigation:nativeNav,viewportMatrix,nativeMobileSizes,measurements,zoomRecords,zoomEquivalentViewport,interactionChecks,themeVisualChecks,accessibilityChecks,axeChecks,axeSummary,
      protectedStateIntegrity:integrity,performanceSummary,timestampProvenance,
      print:{readOnlySchedule:printData.readOnly,months:printData.monthSections,crossYear:printData.crossYear,weekly:pdfResult,monthly:monthlyPdf,weeklyXlsx,monthlyXlsx,
        sourceParity:paritySummary,weeklyPdfInspection:weeklyPdfCheck,monthlyPdfInspection:monthlyPdfCheck,
        monthlySvgLength:printData.monthlySVG.length,weeklySvgLength:printData.weeklySVG.length,monthlyPngBytes:printData.monthlyPNG.length,weeklyPngBytes:printData.weeklyPNG.length,
        xlsx:printData.monthSummaries.map(({key,days,svgLength,xlsxBytes})=>({key,days,svgLength,xlsxBytes}))},
      externalRequestsBlocked:externalRequests,consoleErrors,pageErrors,requestFailures};
    fs.writeFileSync(path.join(OUT,'browser-qa-results.json'),JSON.stringify(report,null,2));
    fs.writeFileSync(path.join(OUT,'clock-correction-checkpoint.json'),JSON.stringify(checkpoint,null,2));
    fs.writeFileSync(path.join(OUT,'browser-qa-run-status.json'),JSON.stringify({status:'completed',...checkpoint,report:'browser-qa-results.json'},null,2));
    console.log(JSON.stringify({browser:report.browser,sandboxEnabled:report.sandboxEnabled,identity:report.syntheticIdentity,desktopSite:report.desktopSiteMetrics,
      nativeMobile:report.nativeMobileNavigation,matrixCases:report.measurements.length,documentOverflow:report.measurements.filter(x=>x.horizontalDocumentOverflow).map(x=>({id:x.id,size:x.size,width:x.docWidth,viewport:x.viewport.innerWidth})),
      zoom:report.zoomRecords,zoomEquivalentCases:report.zoomEquivalentViewport.length,print:report.print,protectedIntegrity:report.protectedStateIntegrity,performance:report.performanceSummary,
      themeVisualChecks:report.themeVisualChecks,axeSummary:report.axeSummary,timestampProvenance:report.timestampProvenance,
      externalBlocked:report.externalRequestsBlocked.length,consoleErrors:report.consoleErrors.slice(0,15),pageErrors:report.pageErrors.slice(0,10),requestFailures:report.requestFailures.slice(0,10),screenshots:fs.readdirSync(OUT).filter(x=>/\.png$/.test(x)).length},null,2));
    await mobile.close();await context.close();
  }finally{
    if(browser)await browser.close().catch(()=>{});
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{try{fs.mkdirSync(OUT,{recursive:true});const runFailedAtUtc=new Date().toISOString();fs.writeFileSync(path.join(OUT,'browser-qa-run-status.json'),JSON.stringify({status:'failed',runStartedAtUtc:EXECUTION_STARTED_AT_UTC,runFailedAtUtc,
  kigaliOperationalDateAtStart:operationalDateAtUtc(EXECUTION_STARTED_AT_UTC),kigaliOperationalDate:operationalDateAtUtc(runFailedAtUtc),fixtureDate:FIXTURE_DATE,
  fixtureClockUtc:FIXTURE_CLOCK_UTC,applicationVersion:APPLICATION_VERSION,sourceReference:SOURCE_REFERENCE,sourceBranch:SOURCE_BRANCH,
  sourceWorktreeModified:SOURCE_WORKTREE_MODIFIED,failure:error&&error.message||String(error)},null,2));}catch(_){}console.error(error&&error.stack||error);process.exitCode=1;});
