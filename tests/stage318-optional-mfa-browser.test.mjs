import test from 'node:test';
import assert from 'node:assert/strict';
import {createMfaFixture} from './helpers/mfa-fixture.mjs';
import {createBrowserFixture,openLegacyLogin} from './helpers/browser-fixture.mjs';

test('previous authenticator accounts still complete MFA on admin, registry and judge login without exposing new QR setup',async()=>{
  const api=await createMfaFixture(),qa=await createBrowserFixture({pagesHeaders:true,apiHandler:api.handle});
  try{
    const enrolled=await api.enroll(),page=await qa.page(390,1000);
    await page.goto(qa.origin+'/admin/');
    await openLegacyLogin(page);
    await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.getByRole('button',{name:'관리자 로그인',exact:true}).click();
    await page.locator('.kcl-mfa-dialog').getByRole('checkbox').check();await page.locator('#kcl-mfa-code').fill(enrolled.recoveryCodes[0]);await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();
    await page.locator('#adminMain').waitFor({state:'visible'});assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('kclAssessmentSession')))).judgeToken,'cookie');
    await page.goto(qa.origin+'/security/');await page.locator('#mfa-manage-details').waitFor();assert.equal(await page.locator('#mfa-manage-form').isVisible(),false);assert.equal(await page.locator('#mfa-qr-expand').count(),0);assert.equal(await page.locator('#mfa-management-sms').isVisible(),false);
    await page.evaluate(async()=>{await KCLAccount.rpc('logoutSession',[{judgeToken:'cookie'}]);localStorage.clear();});
    await page.goto(qa.origin+'/registry/');await openLegacyLogin(page);await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.locator('#registry-login-button').click();
    await page.locator('.kcl-mfa-dialog').getByRole('checkbox').check();await page.locator('#kcl-mfa-code').fill(enrolled.recoveryCodes[1]);await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();await page.locator('#main').waitFor({state:'visible'});
    assert.deepEqual(page.qaErrors,[]);assert.deepEqual(page.qaMissing,[]);await page.close();
    await api.ok('upsertOperatorAccount',{name:'MFA UI QA',phone:'01031800002',accountType:'JUDGE',access:'KBC,MOB',role:'센서리 심사위원'},enrolled.actor);
    const judge=await api.rpc('judgeLogin','MFA UI QA','01031800002'),judgeMfa=await api.enroll(judge,{}),judgePage=await qa.page(390);
    await judgePage.goto(qa.origin+'/assessment/');await openLegacyLogin(judgePage);await judgePage.locator('#inp-name').fill(judge.name);await judgePage.locator('#inp-phone').fill(judge.phone);await judgePage.locator('#judge-login-button').click();
    await judgePage.locator('.kcl-mfa-dialog').getByRole('checkbox').check();await judgePage.locator('#kcl-mfa-code').fill(judgeMfa.recoveryCodes[0]);await judgePage.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();await judgePage.locator('#pSelect.active').waitFor();
    assert.deepEqual(await judgePage.evaluate(()=>_judge.accessCodes),['KBC','MOB']);assert.deepEqual(judgePage.qaErrors,[]);await judgePage.close();
  }finally{await qa.close();api.close();}
});
