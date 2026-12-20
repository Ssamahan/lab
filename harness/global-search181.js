/* Global navigation search is limited to route metadata and authorized actions.
   Record searches remain inside their existing modules; typed terms are ephemeral. */
const {boot,ok,done}=require('./env');
const tick=ms=>new Promise(r=>setTimeout(r,ms||80));
(async()=>{
  const {w,go}=await boot('#/training');
  const d=w.document, S=w.LS.store;
  await go('#/training');
  const db=S.db();
  db.trainings.push({id:'search-vhf-181',title:'VHF preparedness',organizer:'Example',fundingPartner:'UniquePartner181',location:'Kigali',start:'2026-01-01',end:'2026-01-02',attendees:[]});
  db.samples.push({id:'search-sample-181',sampleId:'RDH-SEARCH-181',test:'Synthetic fixture',patientName:'Synthetic Patient 181'});
  const recent=JSON.parse(w.localStorage.getItem('labSystems.navRecent.v1')||'[]');
  ok(recent.includes('training')&&recent.every(x=>/^[a-z-]+$/.test(x)),'recent history contains route IDs only');
  const originalUser=w.LS.auth.user;
  w.LS.auth.user={id:'synthetic-viewer',name:'Synthetic Viewer',role:'Viewer'};
  let viewerActions=w.LS.shell._commandItems();
  ok(viewerActions.some(x=>x.label==='Export register JSON')&&!viewerActions.some(x=>x.label==='Register a new sample'),
    'command actions follow the existing Viewer export and edit permissions');
  w.LS.auth.user={id:'synthetic-read-only',name:'Synthetic Read-only',role:'Read-only'};
  const readOnlyActions=w.LS.shell._commandItems();
  ok(!readOnlyActions.some(x=>x.label==='Export register JSON'||x.label==='Register a new sample'),
    'the command palette omits export and edit actions from roles without those permissions');
  w.LS.auth.user=originalUser;
  const storageBefore=Array.from({length:w.localStorage.length},(_,i)=>w.localStorage.key(i)).sort()
    .map(key=>key+'='+w.localStorage.getItem(key)).join('\n');
  const focusReturn=d.querySelector('#cmdkTrigger');
  ok(!!focusReturn,'the global palette has a stable trigger to return keyboard focus to');
  focusReturn.focus();
  w.LS.shell.openPalette();
  const input=d.querySelector('#palInput');
  ok(input.getAttribute('role')==='combobox'&&d.querySelector('#palList[role="listbox"]'),'palette exposes accessible combobox/listbox semantics');
  input.value='fifo'; input.dispatchEvent(new w.Event('input',{bubbles:true}));
  let found=[...d.querySelectorAll('.palette-item')].find(x=>x.textContent.includes('Training Roster'));
  ok(!!found,'a module alias finds Training Roster');
  ok(!d.querySelector('.palette-item')?.textContent.includes('VHF preparedness'),'record content is not present in the palette');
  input.value='VHF preparedness'; input.dispatchEvent(new w.Event('input',{bubbles:true}));
  ok(!d.querySelector('.palette-item'),'a training title is not globally indexed');
  ok(/Search records inside their authorized module/.test(d.querySelector('#palList').textContent),'empty state directs record searches to their module');
  input.value='UniquePartner181'; input.dispatchEvent(new w.Event('input',{bubbles:true}));
  ok(!d.querySelector('.palette-item'),'training finance metadata is not globally indexed');
  input.value='Synthetic Patient 181'; input.dispatchEvent(new w.Event('input',{bubbles:true}));
  ok(!d.querySelector('.palette-item'),'patient names and sample records are not globally indexed');
  const storageAfter=Array.from({length:w.localStorage.length},(_,i)=>w.localStorage.key(i)).sort()
    .map(key=>key+'='+w.localStorage.getItem(key)).join('\n');
  ok(storageAfter===storageBefore,'opening and typing in global search does not write browser storage');
  input.value=''; input.dispatchEvent(new w.Event('input',{bubbles:true}));
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
  ok(input.getAttribute('aria-activedescendant')&&d.getElementById(input.getAttribute('aria-activedescendant'))?.getAttribute('aria-selected')==='true','keyboard movement updates the active accessible option');
  await tick(70);
  const tabEvent=new w.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});
  input.dispatchEvent(tabEvent);
  ok(tabEvent.defaultPrevented&&!d.querySelector('.palette-scrim'),'Tab closes the modal palette without moving focus behind it');
  ok(d.activeElement===focusReturn,'closing the palette restores focus to its trigger');
  w.LS.ui.closeAll();
  d.querySelector('[data-more]').click(); await tick(120);
  const more=d.querySelector('#moreModuleSearch');
  ok(!!more&&d.querySelectorAll('[data-more-group]').length>0,'mobile More opens a grouped module directory');
  more.value='maintenance'; more.dispatchEvent(new w.Event('input',{bubbles:true}));
  const visible=[...d.querySelectorAll('[data-module-search]')].filter(x=>!x.hidden);
  ok(visible.length===1&&visible[0].textContent.includes('Equipment'),'More search filters static module metadata');
  ok(!d.querySelector('[data-module-search][data-tab="roster"]'),'frequent bottom-bar destinations are not duplicated in More');
  w.LS.ui.closeAll();
  console.log('global-search181: privacy-safe module/action search, route-only recents, aliases, keyboard semantics and grouped mobile directory passed');
  done('global-search181');
})().catch(e=>{console.error(e);process.exit(1)});
