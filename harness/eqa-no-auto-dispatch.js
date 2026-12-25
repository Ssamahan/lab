'use strict';
/* The device date is not evidence that an EQA round was dispatched. */
const assert=require('node:assert/strict');
const {boot}=require('./env');
const DATE='2026-12-23';
const autoRound=(id,program)=>({
  id,program,code:'Q3 2026/27',scoring:'SD',stage:'awaiting',delivered:DATE,tested:DATE,
  reported:null,scorePublished:null,overall:'',analytes:{},
  note:'Material received and tested on '+DATE+' — awaiting the provider report.',kpiBasis:'dispatch'
});
(async()=>{
  {
    const {dom,w,errors}=await boot('#/eqa',{now:DATE+'T12:00:00Z'});
    try{
      const db=w.LS.store.db();
      const seedIds=w.LS_SEED.eqa.map(round=>round.id).sort();
      assert.deepEqual(db.eqa.map(round=>round.id).sort(),seedIds,
        'first boot preserves supplied EQA rows and adds none from the device date');
      assert.equal(db.meta.eqaAwaitingV63,undefined,'no fabricated-dispatch migration marker is written');
      assert(!db.eqa.some(round=>round.kpiBasis==='dispatch'),'no EQA round is invented at startup');
      assert.equal(errors.length,0,'the EQA screen boots without errors: '+errors.join(' | '));
    }finally{dom.window.close();}
  }
  {
    const old=autoRound('auto-hematology','Hematology');
    const oldBiochemistry=autoRound('auto-biochemistry','Biochemistry');
    const edited=Object.assign({},old,{id:'edited-placeholder',note:'Staff corrected the dispatch note'});
    const scored=Object.assign({},oldBiochemistry,{id:'recorded-results',stage:'scored',tested:DATE,
      reported:'2026-12-24',scorePublished:'2026-12-25',overall:'Pass',analytes:{WBC:0.5},score:0.5});
    const unmarked=Object.assign({},old,{id:'unmarked-round',kpiBasis:undefined,
      note:'A separately recorded round'});
    delete unmarked.kpiBasis;
    const register={meta:{eqaAwaitingV63:DATE},settings:{},staff:[],eqa:[old,oldBiochemistry,edited,scored,unmarked]};
    const {dom,w,errors}=await boot('#/eqa',{now:DATE+'T12:00:00Z',seed(window){
      window.localStorage.setItem('labSystems.v1',JSON.stringify(register));
    }});
    try{
      const db=w.LS.store.db();
      assert.deepEqual(Array.from(db.eqa,round=>round.id).sort(),
        ['edited-placeholder','recorded-results','unmarked-round'],
        'cleanup removes only exact untouched auto-generated placeholders and preserves edited/recorded rounds');
      assert.equal(db.meta.eqaAutoDispatchCleanupV69275,1,'the narrowly scoped cleanup runs once');
      assert.equal(errors.length,0,'legacy EQA cleanup boots without errors: '+errors.join(' | '));
    }finally{dom.window.close();}
  }
  console.log('eqa-no-auto-dispatch: startup creates no rounds and cleans only untouched legacy placeholders');
})().catch(error=>{console.error(error);process.exitCode=1;});
