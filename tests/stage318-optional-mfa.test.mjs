import test from 'node:test';
import assert from 'node:assert/strict';
import {base32Encode,base32Decode,totpAt,matchTotp,encryptTotpSecret,decryptTotpSecret} from '../lib/totp.mjs';
import {createMfaFixture} from './helpers/mfa-fixture.mjs';

test('RFC 6238 vectors, strict Base32 and principal-bound authenticated encryption',async()=>{
  const secret=base32Encode(new TextEncoder().encode('12345678901234567890'));
  for(const [seconds,expected]of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(await totpAt(secret,Math.floor(seconds/30),8),expected);
  assert.throws(()=>base32Decode('AB!D'));
  const key='synthetic-master-only-318-'.repeat(2),envelope=await encryptTotpSecret(key,'account-a',secret);
  assert.equal(await decryptTotpSecret(key,'account-a',envelope),secret);
  await assert.rejects(()=>decryptTotpSecret(key,'account-b',envelope));
  await assert.rejects(()=>decryptTotpSecret('another-test-root-key-'.repeat(3),'account-a',envelope));
  await assert.rejects(()=>decryptTotpSecret(key,'account-a',{...envelope,cipher:(envelope.cipher[0]==='0'?'1':'0')+envelope.cipher.slice(1)}));
  const now=1234567890000,counter=Math.floor(now/30000),code=await totpAt(secret,counter);
  assert.equal(await matchTotp(secret,code,{now}),counter);assert.equal(await matchTotp(secret,code,{now,lastCounter:counter}),null);
  assert.equal(await matchTotp(secret,code,{now:now+90000}),null);assert.equal(await matchTotp(secret,'12345',{now}),null);
});

test('optional enrollment keeps non-enrolled accounts working, requires current credentials and stores no plaintext seed or recovery codes',async()=>{
  const api=await createMfaFixture();try{
    const snapshot=()=>JSON.stringify(['scores','participants','operators','competitions'].map(t=>api.db.prepare('SELECT * FROM '+t+' ORDER BY id').all())),before=snapshot();
    assert.equal((await api.ok('getAccountSecurityStatus',api.actor)).enabled,false);
    assert.equal((await api.call('beginMfaEnrollment',{password:'wrong',secretCode:'5061'},api.actor)).body.success,false);
    const enrolled=await api.enroll();assert.equal(enrolled.actor.judgeToken,'cookie');assert.equal(enrolled.recoveryCodes.length,8);
    assert.equal(new Set(enrolled.recoveryCodes).size,8);
    const stored=JSON.stringify(api.db.prepare("SELECT * FROM system_settings WHERE setting_key LIKE 'security.mfa.%'").all());
    assert.ok(!stored.includes(enrolled.setup.secret));for(const code of enrolled.recoveryCodes)assert.ok(!stored.includes(code));
    const status=await api.ok('getAccountSecurityStatus',enrolled.actor);assert.equal(status.enabled,true);assert.equal(status.recoveryCodesRemaining,8);
    assert.equal('secret' in status,false);assert.equal('recoveryCodes' in status,false);
    assert.equal((await api.call('getAdminConsoleData',api.actor)).body.success,false,'pre-enrollment token is revoked');
    assert.equal((await api.call('getAdminConsoleData',{name:api.actor.name,phone:api.actor.phone})).body.success,false,'identity-only compatibility cannot bypass authentication');
    assert.equal((await api.call('refreshAdminActor',{name:api.actor.name,phone:api.actor.phone,judgeToken:'expired'})).body.success,false);
    assert.equal((await api.call('judgeLogin',api.actor.name,api.actor.phone)).body.code,'ADMIN_LOGIN_REQUIRED','administrator has no weaker alternate login');
    assert.equal(snapshot(),before,'no competition, judge, participant or evaluation record changes');
  }finally{api.close();}
});

test('login is a five-minute non-privileged challenge; TOTP and recovery claims are atomic and one-use, with HttpOnly cookies',async()=>{
  const api=await createMfaFixture();try{
    const enrolled=await api.enroll();api.clearCookie();
    const first=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    assert.equal(first.success,false);assert.equal(first.mfaRequired,true);assert.equal(first.judgeToken,undefined);assert.equal(first.expiresIn,300);
    assert.equal((await api.call('getAdminConsoleData',{judgeToken:first.challengeToken})).body.success,false);
    assert.equal((await api.call('verifyMfaLogin',{challengeToken:first.challengeToken,code:enrolled.code})).body.success,false,'enrollment OTP cannot be reused');
    const second=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    const nextCode=await totpAt(enrolled.setup.secret,Math.floor(Date.now()/30000)+1);
    const results=await Promise.all([first,second].map(login=>api.call('verifyMfaLogin',{challengeToken:login.challengeToken,code:nextCode})));
    assert.equal(results.filter(r=>r.body.success).length,1,'same OTP in concurrent login challenges is accepted only once');
    const success=results.find(r=>r.body.success);assert.equal(success.body.judgeToken,'cookie');
    assert.match(success.response.headers.get('Set-Cookie'),/^__Host-kcl_session=[a-f0-9]{32}; Path=\/; Max-Age=21600; Secure; HttpOnly; SameSite=Strict$/);
    assert.equal((await api.ok('getAdminConsoleData',{judgeToken:'cookie'})).success,true);
    const recoveryLogin=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    const recoveryResults=await Promise.all([1,2].map(()=>api.call('verifyMfaLogin',{challengeToken:recoveryLogin.challengeToken,code:enrolled.recoveryCodes[0],useRecovery:true})));
    assert.equal(recoveryResults.filter(r=>r.body.success).length,1);
    assert.equal((await api.ok('getAccountSecurityStatus',{judgeToken:'cookie'})).recoveryCodesRemaining,7);
    const expired=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    api.db.prepare('UPDATE sessions SET expires_at=? WHERE token=?').run('2000-01-01T00:00:00.000Z',expired.challengeToken);
    assert.equal((await api.call('verifyMfaLogin',{challengeToken:expired.challengeToken,code:enrolled.recoveryCodes[1],useRecovery:true})).body.success,false);
    const logout=await api.call('logoutSession',{judgeToken:'cookie'});assert.match(logout.response.headers.get('Set-Cookie'),/Max-Age=0/);
    assert.equal((await api.call('getAdminConsoleData',{judgeToken:'cookie'})).body.success,false);
  }finally{api.close();}
});

test('recovery rotation and device change require fresh first/second factors, revoke old sessions and preserve all evaluations',async()=>{
  const api=await createMfaFixture();try{
    const enrolled=await api.enroll(),actor=enrolled.actor;
    const bad=await api.call('changeMfaRecoveryCodes',{password:'wrong',secretCode:'5061',code:enrolled.recoveryCodes[0],useRecovery:true,useRecentLogin:true},actor);assert.equal(bad.body.success,false);
    const rotated=await api.ok('changeMfaRecoveryCodes',{password:'local-qa-only',secretCode:'5061',code:enrolled.recoveryCodes[0],useRecovery:true},actor);
    assert.equal(rotated.recoveryCodes.length,8);assert.ok(rotated.recoveryCodes.every(code=>!enrolled.recoveryCodes.includes(code)));
    const login=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    assert.equal((await api.call('verifyMfaLogin',{challengeToken:login.challengeToken,code:enrolled.recoveryCodes[1],useRecovery:true})).body.success,false,'old recovery codes revoked');
    const disabled=await api.ok('disableAccountMfa',{password:'local-qa-only',secretCode:'5061',code:rotated.recoveryCodes[0],useRecovery:true},rotated.actor);
    assert.equal((await api.ok('getAccountSecurityStatus',disabled.actor)).enabled,false);
    const normal=await api.ok('adminLogin',api.actor.phone,'local-qa-only','5061');assert.equal(normal.mfaRequired,undefined);
    assert.equal((await api.call('verifyMfaLogin',{challengeToken:login.challengeToken,code:rotated.recoveryCodes[1],useRecovery:true})).body.success,false,'old pending login cannot survive disabling');
    assert.equal(api.db.prepare('SELECT COUNT(*) n FROM scores').get().n,0);
  }finally{api.close();}
});

test('simple enrollment reuses only a recent server-verified login, cancellation revokes the pending setup and contact edits retain MFA',async()=>{
  const api=await createMfaFixture();try{
    assert.equal((await api.ok('getAccountSecurityStatus',api.actor)).reauthenticationRequired,false);
    const setup=await api.ok('beginMfaEnrollment',{useRecentLogin:true},api.actor);
    await api.ok('cancelMfaEnrollment',{challengeToken:setup.challengeToken},api.actor);
    assert.equal((await api.call('completeMfaEnrollment',{challengeToken:setup.challengeToken,code:await totpAt(setup.secret,Math.floor(Date.now()/30000))},api.actor)).body.success,false);
    api.db.prepare('UPDATE sessions SET created_at=? WHERE token=?').run(new Date(Date.now()-360000).toISOString(),api.actor.judgeToken);
    assert.equal((await api.ok('getAccountSecurityStatus',api.actor)).reauthenticationRequired,true);
    assert.equal((await api.call('beginMfaEnrollment',{useRecentLogin:true,createdAt:new Date().toISOString()},api.actor)).body.code,'MFA_REAUTH_REQUIRED','client timestamps cannot bypass reauthentication');
    const enrolled=await api.enroll();
    const operator=api.db.prepare("SELECT * FROM operators WHERE account_type='ADMIN' ORDER BY id LIMIT 1").get();
    await api.ok('upsertOperatorAccount',{rowIndex:operator.id,accountType:'ADMIN',access:'ALL',name:'QA 이름 변경',phone:'01031809999',role:'관리자'},enrolled.actor);
    const login=(await api.call('adminLogin','01031809999','local-qa-only','5061')).body;
    assert.equal(login.mfaRequired,true,'editing contact details must not silently remove MFA');
    const actor=await api.ok('verifyMfaLogin',{challengeToken:login.challengeToken,code:enrolled.recoveryCodes[0],useRecovery:true});assert.equal(actor.name,'QA 이름 변경');
  }finally{api.close();}
});

test('non-admin MFA is shared across assigned competitions without granting management or other identities',async()=>{
  const api=await createMfaFixture();try{
    await api.rpc('upsertOperatorAccount',{accountType:'JUDGE',name:'MFA QA',phone:'01031800001',access:'KBC,MOB',role:'센서리 심사위원'},api.actor);
    const judge=await api.rpc('judgeLogin','MFA QA','01031800001'),enrolled=await api.enroll(judge,{});
    const status=await api.ok('getAccountSecurityStatus',enrolled.actor);assert.equal(status.isAdmin,false);
    assert.equal((await api.call('getAccountSecurityEvents',enrolled.actor)).body.success,false);
    assert.equal((await api.call('getAdminConsoleData',enrolled.actor)).body.success,false);
    assert.equal((await api.call('getReviewList','IKRC',enrolled.actor)).body.success,false);
    const login=(await api.call('judgeLogin','MFA QA','01031800001')).body;
    const result=await api.ok('verifyMfaLogin',{challengeToken:login.challengeToken,code:enrolled.recoveryCodes[0],useRecovery:true});
    assert.deepEqual(result.accessCodes,['KBC','MOB']);assert.equal(result.accountType,'JUDGE');
    const rejected=await api.handle({action:'getAccountSecurityStatus',args:[result]},{headers:{Cookie:api.cookie(),Origin:'https://untrusted.example'}});assert.equal(rejected.status,403);
  }finally{api.close();}
});

test('expired and other-session enrollment cannot enable MFA; missing encryption configuration leaves normal login and backup usable',async()=>{
  const api=await createMfaFixture();try{
    const setup=await api.ok('beginMfaEnrollment',{useRecentLogin:true},api.actor),code=await totpAt(setup.secret,Math.floor(Date.now()/30000));
    const other=await api.ok('adminLogin',api.actor.phone,'local-qa-only','5061');
    assert.equal((await api.call('completeMfaEnrollment',{challengeToken:setup.challengeToken,code},other)).body.success,false);
    assert.equal((await api.call('cancelMfaEnrollment',{challengeToken:setup.challengeToken},other)).body.success,false);
    api.db.prepare('UPDATE sessions SET expires_at=? WHERE token=?').run('2000-01-01T00:00:00.000Z',setup.challengeToken);
    assert.equal((await api.call('completeMfaEnrollment',{challengeToken:setup.challengeToken,code},api.actor)).body.success,false);
    assert.equal((await api.ok('getAccountSecurityStatus',api.actor)).enabled,false);
    delete api.env.KCL_SECURITY_MASTER_SECRET;
    assert.equal((await api.call('beginMfaEnrollment',{useRecentLogin:true},api.actor)).body.code,'MFA_SETUP_REQUIRED');
    const login=await api.ok('adminLogin',api.actor.phone,'local-qa-only','5061');assert.ok(login.judgeToken);
    assert.equal((await api.ok('beginAllCompetitionBackup',login)).success,true);
  }finally{api.close();}
});

test('MFA cookies preserve management scope for paper entry and backup; switching to an unenrolled account clears the old cookie',async()=>{
  const api=await createMfaFixture();try{
    await api.rpc('upsertOperatorAccount',{name:'QA 전환 계정',phone:'01031800003',accountType:'JUDGE',access:'MOB',role:'센서리 심사위원'},api.actor);
    const enrolled=await api.enroll();
    assert.equal((await api.ok('getPaperEntryRoster',{competitionCode:'KBC'},enrolled.actor)).success,true);
    const backup=await api.ok('beginAllCompetitionBackup',enrolled.actor);
    assert.equal((await api.ok('getAllCompetitionBackupPage',{backupId:backup.backupId,dataset:'scores'},enrolled.actor)).success,true);
    const switched=await api.call('judgeLogin','QA 전환 계정','01031800003');assert.equal(switched.body.success,true);assert.match(switched.response.headers.get('Set-Cookie'),/Max-Age=0/);
    assert.equal((await api.call('getAdminConsoleData',{judgeToken:'cookie'})).body.success,false);
    assert.equal((await api.ok('getAccountSecurityStatus',switched.body)).enabled,false);
  }finally{api.close();}
});

test('repeated wrong MFA attempts are durably limited per account even when the network address changes',async()=>{
  const api=await createMfaFixture();try{
    const enrolled=await api.enroll(),login=(await api.call('adminLogin',api.actor.phone,'local-qa-only','5061')).body;
    let result;
    for(let i=0;i<13;i++)result=(await api.call('verifyMfaLogin',{challengeToken:login.challengeToken,code:'not-a-valid-code'})).body;
    assert.equal(result.success,false);assert.match(result.message,/시도가 많습니다/);
    assert.equal((await api.call('verifyMfaLogin',{challengeToken:login.challengeToken,code:enrolled.recoveryCodes[0],useRecovery:true})).body.success,false);
    assert.equal((await api.ok('getAccountSecurityStatus',enrolled.actor)).recoveryCodesRemaining,8);
    assert.ok(api.db.prepare("SELECT COUNT(*) n FROM security_events WHERE action='MFA_VERIFICATION_FAILED'").get().n>=10);
  }finally{api.close();}
});
