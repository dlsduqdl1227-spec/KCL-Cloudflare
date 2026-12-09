import test from 'node:test';
import assert from 'node:assert/strict';
import {createAllDebriefFixture} from './helpers/all-debrief-fixture.mjs';
import {prepareZipEntry,createStoredZip,readStoredZip} from '../public/assets/backup-zip.js';
import {verifyOperationalBackup} from '../lib/operational-backup.mjs';

async function raw(api,action,...args){return (await api.handle({action,args})).json();}
async function collect(api,actor=api.actor){
  const start=await api.rpc('beginAllCompetitionBackup',actor),counts={},parts=[];
  for(const dataset of start.datasets){let after=0,count=0,page=0;for(;;){const result=await api.rpc('getAllCompetitionBackupPage',{backupId:start.backupId,dataset:dataset.key,after},actor);parts.push({name:'_data/'+dataset.key+'/part-'+String(++page).padStart(4,'0')+'.json',content:JSON.stringify({schemaVersion:1,dataset:dataset.key,table:dataset.table,rows:result.rows,readAt:result.readAt})});count+=result.rows.length;after=result.nextCursor;if(result.done)break;}counts[dataset.key]=count;}
  const finished=await api.rpc('finishAllCompetitionBackup',{backupId:start.backupId,counts},actor);
  const entries=await Promise.all(parts.map(part=>prepareZipEntry(part.name,part.content))),manifest={...start,format:'KCL_OPERATIONAL_BACKUP',counts,collectedThrough:finished.completedAt,files:entries.map(({name,size,sha256})=>({name,size,sha256}))};
  entries.push(await prepareZipEntry('manifest.json',JSON.stringify(manifest)));return {start,entries,blob:createStoredZip(entries)};
}

test('all seven competitions, all rounds/statuses, blind mappings, original tags/comments and inline attachments survive a verified backup and isolated recovery',async()=>{
  const api=await createAllDebriefFixture(),target=await createAllDebriefFixture();try{
    const source=api.db.prepare("SELECT id,payload_json FROM scores WHERE competition_code='KCAC' ORDER BY id LIMIT 1").get(),payload=JSON.parse(source.payload_json);
    payload.judgeToken='DO_NOT_EXPORT_AUTH_TOKEN';payload.rows[0].extraFields.직접작성코멘트='원문: =SUM(1,2) / 산미·단맛 3.6점';payload.rows[0].media={snapshots:[{dataUrl:'data:image/png;base64,SYNTHETIC_IMAGE'}]};
    api.db.prepare('UPDATE scores SET payload_json=?,signature_data=? WHERE id=?').run(JSON.stringify(payload),'data:image/png;base64,SYNTHETIC_SIGNATURE',source.id);
    api.db.prepare('INSERT INTO sessions(token,kind,payload_json,expires_at,created_at) VALUES(?,?,?,?,?)').run('IKRC_SEED_RESULT:QA','IKRC_SEED_RESULT',JSON.stringify({competitionCode:'IKRC',bonus:2,judgeToken:'DO_NOT_EXPORT_AUX_TOKEN'}),'2099-01-01','2026-12-09');
    api.db.prepare('INSERT INTO sessions(token,kind,payload_json,expires_at,created_at) VALUES(?,?,?,?,?)').run('DO_NOT_EXPORT_LOGIN_TOKEN','MFA_LOGIN_V1','{"secret":"DO_NOT_EXPORT_SEED"}','2099-01-01','2026-12-09');
    api.db.prepare('INSERT INTO system_settings VALUES(?,?,?,?)').run('security.mfa.v1:TEST','{"secret":"DO_NOT_EXPORT_MFA"}','2026-12-09','QA');
    api.db.prepare('INSERT INTO system_settings VALUES(?,?,?,?)').run('ikrc_final_judge_roster','{"headOperatorId":1,"sensoryOperatorIds":[2,3,4,5,6]}','2026-12-09','QA');
    const snapshot=()=>JSON.stringify(['scores','participants','operators','competitions'].map(table=>api.db.prepare('SELECT * FROM '+table+' ORDER BY id').all())),before=snapshot();
    const archive=await collect(api),bytes=new Uint8Array(await archive.blob.arrayBuffer()),verified=await verifyOperationalBackup(bytes);
    assert.equal(verified.verified,true);assert.deepEqual(verified.manifest.competitionCodes,['KBC','KTCC','MOC','MOB','KCR','IKRC','KCAC']);
    assert.equal(verified.rows.scores.length,api.db.prepare('SELECT COUNT(*) n FROM scores').get().n);
    const restored=verified.rows.scores.find(row=>row.id===source.id),restoredPayload=JSON.parse(restored.payload_json);
    assert.equal(restoredPayload.rows[0].extraFields.직접작성코멘트,payload.rows[0].extraFields.직접작성코멘트);
    assert.equal(restored.signature_data,'data:image/png;base64,SYNTHETIC_SIGNATURE');assert.equal(restoredPayload.rows[0].media.snapshots[0].dataUrl,'data:image/png;base64,SYNTHETIC_IMAGE');
    assert.equal(restoredPayload.judgeToken,undefined);assert.equal(verified.rows.operating_records.length,1);assert.equal(verified.rows.operating_records[0].token,'IKRC_SEED_RESULT:QA');
    const text=[...readStoredZip(bytes).values()].map(value=>new TextDecoder().decode(value)).join('');assert.doesNotMatch(text,/DO_NOT_EXPORT_/);
    // Recovery is confined to another disposable fixture. Never touch live D1.
    for(const dataset of verified.manifest.datasets){
      const table=dataset.table,columns=target.db.prepare('PRAGMA table_info('+table+')').all().map(row=>row.name);
      if(!['sessions','system_settings'].includes(table))target.db.prepare('DELETE FROM '+table).run();
      for(const row of verified.rows[dataset.key]){const keys=Object.keys(row).filter(key=>columns.includes(key));target.db.prepare('INSERT OR REPLACE INTO '+table+' ('+keys.map(key=>'"'+key+'"').join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...keys.map(key=>row[key]));}
    }
    assert.equal(target.db.prepare('SELECT signature_data FROM scores WHERE id=?').get(source.id).signature_data,restored.signature_data);
    assert.deepEqual(target.db.prepare('SELECT competition_code,round,judge_name,total_score,review_status FROM scores ORDER BY id').all(),api.db.prepare('SELECT competition_code,round,judge_name,total_score,review_status FROM scores ORDER BY id').all());
    assert.deepEqual(target.db.prepare('SELECT * FROM participants ORDER BY id').all(),api.db.prepare('SELECT * FROM participants ORDER BY id').all());
    assert.equal(snapshot(),before,'backup never writes competition scores, identities, assignments or configuration');
  }finally{api.close();target.close();}
});

test('full backup requires a real administrator session, is owner-bound, bounded and cannot read auth/MFA tables or arbitrary SQL',async()=>{
  const api=await createAllDebriefFixture();try{
    await api.rpc('upsertOperatorAccount',{name:'QA 담당 팀장',phone:'01031900001',accountType:'TEAMLEAD',access:'MOB',role:'대회팀장'},api.actor);
    const lead=await api.rpc('judgeLogin','QA 담당 팀장','01031900001');
    for(const actor of [{},{name:api.actor.name,phone:api.actor.phone},lead,{judgeToken:'made-up',type:'ADMIN'}])assert.equal((await raw(api,'beginAllCompetitionBackup',actor)).success,false);
    const backup=await api.rpc('beginAllCompetitionBackup',api.actor),owner2=await api.rpc('adminLogin',api.actor.phone,'local-qa-only','5061');
    assert.equal((await raw(api,'getAllCompetitionBackupPage',{backupId:backup.backupId,dataset:'scores'},owner2)).success,false);
    for(const dataset of ['otps','security_events','security.mfa','scores; DROP TABLE scores'])assert.equal((await raw(api,'getAllCompetitionBackupPage',{backupId:backup.backupId,dataset},api.actor)).success,false);
    for(const after of [-1,'0 OR 1=1',Number.MAX_SAFE_INTEGER])assert.equal((await raw(api,'getAllCompetitionBackupPage',{backupId:backup.backupId,dataset:'scores',after},api.actor)).success,false);
    assert.equal((await raw(api,'finishAllCompetitionBackup',{backupId:backup.backupId,counts:{}},api.actor)).code,'BACKUP_INCOMPLETE');
    await api.rpc('cancelAllCompetitionBackup',{backupId:backup.backupId},api.actor);
    assert.equal((await raw(api,'getAllCompetitionBackupPage',{backupId:backup.backupId,dataset:'scores'},api.actor)).success,false);
  }finally{api.close();}
});

test('changed record counts or malformed JSON do not produce a false completed backup',async()=>{
  const api=await createAllDebriefFixture();try{
    const backup=await api.rpc('beginAllCompetitionBackup',api.actor),counts=Object.fromEntries(backup.datasets.map(item=>[item.key,item.count]));
    api.db.prepare('DELETE FROM scores WHERE id=(SELECT MIN(id) FROM scores)').run();
    assert.equal((await raw(api,'finishAllCompetitionBackup',{backupId:backup.backupId,counts},api.actor)).code,'BACKUP_CHANGED');
    const next=await api.rpc('beginAllCompetitionBackup',api.actor);api.db.prepare("UPDATE participants SET extra_json='not-json' WHERE id=(SELECT MIN(id) FROM participants)").run();
    const result=await raw(api,'getAllCompetitionBackupPage',{backupId:next.backupId,dataset:'participants'},api.actor);assert.equal(result.success,false);assert.equal(result.code,'BACKUP_INVALID_JSON');
    assert.equal(api.db.prepare('SELECT extra_json FROM participants ORDER BY id LIMIT 1').get().extra_json,'not-json','an unreadable original is not silently repaired or lost');
  }finally{api.close();}
});

test('ZIP UTF-8 names, SHA-256/CRC integrity and path/bounds checks reject corrupt and unsafe archives',async()=>{
  const entry=await prepareZipEntry('KCAC/코멘트.json','{"원문":"동물 주제"}'),blob=createStoredZip([entry]),bytes=new Uint8Array(await blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(readStoredZip(bytes).get(entry.name)),'{"원문":"동물 주제"}');
  for(const path of ['../secrets','/absolute','a/../b','C:\\secret','a\\b','a//b'])await assert.rejects(()=>prepareZipEntry(path,'x'));
  assert.throws(()=>createStoredZip([entry,entry]));const corrupted=bytes.slice();corrupted[30+new TextEncoder().encode(entry.name).length]^=1;assert.throws(()=>readStoredZip(corrupted),/ZIP_CRC_MISMATCH/);
});
