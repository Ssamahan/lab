/* Choose the first-paint theme before any stylesheet is applied. The shared register
   remains authoritative; an old, untouched Ink default is treated as Auto by the
   store's migration, while an explicit saved choice is shown without a flash. */
(function(){
'use strict';
const root=document.documentElement;
if(!root) return;
let preference='auto', hasSeparatePreference=false;
try{
  const saved=window.localStorage.getItem('labSystems.theme.v1');
  if(saved==='ink'||saved==='porcelain'||saved==='auto'){
    preference=saved;
    hasSeparatePreference=true;
  }
}catch(e){}
if(!hasSeparatePreference){
  try{
    const raw=window.localStorage.getItem('labSystems.v1');
    if(raw){
      const db=JSON.parse(raw), theme=db&&db.settings&&db.settings.theme;
      if(theme==='porcelain'||theme==='auto'||(theme==='ink'&&db.meta&&db.meta.themeChosen===true))
        preference=theme;
    }
  }catch(e){}
}
let deviceIsDark=false;
try{ deviceIsDark=!!(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches); }
catch(e){}
root.setAttribute('data-theme',preference==='ink'||(preference==='auto'&&deviceIsDark)?'ink':'porcelain');
})();
