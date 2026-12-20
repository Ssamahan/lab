'use strict';
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  const {w,dom}=await boot('#/dash');
  try{
    const U=w.LSU;
    for(const value of ['=SUM(A1:A2)','+cmd','-payload','@SUM(1,2)','  =HYPERLINK("https://invalid.example")','\t=1+1','\n=1+1']){
      const cell=U.csvCell(value);
      const unquoted=cell.startsWith('"')&&cell.endsWith('"')?cell.slice(1,-1).replace(/""/g,'"'):cell;
      assert.equal(unquoted,"'"+value,'formula-leading text is forced to text before CSV quoting');
    }
    assert.equal(U.csvCell(-7),'-7','numeric negatives remain numeric text in CSV');
    assert.equal(U.csvCell('-7'),"'-7",'string-leading minus is guarded as untrusted text');
    assert.equal(U.csvCell('safe, "quoted" text'),'"safe, ""quoted"" text"','ordinary CSV delimiters and quotes remain escaped');
    const csv=U.toCSV([['=SUM(A1:A2)','safe, text'],[12,-7]]);
    assert.equal(csv,"'=SUM(A1:A2),\"safe, text\"\r\n12,-7",'CSV row output retains its columns and record boundaries');
    const backup=JSON.parse(w.LS.store.exportJSON());
    assert.equal(backup.meta.appVersion,w.LS.shell.version(),'JSON backup records the running shell version rather than a stale constant');
    console.log('csv-formula-safety: formula-leading text, CSV quoting, numeric values and backup version passed');
  }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
