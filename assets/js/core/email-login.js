/* Retired route guard. This file intentionally sends no requests and reads no credentials. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('status');if(status)status.textContent='This legacy sign-in route is retired. Use the username sign-in inside Lab Systems or contact the laboratory manager.';
})();
