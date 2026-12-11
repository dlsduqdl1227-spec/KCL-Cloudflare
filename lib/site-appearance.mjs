export const SITE_ICON_DEFAULT='/assets/kcl-tab-icon.svg';
export const SITE_ICON_KEY='appearance.site-icon.v1';
const COPY_PREFIX='appearance.site-copy.v1:';
const COPY_SCOPES=new Set(['home','KBC','KTCC','MOC','MOB','KCR','IKRC','KCAC']);
const PNG_MAX_BYTES=24*1024;
const PNG_SIGNATURE=[137,80,78,71,13,10,26,10];
const CONFLICT={success:false,code:'APPEARANCE_CHANGED',message:'다른 관리자가 이 설정을 변경했습니다. 다시 열어 최신 상태를 확인해주세요.'};

export function siteCopyScope(value){
  if(typeof value!=='string')return '';
  const scope=value.toLowerCase()==='home'?'home':value.toUpperCase();
  return COPY_SCOPES.has(scope)?scope:'';
}

// The browser re-encodes uploads on a 64×64 canvas. Only a bounded, single
// PNG image is persisted or served; neither HTML nor user-supplied SVG is used.
export function decodeSiteIcon(value){
  if(typeof value!=='string'||!value.length||value.length>Math.ceil(PNG_MAX_BYTES/3)*4||
    value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
  let bytes;
  try{bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{return null;}
  if(bytes.length<57||bytes.length>PNG_MAX_BYTES||!PNG_SIGNATURE.every((n,i)=>bytes[i]===n))return null;
  const view=new DataView(bytes.buffer);
  if(view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||view.getUint32(16)!==64||view.getUint32(20)!==64)return null;
  let pixels=false;
  for(let i=33;i+12<=bytes.length;){
    const size=view.getUint32(i),type=view.getUint32(i+4),end=i+size+12;
    if(end>bytes.length||type===0x49484452||type===0x6163544c||type===0x6663544c||type===0x66644154)return null;
    if(type===0x49444154&&size>0)pixels=true;
    if(type===0x49454e44)return size===0&&end===bytes.length&&pixels?bytes:null;
    i=end;
  }
  return null;
}

async function loadSetting(db,key){
  const row=await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key=?').bind(key).first();
  const raw=row?.setting_value??null;
  let data=null;
  try{data=raw?JSON.parse(raw):null;}catch{}
  const revision=/^[a-f0-9-]{36}$/.test(data?.revision||'')?data.revision:raw===null?'':'invalid';
  return {raw,data,revision};
}

async function replaceSetting(db,key,previous,value,actorName){
  let statement;
  if(value===null){
    if(previous.raw===null)return true;
    statement=db.prepare('DELETE FROM system_settings WHERE setting_key=? AND setting_value=?').bind(key,previous.raw);
  }else{
    const row=JSON.stringify(value),stamp=new Date().toISOString();
    statement=previous.raw===null
      ?db.prepare('INSERT OR IGNORE INTO system_settings(setting_key,setting_value,updated_at,updated_by) VALUES(?,?,?,?)').bind(key,row,stamp,actorName)
      :db.prepare('UPDATE system_settings SET setting_value=?,updated_at=?,updated_by=? WHERE setting_key=? AND setting_value=?').bind(row,stamp,actorName,key,previous.raw);
  }
  return (await statement.run()).meta?.changes===1;
}

function iconMeta(setting){
  const custom=setting.raw!==null;
  return {custom,revision:setting.revision,href:custom?'/api/site-icon?v='+setting.revision:SITE_ICON_DEFAULT};
}
export async function siteIconSettings(db){return iconMeta(await loadSetting(db,SITE_ICON_KEY));}
export async function readSiteIcon(db){
  const setting=await loadSetting(db,SITE_ICON_KEY);
  return {bytes:decodeSiteIcon(setting.data?.png),revision:setting.revision};
}
export async function changeSiteIcon(db,input,actorName){
  const deleting=input?.remove===true;
  if(!deleting&&!decodeSiteIcon(input?.png))return {success:false,message:'이미지를 읽을 수 없습니다. PNG, JPG 또는 WebP 파일을 다시 선택해주세요.'};
  const setting=await loadSetting(db,SITE_ICON_KEY);
  if(setting.revision!==input?.revision)return CONFLICT;
  const value=deleting?null:{revision:crypto.randomUUID(),png:input.png};
  if(!await replaceSetting(db,SITE_ICON_KEY,setting,value,actorName))return CONFLICT;
  return {success:true,icon:iconMeta({raw:value,revision:value?.revision||''})};
}

function displayText(value,max){
  if(typeof value!=='string')return null;
  const clean=value.replace(/[\u0000-\u001f\u007f]+/g,' ').trim();
  return clean.length<=max?clean:null;
}
function copyMeta(setting){
  return {revision:setting.revision,title:displayText(setting.data?.title,56)||'',description:displayText(setting.data?.description,140)||''};
}
export async function readSiteCopy(db,scope){
  return copyMeta(await loadSetting(db,COPY_PREFIX+scope));
}
export async function changeSiteCopy(db,input,actorName){
  const scope=siteCopyScope(input?.target),title=displayText(input?.title,56),description=displayText(input?.description,140);
  if(!scope||title===null||description===null)return {success:false,message:'수정할 화면, 제목(56자), 안내(140자)를 확인해주세요.'};
  const key=COPY_PREFIX+scope,setting=await loadSetting(db,key);
  if(setting.revision!==input?.revision)return CONFLICT;
  const value=title||description?{revision:crypto.randomUUID(),title,description}:null;
  if(!await replaceSetting(db,key,setting,value,actorName))return CONFLICT;
  return {success:true,copy:copyMeta({data:value,revision:value?.revision||''})};
}
