const {boot,ok,done}=require('./env');
(async()=>{
 const {w,go}=await boot('#/dash');w.LS.sync.stopLive();await go('#/dash');
 const d=w.document,root=d.getElementById('page'),header=root.querySelector('.cc-header');
 ok(!!header&&header.querySelector('.cc-eyebrow').textContent.includes('Command Center')&&header.querySelector('#cc-title').textContent.length>5,'Command Center renders its current operational header');
 ok(!!header&&!/All systems operational/.test(header.textContent),'header avoids an unverified all-systems status claim');
 ok(!!header.querySelector('[data-cc-search]')&&root.querySelectorAll('.cc-quick .cc-quick-btn').length===4,'Command Center retains search and role-aware quick actions');
 await go('#/stock');
 ok(!!d.querySelector('#stkTable')&&!!d.querySelector('[data-pr]')&&!!d.querySelector('[data-receive]'),'stock register and actions remain available');
 ok(d.querySelector('#stockBody').textContent.includes('reconcile'),'stock reconciliation warning remains visible');
 done('design174');
})().catch(e=>{console.error(e);process.exit(1)});
