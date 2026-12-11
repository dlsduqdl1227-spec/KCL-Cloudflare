/* Step navigation is presentation only. The original controls and submit
   handlers are kept in the DOM, including while another step is displayed. */
(function(){
  'use strict';
  const plans={
    evalKbc:{target:'kbc-num',submit:'button[onclick="kbcSubmit()"]',steps:[
      ['entry','참가자'],['service','서비스'],['espresso','에스프레소'],['signature','시그니처'],
      ['equipment','기물 운용'],['comment','코멘트'],['finish','시간·제출']]},
    evalMob:{target:'mob-num',submit:'#mob-submit-btn',steps:[
      ['entry','참가자'],['technical','테크니컬'],['brewing','브루잉 센서리'],
      ['signature','시그니처'],['comment','코멘트'],['time','시연시간'],['finish','제출 확인']]},
    evalKcac:{target:'kcac-num',submit:'button[onclick="kcacSubmitAll()"]',steps:[
      ['entry','참가자·컵 배정'],['cup','컵 평가'],['finish','통합 확인·제출']]},
    evalMoc:{target:'moc-player-num',submit:'#moc-submit-btn',steps:[
      ['entry','참가자'],['session1','세션 1'],['session2','세션 2'],['answers','답안지 확인'],['finish','시간·제출']]},
    evalKtcc:{target:'ktcc-team-num',submit:'#ktcc-submit-btn',steps:[
      ['entry','평가 대상 팀'],['sessions','세션 1·2·3'],['finish','시간·서명 제출']]}
  };
  const states=new WeakMap();
  const media=window.matchMedia('(max-width:760px) and (any-pointer:coarse)');
  const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;};
  const makeButton=(cls,text)=>{const el=make('button',cls,text);el.type='button';return el;};
  const visibleByRole=(node,form)=>{
    for(let el=node;el&&el!==form;el=el.parentElement){
      if(el.hidden||el.style.display==='none'||el.classList.contains('hidden'))return false;
      if(!el.hasAttribute('data-eval-step-off')&&getComputedStyle(el).display==='none')return false;
    }
    return true;
  };
  const targetKey=state=>{
    const day=state.form.querySelector('#kbc-main-day')?.value||'';
    return [state.form.dataset.evaluationRound,day,state.target?.value].join(':');
  };
  const stepsFor=state=>state.parts.filter(part=>part.nodes.some(node=>visibleByRole(node,state.form)));
  const unopened=state=>state.available.filter(part=>!state.opened.has(part.key));
  const canUse=state=>(media.matches||(window.KCLRolePreviewFrame&&innerWidth<=760))&&state.form.classList.contains('active');
  function announce(state,text){state.message.textContent=text||'';state.message.hidden=!text;}
  function closeList(state){
    state.list.hidden=true;
    state.toggle.setAttribute('aria-expanded','false');
  }
  function update(state,reset=false){
    const enabled=canUse(state);
    state.nav.hidden=!enabled;
    if(!enabled){delete state.form.dataset.evalView;state.footer.hidden=true;return;}
    state.form.dataset.evalView=state.all?'all':'steps';
    state.nav.dataset.view=state.form.dataset.evalView;
    const key=targetKey(state);
    if(reset||state.targetKey!==key){
      state.targetKey=key;state.current=state.parts[0];state.opened.clear();
      if(!state.all)state.content.scrollTop=0;
      announce(state,'');
    }
    state.available=stepsFor(state);
    if(state.all){state.footer.hidden=true;closeList(state);return;}
    const selectedBefore=state.current;
    if(!state.available.includes(state.current)){
      const index=state.parts.indexOf(state.current);
      state.current=state.available.find(part=>state.parts.indexOf(part)>=index)||state.available[0];
    }
    if(state.current)state.opened.add(state.current.key);
    for(const part of state.parts)for(const node of part.nodes)
      node.toggleAttribute('data-eval-step-off',part!==state.current);
    state.footer.hidden=!state.available.length;
    const index=state.available.indexOf(state.current);
    state.position.textContent=index<0?'':(index+1)+' / '+state.available.length;
    state.title.textContent=state.current?.title||'평가 항목';
    state.toggle.textContent='항목 목록';
    state.previous.disabled=index<=0;
    const next=state.available[index+1];
    state.next.disabled=index<0||(!next&&!submitButton(state));
    state.next.textContent=next?'다음 · '+next.title:(unopened(state).length?'미확인 항목 보기':'제출 확인');
    for(const part of state.parts){
      part.button.hidden=!state.available.includes(part);
      part.button.toggleAttribute('data-current',part===state.current);
      if(part===state.current)part.button.setAttribute('aria-current','step');
      else part.button.removeAttribute('aria-current');
      part.status.textContent=part===state.current?'현재':state.opened.has(part.key)?'열어봄':'미확인';
    }
    if(selectedBefore!==state.current&&state.current)state.content.scrollTop=0;
  }
  function select(state,part){
    if(!part||!state.available.includes(part))return;
    const changed=part!==state.current;
    state.current=part;closeList(state);
    announce(state,'');
    update(state);
    if(changed){
      state.content.scrollTop=0;
      if(metaIsKcacCup(state,part)&&typeof window.requestKcacGuideDraw_==='function')window.requestKcacGuideDraw_();
    }
  }
  function metaIsKcacCup(state,part){return state.form.id==='evalKcac'&&part.key==='cup';}
  function submitButton(state){
    return Array.from(state.form.querySelectorAll(state.plan.submit)).find(button=>
      !button.disabled&&visibleByRole(button,state.form)&&button.getClientRects().length);
  }
  function firstUnopened(state){
    const missing=unopened(state);
    if(!missing.length)return false;
    select(state,missing[0]);
    announce(state,'제출 전에 아직 열지 않은 항목을 확인해주세요.');
    return true;
  }
  function changeView(state,all){
    state.all=all;
    // The one unsplit scroll view remains available whenever it is preferred.
    for(const part of state.parts)for(const node of part.nodes)node.removeAttribute('data-eval-step-off');
    update(state);
    if(all){
      const node=state.current?.nodes.find(item=>visibleByRole(item,state.form));
      if(node)state.content.scrollTop=Math.max(0,state.content.scrollTop+node.getBoundingClientRect().top-state.content.getBoundingClientRect().top-10);
    }else state.content.scrollTop=0;
  }
  function build(form,plan){
    const content=form.querySelector('.eval-content');
    if(!content)return null;
    const state={form,plan,content,target:document.getElementById(plan.target),opened:new Set(),available:[],parts:[],all:false};
    const nav=make('nav','evaluation-flow');nav.setAttribute('aria-label','단계별 평가');
    const strip=make('div','evaluation-flow-strip');
    const location=make('div','evaluation-flow-location');location.setAttribute('role','status');
    const position=make('span','evaluation-flow-position'),title=make('strong',null);
    location.append(position,title);
    const toggle=makeButton('evaluation-flow-toggle','항목 목록');
    const toSteps=makeButton('evaluation-flow-to-steps','단계별 보기');
    const list=make('div','evaluation-flow-list');list.id=form.id+'-flow-list';
    toggle.setAttribute('aria-controls',list.id);closeList({list,toggle});
    const message=make('p','evaluation-flow-message');message.setAttribute('role','status');message.hidden=true;
    strip.append(location,toggle,toSteps);
    nav.append(strip,list,message);
    const footer=make('nav','evaluation-flow-footer');footer.setAttribute('aria-label','이전·다음 평가 단계');
    const previous=makeButton('evaluation-flow-previous','이전'),next=makeButton('evaluation-flow-next','다음');
    footer.append(previous,next);
    Object.assign(state,{nav,list,toggle,position,title,message,footer,previous,next});
    for(const [key,partTitle] of plan.steps){
      const nodes=Array.from(content.querySelectorAll('[data-eval-step="'+key+'"]'));
      if(!nodes.length)continue;
      const button=makeButton('evaluation-flow-choice','');
      const status=make('small',null,'미확인');
      button.append(make('strong',null,partTitle),status);
      const part={key,title:partTitle,nodes,button,status};
      button.addEventListener('click',()=>{select(state,part);toggle.focus({preventScroll:true});});
      state.parts.push(part);list.appendChild(button);
    }
    const toAll=makeButton('evaluation-flow-to-all','전체 평가표 보기');list.appendChild(toAll);
    toAll.addEventListener('click',()=>changeView(state,true));
    toSteps.addEventListener('click',()=>changeView(state,false));
    toggle.addEventListener('click',()=>{
      list.hidden=!list.hidden;
      toggle.setAttribute('aria-expanded',String(!list.hidden));
    });
    nav.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!list.hidden){closeList(state);toggle.focus({preventScroll:true});event.stopPropagation();}
    });
    previous.addEventListener('click',()=>select(state,state.available[state.available.indexOf(state.current)-1]));
    next.addEventListener('click',()=>{
      const part=state.available[state.available.indexOf(state.current)+1];
      if(part)select(state,part);
      else if(!firstUnopened(state))submitButton(state)?.click();
    });
    form.addEventListener('click',event=>{
      if(state.all||!canUse(state)||!event.target.closest?.(plan.submit))return;
      if(firstUnopened(state)){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    const checkTarget=()=>{if(canUse(state)&&state.targetKey!==targetKey(state))update(state);};
    form.addEventListener('change',checkTarget);
    form.addEventListener('input',checkTarget);
    form.addEventListener('click',event=>{
      if(event.target.closest?.('#moc-target-nav,#ktcc-target-nav'))queueMicrotask(checkTarget);
    });
    form.insertBefore(nav,content);form.appendChild(footer);
    const observer=new MutationObserver(()=>{
      if(!canUse(state)||state.all)return;
      const visible=stepsFor(state);
      if(state.targetKey!==targetKey(state)||visible.length!==state.available.length||
        visible.some((part,index)=>part!==state.available[index]))update(state);
    });
    const guards=new Set();
    for(const part of state.parts)for(const node of part.nodes)
      for(let el=node;el&&el!==content;el=el.parentElement)guards.add(el);
    for(const guard of guards)observer.observe(guard,{attributes:true,attributeFilter:['class','style','hidden']});
    media.addEventListener('change',()=>update(state));
    return state;
  }
  function install(form){
    if(!plans[form.id]||new URLSearchParams(location.search).get('paperEntry')==='1')return;
    let state=states.get(form);
    if(!state){state=build(form,plans[form.id]);if(!state)return;states.set(form,state);}
    closeList(state);update(state,true);
  }
  function revealInput(node){
    const section=node?.closest('[data-eval-step]'),state=section&&states.get(section.closest('.eval-wrap'));
    if(state&&!state.all&&canUse(state)){
      update(state);select(state,state.available.find(part=>part.nodes.includes(section)));
    }
  }
  window.KCLMobileScoreFlow=Object.freeze({install,revealInput});
})();
