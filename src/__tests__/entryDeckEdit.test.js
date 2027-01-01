// A flashcard edited in the entry (or in My Cards) after it was added to the
// deck: the same deck row changes, its review progress stays, and it can't
// be added a second time.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const mockDb = { entries: [], flashcards: [] };
let mockFail = null;
let mockId = 0;
const mockCopy = (x) => JSON.parse(JSON.stringify(x));
function mockQuery(table) {
  const filters = [];
  let op = 'select', payload = null;
  const rows = () => mockDb[table].filter(r => filters.every(f => f(r)));
  const run = () => {
    if (mockFail === `${op} ${table}`) return { data: null, error: { message: 'offline' } };
    if (op === 'insert') { const added = payload.map(p => ({ id: `new${++mockId}`, state: 'new', review_count: 0, ...p })); mockDb[table].push(...added); return { data: mockCopy(added), error: null }; }
    const hit = rows();
    if (op === 'update') hit.forEach(r => Object.assign(r, mockCopy(payload)));
    if (op === 'delete') mockDb[table] = mockDb[table].filter(r => !hit.includes(r));
    return { data: mockCopy(hit), error: null };
  };
  const one = () => { const { data, error } = run(); return Promise.resolve({ data: data?.[0] || null, error }); };
  const b = {
    select() { return b; }, limit() { return b; }, order() { return b; },
    update(p) { op = 'update'; payload = p; return b; },
    delete() { op = 'delete'; return b; },
    insert(p) { op = 'insert'; payload = p; return b; },
    eq(k, v) { filters.push(r => r[k] === v); return b; },
    neq(k, v) { filters.push(r => r[k] !== v); return b; },
    in(k, vs) { filters.push(r => vs.includes(r[k])); return b; },
    single: one, maybeSingle: one,
    then(res, rej) { return Promise.resolve(run()).then(res, rej); },
  };
  return b;
}
jest.mock('../lib/supabase', () => ({ supabase: { from: (t) => mockQuery(t), storage: { from: () => ({}) } } }));
let mockCards = [];
jest.mock('../services/ai', () => {
  const actual = jest.requireActual('../services/ai');
  return { __esModule: true, ...actual, default: { isConfigured: () => true, analyzeReview: async () => ({ flashcards: mockCards }),
    generateKeyPoints: async () => null, activeModel: () => 'm', activeProvider: () => 'groq', wasFallback: () => false, getRequestCount: () => 1 } };
});
const { ThemeProvider } = require('../lib/theme');
const DetailView = require('../components/DetailView').default;
const { syncEntryCard } = require('../lib/entryDeck');
global.IS_REACT_ACT_ENVIRONMENT = true;

const Q = 'First step in hyperkalemia with ECG changes?', A = 'IV calcium gluconate';
let box, root;
const flush = async () => { for (let i = 0; i < 25; i++) await act(async () => { await Promise.resolve(); }); };
function Host() {
  const [entry, setEntry] = React.useState(mockDb.entries[0]);
  return <ThemeProvider><DetailView entry={entry} userId="u1" onBack={() => {}} onDeleted={() => {}} onUpdated={setEntry}
    onCopiesUpdated={() => {}} onPrev={() => {}} onNext={() => {}} hasPrev={false} hasNext={false} /></ThemeProvider>;
}
const open = async () => { act(() => { root.render(<Host key={Math.random()} />); }); await flush(); };
const panel = () => box.querySelector('.mb-e-fc');
const button = (re) => [...panel().querySelectorAll('button')].find(b => re.test(b.getAttribute('aria-label') || b.textContent.trim()));
const click = async (re) => { const b = button(re); expect(b).toBeTruthy(); act(() => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await flush(); };
const type = (label, value) => act(() => {
  const el = panel().querySelector(`textarea[aria-label="${label}"]`);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const inDeck = () => mockDb.flashcards.map(r => [r.question, r.answer]);

beforeEach(() => {
  mockFail = null; mockId = 0; mockCards = [];
  mockDb.entries = [{ id: 'e1', user_id: 'u1', system: 'Renal', title: 'K', notes: 'Hyperkalemia with ECG changes: calcium gluconate first.',
    difficulty: 'Medium', created_at: new Date().toISOString(), pinned: false, images: [], highlights: [],
    ai_sections: { keyPoints: { content: { topic: 't', sections: [] } }, flashcards: [{ front: Q, back: A }, { front: 'Fastest potassium shift?', back: 'Insulin with glucose' }] } }];
  mockDb.flashcards = [{ id: 'd1', user_id: 'u1', system: 'Renal', source_entry_id: 'e1', question: Q, answer: A, state: 'review', review_count: 6, interval_days: 21 }];
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('editing a card that is in the deck rewrites that row; reopening and "Add all" make no second one', async () => {
  await open();
  await click(/^Edit card 1$/);
  type('Question 1', 'Hyperkalemia with peaked T waves: first drug?');
  type('Answer 1', 'Calcium gluconate');
  await click(/^Save card$/);
  expect(mockDb.flashcards).toHaveLength(1);
  expect(mockDb.flashcards[0]).toMatchObject({ id: 'd1', question: 'Hyperkalemia with peaked T waves: first drug?', answer: 'Calcium gluconate', review_count: 6, interval_days: 21, state: 'review' });
  expect(mockDb.entries[0].ai_sections.flashcards[0]).toEqual({ front: 'Hyperkalemia with peaked T waves: first drug?', back: 'Calcium gluconate', edited: true });
  expect(mockDb.entries[0].ai_sections.keyPoints).toBeTruthy();
  await open();
  expect(panel().textContent).toContain('In my deck');
  await click(/^Add all \(1\)$/);
  expect(inDeck()).toEqual([['Hyperkalemia with peaked T waves: first drug?', 'Calcium gluconate'], ['Fastest potassium shift?', 'Insulin with glucose']]);
  expect(panel().textContent).toContain('All in my deck');
});

test('a card just added can be edited straight away; two edits in a row stay one card', async () => {
  await open();
  await click(/^Add to my deck$/);
  for (const text of ['Fastest way to shift potassium into cells?', 'Which drug shifts potassium fastest?']) {
    await click(/^Edit card 2$/); type('Question 2', text); await click(/^Save card$/);
  }
  expect(inDeck()).toEqual([[Q, A], ['Which drug shifts potassium fastest?', 'Insulin with glucose']]);
});

test('editing a card that is not in the deck adds nothing', async () => {
  await open();
  await click(/^Edit card 2$/); type('Answer 2', 'Insulin'); await click(/^Save card$/);
  expect(inDeck()).toEqual([[Q, A]]);
  expect(mockDb.entries[0].ai_sections.flashcards[1].back).toBe('Insulin');
});

test('a failed save says so, keeps the text open, and a retry finishes without a second card', async () => {
  await open();
  await click(/^Edit card 1$/); type('Question 1', 'New wording?');
  mockFail = 'update entries';
  await click(/^Save card$/);
  expect(panel().textContent).toContain("Couldn't save the card");
  expect(panel().querySelector('textarea[aria-label="Question 1"]').value).toBe('New wording?');
  mockFail = null;
  await click(/^Save card$/);
  expect(inDeck()).toEqual([['New wording?', A]]);
  expect(mockDb.entries[0].ai_sections.flashcards[0].front).toBe('New wording?');
});

const FRESH = [{ front: 'Hyperkalemia with ECG changes: first step?', back: 'Calcium gluconate IV' }, { front: 'Which drug removes potassium from the body?', back: 'Patiromer' }];

test('Re-generate asks, then deletes every deck card made from this entry (and its copies), and nothing else', async () => {
  const row = (id, extra) => ({ id, user_id: 'u1', system: 'Renal', source_entry_id: null, question: `${id}?`, answer: id, ...extra });
  mockDb.entries.push({ ...mockCopy(mockDb.entries[0]), id: 'copy', system: 'Cardiology' },
    { ...mockCopy(mockDb.entries[0]), id: 'other', notes: 'Different notes' });
  mockDb.flashcards.push(row('older', { source_entry_id: 'e1' }), row('fromCopy', { source_entry_id: 'copy', system: 'Cardiology' }),
    row('unlinked', { question: 'Fastest potassium shift?', answer: 'Insulin with glucose' }),
    row('mine'), row('fromOther', { source_entry_id: 'other', question: Q, answer: A }), row('someoneElse', { user_id: 'u2', source_entry_id: 'e1' }));
  mockCards = FRESH;
  await open();
  await click(/Re-generate/);
  expect(panel().textContent).toContain('The 4 cards from this entry in your deck will be deleted');
  expect(mockDb.flashcards).toHaveLength(7);
  await click(/^Keep old cards$/);
  expect(mockDb.flashcards).toHaveLength(7);
  expect(mockDb.entries[0].ai_sections.flashcards[0].front).toBe(Q);
  await click(/Re-generate/); await click(/^Replace cards$/);
  expect(mockDb.flashcards.map(r => r.id)).toEqual(['mine', 'fromOther', 'someoneElse']);
  expect(mockDb.entries[0].ai_sections.flashcards).toEqual(FRESH);
  expect(mockDb.entries[0].ai_sections.keyPoints).toBeTruthy();
  await click(/^Add all \(2\)$/);
  expect(mockDb.flashcards.slice(3).map(r => r.answer)).toEqual(['Calcium gluconate IV', 'Patiromer']);
});

test('nothing in the deck and nothing edited: Re-generate just runs; an edited card is asked about', async () => {
  mockDb.flashcards = []; mockCards = FRESH;
  await open();
  await click(/Re-generate/);
  expect(mockDb.entries[0].ai_sections.flashcards).toEqual(FRESH);
  await click(/^Edit card 2$/); type('Answer 2', 'Patiromer by mouth'); await click(/^Save card$/);
  await click(/Re-generate/);
  expect(panel().textContent).toContain('including the ones you edited');
});

test('the old cards stay in the deck when no new ones could be made, saved or checked', async () => {
  await open();
  const before = mockCopy(mockDb);
  await click(/Re-generate/); await click(/^Replace cards$/);       // the AI returned none
  expect(mockDb).toEqual(before);
  mockCards = FRESH; mockFail = 'update entries';
  await click(/Re-generate/); await click(/^Replace cards$/);       // saving failed
  expect(mockDb).toEqual(before);
  mockFail = 'select flashcards';
  await click(/Re-generate/);
  expect(panel().textContent).toContain("Couldn't check your deck");
  expect(mockDb).toEqual(before);
  mockFail = 'delete flashcards';
  await click(/Re-generate/); await click(/^Replace cards$/);
  expect(panel().textContent).toContain("couldn't be deleted from your deck");
  expect(mockDb.flashcards).toHaveLength(1);
});

test('a card edited in My Cards changes in its entry too, so it still counts as in the deck', async () => {
  Object.assign(mockDb.flashcards[0], { question: 'Edited there?', answer: 'Yes, calcium' });
  const patch = await syncEntryCard({ entryId: 'e1', oldQuestion: Q, question: 'Edited there?', answer: 'Yes, calcium' });
  expect(patch).toMatchObject({ id: 'e1', system: 'Renal' });
  await open();
  await click(/^Add all \(1\)$/);
  expect(mockDb.flashcards).toHaveLength(2);
});

test('deleting a card asks, then deletes it from the entry and the deck, with its copies, and nothing else', async () => {
  const row = (id, extra) => ({ id, user_id: 'u1', system: 'Renal', source_entry_id: null, question: Q, answer: A, ...extra });
  mockDb.entries.push({ ...mockCopy(mockDb.entries[0]), id: 'copy', system: 'Cardiology' });
  mockDb.flashcards.push(row('fromCopy', { source_entry_id: 'copy', system: 'Cardiology' }), row('unlinked'),
    row('otherSystem', { system: 'GI' }), row('older', { source_entry_id: 'e1', question: 'Older?', answer: 'Older' }),
    row('card2', { source_entry_id: 'e1', question: 'Fastest potassium shift?', answer: 'Insulin with glucose' }), row('someoneElse', { user_id: 'u2' }));
  await open();
  const before = mockCopy(mockDb);
  await click(/^Delete card 1$/);
  expect(panel().textContent).toContain('deleted from your deck too');
  await click(/^Keep card$/);
  expect(mockDb).toEqual(before);
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(mockDb.flashcards.map(r => r.id)).toEqual(['otherSystem', 'older', 'card2', 'someoneElse']);
  for (const e of mockDb.entries) expect(e.ai_sections.flashcards.map(c => c.front)).toEqual(['Fastest potassium shift?']);
  expect(mockDb.entries[0].ai_sections.keyPoints).toBeTruthy();
  expect(panel().textContent).toContain('All in my deck');
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(mockDb.flashcards.map(r => r.id)).toEqual(['otherSystem', 'older', 'someoneElse']);
  await open();
  expect(button(/^Generate$/)).toBeTruthy();
});

test('deleting: a card not in the deck leaves the deck alone; its older wording goes; a question you wrote stays', async () => {
  await open();
  await click(/^Delete card 2$/);
  expect(panel().textContent).not.toContain('from your deck too');
  await click(/^Delete card$/);
  expect(inDeck()).toEqual([[Q, A]]);
  mockDb.flashcards[0].answer = 'Calcium gluconate, IV';
  mockDb.flashcards.push({ id: 'mine', user_id: 'u1', system: 'Renal', source_entry_id: null, question: Q, answer: 'My own answer' });
  await open();
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(mockDb.flashcards.map(r => r.id)).toEqual(['mine']);
});

test('a delete that fails says so, and can be tried again', async () => {
  await open();
  const before = mockCopy(mockDb);
  mockFail = 'select flashcards';
  await click(/^Delete card 1$/);
  expect(panel().textContent).toContain("Couldn't check your deck");
  mockFail = 'delete flashcards';
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(panel().textContent).toContain("Couldn't delete the card");
  expect(mockDb).toEqual(before);
  mockFail = 'update entries';
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(mockDb.entries).toEqual(before.entries);
  expect(mockDb.flashcards).toEqual([]);
  mockFail = null;
  await click(/^Delete card 1$/); await click(/^Delete card$/);
  expect(mockDb.entries[0].ai_sections.flashcards).toHaveLength(1);
});
