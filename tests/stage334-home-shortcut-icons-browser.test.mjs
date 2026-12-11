import assert from 'node:assert/strict';
import test from 'node:test';
import {createBrowserFixture} from './helpers/browser-fixture.mjs';

test('home-screen shortcuts have real PNG icons without replacing the admin-managed tab icon',async()=>{
  const qa=await createBrowserFixture({pagesHeaders:true});
  const routes=['/','/competition/?comp=KCR','/assessment/','/debriefing/','/admin/','/account/','/registry/','/kcr-class/','/security/','/camera/'];
  try{
    for(const route of routes){
      const response=await fetch(qa.origin+route);
      assert.equal(response.status,200,route);
      const head=(await response.text()).split('</head>')[0];
      assert.match(head,/<link rel="icon" href="\/api\/site-icon"/,route);
      assert.match(head,/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" sizes="180x180">/,route);
      assert.match(head,/<link rel="manifest" href="\/kcl\.webmanifest">/,route);
    }
    const phone=await qa.page(390,844,{isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    await phone.goto(qa.origin+'/');
    const manifestUrl=await phone.locator('head link[rel=manifest]').getAttribute('href');
    const manifest=await phone.request.get(qa.origin+manifestUrl);
    assert.match(manifest.headers()['content-type'],/^application\/manifest\+json/);
    const config=await manifest.json();
    assert.equal(config.short_name,'KCL 심사');
    // Icons should not move deep links to another starting page or force standalone mode.
    assert.equal(config.start_url,undefined);
    assert.equal(config.display,undefined);
    assert.deepEqual(config.icons.map(entry=>entry.sizes),['192x192','512x512']);
    assert.ok(config.icons.some(entry=>entry.purpose.split(' ').includes('maskable')));
    const touch=await phone.locator('head link[rel=apple-touch-icon]').getAttribute('href');
    const images=[{src:touch,sizes:'180x180',type:'image/png'},...config.icons];
    const rendered=await phone.evaluate(async icons=>Promise.all(icons.map(async icon=>{
      const response=await fetch(icon.src);
      const bitmap=await createImageBitmap(await response.blob());
      const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      const context=canvas.getContext('2d');context.drawImage(bitmap,0,0);
      const pixels=context.getImageData(0,0,bitmap.width,bitmap.height).data;
      let opaque=true,hasLogo=false,maskedSafe=true;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i+3]!==255)opaque=false;
        if(pixels[i]>230&&pixels[i+1]>230&&pixels[i+2]>230){
          hasLogo=true;
          const x=(i/4)%bitmap.width,y=Math.floor(i/4/bitmap.width);
          if(Math.hypot(x-bitmap.width/2,y-bitmap.height/2)>.4*bitmap.width)maskedSafe=false;
        }
      }
      return {type:response.headers.get('content-type'),sizes:bitmap.width+'x'+bitmap.height,opaque,hasLogo,maskedSafe};
    })),images);
    assert.deepEqual(rendered,images.map(icon=>({type:icon.type,sizes:icon.sizes,opaque:true,hasLogo:true,maskedSafe:true})));
    assert.equal(await phone.locator('.home-role-nav a:visible').count(),3);
    assert.equal(await phone.locator('.home-competitions').count(),0);
    assert.deepEqual(phone.qaErrors,[]);assert.deepEqual(phone.qaMissing,[]);
  }finally{await qa.close();}
});
