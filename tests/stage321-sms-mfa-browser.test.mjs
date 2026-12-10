import test from 'node:test';
import assert from 'node:assert/strict';
import {createSmsFixture} from './helpers/sms-fixture.mjs';
import {createBrowserFixture,inspectPage} from './helpers/browser-fixture.mjs';
import {auditTextContrast} from './helpers/contrast-audit.mjs';

test('simple SMS setup has no QR/password-manager fields and works at mobile/tablet/desktop sizes and both login routes',async()=>{
  const api=await createSmsFixture(),qa=await createBrowserFixture({pagesHeaders:true,apiHandler:api.handle});
  try{
    const page=await qa.page(390,1000);await page.addInitScript(actor=>{if(!sessionStorage.getItem('smsInit')){localStorage.setItem('kclAdminActor',JSON.stringify(actor));localStorage.setItem('kclAssessmentSession',JSON.stringify({judgeToken:actor.judgeToken}));sessionStorage.setItem('smsInit','1');}},api.actor);
    await page.goto(qa.origin+'/security/');await page.getByRole('button',{name:'문자 인증 사용하기',exact:true}).waitFor();assert.equal(await page.locator('#mfa-enroll-credentials').isVisible(),false);
    assert.equal(await page.locator('canvas').count(),0);await page.getByRole('button',{name:'문자 인증 사용하기',exact:true}).click();await page.locator('#mfa-enrollment-code').waitFor();await page.locator('#mfa-enrollment-code').fill(api.lastCode());await page.getByRole('button',{name:'확인하고 설정 완료',exact:true}).click();
    await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'보관했어요 · 완료'}).click();await page.waitForFunction(()=>document.getElementById('mfa-state').textContent.includes('문자 인증 사용 중'));
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.equal((await inspectPage(page)).pageOverflow,false);assert.deepEqual(await auditTextContrast(page,'#account-security-page'),[]);}
    const cookies=await page.context().cookies();assert.ok(cookies.some(c=>c.name==='__Host-kcl_session'&&c.httpOnly&&c.secure&&c.sameSite==='Strict'));
    await page.goto(qa.origin+'/admin/');
    await page.getByText('연결 상태·문자 발송 점검',{exact:true}).click();
    const sentBefore=api.messages.length;
    await page.getByRole('button',{name:'연결 확인 (문자 미발송)',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('smsConnectionStatus').textContent.includes('활성 상태'));
    assert.equal(api.messages.length,sentBefore);
    assert.equal(api.checks.length,2);
    await page.getByRole('button',{name:'로그아웃',exact:true}).click();
    await page.locator('.kcl-legacy-login > summary').click();await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.getByRole('button',{name:'관리자 로그인',exact:true}).click();
    await page.locator('#kcl-mfa-code').waitFor();await page.locator('#kcl-mfa-code').fill(api.lastCode());await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료',exact:true}).click();await page.locator('#adminMain').waitFor({state:'visible'});
    await page.evaluate(async()=>{await KCLAccount.rpc('logoutSession',[{judgeToken:'cookie'}]);localStorage.clear();});
    await page.goto(qa.origin+'/registry/');await page.locator('.kcl-legacy-login > summary').click();await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.locator('#registry-login-button').click();await page.locator('#kcl-mfa-code').waitFor();await page.locator('#kcl-mfa-code').fill(api.lastCode());await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료',exact:true}).click();await page.locator('#main').waitFor({state:'visible'});
    assert.deepEqual(page.qaErrors,[]);assert.deepEqual(page.qaMissing,[]);await page.close();
  }finally{await qa.close();api.close();}
});
