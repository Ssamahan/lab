const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go}=await boot('#/pbf');
 const S=w.LS.store,P=w.LS.modules.pbf,d=w.document;
 const pendingKpi=[...d.querySelectorAll('.pbf-summary-kpis .kpi')].find(card=>card.querySelector('.kpi-label')?.textContent.trim()==='Marks pending');
 ok(pendingKpi?.querySelector('.kpi-value span')?.dataset.count==='4'&&pendingKpi.querySelector('.kpi-foot').textContent.includes('Visits recorded without a full scorecard'),'marks pending counts confirmed recorded visits, not centres without scores');
 S.db().pbfVisits.push({id:'test177',hcName:'Coko HC',date:'2026-10-21',quarter:'Q1',fy:w.LSU.fyLabel(),assessor:'Example assessor',answers:Object.fromEntries(P.questions().map(q=>[q.id,q.max])),qids:P.questions().map(q=>q.id)});
 await go('#/pbf');
 const text=d.querySelector('#app').textContent;
 ok(text.includes('Example assessor')&&!/scored on \\d+ questions/.test(text),'centre rows omit question count but retain assessor');
 const cal=d.querySelector('#pbfCal');
 ok(cal&&!!cal.closest('.pbf-supervision-blocks'),'calendar and plan list are separate layout blocks');

 const {w:signedOut}=await boot('#/dash');
 const sd=signedOut.document;
 signedOut.LS.auth.user=null;
 signedOut.location.hash='#/pbf';
 await signedOut.LS.shell.route();
 await new Promise(resolve=>setTimeout(resolve,80));
 ok(!sd.querySelector('#page[data-route="pbf"]'),'a signed-out deep link does not render the PBF route');
 ok(sd.querySelector('#landing')&&!sd.querySelector('#landing').hidden&&sd.querySelector('#auth').hidden&&sd.querySelector('#app').hidden,'the signed-out route resolves only to the static landing, not sign-in or the register');
 const denied=await signedOut.LS.sync.visitorRead();
 ok(!denied.ok&&/sign in/i.test(denied.reason),'the retired anonymous read path fails without contacting the register');
 done('pbf-layout177');
})().catch(e=>{console.error(e);process.exit(1)});
