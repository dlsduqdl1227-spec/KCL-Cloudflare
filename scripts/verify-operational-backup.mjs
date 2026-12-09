import fs from 'node:fs';
import {verifyOperationalBackup} from '../lib/operational-backup.mjs';
// Read-only verification. No extraction, credential import or live DB restore.
try{
  if(!process.argv[2])throw new Error('Usage: node scripts/verify-operational-backup.mjs <KCL backup.zip>');
  await verifyOperationalBackup(new Uint8Array(fs.readFileSync(process.argv[2])));
  console.log('KCL_OPERATIONAL_BACKUP_VERIFIED true');
}catch(error){console.error('KCL_OPERATIONAL_BACKUP_VERIFIED false: '+error.message);process.exitCode=1;}
