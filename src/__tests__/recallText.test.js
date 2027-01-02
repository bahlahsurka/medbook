import { markLocally, makeGaps, compare, words, findInNote, scoreOf, hasEnoughText } from '../lib/recall/text';
import { checkQuestion, checkQuestions } from '../lib/recall/check';

const gap = (text, accept = [], line = text) => ({ kind: 'gap', answer: { text, accept }, source_line: line });
const got = (q, a) => { const r = markLocally(q, a); return r.sure && r.result === 'got'; };

describe('marking on the device', () => {
  test.each([
    ['hypokalemia', 'low potassium'], ['hypokalemia', 'hypokalaemia'], ['oesophageal varices', 'esophageal varices'], ['anaemia', 'anemia'],
    ['myocardial infarction', 'MI'], ['levothyroxine', 'levothyroxin'], ['tachycardia', 'increased heart rate'], ['raised ESR', 'high esr'], ['first', '1st degree first'],
    ['haemolysis', 'hemolysis'], ['ceftriaxone', 'ceftriaxnoe'],
  ])('%s accepts %s', (right, typed) => expect(got(gap(right), typed)).toBe(true));

  test.each([
    ['hyperkalemia', 'hypokalemia'], ['hypertension', 'hypotension'], ['low potassium', 'high potassium'], ['5 mg', '50 mg'], ['24 hours', '48 hours'],
    ['contraindicated in asthma', 'not contraindicated in asthma'], ['metoprolol', ''], ['ileum', 'ilium'], ['abduction', 'adduction'],
  ])('%s does not accept %s as right', (right, typed) => expect(got(gap(right), typed)).toBe(false));

  test('an unsure answer is never called a miss by the device; an empty one is', () => {
    expect(markLocally(gap('metoprolol'), 'some beta blocker').sure).toBe(false);
    expect(markLocally(gap('metoprolol'), '  ')).toMatchObject({ sure: true, result: 'missed' });
  });
  test('points: all, half, fewer', () => {
    expect([[true, true], [true, false], [true, false, false], [false, false]].map(scoreOf)).toEqual(['got', 'partly', 'missed', 'missed']);
    const q = { kind: 'facts', source_line: '', answer: { points: [{ text: 'low TSH', accept: [] }, { text: 'weight loss', accept: ['losing weight'] }] } };
    expect(markLocally(q, 'losing weight, decreased TSH')).toMatchObject({ sure: true, result: 'got' });
    expect(markLocally(q, 'weight loss')).toMatchObject({ sure: false, points: [null, true] });
  });
  test('both directions named is not safe to call right', () => expect(compare(words('high or low potassium'), 'low potassium')).toBe('some'));
});

const note = {
  title: 'Graves disease',
  notes: '{{lg}}Findings{{/lg}}\n• **Diffuse goiter** with a bruit and low TSH.\n• Pretibial myxedema and exophthalmos are specific.\n• Methimazole is first line. Propylthiouracil is used in the first trimester.\n• Radioactive iodine can worsen exophthalmos.\n• Propranolol controls tremor and palpitations.',
  highlights: [],
};
describe('questions from a note', () => {
  test('gaps are exact lines of the note and prefer highlights', () => {
    const start = note.notes.indexOf('Propranolol');
    const gaps = makeGaps({ ...note, highlights: [{ start, end: start + 32 }] });
    expect(gaps.length).toBeGreaterThan(2);
    expect(gaps[0].source_line).toBe('Propranolol controls tremor and palpitations.');
    for (const g of gaps) { expect(g.prompt.replace('____', g.answer.text)).toBe(g.source_line); expect(findInNote('x ' + g.source_line, g.source_line)).toBeTruthy(); }
  });
  test('almost no text, or only an image: nothing to ask', () => {
    expect(hasEnoughText('MI')).toBe(false);
    expect(makeGaps({ title: 'x', notes: 'https://example.com/a/very/long/link/to/some/picture/file.png' })).toEqual([]);
  });
  test('good AI questions are kept', () => {
    const good = checkQuestions({ questions: [
      { kind: 'mcq', prompt: 'Which drug is first line?', correct: 'Methimazole', wrong: ['Propylthiouracil', 'Propranolol', 'Radioactive iodine'], accept: [], line: 'Methimazole is first line.' },
      { kind: 'facts', prompt: 'Specific signs?', points: [{ text: 'pretibial myxedema', accept: [], line: 'Pretibial myxedema and exophthalmos are specific.' }, { text: 'exophthalmos', accept: ['proptosis'], line: 'Pretibial myxedema and exophthalmos are specific.' }] },
      { kind: 'topic', prompt: 'Low TSH with a diffuse goiter, a bruit and exophthalmos', line: 'Diffuse goiter with a bruit and low TSH.' },
      { kind: 'gap', correct: 'bruit', line: 'Diffuse goiter with a bruit and low TSH.', accept: [] },
    ] }, note);
    expect(good.map(q => q.kind)).toEqual(['mcq', 'facts', 'mcq', 'gap']);
    expect(good[3].prompt).toBe('Diffuse goiter with a ____ and low TSH.');
  });
  test.each([
    ['a line that is not in the note', { kind: 'gap', correct: 'TRAb', line: 'TRAb is positive in 90%.' }],
    ['an option from outside the note', { kind: 'mcq', prompt: 'First line?', correct: 'Methimazole', wrong: ['Carbimazole', 'Propranolol', 'Propylthiouracil'], line: 'Methimazole is first line.' }],
    ['a second right answer in the source line', { kind: 'mcq', prompt: 'Which sign is specific?', correct: 'Pretibial myxedema', wrong: ['exophthalmos', 'tremor', 'bruit'], line: 'Pretibial myxedema and exophthalmos are specific.' }],
    ['a clue that says the topic', { kind: 'topic', prompt: 'Graves causes this goiter', line: 'Diffuse goiter with a bruit and low TSH.' }],
    ['a number the note does not have', { kind: 'topic', prompt: 'Affects 2% of women with goiter', line: 'Diffuse goiter with a bruit and low TSH.' }],
    ['a word that appears twice', { kind: 'gap', correct: 'a', line: 'Diffuse goiter with a bruit and low TSH.' }],
  ])('dropped: %s', (_, raw) => expect(checkQuestion(raw, note)).toBeNull());
  test('a question marked bad never comes back', () => {
    const raw = { questions: [{ kind: 'gap', correct: 'bruit', line: 'Diffuse goiter with a bruit and low TSH.', accept: [] }] };
    const [q] = checkQuestions(raw, note);
    expect(checkQuestions(raw, note, [q])).toEqual([]);
  });
});

test('a gap is never an ordinary word, a question line, or a word the line repeats', () => {
  const gaps = makeGaps({ title: 'Beta blockers', notes: 'What is the recommended treatment for an overdose of these drugs?\n'
    + 'Surgery is recommended as soon as possible in all patients with known mutations.\n'
    + 'They are competitive antagonists for catecholamines by binding to a catecholamine receptor.' });
  expect(gaps.map(g => g.answer.text)).toEqual(['mutations', 'competitive']);
});
