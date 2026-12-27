'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');

(async()=>{
  const {dom,w}=await boot('#/dash');
  try{
    const calls={created:[],revoked:[],timer:null,click:null};
    const create=w.URL.createObjectURL, revoke=w.URL.revokeObjectURL;
    const setTimeout=w.setTimeout, click=w.HTMLAnchorElement.prototype.click;
    w.URL.createObjectURL=blob=>{calls.created.push(blob);return 'blob:lab-export-test';};
    w.URL.revokeObjectURL=url=>calls.revoked.push(url);
    w.setTimeout=(fn,delay)=>{calls.timer={fn,delay};return 1;};
    w.HTMLAnchorElement.prototype.click=function(){calls.click={href:this.href,name:this.download,connected:this.isConnected};};

    w.LSU.download('eqa-scores.csv','synthetic export','text/csv;charset=utf-8');
    assert.equal(calls.created.length,1,'the shared helper creates one Blob URL');
    assert.equal(calls.click?.name,'eqa-scores.csv');
    assert.equal(calls.click?.connected,true,'the temporary anchor is attached before click');
    assert.equal(calls.revoked.length,0,'the URL remains available immediately after click');
    assert.equal(calls.timer?.delay,4000,'the Blob URL gets a four-second mobile-start grace period');
    calls.timer.fn();
    assert.deepEqual(calls.revoked,['blob:lab-export-test']);
    assert.equal(w.document.querySelector('a[download="eqa-scores.csv"]'),null,
      'the anchor is removed after the URL is revoked');

    w.URL.createObjectURL=create;w.URL.revokeObjectURL=revoke;
    w.setTimeout=setTimeout;w.HTMLAnchorElement.prototype.click=click;

    const nativeCalls=[];
    w.LabSystemsDownloads={saveBase64:(...args)=>{nativeCalls.push(args);return true;}};
    const binary=new Uint8Array([0,1,2,10,13,127,128,255]);
    w.LSU.download('synthetic-report.pdf',new w.Blob([binary],{type:'application/pdf'}));
    await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(nativeCalls.length,1,'Android WebView sends the Blob to its native Downloads bridge');
    assert.equal(nativeCalls[0][0],'synthetic-report.pdf');
    assert.equal(nativeCalls[0][1],'application/pdf');
    assert.deepEqual(Array.from(Buffer.from(nativeCalls[0][2],'base64')),Array.from(binary),
      'binary export bytes survive the JavaScript bridge unchanged');
    assert.equal(w.document.querySelector('a[download="synthetic-report.pdf"]'),null,
      'the Android path does not rely on an unsupported WebView download anchor');
    const failures=[],toast=w.LS.ui.toast;
    w.LS.ui.toast=(message,options)=>failures.push({message,options});
    w.LabSystemsDownloads.saveBase64=()=>false;
    w.LSU.download('failed-export.pdf',new w.Blob([binary],{type:'application/pdf'}));
    await new Promise(resolve=>setTimeout(resolve,30));
    assert.match(failures[0]?.message||'',/Could not save the file to Downloads/,
      'a native storage failure is reported instead of silently claiming a download');
    w.LS.ui.toast=toast;
    console.log('download-lifecycle228: browser Blob URL lifecycle, Android binary-bridge routing and failure feedback passed');
  }finally{
    dom.window.close();
  }
})().catch(e=>{console.error(e);process.exit(1);});
