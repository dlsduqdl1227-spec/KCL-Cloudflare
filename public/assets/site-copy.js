(function(){
  'use strict';
  const revision=new URLSearchParams(location.search).get('appearance');
  function read(target){
    const url=new URL('/api/site-copy',location.origin);
    url.searchParams.set('target',target);
    if(/^[a-f0-9-]{36}$/.test(revision||''))url.searchParams.set('v',revision);
    return fetch(url,{credentials:'omit'}).then(response=>response.ok?response.json():null).catch(()=>null);
  }
  window.KCLSiteCopy=Object.freeze({read});
  const title=document.getElementById('home-title'),description=document.getElementById('home-description');
  if(!title||!description)return;
  const defaultTitle=title.textContent,defaultDescription=description.textContent;
  function refresh(){
    read('home').then(copy=>{
      if(!copy)return;
      title.textContent=typeof copy.title==='string'&&copy.title?copy.title:defaultTitle;
      description.textContent=typeof copy.description==='string'&&copy.description?copy.description:defaultDescription;
    }); // The built-in menu remains usable if this optional read fails.
  }
  refresh();
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
})();
