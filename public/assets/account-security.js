(function(){
  'use strict';
  if(window.KCLAccount)return;
  var pendingLogin=false;
  if(!document.querySelector('link[href^="/assets/account-security.css"]')){var css=document.createElement('link');css.rel='stylesheet';css.href='/assets/account-security.css?v=318';css.dataset.kclMfaStyle='1';document.head.appendChild(css);}
  function rpc(action,args){return new Promise(function(resolve,reject){google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[action].apply(null,args||[]);});}
  function requireSuccess(result){if(!result||!result.success)throw new Error(result&&result.message||'요청을 완료하지 못했습니다.');return result;}
  function savedActor(){try{var admin=JSON.parse(localStorage.getItem('kclAdminActor')||'null'),session=JSON.parse(localStorage.getItem('kclAssessmentSession')||'null');return session&&session.judgeToken?session:admin&&admin.judgeToken?admin:null;}catch{return null;}}
  function saveActor(actor){if(!actor||!actor.judgeToken)return;try{localStorage.setItem('kclAssessmentSession',JSON.stringify({judgeToken:actor.judgeToken}));var roles=String(actor.accountType||actor.type||'')+' '+String(actor.role||'');if(/ADMIN|TEAMLEAD|관리자|팀장/i.test(roles))localStorage.setItem('kclAdminActor',JSON.stringify(actor));else localStorage.removeItem('kclAdminActor');}catch{}}
  function dialog(title){var element=document.createElement('dialog');element.className='kcl-mfa-dialog';element.setAttribute('aria-label',title);var heading=document.createElement('h2');heading.textContent=title;element.appendChild(heading);document.body.appendChild(element);return element;}
  function text(parent,content,className){var node=document.createElement('p');node.textContent=content;if(className)node.className=className;parent.appendChild(node);return node;}
  function completeLogin(result){
    if(!result?.mfaRequired)return Promise.resolve(result).then(requireSuccess);
    if(pendingLogin)return Promise.reject(new Error('2단계 인증이 이미 진행 중입니다.'));
    pendingLogin=true;
    return new Promise(function(resolve,reject){
      var prior=document.activeElement,modal=dialog('2단계 인증'),busy=false,ended=false;
      text(modal,'인증 앱에 표시된 6자리 번호를 입력해주세요. 요청은 5분 동안 유효합니다.');
      var form=document.createElement('form');modal.appendChild(form);
      form.innerHTML='<label for="kcl-mfa-code">인증번호</label><input id="kcl-mfa-code" name="code" autocomplete="one-time-code" inputmode="numeric" maxlength="40" required><label class="kcl-mfa-check"><input type="checkbox" name="recovery">일회용 복구 코드 사용</label><p class="kcl-mfa-error" role="alert"></p><div class="kcl-mfa-actions"><button type="submit">로그인 완료</button><button type="button" data-cancel>취소</button></div>';
      var field=form.elements.code,recovery=form.elements.recovery,error=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]'),cancel=form.querySelector('[data-cancel]');
      var timer=setTimeout(function(){if(!busy)finish(null,new Error('인증 요청이 만료되었습니다. 처음부터 다시 로그인해주세요.'));},300000);
      function finish(actor,failure){if(ended)return;ended=true;pendingLogin=false;clearTimeout(timer);field.value='';modal.close();modal.remove();if(prior&&prior.isConnected)prior.focus();failure?reject(failure):resolve(actor);}
      recovery.onchange=function(){field.value='';field.inputMode=recovery.checked?'text':'numeric';form.querySelector('label[for=kcl-mfa-code]').textContent=recovery.checked?'복구 코드':'인증번호';field.focus();};
      cancel.onclick=function(){if(!busy)finish(null,new Error('2단계 인증을 취소했습니다.'));};
      modal.addEventListener('cancel',function(event){event.preventDefault();if(!busy)finish(null,new Error('2단계 인증을 취소했습니다.'));});
      form.onsubmit=async function(event){event.preventDefault();if(busy)return;error.textContent='';busy=true;submit.disabled=cancel.disabled=true;submit.textContent='확인 중…';try{var response=requireSuccess(await rpc('verifyMfaLogin',[{challengeToken:result.challengeToken,code:field.value.trim(),useRecovery:recovery.checked}]));finish(response);}catch(e){error.textContent=e.message||'인증 정보를 확인해주세요.';field.focus();}finally{busy=false;submit.disabled=cancel.disabled=false;submit.textContent='로그인 완료';}};
      modal.showModal();field.focus();
    });
  }
  function showRecoveryCodes(codes){
    return new Promise(function(resolve){
      var modal=dialog('복구 코드 8개를 보관해주세요');
      text(modal,'휴대폰을 잃어버렸을 때 쓰는 일회용 코드입니다. 다시 표시되지 않으니 지금 복사하거나 파일로 보관해주세요.');
      var list=document.createElement('div');list.className='kcl-mfa-codes';codes.forEach(function(value){var node=document.createElement('code');node.textContent=value;list.appendChild(node);});modal.appendChild(list);
      var controls=document.createElement('div');controls.className='kcl-mfa-actions';controls.innerHTML='<button type="button" data-copy>복사</button><button type="button" data-download>파일로 저장</button><button type="button" data-done>보관했어요 · 완료</button>';modal.appendChild(controls);
      var error=text(modal,'','kcl-mfa-error'),done=controls.querySelector('[data-done]');
      controls.querySelector('[data-copy]').onclick=async function(){try{await navigator.clipboard.writeText('KCL 일회용 복구 코드\n'+codes.join('\n'));error.textContent='복사했습니다. 안전한 곳에 저장해주세요.';}catch{error.textContent='복사하지 못했습니다. 각 코드를 직접 선택해 보관해주세요.';}};
      controls.querySelector('[data-download]').onclick=function(){var url=URL.createObjectURL(new Blob(['KCL 일회용 복구 코드\n\n'+codes.join('\n')+'\n\n각 코드는 한 번만 사용할 수 있습니다. 승인된 안전한 저장소에 보관해주세요.'],{type:'text/plain;charset=utf-8'})),anchor=document.createElement('a');anchor.href=url;anchor.download='KCL_일회용_복구코드.txt';document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);};
      modal.addEventListener('cancel',function(event){event.preventDefault();error.textContent='복구 코드를 보관한 뒤 “보관했어요 · 완료”를 눌러주세요.';});
      done.onclick=function(){list.replaceChildren();codes=[];modal.close();modal.remove();resolve();};modal.showModal();
    });
  }
  async function mountPage(){
    var root=document.getElementById('account-security-page');if(!root)return;
    var actor=savedActor(),status=null,pending=null,notice=document.getElementById('security-notice'),profile=document.getElementById('security-profile'),begin=document.getElementById('mfa-enroll-form'),confirm=document.getElementById('mfa-confirm-form'),manage=document.getElementById('mfa-manage-form');
    function message(value,error){notice.textContent=value;notice.classList.toggle('error',!!error);}
    function credentials(form){return {password:form.elements.password?.value||'',secretCode:form.elements.secretCode?.value||'',securityCode:form.elements.securityCode?.value||''};}
    function setCredentialsVisibility(){document.querySelectorAll('[data-admin-credential]').forEach(function(node){node.hidden=!status.isAdmin;node.querySelectorAll('input').forEach(function(input){input.disabled=!status.isAdmin;});});document.querySelectorAll('[data-judge-credential]').forEach(function(node){node.hidden=status.isAdmin;node.querySelector('input').disabled=status.isAdmin;});}
    async function refresh(){
      status=requireSuccess(await rpc('getAccountSecurityStatus',[actor]));actor=status.actor;saveActor(actor);
      profile.textContent=actor.name+' · '+(status.isAdmin?'관리자':'운영 계정');document.getElementById('mfa-state').textContent=status.enabled?'사용 중 · 복구 코드 '+status.recoveryCodesRemaining+'개 남음':'미등록 · 기존 로그인 유지';
      document.getElementById('mfa-key-warning').hidden=status.configured;begin.hidden=status.enabled||!status.configured;manage.hidden=!status.enabled;document.getElementById('mfa-manage-details').hidden=!status.enabled;document.getElementById('mfa-enroll-credentials').hidden=!status.reauthenticationRequired;setCredentialsVisibility();
      document.getElementById('security-backup-link').hidden=!status.isAdmin;
      if(status.isAdmin){var audit=await rpc('getAccountSecurityEvents',[actor]);if(audit.success){document.getElementById('security-events-section').hidden=false;var tbody=document.getElementById('security-events');tbody.replaceChildren();var labels={MFA_ENABLED:'인증 앱 등록',MFA_DISABLED:'인증 앱 해제',MFA_LOGIN_SUCCESS:'2단계 인증 로그인',MFA_RECOVERY_LOGIN:'복구 코드 로그인',MFA_RECOVERY_ROTATED:'복구 코드 재발급',MFA_ENROLLMENT_STARTED:'인증 앱 등록 시작',MFA_VERIFICATION_FAILED:'2단계 인증 실패',ADMIN_LOGIN_FAILED:'관리자 인증 실패',ADMIN_ALL_BACKUP_STARTED:'전체 백업 시작',ADMIN_ALL_BACKUP_COMPLETED:'전체 백업 자료 수집 완료'};audit.events.forEach(function(item){var tr=document.createElement('tr');[labels[item.action]||item.action,String(item.count)+'건',new Date(item.lastAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})].forEach(function(value){var td=document.createElement('td');td.textContent=value;tr.appendChild(td);});tbody.appendChild(tr);});if(!audit.events.length){var tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.textContent='최근 보안 활동이 없습니다.';tr.appendChild(td);tbody.appendChild(tr);}}}
    }
    if(!actor){message('먼저 본인의 운영 계정으로 로그인해주세요. 관리자는 운영센터, 심사위원·팀장은 평가 로그인에서 접속할 수 있습니다.',true);return;}
    try{await refresh();message('본인이 등록한 경우에만 다음 로그인부터 2단계 인증이 적용됩니다. 다른 계정에는 강제 적용하지 않습니다.');}catch(e){message(e.message,true);return;}
    begin.onsubmit=async function(event){event.preventDefault();var button=begin.querySelector('button');button.disabled=true;try{var input=credentials(begin);input.useRecentLogin=!status.reauthenticationRequired;var response=await rpc('beginMfaEnrollment',[input,actor]);if(response?.code==='MFA_REAUTH_REQUIRED'){status.reauthenticationRequired=true;document.getElementById('mfa-enroll-credentials').hidden=false;message(response.message,true);return;}pending=requireSuccess(response);begin.reset();begin.hidden=true;confirm.hidden=false;var key=document.getElementById('mfa-enrollment-secret');key.textContent=pending.secret;document.getElementById('mfa-open-app').href=pending.otpauthUri;if(window.QRCode)await QRCode.toCanvas(document.getElementById('mfa-enrollment-qr'),pending.otpauthUri,{width:240,margin:2});document.getElementById('mfa-enrollment-code').focus();message('QR을 스캔하고 인증 앱에 보이는 6자리 번호를 입력하면 연결이 끝납니다.');}catch(e){message(e.message,true);}finally{button.disabled=false;}};
    confirm.onsubmit=async function(event){
      event.preventDefault();if(!pending)return;
      var button=confirm.querySelector('[type=submit]'),cancel=document.getElementById('mfa-enrollment-cancel');
      if(button.disabled)return;button.disabled=cancel.disabled=true;
      try{
        var result=requireSuccess(await rpc('completeMfaEnrollment',[{challengeToken:pending.challengeToken,code:confirm.elements.code.value},actor]));
        actor=result.actor;saveActor(actor);pending=null;confirm.reset();confirm.hidden=true;
        document.getElementById('mfa-enrollment-secret').textContent='';document.getElementById('mfa-open-app').href='#';
        var canvas=document.getElementById('mfa-enrollment-qr');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
        await showRecoveryCodes(result.recoveryCodes);await refresh();
        message('인증 앱 연결을 완료했습니다. 다음 로그인부터 6자리 번호를 함께 입력해주세요.');
      }catch(e){message(e.message,true);}finally{button.disabled=cancel.disabled=false;}
    };
    document.getElementById('mfa-copy-secret').onclick=async function(){try{await navigator.clipboard.writeText(pending?.secret||'');message('설정키를 복사했습니다. 인증 앱의 직접 입력에 붙여넣어주세요.');}catch{message('설정키를 직접 선택해 복사해주세요.',true);}};
    document.getElementById('mfa-qr-expand').onclick=function(){
      if(!pending)return;var modal=dialog('인증 앱 연결 QR');
      text(modal,'다른 기기의 인증 앱으로 스캔해주세요. 같은 휴대폰에서는 “인증 앱 열기”나 설정키 복사를 사용합니다.');
      var canvas=document.createElement('canvas'),source=document.getElementById('mfa-enrollment-qr');canvas.width=source.width;canvas.height=source.height;canvas.className='kcl-mfa-qr kcl-mfa-qr-large';canvas.getContext('2d').drawImage(source,0,0);modal.appendChild(canvas);
      var close=document.createElement('button');close.type='button';close.textContent='닫기';modal.appendChild(close);
      function cleanup(){canvas.width=canvas.height=0;modal.close();modal.remove();document.getElementById('mfa-qr-expand').focus();}
      close.onclick=cleanup;modal.addEventListener('cancel',function(event){event.preventDefault();cleanup();});modal.showModal();close.focus();
    };
    document.getElementById('mfa-enrollment-cancel').onclick=async function(){var current=pending;pending=null;confirm.reset();confirm.hidden=true;document.getElementById('mfa-enrollment-secret').textContent='';document.getElementById('mfa-open-app').href='#';var canvas=document.getElementById('mfa-enrollment-qr');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);begin.hidden=false;try{if(current)requireSuccess(await rpc('cancelMfaEnrollment',[{challengeToken:current.challengeToken},actor]));message('연결을 취소했습니다. 기존 로그인은 그대로 이용할 수 있습니다.');}catch{message('연결 창을 닫았습니다. 등록 요청은 5분 후 만료되며, 인증 앱 등록은 완료되지 않았습니다.');}};
    manage.addEventListener('submit',async function(event){event.preventDefault();var intent=event.submitter?.value||'recovery',disable=intent==='disable';if(disable&&!window.confirm('2단계 인증을 해제할까요? 이전 세션은 만료됩니다. 새 장치를 연결하려면 해제 후 인증 앱을 다시 등록해주세요.'))return;var buttons=manage.querySelectorAll('button');buttons.forEach(function(button){button.disabled=true;});try{var input=Object.assign(credentials(manage),{code:manage.elements.code.value,useRecovery:manage.elements.useRecovery.checked}),result=requireSuccess(await rpc(disable?'disableAccountMfa':'changeMfaRecoveryCodes',[input,actor]));actor=result.actor;saveActor(actor);manage.reset();if(result.recoveryCodes)await showRecoveryCodes(result.recoveryCodes);await refresh();message(result.message);}catch(e){message(e.message,true);}finally{buttons.forEach(function(button){button.disabled=false;});}});
  }
  window.KCLAccount={rpc:rpc,completeLogin:completeLogin,savedActor:savedActor,saveActor:saveActor,showRecoveryCodes:showRecoveryCodes};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountPage);else mountPage();
})();
