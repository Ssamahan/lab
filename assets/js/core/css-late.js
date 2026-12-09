/* Lab Systems · late stylesheets.
   The console surfaces (modules.css) and the Command Center are not what a device
   paints first: the splash, the sign-in page and the public overview are. Those two
   files are therefore requested here, in parallel with everything else, but without
   blocking the first paint. They are inserted where they stood in <head> — before the
   shared tokens — so the cascade order, and every override written against it, is
   unchanged. window.LS_cssReady settles once both are applied (or have failed, or the
   window has loaded, or after a few seconds), and the shell waits for it before it
   draws the signed-in console. */
(function(){
  'use strict';
  if(window.LS_cssReady) return;
  var me=document.currentScript;
  var v='';
  try{ v=new URL(me&&me.src?me.src:location.href).searchParams.get('v')||''; }catch(e){}
  var suffix=v?'?v='+v:'';
  var anchor=document.querySelector('link[data-css-anchor]');
  var files=['assets/css/modules.css'+suffix,'assets/css/command-center.css'+suffix];
  var settle;
  var ready=new Promise(function(resolve){ settle=resolve; });
  ready.done=false;
  ready.then(function(){ ready.done=true; });
  var left=files.length;
  var one=function(){ if(--left<=0) settle(); };
  files.forEach(function(href){
    var link=document.createElement('link');
    link.rel='stylesheet'; link.href=href; link.setAttribute('data-css-late','1');
    link.addEventListener('load',one); link.addEventListener('error',one);
    if(anchor&&anchor.parentNode) anchor.parentNode.insertBefore(link,anchor);
    else (document.head||document.documentElement).appendChild(link);
  });
  /* Once the whole page has loaded every stylesheet has been applied, so the wait can
     end. There is deliberately no timer: a sheet that never arrives is a file that did
     not load, and boot.js says so (the recovery panel) instead of drawing an unstyled
     console. */
  window.addEventListener('load',function(){ setTimeout(settle,0); });
  window.LS_cssReady=ready;
})();
