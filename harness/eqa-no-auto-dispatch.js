'use strict';
/* The current device date is not evidence that an EQA round was dispatched. */
const assert=require('node:assert/strict');
const {boot}=require('./env');
(async()=>{
  const {dom,w,errors}=await boot('#/eqa',{now:'2026-12-23T12:00:00Z'});
  try{
    const db=w.LS.store.db();
    const seedIds=w.LS_SEED.eqa.map(round=>round.id).sort();
    const storedIds=db.eqa.map(round=>round.id).sort();
    assert.deepEqual(storedIds,seedIds,'boot must preserve the supplied EQA records without adding rounds');
    assert.equal(db.meta.eqaAwaitingV63,undefined,'boot must not create a migration marker for a fabricated dispatch');
    assert(!db.eqa.some(round=>round.kpiBasis==='dispatch'),'no EQA round may be invented from the system date');
    assert.equal(errors.length,0,'the EQA screen boots without errors: '+errors.join(' | '));
  }finally{dom.window.close();}
  console.log('eqa-no-auto-dispatch: first boot on 2026-12-23 creates no EQA rounds or dispatch claims');
})().catch(error=>{console.error(error);process.exitCode=1;});
