'use strict';
const assert=require('node:assert/strict'),{boot}=require('./env');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {w,dom}=await boot('#/roster');
 try{
  w.LS.sync.stopLive(); const S=w.LS.store,SH=w.LS.sheets,U=w.LSU,doc=w.document,db=S.db();
  const dates=['2026-12-25','2026-12-26','2026-12-27','2026-12-28','2026-12-29'];
  db.workingPlans['2026-12']={primary:{dates,staff:[{name:'Test Staff',codes:['D','','BE','D','D']}],meta:{period:'December 2026'}},versions:[]};
  db.holidays.push({date:'2026-12-29',name:'Custom holiday'});
  db.holidays.push({date:'2026-12-28',name:'Local Boxing observance'});
  const before=JSON.stringify(db.workingPlans['2026-12']);
  let guard=0;while(!doc.querySelector('[data-nav="0"]').textContent.includes('Dec')&&guard++<15){doc.querySelector('[data-nav="1"]').click();await wait(10);}
  doc.querySelector('[data-view="sheet"]').click();await wait(80);
  const svg=doc.querySelector('#sheetHost svg');assert(svg);
  for(const date of ['2026-12-25','2026-12-26','2026-12-28','2026-12-29']) assert(svg.querySelector('[data-holiday-date="'+date+'"]'),date);
  assert(!svg.querySelector('[data-holiday-date="2026-12-27"]'));
  assert.equal(svg.querySelector('[data-holiday-date="2026-12-28"] rect').getAttribute('fill'),'#F4CED3');assert(svg.outerHTML.includes('#BB5265'));assert(!svg.textContent.includes('Red columns: public holiday'));
  const monthlyHolidayNames=['Christmas Day — 25 Dec 2026','Boxing Day — 26 Dec 2026','Local Boxing observance — 28 Dec 2026','Custom holiday — 29 Dec 2026'];
  const holidayText=[...svg.querySelectorAll('text')].map(node=>node.textContent).join('\n');
  const holidayOrder=monthlyHolidayNames.map(name=>holidayText.indexOf(name));
  assert(svg.textContent.includes('Public holidays:'),'the monthly sheet labels its public-holiday list');
  assert(holidayOrder.every((at,i)=>at>=0&&(i===0||at>holidayOrder[i-1])),'the monthly sheet lists every public holiday in calendar order');
  assert(!svg.textContent.includes('Before employment'),'the old Before employment key is absent');
  assert(!SH.keyOrder.includes('BE')&&SH.codes.includes('BE')&&SH.styleOf('BE').hatch,'BE remains a hatched shift code but is no longer a key');
  assert(svg.outerHTML.includes('stroke-dasharray="7 5"'),'a BE plan cell still uses the hatch');
  const svgTextNodes=[...svg.querySelectorAll('text')];
  const contactHeading=svgTextNodes.find(node=>node.textContent==='Staff contacts:');
  const signHeading=svgTextNodes.find(node=>node.textContent==='Prepared by:');
  const contactCard=[...svg.querySelectorAll('rect')].find(node=>node.getAttribute('fill')==='#F7F9FD'&&Number(node.getAttribute('height'))===70&&Number(node.getAttribute('y'))>Number(contactHeading.getAttribute('y')));
  assert(contactHeading&&signHeading&&contactCard,'the contact card and signatory block are present');
  const contactBottom=Number(contactCard.getAttribute('y'))+Number(contactCard.getAttribute('height'));
  assert(Number(signHeading.getAttribute('y'))-contactBottom>=70,'the signatory block has extra space after contacts');
  const signLabels=svgTextNodes.filter(node=>['Prepared by:','Verified by:','Approved by:'].includes(node.textContent));
  assert(signLabels.length===3&&signLabels.every(node=>Number(node.getAttribute('font-size'))>=30),'all three signatory labels are larger and legible');
  w.TextEncoder=w.TextEncoder||require('node:util').TextEncoder;
  const xlsxPlan=Object.assign({},db.workingPlans['2026-12'].primary,{displayHolidays:{
    '2026-12-29':'Custom holiday','2026-12-28':'Local Boxing observance',
    '2026-12-26':'Boxing Day','2026-12-25':'Christmas Day'
  }});
  const xlsxBlob=SH.monthlyXLSX(xlsxPlan);
  const xlsxBytes=await new Promise(resolve=>{const reader=new w.FileReader();reader.onload=()=>resolve(reader.result);reader.readAsArrayBuffer(xlsxBlob);});
  const xlsxText=Buffer.from(xlsxBytes).toString('utf8');
  const xlsxOrder=monthlyHolidayNames.map(name=>xlsxText.indexOf(name));
  assert(xlsxText.includes('Public holidays'),'the monthly workbook includes its holiday section');
  assert(xlsxOrder.every((at,i)=>at>=0&&(i===0||at>xlsxOrder[i-1])),'the monthly workbook lists every public holiday in calendar order');
  assert(!xlsxText.includes('Hatched — before employment'),'the workbook key omits the Before employment entry');
  assert(xlsxText.includes('>BE</t>'),'the BE shift code remains in the plan grid export');
  assert(xlsxText.includes('<font><b/><sz val="16"/>')&&xlsxText.includes('s="17"')&&xlsxText.includes('s="18"'),'the workbook signature block uses larger, distinct label/name/role styles');
  const seen=[];SH.toPNG=async s=>{seen.push(['png',s]);return new w.Blob();};SH.toPDF=async s=>{seen.push(['pdf',s]);return new w.Blob();};U.download=()=>{};
  doc.querySelector('[data-sheet-png]').click();doc.querySelector('[data-sheet-pdf]').click();await wait(30);
  assert.deepEqual(seen.map(x=>x[0]),['png','pdf']);for(const item of seen) assert(item[1].includes('data-holiday-date="2026-12-28"'));
  assert.equal(JSON.stringify(db.workingPlans['2026-12']),before);
  const data={weekStart:'2026-12-28',dates:['2026-12-28','2026-12-29','2027-01-02'],services:[{name:'Test'}],weekend:{'2026-12-28':'Holiday','2027-01-02':'Saturday'},dayDuty:{},displayHolidays:{'2026-12-28':'Boxing Day observed','2026-12-29':'Custom holiday'},trainingConflicts:2,overLimit:['2026-12-28']};
  const week=SH.weeklySVG(data);const parsed=new w.DOMParser().parseFromString(week,'image/svg+xml');assert(!parsed.querySelector('parsererror'));assert(parsed.querySelector('[data-holiday-date="2026-12-28"]'));assert(parsed.querySelector('[data-holiday-date="2026-12-29"]'));assert(!parsed.querySelector('[data-holiday-date="2027-01-02"]'));assert(week.includes('#FBE5E8'));
  assert(!week.includes('Roster conflicts omitted from this sheet'),'the roster export omits the conflicts warning');
  assert(week.includes('More than six non-reserve day staff: review 2C on 2026-12-28.'),'the separate 2C warning remains');
  assert(week.includes('Boxing Day observed — 28 Dec 2026')&&week.includes('Custom holiday — 29 Dec 2026'),'the red-column note names each holiday and its date');
  console.log('roster-holiday-export203: monthly preview, PNG/PDF input, local and reference holidays, weekend distinction and weekly SVG passed');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
