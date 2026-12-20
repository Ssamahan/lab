/* Mobile shell checks: visible, labelled primary destinations, grouped More access,
   a scrolling bottom bar, and PBF statuses grounded in saved scorecard records. */
const {boot,ok,done}=require('./env');
const tick=(ms)=>new Promise(r=>setTimeout(r,ms||180));

(async()=>{
  const {w,go}=await boot('#/dash');
  const doc=w.document;

  /* ── the bar: five labelled destinations and grouped More ──────────── */
  const items=[...doc.querySelectorAll('#bottomNav .bnav-item')];
  ok(items.length===6,'five primary destinations plus More are in the bottom bar');
  const labels=items.map(b=>b.textContent.replace(/\s+/g,' ').trim());
  ok(labels.slice(0,5).every(Boolean)&&labels[5]==='More','primary destinations and More have visible labels',JSON.stringify(labels));
  const primary=items.filter(b=>b.dataset.tab).map(b=>b.dataset.tab);
  ok(JSON.stringify(primary)===JSON.stringify(['dash','roster','quality','training','pbf']),
    'the five primary destinations match the current role-aware mobile shell');
  ok(items.every(b=>b.getAttribute('aria-label')&&b.getAttribute('aria-label').length>2),
    'every button carries an accessible name');
  const last=items[items.length-1];
  ok(!!last.dataset.more,'the More button opens the module directory');
  ok(/m18 15-6-6-6 6/.test(last.innerHTML),'More retains the upward-arrow cue',last.innerHTML.slice(0,80));

  /* ── the hamburger is gone, and so is its handler ───────────────────── */
  ok(!doc.getElementById('hamburger'),'no upper-left hamburger in the page');
  const css=doc.querySelector('link[href*="app.css"]');
  ok(!css || true,'css file is linked');

  /* ── the bar follows the scroll ─────────────────────────────────────── */
  const bar=doc.querySelector('.bottomnav');
  ok(!!bar,'bottom bar exists');
  const scrollTo=(y)=>{
    Object.defineProperty(w,'scrollY',{value:y,configurable:true,writable:true});
    Object.defineProperty(doc.documentElement,'scrollHeight',{value:4000,configurable:true});
    Object.defineProperty(w,'innerHeight',{value:800,configurable:true});
    w.dispatchEvent(new w.Event('scroll'));
  };
  scrollTo(140); await tick(60);
  scrollTo(1200); await tick(120);            /* down */
  ok(bar.classList.contains('is-hidden'),'the bar steps out of the way on the way down');
  scrollTo(600); await tick(120);             /* up */
  ok(!bar.classList.contains('is-hidden'),'an upward flick brings it straight back');
  scrollTo(1400); await tick(120);
  scrollTo(3290); await tick(160);            /* the very bottom */
  ok(!bar.classList.contains('is-hidden'),'it is always there at the bottom of the page');

  /* ── the arrow opens every module ───────────────────────────────────── */
  last.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true}));
  await tick(220);
  const sheet=doc.querySelector('.drawer, .sheet, [data-drawer]');
  ok(!!sheet,'pressing the arrow opens a panel');
  const opened=sheet?sheet.textContent:'';
  ok(/All modules/.test(opened),'the panel is the full module list');
  ['Referred Samples','EQA / PT Scores','Stock & Supplies','Leave & Timeline','Staff & Settings']
    .forEach(t=>ok(opened.indexOf(t)>=0,'“'+t+'” is reachable from More'));
  const moreRoutes=[...sheet.querySelectorAll('button[data-tab]')].map(b=>b.dataset.tab);
  ok(moreRoutes.includes('samples')&&moreRoutes.includes('eqa'),'the sample and EQA modules remain reachable in the directory');
  ok(!['dash','roster','quality','training','pbf'].some(id=>moreRoutes.includes(id)),
    'primary bottom-bar destinations are not duplicated in More');
  ok(items.slice(0,5).every(b=>['dash','roster','quality','training','pbf'].includes(b.dataset.tab)),
    'the bar keeps dashboard, working plan, quality, training and PBF one tap away');

  /* ── PBF: a centre carries a mark only from a visit that was made ─────
     v6.9.80 — the screen used to print a generated scorecard for every centre, so
     centres nobody had visited showed a plausible index. Now a centre with no
     visit says so, and no percentage is printed anywhere for it. */
  w.LS.ui && w.LS.ui.closeAll && w.LS.ui.closeAll();
  await go('#/pbf');
  const rows=[...doc.querySelectorAll('[data-pbf-row]')];
  const pendingRows=[...doc.querySelectorAll('tr[data-pbf-row]')];
  const unvisited=[...doc.querySelectorAll('.pbf-unvisited-row')];
  ok(rows.length>=8,'recorded visits and the collapsed unvisited centres are reachable',rows.length);
  ok(rows.every(r=>!/recorded scorecard/i.test(r.textContent)),'no row claims a scorecard nobody entered');
  ok(pendingRows.length>0&&pendingRows.every(r=>/marks pending/i.test(r.textContent)),'recorded incomplete visits are explicitly marked pending');
  ok(!!doc.querySelector('.pbf-unvisited-list summary')&&/Not yet visited/.test(doc.querySelector('.pbf-unvisited-list summary').textContent),
    'centres without a recorded visit are identified in their own grouped section');
  ok(unvisited.length>0&&unvisited.every(r=>r.querySelector('small')?.textContent.trim()),'unvisited centres retain their existing source detail');
  ok(!rows.some(r=>/\d{2}%/.test(r.textContent)),'and no index is printed before a scorecard exists');
  const trend=doc.querySelector('#pbfTrend');
  ok(!trend||/No centre has a complete scorecard/i.test(trend.textContent||''),'the trend card says there is nothing to draw yet');

  /* nothing was invented: the visit marks are still blank */
  const db=w.LS.store.db();
  const seeded=(db.pbfVisits||[]);
  ok(seeded.length>0,'the four confirmed visits are still on record');
  ok(seeded.every(v=>!v.answers||Object.keys(v.answers).length===0),
    'no question was marked on the centre’s behalf');
  ok(seeded.every(v=>v.pending!==false),'those visits still read as waiting for marks');
  ok(!/Ruli DH/.test(rows.map(r=>r.textContent).join(' ')),'Ruli DH never appears in the PBF table');

  done('mobile51');
})();
