// The server side of sharing: who may ask for what, and the images. The rules
// about notes and cards are tested in a real database: tests/db/sharing.test.sql
/** @jest-environment node */
import { createClient } from '@supabase/supabase-js';
import { shareHandler, copyShared, fitBatch } from '../lib/sharing/server';
import { countText } from '../lib/sharing/client';
import { r2FromEnv } from '../lib/media/MediaService';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('../lib/supabase', () => ({ supabase: {} }));
jest.mock('../lib/media/MediaService', () => ({ r2FromEnv: jest.fn() }));

const TOKEN = '11111111-2222-4333-8444-555555555555';
const ME = '00000000-0000-4000-8000-000000000002';
const SENDER = '00000000-0000-4000-8000-000000000001';
let calls, rows, files, r2, trashed;

const ask = async (body, signedIn = true) => {
  const res = { code: 0, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await shareHandler({ headers: signedIn ? { authorization: 'Bearer x' } : {}, body }, res);
  return res;
};

beforeEach(() => {
  process.env.REACT_APP_IMAGE_BASE_URL = 'https://img.test';
  jest.spyOn(console, 'error').mockImplementation(() => {});
  calls = []; rows = {}; trashed = [];
  files = new Set([`${SENDER}/a.png`, `${SENDER}/b.png`]);
  r2 = { copy: jest.fn(async (from, to) => files.has(from) && !!files.add(to)), putIfAbsent: jest.fn(async () => 'stored') };
  r2FromEnv.mockReturnValue(r2);
  createClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: ME } } }) },
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      const r = rows[fn];
      return r instanceof Error ? { data: null, error: { message: r.message } } : { data: r, error: null };
    },
    from: () => ({ upsert: async (x) => { trashed.push(...x.map(i => i.path)); return { error: null }; } }),
    storage: { from: () => ({ download: async () => ({ error: { message: '{}' } }), list: async () => ({ data: [], error: null }) }) },
  });
});
afterEach(() => { delete process.env.REACT_APP_IMAGE_BASE_URL; });

test('signed out you can only look', async () => {
  rows.share_preview = { state: 'ok' };
  expect((await ask({ share: 'preview', token: TOKEN }, false)).code).toBe(200);
  for (const share of ['create', 'list', 'off', 'begin', 'next', 'undo', 'report']) expect((await ask({ share, token: TOKEN }, false)).code).toBe(401);
  expect(calls.map(c => c[0])).toEqual(['share_preview']);
});

test('the user is the signed-in one, whatever the request says', async () => {
  rows.share_save_begin = { new: 1 };
  await ask({ share: 'begin', token: TOKEN, userId: SENDER, p_user: SENDER });
  expect(calls[0]).toEqual(['share_save_begin', { p_user: ME, p_token: TOKEN }]);
  expect((await ask({ share: 'begin', token: '1' })).code).toBe(404);
});

test('each note gets exactly its own copied images, in order, and a lost one is not pretended', async () => {
  rows.share_save_next = [
    { id: 'n1', kind: 'entry', images: [{ from: `${SENDER}/b.png`, to: `${ME}/1.png` }, { from: `${SENDER}/gone.png`, to: `${ME}/2.png` }, { from: `${SENDER}/a.png`, to: `${ME}/3.png` }] },
    { id: 'n2', kind: 'entry', images: [{ from: null, to: `${ME}/4.png` }] },
  ];
  rows.share_save_batch = { done: 2, total: 2 };
  expect((await ask({ share: 'next', token: TOKEN })).body).toEqual({ done: 2, total: 2 });
  const args = calls.find(c => c[0] === 'share_save_batch')[1];
  expect(args.p_items).toEqual([{ id: 'n1', images: [`${ME}/1.png`, `${ME}/3.png`] }, { id: 'n2', images: [] }]);
  expect(args.p_user).toBe(ME);
});

test('when an image can’t be copied right now, the batch is not saved', async () => {
  rows.share_save_next = [{ id: 'n1', kind: 'entry', images: [{ from: `${SENDER}/a.png`, to: `${ME}/1.png` }] }];
  r2.copy.mockRejectedValue(new Error('timeout'));
  const res = await ask({ share: 'next', token: TOKEN });
  expect(res.code).toBe(502);
  expect(res.body.error).not.toMatch(/timeout/);
  expect(calls.some(c => c[0] === 'share_save_batch')).toBe(false);
});

test('an unreadable original is an error, a missing one is not', async () => {
  const db = (found) => ({ storage: { from: () => ({ download: async () => ({ error: { message: '{}' } }), list: async () => ({ data: found, error: null }) }) } });
  await expect(copyShared({ r2, db: db([{ name: 'x.png' }]), from: `${SENDER}/x.png`, to: `${ME}/1.png` })).rejects.toThrow('not read');
  expect(await copyShared({ r2, db: db([]), from: `${SENDER}/x.png`, to: `${ME}/1.png` })).toBe(false);
});

test('a batch stays small', () => {
  const item = (n) => ({ images: Array(n).fill({}) });
  expect(fitBatch([item(30), item(10), item(1)])).toHaveLength(2);
  expect(fitBatch([item(90), item(1)])).toHaveLength(1);
});

test('undo puts only its own unused images in the trash', async () => {
  rows.share_undo = { entries: 1, cards: 0, kept: 0, images: [`${ME}/1.png`, `${ME}/2.png`, `${SENDER}/a.png`] };
  rows.image_paths_in_use = [`${ME}/2.png`];
  expect((await ask({ share: 'undo', token: TOKEN })).body).toEqual({ entries: 1, cards: 0, kept: 0 });
  expect(trashed).toEqual([`${ME}/1.png`]);
});

test('limits are explained in plain words', async () => {
  rows.share_save_begin = new Error('SAVE_LIMIT');
  const res = await ask({ share: 'begin', token: TOKEN });
  expect([res.code, res.body.error]).toEqual([429, 'You have added a lot from links today. Try again tomorrow.']);
  expect(countText({ entries: 1, cards: 1200, images: 2 })).toBe('1 note, 1,200 flashcards and 2 images');
});
