import { isCaseBound, isRewordingOf, flashcardsParser, mergeRegenerated, isSameFact, FLASHCARDS_SCHEMA, flashcardTarget, dedupeFlashcards, parseFlashcards, FLASHCARDS_SYSTEM_INSTRUCTION, buildFlashcardsPrompt } from '../services/ai/FlashcardsPromptBuilder';
import { GEMINI_KEY_POINTS_ADDENDUM } from '../services/ai/KeyPointsPromptBuilder';
import { estimateTokens } from '../services/ai/aiRouter';

test('card count scales with the note: 3 for short notes, 8 at most', () => {
  expect(flashcardTarget(100)).toBe(3);
  expect(flashcardTarget(1000)).toBe(4);
  expect(flashcardTarget(2000)).toBe(8);
  expect(flashcardTarget(9000)).toBe(8);
});

test('the instructions are short (old analysis prompt was ~1.8k tokens)', () => {
  expect(estimateTokens(FLASHCARDS_SYSTEM_INSTRUCTION)).toBeLessThan(1300);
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

const card = (type, front, back, why = '') => ({ type, front, back, why });
const parse = (cards, notes) => parseFlashcards(JSON.stringify({ flashcards: cards }), 10, notes);

test('cards come back in clinical order, with the reason on its own line', () => {
  expect(parse([
    card('treatment', 'Hyperkalemia with peaked T waves: first step?', 'IV calcium gluconate', 'Stabilizes the myocardium'),
    card('clue', 'Peaked T waves suggest which electrolyte problem?', 'Hyperkalemia'),
  ])).toEqual([
    { front: 'Peaked T waves suggest which electrolyte problem?', back: 'Hyperkalemia' },
    { front: 'Hyperkalemia with peaked T waves: first step?', back: 'IV calcium gluconate\nStabilizes the myocardium' },
  ]);
  expect(FLASHCARDS_SCHEMA.properties.flashcards.items.required).toEqual(['type', 'front', 'back', 'why']);
});

test('long, yes/no, two-part and "this patient" cards give way to good ones, but never leave the list empty', () => {
  const good = [card('clue', 'Murphy sign suggests which diagnosis?', 'Acute cholecystitis'),
    card('test', 'First imaging test for gallstones?', 'Ultrasound'), card('treatment', 'Definitive treatment of cholecystitis?', 'Cholecystectomy')];
  const weak = [card('other', 'Is fever common in cholangitis?', 'Yes'),
    card('other', 'What should this patient receive for ascending cholangitis?', 'ERCP'),
    card('mechanism', 'What is Charcot triad? Why does it matter?', 'Fever, jaundice, pain'),
    card('mechanism', 'Pathogenesis of pigment stones?', 'It happens because chronic hemolysis raises the unconjugated bilirubin that is excreted into bile and precipitates')];
  expect(parse([...weak, ...good]).map(c => c.front)).toEqual(good.map(c => c.front));
  expect(parse(weak)).toHaveLength(3);
});

test('a card with a number the notes do not contain is dropped; such a reason is left out', () => {
  const notes = 'Platelets under 1,500 ... PSA above 4 needs a repeat.';
  expect(parse([card('test', 'PSA cut-off that needs a repeat?', 'Above 4', 'Risk rises above 10'),
    card('test', 'Aldosterone-renin ratio cut-off?', 'Above 20'), card('other', 'Platelet cut-off?', 'Under 1500')], notes))
    .toEqual([{ front: 'PSA cut-off that needs a repeat?', back: 'Above 4' }, { front: 'Platelet cut-off?', back: 'Under 1500' }]);
});

test('short questions that differ by the word that matters are different cards', () => {
  expect(isSameFact({ front: 'Treatment of cystitis?', back: 'TMP-SMX' }, { front: 'Treatment of cystitis in pregnancy?', back: 'Cephalexin' })).toBe(false);
  expect(isSameFact({ front: 'Treatment of cystitis?', back: 'TMP-SMX' }, { front: 'Treatment of cystitis?', back: 'Nitrofurantoin' })).toBe(true);
});

test('Re-generate keeps edited cards and drops new ones that repeat them', () => {
  const mine = { front: 'Peaked T waves: which electrolyte?', back: 'High potassium', edited: true };
  expect(mergeRegenerated([mine, { front: 'Old', back: 'x' }],
    [{ front: 'Peaked T waves suggest which electrolyte?', back: 'Potassium, high' }, { front: 'New?', back: 'y' }]))
    .toEqual([mine, { front: 'New?', back: 'y' }]);
});

test('cards that lean on the case are recognised; real medical wording is not mistaken for one', () => {
  for (const q of ['What is the next step for this patient?', 'Why did the elderly patient fall?', 'Best treatment of this condition?', 'Which drug did she need?',
    'What does this finding suggest?', 'Mechanism of these symptoms?', 'What is the diagnosis in the vignette?', 'Which patient factor listed increases risk of dysphagia?', 'Why is an Apt test not performed here?', 'Which laboratory abnormalities were found?']) expect([q, isCaseBound(q)]).toEqual([q, true]);
  for (const q of ['First-line treatment for patients with HE?', 'Block below the bundle of His: escape rhythm?', 'Pregnant patient with cystitis: treatment?',
    'Which drug is given first in the case of torsades?', 'Test that confirms the diagnosis of PE?', 'Diseases that raise the anion gap?']) expect([q, isCaseBound(q)]).toEqual([q, false]);
});

test('a "this patient" card is never accepted, even when it is the only one', () => {
  expect(parse([card('treatment', 'Next step for this patient?', 'Surgery')])).toEqual([]);
  expect(parse([card('treatment', 'Suspected torsion: next step?', 'Surgery', 'This patient had absent flow')]))
    .toEqual([{ front: 'Suspected torsion: next step?', back: 'Surgery' }]);
});

test('too few left after throwing those out: another model is asked once, then the best set is used', () => {
  const json = (...c) => JSON.stringify({ flashcards: c });
  const ok = card('treatment', 'Suspected torsion: next step?', 'Surgery');
  const bad = card('test', 'What would confirm it in this patient?', 'Doppler ultrasound');
  const p = flashcardsParser(8);
  expect(() => p.parse(json(ok, bad))).toThrow(/depend on the case/);
  expect(p.best()).toHaveLength(1);
  expect(p.parse(json(bad, ok))).toHaveLength(1);
  expect(flashcardsParser(8).parse(json(ok))).toHaveLength(1);          // few cards, none thrown out: fine
  expect(() => flashcardsParser(8).parse(json(bad))).toThrow();
});

test('a new card pairs with the old "this patient" card that has the same answer', () => {
  const old = { front: 'What is the next step for this patient?', back: 'Immediate surgical exploration' };
  expect(isRewordingOf({ front: 'Suspected torsion: next step?', back: 'Surgical exploration\nSaves the testis' }, old)).toBe(true);
  expect(isRewordingOf({ front: 'Test for torsion?', back: 'Doppler ultrasound' }, old)).toBe(false);
  expect(isRewordingOf({ front: 'Suspected torsion: next step?', back: 'Surgical exploration' }, { front: 'Appendicitis with peritonitis?', back: 'Surgical exploration' })).toBe(false);
});

test('most answers stand alone: filler lines go, and real reasons stay on at most a third of the cards', () => {
  expect(parse([
    card('treatment', 'Intervention that lowers aspiration risk in dysphagia?', 'Thickened liquids', 'Slower flow allows a coordinated swallow'),
    card('other', 'Usual category of disorders behind dysphagia in adults?', 'Neurologic disorders', 'Stroke, dementia are examples'),
    card('other', 'Risk factor for oropharyngeal dysphagia?', 'Increased age', 'Age noted as cause'),
  ]).map(c => c.back)).toEqual(['Thickened liquids\nSlower flow allows a coordinated swallow', 'Neurologic disorders', 'Increased age']);
  const six = ['alpha', 'beta', 'gamma', 'delta', 'kappa', 'sigma'].map((x, i) => card(i ? 'mechanism' : 'treatment', `Question ${x} about ${x}?`, `Answer${x}`, `Because of ${x}one pathway${x}`));
  const out = parse(six);
  expect(out.filter(c => c.back.includes('\n'))).toHaveLength(2);
  expect(out.find(c => c.front.includes('alpha')).back).toContain('\n');
});
