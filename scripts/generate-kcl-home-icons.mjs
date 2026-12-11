import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const asset=new URL('../public/assets/kcl-tab-icon.svg',import.meta.url);
const source=fs.readFileSync(asset,'utf8');
const mark=source.match(/<path\b[^>]*\/>/)?.[0];
const background=source.match(/<rect\b[^>]*\bfill="([^"]+)"/)?.[1];
if(!mark||!background)throw new Error('KCL tab icon vector is missing its mark or background.');

// An opaque square works with iOS and keeps the mark inside Android's
// circular mask-safe area. Reuse the existing KCL vector rather than a font.
const icon=`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="${background}"/><g transform="translate(6 6) scale(.8125)">${mark}</g></svg>`;
const outputs=[[180,'apple-touch-icon.png'],[192,'assets/kcl-home-icon-192.png'],[512,'assets/kcl-home-icon-512.png']];
const runtime=process.env.KCL_PLAYWRIGHT_MODULE;
const {chromium}=await import(runtime?pathToFileURL(runtime).href:'playwright');
const browser=await chromium.launch(process.env.KCL_BROWSER_CHANNEL==='bundled'?{headless:true}:{headless:true,channel:process.env.KCL_BROWSER_CHANNEL||'chrome'});
try{
  const page=await browser.newPage();
  const pngs=await page.evaluate(async({icon,sizes})=>{
    const image=new Image();
    image.src='data:image/svg+xml,'+encodeURIComponent(icon);
    await image.decode();
    return sizes.map(size=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=size;
      canvas.getContext('2d',{alpha:false}).drawImage(image,0,0,size,size);
      return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
    });
  },{icon,sizes:outputs.map(output=>output[0])});
  for(let i=0;i<outputs.length;i++){
    const [size,file]=outputs[i],data=Buffer.from(pngs[i],'base64');
    if(data.readUInt32BE(16)!==size||data.readUInt32BE(20)!==size)throw new Error('Unexpected PNG dimensions');
    fs.writeFileSync(new URL('../public/'+file,import.meta.url),data);
    console.log(`${file} · ${size}x${size}`);
  }
}finally{await browser.close();}
