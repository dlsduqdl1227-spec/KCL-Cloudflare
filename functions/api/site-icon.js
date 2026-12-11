import {readSiteIcon,SITE_ICON_DEFAULT} from '../../lib/site-appearance.mjs';

export async function onRequestGet({request,env}){
  const headers={'Cache-Control':'public, max-age=60, must-revalidate','X-Content-Type-Options':'nosniff'};
  let icon;
  try{icon=await readSiteIcon(env.DB);}catch{headers['Cache-Control']='no-store';}
  if(!icon?.bytes)return new Response(null,{status:302,headers:{...headers,Location:SITE_ICON_DEFAULT}});
  headers['Content-Type']='image/png';
  headers['Content-Security-Policy']="default-src 'none'; sandbox";
  headers.ETag='"kcl-icon-'+icon.revision+'"';
  if(request.headers.get('If-None-Match')===headers.ETag)return new Response(null,{status:304,headers});
  return new Response(icon.bytes,{headers});
}
