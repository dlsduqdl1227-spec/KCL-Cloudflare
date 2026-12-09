import {readStoredZip} from '../public/assets/backup-zip.js';
const codes=['KBC','KTCC','MOC','MOB','KCR','IKRC','KCAC'];
const tables={competitions:'competitions',operators:'operators',participants:'participants',scores:'scores',operating_records:'sessions',operating_settings:'system_settings'};
export async function verifyOperationalBackup(input){
  const entries=readStoredZip(input),decoder=new TextDecoder(),manifest=JSON.parse(decoder.decode(entries.get('manifest.json')||new Uint8Array()));
  if(manifest.format!=='KCL_OPERATIONAL_BACKUP'||manifest.schemaVersion!==1||JSON.stringify(manifest.competitionCodes)!==JSON.stringify(codes)||manifest.snapshotPolicy!=='bounded-live-read-not-point-in-time'||!Array.isArray(manifest.files)||!Array.isArray(manifest.datasets))throw new Error('INVALID_BACKUP_MANIFEST');
  const listed=new Set(),rows=Object.fromEntries(Object.keys(tables).map(key=>[key,[]])),identities=new Map();
  for(const file of manifest.files){
    if(!file||listed.has(file.name)||file.name==='manifest.json')throw new Error('DUPLICATE_BACKUP_FILE');listed.add(file.name);
    const bytes=entries.get(file.name);if(!bytes||bytes.byteLength!==file.size)throw new Error('MISSING_BACKUP_FILE');
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==file.sha256)throw new Error('BACKUP_FILE_HASH_MISMATCH');
    if(file.name.startsWith('_data/')){
      const part=JSON.parse(decoder.decode(bytes));
      if(!Object.hasOwn(tables,part.dataset)||part.table!==tables[part.dataset]||!Array.isArray(part.rows)||!new RegExp('^_data/'+part.dataset+'/part-[0-9]{4}\\.json$').test(file.name))throw new Error('INVALID_BACKUP_DATASET');
      const metadata=manifest.datasets.find(item=>item.key===part.dataset),columns=new Set((metadata?.columns||[]).map(item=>item.name));
      for(const row of part.rows){
        if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!columns.has(key)))throw new Error('INVALID_BACKUP_ROW');
        const identity=part.table==='sessions'?row.token:part.table==='system_settings'?row.setting_key:row.id,key=part.dataset+':'+identity;
        if(identity==null||identities.has(key))throw new Error('DUPLICATE_BACKUP_RECORD');identities.set(key,true);rows[part.dataset].push(row);
      }
    }
  }
  if(entries.size!==listed.size+1)throw new Error('UNLISTED_BACKUP_FILE');
  if(manifest.datasets.length!==Object.keys(tables).length||new Set(manifest.datasets.map(item=>item.key)).size!==Object.keys(tables).length)throw new Error('INVALID_BACKUP_DATASETS');
  for(const [key,table]of Object.entries(tables)){
    const metadata=manifest.datasets.find(item=>item.key===key);
    if(metadata?.table!==table||!Number.isSafeInteger(metadata.count)||metadata.count<0||rows[key].length!==metadata.count||rows[key].length!==manifest.counts?.[key])throw new Error('BACKUP_RECORD_COUNT_MISMATCH');
  }
  return {verified:true,manifest,rows};
}
