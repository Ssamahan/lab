/* GitHub Pages cannot share the Worker's SameSite=Lax auth cookie. Send the app root
   to the Worker origin, but leave the standalone repair/export page on this origin. */
(function(){
'use strict';
const current=new URL(window.location.href);
if(current.hostname.toLowerCase()!=='ssamahan.github.io')return;
if(!/^\/lab\/?$/.test(current.pathname)&&current.pathname!=='/lab/index.html')return;
if(current.searchParams.get('local-export')==='1'){
  current.pathname='/lab/reset.html';
  current.searchParams.delete('local-export');
  window.location.replace(current.href);
  return;
}
if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
const target=new URL('https://lab.smhnklvn.workers.dev/');
target.search=current.search;
target.hash=current.hash;
window.location.replace(target.href);
})();
