/* Retired route guard. Email-based recovery is not available in the browser BFF build. */
(function(){
'use strict';
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(_){}
document.querySelectorAll('form').forEach(form=>{form.addEventListener('submit',event=>event.preventDefault());});
document.querySelectorAll('input').forEach(input=>{input.value='';input.disabled=true;});
const status=document.getElementById('request-status')||document.getElementById('status');if(status)status.textContent='Browser-based email recovery is disabled. Contact the laboratory manager for account help.';
})();
