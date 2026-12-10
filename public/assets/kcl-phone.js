/* Present Korean contact numbers consistently; keep API identities as digits. */
(function(){
  'use strict';
  function digits(value){return String(value==null?'':value).replace(/[^0-9]/g,'');}
  function format(value){
    var raw=String(value==null?'':value).trim();
    // Preserve existing masks and non-phone text, such as "미입력".
    if(!raw||!/^[0-9\s()+.-]+$/.test(raw))return raw;
    var number=digits(raw),length=number.length;
    if(!length)return '';
    if(length===8&&/^1[568]/.test(number))return number.slice(0,4)+'-'+number.slice(4);
    var prefix=number.startsWith('02')?2:(/^050\d/.test(number)?4:3);
    if(length<=prefix)return number;
    var middle=length-prefix===7&&!/^(010|070|050)/.test(number)?3:4;
    return [number.slice(0,prefix),number.slice(prefix,prefix+middle),number.slice(prefix+middle)].filter(Boolean).join('-');
  }
  function input(event){
    var field=event.target;
    if(!field||!field.matches||!field.matches('input[data-kcl-phone],input[data-kcl-phone-id]')||event.isComposing)return;
    var raw=field.value;
    if(field.hasAttribute('data-kcl-phone-id')&&raw&&!/^[0-9\s()+.-]+$/.test(raw))return;
    var next=format(digits(raw));
    if(next===raw)return;
    var caret=field.selectionStart,prior=caret==null?null:digits(raw.slice(0,caret)).length;
    field.value=next;
    if(prior!==null&&document.activeElement===field){
      var position=0,seen=0;
      while(position<next.length&&seen<prior){if(/[0-9]/.test(next[position]))seen++;position++;}
      field.setSelectionRange(position,position);
    }
  }
  document.addEventListener('input',input,true);
  document.addEventListener('change',input,true);
  window.KCLPhone=Object.freeze({digits:digits,format:format});
})();
