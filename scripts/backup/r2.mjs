// The R2 half of the backup.
//   node r2.mjs upload <file>     store an encrypted dump under database/
//   node r2.mjs download <file>   fetch the newest dump (or the one named in BACKUP_FILE)
//   node r2.mjs prune             keep the newest 8 dumps
//   node r2.mjs images            copy new note images from the app's bucket
//   node r2.mjs images-back       the other way: put back images the app's bucket lost
// The logs are public: counts only, never a file name.
import { readFile, writeFile } from 'node:fs/promises';
import { R2Provider } from '../../src/lib/media/MediaService.js';
import { KEEP, upload, newest, prune, copyImages } from './copy.mjs';

const bucket = (p, e = process.env) => new R2Provider({ accountId: e.R2_ACCOUNT_ID, accessKeyId: e[`${p}_R2_ACCESS_KEY_ID`],
  secretAccessKey: e[`${p}_R2_SECRET_ACCESS_KEY`], bucket: e[`${p}_R2_BUCKET`] });

async function main([command, file]) {
  const backup = bucket('BACKUP');
  if (command === 'upload') { await upload(backup, await readFile(file)); return 'The dump is stored.'; }
  if (command === 'download') { await writeFile(file, (await backup.read(process.env.BACKUP_FILE || await newest(backup))).bytes); return 'The dump is downloaded.'; }
  if (command === 'prune') { await prune(backup); return `At most ${KEEP} dumps are kept.`; }
  if (command !== 'images' && command !== 'images-back') throw new Error('Unknown command');
  const app = bucket('APP');
  const r = command === 'images' ? await copyImages({ from: app, to: backup }) : await copyImages({ from: backup, to: app, strip: 'images/', add: '' });
  if (r.failed || r.changed) throw new Error(`Some images need a look: ${r.failed} could not be copied, ${r.changed} differ between the buckets. The rest is done, and nothing was overwritten`);
  if (!r.found) throw new Error('No note images were found');
  return 'Every note image is in both buckets.';
}

main(process.argv.slice(2)).then(console.log, e => { console.log(`Failed: ${e.message.slice(0, 200)}`); process.exit(1); });
