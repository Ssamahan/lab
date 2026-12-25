/* ============================================================================
   MODULE · STAFF & SETTINGS — registry, roles, branding, data governance
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU, UI=LS.ui, C=LS.charts, S=LS.store, A=LS.auth, SY=LS.sync;
const M={}; LS.modules.staff=M;
let rootEl=null, tab='people';

function staff(){ return S.db().staff; }
function active(){ return staff().filter(s=>s.status==='active'); }
function roleTone(r){ return /admin/i.test(r)?'gold':/manager/i.test(r)?'teal':/tech/i.test(r)?'blue':'slate'; }
/* ——— Who can sign in, and as what ——————————————————————————————
   `s.role` is the job a person does; it is read straight from the register and is
   never inferred here. Separately, a person may hold a SIGN-IN ACCOUNT, and an
   account has an access role. Those are two different things, and this used to
   blur them: any job title containing “technician” or “technologist” was shown
   under a “Technologist” badge, so the registry read as though the whole bench had
   been put on a system role — including the people who have no account at all.
   The badge now reports an access role only where an account exists; otherwise it
   says plainly that there is none, and the job title stays the job title. */
function accountOf(s){ return A.users.find(x=>x.staffId===s.id)||null; }
function roleFor(s){ const u=accountOf(s); return u?u.role:''; }
function accessBadge(s){
  const u=accountOf(s);
  if(u) return UI.roleBadge(u.role);
  return '<span class="pill slate" title="No sign-in account — a roster record, not a login">no account</span>';
}
/* On authorised leave today — annual leave, sick leave, maternity or any other
   approved leave type. Nobody is described as absent without an unexcused record. */
function onLeaveNow(){ const t=U.todayISO(); const ids=S.db().leaves.filter(l=>l.status!=='Declined'&&t>=l.from&&t<=l.to).map(l=>l.staffId); return staff().filter(s=>ids.indexOf(s.id)>=0); }
function ageOf(s){
  if(!s.dob) return null;
  const b=U.parseISO(s.dob), t=U.parseISO(U.todayISO());
  let a=t.getFullYear()-b.getFullYear();
  const m=t.getMonth()-b.getMonth();
  if(m<0||(m===0&&t.getDate()<b.getDate())) a--;
  return a;
}
function tenureYears(s){
  if(!s.joinDate) return null;
  const end=(s.status!=='active'&&s.exitDate)?s.exitDate:U.todayISO();
  return Math.max(0,Math.round(U.daysBetween(s.joinDate,end)/365.25*10)/10);
}
function exitForecast(months){
  const horizon=U.addDays(U.todayISO(),Math.round(months*30.4));
  return staff().filter(s=>s.exitDate&&s.exitDate>=U.todayISO()&&s.exitDate<=horizon)
    .sort((a,b)=>String(a.exitDate).localeCompare(String(b.exitDate)));
}
function workforce(){
  const a=active();
  const ages=a.map(ageOf).filter(v=>v!=null);
  const bands=[['Under 30',ages.filter(v=>v<30).length],['30–39',ages.filter(v=>v>=30&&v<40).length],['40–49',ages.filter(v=>v>=40&&v<50).length],['50 and over',ages.filter(v=>v>=50).length]];
  const female=a.filter(s=>/^f/i.test(s.sex||'')).length, male=a.length-female;
  const forecast=exitForecast(12);
  return '<div class="section-head" style="margin-top:18px"><h2>Workforce profile</h2><span class="more">Read from birth dates, join dates and exit dates on the staff records</span></div>'
   +'<div class="grid-12 stagger">'
   +'<div class="c4">'+UI.card({title:'Age distribution',sub:a.length+' active staff · '+ages.length+' with a birth date',icon:'cake',body:'<div id="staffAge"></div>'})+'</div>'
   +'<div class="c4">'+UI.card({title:'Sex ratio',sub:female+' female · '+male+' male',icon:'users',body:'<div id="staffSex"></div>'})+'</div>'
   +'<div class="c4">'+UI.card({title:'Tenure',sub:'Measured to exit date, or to today',icon:'hourglass',body:'<div id="staffTenure"></div>'})+'</div>'
   +'<div class="c12">'+UI.card({title:'Exit forecast · next 12 months',sub:forecast.length+' recorded exit'+(forecast.length===1?'':'s')+' in the window',icon:'calendar-x',
      body:forecast.length?'<div class="dt-scroll"><table class="dt"><thead><tr><th>Name</th><th>Role</th><th>Exit date</th><th>Tenure</th><th>In</th></tr></thead><tbody>'
        +forecast.map(s=>'<tr><td class="strong">'+U.esc(s.name)+'</td><td class="small">'+U.esc(s.role)+'</td><td class="num mono xs">'+U.fmtDate(s.exitDate)+'</td><td class="num mono xs">'+tenureYears(s)+' yrs</td><td class="num xs">'+U.daysBetween(U.todayISO(),s.exitDate)+' days</td></tr>').join('')
        +'</tbody></table></div>':'<p class="xs faint" style="margin:0">No exit dates recorded in the next 12 months.</p>',
      foot:'<span>Set an exit date on a staff record to bring it into this forecast.</span><span class="mono">'+a.length+' active</span>'})+'</div>'
   +'</div>';
}
function paintWorkforceCharts(){
  const a=active();
  const ages=a.map(ageOf).filter(v=>v!=null);
  const el=rootEl.querySelector('#staffAge');
  if(el) C.hbars(el,{items:[['Under 30',ages.filter(v=>v<30).length,'teal'],['30–39',ages.filter(v=>v>=30&&v<40).length,'gold'],['40–49',ages.filter(v=>v>=40&&v<50).length,'blue'],['50 and over',ages.filter(v=>v>=50).length,'rose']].map(([label,value,tone])=>({label,value,display:value+'',tone}))});
  const sx=rootEl.querySelector('#staffSex');
  if(sx){ const female=a.filter(s=>/^f/i.test(s.sex||'')).length, male=a.length-female;
    C.hbars(sx,{items:[{label:'Female',value:female,display:female+' · '+Math.round(female/(a.length||1)*100)+'%',tone:'gold'},{label:'Male',value:male,display:male+' · '+Math.round(male/(a.length||1)*100)+'%',tone:'teal'}]}); }
  const tn=rootEl.querySelector('#staffTenure');
  if(tn){ const t=a.map(tenureYears).filter(x=>x!=null);
    C.hbars(tn,{items:[{label:'Under 2 years',value:t.filter(x=>x<2).length,tone:'blue'},{label:'2–4 years',value:t.filter(x=>x>=2&&x<4).length,tone:'teal'},{label:'4–6 years',value:t.filter(x=>x>=4&&x<6).length,tone:'gold'},{label:'6 years and over',value:t.filter(x=>x>=6).length,tone:'rose'}].map(i=>Object.assign(i,{display:i.value+''}))}); }
}

function kpis(){
  const a=active(); const leave=onLeaveNow();
  const exp=A.users.filter(u=>!u.twoFactor).length;
  const bffMode=!!(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff');
  return '<div class="grid-12 stagger" style="margin-bottom:16px">'
   +'<div class="c3">'+UI.stat({label:'Active staff',value:a.length,icon:'users',formatted:'0',note:staff().length-a.length+' archived · '+S.db().staff.filter(s=>s.weekendOnly).length+' weekend-only',spark:C.spark([7,7,8,8,9,9,9,a.length],{color:'var(--gold)'})})+'</div>'
   +'<div class="c3">'+UI.stat({label:'On authorised leave',value:leave.length,icon:'plane-takeoff',formatted:'0',note:leave.length?leave.map(s=>U.givenName(s.name)).join(', '):'Everyone on the plan today',spark:C.spark([0,1,0,1,1,0,1,leave.length],{color:'var(--info)'})})+'</div>'
   +'<div class="c3">'+UI.stat({label:'Contract mix',value:a.filter(x=>S.contractOf(x)==='statute').length,icon:'file-signature',formatted:'0',note:a.filter(x=>S.contractOf(x)==='statute').length+' under statute · '+a.filter(x=>S.contractOf(x)==='contractual').length+' contractual',spark:C.spark(a.map(x=>S.contractOf(x)==='statute'?1:0),{color:'var(--pos)'})})+'</div>'
   +(A.can('staff')?'<div class="c3">'+UI.stat({label:'Device-local 2FA flags',value:exp,icon:'shield-alert',formatted:'0',note:bffMode?'Not enforced by the server-backed sign-in':(exp?A.users.filter(u=>!u.twoFactor).map(u=>U.givenName(u.name)).join(', '):'Every local account enrolled'),spark:C.spark([4,4,3,3,2,2,1,exp],{color:'var(--amber)'})})+'</div>':'')+'</div>';
}
function people(){
  return '<div class="grid-12 stagger">'+staff().map(s=>{
    const shift=S.shiftState(s);
    const book=S.leaveBook(s,U.fyLabel());
    return '<div class="c4"><div class="card hover pad" data-person="'+s.id+'" style="cursor:pointer">'
      +'<div class="row gap-sm" style="align-items:flex-start;margin-bottom:10px">'+U.avatar(s.name,'lg')
      +'<div style="min-width:0"><div class="card-title truncate">'+U.esc(s.name)+'</div><div class="card-sub truncate">'+U.esc(s.role)+'</div>'
      +'<div class="row gap-xs wrap" style="margin-top:5px">'+accessBadge(s)+'<span class="pill '+shift.tone+'"><span class="dot '+((shift.kind==='day'||shift.kind==='night'||shift.kind==='daynight')?'live':'')+'"></span>'+U.esc(shift.label)+'</span>'+(s.status!=='active'?'<span class="pill slate">'+UI.ic('log-out',9)+' archived</span>':'')+'</div></div></div>'
      +'<div class="thread" style="margin:10px 0"></div>'
      +'<div class="row between"><span class="xs faint">Annual leave · FY '+U.esc(book.fy)+'</span><span class="mono xs">'+book.charged+' of '+book.pool+' days</span></div>'
      +UI.meter(book.pool?U.clamp(book.charged/book.pool*100,0,100):0,book.over?'rose':book.balance>5?'teal':'amber')
      +'<div class="row between" style="margin-top:7px"><span class="xs faint">Balance</span><span class="pill '+(book.balance>0?'teal':'slate')+'">'+book.balance+' days left'+(book.carry.days?' · '+book.carry.days+' carried':'')+'</span></div>'
      +'<div class="row between" style="margin-top:9px"><span class="xs faint">'+U.esc(S.leaveEntitlement(s).label)+(s.sponsor?' · '+U.esc(s.sponsor):'')+'</span><span class="xs faint mono">'+U.esc(U.fmtPhone(s.phone))+'</span></div>'
      +'</div></div>';
  }).join('')+'</div>'+workforce();
}

function personDrawer(id){
  const s=staff().find(x=>x.id===id); if(!s) return;
  const book=S.leaveBook(s,U.fyLabel());
  const leaves=S.db().leaves.filter(l=>l.staffId===s.id);
  const roster=S.db().workingPlans[U.monthKey()];
  const row=roster&&roster.primary?roster.primary.staff.find(x=>x.id===s.id):null;
  const shift=S.shiftState(s);
  const user=A.users.find(u=>u.staffId===s.id);
  UI.drawer({title:s.name,eyebrow:'Staff record',sub:s.role+' · since '+U.fmtDate(s.joinDate||'2019-01-01'),wide:true,body:
    '<div class="row gap-lg" style="align-items:center;margin-bottom:16px"><div style="position:relative;flex:0 0 auto">'+U.avatar(s.name,'xl')
    +(A.can('edit')?'<button class="icon-btn" data-photo-upload title="Upload a profile photo" style="position:absolute;right:-2px;bottom:-2px;width:24px;height:24px;border-radius:50%;background:var(--gold);color:#241A06;border:2px solid var(--surface)">'+UI.ic('camera',12)+'</button>':'')+'</div>'
    +'<div><div class="row gap-xs wrap">'+accessBadge(s)+'<span class="pill '+(s.status==='active'?'teal':'slate')+'">'+U.esc(s.status)+'</span><span class="pill '+shift.tone+'">'+U.esc(shift.label)+'</span>'+(s.weekendOnly?'<span class="pill blue">weekend only</span>':'')
    +((Array.isArray(s.lightMonths)&&s.lightMonths.length)?s.lightMonths.map(mk=>'<span class="pill slate" data-tip="'+U.esc(s.lightReason||'Kept off the night rota for this month')+'">off the '+U.esc(U.monthLabel?U.monthLabel(mk):mk)+' night rota</span>').join(''):'')+'</div>'
    +(shift.note?'<div class="xs faint" style="margin-top:5px">'+U.esc(shift.note)+'</div>':'')
    +'<div class="small muted" style="margin-top:8px">'+U.esc(s.email||'')+' · '+U.esc(U.fmtPhone(s.phone))+'</div>'
    +(A.can('edit')?'<div class="row gap-xs" style="margin-top:6px"><button class="btn xs" data-photo-upload>'+UI.ic('camera',11)+(s.photo?'Replace photo':'Add a photo')+'</button>'
    +(s.photo?'<button class="btn xs" data-photo-clear>'+UI.ic('x',11)+'Remove</button>':'')+'</div>':'')+'</div></div>'
    +'<div class="split-4">'+[['Joined',U.fmtDateShort(s.joinDate)],['Pattern',s.pattern||'—'],['Max nights',(s.maxNights||0)+'/mo'],['Contract',S.leaveEntitlement(s).label]].map(([k,v])=>'<div class="hstat"><span class="lb">'+k+'</span><span class="vl" style="font-size:11.5px">'+U.esc(v)+'</span></div>').join('')+'</div>'
    +'<div class="split-3" style="margin-top:12px">'+[['Sponsor',S.leaveEntitlement(s).sponsor],['Leave entitlement',S.leaveEntitlement(s).days+(S.contractOf(s)==='contractual'?' weekdays':' days')],['Leave taken',S.leaveUsed(s).days+' days']].map(([k,v])=>'<div class="hstat"><span class="lb">'+k+'</span><span class="vl" style="font-size:11.5px">'+U.esc(v)+'</span></div>').join('')+'</div>'
    +'<div class="section-head"><h2>This month</h2><span class="more">'+(row?row.codes.filter(c=>c==='D'||c==='N'||c==='DN').length:0)+' shifts</span></div>'
    +(row?'<div class="row wrap gap-xs">'+row.codes.map(c=>'<span class="shift-code '+(c||'OFF')+'" data-tip="'+U.fmtDateShort(roster.primary.dates[row.codes.indexOf(c)])+'">'+(c||'·')+'</span>').join('')+'</div>':'<p class="xs faint">No working plan for this month yet.</p>')
    +'<div class="section-head"><h2>Annual leave · FY '+U.esc(book.fy)+'</h2><span class="more">'+book.charged+' of '+book.pool+' days charged</span></div>'
    +'<div class="split-4">'+[['Balance',book.balance+' days'],['Carried in',book.carry.days+' days'+(book.carry.prevFy?' from '+book.carry.prevFy:'')],['Booked ahead',book.planned+' days'],['Entitlement',book.entitlement.days+' days']].map(([k,v])=>'<div class="hstat"><span class="lb">'+k+'</span><span class="vl" style="font-size:11.5px">'+U.esc(v)+'</span></div>').join('')+'</div>'
    +'<div class="section-head"><h2>Leave history</h2></div>'
    +leaves.slice(-5).reverse().map(l=>'<div class="list-row"><div class="lr-main"><div class="lr-title" style="font-size:11.6px">'+U.esc(S.leaveTypeLabel(l.type))+' · '+U.daysBetween(l.from,l.to)+1+' days</div><div class="lr-sub">'+U.fmtDate(l.from)+' → '+U.fmtDate(l.to)+'</div></div><span class="pill '+(l.status==='Approved'?'teal':l.status==='Pending'?'amber':'slate')+'">'+U.esc(l.status||'—')+'</span></div>').join('')
    ||'<p class="xs faint">No leave recorded.</p>',
    foot:'<button class="btn" data-close>Close</button>'+(A.can('edit')?'<button class="btn" data-edit-person>'+UI.ic('pencil',15)+'Edit</button>':''),
    onMount:(panel,close)=>{
      const b=panel.querySelector('[data-edit-person]'); if(b) b.onclick=()=>{ close(); editStaff(s.id); };
      U.$$('[data-photo-upload]',panel).forEach(x=>x.onclick=()=>uploadPhoto(s.id));
      const c=panel.querySelector('[data-photo-clear]');
      if(c) c.onclick=async()=>{
        const ok=await UI.confirm({title:'Remove the profile photo?',body:'The record goes back to initials on every screen.',confirm:'Remove photo',danger:true});
        if(!ok) return;
        S.commit(d=>{ const p=d.staff.find(x=>x.id===s.id); if(p) delete p.photo; },{action:'staff.photo.clear',entity:'staff',entityId:s.id,detail:s.name+' profile photo removed'});
        UI.closeAll(); UI.toast('Profile photo removed',{type:'warn'}); LS.shell.refresh();
      };
    }});
}
/* Photo upload: the chosen image is cropped square, scaled to 256 px and stored as
   a JPEG on the staff record, so it survives offline and never bloats the register. */
function uploadPhoto(staffId){
  if(!A.can('edit')) return;
  if(!A.guard('staff')) return;
  const input=document.createElement('input');
  input.type='file'; input.accept='image/*';
  input.onchange=()=>{
    const f=input.files&&input.files[0]; if(!f) return;
    if(f.size>8*1024*1024) return UI.toast('Choose an image smaller than 8 MB',{type:'warn'});
    const fr=new FileReader();
    fr.onload=()=>{
      const img=new Image();
      img.onload=()=>{
        const box=document.createElement('canvas'); box.width=256; box.height=256;
        const ctx=box.getContext&&box.getContext('2d');
        if(!ctx) return UI.toast('This browser cannot process the image',{type:'warn'});
        const m=Math.min(img.width,img.height);
        ctx.drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,256,256);
        const data=box.toDataURL('image/jpeg',0.82);
        const who=(S.db().staff.find(x=>x.id===staffId)||{}).name||'Staff member';
        S.commit(d=>{ const p=d.staff.find(x=>x.id===staffId); if(p) p.photo=data; },
          {action:'staff.photo',entity:'staff',entityId:staffId,detail:who+' profile photo updated'});
        UI.toast('Profile photo updated',{type:'ok'});
        UI.closeAll(); LS.shell.refresh(); personDrawer(staffId);
      };
      img.onerror=()=>UI.toast('That file could not be read as an image',{type:'warn'});
      img.src=fr.result;
    };
    fr.readAsDataURL(f);
  };
  input.click();
}
function editStaff(id){
  if(!A.can('edit')){ UI.toast('This is a read-only view — sign in to edit staff records',{type:'warn'}); return; }
  if(!A.guard('staff')) return;
  const s=id?staff().find(x=>x.id===id):{};
  UI.modal({title:id?'Edit staff record':'Add staff member',sub:'Records feed the roster, leave inbox and audit trail.',width:'min(660px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Full name</label><input class="input" id="sfName" value="'+U.esc(s.name||'')+'"></div>'
     +'<div class="field"><label>Role</label><input class="input" id="sfRole" value="'+U.esc(s.role||'Lab Technician')+'"></div>'
     +'<div class="field"><label>Sex</label><select class="select" id="sfSex"><option '+(s.sex==='M'?'':'')+'>F</option><option '+(s.sex==='M'?'selected':'')+'>M</option></select></div>'
     +'<div class="field"><label>Phone</label><input class="input" id="sfPhone" value="'+U.esc(s.phone||'')+'"></div>'
     +'<div class="field"><label>Email</label><input class="input" id="sfEmail" value="'+U.esc(s.email||'')+'"></div>'
     +'<div class="field"><label>Shift pattern</label><input class="input" id="sfPattern" value="'+U.esc(s.pattern||'D D N N OFF')+'"></div>'
     +'<div class="field"><label>Contract</label><select class="select" id="sfContract"><option value="statute"'+(s.contract!=='contractual'?' selected':'')+'>Under statute · 30 days</option><option value="contractual"'+(s.contract==='contractual'?' selected':'')+'>Contractual · 21 weekdays</option></select></div>'
     +'<div class="field"><label>Contract sponsor</label><select class="select" id="sfSponsor">'+S.SPONSORS.map(sp=>'<option'+(sp===s.sponsor?' selected':'')+'>'+U.esc(sp)+'</option>').join('')+'</select></div>'
     +'<div class="field"><label>Joined</label><input class="input" type="date" id="sfJoin" value="'+(s.joinDate||U.todayISO())+'"></div>'
     +'<div class="field"><label>Date of birth</label><input class="input" type="date" id="sfDob" value="'+(s.dob||'')+'"></div>'
     +'<div class="field"><label>Orientation begins</label><input class="input" type="date" id="sfOrient" value="'+(s.orientationStart||s.joinDate||U.todayISO())+'"><div class="xs faint" style="margin-top:4px">Thirty days on the four-week rotation, then the assessment</div></div>'
     +'<div class="field"><label>Exit date</label><input class="input" type="date" id="sfExit" value="'+(s.exitDate||'')+'"><div class="xs faint" style="margin-top:4px">Drives tenure and the exit forecast</div></div>'
     +'<div class="field"><label>Max nights / month</label><input class="input" type="number" id="sfNights" min="0" max="20" value="'+(s.maxNights==null?8:s.maxNights)+'"></div>'
     +'<div class="field span2"><label class="row gap-sm" style="align-items:center;cursor:pointer"><input type="checkbox" id="sfThreeNightVolunteer"'+(s.threeNightVolunteer===true?' checked':'')+'> Declared willing to take three consecutive nights</label><div class="xs faint" style="margin-top:4px">Patrick is auto-eligible by default. Other staff are considered for three-night blocks only after this declaration is recorded and their consecutive-night limit permits it.</div></div>'
     +'<div class="field"><label>Status</label><select class="select" id="sfStatus"><option value="active">Active</option><option value="exited"'+(s.status==='exited'?' selected':'')+'>Exited</option></select></div></div>'
     +'<div class="hint" style="margin-top:8px">Annual leave follows the contract: <b>under statute 30 calendar days</b>, <b>contractual 21 working days</b> (Mon–Fri). The sponsor records who funds the post — Global Fund, own revenue, MoH/RBC or a partner.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save record</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const name=el.querySelector('#sfName').value.trim(); if(!name){ UI.toast('Name is required',{type:'err'}); return; }
        const rec={name, role:el.querySelector('#sfRole').value, sex:el.querySelector('#sfSex').value, phone:el.querySelector('#sfPhone').value, email:el.querySelector('#sfEmail').value,
          pattern:el.querySelector('#sfPattern').value, contract:el.querySelector('#sfContract').value, sponsor:el.querySelector('#sfSponsor').value,
          joinDate:el.querySelector('#sfJoin').value, dob:el.querySelector('#sfDob').value,
          orientationStart:el.querySelector('#sfOrient').value||el.querySelector('#sfJoin').value,
          exitDate:el.querySelector('#sfExit').value||'', maxNights:+el.querySelector('#sfNights').value,
          threeNightVolunteer:el.querySelector('#sfThreeNightVolunteer').checked, status:el.querySelector('#sfStatus').value};
        S.commit(d=>{ if(id){ Object.assign(d.staff.find(x=>x.id===id),rec); } else { d.staff.push(Object.assign({id:U.uid('s'), maxConsecN:2, nightPref:'neutral'},rec)); } },
          {action:id?'staff.update':'staff.create',entity:'staff',entityId:id||name,detail:(id?'Updated ':'Created ')+name});
        close(); LS.shell.refresh(); UI.toast(id?'Staff record updated':'Staff member added',{type:'ok'});
      };
    }});
}
/* ——— settings ————————————————————— */
/* ——— Test menu ————————————————————————————————
   Which examinations this laboratory actually offers. Every row is confirmed or
   switched off here; anything that is not performed can be removed for good, one
   at a time or in bulk, and it disappears from the sample wizard, the TAT table
   and every picker while the samples that already reference it keep their name. */
function testMenuCard(){
  const all=S.allTests();
  const activeCount=all.filter(t=>t.active!==false).length;
  const groups=U.groupBy(all,t=>t.cat||'General');
  return UI.card({title:'Test menu',sub:activeCount+' of '+all.length+' examinations confirmed on this bench',icon:'list-checks',
    tools:'<button class="btn xs" data-add-test>'+UI.ic('plus',12)+'Add examination</button>',
    body:'<div class="row between gap-sm" style="padding:2px 0 8px;border-bottom:1px solid var(--border);flex-wrap:wrap">'
      +'<label class="row gap-sm" style="cursor:pointer"><input type="checkbox" data-test-all style="accent-color:var(--gold)"><span class="small">Select all '+all.length+'</span></label>'
      +'<span class="grow"></span><span class="pill slate mono" id="testSel">0 selected</span>'
      +'<button class="btn xs danger" data-del-tests disabled>'+UI.ic('trash-2',12)+'Delete selected</button>'
      +'<button class="btn xs" data-save-tat>'+UI.ic('check',12)+'Save TAT</button></div>'
      +'<div class="xs" style="margin-top:8px;padding:7px 9px;background:var(--surface-inset);border-radius:8px;color:var(--text-muted)">The figure beside each examination is its <b>target turnaround in days</b>. It belongs to the examination, not to a sample, so every sample carrying it inherits the same target — blood culture <b class="mono">7</b>, a viral haemorrhagic fever <b class="mono">3</b>, TB culture <b class="mono">21</b>. Change it here once and the register follows.</div>'
      +Object.keys(groups).map(cat=>'<div style="margin-top:9px"><div class="eyebrow">'+U.esc(cat)+' · '+groups[cat].length+'</div>'
        +groups[cat].map(t=>'<div class="list-row" style="padding:5px 0">'
          +'<input type="checkbox" data-test-sel="'+t.id+'" style="accent-color:var(--gold);margin-right:7px">'
          +'<label class="row gap-xs" style="cursor:pointer;min-width:76px"><input type="checkbox" data-test-active="'+t.id+'" style="accent-color:var(--gold)"'+(t.active!==false?' checked':'')+'><span class="xs '+(t.active!==false?'':'faint')+'">'+(t.active!==false?'on menu':'off menu')+'</span></label>'
          +'<div class="lr-main"><div class="lr-title" style="font-size:11.6px;'+(t.active!==false?'':'opacity:.55')+'">'+U.esc(t.name)+'</div>'
            +'<div class="lr-sub">'+U.esc(t.code||'—')+' · '+U.esc(t.cat||'General')+'</div></div>'
          +'<span class="row gap-xs" style="align-items:center"><input class="input mono" type="number" min="1" max="60" style="width:54px;height:26px" data-tat="'+U.esc(t.name)+'" value="'+(S.tatTarget(t.name)||t.tat||3)+'" title="Target turnaround in days"><span class="xs faint">d</span></span>'
          +'<button class="icon-btn" style="width:24px;height:24px" data-rename-test="'+t.id+'" title="Rename this examination">'+UI.ic('pencil',12)+'</button>'
          +'<button class="icon-btn" style="width:24px;height:24px" data-del-test="'+t.id+'" title="Delete this examination">'+UI.ic('trash-2',12)+'</button>'
        +'</div>').join('')+'</div>').join('')
      +(!all.length?'<p class="xs faint" style="margin:0">No examinations on the menu yet.</p>':'')
      +'<div class="xs faint" style="margin-top:9px;border-top:1px solid var(--border);padding-top:7px">“On menu” means the examination is confirmed and appears in the sample wizard and every picker. Switching it off keeps it out of the way without losing history; deleting removes it from the catalogue altogether — samples already registered keep the name they were recorded with. The <b>pencil</b> corrects a name or a code: it follows the change into every sample that carries the examination, so a typo is fixed once instead of living in the register for ever. Sample numbers already issued are never rewritten.</div>',
    foot:'<span>Saving writes the targets here and re-reads them on every sample carrying the test.</span><span class="mono">'+activeCount+' active · '+all.length+' total</span>'});
}
function deleteTests(ids){
  if(!ids.length) return;
  const all=S.allTests();
  const names=all.filter(t=>ids.indexOf(t.id)>=0).map(t=>t.name);
  if(!names.length) return;
  const used=(S.db().samples||[]).filter(s=>names.indexOf(s.test)>=0).length;
  S.commit(d=>{ d.catalog.tests=(d.catalog.tests||[]).filter(t=>ids.indexOf(t.id)<0); },
    {action:'settings.test.delete',entity:'catalog',detail:names.length+' examinations removed · '+names.join(' | ').slice(0,140)});
  LS.shell.refresh(); paint();
  UI.toast(names.length+' examination'+(names.length===1?'':'s')+' deleted'+(used?' · '+used+' earlier samples keep their recorded test':''),{type:'ok'});
}
function addTestModal(){
  if(!A.guard('staff')) return;
  const cats=U.uniq(S.allTests().map(t=>t.cat||'General'));
  UI.modal({title:'Add an examination',sub:'It joins the menu immediately and can be confirmed or removed at any time.',width:'min(520px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Name</label><input class="input" id="newTestName" placeholder="e.g. Sputum AFB"></div>'
      +'<div class="field"><label>Code</label><input class="input mono" id="newTestCode" placeholder="AFB" maxlength="6"></div>'
      +'<div class="field"><label>Category</label><input class="input" id="newTestCat" list="testCats" value="'+(cats[0]||'General')+'"><datalist id="testCats">'+cats.map(c=>'<option>'+U.esc(c)+'</option>').join('')+'</datalist></div>'
      +'<div class="field"><label>Target turnaround (days)</label><input class="input mono" type="number" min="1" max="60" id="newTestTat" value="3"></div></div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Add to menu</button>',
    onMount:(el,close)=>{
      el.querySelector('[data-save]').onclick=()=>{
        const name=el.querySelector('#newTestName').value.trim();
        if(!name) return UI.toast('Give the examination a name',{type:'warn'});
        if(S.allTests().some(t=>t.name.toLowerCase()===name.toLowerCase())) return UI.toast('That examination is already on the menu',{type:'warn'});
        const rec={id:U.uid('t'),name,code:(el.querySelector('#newTestCode').value||name.slice(0,3)).toUpperCase(),cat:el.querySelector('#newTestCat').value.trim()||'General',tat:Math.max(1,+el.querySelector('#newTestTat').value||3),active:true};
        S.commit(d=>{ d.catalog.tests=d.catalog.tests||[]; d.catalog.tests.push(rec); },{action:'settings.test.add',entity:'catalog',entityId:rec.id,detail:name});
        close(); paint(); UI.toast('Examination added to the menu',{type:'ok'});
      };
    }});
}
function renameTestModal(id){
  if(!A.guard('staff')) return;
  const t=S.allTests().find(x=>x.id===id);
  if(!t) return UI.toast('That examination is no longer on the menu',{type:'warn'});
  const used=(S.db().samples||[]).filter(s=>s.test===t.name||(Array.isArray(s.tests)&&s.tests.indexOf(t.name)>=0)).length;
  UI.modal({title:'Rename '+(t.name.length>38?t.name.slice(0,38)+'…':t.name),
    sub:'The new name is written into every sample that carries this examination — past and future.',width:'min(520px,100%)',
    body:'<div class="form-grid"><div class="field span2"><label>Name</label><input class="input" id="renTestName" value="'+U.esc(t.name)+'"></div>'
      +'<div class="field"><label>Code</label><input class="input mono" id="renTestCode" value="'+U.esc(t.code||'')+'" maxlength="6"></div>'
      +'<div class="field"><label>Category</label><input class="input" id="renTestCat" list="renTestCats" value="'+U.esc(t.cat||'General')+'"><datalist id="renTestCats">'+U.uniq(S.allTests().map(x=>x.cat||'General')).map(c=>'<option>'+U.esc(c)+'</option>').join('')+'</datalist></div></div>'
      +'<div class="xs" style="margin-top:10px;padding:8px 10px;background:var(--surface-inset);border-radius:8px;color:var(--text-muted)">'
      +'<b>'+used+'</b> registered sample'+(used===1?'':'s')+' carr'+(used===1?'ies':'y')+' this examination today'
      +(used?' — the name changes on all of them, and so do the figures already typed for it on the monthly return.':'')
      +' Sample numbers and manifest numbers that were already issued are <b>never</b> rewritten: an ID is a label that went out with a specimen.</div>',
    foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>'+UI.ic('check',15)+'Save name</button>',
    onMount:(el,close)=>{
      const nameEl=el.querySelector('#renTestName'); nameEl.focus(); nameEl.select();
      const save=()=>{
        const res=S.renameTest(id,{name:nameEl.value,
          code:el.querySelector('#renTestCode').value,
          cat:el.querySelector('#renTestCat').value});
        if(!res.ok){ UI.toast(res.reason,{type:'warn'}); return; }
        close(); LS.shell.refresh(); paint();
        UI.toast('Renamed to “'+res.name+'”'+(res.samples?' · '+res.samples+' sample'+(res.samples===1?'':'s')+' follow':'')+(res.months?' · '+res.months+' monthly return'+(res.months===1?'':'s')+' kept their figures':''),{type:'ok',duration:7000});
      };
      el.querySelector('[data-save]').onclick=save;
      nameEl.onkeydown=e=>{ if(e.key==='Enter') save(); };
    }});
}
function settingsView(){
  if(!A.can('staff')) return UI.card({body:UI.empty({art:'lock',title:'Administrator access required',body:'Only the Admin role can change laboratory settings.'})});
  const st=S.settings();
  const tests=S.tests();
  return '<div class="grid-12">'
   +'<div class="c7">'+UI.card({title:'Laboratory identity',sub:'Appears on every printed document',icon:'building-2',body:
     '<div class="form-grid"><div class="field span2"><label>Facility</label><input class="input" id="setLab" value="'+U.esc(st.labName)+'"></div>'
     +'<div class="field span2"><label>Department</label><input class="input" id="setDept" value="'+U.esc(st.dept||'Laboratory Department')+'"></div>'
     +'<div class="field"><label>Email</label><input class="input" id="setEmail" value="'+U.esc(st.email||'')+'"></div>'
     +'<div class="field"><label>Phone</label><input class="input" id="setPhone" value="'+U.esc(st.phone||'')+'"></div>'
     +'<div class="field"><label>Sample prefix</label><input class="input mono" id="setPrefix" value="'+U.esc(st.samplePrefix||'RDH')+'" maxlength="6"></div>'
     +'<div class="field"><label>Manifest prefix</label><input class="input mono" id="setMprefix" value="'+U.esc(st.manifestPrefix||'BLC')+'" maxlength="6"></div>'
     +'<div class="field"><label>Fiscal year</label><select class="select" id="setFy"><option value="july"'+(st.fiscalStart==='july'?' selected':'')+'>July – June</option><option value="january"'+(st.fiscalStart==='january'?' selected':'')+'>January – December</option></select></div>'
     +'<div class="field"><label>FY label</label><input class="input" id="setFyLabel" value="'+U.esc(st.fyLabel||U.fyLabel())+'"></div></div>'
     +'<div class="thread" style="margin:14px 0"></div>'
     +'<div class="eyebrow">Signatories</div><div class="form-grid" style="margin-top:8px">'
     +[['setSign1','Laboratory Manager',st.signatories&&st.signatories[0]],['setSign2','Medical Director',st.signatories&&st.signatories[1]],['setSign3','Quality Officer',st.signatories&&st.signatories[2]]].map(([id,l,v])=>'<div class="field"><label>'+l+'</label><input class="input" id="'+id+'" value="'+U.esc(v||'')+'"></div>').join('')+'</div>'
     ,foot:'<span>Changes apply immediately across the app and printed documents</span><button class="btn primary sm" data-save-identity>Save identity</button>'})+'</div>'
   +'<div class="c5">'+UI.card({title:'Appearance &amp; language',sub:'Ink / Porcelain · density · locale',icon:'palette',body:
     '<div class="field" style="margin-bottom:12px"><label>Theme · <span class="faint" style="text-transform:none;letter-spacing:0">Auto follows the device and reads light on a computer</span></label><div class="seg" style="width:100%">'+[['auto','Auto'],['porcelain','Light'],['ink','Dark']].map(([k,l])=>'<button style="flex:1" class="'+(st.theme===k?'on':'')+'" data-set-theme="'+k+'">'+l+'</button>').join('')+'</div></div>'
     +'<div class="field" style="margin-bottom:12px"><label>Density</label><div class="seg" style="width:100%">'+[['comfortable','Comfortable'],['compact','Compact']].map(([k,l])=>'<button style="flex:1" class="'+(st.density===k?'on':'')+'" data-set-density="'+k+'">'+l+'</button>').join('')+'</div></div>'
     +'<div class="field"><label>Language</label><select class="select" id="setLang">'+LS.i18n.languages.map(l=>'<option value="'+l.code+'" '+(st.lang===l.code?'selected':'')+'>'+l.native+' — '+l.label+'</option>').join('')+'</select></div>'
     ,foot:'<span>Preference is stored on this device</span>'})+'</div>'
   +'<div class="c5">'+UI.card({title:'Coverage minimums',sub:'Drives roster & leave conflict warnings',icon:'calendar-check',body:
     [['coverWeekdayDay','Weekday · day'],['coverWeekdayNight','Weekday · night'],['coverWeekendDay','Weekend · day'],['coverWeekendNight','Weekend · night']].map(([k,l])=>
       '<div class="row between" style="padding:7px 0"><span class="small">'+l+'</span><input class="input mono" type="number" min="0" max="12" style="width:64px;height:30px" data-cover="'+k+'" value="'+(st[k]||0)+'"></div>').join('')
     ,foot:'<button class="btn sm" data-save-cover>Save minimums</button>'})+'</div>'
   +'<div class="c7">'+testMenuCard()+'</div>'
   +'<div class="c12">'+UI.card({title:'Modules',sub:'Enable or hide optional surfaces',icon:'layers',body:
     '<div class="row wrap gap-sm">'+[['qc','QC & EQA'],['pbf','PBF evaluation'],['equipment','Equipment'],['cloud','Cloud sync']].map(([k,l])=>
       '<label class="choice '+(st.features[k]?'on':'')+'" data-feature="'+k+'" style="width:auto;min-width:150px"><span class="ct">'+l+'</span><span class="switch" style="margin-left:auto"></span></label>').join('')+'</div>'
     +'<div class="hint" style="margin-top:10px">Disabling a module hides it from navigation but never deletes data.</div>'})+'</div></div>';
}
/* The switches live in another website, so hand over a link instead of a description.
   Deriving the project reference from the pasted address costs nothing and is exact. */
function cloudLinks(){
  const L=[['Open Auth providers',LS.sync.authProvidersUrl()],['Open Auth users',LS.sync.authUsersUrl()],['Open SQL editor',LS.sync.sqlEditorUrl()]].filter(x=>x[1]);
  if(!L.length) return '';
  return '<div class="row wrap gap-sm" style="margin-top:8px">'+L.map(([t,h])=>
    '<a class="btn xs" href="'+U.esc(h)+'" target="_blank" rel="noopener">'+UI.ic('arrow-up-right',12)+U.esc(t)+'</a>').join('')+'</div>';
}
/* Turn bare https://… in a diagnostic detail into something clickable, after escaping. */
function linkify(plain){
  return U.esc(plain).replace(/(https:\/\/[^\s<)]+)/g,'<a href="$1" target="_blank" rel="noopener">$1</a>');
}
function bffCloudPanel(cl){
  const adapter=LS.authAdapter, session=adapter&&adapter.getSession?adapter.getSession():{};
  const signed=!!(adapter&&adapter.hasServerSession&&adapter.hasServerSession());
  const user=session&&session.user||null;
  const role=signed?String(session.role||'role unavailable'):'Signed out';
  const status=SY.state();
  const line=(label,value)=>'<div class="row between" style="padding:4px 0"><span class="xs faint">'+label+'</span><span class="mono xs">'+value+'</span></div>';
  return '<div class="hint" style="margin-bottom:12px">'+UI.ic('shield-check',13)+' '
    +'<b>Server-managed sign-in and register sync.</b> This browser sends a username and password to the Lab Systems Worker; the project email and Supabase tokens stay server-side. Older Cloud sync email/password settings are ignored by this build.</div>'
    +'<div class="hint" style="margin-bottom:12px">Access: <b>'+U.esc(role)+'</b>'
      +(signed&&user?' · '+U.esc(user.name||user.username||'Staff'):'')
      +(!signed?' · Sign in to enable cloud sync. Local edits remain saved on this device.':'')+'</div>'
    +'<div class="field" style="margin-top:10px"><label>Live register sync</label>'
      +'<label class="choice '+(cl.live!==false?'on':'')+'" style="width:auto"><input type="checkbox" id="cloudLive" '+(cl.live!==false?'checked':'')+' style="margin-right:8px"><span class="ct">Push local changes and check for updates</span></label>'
      +'<div class="xs faint" style="margin-top:5px">Saves happen locally first. Sync is available only through the authenticated server route.</div></div>'
    +'<div class="row gap-sm wrap" style="margin-top:12px">'
      +'<button class="btn sm" data-cloud-test>'+UI.ic('plug',13)+'Test connection</button>'
      +'<button class="btn sm primary" data-cloud-save>Save preference</button>'
      +'<button class="btn sm" data-cloud-check>'+UI.ic('shield-question',13)+'Check setup</button>'
      +'<button class="btn sm" data-cloud-sync>'+UI.ic('refresh-cw',13)+'Sync now</button>'
      +'</div>'
    +line('Pending local changes',String((S.pendingChanges&&S.pendingChanges())||0))
    +line('Last push',status.lastPushAt?U.relTime(status.lastPushAt):'never')
    +line('Last pull',status.lastPullAt?U.relTime(status.lastPullAt):'never')
    +line('Last check',status.lastCheckAt?U.relTime(status.lastCheckAt):'never')
    +line('Live loop',SY.liveState().on?'running':'off')
    +(status.lastError?'<div class="hint" style="margin-top:8px;color:var(--crit)">'+U.esc(String(status.lastError).slice(0,120))+'</div>':'');
}
function dataView(){
  const db=S.db();
  const cl=S.settings().cloud||{};
  const bffMode=!!(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff');
  let bytes=0; try{ bytes=(localStorage.getItem('labSystems.v1')||'').length; }catch(e){}
  const quota=5*1024*1024;
  return '<div class="grid-12">'
   +'<div class="c7">'+UI.card({title:'Local register',sub:'Every record lives on this device first',icon:'database',body:
     '<div class="split-4">'+[['Schema','v'+db.meta.schema],['Samples',db.samples.length],['Audit entries',db.audit.length],['Storage',(bytes/1024).toFixed(0)+' KB']].map(([k,v])=>'<div class="hstat"><span class="lb">'+k+'</span><span class="vl" style="font-size:13px">'+U.esc(String(v))+'</span></div>').join('')+'</div>'
     +'<div class="row between" style="margin:14px 0 5px"><span class="xs faint">Browser storage used</span><span class="mono xs">'+(bytes/1024).toFixed(0)+' KB of ~'+Math.round(quota/1024)+' KB</span></div>'
     +UI.meter(bytes/quota*100,bytes/quota>0.8?'rose':'teal')
     +'<div class="thread" style="margin:14px 0"></div>'
     +'<div class="row gap-sm wrap">'+(A.user&&A.user.id==='u1'?'<button class="btn sm primary" data-encrypted-backup>'+UI.ic('lock',14)+'Encrypted device backup</button><button class="btn sm" data-verify-backup>'+UI.ic('shield-check',14)+'Verify backup file</button>':'')+'<button class="btn sm" data-export-json>'+UI.ic('download',14)+'Export register</button><button class="btn sm" data-import-json>'+UI.ic('upload',14)+'Import</button><button class="btn sm" data-snapshot>'+UI.ic('database',14)+'Snapshot</button><button class="btn sm danger" data-reset>'+UI.ic('rotate-ccw',14)+'Reset to seed</button></div>'
     +'<div class="hint" style="margin-top:12px">Plain register exports are unencrypted and omit private names and separate device records. The encrypted device backup includes private names and local travel records but has no automatic restore yet. Keep every device and its unsynced work until recovery has been verified.</div>'})+'</div>'
   +'<div class="c5">'+UI.card({title:'Cloud sync',sub:bffMode?'Worker-backed · one authenticated register for every device':'Supabase · one register for every device · publishable key',icon:'cloud',
     tools:'<span class="pill '+(SY.configured()?'teal':'slate')+'">'+U.esc(SY.statusText())+'</span>',
     body:bffMode?bffCloudPanel(cl):
     /* A device that has never been set up is connected anyway: the deployment carries
        the project coordinates. Saying so is the difference between "sync is broken"
        and "sync is on, and here is what this device is doing with it". */
     '<div class="hint" style="margin-bottom:12px">'+UI.ic('circle-check',13)+' '
       +(SY.config().source==='deployment'
         ? 'This device was connected by the deployment itself — nothing had to be typed. It pulls the shared register, publishes every change, and checks for other devices every '+(Math.round((SY.config().pollMs||2500)/100)/10)+' s. The boxes below are only needed to point one device at a different project.'
         : 'This device has its own project settings, entered below. They override the deployment.')
     +'</div>'
     +'<div class="field" style="margin-top:2px"><label>Supabase project URL</label><input class="input mono" id="cloudUrl" type="url" placeholder="https://xxxxxxxx.supabase.co" value="'+U.esc(cl.endpoint||'')+'" spellcheck="false" autocomplete="off"><div class="xs faint" style="margin-top:4px">Only <span class="mono">https://&lt;project&gt;.supabase.co</span> — no <span class="mono">/rest/v1</span> on the end. A path there makes Supabase answer <span class="mono">404 PGRST125</span>.</div></div>'
     +'<div class="field" style="margin-top:10px"><label>API key · publishable</label><input class="input mono" id="cloudKey" type="text" placeholder="sb_publishable_…" value="'+U.esc(cl.anonKey||'')+'" spellcheck="false" autocomplete="off"><div class="xs faint" style="margin-top:4px">Settings → API Keys → <b>Publishable key</b>. The legacy anon key (<span class="mono">eyJ…</span>) still works. Never the secret key.</div></div>'
     +(cl.anonAuth?'<div class="hint" style="margin:10px 0 0;padding:9px 11px;border-radius:8px;background:var(--warn-bg,#FBF7EA);border-left:3px solid var(--warn)">'+UI.ic('alert-triangle',12)+' <b>Anonymous session.</b> It works, but it is a real signed-in session that anyone holding the publishable key could also create — so it can read and replace this register. Before the register holds patient names, create a user in Authentication → Users, put that email and password here, and turn <b>Allow anonymous sign-ins</b> off.</div>':'')
     +'<div class="hint" style="margin:10px 0 0;padding:9px 11px;border-radius:8px;background:var(--surface-inset)"><b>This is not your supabase.com login.</b> How you signed into the dashboard — GitHub, Google, email — does not matter here. The console needs a <i>user of the project</i>: dashboard → <b>Authentication → Users → Add user</b>, email + password, tick <b>Auto confirm</b>. Or skip it with the anonymous option below.</div>'
     +'<div class="field" style="margin-top:10px"><label>Project user · email</label><input class="input mono" id="cloudEmail" type="email" placeholder="lab@rulidh.rw" value="'+U.esc(cl.email||'')+'" spellcheck="false" autocomplete="username"></div>'
     +'<div class="field" style="margin-top:10px"><label>Project user · password</label><input class="input mono" id="cloudPass" type="password" placeholder="the user from Authentication → Users" value="'+U.esc(cl.password||'')+'" autocomplete="current-password"></div>'
     +'<div class="field" style="margin-top:10px"><label>No password instead?</label>'
       +'<label class="choice '+(cl.anonAuth?'on':'')+'" style="width:auto"><input type="checkbox" id="cloudAnon" '+(cl.anonAuth?'checked':'')+' style="margin-right:8px"><span class="ct">Anonymous session</span></label>'
       +'<div class="xs faint" style="margin-top:5px">Needs one toggle in Supabase: <b>Authentication → Sign In / Providers → Allow anonymous sign-ins</b>. Anyone holding the publishable key could then create such a session, so use it only while you are setting up, or with the patient fields kept empty.</div>'
       +cloudLinks()+'</div>'
     +'<div class="field" style="margin-top:10px"><label>Mode</label><select class="select" id="cloudMode">'
       +[['push-pull','Two-way · pull then push'],['push','Push only — this device is the source'],['pull','Pull only — read the shared copy']].map(([v,l])=>'<option value="'+v+'"'+(cl.mode===v?' selected':'')+'>'+l+'</option>').join('')+'</select></div>'
     +'<div class="field" style="margin-top:10px"><label>Live sync</label>'
       +'<label class="choice '+(cl.live!==false?'on':'')+'" style="width:auto"><input type="checkbox" id="cloudLive" '+(cl.live!==false?'checked':'')+' style="margin-right:8px"><span class="ct">Push every change, pull the other device\'s changes</span></label>'
       +'<div class="xs faint" style="margin-top:5px">A change leaves this device in about a second and the other device picks it up within about three. Off means sync only when you press Sync now.</div></div>'
     +'<div class="row gap-sm wrap" style="margin-top:12px"><button class="btn sm" data-cloud-test>'+UI.ic('plug',13)+'Test connection</button><button class="btn sm primary" data-cloud-save>Save</button><button class="btn sm" data-cloud-check>'+UI.ic('shield-question',13)+'Check setup</button><button class="btn sm" data-cloud-sql>'+UI.ic('file-text',13)+'Copy the table SQL</button><button class="btn sm" data-cloud-sync>'+UI.ic('refresh-cw',13)+'Sync now</button><button class="btn sm" data-cloud-write title="Proves this device can actually WRITE, not only read">'+UI.ic('upload',13)+'Test a write</button></div>'
     +'<div class="row between" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><span class="xs faint">Pending local changes</span><span class="mono xs">'+(S.pendingChanges?S.pendingChanges():0)+'</span></div>'
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Last push</span><span class="mono xs">'+(SY.state().lastPushAt?U.relTime(SY.state().lastPushAt):'never')+'</span></div>'
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Last pull</span><span class="mono xs">'+(SY.state().lastPullAt?U.relTime(SY.state().lastPullAt):'never')+'</span></div>'
     /* A date from last week and a device that has been checking every two seconds are both
        true at once, and printing only the first made the card look broken. All three facts
        are shown, because together they say whether the fault is here or in the cloud. */
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Last check</span><span class="mono xs">'+(SY.state().lastCheckAt?U.relTime(SY.state().lastCheckAt):'never')+'</span></div>'
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Shared copy last changed</span><span class="mono xs">'+((function(){
        const a=SY.sharedAge?SY.sharedAge():{known:false};
        if(!a.known) return 'never';
        return U.relTime(a.at)+(a.mine===true?' · this device':(a.by?' · '+U.esc(a.by):''));
      })())+'</span></div>'
     +(SY.state().lastError?'<div class="row between" style="padding:4px 0"><span class="xs faint">Last error</span><span class="mono xs" style="color:var(--crit);max-width:60%;text-align:right">'+U.esc(String(SY.state().lastError).slice(0,90))+'</span></div>':'')
     +(function(){ const a=SY.sharedAge?SY.sharedAge():{known:false};
        if(!a.known||a.days<=3) return '';
        return '<div class="hint" style="margin-top:8px;border-left:2px solid var(--warn);padding-left:9px">'+UI.ic('clock',12)
          +' The shared copy has not changed for <b>'+Math.round(a.days)+' days</b> ('+U.relTime(a.at)+(a.mine===true?' by this device':(a.by?' by '+U.esc(a.by):''))+'). '
          +'If another device has recorded something since then, it has not reached the cloud — open that device and look at its sync button.</div>';
     })()
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Live loop</span><span class="mono xs">'+(SY.liveState().on?'running · checks every '+(Math.round((cl.pollMs||2500)/100)/10)+' s':'off')+'</span></div>'
     +'<div class="row between" style="padding:4px 0"><span class="xs faint">Last start</span><span class="mono xs">'+(function(){
        const t=(typeof window!=='undefined'&&window.LS_TIMINGS)||[];
        const total=t.filter(x=>x.name!=='total to first screen').reduce((a,x)=>a+(x.ms||0),0);
        return t.length?(Math.round(total)+' ms · '+t.length+' steps'):'not measured';
     })()+'</span></div>'
     +(SY.state().conflictNote?'<div class="hint" style="margin-top:8px">'+UI.ic('alert-triangle',12)+' '+U.esc(SY.state().conflictNote)+' A snapshot of the replaced copy is in Settings → Data &amp; backup → restore points.</div>':'')
     +(SY.state().lastError?'<div class="hint" style="margin-top:8px;color:var(--crit)">'+U.esc(SY.state().lastError)+'</div>':'')
     +'<div class="hint" style="margin-top:12px">Every edit is still saved on this device first. The shared copy is what lets your phone see what you typed on the PC. Setup steps are in the <a href="docs/supabase-setup.html" target="_blank" rel="noopener">step-by-step guide</a>; the table SQL is <span class="mono">supabase/schema.sql</span>. No patient data leaves the device until the fields are filled. The login is stored on this device only.</div>'})+'</div>'
   +'<div class="c12">'+sharedCopyCard()+'</div>'
   +'<div class="c12">'+UI.card({title:'Data provenance',sub:'What is real and what is modelled in this console',icon:'info',body:
     '<p class="small" style="line-height:1.7;color:var(--text-muted)">'+U.esc(S.settings().provenance||'')+'</p>'
     +'<div class="split-3" style="margin-top:12px">'+[['Register data','Carried forward from v5.3.1 (staff, referrals, leave, trainings, revenue, equipment)'],['Working records','Only what the department actually recorded — referred samples, issues, leave, EQA rounds. Nothing is generated to fill a screen.'],['Configuration','Stored in localStorage under labSystems.v1 · schema v'+db.meta.schema]].map(([k,v])=>'<div class="hstat" style="align-items:flex-start"><span class="lb">'+k+'</span><span class="xs muted" style="line-height:1.55;margin-top:4px">'+U.esc(v)+'</span></div>').join('')+'</div>'})+'</div></div>';
}
/* ——— Two browsers, one register ——————————————————————————————
   The card that answers "why are my marks missing on the other browser?".
   A browser starts from the built-in seed; it only sees the shared register once it
   has the address and key. So both copies are counted side by side, and both
   directions are one press: push everything up, or download the cloud copy down. */
function tallies(){
  const t=SY.localTally();
  const rows=[['Samples','samples'],['Staff records','staff'],['Leave records','leaves'],
    ['Referred samples','referrals'],['Equipment','equipment'],['Trainings','trainings'],
    ['Training revenue rows','trainingSessions'],['Expense lines','trainingExpenses'],['Reimbursement lines','trainingReimbursements'],
    ['PBF visits','pbfVisits'],['PBF marks entered','pbfMarks'],['PBF questions','pbfQuestions']];
  return '<div class="dt-scroll"><table class="dt"><thead><tr><th>Register</th><th class="num">This browser</th><th class="num">The shared copy</th></tr></thead><tbody>'
    +rows.map(([l,k])=>'<tr><td class="small">'+l+'</td><td class="num mono" data-local="'+k+'">'+(t[k]|0)+'</td><td class="num mono faint" data-remote="'+k+'">—</td></tr>').join('')
    +'</tbody></table></div>';
}
/* What this browser still owes the shared copy. A record typed while the cloud was
   refused lives here and nowhere else, so it is said out loud instead of being left
   for the user to discover by comparing two screens. */
function pendingLine(){
  const n=(S.pendingChanges&&S.pendingChanges())||0;
  if(!n) return '';
  const t=SY.localTally();
  const bits=[['trainings','training session'],['trainingSessions','revenue row'],
    ['trainingExpenses','expense line'],['samples','sample'],['staff','staff record'],
    ['leaves','leave record'],['pbfMarks','PBF mark']]
    .filter(([k])=>t[k]>0).slice(0,4)
    .map(([k,l])=>'<b class="mono">'+(t[k]|0)+'</b> '+l+(t[k]===1?'':'s'));
  return '<div class="hint" style="margin-top:10px;border-left:2px solid var(--warn);padding-left:9px">'
    +UI.ic('upload',12)+' <b>'+n+'</b> change'+(n===1?'':'s')+' typed on this browser '+(n===1?'has':'have')
    +' not reached the shared copy yet'
    +(bits.length?' — including '+bits.join(', '):'')
    +'. Everything here is saved on this device and nothing is lost; <b>Push everything now</b> publishes it.'
    +'</div>';
}
function sharedCopyCard(){
  if(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff'){
    return UI.card({title:'Two browsers, one register',sub:'Local work and the authenticated shared copy',icon:'monitor-smartphone',
      body:tallies()+pendingLine()
        +'<div id="scStatus" class="hint" style="margin-top:10px">Sign in to compare this device with the shared register. Local work remains on this device.</div>'
        +'<div class="row gap-sm wrap" style="margin-top:12px">'
          +'<button class="btn sm primary" data-cloud-pushall>'+UI.ic('upload',13)+' Push pending changes</button>'
          +'<button class="btn sm" data-cloud-counts>'+UI.ic('refresh-cw',13)+' Compare</button>'
          +'<button class="btn sm" data-cloud-pull>'+UI.ic('download',13)+' Download shared copy</button>'
          +'<button class="btn sm" data-cloud-pbf>'+UI.ic('clipboard-list',13)+' Bring back PBF marks</button>'
        +'</div>'
        +'<div class="hint" style="margin-top:12px">Register reads and writes use the server-side authenticated route. Each edit is stored locally first; a failed or conflicting sync leaves it queued for review.</div>'});
  }
  return UI.card({title:'Two browsers, one register',sub:'What this browser holds, and what the cloud holds',icon:'monitor-smartphone',
    body:tallies()
    +pendingLine()
    +'<div id="scStatus" class="hint" style="margin-top:10px">'
      +(SY.configured()?'Press <b>Compare</b> to read the shared copy.':'This browser has no project URL or key yet, so it shows the built-in seed — which is why a fresh or incognito window looks empty of everything you typed. Use <b>Paste setup code</b> or fill the fields above.')
    +'</div>'
    +'<div class="row gap-sm wrap" style="margin-top:12px">'
      +'<button class="btn sm primary" data-cloud-pushall>'+UI.ic('upload',13)+' Push everything now</button>'
      +'<button class="btn sm" data-cloud-counts>'+UI.ic('refresh-cw',13)+' Compare</button>'
      +'<button class="btn sm" data-cloud-pull>'+UI.ic('download',13)+' Download the shared copy</button>'
      +'<button class="btn sm" data-cloud-pbf>'+UI.ic('clipboard-list',13)+' Bring back the PBF marks</button>'
      +'<button class="btn sm" data-cloud-code>'+UI.ic('key-round',13)+' Copy setup code</button>'
      +'<button class="btn sm" data-cloud-paste>'+UI.ic('clipboard-list',13)+' Paste setup code</button>'
    +'</div>'
    +'<div class="hint" style="margin-top:12px">'
      +'<b>Push everything now</b> publishes this browser\'s whole register — samples, rosters, leave, EQA and every PBF mark — and reports the revision Supabase stored. '
      +'<b>Bring back the PBF marks</b> takes the supervision marks out of the cloud copy on their own — visits this browser never had, and visits it holds without marks — and leaves everything else here untouched. '
      +'<b>Download the shared copy</b> replaces this browser with the cloud version and keeps a restore point of what was here. '
      +'<b>Setup code</b> carries the address and publishable key to another browser as text; it never contains a password.'
    +'</div>'});
}
function paintShared(){
  const host=rootEl.querySelector('#scStatus'); if(!host) return;
  if(!SY.configured()) return;
  host.innerHTML='Reading the shared copy…';
  (SY.remoteTally?SY.remoteTally():Promise.resolve({ok:false})).then(res=>{
    if(!rootEl.querySelector('#scStatus')) return;
    if(!res.ok){ host.innerHTML=U.esc(res.reason||'Could not read the shared copy'); return; }
    const t=res.counts||{};
    U.$$('[data-remote]',rootEl).forEach(c=>{
      const k=c.dataset.remote;
      const v=(t[k]|0);
      c.textContent=v;
      c.classList.toggle('faint',!(v>0));
      c.classList.toggle('strong',v>0);
    });
    host.innerHTML='Shared copy read '+U.relTime(res.updated_at||U.nowISO())+(res.updated_by?' · written by '+U.esc(res.updated_by):'')
      +(res.empty?' · <b>empty</b> — nothing has been published yet':'')+'.';
  }).catch(e=>{ host.innerHTML=U.esc((e&&e.message)||'Could not read the shared copy'); });
}

/* A failure is never a toast that vanishes: it is a card with the reason and, where the
   fix lives in the Supabase dashboard, a button straight to that page. */
function showSyncFailure(res){
  const reason=String(res&&(res.reason||res.message)||'Sync did not finish');
  const link=(reason.match(/https:\/\/[^\s)]+/)||[])[0]||null;
  const schema=res&&res.schemaIssue;
  /* The other device may already be on an anonymous session: the same project, the same
     key, and no password to get wrong. Offer that as one press rather than an explanation. */
  const offerAnon=!!(res&&res.badCredentials)&&res.anonymousAllowed!==false&&!S.settings().cloud.anonAuth;
  UI.modal({title:'Cloud sync needs one thing', sub:res&&res.tableMissing?'the table is missing':'not connected yet',
    body:'<p class="small" style="line-height:1.65">'+linkify(reason)+'</p>'
      +(schema?'<div class="hint" style="margin-top:10px">Re-run the schema: it now heals a table built by an older version. <b>Copy the table SQL</b> in the Cloud sync card, paste it in the SQL Editor and press Run.</div>':'')
      +(offerAnon?'<div class="hint" style="margin-top:10px">This project allows anonymous sessions. If the other device is set up that way, use the same route here — no password, nothing to mistype.</div>':''),
    foot:'<button class="btn" data-close>Close</button>'
      +(offerAnon?'<button class="btn primary" data-use-anon>'+UI.ic('key-round',14)+'Use an anonymous session</button>':'')
      +(link?'<a class="btn" href="'+U.esc(link)+'" target="_blank" rel="noopener">'+UI.ic('arrow-up-right',14)+'Open the page that fixes it</a>':'')});
  const anonBtn=document.querySelector('[data-use-anon]');
  if(anonBtn) anonBtn.onclick=async()=>{
    anonBtn.disabled=true;
    S.commit(d=>{ d.settings.cloud.anonAuth=true; d.settings.cloud.password=''; d.settings.cloud.email=''; },
      {action:'settings.cloud.anonymous',entity:'settings',detail:'Switched this device to an anonymous session'});
    LS.sync.forgetSession();
    const r2=await LS.sync.sync({force:true});
    LS.sync.startLive();
    UI.closeAll&&UI.closeAll();
    if(r2.ok){ UI.toast('Connected — this device now shares the register',{type:'ok'}); }
    else showSyncFailure(r2);
    paint();
  };
}
function paint(){
  const host=rootEl.querySelector('#stBody'); if(!host) return;
  if((tab==='settings'||tab==='data') && !A.can('staff')) tab='people';
  host.innerHTML=tab==='settings'?settingsView():tab==='data'?dataView():people();
  U.$$('[data-st-tab]',rootEl).forEach(b=>b.classList.toggle('on',b.dataset.stTab===tab));
  wire();
}
function wire(){
  const r=rootEl;
  r.querySelectorAll('[data-st-tab]').forEach(b=>b.onclick=()=>{ tab=b.dataset.stTab; paint(); });
  r.querySelectorAll('[data-person]').forEach(c=>c.onclick=()=>personDrawer(c.dataset.person));
  if(tab==='people') paintWorkforceCharts();
  if(tab==='data') paintShared();
  const add=r.querySelector('[data-add]'); if(add) add.onclick=()=>editStaff(null);
  const si=r.querySelector('[data-save-identity]');
  if(si) si.onclick=()=>{ const g=id=>{ const el=r.querySelector('#'+id); return el?el.value:''; };
    S.commit(d=>{ const st=d.settings; st.labName=g('setLab'); st.dept=g('setDept'); st.email=g('setEmail'); st.phone=g('setPhone'); st.samplePrefix=g('setPrefix')||'RDH'; st.manifestPrefix=g('setMprefix')||'BLC'; st.fiscalStart=g('setFy'); st.fyLabel=g('setFyLabel');
      st.signatories=[g('setSign1'),g('setSign2'),g('setSign3')]; },{action:'settings.identity',entity:'settings',detail:'Laboratory identity updated'});
    LS.shell.build(); UI.toast('Identity saved across the console',{type:'ok'}); };
  /* ——— two browsers, one register ——— */
  const pushAll=r.querySelector('[data-cloud-pushall]');
  if(pushAll) pushAll.onclick=async()=>{
    if(!SY.configured()) return UI.toast('Add the project URL and key first',{type:'warn'});
    const t=SY.localTally();
    const ok=await UI.confirm({title:'Publish this whole browser?',
      body:'<p class="small" style="line-height:1.7">This replaces the shared copy with what is on this device: '
        +'<b>'+t.samples+'</b> samples, <b>'+t.staff+'</b> staff records, <b>'+t.pbfVisits+'</b> PBF visits and <b>'+t.pbfMarks+'</b> PBF marks.</p>'
        +'<p class="small" style="margin-top:8px;line-height:1.7">Use it when this browser is the one with the real work — the PC you type on. The other devices pull it within a few seconds.</p>',
      confirm:'Push everything', danger:true});
    if(!ok) return;
    pushAll.disabled=true;
    try{
      const row=await SY.publishAll();
      UI.toast('Published · revision '+(row&&row.revision!=null?row.revision:'ok')+' · '+t.pbfMarks+' PBF marks',{type:'ok',duration:6000});
      if(SY.startLive) SY.startLive();
      paint();
      setTimeout(()=>paintShared(),300);
    }catch(e){
      showSyncFailure({reason:(e&&e.message)||'Push failed'});
    }finally{ pushAll.disabled=false; }
  };
  const cmp=r.querySelector('[data-cloud-counts]');
  if(cmp) cmp.onclick=()=>paintShared();
  const pb=r.querySelector('[data-cloud-pbf]'); if(pb) pb.onclick=async()=>{
    const okk=await UI.confirm({title:'Bring the PBF marks back?',body:'Supervision marks the shared copy holds will be written into this browser: visits it never had are added, and visits it holds without marks are filled in. A visit that already carries marks here is never changed, and a restore point is written first.',confirm:'Bring them back'});
    if(!okk) return;
    pb.disabled=true;
    const res=await SY.recoverPbf().catch(e=>({ok:false,reason:(e&&e.message)||'Could not read the shared copy'}));
    pb.disabled=false;
    if(!res.ok){ UI.toast(res.reason||'The marks could not be brought back',{type:'err',duration:7000}); return; }
    UI.toast((res.added+res.filled)?('Brought back '+res.marksAdded+' marks on '+(res.added+res.filled)+' visit'+((res.added+res.filled)===1?'':'s')):'The shared copy holds no marks this browser is missing',{type:'ok',duration:6000});
    paintShared(); paint();
  };
  const dl=r.querySelector('[data-cloud-pull]');
  if(dl) dl.onclick=async()=>{
    if(!SY.configured()) return UI.toast('Add the project URL and key first',{type:'warn'});
    const ok=await UI.confirm({title:'Download the shared copy?',body:'This replaces the register on this browser with the cloud version. A restore point of what is here is taken first, so nothing is lost permanently.',confirm:'Download'});
    if(!ok) return;
    dl.disabled=true;
    try{
      const res=await SY.replaceFromCloud();
      if(!res.ok) return showSyncFailure({reason:res.reason||'Nothing to download'});
      UI.toast('Downloaded · '+res.after.samples+' samples · '+res.after.pbfMarks+' PBF marks',{type:'ok',duration:6000});
      paint();
      setTimeout(()=>paintShared(),300);
    }catch(e){ showSyncFailure({reason:(e&&e.message)||'Download failed'}); }
    finally{ dl.disabled=false; }
  };
  const code=r.querySelector('[data-cloud-code]');
  if(code) code.onclick=async()=>{
    const c=SY.setupCode();
    if(!c) return UI.toast('Fill in the project URL and key first',{type:'warn'});
    await U.copy(c);
    UI.modal({title:'Setup code',sub:'carry it to the other browser',width:'min(560px,100%)',
      body:'<p class="small" style="line-height:1.65">Paste this into <b>Data &amp; sync → Paste setup code</b> on the other browser — a new PC, a phone, an incognito window. It carries the address, the publishable key and the mode. <b>No password is in it.</b></p>'
        +'<textarea class="input mono" id="scCode" rows="4" style="margin-top:10px;width:100%;font-size:11px" readonly>'+U.esc(c)+'</textarea>',
      foot:'<button class="btn" data-close>Close</button>',
      onMount:(el)=>{ const ta=el.querySelector('#scCode'); if(ta) ta.onclick=e=>e.target.select(); }});
    UI.toast('Setup code copied',{type:'ok'});
  };
  const paste=r.querySelector('[data-cloud-paste]');
  if(paste) paste.onclick=()=>{
    UI.modal({title:'Paste a setup code',sub:'from the browser that already syncs',width:'min(560px,100%)',
      body:'<p class="small" style="line-height:1.65">Copied from the other device: <b>Data &amp; sync → Copy setup code</b>. The address and key are applied here; you still sign in the same way that device does.</p>'
        +'<textarea class="input mono" id="scPaste" rows="4" style="margin-top:10px;width:100%;font-size:11px" placeholder="paste the code here"></textarea>',
      foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-apply>'+UI.ic('check',14)+' Apply</button>',
      onMount:(el,close)=>{
        el.querySelector('[data-apply]').onclick=()=>{
          const res=SY.applySetupCode(el.querySelector('#scPaste').value);
          if(!res.ok){ UI.toast(res.reason,{type:'err'}); return; }
          S.commit(d=>{ const c=d.settings.cloud; c.endpoint=res.url; c.anonKey=res.key; c.mode=res.mode; if(res.anonAuth) c.anonAuth=true; },
            {action:'settings.cloud.setupcode',entity:'settings',detail:'Setup code applied'});
          close();
          UI.toast('Setup applied — now Test connection, or sign in',{type:'ok',duration:6000});
          paint();
        };
      }});
  };
  const sc=r.querySelector('[data-save-cover]'); if(sc) sc.onclick=()=>{ S.commit(d=>{ r.querySelectorAll('[data-cover]').forEach(i=>{ d.settings[i.dataset.cover]=Math.max(0,+i.value||0); }); },{action:'settings.coverage',entity:'settings',detail:'Coverage minimums updated'}); UI.toast('Coverage minimums saved',{type:'ok'}); };
  /* test menu: confirm / switch off / delete / add */
  const testSelState=()=>U.$$('[data-test-sel]',r).filter(c=>c.checked).map(c=>c.dataset.testSel);
  const refreshTestSel=()=>{
    const ids=testSelState();
    const pill=r.querySelector('#testSel'); if(pill) pill.textContent=ids.length+' selected';
    const del=r.querySelector('[data-del-tests]'); if(del) del.disabled=!ids.length;
    const all=r.querySelector('[data-test-all]');
    if(all){ const boxes=U.$$('[data-test-sel]',r); all.checked=boxes.length>0&&ids.length===boxes.length; all.indeterminate=ids.length>0&&ids.length<boxes.length; }
  };
  U.$$('[data-test-sel]',r).forEach(c=>c.onclick=()=>refreshTestSel());
  const testAll=r.querySelector('[data-test-all]');
  if(testAll) testAll.onclick=()=>{ U.$$('[data-test-sel]',r).forEach(c=>{ c.checked=testAll.checked; }); refreshTestSel(); };
  const delTests=r.querySelector('[data-del-tests]');
  if(delTests) delTests.onclick=async()=>{
    const ids=testSelState(); if(!ids.length) return;
    const names=S.allTests().filter(t=>ids.indexOf(t.id)>=0).map(t=>t.name);
    const ok=await UI.confirm({title:'Delete '+names.length+' examination'+(names.length===1?'':'s')+'?',
      body:names.slice(0,8).map(U.esc).join(' · ')+(names.length>8?' and '+(names.length-8)+' more':'')
        +'<div style="margin-top:8px">They leave the menu, the sample wizard and every picker. Samples already registered keep the test name they were recorded with.</div>',
      confirm:'Delete from menu',danger:true});
    if(!ok) return;
    deleteTests(ids);
  };
  U.$$('[data-rename-test]',r).forEach(b=>b.onclick=()=>renameTestModal(b.dataset.renameTest));
  U.$$('[data-del-test]',r).forEach(b=>b.onclick=async()=>{
    const t=S.allTests().find(x=>x.id===b.dataset.delTest); if(!t) return;
    const ok=await UI.confirm({title:'Delete '+t.name+'?',body:'It leaves the test menu, the sample wizard and every picker. Registered samples keep the name they were recorded with.',confirm:'Delete examination',danger:true});
    if(ok) deleteTests([t.id]);
  });
  U.$$('[data-test-active]',r).forEach(c=>c.onclick=()=>{
    const id=c.dataset.testActive;
    S.commit(d=>{ const t=(d.catalog.tests||[]).find(x=>x.id===id); if(t){ t.active=!c.checked?false:true; if(t.active) delete t.deleted; } },
      {action:'settings.test.confirm',entity:'catalog',entityId:id,detail:(c.checked?'Confirmed on menu':'Switched off menu')});
    paint();
  });
  const addTest=r.querySelector('[data-add-test]'); if(addTest) addTest.onclick=addTestModal;
  refreshTestSel();
  /* A target belongs to the examination, so it is saved on the examination — one
     rule read by the wizard, the register, the complaint views and the district
     report alike. Saving here also re-reads the target on every sample that carries
     the test, unless that sample was given its own figure by hand. */
  const st=r.querySelector('[data-save-tat]'); if(st) st.onclick=()=>{
    let changed=0;
    S.commit(d=>{
      r.querySelectorAll('[data-tat]').forEach(i=>{
        const t=(d.catalog.tests||[]).find(x=>x.name===i.dataset.tat); if(!t) return;
        const v=Math.max(1,Math.min(60,+i.value||1));
        if(t.tat!==v){ t.tat=v; changed++; }
        t.tatManual=true;                    /* a typed figure is never overwritten by a standard */
      });
      S.reapplyTAT();
    },{action:'settings.tat',entity:'catalog',detail:'Turnover targets updated on '+changed+' examination'+(changed===1?'':'s')});
    UI.toast(changed?'Target saved on '+changed+' examination'+(changed===1?'':'s'):'Targets already up to date',{type:'ok'});
  };
  r.querySelectorAll('[data-set-theme]').forEach(b=>b.onclick=()=>{ S.commit(d=>{ d.settings.theme=b.dataset.setTheme; d.meta.themeChosen=true; },{action:'settings.theme',entity:'settings',detail:'Theme '+b.dataset.setTheme}); LS.shell.build(); paint(); });
  r.querySelectorAll('[data-set-density]').forEach(b=>b.onclick=()=>{ S.commit(d=>{ d.settings.density=b.dataset.setDensity; },{action:'settings.density',entity:'settings',detail:'Density '+b.dataset.setDensity}); LS.shell.build(); paint(); });
  const lg=r.querySelector('#setLang'); if(lg) lg.onchange=()=>{ LS.i18n.set(lg.value); LS.shell.build(); paint(); UI.toast('Language updated',{type:'ok'}); };
  r.querySelectorAll('[data-feature]').forEach(el=>el.onclick=()=>{ const k=el.dataset.feature; S.commit(d=>{ d.settings.features[k]=!d.settings.features[k]; },{action:'settings.feature',entity:'settings',detail:'Feature '+k+' toggled'}); paint(); LS.shell.build(); });
  const eb=r.querySelector('[data-encrypted-backup]'); if(eb) eb.onclick=()=>{
    if(!A.user||A.user.id!=='u1')return;
    UI.modal({title:'Encrypted device backup',sub:'A protected copy of selected data on this device only',width:'min(560px,100%)',
      body:'<p class="small">Includes the current register, device-local patient names, local travel missions and pending-change count. Other devices and separate server data are not included. This does not sync or change any records, and automatic restore is not available yet.</p><p class="small">Use a strong passphrase you can remember. It is not sent to the server and cannot be recovered. Store the file and passphrase separately. Check that the file actually downloads; Android download support has not been verified.</p><div class="field"><label for="backupPass">Backup passphrase · at least 12 characters</label><input class="input" type="password" id="backupPass" autocomplete="new-password" minlength="12" maxlength="1024"></div><div class="field"><label for="backupConfirm">Repeat passphrase</label><input class="input" type="password" id="backupConfirm" autocomplete="new-password" minlength="12" maxlength="1024"></div><p class="hint" data-backup-status role="status" aria-live="polite"></p>',
      foot:'<button class="btn" data-close>Cancel</button><button class="btn primary" data-create-backup>Create encrypted file</button>',
      onMount:(el,close)=>{ const button=el.querySelector('[data-create-backup]'),notice=el.querySelector('[data-backup-status]');let cancelled=false;
        el.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{cancelled=true;}));
        button.onclick=async()=>{
          const pass=el.querySelector('#backupPass'),confirm=el.querySelector('#backupConfirm'),phrase=pass.value;
          if(phrase.length<12||phrase.length>1024||phrase!==confirm.value){notice.textContent='Enter matching passphrases of at least 12 characters.';return;}
          if(!A.user||A.user.id!=='u1'){notice.textContent='Administrator access is required.';return;}
          button.disabled=true;notice.textContent='Encrypting and checking this device snapshot…';pass.value='';confirm.value='';
          try{
            if(!window.LSDeviceBackup)throw Error('Backup code is unavailable. Connect and reload the app; no data was changed.');
            const read=(key,fallback)=>{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw);};
            const savedNames=read(S.NAMES_KEY,{}),travel=read('labSystems.travelClearances.local.v1',[]),nameBase=read('labSystems.privateNames.baseline.v1',{});
            const localValues=[S.STORAGE_KEY,S.NAMES_KEY,'labSystems.travelClearances.local.v1','labSystems.privateNames.baseline.v1'].map(key=>localStorage.getItem(key));
            if(JSON.stringify(savedNames)!==JSON.stringify(S.names()))throw Error('Names changed in another tab. Reopen this device and try again without clearing storage.');
            if(!savedNames||typeof savedNames!=='object'||Array.isArray(savedNames)||!Array.isArray(travel)||!nameBase||typeof nameBase!=='object'||Array.isArray(nameBase))throw Error('A device data store is invalid; no backup was created.');
            const register=JSON.parse(JSON.stringify(S.db()));
            if(register.settings&&register.settings.cloud)register.settings.cloud.password='';
            const registerBefore=JSON.stringify(S.db()),namesBefore=JSON.stringify(S.names()),pendingBefore=S.pendingChanges();
            const snapshot={format:'lab-device-snapshot-v1',createdAt:U.nowISO(),origin:location.origin,register,names:JSON.parse(namesBefore),travel,nameBaseline:nameBase,pendingChanges:pendingBefore};
            const file=await window.LSDeviceBackup.encrypt(snapshot,phrase);
            if(cancelled||!el.isConnected||el.style.opacity==='0'||!A.user||A.user.id!=='u1')return;
            if(JSON.stringify(S.db())!==registerBefore||JSON.stringify(S.names())!==namesBefore||S.pendingChanges()!==pendingBefore||[S.STORAGE_KEY,S.NAMES_KEY,'labSystems.travelClearances.local.v1','labSystems.privateNames.baseline.v1'].some((key,i)=>localStorage.getItem(key)!==localValues[i]))throw Error('Device data changed during encryption. No file was downloaded; try again.');
            U.download('lab-device-encrypted-'+U.todayISO()+'.json',JSON.stringify(file),'application/json');
            close();UI.toast('Encrypted download started. Check that the file was saved.',{type:'ok',duration:9000});
          }catch(e){if(!cancelled){notice.textContent=(e&&e.message)||'Could not create the backup; no data was changed.';button.disabled=false;}}
        };
      }});
  };
  const vb=r.querySelector('[data-verify-backup]'); if(vb) vb.onclick=()=>{
    if(!A.user||A.user.id!=='u1')return;
    UI.modal({title:'Verify encrypted backup',sub:'Check a file without importing or changing any records',width:'min(560px,100%)',
      body:'<p class="small">Choose a previously saved encrypted device backup and enter its passphrase. Verification only checks and summarizes its contents on this device. It does not restore data, change the queue or send anything to the server.</p><div class="field"><label for="verifyBackupFile">Encrypted backup file</label><input class="input" type="file" id="verifyBackupFile" accept="application/json,.json"></div><div class="field"><label for="verifyBackupPass">Backup passphrase</label><input class="input" type="password" id="verifyBackupPass" autocomplete="off" maxlength="1024"></div><p class="hint" data-verify-status role="status" aria-live="polite"></p>',
      foot:'<button class="btn" data-close>Close</button><button class="btn primary" data-verify-file>Verify file</button>',
      onMount:el=>{const button=el.querySelector('[data-verify-file]'),notice=el.querySelector('[data-verify-status]');let cancelled=false;
        el.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{cancelled=true;}));
        button.onclick=async()=>{
          const input=el.querySelector('#verifyBackupFile'),pass=el.querySelector('#verifyBackupPass'),file=input.files&&input.files[0],phrase=pass.value;pass.value='';
          if(!A.user||A.user.id!=='u1'){notice.textContent='Administrator access is required.';return;}
          if(!file||!phrase){notice.textContent='Choose a file and enter its passphrase.';return;}
          if(file.size>36*1024*1024){notice.textContent='The selected file is too large.';return;}
          button.disabled=true;notice.textContent='Checking file and passphrase…';
          try{
            if(!window.LSDeviceBackup)throw Error('Backup code is unavailable.');
            const text=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read the file.'));reader.readAsText(file);});
            const snapshot=await window.LSDeviceBackup.decrypt(JSON.parse(text),phrase);
            if(!snapshot||snapshot.format!=='lab-device-snapshot-v1'||!snapshot.register||!snapshot.names||!Array.isArray(snapshot.travel)||!Number.isSafeInteger(snapshot.pendingChanges)||snapshot.pendingChanges<0)throw Error('Invalid device backup contents.');
            if(cancelled||!el.isConnected||el.style.opacity==='0'||!A.user||A.user.id!=='u1')return;
            notice.textContent='File decrypted and integrity verified. It contains '+Object.keys(snapshot.names).length+' local name entries, '+snapshot.travel.length+' travel records and '+snapshot.pendingChanges+' recorded pending changes. No data was imported; verify this is the intended device copy.';
          }catch(e){if(!cancelled)notice.textContent='Could not verify the file. Check the passphrase and select an intact encrypted device backup.';}
          finally{button.disabled=false;}
        };
      }});
  };
  const ex=r.querySelector('[data-export-json]'); if(ex) ex.onclick=()=>{ U.download('lab-systems-register-'+U.todayISO()+'.json',JSON.stringify(S.db(),null,2)); UI.toast('Register exported',{type:'ok'}); };
  const im=r.querySelector('[data-import-json]'); if(im) im.onclick=()=>{ const inp=document.createElement('input'); inp.type='file'; inp.accept='application/json,.json';
    inp.onchange=()=>{ const f=inp.files&&inp.files[0]; if(!f) return; const rd=new FileReader(); rd.onload=async()=>{ try{ const obj=JSON.parse(rd.result); const ok=await UI.confirm({title:'Import register?',body:'Replaces the current local register after creating a verified restore point.',confirm:'Import',danger:true}); if(!ok) return; await S.createRestorePoint(); if(S.importJSON(obj.db||obj)===false) throw new Error('The imported register could not be saved on this device.'); LS.shell.build(); paint(); UI.toast('Register imported',{type:'ok'}); }catch(e){ UI.toast(e.message||'Could not import the register',{type:'err',duration:9000}); } }; rd.readAsText(f); }; inp.click(); };
  const sn=r.querySelector('[data-snapshot]'); if(sn) sn.onclick=async()=>{ try{ await S.createRestorePoint(); UI.toast('Restore point created',{type:'ok'}); }catch(e){ UI.toast(e.message,{type:'err',duration:9000}); } };
  const rs=r.querySelector('[data-reset]'); if(rs) rs.onclick=async()=>{ const ok=await UI.confirm({title:'Reset to factory seed?',body:'All local changes on this device will be replaced by the seed register. Export first if you need the current data.',confirm:'Reset register',danger:true}); if(!ok) return; S.reset(); LS.shell.build(); paint(); UI.toast('Register reset to seed',{type:'warn'}); };
  r.querySelectorAll('[data-cloud-test]').forEach(b=>b.onclick=async()=>{
    const u=r.querySelector('#cloudUrl'), k=r.querySelector('#cloudKey'), m=r.querySelector('#cloudMode');
    const em=r.querySelector('#cloudEmail'), pw=r.querySelector('#cloudPass');
    if(k && LS.sync.keyKind(k.value.trim())==='secret'){ UI.toast('That is the secret key — it bypasses every access rule and must never be in a browser. Copy the publishable key instead.',{type:'err',duration:9000}); return; }
    if(u) S.settings().cloud.endpoint=LS.sync.baseUrl(u.value);
    if(k) S.settings().cloud.anonKey=k.value.trim();
    if(m) S.settings().cloud.mode=m.value;
    const an=r.querySelector('#cloudAnon');
    if(em) S.settings().cloud.email=em.value.trim();
    if(pw) S.settings().cloud.password=pw.value;
    if(an) S.settings().cloud.anonAuth=!!an.checked;
    const lv=r.querySelector('#cloudLive'); if(lv) S.settings().cloud.live=!!lv.checked;
    UI.toast('Testing the Supabase project…',{type:'info'});
    const res=await SY.ping();
    if(res.ok){
      UI.toast('Connected to Supabase — '+(res.remote?'shared register found':'ready for the first push'),{type:'ok',duration:4000});
      paint(); return;
    }
    showSyncFailure(res);
    paint();
  });
  r.querySelectorAll('[data-cloud-save]').forEach(b=>b.onclick=()=>{ const u=r.querySelector('#cloudUrl'), k=r.querySelector('#cloudKey'), m=r.querySelector('#cloudMode');
    const em=r.querySelector('#cloudEmail'), pw=r.querySelector('#cloudPass'), an=r.querySelector('#cloudAnon');
    if(LS.authAdapter&&LS.authAdapter.provider==='supabase-bff'){
      const live=!!(r.querySelector('#cloudLive')&&r.querySelector('#cloudLive').checked);
      S.commit(d=>{ d.settings.cloud=d.settings.cloud||{}; d.settings.cloud.live=live; d.settings.cloud.mode='push-pull'; d.settings.cloud.enabled=true; },
        {action:'settings.cloud',entity:'settings',detail:'Server-backed register sync preference saved'});
      if(live){
        SY.sync().then(res=>{
          if(res.ok){SY.startLive();UI.toast('Cloud sync: '+(res.action==='noop'?'already up to date':res.action),{type:'ok',duration:4000});}
          else showSyncFailure(res);
          paint();
        });
      }else{SY.stopLive();UI.toast('Live sync paused · local edits remain saved',{type:'ok'});paint();}
      return;
    }
    if(k && LS.sync.keyKind(k.value.trim())==='secret'){ UI.toast('Not saved: that is the secret key. Use the publishable key (sb_publishable_…) — the secret one bypasses row-level security.',{type:'err',duration:9000}); return; }
    S.commit(d=>{ d.settings.cloud.endpoint=u?LS.sync.baseUrl(u.value):''; d.settings.cloud.anonKey=(k?k.value:'').trim();
      d.settings.cloud.email=(em?em.value:'').trim(); d.settings.cloud.password=(pw?pw.value:'');
      d.settings.cloud.anonAuth=!!(an&&an.checked);
      d.settings.cloud.live=!!(r.querySelector('#cloudLive')&&r.querySelector('#cloudLive').checked);
      d.settings.cloud.mode=m?m.value:'push-pull'; d.settings.cloud.enabled=!!(u&&u.value&&k&&k.value); },
      {action:'settings.cloud',entity:'settings',detail:'Cloud sync settings saved'});
    const on=SY.configured();
    UI.toast(on?'Sync configured — press Sync now to publish this register':'Cloud sync disabled · staying local',{type:'ok'});
    if(on){ SY.sync().then(res=>{
      SY.startLive();
      if(res.ok){ UI.toast('Cloud sync: '+(res.action==='noop'?'already up to date':res.action),{type:'ok',duration:4000}); }
      else showSyncFailure(res);
      paint();
    }); }
    else SY.stopLive();
  });
  r.querySelectorAll('[data-cloud-sql]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    const sql=await SY.schemaSQL();
    b.disabled=false;
    if(!sql){ UI.toast('The schema file could not be read. Open supabase/schema.sql in the repository, or Settings → the setup guide.',{type:'err',duration:8000}); return; }
    const copied=await UI.copy?UI.copy(sql):false;
    UI.modal({title:'The table SQL', sub:'Paste this into Supabase → SQL Editor → New query, then press Run',
      body:'<div class="hint" style="margin-bottom:10px">'+UI.ic('info',13)+' It creates one table, <span class="mono">lab_registers</span>, and locks it so only signed-in users of your project can touch it. Run it once. “Success. No rows returned.” is the correct answer.</div>'
        +'<pre class="mono" style="max-height:280px;overflow:auto;font-size:11px;line-height:1.5;background:var(--surface-inset);padding:10px;border-radius:8px;white-space:pre-wrap">'+U.esc(sql)+'</pre>'
        +'<div class="row gap-sm wrap" style="margin-top:10px"><button class="btn sm primary" data-copy-sql>'+UI.ic('file-text',13)+(copied?'Copied':'Copy to clipboard')+'</button></div>',
      foot:'<button class="btn" data-close>Close</button>'});
    const btn=r.ownerDocument.querySelector('[data-copy-sql]');
    if(btn) btn.onclick=async()=>{ const ok=await UI.copy?UI.copy(sql):false; btn.textContent=ok?'Copied':'Select the text above and copy it'; if(ok) UI.toast('SQL copied — paste it in the SQL Editor',{type:'ok'}); };
  });
  r.querySelectorAll('[data-cloud-check]').forEach(b=>b.onclick=async()=>{
    b.disabled=true; const old=b.innerHTML; b.textContent='Checking…';
    let rows=[];
    try{ rows=await SY.diagnose(); }catch(e){ rows=[{label:'The check could not run',ok:false,detail:e.message}]; }
    b.disabled=false; b.innerHTML=old;
    const bad=rows.filter(x=>!x.ok).length;
    UI.modal({title:'Cloud sync setup check', sub:bad?bad+' thing'+(bad>1?'s':'')+' to fix':'Everything checks out',
      body:'<div class="stack" style="gap:9px">'+rows.map(x=>
        '<div class="row" style="gap:10px;align-items:flex-start;padding:9px 11px;border-radius:9px;background:var(--surface-inset)">'
        +'<span style="color:'+(x.ok?'var(--ok)':'var(--crit)')+';flex:none;margin-top:1px">'+UI.ic(x.ok?'circle-check':'circle-x',15)+'</span>'
        +'<div><div class="small strong">'+U.esc(x.label)+'</div>'
        +(x.detail?'<div class="xs muted" style="margin-top:2px;line-height:1.55">'+linkify(x.detail)+'</div>':'')
        +'</div></div>').join('')+'</div>'
        +'<div class="hint" style="margin-top:12px">This asked your project four things: is the address right, does the key work, can a session be created, and does the table answer. No patient data was read.</div>',
      foot:'<button class="btn primary" data-close>Close</button>'});
  });
  /* Reading works, writing does not — a project that allows SELECT and refuses INSERT
     looks perfectly healthy to every check that only reads. This one writes, and reports
     the exact answer with the step it failed at. */
  r.querySelectorAll('[data-cloud-write]').forEach(b=>b.onclick=async()=>{
    b.disabled=true; const old=b.innerHTML; b.textContent='Writing…';
    const res=await SY.writeTest().catch(e=>({ok:false,reason:e.message,steps:[]}));
    b.disabled=false; b.innerHTML=old;
    UI.modal({title:'Writing to the shared copy',
      sub:res.ok?'a write reached the cloud':(res.step==='newer'?'stopped before it could lose anything':'it cannot write'),
      body:'<div class="stack" style="gap:9px">'+(res.steps||[]).map(x=>
        '<div class="row" style="gap:10px;align-items:flex-start;padding:9px 11px;border-radius:9px;background:var(--surface-inset)">'
        +'<span style="color:'+(x.ok?'var(--ok)':'var(--crit)')+';flex:none;margin-top:1px">'+UI.ic(x.ok?'circle-check':'circle-x',15)+'</span>'
        +'<div><div class="small strong">'+U.esc(x.name)+'</div>'
        +(x.detail?'<div class="xs muted" style="margin-top:2px;line-height:1.55">'+U.esc(x.detail)+'</div>':'')+'</div></div>').join('')+'</div>'
        +(res.ok?'<div class="hint" style="margin-top:12px">This device can read <b>and</b> write. If another device is still not seeing a change, the fault is on that device — look at the sync button in its own top bar.</div>'
          :'<div class="hint" style="margin-top:12px">'+U.esc(res.reason||'The write did not complete')+'<br><br>'
            +(res.step==='write'?'A refused write is a database permission problem, not a network one: the project’s row-level security is not letting this key update the register. See <b>Check setup</b> and the policies in the schema.':'Nothing was written, and nothing here was changed.')+'</div>'),
      foot:'<button class="btn" data-close>Close</button>'});
    paint();
  });
  r.querySelectorAll('[data-cloud-sync]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    const res=await (SY.retryNow?SY.retryNow({force:false}):SY.sync({force:false}));
    b.disabled=false;
    UI.toast(res.ok?'Sync complete · '+res.action:(res.reason||'Sync did not finish'),{type:res.ok?'ok':'warn',duration:6000});
    paint();
  });
}
M.render=function(root,params){
  rootEl=root; tab=params.tab||'people';
  /* The People tab is the staff register and is readable by every role. Settings
     and Data & sync belong to the administrator: a visitor never receives them,
     they are not hidden with CSS after the fact. */
  const tabs=[['people','People']].concat(A.can('staff')?[['settings','Settings'],['data','Data &amp; sync']]:[]);
  root.innerHTML='<div class="page-head"><div><h1>Staff &amp; settings</h1><div class="sub">The people behind the register, the roles that protect it, and the configuration that keeps every document on-brand.</div></div>'
   +'<div class="actions">'+(A.can('security')?'<a class="btn" href="#/security">'+UI.ic('shield-check',15)+' Security Center</a>':'')
   +(A.can('edit')?'<button class="btn primary" data-add>'+UI.ic('user-plus',15)+' Add staff</button>':'')+'</div></div>'
   +kpis()
   +'<div class="filters" style="margin-bottom:12px">'+tabs.map(([k,l])=>'<button class="filter-tab '+(tab===k?'on':'')+'" data-st-tab="'+k+'">'+l+'</button>').join('')+'</div>'
   +'<div id="stBody"></div>';
  paint();
};
})();
