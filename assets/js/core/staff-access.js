/* Retired route guard. Staff invitation administration is paused until it is server-backed. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('status');if(status)status.textContent='Staff invitations are paused until an authenticated server-side administration route is available.';
})();
