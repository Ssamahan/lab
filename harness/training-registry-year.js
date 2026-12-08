const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go,errors}=await boot('#/training'), S=w.LS.store,d=w.document;
 S.db().trainings.unshift(
  {id:'year-cross',title:'Cross year course',start:'2025-12-30',end:'2026-01-02',attendees:[]},
  {id:'year-one',title:'One day course',start:'2024-03-04',end:'2024-03-04',attendees:[]},
  {id:'year-missing',title:'Missing date course',attendees:[]});
 for(let i=0;i<90;i++) S.db().trainings.push({id:'more-'+i,title:'Extra '+i,start:'2023-01-01',attendees:[]});
 await go('#/training');d.querySelector('[data-search-training]').click();
 const date=id=>d.querySelector('[data-tr="'+id+'"] [data-label="Dates"]').textContent;
 ok(date('year-cross')==='30 Dec 2025 – 2 Jan 2026','both years visible for cross-year training');
 ok(date('year-one')==='4 Mar 2024','year visible for single day');
 ok(date('year-missing')==='—','missing dates are shown safely');
 ok(!!d.querySelector('[data-tr="more-89"]'),'records beyond first 80 are visible');
 const search=d.querySelector('#trSearch');search.value='2025';search.dispatchEvent(new w.Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,300));
 ok(!!d.querySelector('[data-tr="year-cross"]')&&!d.querySelector('[data-tr="year-one"]'),'search by year filters registry');
 ok(!errors.length,'no runtime errors',errors.join(' | '));done('training-registry-year');
})().catch(e=>{console.error(e);process.exit(1)});
