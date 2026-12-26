// Profiles: pure rules (countdown, cleaning, retention, starter
// systems) and the account deletion endpoint's safety.
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { list as listBlobs, del as delBlobs } from '@vercel/blob';
import handler, { TABLES } from '../../api/delete-account.mjs';
import { cleanProfile, countdownText, daysUntilExam, displayName, examLabel, initials, goalLabel, EXAMS, parseDay } from '../lib/profile';
import { bestAndWorst, retentionBySystem, retentionPct } from '../lib/retention';
import { suggestedSystems, createFirstSystems } from '../lib/starterSystems';
import { EXPORT_TABLES } from '../lib/exportData';
import { DEFAULT_SYSTEMS } from '../lib/systems';
import { supabase } from '../lib/supabase';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('@vercel/blob', () => ({ list: jest.fn(), del: jest.fn() }));
jest.mock('../lib/supabase', () => ({ supabase: { from: jest.fn() } }));

const NOW = new Date(2026, 11, 22, 23, 30); // Tue 22 Dec, late evening

describe('profile rules', () => {
  test('countdown counts calendar days, not hours', () => {
    const p = { exam: 'step2ck', exam_date: '2027-03-16' };
    expect(daysUntilExam(p, NOW)).toBe(84);
    expect(countdownText(p, NOW)).toBe('84 days to Step 2 CK');
    expect(countdownText({ ...p, exam_date: '2026-12-23' }, NOW)).toBe('1 day to Step 2 CK');
    expect(countdownText({ ...p, exam_date: '2026-12-22' }, NOW)).toBe('Today is Step 2 CK');
    expect(countdownText({ ...p, exam_date: '2026-12-01' }, NOW)).toBe('');
    expect(countdownText({}, NOW)).toBe('');
    expect(countdownText({ exam: 'dental', exam_date: '2027-03-16' }, NOW)).toBe('84 days to your dental exam');
  });
  test('only known, trimmed columns are saved; empty means cleared', () => {
    expect(cleanProfile({ college: '  X  ', end_goal: '', user_id: 'someone-else', junk: 1 })).toEqual({ college: 'X', end_goal: null });
    expect(cleanProfile({ exam: 'plab', exam_other: 'old' })).toEqual({ exam: 'plab', exam_other: null });
    expect(examLabel({ exam: 'other', exam_other: 'FMGE' })).toBe('FMGE');
  });
  test('names and initials', () => {
    expect(displayName(null, { user_metadata: { full_name: 'Asha Rao' } })).toBe('Asha Rao');
    expect(displayName({ display_name: 'Ash' }, { user_metadata: { full_name: 'Asha Rao' } })).toBe('Ash');
    expect([initials('Asha K Rao'), initials('Asha'), initials('', 'z@x.y'), initials('')]).toEqual(['AR', 'A', 'Z', '·']);
    expect([goalLabel(90), goalLabel(120), goalLabel(30)]).toEqual(['1h 30m', '2h', '30m']);
  });
  test('exam ids match the database’s allowed list', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../../SUPABASE_MIGRATION_PROFILES.sql'), 'utf8');
    const allowed = /exam in \(([^)]*)\)/.exec(sql)[1].replace(/'/g, '').split(',');
    expect(EXAMS.map(e => e.value)).toEqual(allowed);
  });
});

describe('progress figures', () => {
  test('retention matches what Insights always computed', () => {
    const rows = [['A', 'good'], ['A', 'easy'], ['B', 'again'], ['B', 'good']].map(([system, rating]) => ({ system, rating }));
    expect(retentionPct(rows)).toBe(75);
    expect(bestAndWorst(retentionBySystem(rows))).toEqual({ best: ['A', 100], worst: ['B', 50] });
    expect(bestAndWorst({ A: 100, B: 100 })).toBe(null);
    expect(retentionPct([])).toBe(null);
  });
});

describe('starter systems', () => {
  test('every exam gets a list of unique names with colours', () => {
    EXAMS.forEach(({ value }) => {
      const list = suggestedSystems(value);
      expect(list.length).toBeGreaterThan(9);
      expect(new Set(list.map(s => s.name)).size).toBe(list.length);
      list.forEach(s => expect(s.color).toMatch(/^#[0-9a-f]{6}$/));
    });
    expect(suggestedSystems(null)).toBe(DEFAULT_SYSTEMS);
  });
  test('saving is insert-only: an existing list is never replaced', async () => {
    const insert = jest.fn(async () => ({ error: { code: '23505' } }));
    supabase.from.mockReturnValue({ insert });
    expect(await createFirstSystems('u1', suggestedSystems('dental'))).toBe(null);
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe('delete account endpoint', () => {
  let removed, deletedTables, admin, failTable;
  const call = async (body, auth = 'Bearer t') => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await handler({ method: 'POST', headers: { authorization: auth }, body }, res);
    return [res.status.mock.calls[0][0], res.json.mock.calls[0][0]];
  };
  beforeEach(() => {
    removed = []; deletedTables = []; failTable = null;
    process.env.BLOB_READ_WRITE_TOKEN = 'x';
    ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].forEach(k => delete process.env[k]);
    const files = { 'entry-images': ['a.jpg', 'b.jpg'], avatars: ['me.jpg'] };
    admin = {
      auth: { getUser: async () => ({ data: { user: { id: 'me' } }, error: null }), admin: { deleteUser: jest.fn(async () => ({ error: null })) } },
      storage: { from: (b) => ({
        list: async () => ({ data: files[b].map(name => ({ name })) }),
        remove: async (p) => { removed.push(...p.map(x => `${b}/${x}`)); files[b] = []; return { data: p }; } }) },
      from: (table) => ({
        select: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }) }),
        delete: () => ({ eq: async (col, id) => { deletedTables.push([table, col, id]); return { error: table === failTable ? { code: '57014', message: 'timeout' } : null }; } }) }),
    };
    createClient.mockReturnValue(admin);
    listBlobs.mockResolvedValue({ blobs: [{ url: 'blob:1' }], hasMore: false });
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => console.error.mockRestore()); // eslint-disable-line no-console

  test('refuses without a session or the typed confirmation, touching nothing', async () => {
    expect((await call({ confirm: 'DELETE' }, ''))[0]).toBe(401);
    expect((await call({}))[0]).toBe(400);
    expect((await call({ confirm: 'delete' }))[0]).toBe(400);
    expect(removed.concat(deletedTables)).toEqual([]);
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  test('deletes files, then every table, then the user: always the caller’s own id', async () => {
    expect(await call({ confirm: 'DELETE', userId: 'victim', user_id: 'victim' })).toEqual([200, { deleted: true }]);
    expect(removed.sort()).toEqual(['avatars/me/me.jpg', 'entry-images/me/a.jpg', 'entry-images/me/b.jpg']);
    expect(listBlobs).toHaveBeenCalledWith({ prefix: 'imported-decks/me/', cursor: undefined });
    expect(delBlobs).toHaveBeenCalledWith(['blob:1']);
    expect(deletedTables).toEqual(TABLES.map(t => [t, 'user_id', 'me']));
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith('me');
  });
  test('a failure part-way keeps the sign-in so it can be retried', async () => {
    failTable = 'entries';
    expect((await call({ confirm: 'DELETE' }))[0]).toBe(502);
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  test('stops if deck media exists but its storage isn’t configured', async () => {
    admin.from = () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 1 }] }) }) }), delete: () => { throw new Error('must not get here'); } });
    expect((await call({ confirm: 'DELETE' }))[0]).toBe(502);
  });
  test('export and deletion cover the same tables', () => {
    expect(EXPORT_TABLES.map(t => t[0]).sort()).toEqual([...TABLES].sort());
  });
});

test('no AI code reads profile data', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]));
  const root = path.join(__dirname, '../..');
  const files = [...walk(path.join(root, 'api')).filter(f => !f.endsWith('delete-account.mjs')), ...walk(path.join(root, 'src/services'))];
  files.forEach(f => expect([f, /profiles|lib\/profile|end_goal|target_specialty/.test(fs.readFileSync(f, 'utf8'))]).toEqual([f, false]));
});
