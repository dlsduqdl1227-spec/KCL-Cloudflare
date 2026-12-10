/* Jump to the original form sections. Nothing is re-rendered, hidden or reset
   when moving between sections, so drafts, scores and locks remain in place. */
(function(){
  'use strict';
  var regions={
    evalKbc:[['참가자','#kbc-participant-select,#kbc-num'],['서비스','#kbc-service-block'],['에스프레소','#kbc-sensory-block'],['시그니처','#kbc-sig-block'],['기물 운용','#kbc-machine-block'],['코멘트','#kbc-comment-reference'],['시간·제출','#kbc-finish-check']],
    evalMob:[['참가자','#mob-participant-select,#mob-num'],['테크니컬','#mob-tech-block'],['센서리','#mob-sensory-block'],['시그니처','#mob-sig-block'],['코멘트','#mob-comment-section'],['제출','#mob-submit-btn']],
    evalKcac:[['참가자','#kcac-participant-select,#kcac-num'],['사진·가이드','#kcac-cup-title'],['점수·태그','#kcac-attrs'],['코멘트','#kcac-comment-reference']],
    evalMoc:[['참가자','#moc-player-num'],['세션 1','#moc-section1-cups'],['세션 2','#moc-section2-cups'],['시간·제출','#moc-end-time']],
    evalKtcc:[['참가 팀','#ktcc-team-num'],['세션 1','#ktcc-s1-theme'],['세션 2','#ktcc-s2-theme'],['세션 3','#ktcc-s3-theme'],['시간·제출','#ktcc-end-min']]
  };
  var stateByForm=new WeakMap();
  function visible(node){return node&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';}
  function expose(state){
    state.buttons.forEach(function(item){item.button.hidden=!item.targets.some(visible);});
    state.nav.hidden=state.buttons.filter(function(item){return !item.button.hidden;}).length<2;
  }
  function select(state,item){
    state.buttons.forEach(function(other){
      if(other===item)other.button.setAttribute('aria-current','location');
      else other.button.removeAttribute('aria-current');
    });
  }
  function install(form){
    var parts=regions[form.id],content=form.querySelector('.eval-content');
    if(!parts||!content||new URLSearchParams(location.search).get('paperEntry')==='1')return;
    var state=stateByForm.get(form);
    if(!state){
      var nav=document.createElement('nav');nav.className='evaluation-section-navigation';nav.setAttribute('aria-label','평가 항목 바로가기');
      state={nav:nav,buttons:[]};
      parts.forEach(function(part){
        var targets=Array.from(content.querySelectorAll(part[1]));if(!targets.length)return;
        var button=document.createElement('button');button.type='button';
        button.textContent=part[0];button.dataset.evaluationSection=targets[0].id;
        button.setAttribute('aria-controls',targets.map(function(target){return target.id;}).join(' '));
        var item={button:button,targets:targets};
        button.addEventListener('click',function(){
          var target=targets.find(visible);if(!target)return;
          select(state,item);
          var start=content.getBoundingClientRect().top;
          // The evaluation is in its own scroll container. Do not move the
          // page, zoom the mobile viewport, or focus a time/score input.
          content.scrollTop=Math.max(0,content.scrollTop+target.getBoundingClientRect().top-start-12);
        });
        nav.appendChild(button);state.buttons.push(item);
      });
      form.insertBefore(nav,content);
      stateByForm.set(form,state);
      var update=new MutationObserver(function(){if(form.classList.contains('active'))expose(state);});
      var targets=new Set();
      state.buttons.forEach(function(item){
        item.targets.forEach(function(target){
          for(var el=target;el&&el!==content;el=el.parentElement)targets.add(el);
        });
      });
      targets.forEach(function(el){update.observe(el,{attributes:true,attributeFilter:['style','hidden','class']});});
    }
    expose(state);
    select(state,state.buttons.find(function(item){return !item.button.hidden;}));
    requestAnimationFrame(function(){if(form.classList.contains('active'))expose(state);});
  }
  window.KCLEvaluationNavigation=Object.freeze({install:install});
})();
