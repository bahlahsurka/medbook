import { generateForNewEntry } from '../lib/newEntryAi';
import { supabase } from '../lib/supabase';
import AIService from '../services/ai';

jest.mock('../lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('../services/ai', () => ({ __esModule: true, default: {
  generateKeyPoints: jest.fn(), analyzeReview: jest.fn(), activeModel: () => 'm', activeProvider: () => 'groq' } }));

const rows = [{ id: 'a', system: 'Cardio', title: 'HF' }, { id: 'b', system: 'Renal', title: 'HF' }];
let calls;
function fakeDb({ existing = [] } = {}) {
  calls = { update: [], insert: [] };
  supabase.from.mockImplementation((table) => {
    const q = {
      update: (f) => ({ in: (col, ids) => { calls.update.push({ table, f, ids }); return Promise.resolve({ error: null }); } }),
      select: () => q, eq: () => q,
      in: () => Promise.resolve({ data: existing.map(question => ({ question })), error: null }),
      insert: (r) => { calls.insert.push(r); return Promise.resolve({ error: null }); },
    };
    return q;
  });
}
const kpResult = { keyPoints: { topic: 't', sections: [] }, generatedAt: 'now', model: 'm' };

test('saves Key Points + cards on every copy, adds new cards to the first system once, toasts', async () => {
  fakeDb({ existing: ['Q1?'] });
  AIService.generateKeyPoints.mockResolvedValue(kpResult);
  AIService.analyzeReview.mockResolvedValue({ flashcards: [{ front: 'Q1?', back: 'A1' }, { front: 'Q2?', back: 'A2' }, { front: 'Q2?', back: 'dup' }] });
  const notify = jest.fn(); const onPatched = jest.fn();
  await generateForNewEntry({ rows, notes: 'n', highlights: [], userId: 'u', onPatched, notify });
  expect(calls.update).toHaveLength(1);
  expect(calls.update[0].ids).toEqual(['a', 'b']);
  expect(calls.update[0].f.ai_sections.keyPoints.content).toEqual(kpResult.keyPoints);
  expect(calls.update[0].f.ai_sections.flashcards).toHaveLength(3);
  expect(calls.insert).toEqual([[{ user_id: 'u', question: 'Q2?', answer: 'A2', system: 'Cardio', source_entry_id: 'a' }]]);
  expect(onPatched.mock.calls[0][0].map(p => p.id)).toEqual(['a', 'b']);
  expect(notify).toHaveBeenCalledWith('“HF”: Key Points ready · 1 flashcard added to your deck');
});

test('a failed generation keeps the other result and warns', async () => {
  fakeDb();
  AIService.generateKeyPoints.mockRejectedValue(new Error('x'));
  AIService.analyzeReview.mockResolvedValue({ flashcards: [{ front: 'Q?', back: 'A' }] });
  const notify = jest.fn();
  await generateForNewEntry({ rows, notes: 'n', highlights: [], userId: 'u', notify });
  expect(calls.update[0].f.ai_sections.keyPoints).toBeUndefined();
  expect(calls.insert).toHaveLength(1);
  expect(notify).toHaveBeenCalledWith("“HF”: 1 flashcard added to your deck. Couldn't make Key Points. Open the entry to try again", 'warn');
});

test('Key Points only (Save + Key Points) never calls the flashcard AI or the deck', async () => {
  fakeDb();
  AIService.analyzeReview.mockClear();
  AIService.generateKeyPoints.mockResolvedValue(kpResult);
  const notify = jest.fn();
  await generateForNewEntry({ rows, notes: 'n', highlights: [], userId: 'u', notify, flashcards: false });
  expect(AIService.analyzeReview).not.toHaveBeenCalled();
  expect(calls.insert).toHaveLength(0);
  expect(Object.keys(calls.update[0].f.ai_sections)).toEqual(['keyPoints']);
  expect(notify).toHaveBeenCalledWith('“HF”: Key Points ready');
});

test('Flashcards only never requests Key Points', async () => {
  fakeDb();
  AIService.generateKeyPoints.mockClear();
  AIService.analyzeReview.mockResolvedValue({ flashcards: [{ front: 'Q?', back: 'A' }] });
  const notify = jest.fn();
  await generateForNewEntry({ rows, notes: 'n', highlights: [], userId: 'u', notify, keyPoints: false, flashcards: true });
  expect(AIService.generateKeyPoints).not.toHaveBeenCalled();
  expect(calls.update[0].f.ai_sections.keyPoints).toBeUndefined();
  expect(calls.insert).toHaveLength(1);
  expect(notify).toHaveBeenCalledWith('“HF”: 1 flashcard added to your deck');
});

test('nothing ticked does nothing', async () => {
  fakeDb();
  AIService.generateKeyPoints.mockClear(); AIService.analyzeReview.mockClear();
  const notify = jest.fn();
  await generateForNewEntry({ rows, notes: 'n', highlights: [], userId: 'u', notify, keyPoints: false, flashcards: false });
  expect(AIService.generateKeyPoints).not.toHaveBeenCalled();
  expect(AIService.analyzeReview).not.toHaveBeenCalled();
  expect(calls.update).toHaveLength(0);
  expect(notify).not.toHaveBeenCalled();
});
