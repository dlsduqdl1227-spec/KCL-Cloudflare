import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createSmsFixture} from './helpers/sms-fixture.mjs';
import {createBrowserFixture,inspectPage} from './helpers/browser-fixture.mjs';
import {auditTextContrast} from './helpers/contrast-audit.mjs';
const bank={format:'KCR_CLASS_QUESTION_BANK',version:1,source:'Synthetic only',questions:Array.from({length:25},(_,i)=>({id:'q'+i,prompt:'QA 규정 문항 '+(i+1)+' · 허용되는 판단을 선택해주세요.',choices:['QA 선택 A','QA 선택 B','QA 선택 C','QA 선택 D'],correct:i%4,category:i<11?'실격':'심사',source:'QA 조항',explanation:'QA 해설'}))};
async function configure(api){await api.ok('saveKcrClassConfiguration',{cohort:'2027-Q1',expectedRevision:0,bank,open:true,reviewConfirmed:true},api.actor);return (await api.ok('saveKcrClassCandidate',{cohort:'2027-Q1',expectedRevision:0,name:'QA 응시자',phone:'01032000001',affiliation:'QA 소속'},api.actor)).candidate;}

test('phone-only class login, accessible question navigation, draft restore and private submission work on mobile and desktop',async()=>{
  const api=await createSmsFixture(),qa=await createBrowserFixture({pagesHeaders:true,apiHandler:api.handle});fs.mkdirSync('tmp/stage320-qa',{recursive:true});
  try{
    await configure(api);const page=await qa.page(390,1000);
    await page.goto(qa.origin+'/kcr-class/');await page.locator('#class-login-name').fill('QA 응시자');await page.locator('#class-login-phone').fill('01032000001');await page.getByRole('button',{name:'인증번호 받기',exact:true}).click();await page.locator('#class-login-code').waitFor();await page.locator('#class-login-code').fill(api.lastCode());await page.getByRole('button',{name:'확인하고 접속',exact:true}).click();await page.locator('#class-start').waitFor();
    assert.equal(await page.locator('#class-tabs').isVisible(),false);await page.locator('#class-start').click();await page.locator('#class-exam').waitFor();assert.equal(await page.locator('#class-choices input').count(),4);assert.equal(await page.locator('#class-question-numbers button').count(),25);
    await page.locator('#class-choices input').nth(0).check();await page.waitForFunction(()=>document.getElementById('class-save-state').textContent==='선택한 답안을 저장했습니다.');
    await page.getByRole('button',{name:'다음 문항',exact:true}).click();assert.match(await page.locator('#class-question-text').innerText(),/^2\./);await page.getByRole('button',{name:'1번 문항 · 선택함',exact:true}).click();assert.equal(await page.locator('#class-choices input').nth(0).isChecked(),true);
    await page.locator('#class-question-map-open').click();assert.equal(await page.locator('.class-question-map-grid button').count(),25);await page.locator('.class-question-map-grid').getByRole('button',{name:'25번 문항',exact:true}).click();assert.match(await page.locator('#class-question-text').innerText(),/^25\./);await page.locator('#class-question-numbers').getByRole('button',{name:'1번 문항 · 선택함',exact:true}).click();
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.equal((await inspectPage(page)).pageOverflow,false);assert.deepEqual(await auditTextContrast(page,'#class-candidate-panel'),[]);}
    await page.setViewportSize({width:390,height:1000});await page.locator('#class-exam').screenshot({path:'tmp/stage320-qa/exam-mobile.png'});
    const deadline=JSON.parse(api.db.prepare("SELECT payload_json FROM sessions WHERE kind='KCR_CLASS_EXAM_V1'").get().payload_json).deadlineAt;
    await page.reload();await page.locator('#class-exam').waitFor();assert.equal(await page.locator('#class-choices input').nth(0).isChecked(),true);assert.equal(JSON.parse(api.db.prepare("SELECT payload_json FROM sessions WHERE kind='KCR_CLASS_EXAM_V1'").get().payload_json).deadlineAt,deadline);
    await page.locator('#class-submit').click();await page.locator('#class-submitted').waitFor();assert.doesNotMatch(await page.locator('#class-submitted').innerText(),/4점|100점|정답 1/);await page.locator('#class-submitted-logout').click();await page.locator('#class-login-name').waitFor();assert.equal(await page.locator('#class-login-name').inputValue(),'');assert.deepEqual(page.qaErrors,[]);assert.deepEqual(page.qaMissing,[]);await page.close();
  }finally{await qa.close();api.close();}
});

test('manager workflow reviews a private question file, keeps quarters independent, and previews final result texts without sending',async()=>{
  const api=await createSmsFixture(),qa=await createBrowserFixture({pagesHeaders:true,apiHandler:api.handle});
  try{
    const page=await qa.page(390,1000);await page.addInitScript(actor=>localStorage.setItem('kclAdminActor',JSON.stringify(actor)),api.actor);await page.goto(qa.origin+'/kcr-class/');await page.locator('#class-tabs').waitFor();await page.locator('#class-tab-config').click();
    await page.locator('#class-bank-file').setInputFiles({name:'QA-private-bank.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bank))});await page.locator('#class-bank-review').locator('..').locator('summary').click();await page.getByRole('button',{name:'1번 문항 수정',exact:true}).click();await page.locator('.kcl-mfa-dialog').getByLabel('문제',{exact:true}).fill('QA 수정한 규정 문항');await page.locator('.kcl-mfa-dialog').getByRole('button',{name:'수정 반영',exact:true}).click();await page.locator('#class-reviewed').check();await page.locator('#class-open').check();await page.getByRole('button',{name:'시험 설정 저장',exact:true}).click();await page.waitForFunction(()=>document.getElementById('class-notice').textContent.includes('저장'));
    await page.locator('#class-new-name').fill('QA 응시자');await page.locator('#class-new-phone').fill('01032000001');await page.locator('#class-new-affiliation').fill('QA 소속');await page.getByRole('button',{name:'응시자 저장',exact:true}).click();await page.locator('#class-roster .class-person').waitFor();
    assert.equal(api.messages.length,0,'opening a class or registering a candidate never sends messages');
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.equal((await inspectPage(page)).pageOverflow,false);assert.deepEqual(await auditTextContrast(page,'#class-config-panel'),[]);}
    await page.locator('#class-tab-results').click();await page.locator('#class-result-candidate').selectOption({label:'QA 응시자 · 응시 전'});assert.match(await page.locator('#class-theory-result').innerText(),/아직 제출/);assert.equal(await page.locator('.class-message-target').isDisabled(),true);
    await page.locator('#class-quarter').selectOption('2');await page.waitForFunction(()=>document.getElementById('class-bank-state').textContent.includes('0문항'));assert.equal(await page.locator('#class-roster .class-person').count(),0);assert.equal(await page.locator('#class-message-targets .class-person').count(),0);assert.equal(api.messages.length,0);assert.deepEqual(page.qaErrors,[]);assert.deepEqual(page.qaMissing,[]);await page.close();
  }finally{await qa.close();api.close();}
});
