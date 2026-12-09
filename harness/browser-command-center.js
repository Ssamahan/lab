'use strict';
/* Quality-gate captures for the Command Center: light and dark at 360 / 768 / 1280, the
   role-aware navigation, the offline strip and the sticky quick-action bar. */
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const OUT=path.resolve(__dirname,'../deliverables/command-center');fs.mkdirSync(OUT,{recursive:true});
const SESSION=JSON.stringify({userId:'u1',started:Date.now(),last:Date.now(),expires:Date.now()+86400000,persist:true,method:'password'});
(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
  const errors=[];
  try{
    const context=await browser.newContext({viewport:{width:360,height:780},deviceScaleFactor:1});
    /* Runs before the app's scripts on every navigation, so a role switch made between
       loads survives the previous page writing its own session back on unload. */
    await context.addInitScript(s=>{ try{ const who=localStorage.getItem('labSystems.test.role')||'u1'; localStorage.setItem('labSystems.session.v2',JSON.stringify({...JSON.parse(s),userId:who})); }catch(e){} },SESSION);
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource/.test(m.text())) errors.push('console: '+m.text()); });
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    for(const theme of ['porcelain','ink']){
      for(const width of [360,768,1280]){
        await page.setViewportSize({width,height:width<768?780:width===768?1024:900});
        await page.goto('http://127.0.0.1:8000/#/dash');
        await page.locator('.cc-kpis .cc-kpi').first().waitFor({state:'visible',timeout:20000});
        await page.locator('[data-block="today"][data-state="ready"]').waitFor({timeout:20000});
        await page.locator('[data-block="network"][data-state="ready"]').waitFor({timeout:20000});
        await page.waitForFunction(()=>!document.querySelector('[data-pending]'),null,{timeout:20000});
        await page.evaluate(t=>{LS.store.settings().theme=t;LS.store.save();LS.shell.applyTheme();},theme);
        /* transient toasts (update-ready, sync-unreachable while external hosts are blocked here) are not part of the layout under review */
        await page.evaluate(()=>{ if(LS.ui&&LS.ui.closeAll) LS.ui.closeAll(); });
        await page.waitForTimeout(400);
        if(width<=768){ await page.waitForFunction(()=>document.querySelector('.cc-quick.cc-quick-raised'),null,{timeout:5000}); await page.waitForTimeout(350); }
        const facts=await page.evaluate(()=>{
          const el=document.getElementById('page'),kpis=document.querySelectorAll('.cc-kpi'),grid=getComputedStyle(document.querySelector('.cc-kpis'));
          const quick=document.querySelector('.cc-quick'),nav=document.getElementById('bottomNav');
          const qs=quick&&quick.getBoundingClientRect(),ns=nav&&nav.getBoundingClientRect();
          const ink=getComputedStyle(document.querySelector('.cc-header h1')).color;
          return {theme:document.documentElement.getAttribute('data-theme'),overflow:el.scrollWidth>el.clientWidth+1,kpis:kpis.length,cols:grid.gridTemplateColumns.split(' ').length,
            chips:document.querySelectorAll('.cc-chip').length,allclear:!!document.querySelector('[data-allclear]'),
            quickBottom:qs&&Math.round(qs.bottom),navTop:ns&&Math.round(ns.top),navDisplay:nav&&getComputedStyle(nav).display,
            navItems:[...document.querySelectorAll('#bottomNav .bnav-item')].map(b=>b.getAttribute('aria-label')),
            ink,today:document.querySelector('[data-block="today"]').getAttribute('data-state')==='ready',network:document.querySelector('[data-block="network"]').getAttribute('data-state')==='ready',
            sync:document.querySelector('[data-cc-sync-label]').textContent,clock:document.querySelector('[data-cc-clock]').textContent};
        });
        if(facts.overflow) throw Error('horizontal overflow '+JSON.stringify(facts));
        if(facts.kpis!==6) throw Error('expected six KPI cards '+JSON.stringify(facts));
        if(width===360&&(facts.cols!==2||facts.chips+facts.allclear===0)) throw Error('phone KPI grid / attention strip '+JSON.stringify(facts));
        if(width===1280&&facts.cols!==4) throw Error('desktop KPI grid '+JSON.stringify(facts));
        if(!facts.today||!facts.network) throw Error('today / network block not ready '+JSON.stringify(facts));
        if(theme==='porcelain'&&facts.ink!=='rgb(28, 25, 23)') throw Error('light ink token '+JSON.stringify(facts));
        if(theme==='ink'&&facts.ink!=='rgb(245, 245, 244)') throw Error('dark ink token '+JSON.stringify(facts));
        if(width<=768){ if(facts.navDisplay==='none') throw Error('bottom tab bar hidden on phone'); if(facts.quickBottom>facts.navTop+1) throw Error('quick bar overlaps the tab bar '+JSON.stringify(facts)); }
        if(!/^\d\d:\d\d$/.test(facts.clock)) throw Error('Kigali clock not ticking '+JSON.stringify(facts));
        await page.screenshot({path:path.join(OUT,`command-center-${theme}-${width}.png`),fullPage:true});
        console.log(`${theme} ${width}: ${facts.kpis} KPIs in ${facts.cols} columns · ${facts.chips} attention chips · nav ${facts.navItems.join('/')} · sync "${facts.sync}" · clock ${facts.clock}`);
      }
    }
    /* Offline strip + sync badge on a phone. */
    await page.setViewportSize({width:360,height:780});
    await context.setOffline(true);await page.waitForTimeout(250);
    const off=await page.evaluate(()=>({strip:!document.getElementById('page').querySelector('.cc-offline')?.hidden,sync:document.querySelector('[data-cc-sync-label]').textContent,tone:document.querySelector('[data-cc-sync]').getAttribute('data-tone')}));
    if(!off.strip||off.tone!=='offline') throw Error('offline state not shown '+JSON.stringify(off));
    await page.screenshot({path:path.join(OUT,'command-center-state-offline-360.png'),fullPage:true});
    await context.setOffline(false);
    console.log('offline strip and sync badge: '+JSON.stringify(off));
    /* Search opens the palette. */
    await page.locator('[data-cc-search]').click();await page.waitForTimeout(300);
    const palette=await page.evaluate(()=>!!document.querySelector('.cmdk, [data-palette], #palette, .palette, .drawer'));
    if(!palette) throw Error('search button did not open the palette');
    await page.keyboard.press('Escape');
    console.log('search button opens the command palette');
    /* Role awareness: a Viewer never sees Training Revenue (sysadmin-only) in the rail,
       the More sheet or the tab bar, and gets no write quick actions. Same page — this
       headless build does not survive a second browser context. */
    await page.setViewportSize({width:1280,height:900});
    for(const [id,role] of [['u4','Viewer'],['u5','Reviewer'],['u3','Technologist']]){
      await page.evaluate(k=>{ localStorage.setItem('labSystems.test.role',k); },id);
      await page.goto('http://127.0.0.1:8000/?role='+id+'#/dash');await page.locator('.cc-kpis .cc-kpi').first().waitFor({state:'visible',timeout:20000});
      await page.locator('[data-block="today"][data-state="ready"]').waitFor({timeout:20000});
      const r=await page.evaluate(async()=>{
        const rail=[...document.querySelectorAll('.nav-item .lbl')].map(e=>e.textContent.trim());
        const tabs=[...document.querySelectorAll('#bottomNav .bnav-item')].map(b=>b.getAttribute('aria-label'));
        const greeting=document.querySelector('.cc-header h1').textContent,eyebrow=document.querySelector('.cc-eyebrow').textContent;
        document.querySelector('[data-more]')&&document.querySelector('[data-more]').click();await new Promise(r=>setTimeout(r,150));
        const more=[...document.querySelectorAll('.drawer .choice .ct, .drawer .choice')].map(e=>e.textContent.trim());
        const quick=[...document.querySelectorAll('.cc-quick a, .cc-quick-readonly a')].map(e=>e.textContent.trim());
        return {role:LS.auth.user.role,rail,tabs,greeting,eyebrow,more,quick};
      });
      const every=[...r.rail,...r.more];
      if(every.some(t=>/Training Revenue/i.test(t))) throw Error(role+' sees the private training revenue screen '+JSON.stringify(r));
      if(!r.eyebrow.includes(role)) throw Error('role not shown in header '+JSON.stringify(r));
      if(/^(Viewer|Reviewer)$/.test(role)&&(r.quick.some(t=>/New referral|Add NC|Log stock/i.test(t)))) throw Error(role+' offered write actions '+JSON.stringify(r));
      if(role==='Technologist'&&r.quick.length<4) throw Error('bench staff missing quick actions '+JSON.stringify(r));
      console.log(`${role}: rail ${r.rail.length} screens · More ${r.more.filter(t=>t&&!/Keyboard|Install/.test(t)).length} · quick actions ${r.quick.join(', ')} · "${r.greeting}"`);
      if(role==='Viewer') await page.screenshot({path:path.join(OUT,'command-center-viewer-1280.png'),fullPage:true});
    }
    await context.close();
    if(errors.length) throw Error(errors.join(' | '));
    console.log('command center screenshots written to '+path.relative(path.resolve(__dirname,'..'),OUT));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
