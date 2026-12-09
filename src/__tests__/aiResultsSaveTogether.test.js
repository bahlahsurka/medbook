// "Key Points not being saved": Key Points and Flashcards are generated
// separately and both save into entries.ai_sections. Each used to save the
// whole column from a snapshot taken when its button was clicked, so when
// both ran at once the one that finished second wiped the other's fresh
// result. Now each write re-reads the saved column and changes only its own
// part, and the result is also written to the entry's copies in other
// systems (same title + notes).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// ---- In-memory `entries` table behind a minimal supabase-js-like builder ----
const mockDb = { entries: [], flashcards: [] };
function mockQuery(table) {
  const filters = [];
  let op = 'select', payload = null;
  const rows = () => mockDb[table].filter(r => filters.every(f => f(r)));
  const run = () => {
    if (op === 'update') { rows().forEach(r => Object.assign(r, JSON.parse(JSON.stringify(payload)))); return { data: null, error: null }; }
    return { data: JSON.parse(JSON.stringify(rows())), error: null };
  };
  const b = {
    select() { return b; },
    update(p) { op = 'update'; payload = p; return b; },
    insert() { return Promise.resolve({ error: null }); },
    eq(k, v) { filters.push(r => r[k] === v); return b; },
    neq(k, v) { filters.push(r => r[k] !== v); return b; },
    in(k, vs) { filters.push(r => vs.includes(r[k])); return b; },
    limit() { return b; },
    order() { return b; },
    single() { const { data } = run(); return Promise.resolve({ data: data[0] || null, error: data[0] ? null : { message: 'not found' } }); },
    maybeSingle() { const { data } = run(); return Promise.resolve({ data: data[0] || null, error: null }); },
    then(res, rej) { return Promise.resolve(run()).then(res, rej); },
  };
  return b;
}
jest.mock('../lib/supabase', () => ({ supabase: { from: (t) => mockQuery(t), storage: { from: () => ({}) } } }));

// ---- AI service: each call returns a promise the test resolves by hand ----
const mockPending = {};
const mockDeferred = (name) => new Promise((resolve) => { mockPending[name] = resolve; });
jest.mock('../services/ai', () => {
  const actual = jest.requireActual('../services/ai');
  return {
    __esModule: true,
    ...actual,
    default: {
      isConfigured: () => true,
      analyzeReview: () => mockDeferred('analyze'),
      generateKeyPoints: () => mockDeferred('keyPoints'),
      activeModel: () => 'm', activeProvider: () => 'groq', wasFallback: () => false, getRequestCount: () => 1,
    },
  };
});

const { ThemeProvider } = require('../lib/theme');
const DetailView = require('../components/DetailView').default;

global.IS_REACT_ACT_ENVIRONMENT = true;
const NOTES = 'Cannabis use has been associated with erectile dysfunction in several studies.';
const base = { user_id: 'u1', title: 'Cannabis And ED', notes: NOTES, difficulty: 'Medium', created_at: new Date().toISOString(),
  pinned: false, images: [], highlights: [], ai_sections: {} };

let container, root;
beforeEach(() => {
  mockDb.entries = [
    { ...base, id: 'e1', system: 'Psychiatry' },
    { ...base, id: 'e2', system: 'Endocrinology' },               // copy in another system
    { ...base, id: 'e3', system: 'Cardiology', notes: 'Different notes entirely, not a copy.' },
  ];
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = async () => { for (let i = 0; i < 20; i++) await act(async () => { await Promise.resolve(); }); };
const generateIn = (selector) => {
  const btn = [...container.querySelector(selector).querySelectorAll('button')].find(b => /Generate/.test(b.textContent));
  act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

test('Key Points and Flashcards generated at the same time are both saved — on the entry and its copy', async () => {
  const onUpdated = jest.fn();
  const onCopiesUpdated = jest.fn();
  act(() => {
    root.render(<ThemeProvider><DetailView entry={mockDb.entries[0]} userId="u1" onBack={() => {}} onDeleted={() => {}}
      onUpdated={onUpdated} onCopiesUpdated={onCopiesUpdated} onPrev={() => {}} onNext={() => {}} hasPrev={false} hasNext={false} /></ThemeProvider>);
  });

  generateIn('.mb-e-fc');   // flashcards first …
  generateIn('.mb-e-kp');   // … then Key Points, while flashcards are still running
  await flush();

  // Key Points finish first, flashcards second (the order that used to lose Key Points).
  mockPending.keyPoints({ keyPoints: { topic: 't', sections: [{ heading: 'H', bullets: [{ text: 'b', emphasis: 'normal' }] }] },
    generatedAt: '2026-12-09T00:00:00Z', model: 'm', sourceNotesLength: NOTES.length, sourceContentHash: 'h' });
  await flush();
  mockPending.analyze({ keyLearningPoints: [], highYield: [], clinicalPearls: [], redFlags: [], relatedTopics: [],
    flashcards: [{ front: 'Q?', back: 'A.' }] });
  await flush();

  const [e1, e2, e3] = mockDb.entries;
  expect(e1.ai_sections.keyPoints?.content.sections[0].heading).toBe('H');
  expect(e1.ai_sections.flashcards).toEqual([{ front: 'Q?', back: 'A.' }]);
  // The copy in another system got both too; an unrelated entry did not.
  expect(e2.ai_sections.keyPoints?.content.sections[0].heading).toBe('H');
  expect(e2.ai_sections.flashcards).toEqual([{ front: 'Q?', back: 'A.' }]);
  expect(e3.ai_sections).toEqual({});
  expect(onCopiesUpdated).toHaveBeenCalledWith([expect.objectContaining({ id: 'e2', system: 'Endocrinology' })]);
});
