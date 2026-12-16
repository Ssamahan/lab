/* Auth security and retired visitor entry — exercised against the real booted app.
   Usage:  cd harness && node auth-redaction178.js */
const {boot, ok, done} = require('./env');
const nodeCrypto = require('crypto');

(async()=>{
  const {w, errors} = await boot('#/dash', {
    authProvider:'local',
    seed(win){
      /* jsdom implements getRandomValues but not WebCrypto's subtle interface; the
         password and TOTP paths need it, so the Node runtime's is grafted on. */
      try{
        win.crypto.subtle=nodeCrypto.webcrypto.subtle;
        win.crypto.getRandomValues=nodeCrypto.webcrypto.getRandomValues.bind(nodeCrypto.webcrypto);
      }catch(e){}
    }
  });

  ok(!errors.length || errors.every(e=>/favicon|Not implemented/.test(e)), 'boot without errors', errors.join(' | '));
  ok(!!w.LSC, 'crypto module loaded (assets/js/core/crypto.js)');
  ok(w.eval("LS.auth.users[0].passHash.indexOf('pbkdf2$310000$')===0")===true, 'seeded admin hash is PBKDF2 (310,000 iterations)');
  ok(w.eval("LS.auth.users.every(u=>!u.email)")===true, 'no staff emails ship in the bundle');
  ok(w.eval("LS.auth.users.every(u=>!/^[0-9a-f]{64}$/.test(u.passHash))")===true, 'no legacy single-pass SHA-256 hash is seeded');

  /* ——— sign-in with the rotated password —————————————————————— */
  const login = async(u,p,code)=>JSON.parse(await w.eval(
    `(async()=>JSON.stringify(await LS.auth.login({username:${JSON.stringify(u)},password:${JSON.stringify(p)},code:${JSON.stringify(code||'')}})))()`));
  const res1 = await login('kelvin','gasabo-muyongwe-urwibutaka-24');
  ok(res1.ok===true, 'admin signs in with the rotated password');
  ok(res1.user&&res1.user.role==='Admin', 'session carries the Admin role');

  const res2 = await login('kelvin','wrong-password');
  ok(res2.ok===false && /Incorrect password|username or password is incorrect/i.test(res2.reason||''), 'wrong password refused with a reason');

  /* ——— lockout after repeated failures ———————————————————————— */
  await login('aurelie','not-the-password');
  await login('aurelie','not-the-password');
  const res3 = await login('aurelie','not-the-password');
  ok(res3.ok===false && /Too many tries|minute/.test(res3.reason||''), 'third failure starts the escalating lockout', res3.reason);
  const res4 = await login('aurelie','kivu-inyange-coko-67');
  ok(res4.ok===false && /Too many (?:tries|attempts)/.test(res4.reason||''), 'the real password waits out the lockout too', res4.reason);

  /* ——— one password per account ———————————————————————————————— */
  const shared = JSON.parse(await w.eval(
    `(async()=>JSON.stringify(await LS.auth.setPassword('u2','gasabo-muyongwe-urwibutaka-24')))()`));
  ok(shared.ok===false && /already in use/.test(shared.reason||''), 'a password used by another account is refused', shared.reason);
  const fresh = JSON.parse(await w.eval(
    `(async()=>JSON.stringify(await LS.auth.setPassword('u2','muyongo-wakabaho-31')))()`));
  ok(fresh.ok===true, 'a new unique password is accepted as PBKDF2');

  /* ——— real TOTP enrolment at sign-in ———————————————————————— */
  const je = await login('jeanpaul','intore-rwankuba-teza-59');
  ok(je.needEnroll===true && /^[A-Z2-7]{32}$/.test(je.secret||''), 'two-factor account without a secret is enrolled at sign-in');
  ok((je.otpauth||'').indexOf('otpauth://totp/')===0, 'an otpauth:// URI is offered for the authenticator app');
  /* Keep the test away from a 30-second rollover: a valid code generated just
     before a boundary can expire while password verification finishes. */
  const realNow=w.Date.now, stableNow=Math.floor(Date.now()/30000)*30000+15000;
  w.Date.now=()=>stableNow;
  const code = await w.eval(`(async()=>window.LSC.totp(${JSON.stringify(je.secret)}))()`);
  const conf = JSON.parse(await w.eval(
    `(async()=>JSON.stringify(await LS.auth.confirmEnrollment({username:'jeanpaul',password:'intore-rwankuba-teza-59',code:${JSON.stringify(String(code))},secret:${JSON.stringify(je.secret)}})))()`));
  w.Date.now=realNow;
  ok(conf.ok===true, 'the first live code confirms enrolment and opens the session', (conf||{}).reason);
  ok(w.eval("LS.auth.users[2].twoFactor===true && /^[A-Z2-7]{32}$/.test(LS.auth.users[2].totpSecret||'')")===true, 'the secret is saved with the account record');

  /* ——— anonymous register entry is retired ——————————————————— */
  const activeUser=w.LS.auth.user;
  const guestWhileSignedIn=w.LS.auth.enterAsVisitor();
  ok(guestWhileSignedIn.ok===false&&w.LS.auth.user===activeUser&&!w.LS.auth.isVisitor(),
    'the legacy guest action cannot replace an authenticated staff identity');
  await w.LS.auth.logout();
  const legacyVisitor={userId:'u0',visitor:true,started:Date.now(),last:Date.now(),expires:Date.now()+3600000};
  w.localStorage.setItem('labSystems.session.v2',JSON.stringify(legacyVisitor));
  w.sessionStorage.setItem('labSystems.session.v2',JSON.stringify(legacyVisitor));
  const restored=w.LS.auth.init();
  ok(restored===null&&!w.LS.auth.isVisitor(),'a stored legacy visitor session is not restored as authentication');
  ok(w.localStorage.getItem('labSystems.session.v2')===null&&w.sessionStorage.getItem('labSystems.session.v2')===null,
    'legacy visitor session markers are removed from both storage locations');
  const beforePage=w.document.querySelector('#page')?.dataset.route;
  const anonymousEntry=w.LS.auth.enterAsVisitor();
  ok(anonymousEntry.ok===false&&!w.LS.auth.user,'anonymous entry fails without creating a visitor identity');
  ok(w.document.getElementById('landing')&&!w.document.getElementById('landing').hidden&&
    w.document.getElementById('auth').hidden&&w.document.getElementById('app').hidden,
    'anonymous entry shows only the static landing and hides the sign-in form and register');
  let anonymousRequests=0;
  w.LS.sync.pull=async()=>{anonymousRequests++;throw Error('unexpected register request');};
  const deniedRead=await w.LS.sync.visitorRead();
  const deniedPoll=await w.LS.sync.visitorSync();
  ok(!deniedRead.ok&&!deniedPoll.ok&&anonymousRequests===0,
    'retired anonymous reads and polls fail without requesting register data');
  ok(beforePage==='dash','the signed-in test had rendered the expected route before sign-out');

  done('auth-redaction178');
})().catch(e=>{ console.log('  ✗ harness crashed: '+(e&&e.stack||e)); process.exit(1); });
