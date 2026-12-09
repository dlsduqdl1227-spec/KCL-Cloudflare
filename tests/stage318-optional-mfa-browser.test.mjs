import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {totpAt} from '../lib/totp.mjs';
import {createMfaFixture} from './helpers/mfa-fixture.mjs';
import {createBrowserFixture,inspectPage} from './helpers/browser-fixture.mjs';
import {auditTextContrast} from './helpers/contrast-audit.mjs';

test('administrator enrolls by local QR, acknowledges eight one-time recovery codes, and completes MFA on both admin login pages',async()=>{
  const api=await createMfaFixture(),qa=await createBrowserFixture({pagesHeaders:true,apiHandler:api.handle});fs.mkdirSync('tmp/stage318-qa',{recursive:true});
  try{
    const before=JSON.stringify(['scores','participants','operators','competitions'].map(t=>api.db.prepare('SELECT * FROM '+t+' ORDER BY id').all()));
    const page=await qa.page(390,1000);await page.addInitScript(actor=>{if(!sessionStorage.getItem('mfaFixtureInitialized')){localStorage.setItem('kclAdminActor',JSON.stringify(actor));localStorage.setItem('kclAssessmentSession',JSON.stringify({judgeToken:actor.judgeToken}));sessionStorage.setItem('mfaFixtureInitialized','1');}},api.actor);
    await page.goto(qa.origin+'/security/');await page.getByRole('button',{name:'인증 앱 연결하기',exact:true}).waitFor();
    assert.equal(await page.locator('#mfa-enroll-credentials').isVisible(),false,'recent first-factor login needs no repeated password fields');
    await page.getByRole('button',{name:'인증 앱 연결하기',exact:true}).click();
    await page.locator('#mfa-enrollment-code').waitFor();const secret=await page.locator('#mfa-enrollment-secret').textContent();assert.match(await page.locator('#mfa-open-app').getAttribute('href'),/^otpauth:\/\/totp\//);
    await page.getByRole('button',{name:'QR 크게 보기',exact:true}).click();assert.equal(await page.locator('.kcl-mfa-dialog canvas').isVisible(),true);await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'닫기',exact:true}).click();
    await page.locator('#mfa-enrollment-code').fill(await totpAt(secret,Math.floor(Date.now()/30000)));await page.getByRole('button',{name:'확인하고 연결 완료',exact:true}).click();
    const recovery=page.locator('.kcl-mfa-dialog');await recovery.waitFor();assert.equal(await recovery.locator('code').count(),8);const codes=await recovery.locator('code').allTextContents();
    assert.equal(await recovery.getByRole('button',{name:'파일로 저장'}).isEnabled(),true);await recovery.getByRole('button',{name:'보관했어요 · 완료'}).click();
    await page.waitForFunction(()=>document.getElementById('mfa-state').textContent.includes('사용 중'));
    assert.equal(await page.locator('#mfa-enrollment-secret').textContent(),'');
    const cookies=await page.context().cookies();assert.ok(cookies.some(cookie=>cookie.name==='__Host-kcl_session'&&cookie.httpOnly&&cookie.secure&&cookie.sameSite==='Strict'));
    assert.ok(!(await page.evaluate(()=>document.cookie)).includes('__Host-kcl_session'));
    assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('kclAssessmentSession')))).judgeToken,'cookie');
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.equal((await inspectPage(page)).pageOverflow,false);assert.deepEqual(await auditTextContrast(page,'#account-security-page'),[]);}
    await page.locator('#account-security-page').screenshot({path:'tmp/stage318-qa/account-security.png'});
    await page.goto(qa.origin+'/admin/');await page.getByRole('button',{name:'로그아웃',exact:true}).click();await page.locator('#loginName').waitFor();
    await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.getByRole('button',{name:'관리자 로그인',exact:true}).click();
    await page.locator('#kcl-mfa-code').fill(await totpAt(secret,Math.floor(Date.now()/30000)+1));await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();
    await page.locator('#adminMain').waitFor({state:'visible'});assert.match(await page.locator('#welcome').textContent(),/전체 관리자/);
    await page.evaluate(()=>{localStorage.removeItem('kclAdminActor');localStorage.removeItem('kclAssessmentSession');});
    await page.goto(qa.origin+'/registry/');await page.locator('#loginName').fill(api.actor.phone);await page.locator('#loginPhone').fill('local-qa-only');await page.locator('#loginSecret').fill('5061');await page.locator('#registry-login-button').click();
    await page.locator('.kcl-mfa-dialog').getByRole('checkbox').check();await page.locator('#kcl-mfa-code').fill(codes[0]);await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();
    await page.locator('#main').waitFor({state:'visible'});assert.deepEqual(page.qaErrors,[]);assert.deepEqual(page.qaMissing,[]);await page.close();
    assert.equal(JSON.stringify(['scores','participants','operators','competitions'].map(t=>api.db.prepare('SELECT * FROM '+t+' ORDER BY id').all())),before);
  }finally{await qa.close();api.close();}
});

test('assessment MFA preserves independent judge roles and the missing-key state does not disable ordinary login or backup',async()=>{
  const api=await createMfaFixture(),qa=await createBrowserFixture({apiHandler:api.handle});
  try{
    await api.rpc('upsertOperatorAccount',{name:'MFA UI QA',phone:'01031800002',accountType:'JUDGE',access:'KBC,MOB',role:'센서리 심사위원'},api.actor);
    const judge=await api.rpc('judgeLogin','MFA UI QA','01031800002'),enrolled=await api.enroll(judge,{}),page=await qa.page(390);
    await page.goto(qa.origin+'/assessment/');await page.locator('#inp-name').fill('MFA UI QA');await page.locator('#inp-phone').fill('01031800002');await page.locator('#judge-login-button').click();
    await page.locator('.kcl-mfa-dialog').getByRole('checkbox').check();await page.locator('#kcl-mfa-code').fill(enrolled.recoveryCodes[0]);await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'로그인 완료'}).click();
    await page.locator('#pSelect.active').waitFor();assert.deepEqual(await page.evaluate(()=>_judge.accessCodes),['KBC','MOB']);assert.equal(await page.evaluate(()=>_judge.judgeToken),'cookie');
    await page.goto(qa.origin+'/security/');await page.locator('#mfa-manage-details').waitFor();assert.equal(await page.locator('#mfa-manage-form').isVisible(),false,'rare recovery/device controls stay collapsed');assert.equal(await page.locator('#security-events-section').isVisible(),false);assert.equal(await page.locator('#security-backup-link').isVisible(),false);
    assert.deepEqual(page.qaErrors,[]);await page.close();
    delete api.env.KCL_SECURITY_MASTER_SECRET;
    const admin=await qa.page(390);await admin.addInitScript(actor=>localStorage.setItem('kclAdminActor',JSON.stringify(actor)),api.actor);
    await admin.goto(qa.origin+'/security/');await admin.locator('#mfa-key-warning').waitFor();assert.equal(await admin.locator('#mfa-enroll-form').isVisible(),false);assert.equal(await admin.locator('#security-backup-link').isVisible(),true);assert.match(await admin.locator('#mfa-state').innerText(),/미등록/);
    await admin.close();
  }finally{await qa.close();api.close();}
});
