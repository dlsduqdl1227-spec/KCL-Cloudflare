/* Decorative only: never delay a link, focus a control or touch a draft. */
(function(){
  'use strict';
  if(window.top!==window)return; // The embedded paper-entry sheet keeps its own lifecycle.
  var root=document.documentElement;
  var reduced=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};
  var routes=new Set(['/','/competition/','/assessment/','/debriefing/','/admin/','/account/','/registry/','/kcr-class/','/security/','/camera/']);
  var pendingTimer,viewTimer,enteringView;
  function activeView(){
    return document.querySelector('.eval-wrap.active,.panel.active')||document.querySelector('main');
  }
  function stopPending(){
    clearTimeout(pendingTimer);
    root.classList.remove('kcl-page-pending');
  }
  function clearReveal(){
    clearTimeout(viewTimer);
    if(enteringView){enteringView.classList.remove('kcl-view-entering');enteringView=null;}
  }
  function begin(){
    if(reduced.matches||root.classList.contains('kcl-page-pending'))return;
    root.classList.add('kcl-page-pending');
    // Even a cancelled or unusually slow navigation must leave the page usable.
    pendingTimer=setTimeout(stopPending,4200);
  }
  function reveal(view,previous){
    if(!view||view===previous||view===enteringView||reduced.matches||root.classList.contains('kcl-home-intro'))return;
    clearReveal();
    enteringView=view;
    view.classList.add('kcl-view-entering');
    viewTimer=setTimeout(clearReveal,280);
  }
  function linkedPage(anchor){
    if(!anchor||anchor.hasAttribute('download')||(anchor.target&&anchor.target.toLowerCase()!=='_self'))return false;
    var url;
    try{url=new URL(anchor.href,location.href);}catch(e){return false;}
    if(url.origin!==location.origin||!/^https?:$/.test(url.protocol))return false;
    if(url.pathname===location.pathname&&url.search===location.search)return false;
    var path=url.pathname.replace(/\/index\.html$/,'/');
    return routes.has(path.endsWith('/')?path:path+'/');
  }
  document.addEventListener('click',function(event){
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    var anchor=event.target.closest&&event.target.closest('a[href]');
    if(linkedPage(anchor))begin();
  });
  window.addEventListener('pagehide',function(){stopPending();clearReveal();});
  window.addEventListener('pageshow',function(event){
    stopPending();
    if(event.persisted)reveal(activeView());
  });
  if(reduced.addEventListener)reduced.addEventListener('change',function(event){
    if(event.matches){stopPending();clearReveal();}
  });
  window.KCLPageMotion=Object.freeze({activeView:activeView,begin:begin,reveal:reveal});
  reveal(activeView());
})();
