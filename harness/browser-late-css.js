'use strict';
/* v6.9.211 — the console surfaces (modules.css, command-center.css) are requested after the
   first paint, and the export engine (sheets.js) only when something exports. In a real
   browser this holds the two promises that make that safe:
     · the signed-in console is drawn only once both sheets are applied — never unstyled,
       even when a sheet is slow (the splash stays up meanwhile);
     · a screen that exports fetches the engine on tap and then exports as before.
   Also: the sign-in page is styled without either sheet, and the splash has its own. */
const {chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
let pass=0,fail=0; const fails=[];
const ok=(c,label,extra)=>{ if(c){ pass++; console.log('  ✓ '+label); } else { fail++; fails.push(label); console.log('  ✗ '+label+(extra!==undefined?'  → '+extra:'')); } };
const ORIGIN='http://127.0.0.1:8000';
(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
  const errors=[];
  let serverSignedIn=true;
  try{
    /* one context only: this headless build is single-process, and a second context ends it */
    const context=await browser.newContext({viewport:{width:360,height:780}});
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push('pageerror: '+e.message));
    page.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource/.test(m.text())) errors.push('console: '+m.text()); });
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.route('**/api/lab-auth/session',route=>serverSignedIn
      ?route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,user:{username:'test',name:'Test',role:'Admin'},expires_at:new Date(Date.now()+3600000).toISOString()})})
      :route.fulfill({status:401,contentType:'application/json',body:'{"ok":false,"error":"signed_out"}'}));
    /* A hash-only navigation does not reload the document; leaving the origin and coming back does. */
    const visit=async(hash)=>{ await page.goto('about:blank'); await page.goto(ORIGIN+'/#'+hash); };

    /* ── 1 · signed in, with the console sheet held back: the splash stays, nothing unstyled ── */
    await page.route('**/sw.js',r=>r.abort());
    await page.goto(ORIGIN+'/check.html');
    await page.evaluate(()=>{ localStorage.setItem('late.allowSession','1'); });
    let release=null;
    await page.route('**/assets/css/modules.css*',async route=>{ await new Promise(r=>{ release=r; }); await route.continue(); });
    await page.goto(ORIGIN+'/#/dash',{waitUntil:'commit'});
    await page.waitForTimeout(1500);
    ok(typeof release==='function','the console sheet was asked for after the first paint');
    const during=await page.evaluate(()=>({app:document.getElementById('app').hidden,splash:!!document.getElementById('boot')&&!document.getElementById('boot').classList.contains('done'),sheets:!!window.LS.sheets}));
    ok(during.app,'the console is not drawn while its sheet is still arriving');
    ok(during.splash,'and the splash is still up, so no blank or unstyled screen shows');
    ok(!during.sheets,'the export engine is not part of the first load');
    if(release) release();
    await page.locator('.cc-kpis .cc-kpi').first().waitFor({state:'attached',timeout:20000});
    await page.unroute('**/assets/css/modules.css*'); await page.unroute('**/sw.js');
    const styled=await page.evaluate(()=>{ const b=document.querySelector('.cc-block'); return {border:getComputedStyle(b).borderTopWidth,radius:getComputedStyle(b).borderTopLeftRadius,late:document.querySelectorAll('link[data-css-late]').length,ready:!!(window.LS_cssReady&&window.LS_cssReady.done)}; });
    ok(styled.ready&&styled.late===2,'once the sheet lands the console is drawn');
    ok(styled.border==='1px'&&styled.radius==='12px','with the Command Center sheet applied',JSON.stringify(styled));

    /* ── 2 · the roster sheet view and the report export fetch the engine on tap ── */
    await visit('/roster');
    await page.locator('[data-view="sheet"]').waitFor({timeout:20000});
    const before=await page.evaluate(()=>!!window.LS.sheets);
    await page.locator('[data-view="sheet"]').click();
    await page.locator('#sheetHost svg').waitFor({timeout:15000});
    ok(!before&&await page.evaluate(()=>!!window.LS.sheets),'the working-plan sheet fetches the export engine when opened');
    ok(await page.locator('#sheetHost svg').count()===1,'and then draws the sheet');
    /* a fresh document: the engine is not loaded here, and the export is what fetches it */
    await visit('/reports');
    await page.locator('[data-export]').first().waitFor({timeout:20000});
    ok(await page.evaluate(()=>!window.LS.sheets),'the export engine is absent before the report export');
    await page.evaluate(()=>{ const orig=LS.shell.ensureCore.bind(LS.shell); LS.shell.ensureCore=k=>orig(k).then(()=>{ if(k==='sheets') LS.sheets.offerReport=()=>{ window.__offered=(window.__offered||0)+1; }; }); });
    await page.locator('[data-export]').first().click();
    await page.waitForFunction(()=>(window.__offered||0)>0,null,{timeout:15000}).catch(()=>{});
    const report=await page.evaluate(()=>({offered:window.__offered||0,toast:/not available yet/.test(document.body.textContent)}));
    ok(report.offered===1,'the monthly report export fetches the engine and offers the return');
    ok(!report.toast,'without the "not available" message');

    /* ── 3 · signed out: the static landing is first; explicit sign-in uses its own sheets ── */
    serverSignedIn=false;
    await page.goto(ORIGIN+'/check.html');
    await page.evaluate(()=>{ localStorage.setItem('late.allowSession','0'); localStorage.removeItem('labSystems.session.v2'); });
    await visit('/login');
    await page.locator('#landing:not([hidden])').waitFor({state:'visible',timeout:20000});
    await page.locator('#landSignIn').click();
    await page.locator('#authForm').waitFor({state:'visible',timeout:20000});
    await page.locator('#boot').waitFor({state:'detached',timeout:5000}).catch(()=>{});
    const anon=await page.evaluate(()=>({late:document.querySelectorAll('link[data-css-late]').length,sheets:!!window.LS.sheets,
      submit:getComputedStyle(document.querySelector('.login-submit')||document.querySelector('#authForm button[type=submit]')).height,
      splash:(()=>{ const b=document.getElementById('boot'); return !b||getComputedStyle(b).visibility==='hidden'; })()}));
    ok(anon.late===2,'both console sheets are requested after the first paint');
    ok(!anon.sheets,'and the export engine is not');
    ok(anon.submit==='48px','the sign-in button is styled (48px) without waiting for them',anon.submit);
    ok(anon.splash,'and the splash has given way to the explicitly opened sign-in form');
    ok(errors.length===0,'no page errors',errors.join(' | '));
  }catch(e){ fail++; fails.push('suite threw: '+(e&&e.message)); console.log('  ✗ suite threw: '+e.message); }
  await browser.close();
  console.log('\nbrowser-late-css: '+pass+' passed, '+fail+' failed'+(fail?'\n  failed: '+fails.join(' | '):''));
  process.exit(fail?1:0);
})();
