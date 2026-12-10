(function(){
  'use strict';
  const get=id=>document.getElementById(id);
  const params=new URLSearchParams(location.search),view=params.get('view')||'manage',actor=KCLAccount.savedActor();
  const paths=new Set(['/assessment/','/admin/','/registry/']);
  function nextPage(){
    try{
      const u=new URL(params.get('next')||((view==='manage'||view==='admin')?'/admin/':'/assessment/'),location.origin);
      if(u.origin===location.origin&&paths.has(u.pathname))return u.pathname+u.search;
    }catch{}
    return view==='manage'||view==='admin'?'/admin/':'/assessment/';
  }
  const home=nextPage(),status=get('account-status'),title=get('account-title'),intro=get('account-intro');
  get('account-back').href=home;get('account-finish-link').href=home;
  function statusAt(node,value='',error=false){node.textContent=value;node.dataset.error=String(error);}
  async function rpc(action,...args){
    const r=await KCLAccount.rpc(action,args);
    if(!r?.success)throw new Error(r?.message||'연결을 확인한 뒤 다시 시도해주세요.');
    return r;
  }
  async function busy(form,run,notice){
    const button=form.querySelector('button[type=submit]');
    if(button.disabled)return;
    button.disabled=true;form.setAttribute('aria-busy','true');
    const keep=button.textContent;button.textContent='처리 중…';statusAt(notice);
    try{await run();}catch(error){statusAt(notice,error.message||'요청을 처리하지 못했습니다.',true);}
    finally{button.disabled=false;button.textContent=keep;form.removeAttribute('aria-busy');}
  }
  function verifyPage(own){
    const labels={
      signup:['회원가입','이메일과 휴대폰 번호를 입력하세요. 문자로 본인을 확인한 뒤 관리자가 승인하면 로그인할 수 있습니다.','가입 요청'],
      team:['기존 팀장 등록','명단에 등록된 이름과 번호로 본인을 확인하면 기존 대회 권한이 새 아이디에 연결됩니다.','팀장 아이디 등록'],
      admin:['관리자 아이디 등록','현재 로그인한 관리자의 등록 휴대폰으로 본인을 확인합니다.','관리자 아이디 등록'],
      reset:['비밀번호 찾기','이메일 아이디와 등록 휴대폰을 확인한 뒤 새 비밀번호를 설정할 수 있습니다.','비밀번호 변경']
    };
    const mode=labels[view];
    if(!mode){statusAt(status,'요청하신 화면을 찾을 수 없습니다.',true);return;}
    title.textContent=mode[0];intro.textContent=mode[1];statusAt(status);
    if(view==='admin'&&(!own||own.role!=='admin'||own.enrolled)){
      statusAt(status,own?.enrolled?'이미 이메일 아이디가 등록되어 있습니다.':'먼저 운영센터에서 관리자로 로그인해주세요.',true);return;
    }
    const request=get('account-request'),confirm=get('account-confirm'),verify=get('account-verify');
    verify.hidden=false;
    const fromTeamSession=view==='team'&&own?.role==='team'&&!own.enrolled;
    const askName=view==='team'&&!fromTeamSession,askPhone=view!=='admin'&&!fromTeamSession;
    if(fromTeamSession)intro.textContent=own.name+' 팀장의 등록 휴대폰으로 본인을 확인합니다. 대회 권한은 그대로 유지됩니다.';
    get('account-name-row').hidden=!askName;request.elements.name.required=askName;request.elements.name.disabled=!askName;
    get('account-phone-row').hidden=!askPhone;request.elements.phone.required=askPhone;request.elements.phone.disabled=!askPhone;
    let challenge='';
    get('account-confirm-button').textContent=mode[2];
    request.onsubmit=event=>{
      event.preventDefault();
      void busy(request,async()=>{
        const result=await rpc('requestOperatorAccountSms',{
          mode:view,email:request.elements.email.value,phone:KCLPhone.digits(request.elements.phone.value),name:request.elements.name.value
        },view==='admin'||fromTeamSession?actor:null);
        challenge=result.challengeToken;
        request.hidden=true;confirm.hidden=false;confirm.reset();
        statusAt(status,result.message);confirm.elements.code.focus();
      },status);
    };
    confirm.onsubmit=event=>{
      event.preventDefault();
      void busy(confirm,async()=>{
        if(confirm.elements.password.value!==confirm.elements.repeat.value)throw new Error('새 비밀번호가 서로 다릅니다.');
        const result=await rpc('completeOperatorAccountSms',{
          challengeToken:challenge,code:confirm.elements.code.value,password:confirm.elements.password.value
        },view==='admin'?actor:null);
        confirm.reset();request.reset();confirm.hidden=true;challenge='';
        statusAt(status,result.message||'새 계정을 등록했습니다.');
        if(result.judgeToken){
          KCLAccount.saveActor(result);location.replace(view==='admin'?'/account/?view=manage':home);return;
        }
        get('account-done').hidden=false;
        get('account-finish-link').focus();
      },status);
    };
    get('account-request-again').onclick=()=>{
      if(confirm.getAttribute('aria-busy')==='true')return;
      challenge='';confirm.reset();confirm.hidden=true;request.hidden=false;statusAt(status);request.elements.email.focus();
    };
  }
  async function managePage(){
    title.textContent='계정 관리';intro.textContent='가입을 승인하고 이메일 로그인 계정을 관리합니다.';
    if(!actor){statusAt(status,'운영센터에서 관리자로 로그인해주세요.',true);return;}
    const own=await rpc('getOwnOperatorAccount',actor);
    if(own.role!=='admin'){statusAt(status,'가입 승인과 계정 관리는 전체 관리자만 사용할 수 있습니다.',true);return;}
    statusAt(status);get('account-manage').hidden=false;
    get('account-current').textContent=own.name+' · '+(own.email||'이메일 아이디 미등록');
    get('account-enroll-link').hidden=own.enrolled;
    const switchCard=get('account-activate'),switchForm=get('account-activate-form');
    switchCard.hidden=!own.systemAdmin||!own.enrolled||own.cutover;
    if(own.cutover)statusAt(get('account-activate-status'),'이메일 로그인 전환 완료 · 이전 공통 보안번호 미사용');
    switchForm.onsubmit=event=>{
      event.preventDefault();
      void busy(switchForm,async()=>{
        const result=await rpc('activateOperatorAccountLogin',{currentPassword:switchForm.elements.password.value},actor);
        switchForm.reset();switchCard.hidden=true;statusAt(get('account-activate-status'),result.message);
      },get('account-activate-status'));
    };
    let state='pending',page=0,rows=[],serial=0,resetTarget=null,selected=new Set(),approving=false;
    const list=get('account-list'),listStatus=get('account-list-status'),all=get('account-select-all'),approve=get('account-approve');
    const prev=get('account-prev'),next=get('account-next'),selection=get('account-selection');
    const dialog=get('account-reset-dialog'),resetForm=get('account-reset-form'),resetStatus=get('account-reset-status');
    function node(tag,textValue,className){
      const element=document.createElement(tag);
      if(textValue)element.textContent=textValue;
      if(className)element.className=className;
      return element;
    }
    function refreshSelection(){
      const possible=rows.filter(row=>row.canApprove).length;
      all.disabled=!possible||approving;all.checked=!!possible&&selected.size===possible;
      all.indeterminate=selected.size>0&&selected.size<possible;
      approve.disabled=approving||!selected.size;
      approve.textContent=selected.size?selected.size+'건 승인':'선택 승인';
      list.querySelectorAll('[data-account-check]').forEach(box=>{
        box.checked=selected.has(box.value);box.disabled=!rows.find(row=>row.id===box.value)?.canApprove||approving;
      });
    }
    function editPassword(row){
      resetTarget=row.id;resetForm.reset();statusAt(resetStatus);
      get('account-reset-target').textContent=(row.name||'')+' · '+row.email;
      dialog.showModal();resetForm.elements.current.focus();
    }
    get('account-reset-close').onclick=()=>{if(resetForm.getAttribute('aria-busy')!=='true')dialog.close();};
    dialog.addEventListener('cancel',event=>{if(resetForm.getAttribute('aria-busy')==='true')event.preventDefault();});
    dialog.addEventListener('close',()=>{resetForm.reset();resetTarget=null;});
    resetForm.onsubmit=event=>{
      event.preventDefault();
      if(!resetTarget)return;
      void busy(resetForm,async()=>{
        const result=await rpc('resetOperatorAccountPassword',{accountId:resetTarget,currentPassword:resetForm.elements.current.value,newPassword:resetForm.elements.temp.value},actor);
        dialog.close();await loadList(result.message);
      },resetStatus);
    };
    function render(){
      selection.hidden=state!=='pending';
      const content=rows.map(row=>{
        const li=node('li','',''+(state==='pending'?'needs-approval':''));
        const box=node(state==='pending'?'label':'div','','row-copy');
        const contact=node('small','','account-row-contact');
        contact.append(node('span',row.email),node('span',KCLPhone.format(row.phone),'account-row-phone'));
        box.append(node('strong',row.name||'명단 연결 필요'),contact);
        if(state==='pending')box.append(node('small',row.canApprove?'등록 확인 · '+row.access:'동일한 연락처의 등록 명단을 확인해주세요.'));
        else if(row.mustChange)box.append(node('small','다음 로그인에서 비밀번호 변경 필요'));
        if(state==='pending'){
          const check=node('input');check.type='checkbox';check.value=row.id;check.id='approve-'+row.id;
          check.dataset.accountCheck='1';box.htmlFor=check.id;
          check.onchange=()=>{if(check.checked)selected.add(row.id);else selected.delete(row.id);refreshSelection();};
          li.append(check,box);
        }else{
          li.append(box);
          if(row.canReset){
            const button=node('button','비밀번호 재설정','kcl-account-secondary');button.type='button';
            button.setAttribute('aria-label',(row.name||row.email)+' 비밀번호 재설정');button.onclick=()=>editPassword(row);li.append(button);
          }
        }
        return li;
      });
      list.replaceChildren(...(content.length?content:[node('li',state==='pending'?'승인 대기 중인 계정이 없습니다.':'등록된 계정이 없습니다.','empty')]));
      refreshSelection();
    }
    async function loadList(message){
      const generation=++serial;
      selected.clear();rows=[];render();prev.disabled=next.disabled=true;statusAt(listStatus,'불러오는 중…');
      try{
        const result=await rpc('getOperatorAccountRequests',{state,page},actor);
        if(generation!==serial)return;
        rows=result.rows;render();prev.disabled=page===0;next.disabled=!result.hasNext;
        statusAt(listStatus,message||((page+1)+'페이지 · '+rows.length+'개'));
      }catch(error){if(generation===serial)statusAt(listStatus,error.message,true);}
    }
    document.querySelectorAll('[data-account-tab]').forEach(tab=>{
      tab.onclick=()=>{
        if(approving||tab.dataset.accountTab===state)return;
        state=tab.dataset.accountTab;page=0;
        document.querySelectorAll('[data-account-tab]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn===tab)));
        void loadList();
      };
    });
    all.onchange=()=>{selected=new Set(all.checked?rows.filter(row=>row.canApprove).map(row=>row.id):[]);refreshSelection();};
    approve.onclick=async()=>{
      if(approving||!selected.size)return;
      approving=true;const ids=[...selected];refreshSelection();statusAt(listStatus,'승인 중…');
      try{
        const result=await rpc('approveOperatorAccountRequests',{ids},actor);
        if(rows.length===ids.length&&page>0)page--;
        await loadList(result.message);
      }catch(error){statusAt(listStatus,error.message,true);}
      finally{approving=false;refreshSelection();}
    };
    prev.onclick=()=>{if(!approving&&page>0){page--;void loadList();}};
    next.onclick=()=>{if(!approving){page++;void loadList();}};
    await loadList();
  }
  (async()=>{
    if(view==='manage'){await managePage();return;}
    const own=(view==='admin'||view==='team')&&actor?await rpc('getOwnOperatorAccount',actor).catch(()=>null):null;
    verifyPage(own);
  })().catch(error=>statusAt(status,error.message,true));
})();
