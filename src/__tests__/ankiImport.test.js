/** @jest-environment node */
// A real .apkg goes through the real import: decks, notes, cards and pictures
// end up with the right user, and the file is removed only after that.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Blob } from 'buffer';
import { createClient } from '@supabase/supabase-js';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import handler from '../../api/import-process.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('@vercel/blob', () => ({ head: jest.fn(), get: jest.fn(), del: jest.fn() }));
const blob = require('@vercel/blob');

let apkg, dir;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apkg-'));
  const db = await open({ filename: path.join(dir, 'collection.anki2'), driver: sqlite3.Database });
  await db.exec(`create table col (decks text, models text); create table notes (id integer, guid text, mid integer, tags text, flds text, sfld text);
    create table cards (id integer, nid integer, did integer, ord integer)`);
  await db.run('insert into col values (?, ?)', JSON.stringify({ 1: { id: 1, name: 'Default' }, 10: { id: 10, name: 'Step 2' }, 11: { id: 11, name: 'Step 2::Renal' } }),
    JSON.stringify({ 5: { id: 5, name: 'Basic', type: 0, flds: [{ name: 'Front' }, { name: 'Back' }], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{Back}}' }], css: '.card{}' } }));
  for (let i = 1; i <= 3; i++) {
    await db.run('insert into notes values (?,?,5,?,?,?)', i, `g${i}`, ' renal high-yield ', `Q${i} <img src="kidney.png">\u001fA${i}`, `Q${i}`);
    await db.run('insert into cards values (?,?,11,0)', 100 + i, i);
  }
  await db.close();
  fs.writeFileSync(path.join(dir, 'media'), JSON.stringify({ 0: 'kidney.png', 1: 'same-picture.png' }));
  fs.writeFileSync(path.join(dir, '0'), 'PICTURE'); fs.writeFileSync(path.join(dir, '1'), 'PICTURE');
  execFileSync('zip', ['-q', 'deck.apkg', 'collection.anki2', 'media', '0', '1'], { cwd: dir });
  apkg = fs.readFileSync(path.join(dir, 'deck.apkg'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

// Just enough of Supabase, in memory.
function fakeDb(tables, files) {
  const from = (name) => {
    const rows = (tables[name] = tables[name] || []);
    let picked = (r) => true, op = null, one = false, count = false;
    const q = {
      select: (_, o) => { count = !!o?.count; return q; },
      insert: (v) => { op = () => { const made = [].concat(v).map((r, i) => ({ id: `${name}-${rows.length + i}`, ...r })); rows.push(...made); return made; }; return q; },
      update: (v) => { op = () => rows.filter(picked).map(r => Object.assign(r, v)); return q; },
      single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; }, limit: () => q, order: () => q, range: () => q,
      then: (ok, no) => Promise.resolve().then(() => {
        const out = op ? op() : rows.filter(picked);
        return { data: one ? out[0] || null : out, count: count ? out.length : null, error: null };
      }).then(ok, no),
    };
    const and = (f) => { const before = picked; picked = (r) => before(r) && f(r); return q; };
    q.eq = (c, v) => and(r => r[c] === v); q.in = (c, v) => and(r => v.includes(r[c])); q.is = q.eq;
    q.lte = (c, v) => and(r => r[c] != null && r[c] <= v); q.neq = (c, v) => and(r => r[c] !== v); q.or = () => q; q.not = () => q;
    return q;
  };
  return {
    from, auth: { getUser: async () => ({ data: { user: { id: 'alice' } } }) },
    storage: { from: () => ({ upload: async (key, body) => { files[key] = String(body); return { error: null }; } }) },
  };
}

test('imports every card and picture for its owner, once', async () => {
  delete process.env.R2_ACCOUNT_ID;
  const url = 'https://s.private.blob.vercel-storage.com/imported-decks/alice/deck-x1.apkg';
  const tables = { import_jobs: [{ id: 'j', user_id: 'alice', blob_url: url, status: 'pending', import_media: true }] }, files = {};
  createClient.mockReturnValue(fakeDb(tables, files));
  blob.head.mockResolvedValue({ size: apkg.length });
  blob.get.mockImplementation(async (_, { headers }) => {
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(headers.Range);
    return { stream: new Blob([apkg.subarray(+a, b ? +b + 1 : undefined)]).stream() };
  });
  let cardsWhenDeleted = null;
  blob.del.mockImplementation(async () => { cardsWhenDeleted = tables.imported_cards?.length; });

  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  const call = () => handler({ method: 'POST', query: { jobId: 'j' }, headers: { authorization: 'Bearer t' } }, res);
  await call();
  expect(res.json).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'completed', notes: 3, cards: 3 }));

  const [parent, renal] = tables.imported_decks;
  expect([parent.display_name, renal.display_name, renal.parent_id]).toEqual(['Step 2', 'Renal', parent.id]);
  expect(tables.imported_notes.map(n => [n.user_id, n.fields[1], n.tags])).toEqual([1, 2, 3].map(i => ['alice', `A${i}`, ['renal', 'high-yield']]));
  tables.imported_cards.forEach((c, i) => expect(c).toMatchObject({ user_id: 'alice', deck_id: renal.id, note_id: tables.imported_notes[i].id, state: 'new', due_at: null }));
  // Two names, one picture: stored once, found under both names.
  expect(Object.entries(files)).toEqual([[expect.stringMatching(/^alice\//), 'PICTURE']]);
  expect(tables.imported_media.map(m => m.anki_filename).sort()).toEqual(['kidney.png', 'same-picture.png']);
  expect(blob.del).toHaveBeenCalledWith(url);
  expect(cardsWhenDeleted).toBe(3);

  await call(); // pressed again, or a second tab
  expect(tables.imported_cards).toHaveLength(3);
});
