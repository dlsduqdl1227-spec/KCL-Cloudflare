(function () {
  'use strict';
  var raw=new URLSearchParams(location.search).get('comp'),c=KCLCompetitions.get(raw);
  if(!c)return;
  function byId(id){return document.getElementById(id);}
  document.title=c.code+' · 대회 메뉴 · 코리아커피리그';
  byId('portal-heading').dataset.kclCode=c.code;
  byId('portal-emblem').hidden=false;
  byId('portal-logo').src='/assets/logos/'+c.logo;
  var code=byId('portal-code');code.textContent=c.code;code.hidden=false;
  byId('portal-title').textContent=c.label;
  byId('portal-description').textContent=c.name;
  byId('portal-judge').href=KCLCompetitions.entry(c.code,'judge');
  byId('portal-player').href='/debriefing/?comp='+c.code;
  var team=byId('portal-team');team.href=KCLCompetitions.entry(c.code,'team');team.hidden=false;
  byId('portal-class').hidden=c.code!=='KCR';
})();
