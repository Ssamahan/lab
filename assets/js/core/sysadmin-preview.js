/* Retired route guard. No direct Auth call, token handling, or account lookup is allowed here. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('status');if(status)status.textContent='This administrator preview is retired. Use the server-backed username sign-in inside Lab Systems.';
})();
