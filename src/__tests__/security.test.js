// The fixes from the security review: who may run an import, the daily AI
// limit, and colours from someone else's shared note.
import { createClient } from '@supabase/supabase-js';
import { markedTextToHtml } from '../lib/highlights';
import { archivePath, isOwnArchivePath, isOwnArchiveUrl } from '../lib/importedDecks/archivePath';
import { allowAI, MAX_AI_CHARS, MAX_REQUESTS_PER_DAY } from '../services/ai/dailyLimit';
import importProcess from '../../api/import-process.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('unzipper', () => ({ Open: { custom: jest.fn() } }));
jest.mock('@vercel/blob', () => ({ head: jest.fn(), get: jest.fn(), del: jest.fn() }));
jest.mock('sqlite3', () => ({}));
jest.mock('sqlite', () => ({ open: jest.fn() }));
const blob = require('@vercel/blob');

const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
const STORE = 'https://abc.private.blob.vercel-storage.com';

beforeEach(() => jest.clearAllMocks());

describe('import-process', () => {
  const job = { id: 'j1', user_id: 'alice', status: 'completed', deck_id: 'd', blob_url: '' };
  const db = (row, userId) => {
    const updates = [];
    const chain = { then: (ok) => ok({ data: [], count: 0, error: null }), maybeSingle: async () => ({ data: row }) };
    ['select', 'eq', 'in'].forEach(m => { chain[m] = () => chain; });
    chain.update = (u) => { updates.push(u); return chain; };
    createClient.mockReturnValue({
      auth: { getUser: async () => (userId ? { data: { user: { id: userId } } } : { data: {}, error: { message: 'bad' } }) },
      from: () => chain,
    });
    return updates;
  };
  const run = async (headers) => {
    const res = makeRes();
    await importProcess({ method: 'POST', query: { jobId: 'j1' }, headers }, res);
    return res.status.mock.calls[0][0];
  };

  test('needs a signed-in owner', async () => {
    db(job, null);
    expect(await run({})).toBe(401);
    expect(await run({ authorization: 'Bearer nope' })).toBe(401);
    expect(await run({ 'x-import-key': 'guess' })).toBe(401);
    db(job, 'mallory');
    expect(await run({ authorization: 'Bearer ok' })).toBe(404);
    db(job, 'alice');
    expect(await run({ authorization: 'Bearer ok' })).toBe(200);
  });

  test('never opens or deletes a file outside the owner\'s folder', async () => {
    db({ ...job, blob_url: `${STORE}/imported-decks/bob/deck.apkg` }, 'alice');
    expect(await run({ authorization: 'Bearer ok' })).toBe(200);
    const updates = db({ ...job, status: 'pending', blob_url: `${STORE}/imported-decks/bob/deck.apkg` }, 'alice');
    expect(await run({ authorization: 'Bearer ok' })).toBe(500);
    expect(updates.some(u => u.status === 'failed')).toBe(true);
    expect(blob.head).not.toHaveBeenCalled();
    expect(blob.del).not.toHaveBeenCalled();
  });
});

test('an upload path belongs to one user', () => {
  const path = archivePath('alice', 'C:\\x/../My Deck (1).apkg');
  expect(path).toBe('imported-decks/alice/My_Deck__1_.apkg');
  expect(isOwnArchivePath(path, 'alice')).toBe(true);
  expect(isOwnArchivePath(path, 'bob')).toBe(false);
  expect(isOwnArchivePath('imported-decks/alice/../bob/x.apkg', 'alice')).toBe(false);
  expect(isOwnArchivePath('deck.apkg', 'alice')).toBe(false);
  expect(isOwnArchiveUrl(`${STORE}/${path}`, 'alice')).toBe(true);
  expect(isOwnArchiveUrl(`https://evil.example/${path}`, 'alice')).toBe(false);
  expect(isOwnArchiveUrl('', 'alice')).toBe(false);
});

describe('allowAI', () => {
  const counting = (result) => createClient.mockReturnValue({ rpc: async () => result });

  test('stops one account after the daily limit, and very long text', async () => {
    counting({ data: MAX_REQUESTS_PER_DAY, error: null });
    expect(await allowAI(makeRes(), 'u', 'x')).toBe(true);
    counting({ data: MAX_REQUESTS_PER_DAY + 1, error: null });
    const res = makeRes();
    expect(await allowAI(res, 'u', 'x')).toBe(false);
    expect(res.status).toHaveBeenCalledWith(429);
    const long = makeRes();
    expect(await allowAI(long, 'u', 'x'.repeat(MAX_AI_CHARS + 1))).toBe(false);
    expect(long.status).toHaveBeenCalledWith(400);
  });

  test('a broken counter does not block studying', async () => {
    counting({ data: null, error: { message: 'down' } });
    expect(await allowAI(makeRes(), 'u', 'x')).toBe(true);
  });
});

test('a highlight colour from a shared note cannot carry HTML', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const html = markedTextToHtml('hello world', [{ start: 0, end: 5, color: { bg: evil, text: evil } }], '', false);
  expect(html).not.toContain('<img');
  expect(html).toContain('#fef08a');
  expect(markedTextToHtml('hello', [{ start: 0, end: 5, color: { bg: '#bbf7d0', text: '#14532d' } }], '', false)).toContain('#bbf7d0');
});
