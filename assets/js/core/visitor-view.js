/* Legacy public-snapshot entry point: fail closed without requesting any data. */
(function(){
'use strict';
try{
  if(location.pathname.toLowerCase().endsWith('/visitor-view.html'))
    location.replace('./#/signin');
}catch(_){}
})();
