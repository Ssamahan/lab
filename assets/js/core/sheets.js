/* ============================================================================
   LAB SYSTEMS · SHEETS — official document renderer + PNG / PDF / XLSX export
   One layout engine, four outputs: on-screen sheet, printed page, PNG, PDF and
   XLSX. Everything is drawn locally — no CDN, no server, works offline.
   ========================================================================== */
(function(){
'use strict';
const U=window.LSU;
const SH={}; window.LS=window.LS||{}; LS.sheets=SH;

/* ——— Palette & type (matches the printed register sheets) ——————————— */
const C={
  navy:'#0B1C3D', band:'#101E3C', gold:'#B8860B', goldLine:'#C9A84C',
  cream:'#FDF3D7', creamBand:'#FBF2DE', white:'#FFFFFF',
  pale:'#E8EEFB', paleInk:'#2B5AC8', navyInk:'#FFFFFF', dn:'#C2D4EF',
  alInk:'#9A6F17', offInk:'#A8B0BE', ink:'#1B2433', muted:'#5B6474', faint:'#9AA3B2',
  /* one cell colour for a day at rest, whichever code names it */
  OFF_BG:'#FCFCFE',
  line:'#E4E8F0', nightBand:'#12203C'
};
SH.colors=C;
const FONT={ body:'Helvetica, Arial, sans-serif', serif:'Georgia, Times New Roman, serif', mono:'DejaVu Sans Mono, Menlo, Consolas, monospace' };
const CODE={
  '2C': {bg:'#FFF0D7', fg:'#805000', label:'2C', key:'2C — Second call (at home nearby)'},
  D:   {bg:C.pale,      fg:C.paleInk, label:'D',   key:'D — Day 08:00–17:00'},
  N:   {bg:C.navy,      fg:'#FFFFFF', label:'N',   key:'N — Night 17:00–08:00 next day'},
  DN:  {bg:C.dn,        fg:'#101828', label:'DN',  key:'DN — Day+Night'},
  OFF: {bg:C.OFF_BG,    fg:C.offInk,  label:'OFF', key:'OFF — At home (not on shift)'},
  AL:  {bg:C.cream,     fg:C.alInk,   label:'AL',  key:'AL — Annual leave (authorised)'},
  CL:  {bg:C.cream,     fg:C.alInk,   label:'CL',  key:'CL — Authorized leave'},
  ML:  {bg:C.cream,     fg:C.alInk,   label:'ML',  key:'ML — Maternity leave'},
  SL:  {bg:C.cream,     fg:C.alInk,   label:'SL',  key:'SL — Sick leave'},
  TR:  {bg:'#EAF3EC',   fg:'#2F7A4F', label:'TR',  key:'TR — Training'},
  W:   {bg:C.cream,     fg:C.alInk,   label:'W',   key:'W — Wedding day'},
  ABS: {bg:'#FBECEE',   fg:'#B03A48', label:'ABS', key:'ABS — Unexcused absence (recorded)'},
  /* The two codes the department's own paper plans have always used. */
  RBW: {bg:'#F4F1E6',   fg:'#7A6428', label:'RBW', key:'RBW — Off duty (rest before work)'},
  /* Unattended off: not available for roster duty. */
  UO:  {bg:C.OFF_BG,    fg:C.offInk,  label:'UO',  key:'UO — Unattended off'},
  AA:  {bg:'#F3E9F6',   fg:'#6B3C7A', label:'AA',  key:'AA — Authorised absence'},
  H:   {bg:'#FBECEE',   fg:'#B03A48', label:'H',   key:'H — Public holiday'},
  /* Not an absence and not a rest day: the days before somebody was employed. On the
     sheet they are hatched rather than lettered, so a blank cell keeps its meaning. */
  BE:  {bg:'#FFFFFF',   fg:'#A8B0BE', label:'',    key:'Hatched — before employment', hatch:true}
};
SH.codes=Object.keys(CODE);
/* printed register order: shifts, rest, leave, then the rest */
SH.keyOrder=['D','N','DN','2C','OFF','UO','RBW','AL','ML','SL','CL','AA','TR','W','ABS','H'].filter(c=>CODE[c]);
SH.keyOrder=SH.keyOrder.concat(SH.codes.filter(c=>SH.keyOrder.indexOf(c)<0)).filter(c=>c!=='BE'); // BE stays hatched in the grid, not in the key.
const styleOf=c=>CODE[c]||null;
SH.styleOf=styleOf;

/* ——— Small SVG helpers ————————————————————————————— */
const esc=s=>U.esc(String(s==null?'':s));
/* Font-size that keeps a string inside a box. Advance is approximated at 0.58 em
   (bold sans, which is the widest we set) so a substituted font never spills. */
function fitSize(str,maxWidth,preferred,min){
  const len=String(str||'').length||1;
  const byWidth=maxWidth/(len*0.58);
  return Math.max(min||10,Math.min(preferred,byWidth));
}
/* Break a line at its spaces so a long post can sit at the key size instead of
   being shrunk below it. Anything that still will not fit after `maxLines` is
   shrunk by the caller's own check. */
function wrapLines(str,w,size,maxLines){
  /* an entry that carries two parts — the post, then the acting for somebody — is
     broken between the parts before it is broken inside one of them */
  const segs=String(str||'').split(/\s+·\s+/).filter(Boolean);
  if(segs.length>1){
    const out=[];
    segs.forEach(sg=>wrapLines(sg,w,size,1).forEach(l=>out.push(l)));
    return out;
  }
  const words=String(str||'').trim().split(/\s+/).filter(Boolean);
  const out=[]; let cur='';
  const tooWide=s=>s.length*size*0.58>w;
  words.forEach(word=>{
    const trial=cur?cur+' '+word:word;
    if(cur && tooWide(trial)){ out.push(cur); cur=word; }
    else cur=trial;
  });
  if(cur) out.push(cur);
  const cap=maxLines||2;
  if(out.length>cap){
    const rest=out.slice(cap-1).join(' ');
    out.length=cap-1;
    out.push(rest);
  }
  return out;
}
const r2=n=>Math.round(n*100)/100;
function rect(x,y,w,h,fill,o){
  o=o||{};
  return '<rect x="'+r2(x)+'" y="'+r2(y)+'" width="'+r2(w)+'" height="'+r2(h)+'" fill="'+(fill||'none')+'"'
    +(o.rx?' rx="'+o.rx+'"':'')+(o.stroke?' stroke="'+o.stroke+'" stroke-width="'+(o.sw||1)+'"':'')
    +(o.dash?' stroke-dasharray="'+o.dash+'"':'')+(o.opacity!=null?' opacity="'+o.opacity+'"':'')+'/>';
}
function line(x1,y1,x2,y2,stroke,sw,dash){
  return '<line x1="'+r2(x1)+'" y1="'+r2(y1)+'" x2="'+r2(x2)+'" y2="'+r2(y2)+'" stroke="'+stroke+'" stroke-width="'+(sw||1)+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
}
function text(x,y,str,o){
  o=o||{};
  const size=o.size||14, weight=o.weight||400, anchor=o.anchor||'start';
  const fam=(o.family||FONT.body).replace(/"/g,'');
  return '<text x="'+r2(x)+'" y="'+r2(y)+'" font-family=\''+fam+'\' font-size="'+size+'" font-weight="'+weight+'"'
    +(anchor!=='start'?' text-anchor="'+anchor+'"':'')+(o.fill?' fill="'+o.fill+'"':' fill="'+C.ink+'"')
    +(o.ls?' letter-spacing="'+o.ls+'"':'')+(o.mono?' font-variant-numeric="tabular-nums"':'')+(o.textLength?' textLength="'+r2(o.textLength)+'" lengthAdjust="spacingAndGlyphs"':'')+'>'+esc(str)+'</text>';
}
SH._h={rect,line,text,esc};

/* ——— Names ——————————————————————————————————————————————— */
/* Printed sheets were set at 21–27 px on a 3200 px page, which lands near 6 pt
   when printed: too small to read on a ward wall. Names now use the full cell
   width across two lines (first name above surname) and never fall below the
   size the printed register uses. */
function nameLines(name){
  /* Given name(s) on one line, family name underneath — the Rwandan order the
     register itself uses. Splitting at the first space printed “Jean” in bold with
     “Paul NSENGIYUMVA” under it, which is neither his given name nor his family
     name. */
  if(window.LSU&&window.LSU.nameParts){
    const p=window.LSU.nameParts(name);
    return {main:p.given||p.surname||'', sub:p.given?p.surname:''};
  }
  const parts=String(name||'').trim().split(/\s+/);
  if(parts.length<2) return {main:parts[0]||'', sub:''};
  return {main:parts.slice(0,-1).join(' '), sub:parts[parts.length-1]};
}
/* Bold sans capitals advance at roughly 0.70 em; 0.58 underestimates them and
   names then run into the next column, which is how the earlier sheets broke. */
const ADV=0.76;
const textW=(str,size)=>String(str==null?'':str).length*size*ADV;
/* A name drawn inside a box: one line when it genuinely fits at the preferred
   size, otherwise first name over surname. Never below `min`. */
function nameBlock(x,y,w,name,o){
  o=o||{};
  const pref=o.pref||32, min=o.min||21, fill=o.fill||'#12203C', weight=o.weight||600;
  const full=String(name||'');
  const n=nameLines(full);
  /* One line first: shrunk towards `min` before the name is ever broken, because a
     name printed on one line is what the register reads and the label column is
     only as wide as the longest name needs. Two lines remain for a name that will
     not fit even at `min`. */
  if(!n.sub || (!o.forceLines && (textW(full,min)<=w || textW(full,pref)<=w))){
    const size=Math.max(min,Math.min(pref, w/Math.max(1,String(full).length*ADV)));
    return text(x,y,full,{size:size,weight:weight,fill:fill,anchor:o.anchor});
  }
  const mainSize=Math.max(min,Math.min(pref, w/Math.max(1,n.main.length*ADV)));
  const subSize=Math.max(Math.round(min*0.80),Math.min(pref*0.74, w/Math.max(1,n.sub.length*ADV)));
  const cy=y-(subSize*0.45);
  return text(x,cy,n.main,{size:mainSize,weight:weight,fill:fill,anchor:o.anchor})
    +text(x,cy+subSize+7,n.sub,{size:subSize,weight:500,fill:o.subFill||fill,anchor:o.anchor});
}
SH._h.nameBlock=nameBlock;

/* A name and a phone number on ONE line inside a box. The contact list used to set
   the number under the name, which pushed it to the smallest size the page allows
   and left it unreadable on a printed sheet. The number now sits beside the name at
   the same weight of legibility, and a name that genuinely runs long is set smaller
   rather than wrapped — the printed register never wraps a contact either. */
/* The name is set hard left inside its block and the number hard right, on the same
   run: the block then reads down as a column of names and a column of numbers, which
   is what makes a contact list easy to scan. The two are sized against the run
   together, so a long name and a long number can never run into each other — the
   number gives way first, then the name, rather than one printing over the other. */
function nameAndPhone(x,y,w,name,phone,o){
  o=o||{};
  const pref=o.pref||32;
  const num=String(phone||'—');
  const nameStr=String(name||'');
  const numMax=Math.max(18,Math.min(o.numPref||30, pref));
  /* the gap between a name and its number is a space, not a column: it must never be
     what pushes the pair below the size the names in the grid are set at */
  const gapAt=nz=>Math.max(16,Math.round(nz*0.62));
  /* a phone number is set in the mono face, whose digits advance at 0.60 em — measuring
     it at the bold-sans advance overstates it by a quarter and shrinks the number for a
     long name that would have fitted beside it at the same size */
  const NUMADV=0.62;
  const layout=nz=>{
    const numW=num.length*nz*NUMADV, gap=gapAt(nz);
    const avail=Math.max(60,w-numW-gap);
    const size=Math.min(pref, avail/Math.max(1,nameStr.length*ADV));
    /* a hair of tolerance: the layout is solved to the edge, and a float that comes
       back one thousandth of a pixel over must not send the block down a size */
    return {nz,numW,gap,size,nameW:textW(nameStr,size),fits:textW(nameStr,size)+gap+numW<=w+1};
  };
  let L=layout(numMax);
  /* the number gives way first, down to 18 px; only if it still will not sit beside
     the name does the name step below its preferred size */
  if(!L.fits) L=layout(Math.max(16,Math.min(numMax,(w-textW(nameStr,Math.min(pref,18))-gapAt(18))/Math.max(1,num.length*NUMADV))));
  if(!L.fits&&L.nameW>0){
    L.size=Math.max(10,(w-L.numW-L.gap)/Math.max(1,nameStr.length*ADV));
    L.nameW=textW(nameStr,L.size);
  }
  return text(x,y,nameStr,{size:r2(L.size),weight:600,fill:o.fill||'#12203C'})
    +(o.phoneRight===true
      ? text(x+w,y,num,{size:r2(Math.min(L.nz,numMax)),weight:600,anchor:'end',fill:'#12203C',mono:true})
      : text(x+L.nameW+L.gap,y,num,{size:r2(Math.min(L.nz,numMax)),weight:600,fill:'#12203C',mono:true}));
}
SH._h.nameAndPhone=nameAndPhone;

/* "Beatrice NGEZEKURE · week 1 — phlebotomy, then reception" */
function orientationLines(map, alloc){
  const seen={}, out=[];
  Object.keys(map||{}).forEach(iso=>{
    const day=map[iso]||{};
    Object.keys(day).forEach(name=>{
      if(seen[name]) return; seen[name]=1;
      const o=day[name]||{};
      const ben=((alloc[iso]||{}) && Object.keys(alloc[iso]).filter(b=>alloc[iso][b]===name))||[];
      out.push(name+' · week '+o.week+' — '+(ben.length?ben.join(', ').toLowerCase():'full staff rotation'));
    });
  });
  return out;
}
function overrideLines(map, alloc){
  alloc=alloc||{};
  const out=[];
  Object.keys(map||{}).forEach(iso=>{
    const day=map[iso]||{};
    Object.keys(day).forEach(bench=>{
      const o=day[bench]||{};
      const d=U.parseISO(iso);
      const when=U.DOWL[(d.getDay()+6)%7]+' '+d.getDate()+' '+U.MONTHS[d.getMonth()].slice(0,3);
      const who=((alloc[iso]||{})[bench])||o.who||o.name||'';
      out.push(bench+' · '+when+' — '+who+(o.by?' (by '+o.by+')':'')+(o.why?' · '+o.why:''));
    });
  });
  return out;
}
/* ——— Letterhead (crest · titles · logo) ——————————————————— */
function crestMark(x,y,size){
  // Stylised Rwandan seal — replaced automatically when Settings · crest is set.
  const s=size, cx=x+s/2, cy=y+s/2, R=s/2;
  let g='';
  g+='<circle cx="'+cx+'" cy="'+cy+'" r="'+R+'" fill="#FFFFFF" stroke="'+C.goldLine+'" stroke-width="'+(s*0.03)+'"/>';
  g+='<circle cx="'+cx+'" cy="'+cy+'" r="'+(R*0.82)+'" fill="none" stroke="#2E6B3E" stroke-width="'+(s*0.012)+'"/>';
  // sorghum stalks
  for(const side of [-1,1]){
    const bx=cx+side*R*0.42;
    g+='<path d="M'+bx+' '+(cy+R*0.55)+' q'+side*R*0.18+' '+(-R*0.5)+' 0 '+(-R*0.95)+'" fill="none" stroke="#3B7A46" stroke-width="'+(s*0.012)+'"/>';
    for(let i=1;i<=4;i++){
      const t=i/5, px=bx+side*R*0.18*t*0.8, py=cy+R*0.55-R*0.95*t;
      g+='<ellipse cx="'+px+'" cy="'+py+'" rx="'+(R*0.055)+'" ry="'+(R*0.11)+'" fill="#4C8B52" transform="rotate('+(side*22)+' '+px+' '+py+')"/>';
    }
  }
  // cog / sun
  g+='<circle cx="'+cx+'" cy="'+(cy-R*0.22)+'" r="'+(R*0.2)+'" fill="#D9A62E"/>';
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6, r1=R*0.26, r2b=R*0.33;
    g+=line(cx+Math.cos(a)*r1,cy-R*0.22+Math.sin(a)*r1,cx+Math.cos(a)*r2b,cy-R*0.22+Math.sin(a)*r2b,'#D9A62E',s*0.016);
  }
  // shield
  g+='<path d="M'+(cx-R*0.3)+' '+(cy+R*0.05)+' h'+(R*0.6)+' v'+(R*0.22)+' q'+(-R*0.3)+' '+(R*0.3)+' '+(-R*0.6)+' 0 z" fill="#1B4D8F"/>';
  // lab flask in the shield
  g+='<path d="M'+(cx-R*0.06)+' '+(cy+R*0.1)+' v'+(R*0.09)+' l'+(-R*0.09)+' '+(R*0.1)+' h'+(R*0.3)+' l'+(-R*0.09)+' '+(-R*0.1)+' v'+(-R*0.09)+'" fill="none" stroke="#FFFFFF" stroke-width="'+(s*0.012)+'"/>';
  return g;
}
function logoMark(x,y,size){
  // Ruli District Hospital triangle mark (settings.logo overrides).
  const s=size, w=s, h=s*0.92;
  let g='';
  g+='<path d="M'+(x+w/2)+' '+y+' L'+(x+w)+' '+(y+h)+' L'+x+' '+(y+h)+' Z" fill="#FFFFFF" stroke="'+C.goldLine+'" stroke-width="'+(s*0.03)+'"/>';
  g+='<path d="M'+(x+w/2)+' '+(y+h*0.16)+' L'+(x+w*0.9)+' '+(y+h*0.9)+' L'+(x+w*0.1)+' '+(y+h*0.9)+' Z" fill="none" stroke="#2E6B3E" stroke-width="'+(s*0.012)+'"/>';
  g+='<circle cx="'+(x+w/2)+'" cy="'+(y+h*0.52)+'" r="'+(s*0.1)+'" fill="#D9A62E"/>';
  g+='<path d="M'+(x+w*0.4)+' '+(y+h*0.78)+' h'+(w*0.2)+' M'+(x+w/2)+' '+(y+h*0.68)+' v'+(h*0.2)+'" stroke="#1B4D8F" stroke-width="'+(s*0.028)+'" stroke-linecap="round"/>';
  g+="<text x='"+(x+w/2)+"' y='"+(y+h*0.98)+"' font-family='"+FONT.serif+"' font-size='"+(s*0.085)+"' fill='#3B7A46' text-anchor='middle' font-style='italic'>Gura karani</text>";
  return g;
}
function letterhead(s,opts){
  opts=opts||{};
  const W=opts.width||3200, pad=opts.pad||96;
  const crest=opts.crest||s.crest, logo=opts.logo||s.logo;
  const cx0=pad+70, cy0=opts.top||26, cs=178;
  let g='';
  if(crest) g+='<image x="'+cx0+'" y="'+cy0+'" width="'+cs+'" height="'+cs+'" href="'+esc(crest)+'" preserveAspectRatio="xMidYMid meet"/>';
  else g+=crestMark(cx0,cy0,cs);
  g+=text(cx0+cs/2,cy0+cs+40,'Republic of Rwanda',{size:31,weight:600,anchor:'middle',fill:C.ink,family:FONT.serif});

  const lx=W-pad-70-cs*0.95, ly=cy0+10, ls=cs*0.95;
  if(logo) g+='<image x="'+lx+'" y="'+ly+'" width="'+ls+'" height="'+ls+'" href="'+esc(logo)+'" preserveAspectRatio="xMidYMid meet"/>';
  else g+=logoMark(lx,ly,ls);
  g+=text(lx+ls/2,cy0+cs+40,'Ruli District Hospital',{size:31,weight:600,anchor:'middle',fill:C.ink,family:FONT.serif});

  const mid=W/2;
  /* The ministry stands above the hospital on every Rwandan letterhead, and it
     stands above it here — on the working plan, the weekly roster and the XLSX. */
  g+=text(mid,cy0+52,'MINISTRY OF HEALTH',{size:26,weight:600,anchor:'middle',fill:'#3D4759',family:FONT.serif,ls:'3'});
  g+=text(mid,cy0+116,(s.hospital||'Ruli District Hospital').toUpperCase(),{size:52,weight:700,anchor:'middle',fill:'#12203C',family:FONT.serif,ls:'1'});
  g+=text(mid,cy0+152,s.dept||'Laboratory Department',{size:26,weight:600,anchor:'middle',fill:'#26303F'});
  if(s.email) g+=text(mid,cy0+182,s.email,{size:23,anchor:'middle',fill:'#3D4759'});
  if(s.phone) g+=text(mid,cy0+210,U.fmtPhone(s.phone),{size:23,anchor:'middle',fill:'#3D4759'});

  g+=rect(pad,opts.rule1||272,W-pad*2,6,C.goldLine);
  return g;
}

/* A dated queue snapshot, styled with the working-plan letterhead. It is not
   presented as signed: the three lines are for actual review and signatures. */
SH.trainingFlowSVG=function(rows, date){
  rows=rows||[];const settings=LS.store.settings(), W=2000,pad=100,top=560,rowH=160;
  const end=top+Math.max(1,rows.length)*rowH, H=Math.max(2828,end+520);
  let g='<rect width="'+W+'" height="'+H+'" fill="#fff"/>';
  g+=letterhead(settings,{width:W,pad,top:18,rule1:288});
  g+=text(W/2,370,'Training queue',{size:48,weight:700,anchor:'middle',fill:'#12203C'});
  g+=text(W/2,415,'Queue snapshot · '+date+' · unsigned',{size:25,anchor:'middle',fill:'#5B6474'});
  g+=rect(pad,440,W-pad*2,2,C.goldLine);
  g+=text(pad+20,510,'TRAINING ROTATION',{size:22,weight:700,fill:'#3D4759',ls:'2'});
  if(rows.length>1)g+=line(pad+68,top+rowH/2,pad+68,top+(rows.length-1)*rowH+rowH/2,C.goldLine,4);
  rows.forEach((r,i)=>{
    const y=top+i*rowH, cy=y+rowH/2;
    if(i===0)g+='<rect x="'+(pad+16)+'" y="'+(y+7)+'" width="'+(W-pad*2-32)+'" height="'+(rowH-14)+'" rx="15" fill="#fbf2d9" stroke="#c9a84c" stroke-width="2"/>';
    if(rows.length>1)g+=line(pad+68,Math.max(top+rowH/2,y),pad+68,Math.min(top+(rows.length-1)*rowH+rowH/2,y+rowH),C.goldLine,4);
    g+='<circle cx="'+(pad+68)+'" cy="'+cy+'" r="11" fill="#b8860b"/>';
    const nx=pad+115,name=r.name||'—';
    g+=text(nx,y+63,name,{size:fitSize(name,1050,34,20),weight:700,fill:'#12203C'});
    g+=text(nx,y+105,r.detail||'',{size:fitSize(r.detail||'',1300,24,16),fill:'#5B6474'});
    if(i===0){g+='<rect x="'+(W-pad-195)+'" y="'+(y+48)+'" width="145" height="48" rx="24" fill="#b8860b"/>';g+=text(W-pad-122,y+81,'NEXT',{size:22,weight:700,anchor:'middle',fill:'#fff'});}
    if(i<rows.length-1)g+=line(pad+115,y+rowH-1,W-pad-30,y+rowH-1,'#e6e8ec',1);
  });
  if(!rows.length)g+=text(pad+20,top+80,'No active staff in the queue.',{size:27,fill:'#5B6474'});
  const sigY=Math.max(end+100,H-350);
  g+=text(pad,sigY-40,'Review and signatures',{size:23,weight:700,fill:'#3D4759'});
  [['Prepared by',settings.prepared||'',settings.preparedRole||'Laboratory Manager'],['Verified by',settings.verified||'',settings.verifiedRole||'Clinical Director'],['Approved by',settings.approved||'',settings.approvedRole||'Human Resources Officer']].forEach((entry,i)=>{
    const x=pad+i*((W-pad*2)/3),width=(W-pad*2)/3-55;
    g+=line(x,sigY+50,x+width,sigY+50,'#aeb7c4',2);
    g+=text(x,sigY+88,entry[0],{size:23,weight:600,fill:'#12203C'});
    g+=text(x,sigY+120,entry[1],{size:fitSize(entry[1],width,22,14),fill:'#12203C'});
    g+=text(x,sigY+151,entry[2],{size:fitSize(entry[2],width,20,14),fill:'#5B6474'});
  });
  g+=text(W/2,H-55,'Training queue · current at download · signed only when reviewed and signed',{size:20,anchor:'middle',fill:'#5B6474'});
  return svgDoc(W,H,g);
};

/* ——— Column model shared by screen, PNG/PDF and XLSX ————————— */
function monthCols(plan){
  const dates=plan.dates||[];
  return dates.map((iso,i)=>{
    const d=U.parseISO(iso);
    return {iso, i, dow:d.getDay(), day:d.getDate(), holiday:(plan.displayHolidays||{})[iso]||'', weekend:d.getDay()===0||d.getDay()===6,
      month:d.getMonth(), dividerBefore:i>0 && U.parseISO(dates[i-1]).getMonth()!==d.getMonth()};
  });
}
SH.monthCols=monthCols;
const DOWLTR=['S','M','T','W','T','F','S'];
SH.dowLetter=d=>DOWLTR[d];

/* ——— Monthly working-plan sheet ————————————————————— */
SH.monthlySVG=function(plan,opts){
  opts=opts||{};
  const s=LS.store.settings();
  /* A4 landscape is 297 × 210 mm. At 3200 px across, the true height of the page
     is 2262 px — the sheet was drawn on 1876 px, so a third of the paper was left
     white at the foot while the rows, the day letters and the codes were set small
     enough to fit the short page. The grid now uses the height the paper has. */
  const W=3200, H=Math.round(W*210/297), pad=96;
  /* rows are read in the department's roster order — the manager, the two who hold
     a post, the bench, and the weekend technologist last — the same order as the
     screen, so the sheet and the grid never disagree */
  const rows=(function(){
    const list=(plan.staff||[]).slice();
    const S=LS.store;
    if(!S||!S.rosterRank) return list;
    return list.sort((a,b)=>{
      const A=S.staffByName(a.name)||{}, B=S.staffByName(b.name)||{};
      return S.rosterRank(A)-S.rosterRank(B);
    });
  })();
  const cols=monthCols(plan);
  const holidayEntries=cols.filter(c=>c.holiday).sort((a,b)=>a.iso.localeCompare(b.iso));
  const holidayLabels=holidayEntries.map(c=>c.holiday+' — '+U.fmtDate(c.iso));
  const HOLIDAY_SIZE=22, HOLIDAY_SEPARATOR='   ·   ';
  const holidayLines=[];
  holidayLabels.forEach(label=>{
    const last=holidayLines.length-1;
    const next=last<0?label:holidayLines[last]+HOLIDAY_SEPARATOR+label;
    if(last>=0&&textW(next,HOLIDAY_SIZE)>W-pad*2-32) holidayLines.push(label);
    else if(last>=0) holidayLines[last]=next;
    else holidayLines.push(label);
  });
  /* The names sit over 560 px and the day columns take everything else: the
     register was drawn with a 700 px label column, which left a band of white
     between the last letter of a name and the first of the month and squeezed the
     days that matter. 520 px still sets the longest name on the establishment on
     one line; the post beneath it is fitted to the column, so a long one shrinks
     rather than running into Monday. */
  const labelW=560, gridX=pad+labelW;
  const colW=(W-pad*2-labelW)/Math.max(1,cols.length);
  const revisions=(plan.meta&&Array.isArray(plan.meta.revisions)?plan.meta.revisions:[]);
  const gridTop=(opts.gridTop||470)+revisions.length*30, bandH=48, dateH=40;
  /* Everything under the grid — the keys, the contacts and the three signatures —
     is measured first, and the rows take what is left: so a month with eight rows
     gets tall, readable rows instead of a short grid and a page of white. */
  /* ——— the measures of the sheet ———
     The staff rows are three fifths of what they were (126 -> 76) and so are the
     contact blocks (132 -> 79). The key blocks are the height of a contact block, so
     the legend and the contact list read as two lists of one setting: one block
     height, one pitch, the same 13 px of air between their rows. These are the
     measures the sheet was signed off at; nothing below changes them. */
  /* the legend is set four blocks to a row — four rows of four — so a block has the
     width to set its own line at the size of the names in the grid, and the legend
     reads as a square block under the grid rather than as a ragged last row */
  const KEY_COLS=4;
  const KEY_ROWS=Math.ceil(SH.keyOrder.length/KEY_COLS);
  const CONTACT_ROWS=Math.min(2,Math.max(1,rows.length));
  const rowH=76;                            /* a staff row, three fifths of 126 */
  const gridBottom=gridTop+bandH+dateH+rowH*rows.length;
  /* The one thing that was wrong: the keys did not follow the table — a band of white
     sat between the last row of the grid and the heading. The legend now follows the
     grid, and the rest of the sheet keeps the spacing it was signed off at: 22 px
     before a heading, 30 px below it to the keys, 34 px below it to the contacts. */
  const RULE=18;                            /* the gold rule under the grid */
  const GRID_GAP=RULE+4+22+19;              /* rule, 22 px of air, the heading's cap height */
  const SIG_GAP=52;                         /* 34 px more breathing room after staff contacts */
  /* The block and the pitch are never pulled apart: the air between two rows stays at
     13 px, and a list that must take more of the page takes it by growing its blocks.
     What the compact rows leave over after the legend has been brought up to the grid
     goes there — equally to the keys and to the contacts — so the page keeps the
     spacing it was signed off at and still closes on its own bottom margin. */
  /* The legend blocks and the contact blocks are three fifths of the height they
     stood at: 116 -> 70. The air between two rows comes down with them, by the same
     three fifths, so the two lists keep their proportion and their pitch. */
  const CONTACT_H=70, AIR=8;
  const PITCH=CONTACT_H+AIR;
  const KEY_H=CONTACT_H, KEY_PITCH=PITCH, CONTACT_PITCH=PITCH;
  /* ——— one size for the names, one size for the letters ———
     The letters in the grid and the staff names beside them read as one setting, so
     the sheet is a table and not a poster: the code is no larger than the name it
     belongs to. The size is the largest that still sets the longest name of the
     establishment on one line in the label column and the longest code (OFF, RBW,
     ABS) inside a day column — 24 px on a full establishment, and it grows or
     shrinks with both columns.
     The post under a name is set at the size of the key text, not at a size of its
     own: the two sit on the same sheet and a reader takes them as the same voice. */
  const longestName=rows.reduce((a,r)=>String(r.name||'').length>String(a).length?String(r.name):a,'');
  const widestCode=SH.keyOrder.map(c=>CODE[c]&&CODE[c].label).filter(Boolean)
    .reduce((a,l)=>String(l).length>String(a).length?String(l):a,'');
  const nameFit=(labelW-56)/Math.max(1,longestName.length*ADV);
  const codeFit=(colW-16)/Math.max(1,widestCode.length*0.58);
  const cellSize=Math.max(18,Math.floor(Math.min(34,nameFit,codeFit)));
  const roleSizeAll=22;                 /* the key text size, to the pixel */
  let g='';
  g+='<rect width="'+W+'" height="'+H+'" fill="#FFFFFF"/>';
  g+=letterhead(s,{width:W,pad:pad,top:18,rule1:288});

  const title=(plan.meta&&plan.meta.period)?('Working Plan — '+plan.meta.period):(plan.label||'Working Plan');
  g+=text(W/2,368,title,{size:44,weight:700,anchor:'middle',fill:'#12203C'});
  const metaBits=[];
  if(plan.meta&&plan.meta.date) metaBits.push('Date: '+plan.meta.date);
  if(plan.meta&&plan.meta.fy) metaBits.push('FY: '+plan.meta.fy);
  if(plan.meta&&plan.meta.revised) metaBits.push('Revised');
  /* A draft is never printed as if it were signed. */
  const draft=!!(plan.meta&&(plan.meta.draft||plan.meta.generated))&&!(plan.meta&&plan.meta.official);
  if(draft) metaBits.push('DRAFT — for review, not yet published');
  g+=text(W/2,412,metaBits.join('      '),{size:25,anchor:'middle',fill:draft?C.gold:'#3D4759'});
  g+=rect(pad,424,W-pad*2,2,C.goldLine);
  revisions.forEach((r,i)=>{const line='Revision '+(r.date||'date not recorded')+' · '+(r.reason||'reason not recorded')+(r.detail?' — '+r.detail:'');g+=text(pad,453+i*30,line,{size:fitSize(line,W-pad*2,23,10),fill:'#3D4759'});});

  /* header bands */
  g+=rect(pad,gridTop,labelW,bandH,C.band);
  g+=text(pad+24,gridTop+bandH/2+11,'STAFF',{size:31,weight:700,fill:'#FFFFFF',ls:'1'});
  g+=rect(pad,gridTop+bandH,labelW,dateH,'#FFFFFF');
  g+=text(pad+24,gridTop+bandH+dateH/2+10,'Names',{size:28,weight:600,fill:'#3D4759'});
  g+=rect(pad,gridTop,labelW,bandH+dateH,'none',{stroke:'#DFE4EC',sw:1});
  cols.forEach((c,i)=>{
    const x=gridX+i*colW;
    const fill=c.holiday?'#F4CED3':c.weekend?'#F6EAD0':'#FFFFFF';
    if(c.holiday) g+='<g data-holiday-date="'+esc(c.iso)+'"><title>'+esc(c.holiday)+'</title>';
    g+=rect(x,gridTop,colW,bandH,fill);
    g+=rect(x,gridTop+bandH,colW,dateH,c.holiday?'#FBE5E8':c.weekend?'#FBF1DA':'#F4F6FA');
    g+=rect(x,gridTop,colW,bandH+dateH,'none',{stroke:'#DFE4EC',sw:1});
    g+=text(x+colW/2,gridTop+bandH/2+10,SH.dowLetter(c.dow),{size:cellSize+2,weight:700,anchor:'middle',fill:c.holiday?'#8C2338':c.weekend?C.alInk:'#12203C'});
    g+=text(x+colW/2,gridTop+bandH+dateH/2+9,String(c.day),{size:cellSize,weight:700,anchor:'middle',fill:c.holiday?'#8C2338':c.weekend?C.alInk:'#12203C',mono:true});
    if(c.holiday) g+='</g>';
  });


  /* body */
  rows.forEach((r,ri)=>{
    const y=gridTop+bandH+dateH+ri*rowH;
    g+=rect(pad,y,labelW,rowH,ri%2?'#FAFBFD':'#FFFFFF');
    /* Every paper plan this department has kept names the post under the name, and
       the sheet follows the record. */
    const st_=LS.store.staffByName?LS.store.staffByName(r.name):null;
    const role=st_?String(st_.role||''):'';
    /* who answers for the weekly request for lab commodities from the main
       pharmacy — the manager, or the person acting for him while he is away */
    const req=LS.store.requisitionOfficer?LS.store.requisitionOfficer(String((plan.dates||[''])[0]).slice(0,7)):null;
    const reqLine=req&&req.name===r.name?(' · service requisition'+(req.acting?' (acting)':'')):'';
    /* The name is set WHOLE on one line, and the post sits on the line beneath it.
       Wrapping the name to two lines is what used to push the longest names into
       their own post: the label column is 560 px and every name on the establishment
       fits across it at the size below, so it is never broken. The post under it is
       a step smaller and in muted ink, so the name always reads first. */
    const roleText=(role+reqLine).replace(/^ · /,'');
    /* The post sits under the name at the size of the key text, and the pair is
       fitted to the row they have: a row of 76 px carries a name and its post, and a
       post long enough to need a third line steps down — first the post, then the
       name — until the block stands inside its row instead of printing over the row
       beneath it. */
    let nameSize=cellSize, roleSize=roleSizeAll;
    const layoutRow=()=>{
      const lines=roleText?wrapLines(roleText,labelW-56,roleSize,3):[];
      const h=Math.round(nameSize*1.12+(lines.length?6+lines.length*roleSize*1.22:0));
      return {lines,h};
    };
    let L=layoutRow();
    while(L.h>rowH-8 && roleSize>15){ roleSize-=1; L=layoutRow(); }
    while(L.h>rowH-6 && nameSize>18){ nameSize-=1; L=layoutRow(); }
    const blockTop=y+Math.max(3,Math.round((rowH-L.h)/2));
    const nameBase=blockTop+Math.round(nameSize*0.84);
    g+=nameBlock(pad+24,nameBase,labelW-56,r.name,{pref:nameSize,min:Math.min(18,nameSize)});
    L.lines.forEach((ln,li)=>{
      g+=text(pad+24,Math.round(nameBase+5+roleSize*0.98+li*roleSize*1.22),ln,
        {size:r2(roleSize),weight:500,fill:'#5B6474'});
    });
    const codes=r.codes||[];
    cols.forEach((c,i)=>{
      let code=(codes[i]||'').trim();
      let st=styleOf(code);
      // Approved leave is printed over the stored plan; the plan itself is never
      // rewritten by an approval.
      const LEAVE_CODES=['AL','SL','CL','ML','TR','W','ABS','H'];
      if(!st || LEAVE_CODES.indexOf(code)<0){
        const lv=LS.store.approvedLeaveCodeFor && LS.store.approvedLeaveCodeFor(r.name,c.iso);
        if(lv){ code=lv; st=styleOf(lv); }
      }
      const x=gridX+i*colW;
      const bg=st?st.bg:(c.holiday?'#FBE5E8':c.weekend?C.creamBand:'#FFFFFF');
      g+=rect(x,y,colW,rowH,bg);
      /* a hatched cell carries no letter at all — the diagonal rules are the code,
         and a blank cell keeps its own meaning (at home) */
      if(st && st.hatch){
        const step=Math.max(8,Math.round(colW/6));
        for(let dx=-rowH; dx<colW+rowH; dx+=step){
          const x1=Math.max(x,x+dx), y1=y+rowH-Math.max(0,-dx);
          const x2=Math.min(x+colW,x+dx+rowH), y2=y+rowH-(x2-(x+dx));
          if(x2<=x1) continue;
          g+=line(x1,y1,x2,y2,'#D5DAE3',1.4);
        }
        g+=rect(x+1.5,y+1.5,colW-3,rowH-3,'none',{stroke:'#B9C0CC',sw:1.5,dash:'7 5'});
      }
      g+=rect(x,y,colW,rowH,'none',{stroke:c.holiday?'#BB5265':C.line,sw:c.holiday?2:1});
      if(st && code && !st.hatch){
        /* The letter is set at the size of the staff names, so the grid and the names
           read as one table. It is never wider than its own day column, which the
           size above already guarantees; the guard stays for an unusually long code
           somebody adds later. */
        const cSize=Math.min(cellSize,fitSize(st.label,colW-16,cellSize,14));
        g+=text(x+colW/2,y+rowH/2+Math.round(cSize*0.35),st.label,{size:r2(cSize),weight:700,anchor:'middle',fill:st.fg});
      }
    });
    g+=rect(pad,y,labelW,rowH,'none',{stroke:C.line,sw:1});
  });

  /* month dividers */
  cols.forEach(c=>{ if(c.dividerBefore){
    const x=gridX+c.i*colW;
    g+=line(x,gridTop,x,gridBottom,'#8A6D1F',3,'10 8');
  }});

  g+=rect(pad,gridTop,labelW,gridBottom-gridTop,'none',{stroke:'#C9CFDA',sw:1});
  g+=rect(gridX,gridTop,colW*cols.length,gridBottom-gridTop,'none',{stroke:'#C9CFDA',sw:1});
  g+=rect(pad,gridBottom+18,W-pad*2,4,C.goldLine);

  /* The keys follow the grid directly. The sheet used to open with a band of
     rostering notes — who may not work nights, who rests at the weekend — which
     repeated what the rows already say and pushed the keys and the contacts down
     the page. The register a manager signs prints the roster and its keys, not a
     second telling of the rules. */
  let y=gridBottom+GRID_GAP;
  g+=text(pad,y,'Keys:',{size:26,weight:700,fill:'#12203C'});
  const keysTop=y+30;                       /* heading baseline -> the first key row */
  const keys=SH.keyOrder.map(c=>CODE[c].key);
  const keyCols=KEY_COLS, keyW=(W-pad*2)/keyCols, keyH=KEY_H;
  /* ONE size for every key — the size of the staff names in the table above. A legend
     is read against the grid it explains, so it is set in the same voice; the size only
     comes down if the longest key line would not sit inside its block at that size. */
  const keyChip=24;
  const keyText=Math.floor(Math.min(cellSize,
    Math.min.apply(null,keys.map(k=>fitSize(k,keyW-keyChip-46,cellSize,15)))));
  keys.forEach((k,i)=>{
    const col=i%keyCols, row=Math.floor(i/keyCols);
    const x=pad+col*keyW, yy=keysTop+row*KEY_PITCH;
    g+=rect(x,yy,keyW-14,keyH,'#F7F9FD',{rx:6,stroke:'#E3E8F1',sw:1});
    const code=k.split(' ')[0];
    const st=styleOf(code)||{bg:'#EEF1F7',fg:C.ink};
    /* the chip and the lettering grow with the block, so a taller key is a key that
       reads, not the same small print sitting in a bigger box. One size for every key,
       as before — only the size itself has moved up a fifth. */
    /* one size for every key: the largest that sets the longest key line inside the
       block, so the taller block shows one setting and never a row of mixed sizes */
    const chip=keyChip, keyTextSize=keyText;
    g+=rect(x+12,yy+(keyH-chip)/2,chip,chip,st.bg,{rx:4,stroke:'#DCE2EC',sw:1});
    /* one size for every key, solved once above: never a row of mixed sizes */
    g+=text(x+12+chip+12,yy+keyH/2+Math.round(keyTextSize*0.35),k,
      {size:r2(keyTextSize),fill:'#26303F'});
  });
  const keysBottom=keysTop+(KEY_ROWS-1)*KEY_PITCH+KEY_H;

  /* Public holidays replace the old hatched Before employment key. Sort by the
     calendar date, keep each date attached to its name, and wrap only between entries. */
  if(holidayLines.length){
    const holidayHeadY=keysBottom+42;
    g+=text(pad,holidayHeadY,'Public holidays:',{size:26,weight:700,fill:'#12203C'});
    const holidayFirstY=holidayHeadY+32, holidayLineH=28;
    holidayLines.forEach((entryLine,i)=>g+=text(pad+16,holidayFirstY+i*holidayLineH,entryLine,
      {size:fitSize(entryLine,W-pad*2-32,HOLIDAY_SIZE,18),fill:'#8C2338'}));
    y=holidayFirstY+(holidayLines.length-1)*holidayLineH+46;
  } else y=keysBottom+42;
  /* staff contacts */
  g+=text(pad,y,'Staff contacts:',{size:26,weight:700,fill:'#12203C'});
  const contactTop=y+34;
  /* contact cards: name + number, two columns, gold left bar — measured off the
     printed register (66 px tall, 76 px pitch, 12 px inside padding) */
  /* card height fills the run down to the signature block (max 92 px) so the page
     never opens a white gap between contacts and signatures */
  /* Cards are spread down to the signature block, as on the printed register:
     pitch fills the run, the card itself stays compact and legible. */
  /* The signature block follows the last row of contacts rather than sitting at the
     foot of the page: the sheet closes on the thing it signs instead of on a band of
     white paper, and the block is never further from the list than it needs to be. */
  /* the contacts must stop above the signature rule, whatever the key block above
     them costs — so the number of columns follows the space that is actually left,
     and a card never shrinks below the size a phone number stays readable at */
  /* ——— contacts: two rows ———
     Two rows, however many names there are: four blocks to a row on an establishment
     of eight, and the row count never grows. A block keeps its name hard left and its
     number hard right, so a row of four blocks still reads as four columns of numbers
     standing on one line each, not as a ragged line of text. The block is made tall
     enough to fill the space between the keys and the signature rule, because white
     paper between a list and the signatures is paper wasted. */
  const contactRows=CONTACT_ROWS;
  const contactCols=Math.max(1,Math.ceil(rows.length/contactRows));
  /* the block takes the run down to the signature rule: the rows are spread evenly
     over what is left, so a compact card never leaves a white band under the list */
  const contactPitch=CONTACT_PITCH;
  const contactH=CONTACT_H;
  const contactStart=contactTop;
  /* One size for every contact name and one for every number — a register sets a
     column at one size, and a row of four blocks whose names are four sizes reads as
     an accident. The name size is the largest that sets the longest name of the
     establishment beside its number in the narrowest block, and the number gives way
     first if a block is tight. */
  const phoneOf=r=>U.fmtPhone((LS.store.staffByName(r.name)||{}).phone);
  const colWid=(W-pad*2)/contactCols;
  /* the block, less the air between two columns and one inset at each edge: the run
     the name and the number are solved inside */
  const cardW=colWid-6;
  const cardInset=8;
  const runW=cardW-cardInset*2;
  const numWidest=rows.reduce((a,r)=>Math.max(a,textW(phoneOf(r)||'—',1)),0);
  const nameLongest=rows.reduce((a,r)=>Math.max(a,String(r.name||'').length),1);
  /* The number never goes below 24 px — it is what the contact list is for — and the
     name takes what the rest of the run gives it. The two are solved together for the
     longest name of the establishment, so every block is set at the same pair of
     sizes and no block is left tight. */
  const numLen=rows.reduce((a,r)=>Math.max(a,String(phoneOf(r)||'—').length),1);
  /* Name and number are set at ONE size: a short name would otherwise float beside a
     number set larger than itself, and a column of them reads as uneven typesetting.
     The size is the largest at which the longest name of the establishment still sits
     beside the longest number inside a block. */
  /* Solved at the size the names in the grid are set at, and only given up if the pair
     genuinely cannot sit in one block. The advance used here is the one the row itself
     measures with; the block shrinks the name again if a single long one still runs. */
  const pairSize=()=>{
    let s0=Math.min(38,contactH*0.62,cellSize);
    while(s0>16){
      const gap=Math.max(18,Math.round(s0*0.8));
      if((nameLongest+numLen)*s0*0.62+gap<=runW) return s0;
      s0-=0.5;
    }
    return 16;
  };
  /* The same size as the names in the grid above: a contact list is read against the
     plan, so it is set in the plan's own voice — never larger, never a separate scale. */
  const contactNameSize=Math.max(16,Math.min(cellSize,Math.round(pairSize()*10)/10));
  const contactPhoneSize=contactNameSize;
  /* one inset for both edges, so the numbers of every column sit on the same
     vertical lines, right through the block — set above, where the run is solved */
  rows.forEach((r,i)=>{
    const col=i%contactCols, row=Math.floor(i/contactCols);
    const x=pad+col*colWid, yy=contactStart+row*contactPitch+(contactPitch-contactH)/2;
    const st=LS.store.staffByName(r.name)||{};
    const cardX=x+4, cardW=colWid-10;              /* the gold bar is 4 px, then the block */
    g+=rect(x,yy,4,contactH,C.goldLine);
    g+=rect(cardX,yy,cardW,contactH,'#F7F9FD',{stroke:'#E3E8F1',sw:1});
    /* the text run stops an inset short of the block's right edge: the name starts
       at the left inset, the number ends at the right one */
    const textX=cardX+cardInset, textW_=cardW-cardInset*2;
    g+=nameAndPhone(textX,yy+contactH/2+Math.round(contactNameSize*0.36),textW_,r.name,U.fmtPhone(st.phone),
      {pref:contactNameSize,min:contactNameSize,numPref:contactPhoneSize,phoneRight:true});
  });
  const contactEnd=contactStart+(contactRows-1)*contactPitch+CONTACT_H;
  y=contactEnd;

  /* signatures — set just under the contacts they follow */
  const sigTop=contactEnd+SIG_GAP;
  g+=rect(pad,sigTop,W-pad*2,2,'#EDE3C7');
  const sigs=[
    ['Prepared by:',s.prepared||'',s.preparedRole||'Laboratory Manager'],
    ['Verified by:',s.verified||'',s.verifiedRole||'Clinical Director'],
    ['Approved by:',s.approved||'',s.approvedRole||'Human Resources Officer']
  ];
  /* The sign-off is intentionally set larger than the contacts: it is the part
     that makes this a document, not a footnote. Each line is fitted to its column
     so a long name or post cannot run into the next signatory. */
  const sigW=(W-pad*2)/3-40;
  const sigSize=Math.max(32,contactNameSize);
  sigs.forEach(([label,name,role],i)=>{
    const x=pad+i*((W-pad*2)/3);
    /* Signatories are deliberately larger than the roster/contact text; a long
       label or name can yield slightly, but nothing drops below a readable 26 px. */
    const labelSize=fitSize(label,sigW,sigSize,26);
    const nameSize=fitSize(name,sigW,sigSize,26);
    const roleSize=fitSize(role,sigW,sigSize,26);
    /* at the contacts' size the three lines need the leading to go with it: a
       34 px name sits on 39, and the role under it on 36 more */
    const lead=Math.round(sigSize*1.14), roleLead=Math.round(sigSize*1.12);
    const base=sigTop+28;
    g+=text(x,base,label,{size:r2(labelSize),weight:600,fill:'#12203C'});
    g+=text(x,base+lead,name,{size:r2(nameSize),weight:700,fill:'#12203C'});
    g+=text(x,base+lead+roleLead,role,{size:r2(roleSize),fill:'#5B6474'});
  });

  return svgDoc(W,H,g);
};

/* ——— Weekly unit roster sheet ————————————————————— */
/* ——— Monthly HMIS report ————————————————————————————————
   The district's own form, drawn as the district receives it: the letterhead, the
   identification and approval blocks, then section IX — examinations, positives,
   negatives, the age split and the total — and section VIII, the blood supply.

   The sheet is paginated from the data, never from a fixed list: the rows are the
   report's own lines, so an examination added to the menu next month lands on the
   sheet by itself, and the pages grow with them. Each section carries its own
   column captions, because the form counts different sections differently — the
   stool species are split 0–4 / 5–15 / 16+, the blood bank is one figure a row. */
const REP={ W:2480, H:3508 };
function repTheme(){
  return {navy:'#12203C', band:'#101E3C', gold:'#B8860B', goldLine:'#C9A84C', rule:'#C9CFDA',
    ink:'#1B2433', muted:'#5B6474', faint:'#8A93A3', zebra:'#F7F9FC', cream:'#FBF6E8'};
}
const REP_MODES={
  pn:{cols:['pos','neg'],heads:['Positives','Negatives']},
  pn2:{cols:['pos','neg','a0','a1'],heads:['Positives','Negatives','< 5 yrs','5 yrs +']},
  posage3:{cols:['pos','a0','a1','a2'],heads:['Positives','0–4 yrs','5–15 yrs','16+ yrs']},
  quant:{cols:['total'],heads:['Total']}
};
function repSpecFor(sec){
  const row=((sec&&sec.rows)||[]).find(r=>r.line&&r.line.mode!=='band'&&r.line.mode!=='quant');
  return REP_MODES[row?row.line.mode:'pn2']||REP_MODES.pn2;
}
/* column geometry, fixed across the whole sheet so every section lines up */
function repGeom(W,x){
  const cell=W*0.095, total=W*0.105, exam=W-5*cell-total;
  const cells=[0,1,2,3,4].map(i=>({x:x+exam+i*cell,w:cell}));
  return {exam,total:{x:x+exam+5*cell,w:total},cells};
}
const REP_ROW=46, REP_BAND=40, REP_CAP=34, REP_HEAD=52;
function reportPages(rep){
  const H=REP.H, PAD=118, TW=REP.W-PAD*2, GAP=32, CW=(TW-GAP)/2, FOOT=190;
  const FIRST_TOP=912, NEXT_TOP=232, cap=H-FOOT, pages=[];
  let page;
  function open(){page={idx:pages.length,pages:pages.length+1,blocks:[],used:pages.length?NEXT_TOP:FIRST_TOP,cap,top:pages.length?NEXT_TOP:FIRST_TOP};pages.push(page);}
  open();
  (rep.sections||[]).forEach(sec=>{
    const spec=repSpecFor(sec), rows=sec.rows||[];let at=0, first=true;
    do{
      if(cap-page.used<REP_BAND+REP_CAP+REP_ROW*2) open();
      const remaining=rows.length-at;
      const slots=Math.floor((cap-page.used-REP_BAND-REP_CAP-REP_ROW)/REP_ROW);
      if(slots<1){open();continue;}
      const count=Math.min(remaining,slots*2), left=Math.ceil(count/2), height=Math.max(1,left)*REP_ROW;
      const top=page.used;
      page.blocks.push({kind:'sec',sec,spec,y:top,x:PAD,w:TW,continued:!first});
      for(let col=0;col<2;col++){
        const x=PAD+col*(CW+GAP);
        page.blocks.push({kind:'cap',spec,y:top+REP_BAND,x,w:CW});
        const start=col?left:0, end=col?count:left;
        for(let i=start;i<end;i++){
          const row=rows[at+i];page.blocks.push({kind:row.line.mode==='band'?'rub':'row',h:REP_ROW,row,spec,zebra:i%2===1,y:top+REP_BAND+REP_CAP+(i-start)*REP_ROW,x,w:CW});
        }
      }
      page.used=top+REP_BAND+REP_CAP+height;at+=count;first=false;
      if(at>=rows.length){page.blocks.push({kind:'sum',h:REP_ROW,sec,spec,y:page.used,x:PAD,w:TW});page.used+=REP_ROW;}
    }while(at<rows.length);
  });
  if(page.used+760>cap) open();
  page.tail=true;return pages;
}
SH.reportSVG=function(rep,pageObj,pages,opts){
  opts=opts||{};
  const T=repTheme();
  const W=REP.W, H=REP.H, PAD=118, TX=PAD, TW=W-PAD*2;
  const s=LS.store.settings();
  const g=[];
  const total=pages.length;
  if(pageObj.idx===0){
    g.push(letterhead(s,{width:W,pad:PAD,top:52,rule1:296}));
  } else {
    g.push(text(PAD,116,(s.hospital||'Ruli District Hospital').toUpperCase(),{size:32,weight:700,fill:T.navy,family:FONT.serif,ls:'1'}));
    g.push(text(PAD,152,'Laboratory Department · District Hospital Monthly HMIS Report',{size:23,fill:T.muted}));
    g.push(text(W-PAD,152,'Section IX · laboratory',{size:21,anchor:'end',fill:T.faint}));
    g.push(rect(PAD,176,TW,3,T.goldLine));
  }
  let y;
  if(pageObj.idx===0){
    y=344;
    g.push(text(W/2,y+34,'District Hospital Monthly HMIS Report',{size:50,weight:700,anchor:'middle',fill:T.navy,family:FONT.serif}));
    g.push(text(W/2,y+78,'Rapport Mensuel SIS de l\u2019H\u00f4pital de district',{size:29,anchor:'middle',fill:T.muted,family:FONT.serif}));
    g.push(text(W/2,y+124,((rep.meta&&rep.meta.monthName)||'')+' '+((rep.meta&&rep.meta.year)||''),{size:25,anchor:'middle',fill:T.gold,ls:'3'}));
    y+=160;
    y=repIdentBlock(g,y,PAD,TW,T,rep);
    y=repApproveBlock(g,y,PAD,TW,T,rep);
    y=pageObj.top;                                  /* the table starts where the form says */
  } else {
    y=pageObj.top;
  }
  /* the examinations */
  pageObj.blocks.forEach(b=>{
    y=b.y;
    const TX=b.x, TW=b.w, geom=repGeom(TW,TX);
    const spec=b.spec||REP_MODES.pn2;
    if(b.kind==='sec'){
      g.push(rect(TX,y,TW,REP_BAND-6,T.band));
      g.push(text(TX+16,y+27,(b.sec.no?b.sec.no+'. ':'')+b.sec.title+(b.continued?' (continued)':''),{size:24,weight:600,fill:'#FFFFFF'}));
      if(b.sec.key==='stool') g.push(text(TX+TW-16,y+27,U.fmtNum(b.sec.total)+' samples analysed',{size:19,anchor:'end',fill:'#EADDB2'}));
      else g.push(text(TX+TW-16,y+27,U.fmtNum(b.sec.total)+(b.sec.total===1?' test':' tests'),{size:19,anchor:'end',fill:'#EADDB2'}));
      y+=REP_BAND;
      return;
    }
    if(b.kind==='cap'){
      g.push(rect(TX,y,TW,REP_CAP,'#F3F5F9'));
      g.push(text(TX+16,y+23,'Exams',{size:19,weight:600,fill:T.muted}));
      spec.heads.forEach((h,i)=>g.push(text(geom.cells[i].x+geom.cells[i].w/2,y+23,h,{size:18,weight:600,anchor:'middle',fill:T.muted})));
      g.push(text(geom.total.x+geom.total.w/2,y+23,'Total',{size:18,weight:600,anchor:'middle',fill:T.muted}));
      y+=REP_CAP;
      return;
    }
    if(b.kind==='rub'){
      g.push(rect(TX,y,TW,b.h,T.cream));
      g.push(text(TX+44,y+27,b.row.line.label,{size:22,weight:600,fill:T.navy}));
      y+=b.h;
      return;
    }
    if(b.kind==='sum'){
      g.push(line(TX,y,TX+TW,y,T.rule,1.4));
      g.push(text(TX+16,y+29,'Section total',{size:21,weight:600,fill:T.navy}));
      const counted=(b.sec.rows||[]).filter(r=>r.line&&r.line.mode!=='band'&&!r.line.breakdown);
      spec.cols.forEach((c,i)=>{
        const filled=counted.some(r=>r.present&&r.present[c]);
        g.push(text(geom.cells[i].x+geom.cells[i].w/2,y+29,filled?U.fmtNum(U.sum(counted,r=>r[c]||0)):'',
          {size:21,weight:600,anchor:'middle',fill:T.navy,mono:true}));
      });
      g.push(text(geom.total.x+geom.total.w/2,y+29,U.fmtNum(b.sec.total),{size:22,weight:700,anchor:'middle',fill:T.navy,mono:true}));
      y+=b.h;
      g.push(line(TX,y,TX+TW,y,T.rule,1));
      return;
    }
    const r=b.row, L=r.line;
    if(b.zebra) g.push(rect(TX,y,TW,b.h,T.zebra));
    const indent=L.indent?26*L.indent:0;
    if(L.no) g.push(text(TX+16,y+28,L.no,{size:18,fill:T.faint,mono:true}));
    const labelWidth=geom.exam-16-Math.max(indent,46)-12;
    g.push(text(TX+16+Math.max(indent,46),y+28,L.label,{size:19,fill:L.breakdown?T.muted:T.ink,textLength:L.label.length*11>labelWidth?labelWidth:0}));
    /* A cell nobody filled is left empty, exactly as on the paper form; a 0 that was
       written down is printed as a 0. The district's sheet makes the same distinction. */
    spec.cols.forEach((c,i)=>{
      const has=!!(r.present&&r.present[c]);
      g.push(text(geom.cells[i].x+geom.cells[i].w-14,y+28,has?U.fmtNum(r[c]||0):'',
        {size:21,anchor:'end',fill:T.ink,mono:true}));
    });
    g.push(text(geom.total.x+geom.total.w-14,y+28,r.any?U.fmtNum(r.total):'',
      {size:22,weight:r.any?600:400,anchor:'end',fill:T.navy,mono:true}));
    y+=b.h;
    g.push(line(TX,y,TX+TW,y,T.rule,0.7));
  });
  if(pageObj.tail){
    y+=20;
    y=repTotalsBlock(g,y,TX,TW,T,rep);
    y=repBloodBlock(g,y,TX,TW,T,rep);
    y=repSignBlock(g,y,TX,TW,T,rep);
  }
  const footY=H-64;
  g.push(line(PAD,footY-20,W-PAD,footY-20,T.rule,0.8));
  g.push(text(PAD,footY,(LS.store.settings().hospital||'Ruli District Hospital')+' · Laboratory Department · monthly HMIS return · '+((rep.meta&&rep.meta.monthName)||'')+' '+((rep.meta&&rep.meta.year)||''),{size:17,fill:T.faint}));
  g.push(text(W-PAD,footY,'Page '+pageObj.pages+' of '+total,{size:17,anchor:'end',fill:T.faint,mono:true}));
  return svgDoc(W,H,g.join(''));
};
function reportPopulationText(rep){
  const stored=rep&&rep.population;
  if(stored&&Object.hasOwn(stored,'value'))return stored.value==null?'No population on file':U.fmtNum(stored.value);
  const legacy=rep&&rep.meta&&rep.meta.catchment;
  return legacy==null?'No population on file':U.fmtNum(legacy);
}
function repIdentBlock(g,y,x,W,T,rep){
  const m=rep.meta||{};
  const half=(W-24)/2;
  const rows=[['Service name',m.service||'Laboratory'],['Catchment population',reportPopulationText(rep)],
    ['District',m.district||'Gakenke'],['Sector',m.sector||'Ruli'],
    ['Financial year',m.year||''],['Month',m.monthName||''],
    ['Name of in-charge',m.charge||''],['Qualification',m.qualification||'']];
  g.push(rect(x,y,W,42,T.band));
  g.push(text(x+16,y+28,'II.  Identification and important communications',{size:24,weight:600,fill:'#FFFFFF'}));
  g.push(text(x+W-16,y+28,'Identifcation et remarques importantes',{size:19,anchor:'end',fill:'#EADDB2'}));
  y+=42;
  const H2=44;
  rows.forEach((row,i)=>{
    const cx=x+(i%2?half+24:0), cy=y+Math.floor(i/2)*H2;
    g.push(rect(cx,cy,half,H2,'#FFFFFF',{stroke:T.rule,sw:1}));
    g.push(text(cx+14,cy+28,row[0],{size:20,fill:T.muted}));
    g.push(text(cx+half-14,cy+28,row[1],{size:21,weight:600,anchor:'end',fill:T.ink,mono:true}));
  });
  return y+42+Math.ceil(rows.length/2)*H2+14;
}
function repApproveBlock(g,y,x,W,T,rep){
  const m=rep.meta||{};
  const w=W/4;
  g.push(rect(x,y,W,36,'#F3F5F9',{stroke:T.rule}));
  g.push(text(x+14,y+25,'Processing · approval and transmission',{size:19,weight:600,fill:T.navy}));
  y+=36;
  const items=[['Prepared by','Kelvin SAMAHANI','Laboratory Manager'],
    ['Date sent',m.sentDate?U.fmtDate(m.sentDate):'',''],
    ['Received by / date','',''],
    ['Signature','','']];
  items.forEach((it,i)=>{
    const cx=x+i*w;
    g.push(rect(cx,y,w,70,'#FFFFFF',{stroke:T.rule,sw:1}));
    g.push(text(cx+12,y+24,it[0],{size:17,fill:T.muted}));
    if(it[1]) g.push(text(cx+12,y+50,it[1],{size:20,weight:600,fill:T.ink}));
    if(it[2]) g.push(text(cx+12,y+65,it[2],{size:16,fill:T.faint}));
  });
  return y+36+70+16;
}
function repTotalsBlock(g,y,x,W,T,rep){
  const t=rep.totals||{};
  g.push(rect(x,y,W,48,T.band));
  g.push(text(x+16,y+32,'IX.  Totals',{size:24,weight:600,fill:'#FFFFFF'}));
  y+=48;
  const cells=[['Tests conducted in the laboratory',U.fmtNum(t.tests||0)],
    ['Positives',U.fmtNum(t.qualPositives||0)],
    ['Negatives',U.fmtNum(t.negatives||0)],
    ['Outbreak & surveillance',U.fmtNum(t.outbreakTests||0)]];
  const w=W/4;
  cells.forEach((c,i)=>{
    g.push(rect(x+i*w,y,w,72,i%2?'#FAFBFC':'#FFFFFF',{stroke:T.rule,sw:1}));
    g.push(text(x+i*w+14,y+26,c[0],{size:18,fill:T.muted}));
    g.push(text(x+i*w+14,y+58,c[1],{size:29,weight:700,fill:T.navy,mono:true}));
  });
  return y+72+24;
}
function repBloodBlock(g,y,x,W,T,rep){
  const groups=(LS.store.REPORT_GROUPS||[]);
  const fields=(LS.store.REPORT_BLOOD_FIELDS||[]);
  const bt=rep.bloodTotals||{},bloodMetrics=rep.bloodMetrics||{};
  const metric=field=>bloodMetrics[field]||{value:bt[field]==null?null:bt[field],known:0,complete:false};
  g.push(rect(x,y,W,46,T.band));
  g.push(text(x+16,y+31,'VIII.  Blood supply',{size:24,weight:600,fill:'#FFFFFF'}));
  g.push(text(x+W-16,y+31,'packs, by group type',{size:19,anchor:'end',fill:'#EADDB2'}));
  y+=46;
  const groupW=140, endW=180, colW=(W-groupW-endW)/fields.length;
  g.push(rect(x,y,W,40,'#F3F5F9',{stroke:T.rule}));
  g.push(text(x+14,y+26,'Group type',{size:18,weight:600,fill:T.muted}));
  fields.forEach((f,i)=>g.push(text(x+groupW+i*colW+colW/2,y+26,f[1].split(' / ')[0].split(' (')[0],{size:17,weight:600,anchor:'middle',fill:T.muted})));
  g.push(text(x+W-endW/2,y+26,'Present at the end',{size:17,weight:600,anchor:'middle',fill:T.muted}));
  y+=40;
  /* the same rule as the examinations: a group the return carries is printed, blank
     cells stay blank, and a 0 that was written down is printed as 0 */
  const rawBlood=((LS.store.reportMonth&&LS.store.reportMonth(rep.key))||{}).blood||{};
  groups.forEach((gr,i)=>{
    const row=(rep.blood||{})[gr]||{};
    const raw=rawBlood[gr]||{};
    if(i%2) g.push(rect(x,y,W,38,T.zebra));
    g.push(rect(x,y,groupW,38,'#FFFFFF',{stroke:T.rule,sw:0.8}));
    g.push(text(x+16,y+26,gr,{size:21,weight:700,fill:T.navy,mono:true}));
    fields.forEach((f,j)=>{ if(raw[f[0]]!=null&&raw[f[0]]!==''&&row[f[0]]!=null)
      g.push(text(x+groupW+j*colW+colW/2,y+26,U.fmtNum(row[f[0]]),
        {size:20,anchor:'middle',fill:T.ink,mono:true})); });
    if(row.end!=null)
      g.push(text(x+W-endW/2,y+26,U.fmtNum(row.end)+(row.shortfall?'†':''),{size:21,weight:600,anchor:'middle',fill:T.navy,mono:true}));
    y+=38;
    g.push(line(x,y,x+W,y,T.rule,0.6));
  });
  g.push(rect(x,y,W,6,T.goldLine));
  y+=6;
  g.push(rect(x,y,W,40,'#F3F5F9',{stroke:T.rule}));
  g.push(text(x+16,y+26,'Recorded subtotal',{size:20,weight:700,fill:T.navy}));
  const subtotal=(field,cx,width)=>{
    const item=metric(field),value=item.value===null?'':U.fmtNum(item.value);
    g.push(text(cx+width/2,y+20,value,{size:19,weight:700,anchor:'middle',fill:T.navy,mono:true}));
    g.push(text(cx+width/2,y+35,(item.known||0)+'/'+groups.length+' groups',{size:11,anchor:'middle',fill:T.muted,mono:true}));
  };
  fields.forEach((f,j)=>subtotal(f[0],x+groupW+j*colW,colW));
  subtotal('end',x+W-endW,endW);
  g.push(text(x+14,y+59,'Blank groups remain missing. Subtotals include recorded groups only; closing is calculated only where every balance input is present.',
    {size:12,fill:T.muted}));
  return y+40+30;
}
function repSignBlock(g,y,x,W,T,rep){
  const items=[['Prepared by','Kelvin SAMAHANI','Laboratory Manager'],
    ['Validated by','Francois Xavier NTAMUGABUMWE','Data Manager']];
  const w=(W-24)/2;
  items.forEach((it,i)=>{
    const cx=x+i*(w+24);
    g.push(line(cx,y+56,cx+w,y+56,T.rule,1));
    g.push(text(cx,y+82,it[0],{size:17,fill:T.muted}));
    g.push(text(cx,y+110,it[1],{size:20,weight:600,fill:T.navy}));
    g.push(text(cx,y+134,it[2],{size:16,fill:T.faint}));
  });
  if(rep.notes) g.push(text(x,y+176,String(rep.notes).slice(0,160),{size:17,fill:T.muted}));
  return y+190;
}
SH.reportSheets=function(rep){
  const pages=reportPages(rep);
  return pages.map(p=>SH.reportSVG(rep,p,pages,{}));
};
/* Excel: the same rows, so the figures can be worked on and sent on. */
SH.reportXLSX=function(rep){
  const s=LS.store.settings();
  const rows=[];
  const push=(cells,h)=>rows.push(h?{cells,h}:{cells:cells||[]});
  push([{c:0,v:'MINISTRY OF HEALTH',s:13}]);
  push([{c:0,v:s.hospital||'Ruli District Hospital',s:1}],26);
  push([{c:0,v:(s.dept||'Laboratory Department')+' · District Hospital Monthly HMIS Report',s:13}]);
  push([]);
  const m=rep.meta||{};
  push([{c:0,v:'Identification',s:2},{c:1,v:'',s:2},{c:2,v:'Value',s:2}]);
  [['Service name',m.service||'Laboratory'],['Catchment population',reportPopulationText(rep)],
   ['District',m.district||'Gakenke'],['Sector',m.sector||'Ruli'],['Financial year',m.year||''],
   ['Month',m.monthName||''],['Name of in-charge',m.charge||''],['Qualification',m.qualification||''],
   ['Date sent',m.sentDate||'']].forEach(r=>push([{c:0,v:r[0],s:3},{c:2,v:r[1],s:4}]));
  push([]);
  (rep.sections||[]).forEach(sec=>{
    const spec=repSpecFor(sec);
    push([{c:0,v:(sec.no?sec.no+'. ':'')+(sec.title||''),s:2}],22);
    const head=[{c:0,v:'Exams',s:2}];
    spec.heads.forEach((h,i)=>head.push({c:i+1,v:h,s:2}));
    head.push({c:spec.heads.length+1,v:'Total',s:2});
    push(head);
    sec.rows.forEach(r=>{
      if(r.line.mode==='band'){ push([{c:0,v:r.line.label,s:5}]); return; }
      const cells=[{c:0,v:(r.line.no?r.line.no+' ':'')+r.line.label,s:r.line.breakdown?7:3}];
      spec.cols.forEach((c,i)=>{ if(r.present&&r.present[c]) cells.push({c:i+1,v:r[c]||0,s:4}); });
      if(r.any) cells.push({c:spec.cols.length+1,v:r.total,s:6});
      push(cells);
    });
    const counted=sec.rows.filter(r=>r.line&&r.line.mode!=='band'&&!r.line.breakdown);
    const sc=[{c:0,v:'Section total',s:2}];
    spec.cols.forEach((c,i)=>{ if(counted.some(r=>r.present&&r.present[c])) sc.push({c:i+1,v:U.sum(counted,r=>r[c]||0),s:6}); });
    sc.push({c:spec.cols.length+1,v:sec.total||0,s:6});
    push(sc);
    push([]);
  });
  const t=rep.totals||{};
  push([{c:0,v:'Totals',s:2}],22);
  [['Tests conducted in the laboratory',t.tests||0],['Positives',t.qualPositives||0],
   ['Negatives',t.negatives||0],['Outbreak & surveillance',t.outbreakTests||0]]
    .forEach(r=>push([{c:0,v:r[0],s:3},{c:1,v:r[1],s:6}]));
  push([]);
  push([{c:0,v:'VIII. Blood supply',s:2}],22);
  const fields=LS.store.REPORT_BLOOD_FIELDS||[];
  const head=[{c:0,v:'Group type',s:2}];
  fields.forEach((f,i)=>head.push({c:i+1,v:f[1],s:2}));
  head.push({c:fields.length+1,v:'Present at the end',s:2});
  push(head);
  const bloodRaw=(LS.store.reportMonth&&LS.store.reportMonth(rep.key)||{}).blood||{};
  (LS.store.REPORT_GROUPS||[]).forEach(g=>{
    const row=(rep.blood||{})[g]||{};
    const raw=bloodRaw[g]||{};
    const cells=[{c:0,v:g,s:3}];
    fields.forEach((f,i)=>{ if(raw[f[0]]!=null&&raw[f[0]]!==''&&row[f[0]]!=null) cells.push({c:i+1,v:row[f[0]],s:4}); });
    if(row.end!=null) cells.push({c:fields.length+1,v:row.end,s:6});
    push(cells);
  });
  const bloodMetrics=rep.bloodMetrics||{};
  const sc=[{c:0,v:'Recorded subtotal',s:2}];
  fields.forEach((f,i)=>{const item=bloodMetrics[f[0]];if(item&&item.value!==null)sc.push({c:i+1,v:item.value,s:6});});
  if(bloodMetrics.end&&bloodMetrics.end.value!==null)sc.push({c:fields.length+1,v:bloodMetrics.end.value,s:6});
  push(sc);
  const coverage=[{c:0,v:'Groups represented / 8',s:3}];
  fields.forEach((f,i)=>{const item=bloodMetrics[f[0]];coverage.push({c:i+1,v:(item&&item.known||0)+'/8',s:4});});
  coverage.push({c:fields.length+1,v:(bloodMetrics.end&&bloodMetrics.end.known||0)+'/8',s:4});
  push(coverage);
  push([{c:0,v:'Blank groups remain missing. Subtotals include recorded groups only; closing is calculated only where every balance input is present.',s:3}]);
  push([]);
  push([{c:0,v:'Prepared by',s:3},{c:1,v:'Kelvin SAMAHANI',s:4},{c:2,v:'Laboratory Manager',s:4}]);
  push([{c:0,v:'Validated by',s:3},{c:1,v:'Francois Xavier NTAMUGABUMWE',s:4},{c:2,v:'Data Manager',s:4}]);
  const ncols=Math.max.apply(null,rows.map(r=>(r.cells||[]).length).concat([7]));
  return workbookFile('Monthly HMIS report',
    sheetXML(rows,{cols:Array.from({length:ncols},(_,i)=>i?17:52)}),STYLES);
};
/* Print and PDF, page by page, at the paper's own size. */
SH.reportPrint=function(svgs,title){
  const css='@page{size:A4 portrait;margin:4mm}html,body{margin:0;padding:0;background:#fff}'
   +'svg{display:block;width:202mm;height:auto;margin:0 auto;page-break-after:always}svg:last-child{page-break-after:auto}';
  U.print('<!DOCTYPE html><html><head><meta charset="utf-8"><title>'+esc(title)+'</title><style>'+css+'</style></head><body>'+svgs.join('')+'</body></html>');
};
/* A multi-page PDF: one raster per page, in the order the return prints. */
SH.toPDFPages=async function(svgs,opts){
  opts=opts||{};
  const portrait=opts.portrait!==false;
  const pageW=portrait?595:842, pageH=portrait?842:595;
  const margin=opts.margin==null?14:opts.margin;
  const availW=pageW-margin*2, availH=pageH-margin*2;
  const images=[];
  for(let i=0;i<svgs.length;i++){
    const cv=await SH.svgToCanvas(svgs[i],opts.scale||2);
    images.push({cv,jpeg:cv.toDataURL('image/jpeg',0.95).split(',')[1]});
  }
  const chunks=[]; const offsets=[]; let length=0;
  const enc=str=>{ const a=new Uint8Array(str.length); for(let k=0;k<str.length;k++) a[k]=str.charCodeAt(k)&0xff; return a; };
  const pushStr=str=>{ chunks.push(enc(str)); length+=str.length; };
  const obj=str=>{ offsets.push(length); pushStr(str); };
  const n=images.length;
  const kids=[]; for(let i=0;i<n;i++) kids.push((3+i*3)+' 0 R');
  pushStr('%PDF-1.4\n');
  obj('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n');
  obj('2 0 obj<</Type/Pages/Kids['+kids.join(' ')+']/Count '+n+'>>endobj\n');
  images.forEach((img,i)=>{
    const cv=img.cv;
    const ratio=Math.min(availW/cv.width, availH/cv.height);
    const w=cv.width*ratio, h=cv.height*ratio;
    const x=(pageW-w)/2, y=(pageH-h)/2;
    const content='q '+w.toFixed(2)+' 0 0 '+h.toFixed(2)+' '+x.toFixed(2)+' '+y.toFixed(2)+' cm /Im0 Do Q';
    const pageNo=3+i*3, contNo=pageNo+1, imgNo=pageNo+2;
    obj(pageNo+' 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 '+pageW+' '+pageH+']/Resources<</XObject<</Im0 '+imgNo+' 0 R>>/ProcSet[/PDF/ImageC]>>/Contents '+contNo+' 0 R>>endobj\n');
    obj(contNo+' 0 obj<</Length '+content.length+'>>stream\n'+content+'\nendstream endobj\n');
    const raw=atob(img.jpeg); const bytes=new Uint8Array(raw.length);
    for(let k=0;k<raw.length;k++) bytes[k]=raw.charCodeAt(k);
    obj(imgNo+' 0 obj<</Type/XObject/Subtype/Image/Width '+cv.width+'/Height '+cv.height+'/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length '+bytes.length+'>>stream\n');
    chunks.push(bytes); length+=bytes.length;
    pushStr('\nendstream endobj\n');
  });
  const xrefPos=length;
  let xref='xref\n0 '+(3+3*n)+'\n0000000000 65535 f \n';
  offsets.forEach(o=>{ xref+=String(o).padStart(10,'0')+' 00000 n \n'; });
  pushStr(xref+'trailer<</Size '+(3+3*n)+'/Root 1 0 R>>\nstartxref\n'+xrefPos+'\n%%EOF');
  return new Blob(chunks,{type:'application/pdf'});
};
/* The export dialogue for the monthly return. */
SH.offerReport=function(rep,opts){
  opts=opts||{};
  const svgs=SH.reportSheets(rep);
  const base='monthly-hmis-report-'+(rep.key||'');
  const UI2=LS.ui;
  const items=[['pdf','PDF · A4 portrait · '+svgs.length+' page'+(svgs.length===1?'':'s'),'the return exactly as the district receives it','file-text'],
    ['print','Print / Save as PDF','the same pages, straight to the printer','printer'],
    ['png','PNG · one file per page','an image per page, for email or WhatsApp','image'],
    ['xlsx','Excel · .xlsx','the same rows, editable','table-2']];
  UI2.modal({title:'Export the return',sub:'Laid out like the paper HMIS sheet, in the same house style as the working plan and the roster.',width:'min(620px,100%)',
    body:'<div class="rep-exp"><div class="hint">Preview all '+svgs.length+' page'+(svgs.length===1?'':'s')+' below. PDF includes every page; PNG downloads one image per page.</div>'
      +'<div class="rep-exp-preview" style="max-height:60vh;overflow:auto" aria-label="Full report preview">'
      +svgs.map((svg,i)=>'<div style="margin:12px 0"><div class="small strong">Page '+(i+1)+' of '+svgs.length+'</div>'+svg.replace(/width="\d+" height="\d+"/,'width="100%" height="auto" style="display:block;border-radius:6px"')+'</div>').join('')+'</div>'
      +'<div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">'+items.map(([k,t,s2,ic])=>
        '<button class="choice" data-fmt="'+k+'"><span class="kpi-ic" style="width:30px;height:30px">'+UI2.ic(ic,15)+'</span>'
        +'<span class="grow" style="text-align:left;margin-left:10px"><span class="ct">'+t+'</span><span class="cs" style="display:block">'+s2+'</span></span>'
        +UI2.ic('arrow-right',14)+'</button>').join('')+'</div>'
      +'<div class="hint" style="margin-top:10px">Everything is drawn on this device — nothing leaves the laboratory network.</div></div>',
    foot:'<button class="btn" data-close>Close</button>',
    onMount:(el,close)=>{
      el.querySelectorAll('[data-fmt]').forEach(b=>b.onclick=async()=>{
        const fmt=b.dataset.fmt;
        close();
        try{
          if(fmt==='print'){ SH.reportPrint(svgs,'Monthly HMIS report '+(rep.key||'')); return; }
          LS.ui.toast('Preparing '+fmt.toUpperCase()+'…',{type:'info',duration:1600});
          if(fmt==='png'){
            for(let i=0;i<svgs.length;i++){
              const blob=await SH.toPNG(svgs[i],2);
              U.download(base+(svgs.length>1?'-page'+(i+1):'')+'.png',blob);
            }
            LS.ui.toast(svgs.length+' page'+(svgs.length===1?'':'s')+' saved',{type:'ok'});
          } else if(fmt==='pdf'){
            const blob=await SH.toPDFPages(svgs,{portrait:true,scale:2});
            U.download(base+'.pdf',blob);
            LS.ui.toast(base+'.pdf saved',{type:'ok'});
          } else {
            U.download(base+'.xlsx',SH.reportXLSX(rep));
            LS.ui.toast(base+'.xlsx saved',{type:'ok'});
          }
          if(LS.store&&LS.store.audit){ LS.store.audit({action:'export.report.'+fmt,entity:'reporting',entityId:rep.key,
            detail:'Monthly HMIS return '+(rep.key||'')+' exported as '+fmt.toUpperCase()}); LS.store.save(); }
        }catch(err){ LS.ui.toast('Export failed · '+(err&&err.message||err),{type:'err',duration:7000}); }
      });
    }});
};

SH.weeklySVG=function(data,opts){
  opts=opts||{};
  const s=LS.store.settings();
  const W=3200, pad=96;
  const services=data.services||[];
  const dates=data.dates||[];
  const alloc=data.alloc||{};
  const night=data.night||{};
  /* The weekly sheet reads the working plan as well as the allocation: the day duty
     named by the plan sits in its own row, and a Saturday, a Sunday or a public
     holiday prints as the one duty it is rather than as seven empty benches. */
  const dayDuty=data.dayDuty||{};
  const weekend=data.weekend||{}, holidays=data.displayHolidays||{};
  const holidayEntries=dates.filter(iso=>holidays[iso]).map(iso=>({iso,name:holidays[iso]}));
  const holidayLegendH=holidayEntries.length?44+holidayEntries.length*25:0;
  const labelW=560, gridX=pad+labelW;
  const colW=(W-pad*2-labelW)/Math.max(1,dates.length);
  const headH=48, dateH=36, rowH=92, dayH=80, nightH=80;
  const top=446+(data.overLimit&&data.overLimit.length?25:0);
  /* A recorded override is part of the record, so the signed sheet prints it. */
  const overrides=[]; // Overrides remain in the register and audit, not on the sheet.
  const orient=orientationLines(data.orientation||{}, alloc);
  const noteH=(overrides.length?overrides.length*29+60:0)+(orient.length?orient.length*29+58:0);
  const H=top+headH+dateH+rowH*services.length+dayH+nightH+noteH+150+holidayLegendH;

  let g='';
  g+='<rect width="'+W+'" height="'+H+'" fill="#FFFFFF"/>';
  g+=letterhead(s,{width:W,pad:pad,top:14,rule1:272});

  const title='Weekly Unit Roster — Week of '+U.fmtDateShort(data.weekStart)+' '+U.parseISO(data.weekStart).getFullYear();
  g+=text(W/2,372,title,{size:42,weight:700,anchor:'middle',fill:'#12203C'});
  g+=rect(pad,398,W-pad*2,2,C.goldLine);
  g+=rect(pad,408,W-pad*2,6,C.goldLine);
  if(data.overLimit&&data.overLimit.length) g+=text(pad,435,'More than six non-reserve day staff: review 2C on '+data.overLimit.join(', ')+'.',{size:19,weight:700,fill:'#A93A47'});

  /* header: navy label block + two light rows of day then date, weekends in cream */
  g+=rect(pad,top,labelW,headH,C.band);
  g+=text(pad+24,top+headH/2+10,'Unit / Day',{size:28,weight:700,fill:'#FFFFFF'});
  g+=rect(pad,top+headH,labelW,dateH,'#FFFFFF');
  g+=text(pad+24,top+headH+dateH/2+9,'Date',{size:27,weight:700,fill:'#12203C'});
  g+=rect(pad,top+headH,labelW,dateH,'none',{stroke:C.line,sw:1});
  g+=rect(pad,top,labelW,headH+dateH,'none',{stroke:C.line,sw:1});
  const isWeekend=iso=>!!weekend[iso]||U.dow(iso)>=5;
  dates.forEach((iso,i)=>{
    const we=isWeekend(iso), hol=holidays[iso];
    const x=gridX+i*colW;
    if(hol) g+='<g data-holiday-date="'+esc(iso)+'"><title>'+esc(hol)+'</title>';
    g+=rect(x,top,colW,headH,hol?'#F4CED3':we?C.creamBand:'#FFFFFF');
    g+=rect(x,top+headH,colW,dateH,hol?'#FBE5E8':we?'#F7E9C9':'#F4F6FA');
    g+=rect(x,top,colW,headH+dateH,'none',{stroke:C.line,sw:1});
    g+=text(x+colW/2,top+headH/2+10,U.DOWL[U.dow(iso)],{size:28,weight:700,anchor:'middle',fill:hol?'#8C2338':we?C.alInk:'#12203C'});
    g+=text(x+colW/2,top+headH+dateH/2+9,String(U.parseISO(iso).getDate()),{size:26,weight:600,anchor:'middle',fill:hol?'#8C2338':we?C.alInk:'#12203C',mono:true});
    if(hol) g+='</g>';
  });

  services.forEach((sv,ri)=>{
    const y=top+headH+dateH+ri*rowH;
    g+=rect(pad,y,labelW,rowH,'#FFFFFF');
    g+=text(pad+24,y+rowH/2+10,sv.name,{size:fitSize(sv.name,labelW-44,30,20),weight:600,fill:'#12203C'});
    dates.forEach((iso,i)=>{
      const we=isWeekend(iso), x=gridX+i*colW;
      if(we){
        if(ri) return;
        const height=rowH*services.length, names=dayDuty[iso]||[];
        g+=rect(x,y,colW,height,holidays[iso]?'#FBE5E8':C.creamBand);
        g+=rect(x,y,colW,height,'none',{stroke:C.line,sw:1});
        const label=weekend[iso]||(U.dow(iso)===5?'Saturday':'Sunday');
        g+=text(x+colW/2,y+28,String(label).toUpperCase(),{size:16,weight:700,anchor:'middle',fill:C.alInk});
        names.forEach((name,j)=>{g+=nameBlock(x+colW/2,y+height/2+(j-(names.length-1)/2)*80,colW-20,name,{pref:34,min:19,anchor:'middle',forceLines:true});});
        if(!names.length) g+=text(x+colW/2,y+height/2,'—',{size:24,anchor:'middle',fill:'#98A2B3'});
        return;
      }
      g+=rect(x,y,colW,rowH,holidays[iso]?'#FBE5E8':'#FFFFFF');
      g+=rect(x,y,colW,rowH,'none',{stroke:holidays[iso]?'#BB5265':C.line,sw:1});
      const who=(alloc[iso]&&alloc[iso][sv.name])||'';
      if(who){
        g+=nameBlock(x+colW/2,y+rowH/2,colW-20,who,{pref:34,min:19,anchor:'middle',forceLines:true});
        const o=((data.orientation&&data.orientation[iso])||{})[who];
        if(o) g+=text(x+colW/2,y+rowH/2+26,'WEEK '+o.week,{size:14,weight:700,anchor:'middle',fill:'#1F3F7A'});
      }
    });
    g+=rect(pad,y,labelW,rowH,'none',{stroke:C.line,sw:1});
  });

  const ty=top+headH+dateH+services.length*rowH;
  g+=rect(pad,ty,labelW,dayH,'#FFFFFF');
  g+=text(pad+24,ty+dayH/2-5,'Temperature monitoring',{size:27,weight:700,fill:'#12203C'});
  g+=text(pad+24,ty+dayH/2+24,'Additional day task · record on log sheets',{size:16,fill:'#3D4759'});
  dates.forEach((iso,i)=>{
    const x=gridX+i*colW, who=(data.temperature||{})[iso]||'';
    g+=rect(x,ty,colW,dayH,holidays[iso]?'#FBE5E8':isWeekend(iso)?C.creamBand:'#FFFFFF');
    g+=rect(x,ty,colW,dayH,'none',{stroke:C.line,sw:1});
    if(who) who.split(' · ').forEach((name,j,all)=>{ g+=nameBlock(x+colW/2,ty+dayH/2+(j-(all.length-1)/2)*36,colW-20,name,{pref:28,min:16,anchor:'middle',forceLines:true}); });
  });
  g+=rect(pad,ty,labelW,dayH,'none',{stroke:C.line,sw:1});
  const ny=ty+dayH;
  g+=rect(pad,ny,labelW,nightH,C.nightBand);
  g+=text(pad+24,ny+nightH/2+10,'Night Shift',{size:28,weight:700,fill:'#E9D9A7'});
  dates.forEach((iso,i)=>{
    const x=gridX+i*colW;
    g+=rect(x,ny,colW,nightH,C.nightBand);
    g+=rect(x,ny,colW,nightH,'none',{stroke:'#2A3A5C',sw:1});
    const who=night[iso]||'';
    if(who) g+=nameBlock(x+colW/2,ny+nightH/2, colW-20, who, {pref:34,min:19,anchor:'middle',fill:'#FFFFFF',subFill:'#C9D4E8',forceLines:true});
  });
  g+=rect(pad,ny+nightH,W-pad*2,3,C.goldLine);

  let noteY=ny+nightH+44;
  if(overrides.length){
    g+=text(pad,noteY,'Recorded overrides — bench rule lifted for one cell',{size:19,weight:700,fill:'#8A2B33'});
    noteY+=26;
    overrides.forEach((ln,i)=>{ g+=text(pad,noteY+i*29,ln,{size:19,fill:'#3D4759'}); });
    noteY+=overrides.length*29+22;
  }
  if(orient.length){
    g+=text(pad,noteY,'Orientation — new staff on the thirty-day rotation',{size:19,weight:700,fill:'#1F3F7A'});
    noteY+=26;
    orient.forEach((ln,i)=>{ g+=text(pad,noteY+i*29,ln,{size:19,fill:'#3D4759'}); });
    noteY+=orient.length*29+22;
  }
  if(holidayEntries.length){
    g+=text(pad,noteY,'Red columns: public holidays / reference dates — verify tentative dates',{size:19,weight:700,fill:'#8C2338'});
    noteY+=28;
    holidayEntries.forEach(entry=>{
      const label='• '+entry.name+' — '+U.fmtDate(entry.iso);
      g+=text(pad+18,noteY,label,{size:fitSize(label,W-pad*2-18,19,13),fill:'#8C2338'});
      noteY+=24;
    });
  }
  g+=text(W/2,H-60,'Week of '+U.fmtDateShort(data.weekStart)+' · Day shift 08:00–17:00 · Night shift 17:00–08:00 the next day · plan: '+(data.planLabel||'working plan')+' · Generated '+U.todayISO(),{size:23,anchor:'middle',fill:'#3D4759'});
  return svgDoc(W,H,g);
};

function svgDoc(W,H,body){
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'">'
    +'<rect width="'+W+'" height="'+H+'" fill="#FFFFFF"/>'+body+'</svg>';
}

/* ——— Raster + PDF + XLSX ————————————————————————— */
/* Largest canvas we will ask for: 16.7 Mpx is the iOS-Safari ceiling, and 8192
   the max side most GPUs accept. Everything stays under both. */
const MAX_AREA=15000000, MAX_SIDE=8192;
SH.rasterPlan=function(svg,scale){
  let w=2000,h=1173;
  const vb=/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)||/width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  if(vb){ w=+vb[1]||w; h=+vb[2]||h; }
  let sc=Math.max(0.5,scale||1);
  const fit=Math.min(Math.sqrt(MAX_AREA/(w*h)),MAX_SIDE/Math.max(w,h));
  sc=Math.min(sc,fit);
  return {w:Math.max(1,Math.round(w*sc)),h:Math.max(1,Math.round(h*sc)),scale:sc};
};
SH.svgToCanvas=function(svg,scale){
  return new Promise((resolve,reject)=>{
    const plan=SH.rasterPlan(svg,scale);
    const img=new Image();
    const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    let done=false;
    const fail=()=>{ if(done) return; done=true; reject(new Error('Could not rasterise the sheet — try PDF or XLSX instead')); };
    img.onload=()=>{
      if(done) return; done=true;
      try{
        const cv=document.createElement('canvas');
        cv.width=plan.w; cv.height=plan.h;
        const ctx=cv.getContext('2d');
        ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,0,cv.width,cv.height);
        ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality='high';
        ctx.drawImage(img,0,0,cv.width,cv.height);
        resolve(cv);
      }catch(e){ reject(e); }
    };
    img.onerror=fail;
    setTimeout(fail,25000);                            // never leave the button spinning
    img.src=url;                                       // intrinsic size comes from the SVG's own width/height
  });
};
SH.toPNG=async function(svg,scale){
  const cv=await SH.svgToCanvas(svg,scale||2);
  return new Promise(res=>cv.toBlob(b=>res(b),'image/png'));
};
SH.toPDF=async function(svg,opts){
  opts=opts||{};
  const cv=await SH.svgToCanvas(svg,opts.scale||3);   // ~433 dpi on A4 landscape, capped for mobile
  const jpeg=cv.toDataURL('image/jpeg',0.96).split(',')[1];
  const bin=atob(jpeg);
  const img=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) img[i]=bin.charCodeAt(i);
  const pageW=842, pageH=595;                        // A4 landscape, points
  const margin=opts.margin==null?18:opts.margin;
  const availW=pageW-margin*2, availH=pageH-margin*2;
  const ratio=Math.min(availW/cv.width, availH/cv.height);
  const w=cv.width*ratio, h=cv.height*ratio;
  const x=(pageW-w)/2, y=(pageH-h)/2;

  const parts=[];
  const push=s=>parts.push(s);
  push('%PDF-1.4\n');
  const offsets=[];
  const obj=(body)=>{ offsets.push(parts.join('').length); push(body); };
  // 1 catalog, 2 pages, 3 page, 4 contents, 5 image
  const content='q '+w.toFixed(2)+' 0 0 '+h.toFixed(2)+' '+x.toFixed(2)+' '+y.toFixed(2)+' cm /Im0 Do Q';
  obj('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n');
  obj('2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n');
  obj('3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 '+pageW+' '+pageH+']/Resources<</XObject<</Im0 5 0 R>>/ProcSet[/PDF/ImageC]>>/Contents 4 0 R>>endobj\n');
  obj('4 0 obj<</Length '+content.length+'>>stream\n'+content+'\nendstream endobj\n');
  offsets.push(parts.join('').length);
  push('5 0 obj<</Type/XObject/Subtype/Image/Width '+cv.width+'/Height '+cv.height+'/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length '+img.length+'>>stream\n');
  const head=parts.join('');
  const tail='\nendstream endobj\n';
  const xrefPos=head.length+img.length+tail.length;
  let xref='xref\n0 6\n0000000000 65535 f \n';
  offsets.forEach(o=>{ xref+=String(o).padStart(10,'0')+' 00000 n \n'; });
  const trailer='trailer<</Size 6/Root 1 0 R>>\nstartxref\n'+xrefPos+'\n%%EOF';
  const bytesHead=new TextEncoder().encode(head + tail.slice(0,0));
  // assemble: head(as latin1) + image bytes + tail + xref + trailer
  const enc=s=>{ const a=new Uint8Array(s.length); for(let i=0;i<s.length;i++) a[i]=s.charCodeAt(i)&0xff; return a; };
  const chunks=[enc(head),img,enc(tail+xref+trailer)];
  return new Blob(chunks,{type:'application/pdf'});
};

/* Minimal ZIP writer (STORE) — enough for a valid .xlsx */
const CRC_TABLE=(()=>{ const t=new Uint32Array(256);
  for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; t[n]=c>>>0; }
  return t; })();
function crc32(bytes){ let c=0xFFFFFFFF; for(let i=0;i<bytes.length;i++) c=CRC_TABLE[(c^bytes[i])&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function zip(files){
  const enc=new TextEncoder();
  const local=[], central=[]; let offset=0;
  files.forEach(f=>{
    const nameBytes=enc.encode(f.name), data=f.data instanceof Uint8Array?f.data:enc.encode(f.data);
    const crc=crc32(data);
    const lh=new Uint8Array(30+nameBytes.length);
    const dv=new DataView(lh.buffer);
    dv.setUint32(0,0x04034b50,true); dv.setUint16(4,20,true); dv.setUint16(6,0x0800,true);
    dv.setUint16(8,0,true); dv.setUint16(10,0,true); dv.setUint16(12,0x21,true);
    dv.setUint32(14,crc,true); dv.setUint32(18,data.length,true); dv.setUint32(22,data.length,true);
    dv.setUint16(26,nameBytes.length,true); dv.setUint16(28,0,true);
    lh.set(nameBytes,30);
    local.push(lh,data);
    const ch=new Uint8Array(46+nameBytes.length); const cv=new DataView(ch.buffer);
    cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); cv.setUint16(6,20,true);
    cv.setUint16(8,0x0800,true); cv.setUint16(10,0,true); cv.setUint16(12,0,true); cv.setUint16(14,0x21,true);
    cv.setUint32(16,crc,true); cv.setUint32(20,data.length,true); cv.setUint32(24,data.length,true);
    cv.setUint16(28,nameBytes.length,true); cv.setUint16(30,0,true); cv.setUint16(32,0,true);
    cv.setUint16(34,0,true); cv.setUint16(36,0,true); cv.setUint32(38,0,true); cv.setUint32(42,offset,true);
    ch.set(nameBytes,46);
    central.push(ch);
    offset+=lh.length+data.length;
  });
  const centralSize=central.reduce((a,b)=>a+b.length,0);
  const eocd=new Uint8Array(22); const ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true); ev.setUint16(8,files.length,true); ev.setUint16(10,files.length,true);
  ev.setUint32(12,centralSize,true); ev.setUint32(16,offset,true);
  return new Blob(local.concat(central,[eocd]),{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
SH.zip=zip;

/* ——— XLSX builders ————————————————————————— */
const STYLES='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
+'<numFmts count="0"/>'
+'<fonts count="9">'
+'<font><sz val="10"/><name val="Calibri"/><color rgb="FF1B2433"/></font>'
+'<font><b/><sz val="18"/><name val="Georgia"/><color rgb="FF12203C"/></font>'
+'<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>'
+'<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF12203C"/></font>'
+'<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF12203C"/></font>'
+'<font><i/><sz val="8"/><name val="Calibri"/><color rgb="FF6B7280"/></font>'
+'<font><b/><sz val="12"/><name val="Calibri"/><color rgb="FF12203C"/></font>'
+'<font><b/><sz val="16"/><name val="Calibri"/><color rgb="FF12203C"/></font>'
+'<font><sz val="11"/><name val="Calibri"/><color rgb="FF5B6474"/></font>'
+'</fonts>'
+'<fills count="9">'
+'<fill><patternFill patternType="none"/></fill>'
+'<fill><patternFill patternType="gray125"/></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FF0B1C3D"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFE8EEFB"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFFDF3D7"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFFBFCFE"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFC2D4EF"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFF2E4BF"/><bgColor indexed="64"/></patternFill></fill>'
+'<fill><patternFill patternType="solid"><fgColor rgb="FFF7F9FD"/><bgColor indexed="64"/></patternFill></fill>'
+'</fills>'
+'<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>'
+'<border><left style="thin"><color rgb="FFE4E8F0"/></left><right style="thin"><color rgb="FFE4E8F0"/></right><top style="thin"><color rgb="FFE4E8F0"/></top><bottom style="thin"><color rgb="FFE4E8F0"/></bottom><diagonal/></border>'
+'<border><left style="thin"><color rgb="FFC9CFDA"/></left><right style="thin"><color rgb="FFC9CFDA"/></right><top style="thin"><color rgb="FFC9CFDA"/></top><bottom style="thin"><color rgb="FFC9CFDA"/></bottom><diagonal/></border>'
+'</borders>'
+'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
+'<cellXfs count="19">'
+'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'                                            // 0 plain
+'<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 1 title
+'<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' // 2 band header
+'<xf numFmtId="0" fontId="3" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' // 3 label cell
+'<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 4 plain centred
+'<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 5 D
+'<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 6 N
+'<xf numFmtId="0" fontId="3" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 7 DN
+'<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 8 OFF
+'<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 9 AL/leave
+'<xf numFmtId="0" fontId="3" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 10 weekend header
+'<xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 11 weekend empty
+'<xf numFmtId="0" fontId="3" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' // 12 contact
+'<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>' // 13 footnote
+'<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' // 14 wrapped weekly names
+'<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' // 15 wrapped weekly nights
+'<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' // 16 signatory label
+'<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' // 17 signatory name
+'<xf numFmtId="0" fontId="8" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' // 18 signatory role
+'</cellXfs>'
+'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
+'</styleSheet>';
const STYLE_INDEX={D:5,N:6,DN:7,OFF:8,AL:9,CL:9,ML:9,SL:9,W:9,TR:3,ABS:9,H:9};
function colName(n){ let s=''; while(n>0){ const m=(n-1)%26; s=String.fromCharCode(65+m)+s; n=Math.floor((n-1)/26); } return s; }
function xmlEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function sheetXML(rows,opts){
  opts=opts||{};
  let x='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
   +'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
   +'<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
   +'<sheetViews><sheetView workbookViewId="0"'+(opts.freeze?'><pane ySplit="'+opts.freeze+'" topLeftCell="A'+(opts.freeze+1)+'" activePane="bottomLeft" state="frozen"/></sheetView>':'/>')+'</sheetViews>'
   +'<sheetFormatPr defaultRowHeight="16"/>'
   +'<cols>'+(opts.cols||[]).map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>'
   +'<sheetData>';
  rows.forEach((row,ri)=>{
    const r=ri+1;
    const attrs=(row.h?' ht="'+row.h+'" customHeight="1"':'');
    x+='<row r="'+r+'"'+attrs+'>';
    (row.cells||[]).forEach(cell=>{
      if(cell===null||cell===undefined) return;
      const ref=colName(cell.c+1)+r;
      const st=cell.s||0;
      const v=cell.v===undefined||cell.v===null?'':String(cell.v);
      if(v==='') x+='<c r="'+ref+'" s="'+st+'"/>';
      else if(typeof cell.v==='number') x+='<c r="'+ref+'" s="'+st+'"><v>'+cell.v+'</v></c>';
      else x+='<c r="'+ref+'" s="'+st+'" t="inlineStr"><is><t xml:space="preserve">'+xmlEsc(v)+'</t></is></c>';
    });
    x+='</row>';
  });
  x+='</sheetData>';
  (opts.merges||[]).length && (x+='<mergeCells count="'+opts.merges.length+'">'+opts.merges.map(m=>'<mergeCell ref="'+m+'"/>').join('')+'</mergeCells>');
  x+='<printOptions horizontalCentered="1"/>'
   +'<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'
   +'<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/>'
   +'</worksheet>';
  return x;
}
function workbookFile(sheetName,sheetXml,styles){
  const enc=new TextEncoder();
  const files=[
    {name:'[Content_Types].xml',data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      +'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      +'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      +'<Default Extension="xml" ContentType="application/xml"/>'
      +'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      +'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      +'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      +'</Types>'},
    {name:'_rels/.rels',data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      +'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      +'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      +'</Relationships>'},
    {name:'xl/workbook.xml',data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      +'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      +'<sheets><sheet name="'+xmlEsc(sheetName)+'" sheetId="1" r:id="rId1"/></sheets></workbook>'},
    {name:'xl/_rels/workbook.xml.rels',data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      +'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      +'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      +'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      +'</Relationships>'},
    {name:'xl/styles.xml',data:styles},
    {name:'xl/worksheets/sheet1.xml',data:sheetXml}
  ];
  return zip(files);
}
SH.xlsx=workbookFile;

SH.monthlyXLSX=function(plan){
  const s=LS.store.settings();
  const cols=monthCols(plan);
  const holidayEntries=cols.filter(c=>c.holiday).sort((a,b)=>a.iso.localeCompare(b.iso));
  const holidayMergeRows=[];
  const signatureMergeRows=[];
  const rows=plan.staff||[];
  const nCols=cols.length+1;
  const out=[];
  out.push({cells:[{c:0,v:'MINISTRY OF HEALTH',s:13}]});
  out.push({h:26,cells:[{c:0,v:s.hospital||'Ruli District Hospital',s:1}]});
  out.push({cells:[{c:0,v:(s.dept||'Laboratory Department')+' · Republic of Rwanda',s:13}]});
  out.push({cells:[{c:0,v:((s.email||'')+(s.phone?' · '+U.fmtPhone(s.phone):'')),s:13}]});
  out.push({cells:[]});
  out.push({h:22,cells:[{c:0,v:'Working Plan — '+((plan.meta&&plan.meta.period)||plan.label||''),s:1}]});
  out.push({cells:[{c:0,v:'Date: '+((plan.meta&&plan.meta.date)||'')+'    FY: '+((plan.meta&&plan.meta.fy)||''),s:13}]});
  out.push({cells:[]});
  // weekday band
  const band=[{c:0,v:'STAFF',s:2}];
  cols.forEach(col=>band.push({c:col.i+1,v:SH.dowLetter(col.dow),s:col.weekend?10:2}));
  out.push({h:20,cells:band});
  const dateRow=[{c:0,v:'Names',s:3}];
  cols.forEach(col=>dateRow.push({c:col.i+1,v:col.day,s:col.weekend?10:4}));
  out.push({h:18,cells:dateRow});
  rows.forEach(r=>{
    const cells=[{c:0,v:r.name,s:3}];
    cols.forEach(col=>{
      const code=((r.codes||[])[col.i]||'').trim();
      const st=code?STYLE_INDEX[code]:undefined;
      cells.push({c:col.i+1,v:code,s:st!==undefined?st:(col.weekend?11:4)});
    });
    out.push({h:20,cells});
  });
  out.push({cells:[]});
  out.push({cells:[{c:0,v:'Keys',s:1}]});
  SH.keyOrder.forEach((c,i)=>{
    const col=i%4;
    if(col===0) out.push({cells:[]});
    const target=out[out.length-1];
    target.cells[col]={c:col,v:CODE[c].key,s:0};
  });
  if(holidayEntries.length){
    out.push({cells:[]});
    out.push({cells:[{c:0,v:'Public holidays',s:1}]});
    holidayMergeRows.push(out.length);
    holidayEntries.forEach(entry=>{
      out.push({h:20,cells:[{c:0,v:entry.holiday+' — '+U.fmtDate(entry.iso),s:0}]});
      holidayMergeRows.push(out.length);
    });
  }
  out.push({cells:[]});
  out.push({cells:[{c:0,v:'Staff contacts',s:1}]});
  rows.forEach((r,i)=>{
    const st=LS.store.staffByName(r.name)||{};
    const col=i%2, row=Math.floor(i/2);
    if(col===0) out.push({cells:[]});
    const target=out[out.length-1];
    target.cells[col]={c:col,v:r.name+'  ·  '+(U.fmtPhone(st.phone)||'—'),s:12};
  });
  out.push({cells:[]});
  (plan.meta&&Array.isArray(plan.meta.revisions)?plan.meta.revisions:[]).forEach(r=>out.push({cells:[{c:0,v:'Revision '+(r.date||'date not recorded')+' · '+(r.reason||'reason not recorded')+(r.detail?' — '+r.detail:''),s:0}]}));
  out.push({cells:[]});                         /* breathing room before sign-off */
  const sigs=[
    ['Prepared by:',s.prepared||'',s.preparedRole||'Laboratory Manager'],
    ['Verified by:',s.verified||'',s.verifiedRole||'Clinical Director'],
    ['Approved by:',s.approved||'',s.approvedRole||'Human Resources Officer']
  ];
  const sigGroups=[0,1,2].map(i=>{
    const start=Math.floor(i*nCols/3), end=Math.max(start,Math.floor((i+1)*nCols/3)-1);
    return {start,end};
  });
  [
    {h:22,cells:sigs.map((sig,i)=>({c:sigGroups[i].start,v:sig[0],s:16}))},
    {h:30,cells:sigs.map((sig,i)=>({c:sigGroups[i].start,v:sig[1],s:17}))},
    {h:22,cells:sigs.map((sig,i)=>({c:sigGroups[i].start,v:sig[2],s:18}))}
  ].forEach(row=>{
    const rowNumber=out.length+1;
    out.push(row);
    sigGroups.forEach(group=>signatureMergeRows.push(colName(group.start+1)+rowNumber+':'+colName(group.end+1)+rowNumber));
  });
  const widths=[30].concat(cols.map(()=>3.6));
  const merges=['A1:'+colName(nCols)+'1','A2:'+colName(nCols)+'2','A3:'+colName(nCols)+'3','A4:'+colName(nCols)+'4','A6:'+colName(nCols)+'6','A7:'+colName(nCols)+'7']
    .concat(holidayMergeRows.map(row=>'A'+row+':'+colName(nCols)+row),signatureMergeRows);
  const sheet=sheetXML(out,{cols:widths,freeze:9,merges});
  return workbookFile('Working Plan',sheet,STYLES);
};

SH.weeklyXLSX=function(data){
  const s=LS.store.settings();
  const cols=data.dates||[], services=data.services||[], alloc=data.alloc||{}, night=data.night||{};
  const nCols=cols.length+1;
  const out=[];
  out.push({h:26,cells:[{c:0,v:s.hospital||'Ruli District Hospital',s:1}]});
  out.push({cells:[{c:0,v:(s.dept||'Laboratory Department')+' · Republic of Rwanda',s:13}]});
  out.push({cells:[]});
  out.push({h:22,cells:[{c:0,v:'Weekly Unit Roster — Week of '+U.fmtDateShort(data.weekStart)+' '+U.parseISO(data.weekStart).getFullYear(),s:1}]});
  out.push({cells:[]});
  const isWeekend=iso=>!!(data.weekend||{})[iso]||U.dow(iso)>=5;
  const formatted=name=>{const p=U.nameParts(name); return p.given?p.given+'\n'+p.surname:p.surname;};
  const head=[{c:0,v:'Unit / Day',s:2}];
  cols.forEach(iso=>{ const d=U.parseISO(iso), we=isWeekend(iso);
    head.push({c:head.length,v:U.DOWL[(d.getDay()+6)%7],s:we?10:2}); });
  out.push({h:20,cells:head});
  const dateRow=[{c:0,v:'Date',s:3}];
  cols.forEach(iso=>{ const d=U.parseISO(iso), we=isWeekend(iso);
    dateRow.push({c:dateRow.length,v:d.getDate(),s:we?10:4}); });
  out.push({h:18,cells:dateRow});
  const merges=['A1:'+colName(nCols)+'1','A2:'+colName(nCols)+'2','A4:'+colName(nCols)+'4'];
  services.forEach((sv,ri)=>{
    const cells=[{c:0,v:sv.name,s:3}];
    cols.forEach((iso,i)=>{
      if(isWeekend(iso)){
        if(ri===0){
          const names=((data.dayDuty||{})[iso]||[]).map(formatted).join('\n');
          cells.push({c:i+1,v:names,s:14});
          if(services.length>1) merges.push(colName(i+2)+'8:'+colName(i+2)+(7+services.length));
        }
      } else cells.push({c:i+1,v:formatted((alloc[iso]&&alloc[iso][sv.name])||''),s:14});
    });
    out.push({h:34,cells});
  });
  const trow=[{c:0,v:'Temperature monitoring — additional day task (record on log sheets)',s:3}];
  cols.forEach(iso=>trow.push({c:trow.length,v:((data.temperature||{})[iso]||'').split(' · ').filter(Boolean).map(formatted).join('\n'),s:14}));
  out.push({h:34,cells:trow});
  const nrow=[{c:0,v:'Night Shift',s:2}];
  cols.forEach(iso=>nrow.push({c:nrow.length,v:formatted(night[iso]||''),s:15}));
  out.push({h:34,cells:nrow});
  out.push({cells:[]});
  out.push({cells:[{c:0,v:'Week of '+U.fmtDateShort(data.weekStart)+' · Generated '+U.todayISO()+' · Ruli District Hospital Laboratory',s:13}]});
  const sheet=sheetXML(out,{cols:[26].concat(cols.map(()=>25)),freeze:2,
    merges});
  return workbookFile('Weekly Roster',sheet,STYLES);
};

/* ——— Print (vector, crisp at any size) ————————————————— */
SH.printSVG=function(svg,opts){
  opts=opts||{};
  const landscape=opts.landscape!==false;
  const pageW=landscape?297:210, pageH=landscape?210:297;   /* A4, millimetres */
  /* Two thirds of the 6 mm it was: on A4 landscape that takes the white band beside the
     sheet from about 8.5 mm down to about 5.7 mm, and because the sheet is centred the
     left and right bands are equal — the left one was the one that read as too wide. */
  const margin=opts.margin==null?4:opts.margin;
  const availW=pageW-margin*2, availH=pageH-margin*2;
  /* ——— one sheet, one page ———
     The sheet used to be printed at `width:100%; height:auto`. Its aspect ratio
     (3200:2263) is a shade wider than A4 landscape's printable box, so a sheet set to
     the full width of the page ran a few millimetres past the foot of it — and the
     browser answered with a second, empty page on every working plan. The sheet is now
     fitted inside the box in BOTH directions, and the height it is given is the height
     the paper actually has, less a hairline so a rounding of a hundredth of a
     millimetre can never spill onto page two. */
  const vb=/viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const ar=(vb && +vb[2]>0) ? (+vb[1])/(+vb[2]) : availW/availH;
  const SAFETY=0.4;
  let w=availW, h=w/ar;
  if(h>availH){ h=availH; w=h*ar; }
  h=Math.max(1,h-SAFETY);
  w=Math.min(w,h*ar);
  const html='<!DOCTYPE html><html><head><meta charset="utf-8"><title>'+esc(opts.title||'Sheet')+'</title>'
   +'<style>@page{size:A4 '+(landscape?'landscape':'portrait')+';margin:'+margin+'mm}'
   +'html,body{margin:0;padding:0;background:#fff;height:auto}'
   +'body{overflow:hidden}'
   +'svg{display:block;width:'+w.toFixed(2)+'mm;height:'+h.toFixed(2)+'mm;margin:0 auto;max-width:100%}'
   +'</style></head><body>'+svg+'</body></html>';
  U.print(html);
};

/* ——— Format menu ————————————————————————— */
SH.offer=function(o){
  // o: {title, svg, xlsx, filename}
  const U2=LS.ui;
  const opts=[['pdf','PDF · A4 landscape','vector-faithful raster at 300 dpi', 'file-text'],
              ['png','PNG · 2× retina','crisp image for WhatsApp / email', 'image'],
              ['xlsx','Excel · .xlsx','editable grid, colours and print setup', 'table-2'],
              ['print','Print / Save as PDF','vector print dialog', 'printer']];
  U2.modal({title:'Export — '+o.title,sub:'One file per sheet, laid out exactly like the printed register.',width:'min(560px,100%)',
    body:'<div style="display:flex;flex-direction:column;gap:8px">'+opts.map(([k,t,s,ic])=>
        '<button class="choice" data-fmt="'+k+'"><span class="kpi-ic" style="width:30px;height:30px">'+U2.ic(ic,15)+'</span>'
        +'<span class="grow" style="text-align:left;margin-left:10px"><span class="ct">'+t+'</span><span class="cs" style="display:block">'+s+'</span></span>'
        +U2.ic('arrow-right',14)+'</button>').join('')
      +'</div><div class="hint" style="margin-top:10px">Everything is generated on this device — nothing leaves the laboratory network.</div>',
    foot:'<button class="btn" data-close>Cancel</button>',
    onMount:(el,close)=>{
      el.querySelectorAll('[data-fmt]').forEach(b=>b.onclick=async()=>{
        const fmt=b.dataset.fmt;
        close();
        try{
          if(fmt==='print'){ SH.printSVG(o.svg,{title:o.title}); return; }
          LS.ui.toast('Preparing '+fmt.toUpperCase()+'…',{type:'info',duration:1600});
          let blob, name;
          if(fmt==='png'){ blob=await SH.toPNG(o.svg,2); name=o.filename+'.png'; }
          else if(fmt==='pdf'){ blob=await SH.toPDF(o.svg,{scale:3}); name=o.filename+'.pdf'; }
          else { blob=o.xlsx; name=o.filename+'.xlsx'; }
          U.download(name,blob);
          LS.ui.toast(name+' saved',{type:'ok'});
          if(LS.store&&LS.store.audit){ LS.store.audit({action:'export.'+fmt,entity:'sheets',entityId:name,detail:o.title+' exported as '+fmt.toUpperCase()}); LS.store.save(); }
        }catch(err){ LS.ui.toast('Export failed · '+(err&&err.message||err),{type:'err',duration:7000}); }
      });
    }});
};
})();
