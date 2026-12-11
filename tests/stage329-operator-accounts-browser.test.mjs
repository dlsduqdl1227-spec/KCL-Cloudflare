import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {createRpcFixture} from './helpers/rpc-fixture.mjs';
import {createBrowserFixture,inspectPage,openLegacyLogin} from './helpers/browser-fixture.mjs';
import {auditTextContrast} from './helpers/contrast-audit.mjs';

test('mobile and desktop email account flows: signup, approval, migration, password recovery and lockout-safe cutover',async()=>{
  const api=await createRpcFixture(),qa=await createBrowserFixture({apiHandler:api.handle,pagesHeaders:true});
  const originalFetch=globalThis.fetch,sms=new Map();
  Object.assign(api.env,{SMS_PROVIDER:'solapi',SOLAPI_API_KEY:'synthetic-key',SOLAPI_API_SECRET:'synthetic-test-key-only-for-fake-provider',SOLAPI_FROM:'01032900999',KCL_LOGIN_SECURITY_PEPPER:'another-synthetic-test-key-only'});
  globalThis.fetch=async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://api.solapi.com');
    const msg=JSON.parse(opts.body).messages[0];sms.set(msg.to,/\[(\d{6})\]/.exec(msg.text)[1]);
    return Response.json({groupInfo:{count:{registeredSuccess:1,registeredFailed:0,total:1}}});
  };
  const boundaryPassword=prefix=>prefix+crypto.randomUUID().slice(0,7);
  const password=boundaryPassword('P'),replacement=boundaryPassword('N'),temporary=boundaryPassword('T');
  const longEmail='a-long-personal-account-identifier-for-email-login@example.test',adminEmail='qa-admin@example.test',teamEmail='qa-team@example.test';
  const phones=['01032900101','01032900102','01032900103'],teamPhone='01032900104';
  const scoreSnapshot=()=>JSON.stringify(api.db.prepare('SELECT * FROM scores ORDER BY id').all());
  const before=scoreSnapshot(),out='tmp/stage329-qa';
  fs.mkdirSync(out,{recursive:true});
  async function login(page,email,pw){
    await page.locator('#kcl-login-email').fill(email);
    await page.locator('#kcl-login-password').fill(pw);
    await page.locator('.kcl-credential-entry form').getByRole('button',{name:'로그인',exact:true}).click();
  }
  async function verify(page,phone,pw=password){
    await page.getByRole('button',{name:'인증 문자 받기',exact:true}).click();
    await page.locator('#account-code').waitFor();
    assert.equal(await page.locator('#account-password').getAttribute('minlength'),'8');
    assert.equal(await page.locator('#account-password-repeat').getAttribute('minlength'),'8');
    assert.match(sms.get(phone),/^\d{6}$/);
    await page.locator('#account-code').fill(sms.get(phone));
    await page.locator('#account-password').fill(pw);
    await page.locator('#account-password-repeat').fill(pw);
    await page.locator('#account-confirm-button').click();
  }
  async function check(page,selector,width,label){
    await page.setViewportSize({width,height:860});
    await page.evaluate(()=>window.scrollTo(0,0));
    const state=await inspectPage(page);
    assert.equal(state.pageOverflow,false,label+' page width at '+width);
    assert.deepEqual(state.overflow,[],label+' controls');
    assert.deepEqual(state.duplicateIds,[],label+' IDs');
    const overlapping=await page.locator(selector).evaluate(el=>{
      const boxes=[...el.querySelectorAll('button,a,input:not([type=checkbox])')].filter(node=>node.getClientRects().length).map(node=>node.getBoundingClientRect());
      return boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2));
    });
    assert.equal(overlapping,false,label+' visible controls cannot overlap');
    const issues=await auditTextContrast(page,selector);
    assert.deepEqual(issues,[],label+' contrast at '+width);
    if(width!==768)await page.screenshot({path:out+'/'+label+'-'+width+'.png',fullPage:true});
  }
  try{
    for(const [i,phone] of phones.entries())await api.rpc('upsertOperatorAccount',{accountType:'JUDGE',name:'심사 계정 '+(i+1),phone,access:'MOB',role:'센서리 심사위원'},api.actor);
    await api.rpc('upsertOperatorAccount',{accountType:'TEAMLEAD',name:'기존 팀장',phone:teamPhone,access:'MOB',role:'대회팀장'},api.actor);
    await api.rpc('updateCompetitionAdminSettings',{code:'MOB',isActive:true,currentRound:'예선'},api.actor);
    await api.rpc('setLoginSecurityCode',{code:'8329',confirmCode:'8329'},api.actor);

    const judge=await qa.page(320,860);
    await judge.goto(qa.origin+'/assessment/?competition=MOB&workspace=judge');
    await judge.getByRole('link',{name:'회원가입',exact:true}).waitFor();
    for(const width of [320,390,768,1440])await check(judge,'#pLogin',width,'judge-login');
    await judge.getByRole('link',{name:'회원가입',exact:true}).click();
    await judge.locator('#account-email').fill(longEmail);
    await judge.locator('#account-phone').fill(phones[0]);assert.equal(await judge.locator('#account-phone').inputValue(),'010-3290-0101');
    await verify(judge,phones[0]);
    await judge.getByRole('link',{name:'로그인으로',exact:true}).waitFor();
    await judge.getByRole('link',{name:'로그인으로',exact:true}).click();
    await login(judge,longEmail,password);
    await judge.locator('.kcl-credential-entry [role=status]').getByText('가입 승인 대기 중입니다.',{exact:false}).waitFor();
    for(const [i,phone] of phones.entries())if(i>0){
      const r=await api.rpc('requestOperatorAccountSms',{mode:'signup',email:'judge-'+i+'@example.test',phone});
      await api.rpc('completeOperatorAccountSms',{challengeToken:r.challengeToken,code:sms.get(phone),password});
    }
    const admin=await qa.page(390,860);
    await admin.goto(qa.origin+'/admin/');
    await openLegacyLogin(admin);
    await admin.locator('#loginName').fill(api.actor.phone);
    await admin.locator('#loginPhone').fill(api.env.KCL_ADMIN_PASSWORD);
    await admin.locator('#loginSecret').fill(api.env.KCL_ADMIN_SECRET_CODE);
    await admin.locator('#admin-login-button').click();
    await admin.getByRole('link',{name:'가입 승인·계정 관리',exact:true}).click();
    await admin.locator('#account-list li.needs-approval').first().waitFor();
    for(const width of [320,390,768,1440])await check(admin,'#account-manage',width,'account-approvals');
    await admin.locator('#account-list li').filter({hasText:longEmail}).getByRole('checkbox').check();
    await admin.locator('#account-approve').click();
    await admin.locator('#account-list-status').getByText('1건을 승인했습니다.',{exact:true}).waitFor();
    await admin.locator('#account-select-all').check();
    await admin.locator('#account-approve').click();
    await admin.locator('#account-list-status').getByText('2건을 승인했습니다.',{exact:true}).waitFor();
    await login(judge,longEmail,password);
    await judge.locator('#pSelect.active').waitFor();
    assert.equal(await judge.evaluate(()=>_judge.name),'심사 계정 1');
    await judge.goto(qa.origin+'/account/?view=manage');
    await judge.getByText('가입 승인과 계정 관리는 전체 관리자만 사용할 수 있습니다.',{exact:true}).waitFor();
    assert.equal(await judge.locator('#account-manage').isVisible(),false);
    await admin.locator('#account-enroll-link').click();
    await admin.locator('#account-email').fill(adminEmail);
    assert.equal(await admin.locator('#account-phone').isVisible(),false);
    await verify(admin,api.actor.phone);
    await admin.locator('#account-activate-form').waitFor();
    const team=await qa.page(390,860);
    await team.goto(qa.origin+'/assessment/?competition=MOB&workspace=team');
    await openLegacyLogin(team);
    await team.locator('#inp-name').fill('기존 팀장');await team.locator('#inp-phone').fill(teamPhone);
    await team.locator('#judge-login-button').click();
    await team.locator('#inp-security-code').fill('8329');
    await team.locator('#judge-login-button').click();
    await team.waitForURL(url=>url.pathname==='/account/'&&url.searchParams.get('view')==='team');
    await team.locator('#account-email').fill(teamEmail);
    assert.equal(await team.locator('#account-phone').isVisible(),false);
    await verify(team,teamPhone);
    await team.locator('#team-workspace-title[data-kcl-code=MOB]').waitFor();
    assert.deepEqual(await team.locator('#team-comp-list [data-team-competition]').evaluateAll(ns=>ns.map(n=>n.dataset.teamCompetition)),['MOB']);
    await admin.locator('[data-account-tab=active]').click();
    const reset=admin.getByRole('button',{name:'심사 계정 1 비밀번호 재설정',exact:true});
    await reset.click();
    assert.equal(await admin.locator('#account-reset-temp').getAttribute('minlength'),'8');
    await admin.locator('#account-reset-current').fill(password);
    await admin.locator('#account-reset-temp').fill(temporary);
    await admin.getByRole('button',{name:'임시 비밀번호 저장',exact:true}).click();
    await admin.locator('#account-list-status').getByText('임시 비밀번호를 설정했습니다.',{exact:false}).waitFor();
    await judge.goto(qa.origin+'/assessment/?competition=MOB&workspace=judge');
    await login(judge,longEmail,temporary);
    await judge.locator('#kcl-login-new-password').waitFor();
    assert.equal(await judge.locator('#kcl-login-new-password').getAttribute('minlength'),'8');
    await judge.locator('#kcl-login-new-password').fill(replacement);
    await judge.getByRole('button',{name:'비밀번호 변경 후 로그인',exact:true}).click();
    await judge.locator('#pSelect.active').waitFor();
    await judge.goto(qa.origin+'/account/?view=reset&next=%2Fassessment%2F');
    await judge.locator('#account-email').fill(longEmail);
    await judge.locator('#account-phone').fill(phones[0]);
    await verify(judge,phones[0],password);
    await judge.getByRole('link',{name:'로그인으로',exact:true}).waitFor();
    await admin.locator('#account-activate-password').fill(password);
    await admin.getByLabel('기존 로그인 종료를 확인했습니다').check();
    await admin.getByRole('button',{name:'전환하고 공통 보안번호 삭제',exact:true}).click();
    await admin.locator('#account-activate-status').getByText('이메일 로그인으로 전환했습니다.',{exact:false}).waitFor();
    assert.equal((await api.rpc('getOperatorAccountMode')).cutover,true);
    const fresh=await qa.page(320,860);await fresh.goto(qa.origin+'/admin/');
    await fresh.locator('#kcl-login-email').waitFor();
    assert.equal(await fresh.locator('#loginSecret').isVisible(),false);
    await login(fresh,adminEmail,password);
    await fresh.locator('#adminMain').waitFor();
    await fresh.goto(qa.origin+'/registry/');await fresh.locator('#main').waitFor();
    for(const page of [judge,admin,team,fresh]){
      assert.deepEqual(page.qaErrors,[]);
      assert.deepEqual(page.qaMissing,[]);
      await page.close();
    }
    assert.equal(scoreSnapshot(),before);
  }finally{globalThis.fetch=originalFetch;await qa.close();api.close();}
});
