(function(){
  'use strict';
  const query=new URLSearchParams(location.search),home=document.body.classList.contains('kcl-home');
  const target=home?'home':window.KCLCompetitions?.get(query.get('comp'))?.code;
  if(!target)return;
  const url=new URL('/api/site-copy',location.origin);
  url.searchParams.set('target',target);
  const revision=query.get('appearance');
  if(/^[a-f0-9-]{36}$/.test(revision||''))url.searchParams.set('v',revision);
  const title=document.getElementById(home?'home-title':'portal-title');
  const description=document.getElementById(home?'home-description':'portal-description');
  const defaultTitle=title.textContent,defaultDescription=description.textContent;
  function refresh(){
    fetch(url,{credentials:'omit'}).then(response=>response.ok?response.json():null).then(copy=>{
      if(!copy)return;
      title.textContent=typeof copy.title==='string'&&copy.title?copy.title:defaultTitle;
      description.textContent=typeof copy.description==='string'&&copy.description?copy.description:defaultDescription;
    }).catch(()=>{}); // The built-in menu remains usable if this optional read fails.
  }
  refresh();
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
})();
