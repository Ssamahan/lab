/* Local-only form recovery. Drafts stay in IndexedDB, never in the shared register. */
(function(){
'use strict';
const LS=window.LS=window.LS||{};
const DB_NAME='labSystems.formDrafts.v1';
const DB_VERSION=1;
const STORE='drafts';
const PREFIX='labSystems.formDrafts.v1:';
const DEBOUNCE_MS=500;
const MAX_BYTES=512*1024;
const active=new Set();
const pending=new Set();
let opening=null;

function signal(){
  try{ window.dispatchEvent(new CustomEvent('ls:formdraftchange',{detail:{active:active.size,unsaved:hasUnsaved()}})); }catch(_){}
}
function hasUnsaved(){
  for(const draft of active) if(draft.dirty) return true;
  for(const draft of pending) if(draft.dirty||draft.pendingRow||draft.clearing) return true;
  return false;
}
function openDB(){
  if(opening) return opening;
  opening=new Promise((resolve,reject)=>{
    if(!window.indexedDB) return reject(new Error('IndexedDB is unavailable'));
    let request;
    try{ request=window.indexedDB.open(DB_NAME,DB_VERSION); }
    catch(error){ reject(error); return; }
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE,{keyPath:'key'});
    };
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    request.onerror=()=>reject(request.error||new Error('Could not open the local draft store'));
    request.onblocked=()=>reject(new Error('The local draft store is busy in another tab'));
  }).catch(error=>{ opening=null; throw error; });
  return opening;
}
function requestStore(mode,operation){
  return openDB().then(db=>new Promise((resolve,reject)=>{
    let tx,request,value;
    try{
      tx=db.transaction(STORE,mode);
      request=operation(tx.objectStore(STORE));
    }catch(error){ reject(error); return; }
    if(request){
      request.onsuccess=()=>{ value=request.result; };
      request.onerror=()=>reject(request.error||new Error('Local draft request failed'));
    }
    tx.oncomplete=()=>resolve(value);
    tx.onerror=()=>reject(tx.error||new Error('Local draft transaction failed'));
    tx.onabort=()=>reject(tx.error||new Error('Local draft transaction was aborted'));
  }));
}
function fallbackKey(key){ return PREFIX+encodeURIComponent(key); }
function readFallback(key){
  try{ const raw=localStorage.getItem(fallbackKey(key)); return raw?JSON.parse(raw):null; }
  catch(_){ return null; }
}
async function read(key){
  const fallback=readFallback(key);
  try{
    const row=await requestStore('readonly',store=>store.get(key));
    if(fallback&&fallback.deleted){
      const removedAt=Date.parse(fallback.updatedAt||'');
      const writtenAt=Date.parse(row&&row.updatedAt||'');
      return row&&Number.isFinite(removedAt)&&writtenAt>removedAt?row:null;
    }
    if(row&&fallback){
      const indexedAt=Date.parse(row.updatedAt||''),fallbackAt=Date.parse(fallback.updatedAt||'');
      return Number.isFinite(fallbackAt)&&(!Number.isFinite(indexedAt)||fallbackAt>indexedAt)?fallback:row;
    }
    return row||fallback;
  }catch(_){ return fallback&&fallback.deleted?null:fallback; }
}
async function write(row){
  const tombstone=readFallback(row.key);
  if(tombstone&&tombstone.deleted){
    const removedAt=Date.parse(tombstone.updatedAt||''), writtenAt=Date.parse(row.updatedAt||'');
    if(Number.isFinite(removedAt)&&(!Number.isFinite(writtenAt)||writtenAt<=removedAt)) row.updatedAt=new Date(removedAt+1).toISOString();
  }
  const raw=JSON.stringify(row);
  if(raw.length>MAX_BYTES) return false;
  try{
    await requestStore('readwrite',store=>store.put(row));
    try{ localStorage.removeItem(fallbackKey(row.key)); }catch(_){}
    return true;
  }catch(_){
    try{ localStorage.setItem(fallbackKey(row.key),raw); return localStorage.getItem(fallbackKey(row.key))===raw; }
    catch(__){ return false; }
  }
}
async function remove(key){
  let indexedDbRemoved=!window.indexedDB;
  if(window.indexedDB){
    try{ await requestStore('readwrite',store=>store.delete(key)); indexedDbRemoved=true; }
    catch(_){}
  }
  let fallbackRemoved=false;
  try{
    localStorage.removeItem(fallbackKey(key));
    fallbackRemoved=!localStorage.getItem(fallbackKey(key));
  }catch(_){}
  if(indexedDbRemoved) return fallbackRemoved;
  if(!fallbackRemoved) return false;
  // If IndexedDB is temporarily unavailable, leave a local tombstone so an older
  // inaccessible row cannot reappear after this device successfully saved the form.
  try{
    const marker={key,version:1,deleted:true,updatedAt:new Date().toISOString()};
    localStorage.setItem(fallbackKey(key),JSON.stringify(marker));
    return !!(readFallback(key)&&readFallback(key).deleted);
  }catch(_){ return false; }
}
function controlKey(el){
  if(el.id) return 'id:'+el.id;
  if(el.hasAttribute('data-q')) return 'q:'+el.getAttribute('data-q');
  if(el.hasAttribute('data-ast')) return 'ast:'+el.getAttribute('data-ast');
  if(el.hasAttribute('data-draft-key')) return 'field:'+el.getAttribute('data-draft-key');
  if(el.name) return 'name:'+el.name;
  return null;
}
function trackedControls(root){
  return Array.from(root.querySelectorAll('input,textarea,select')).filter(el=>{
    const type=String(el.type||'').toLowerCase();
    return controlKey(el)&&type!=='password'&&type!=='file'&&type!=='button'&&type!=='submit'&&type!=='reset';
  });
}
function capture(root){
  const fields={},seenRadios=new Set(),controls=trackedControls(root);
  controls.forEach(el=>{
    const key=controlKey(el); if(!key) return;
    if(el.type==='radio'){
      const group='radio:'+(el.name||key);
      if(seenRadios.has(group)) return;
      seenRadios.add(group);
      const selected=controls.find(item=>item.type==='radio'&&item.name===el.name&&item.checked);
      fields[group]={kind:'radio',value:selected?selected.value:null};
    }else if(el.type==='checkbox') fields[key]={kind:'checkbox',value:el.value,checked:!!el.checked};
    else if(el.multiple) fields[key]={kind:'multiple',value:Array.from(el.selectedOptions).map(option=>option.value)};
    else fields[key]={kind:'value',value:el.value};
  });
  root.querySelectorAll('[data-draft-choice]').forEach(group=>{
    const button=group.querySelector('[data-call].on');
    fields['choice:'+group.dataset.draftChoice]={kind:'choice',value:button?button.dataset.call:null};
  });
  const focused=controlKey(document.activeElement);
  let selection=null;
  try{ if(document.activeElement&&typeof document.activeElement.selectionStart==='number')
    selection={start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}; }catch(_){}
  return {fields,focused,selection};
}
function setField(root,key,field){
  if(key.startsWith('radio:')){
    const name=key.slice(6);
    Array.from(root.querySelectorAll('input[type="radio"]')).filter(el=>el.name===name).forEach(el=>{
      el.checked=field&&field.value!=null&&el.value===field.value;
      el.dispatchEvent(new Event('change',{bubbles:true}));
    });
    return;
  }
  if(key.startsWith('choice:')){
    const groupName=key.slice(7);
    const group=Array.from(root.querySelectorAll('[data-draft-choice]')).find(el=>el.dataset.draftChoice===groupName);
    if(!group||!field||field.value==null) return;
    const button=Array.from(group.querySelectorAll('[data-call]')).find(el=>el.dataset.call===field.value);
    if(button) button.click();
    return;
  }
  const controls=trackedControls(root).filter(el=>controlKey(el)===key);
  if(!controls.length||!field) return;
  if(field.kind==='checkbox'||field.kind==='radio'){
    controls.forEach(el=>{ el.checked=el.value===field.value?!!field.checked:false; });
    controls.forEach(el=>el.dispatchEvent(new Event('change',{bubbles:true})));
    return;
  }
  if(field.kind==='multiple'){
    const selected=new Set(Array.isArray(field.value)?field.value:[]);
    controls[0].querySelectorAll('option').forEach(option=>{ option.selected=selected.has(option.value); });
  }else controls[0].value=field.value==null?'':String(field.value);
  controls[0].dispatchEvent(new Event('input',{bubbles:true}));
  controls[0].dispatchEvent(new Event('change',{bubbles:true}));
}
function offerRestore(root,row,label,controller){
  const host=root.matches&&root.matches('.modal-scrim')?(root.querySelector('.modal')||root):root;
  const banner=document.createElement('div');
  banner.className='draft-offer';
  banner.setAttribute('role','status');
  banner.setAttribute('aria-live','polite');
  const text=document.createElement('span');
  text.className='draft-offer__text';
  const at=row.updatedAt?new Date(row.updatedAt):null;
  text.textContent=(label||'Form')+' draft saved on this device'+(at&&!Number.isNaN(at.getTime())?' · '+at.toLocaleString():'')+'.';
  const restore=document.createElement('button');
  restore.type='button';restore.className='btn xs primary';restore.textContent='Restore draft';restore.setAttribute('data-draft-restore','');
  const keep=document.createElement('button');
  keep.type='button';keep.className='btn xs ghost';keep.textContent='Continue current';keep.setAttribute('data-draft-continue','');
  banner.append(text,restore,keep);
  const anchor=host.querySelector('.modal-sub, .drawer-head');
  if(anchor&&anchor.parentNode) anchor.insertAdjacentElement('afterend',banner); else host.prepend(banner);
  restore.addEventListener('click',()=>{
    if(!controller.active||!root.isConnected) return;
    controller.restoring=true;
    try{ Object.entries(row.fields||{}).forEach(([key,field])=>setField(root,key,field)); }
    finally{ controller.restoring=false; }
    controller.dirty=true;controller.edited=true;controller.generation++;
    banner.remove();
    const field=row.focused?trackedControls(root).find(el=>controlKey(el)===row.focused):null;
    if(field){ field.focus(); if(row.selection)try{field.setSelectionRange(row.selection.start,row.selection.end);}catch(_){} }
    controller.schedule();signal();
  });
  keep.addEventListener('click',()=>{
    banner.remove();
    controller.clear().then(ok=>{
      if(!ok) try{ LS.ui.toast('The old local draft could not be removed. It may be offered again on this device.',{type:'warn'}); }catch(_){}
    });
  });
}
function attach(root,key,opts){
  if(!root||!key) return null;
  opts=opts||{};
  const controller={
    root,key,label:opts.label||'Form',active:true,dirty:false,edited:false,restoring:false,clearing:false,timer:null,
    chain:Promise.resolve(true),pendingRow:null,generation:0,clearPromise:null,
    schedule(){
      if(!controller.active||controller.restoring||controller.clearing) return;
      clearTimeout(controller.timer);
      controller.timer=setTimeout(()=>{ controller.timer=null; controller.flush(); },DEBOUNCE_MS);
    },
    persist(row,generation){
      pending.add(controller);
      const next=controller.chain.catch(()=>false).then(()=>write(row)).then(ok=>{
        if(ok&&controller.pendingRow===row){
          controller.pendingRow=null;
          if(controller.generation===generation) controller.dirty=false;
          if(!controller.dirty&&!controller.clearing) pending.delete(controller);
        }else if(!ok){ controller.dirty=true;pending.add(controller); }
        return !!ok;
      }).catch(()=>{ controller.dirty=true;pending.add(controller);return false; });
      controller.chain=next;
      next.then(signal,signal);
      return next;
    },
    flush(){
      clearTimeout(controller.timer);controller.timer=null;
      if(controller.clearPromise) return controller.clearPromise;
      if(controller.active&&controller.dirty&&root.isConnected){
        const state=capture(root);
        const row={key,version:1,updatedAt:new Date().toISOString(),fields:state.fields,focused:state.focused,selection:state.selection};
        controller.pendingRow=row;
        return controller.persist(row,controller.generation);
      }
      if(controller.pendingRow) return controller.persist(controller.pendingRow,controller.generation);
      return controller.chain;
    },
    clear(){
      if(controller.clearPromise) return controller.clearPromise;
      controller.clearing=true;clearTimeout(controller.timer);controller.timer=null;
      pending.add(controller);
      controller.clearPromise=(async()=>{
        await controller.chain.catch(()=>false);
        const ok=await remove(key);
        if(ok){ controller.dirty=false;controller.edited=false;controller.pendingRow=null;pending.delete(controller); }
        return ok;
      })().finally(()=>{
        controller.clearing=false;controller.clearPromise=null;
        if(!controller.dirty&&!controller.pendingRow) pending.delete(controller);
        signal();
      });
      signal();
      return controller.clearPromise;
    },
    dispose(){
      if(!controller.active) return;
      clearTimeout(controller.timer);controller.timer=null;
      if(controller.dirty&&!controller.clearing) controller.flush();
      controller.active=false;active.delete(controller);signal();
      root.removeEventListener('input',onInput,true);root.removeEventListener('change',onInput,true);root.removeEventListener('click',onChoice,true);
    }
  };
  const onInput=event=>{
    const target=event.target;
    if(!target||!root.contains(target)||controller.clearing) return;
    if(!controlKey(target)) return;
    if(controller.restoring) return;
    controller.dirty=true;controller.edited=true;controller.generation++;controller.schedule();signal();
  };
  const onChoice=event=>{
    if(!event.target||!event.target.closest('[data-draft-choice]')||controller.restoring||controller.clearing) return;
    controller.dirty=true;controller.edited=true;controller.generation++;controller.schedule();signal();
  };
  active.add(controller);
  root.addEventListener('input',onInput,true);root.addEventListener('change',onInput,true);root.addEventListener('click',onChoice,true);
  signal();
  read(key).then(row=>{
    if(!controller.active||!root.isConnected||controller.edited||!row||!row.fields||!Object.keys(row.fields).length) return;
    offerRestore(root,row,controller.label,controller);
  }).catch(()=>{});
  return controller;
}
async function flushOne(draft){
  if(draft.clearPromise) return draft.clearPromise;
  let result=true;
  do{
    if(draft.active&&draft.dirty||draft.pendingRow) result=await draft.flush();
    else result=await draft.chain;
    if(result!==true) return false;
  }while(draft.clearPromise||draft.active&&draft.dirty||draft.pendingRow);
  return true;
}
async function flushAll(){
  const drafts=new Set([...active,...pending]);
  const results=await Promise.all(Array.from(drafts,flushOne));
  return results.every(result=>result===true);
}
window.addEventListener('pagehide',()=>{ flushAll(); });
document.addEventListener('visibilitychange',()=>{ if(document.hidden) flushAll(); });
LS.formDrafts={attach,flushAll,hasUnsaved,hasActive:()=>active.size>0,debounceMs:DEBOUNCE_MS,read};
})();
