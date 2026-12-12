/* Retired route guard. The browser-direct staff catalog sign-in is disabled. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('status');if(status)status.textContent='The browser-direct staff catalog sign-in is retired. Use the server-backed username sign-in inside Lab Systems.';
})();
