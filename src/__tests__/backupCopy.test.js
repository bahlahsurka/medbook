// The R2 half of the weekly backup: adds only, leaves Anki media out, keeps 8 dumps.
import { createHash } from 'crypto';
import { upload, newest, prune, copyImages } from '../../scripts/backup/copy.mjs';

const A = '11111111-1111-4111-8111-111111111111', DECK = '22222222-2222-4222-8222-222222222222';
const md5 = (b) => createHash('md5').update(b).digest('hex');
const bucket = (files = {}) => {
  const m = new Map(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)]));
  return { m, delete: jest.fn(async (keys) => keys.forEach(k => m.delete(k))),
    list: async (p = '') => new Map([...m].filter(([k]) => k.startsWith(p)).map(([k, b]) => [k, { etag: md5(b), size: b.length }])),
    read: async (k) => ({ bytes: m.get(k), type: 'image/png' }),
    putIfAbsent: jest.fn(async (k, b) => { if (m.has(k)) return 'exists'; m.set(k, b); return 'stored'; }) };
};

test('copies only new note images, never Anki media, and never overwrites', async () => {
  const app = bucket({ [`${A}/1.png`]: 'one', [`${A}/2.png`]: 'two', [`${A}/3.png`]: 'NEW', [`${A}/${DECK}/${'a'.repeat(64)}`]: 'anki', 'speed-check': 'x' });
  const backup = bucket({ [`images/${A}/1.png`]: 'one', [`images/${A}/3.png`]: 'old', [`images/${A}/gone.png`]: 'kept' });
  expect(await copyImages({ from: app, to: backup })).toEqual({ found: 3, copied: 1, failed: 0, changed: 1 });
  expect(backup.putIfAbsent.mock.calls.map(c => c[0])).toEqual([`images/${A}/2.png`]);
  expect(backup.m.get(`images/${A}/3.png`).toString()).toBe('old');
  expect(backup.m.has(`images/${A}/gone.png`)).toBe(true); // deleted in the app, still backed up
  expect(app.delete).not.toHaveBeenCalled();
  expect(app.putIfAbsent).not.toHaveBeenCalled();
});

test('a damaged download is not stored, and the rest carries on', async () => {
  const app = bucket({ [`${A}/1.png`]: 'one', [`${A}/2.png`]: 'two' }), backup = bucket();
  app.read = async (k) => ({ bytes: k.endsWith('1.png') ? Buffer.from('onX') : app.m.get(k), type: 'image/png' });
  expect(await copyImages({ from: app, to: backup })).toMatchObject({ copied: 1, failed: 1 });
  expect([...backup.m.keys()]).toEqual([`images/${A}/2.png`]);
});

test('puts back only what the app lost', async () => {
  const app = bucket({ [`${A}/1.png`]: 'one' }), backup = bucket({ [`images/${A}/1.png`]: 'one', [`images/${A}/2.png`]: 'two', 'database/x': 'd' });
  expect(await copyImages({ from: backup, to: app, strip: 'images/', add: '' })).toMatchObject({ found: 2, copied: 1 });
  expect([...app.m.keys()].sort()).toEqual([`${A}/1.png`, `${A}/2.png`]);
});

test('stops before R2 would start to cost money', async () => {
  const app = bucket({ [`${A}/1.png`]: 'one' }), backup = bucket();
  await expect(copyImages({ from: app, to: backup, limit: 2 })).rejects.toThrow('free 10 GB');
  expect(backup.m.size).toBe(0);
});

test('keeps the newest 8 dumps and touches nothing else', async () => {
  const backup = bucket({ [`images/${A}/1.png`]: 'one', 'database/notes.txt': 'mine' });
  for (let d = 1; d <= 10; d++) await upload(backup, Buffer.from(`dump ${d}`), new Date(Date.UTC(2027, 0, d, 1, 23)));
  await expect(upload(backup, Buffer.from('again'), new Date(Date.UTC(2027, 0, 10, 1, 23)))).rejects.toThrow('exists already');
  expect(await prune(backup)).toBe(2);
  expect(backup.delete.mock.calls).toEqual([[['database/2027-01-01T01-23-00Z.dump.gpg', 'database/2027-01-02T01-23-00Z.dump.gpg']]]);
  expect(await newest(backup)).toBe('database/2027-01-10T01-23-00Z.dump.gpg');
  expect(await prune(backup)).toBe(0);
  expect(backup.m.size).toBe(10);
});
