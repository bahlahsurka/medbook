// Saving and editing a note through the real screens: the right user, the
// right note, and its images in the order they were added.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../lib/theme';
import AddEntry from '../components/AddEntry';
import DetailView from '../components/DetailView';
import { supabase } from '../lib/supabase';
import { snapshotImage, uploadEntryImage } from '../lib/imageUpload';

jest.mock('../lib/supabase', () => ({ supabase: { from: jest.fn(), auth: { getSession: async () => ({ data: { session: null } }) } } }));
jest.mock('../lib/imageUpload', () => ({
  ...jest.requireActual('../lib/imageUpload'),
  snapshotImage: jest.fn(),
  uploadEntryImage: jest.fn(),
}));
jest.mock('../lib/draftImages', () => ({ loadDraftImages: async () => [], saveDraftImages: () => {}, clearDraftImages: () => {} }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, box, writes, failWith;
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const url = (user, name) => `https://img/${user}/${name}`;

beforeEach(() => {
  localStorage.clear(); writes = []; failWith = null;
  snapshotImage.mockImplementation(async (f) => ({ name: f.name }));
  // The first picture takes longest to upload: order must not depend on speed.
  uploadEntryImage.mockReset().mockImplementation(async (userId, img) => {
    await new Promise(r => setTimeout(r, img.name.startsWith('1') ? 25 : 1));
    return url(userId, img.name);
  });
  supabase.from.mockImplementation((table) => {
    const call = { table, eq: [] };
    const answer = () => (failWith ? { data: null, error: { message: failWith } }
      : { data: call.insert ? call.insert.map((r, i) => ({ id: `new${i}`, ...r })) : { ...NOTE, ...call.update }, error: null });
    const q = {
      insert: (rows) => { call.insert = rows; writes.push(call); return q; },
      update: (f) => { call.update = f; writes.push(call); return q; },
      then: (ok) => Promise.resolve(call.insert || call.update ? answer() : { data: [], error: null }).then(ok),
      single: async () => answer(), maybeSingle: async () => ({ data: null, error: null }),
    };
    ['select', 'in', 'order', 'limit', 'range', 'gte', 'not', 'is'].forEach(m => { q[m] = () => q; });
    q.eq = (c, v) => { call.eq.push([c, v]); return q; };
    return q;
  });
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

const NOTE = { id: 'note-7', user_id: 'alice', title: 'Old Title', system: 'Renal', difficulty: 'Medium', created_at: '2026-12-01T00:00:00Z',
  pinned: false, images: [url('alice', 'old.png')], highlights: [], notes: 'Old notes.', review_count: 3, next_review: '2027-02-01T00:00:00Z' };
const type = (input, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const write = (editor, text) => act(() => { editor.textContent = text; editor.dispatchEvent(new Event('input', { bubbles: true })); });
const press = (label) => act(() => {
  const b = [...box.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === label || x.textContent.trim() === label);
  if (!b) throw new Error(`no button "${label}" in ${[...box.querySelectorAll('button')].map(x => x.getAttribute('aria-label') || x.textContent)}`);
  b.click();
});
const pick = (...names) => act(() => {
  const input = box.querySelector('input[type=file]');
  Object.defineProperty(input, 'files', { configurable: true, value: names.map(n => new File(['x'], n, { type: 'image/png' })) });
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

test('a new note is saved for the signed-in user with its pictures in order', async () => {
  const onSaved = jest.fn();
  act(() => root.render(<ThemeProvider><AddEntry activeSystem="Renal" color="#123456" userId="alice" userSystems={[{ name: 'Renal', color: '#123456' }]} onSaved={onSaved} onCancel={() => {}} /></ThemeProvider>));
  await settle();
  type(box.querySelector('input[placeholder^="e.g."]'), 'acute kidney injury');
  write(box.querySelector('[contenteditable=true]'), '  Check the urine output.  ');
  pick('1.png', '2.png', '3.png');
  await settle();
  const save = [...box.querySelectorAll('button')].find(b => b.textContent.includes('Save to 1 system'));
  act(() => { save.click(); save.click(); }); // an impatient double tap
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  expect(writes).toHaveLength(1);
  expect(writes[0].insert).toEqual([expect.objectContaining({ user_id: 'alice', system: 'Renal', title: 'Acute Kidney Injury', notes: 'Check the urine output.',
    images: ['1.png', '2.png', '3.png'].map(n => url('alice', n)), review_count: 0 })]);
  expect(onSaved).toHaveBeenCalledTimes(1);
});

describe('editing', () => {
  const open = async () => {
    const onUpdated = jest.fn();
    act(() => root.render(<ThemeProvider><DetailView entry={NOTE} userId="alice" onUpdated={onUpdated} onBack={() => {}} onDeleted={() => {}} onPrev={() => {}} onNext={() => {}} onDirtyChange={() => {}} /></ThemeProvider>));
    await settle();
    press('Edit entry'); await settle();
    return onUpdated;
  };

  test('changes only that note, keeps its picture and adds the new one after it', async () => {
    const onUpdated = await open();
    write(box.querySelector('[contenteditable=true]'), 'New notes.');
    pick('2.png');
    await settle();
    press('Save Changes'); await act(async () => { await new Promise(r => setTimeout(r, 60)); });
    const edit = writes.filter(w => w.table === 'entries');
    expect(edit).toHaveLength(1);
    expect(edit[0].eq).toEqual([['id', 'note-7']]);
    expect(edit[0].update).toEqual({ title: 'Old Title', notes: 'New notes.', difficulty: 'Medium', images: [url('alice', 'old.png'), url('alice', '2.png')], highlights: [] });
    expect(onUpdated.mock.calls[0][0]).toMatchObject({ id: 'note-7', review_count: 3, next_review: NOTE.next_review });
  });

  test('a failed save keeps what was typed and does not upload the picture again', async () => {
    const onUpdated = await open();
    write(box.querySelector('[contenteditable=true]'), 'Typed on a train.');
    pick('2.png');
    await settle();
    failWith = 'no connection';
    press('Save Changes'); await act(async () => { await new Promise(r => setTimeout(r, 60)); });
    expect(onUpdated).not.toHaveBeenCalled();
    expect(box.textContent).toContain('Your changes are still here');
    expect(box.querySelector('[contenteditable=true]').textContent).toBe('Typed on a train.');
    failWith = null;
    press('Save Changes'); await act(async () => { await new Promise(r => setTimeout(r, 60)); });
    expect(uploadEntryImage).toHaveBeenCalledTimes(1);
    expect(onUpdated.mock.calls[0][0].images).toEqual([url('alice', 'old.png'), url('alice', '2.png')]);
  });
});
