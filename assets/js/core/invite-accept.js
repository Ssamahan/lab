/* Retired route guard. Invitation JWTs are not processed by the browser in this build. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('status');if(status)status.textContent='This invitation setup route is paused. Contact the laboratory manager to confirm access.';
})();
