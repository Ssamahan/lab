'use strict';
/* Quality-gate captures for the sign-in page: light and dark at 360 / 768 / 1280, plus the
   loading, error, lock-out, offline and session-expired states on a phone width.
   Not part of CI — run locally:  cd harness && node browser-login-screens.js  */
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright-core'),binary=require('@sparticuz/chromium');
const OUT=path.resolve(__dirname,'../deliverables/login-redesign');fs.mkdirSync(OUT,{recursive:true});
(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
  const errors=[];
  try{
    /* One page for every capture: this headless build runs single-process and does not
       survive a second browser context. */
    const context=await browser.newContext({viewport:{width:360,height:780},deviceScaleFactor:1});
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    for(const theme of ['porcelain','ink']){
      for(const width of [360,768,1280]){
        await page.setViewportSize({width,height:width<768?780:width===768?1024:900});
        await page.goto('http://127.0.0.1:8000/#/login');await page.locator('#landSignIn').waitFor({state:'visible'});await page.locator('#landSignIn').click();await page.locator('#authUser').waitFor({state:'visible'});
        await page.evaluate(t=>{LS.store.settings().theme=t;LS.store.save();LS.shell.applyTheme();},theme);
        await page.waitForTimeout(350);
        const facts=await page.evaluate(()=>{
          const el=document.getElementById('auth'),card=document.querySelector('#auth .auth-card').getBoundingClientRect(),btn=document.querySelector('#authSubmit').getBoundingClientRect(),input=document.querySelector('#authPass');
          const cs=getComputedStyle(input);
          return {theme:document.documentElement.getAttribute('data-theme'),overflow:el.scrollWidth>el.clientWidth+1,card:Math.round(card.width),button:Math.round(btn.height),focus:document.activeElement&&document.activeElement.id,color:cs.color,bg:cs.backgroundColor,columns:getComputedStyle(document.querySelector('#auth .login-grid')).gridTemplateColumns.split(' ').length};
        });
        if(facts.overflow) throw Error('horizontal overflow '+JSON.stringify(facts));
        if(facts.button<48) throw Error('primary button under 48px '+JSON.stringify(facts));
        if(facts.focus!=='authUser') throw Error('first field not focused '+JSON.stringify(facts));
        if(theme==='porcelain'&&facts.color!=='rgb(28, 25, 23)') throw Error('light ink token not applied '+JSON.stringify(facts));
        if(theme==='ink'&&facts.color!=='rgb(245, 245, 244)') throw Error('dark ink token not applied '+JSON.stringify(facts));
        if(width===360&&facts.columns!==1) throw Error('phone layout is not one column '+JSON.stringify(facts));
        if(width===1280&&facts.columns!==2) throw Error('desktop layout is not two columns '+JSON.stringify(facts));
        await page.screenshot({path:path.join(OUT,`login-${theme}-${width}.png`),fullPage:true});
        console.log(`${theme} ${width}: card ${facts.card}px · button ${facts.button}px · ${facts.columns} column(s) · focus ${facts.focus}`);
      }
    }
    /* States on a phone. */
    await page.setViewportSize({width:360,height:780});
    await page.goto('http://127.0.0.1:8000/#/login');await page.locator('#landSignIn').waitFor({state:'visible'});await page.locator('#landSignIn').click();await page.locator('#authUser').waitFor({state:'visible'});
    await page.evaluate(()=>{LS.store.settings().theme='porcelain';LS.store.save();LS.shell.applyTheme();});
    await page.locator('#authUser').fill('nobody');await page.locator('#authPass').fill('not-the-password');
    await page.evaluate(()=>{const f=document.getElementById('authForm');f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    await page.waitForTimeout(60);
    await page.screenshot({path:path.join(OUT,'login-state-loading-360.png'),fullPage:true});
    await page.locator('#authErr').waitFor({state:'visible'});await page.waitForTimeout(80);
    await page.screenshot({path:path.join(OUT,'login-state-error-360.png'),fullPage:true});
    await page.evaluate(()=>localStorage.setItem('labSystems.attempts.v1',JSON.stringify({nobody:{count:4,until:Date.now()+5*60000}})));
    await page.evaluate(()=>{const f=document.getElementById('authForm');f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    await page.waitForFunction(()=>document.getElementById('authErr').textContent.startsWith('Too many attempts'));
    await page.screenshot({path:path.join(OUT,'login-state-locked-360.png'),fullPage:true});
    await page.evaluate(()=>localStorage.removeItem('labSystems.attempts.v1'));
    await context.setOffline(true);await page.waitForTimeout(120);
    if(!await page.locator('#authOffline').isVisible()) throw Error('offline banner not shown');
    await page.screenshot({path:path.join(OUT,'login-state-offline-360.png'),fullPage:true});
    await context.setOffline(false);
    await page.evaluate(()=>localStorage.setItem('labSystems.session.v2',JSON.stringify({userId:'u1',expires:Date.now()-1000})));
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.waitForTimeout(80);
    if(!await page.locator('#authSessionExpired').isVisible()) throw Error('expired banner not shown');
    await page.screenshot({path:path.join(OUT,'login-state-expired-360.png'),fullPage:true});
    await page.evaluate(()=>localStorage.removeItem('labSystems.session.v2'));
    /* Keyboard-only pass: Tab reaches the eye toggle and the submit button. */
    await page.evaluate(()=>document.getElementById('authUser').focus());
    await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    const reached=await page.evaluate(()=>document.activeElement&&(document.activeElement.id||document.activeElement.tagName));
    if(reached!=='authShowPw') throw Error('Tab order unexpected: '+reached);
    console.log('states captured · keyboard Tab reaches the show/hide control');
    await context.close();
    if(errors.length) throw Error(errors.join(' | '));
    console.log('login screenshots written to '+path.relative(path.resolve(__dirname,'..'),OUT));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
