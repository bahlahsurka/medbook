import { flashcardTarget, dedupeFlashcards, parseFlashcards, FLASHCARDS_SYSTEM_INSTRUCTION, buildFlashcardsPrompt } from '../services/ai/FlashcardsPromptBuilder';
import { GEMINI_KEY_POINTS_ADDENDUM } from '../services/ai/KeyPointsPromptBuilder';
import { estimateTokens } from '../services/ai/aiRouter';

test('card count scales with the note: 3 for short notes, 10 at most', () => {
  expect(flashcardTarget(100)).toBe(3);
  expect(flashcardTarget(1000)).toBe(4);
  expect(flashcardTarget(2000)).toBe(8);
  expect(flashcardTarget(9000)).toBe(10);
});

test('the instructions are short (old analysis prompt was ~1.8k tokens)', () => {
  expect(estimateTokens(FLASHCARDS_SYSTEM_INSTRUCTION)).toBeLessThan(400);
  expect(buildFlashcardsPrompt('NOTES', 5)).toContain('up to 5 flashcards');
});

test('near-duplicate and empty cards are dropped, first kept', () => {
  const cards = dedupeFlashcards([
    { front: 'What is the first step in hyperkalemia with ECG changes?', back: 'IV calcium gluconate to stabilize the myocardium.' },
    { front: 'First step for hyperkalemia with ECG changes?', back: 'Calcium gluconate IV.' },
    { front: 'Which drug shifts potassium into cells fastest?', back: 'Insulin with glucose.' },
    { front: '', back: 'x' },
    { front: '==Kayexalate== removes potassium how?', back: 'Exchanges sodium for potassium in the colon.' },
  ]);
  expect(cards.map(c => c.front)).toEqual([
    'What is the first step in hyperkalemia with ECG changes?',
    'Which drug shifts potassium into cells fastest?',
    'Kayexalate removes potassium how?',
  ]);
});

test('parseFlashcards caps the total and rejects non-JSON', () => {
  const many = { flashcards: Array.from({ length: 20 }, (_, i) => ({ front: `Distinct question number ${i} about topic${i}`, back: `answer${i}` })) };
  expect(parseFlashcards(JSON.stringify(many), 5)).toHaveLength(5);
  expect(() => parseFlashcards('not json')).toThrow();
});

test('Gemini Key Points rules ban the old section headings and long bullets', () => {
  expect(GEMINI_KEY_POINTS_ADDENDUM).toMatch(/at most 20 words/);
  for (const h of ['High Yield', 'Clinical Pearls', 'Red Flags', 'Key Learning Points']) expect(GEMINI_KEY_POINTS_ADDENDUM).toContain(h);
});
