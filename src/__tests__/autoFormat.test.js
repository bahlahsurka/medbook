import { applyAutoFormat, undoAutoFormat, pastedRange, followRange } from '../lib/autoFormat';
import { findPhrase, parseAutoFormat, highlightBudget, splitSentences, missedText, mergePicks, buildAutoFormatPrompt } from '../services/ai/autoFormat';
import { splitRich, wordsOf, HL_COLORS } from '../lib/highlights';

const words = (s) => wordsOf(splitRich(s));
const marked = (notes, h) => splitRich(notes).map(r => r.t.slice(Math.max(0, h.start - r.start), Math.max(0, h.end - r.start))).join('');
const NOTES = '• My own note on syphilis.\nUterine sarcoma presents with postmenopausal bleeding and a rapidly enlarging mass.\nEvaluation includes an endometrial biopsy.\nTreatment is total hysterectomy.';
const RANGE = { start: words(NOTES).indexOf('Uterine'), end: NOTES.length };
const PICKS = {
  bold: ['uterine  sarcoma', 'endometrial biopsy', 'syphilis', 'not in the notes'].map(text => ({ text })),
  highlights: [
    { text: '• Uterine sarcoma presents with postmenopausal bleeding and a rapidly enlarging mass', kind: 'clue' },
    { text: 'Treatment is total hysterectomy.', kind: 'treatment' },
  ],
};

test('bolds and highlights inside the pasted part only, and never changes a word', () => {
  const own = [{ start: 2, end: 13, color: HL_COLORS[4] }];
  const out = applyAutoFormat(NOTES, own, RANGE, PICKS);
  expect(words(out.notes)).toBe(NOTES);
  expect(out.notes).toContain('**Uterine sarcoma** presents');
  expect(out.notes).toContain('an **endometrial biopsy**.');
  expect(out.notes).toContain('note on syphilis.');
  expect(out.highlights.map(h => [marked(out.notes, h), h.color.label])).toEqual([
    ['My own note', 'Orange'],
    ['Uterine sarcoma presents with postmenopausal bleeding and a rapidly enlarging mass', 'Yellow'],
    ['Treatment is total hysterectomy.', 'Green'],
  ]);
});

test('undo removes only what was added, even after more editing', () => {
  const own = [{ start: 2, end: 13, color: HL_COLORS[4] }];
  const out = applyAutoFormat(NOTES, own, RANGE, PICKS);
  expect(undoAutoFormat(out.notes, out.highlights, out.undo)).toEqual({ notes: NOTES, highlights: own });
  const typed = `Typed first. ${out.notes}`;
  const shifted = out.highlights.map(h => ({ ...h, start: h.start + 13, end: h.end + 13 }));
  const back = undoAutoFormat(typed, shifted, out.undo);
  expect(back.notes).toBe(`Typed first. ${NOTES}`);
  expect(back.highlights.map(h => marked(back.notes, h))).toEqual(['My own note']);
});

test('existing bold and highlights are left alone', () => {
  const notes = '**Uterine sarcoma presents** with bleeding.\nTreatment is total hysterectomy.';
  const own = [{ start: notes.indexOf('total'), end: notes.length, color: HL_COLORS[3] }];
  const none = { bold: [{ text: 'Uterine sarcoma' }], highlights: [{ text: 'Treatment is total hysterectomy.', kind: 'treatment' }] };
  expect(applyAutoFormat(notes, own, { start: 0, end: 999 }, none)).toBeNull();
});

test('a paste that brings its own bold keeps it and only gets highlights', () => {
  const notes = '**One** a **two** b **three** c. Give calcium gluconate now.';
  const picks = { bold: [{ text: 'calcium gluconate' }], highlights: [{ text: 'Give calcium gluconate now.', kind: 'treatment' }] };
  const out = applyAutoFormat(notes, [], { start: 0, end: words(notes).length }, picks, { keepBold: true });
  expect(out.notes).toBe(notes);
  expect(out.highlights).toHaveLength(1);
  expect(applyAutoFormat(notes, [], { start: 0, end: words(notes).length }, picks).notes).toContain('**calcium gluconate**');
});

test('finds the pasted part and follows it through later edits', () => {
  const r = pastedRange('one\n**four**', 'one\ntwo three\n**four**');
  expect('one\ntwo three\nfour'.slice(r.start, r.end).trim()).toBe('two three');
  expect(followRange('abc DEF ghi', 'xx abc DEF ghi', { start: 4, end: 7 })).toEqual({ start: 7, end: 10 });
  expect(followRange('abc DEF ghi', 'abc  ghi', { start: 4, end: 7 })).toBeNull();
});

test('phrases match whole words in one line, forgiving only case, spacing and quote style', () => {
  expect(findPhrase('hypokalemia, then kalemia', 'kalemia')).toEqual({ start: 18, end: 25 });
  expect(findPhrase("Crohn’s disease (15–20%)", "crohn's disease")).toEqual({ start: 0, end: 15 });
  expect(findPhrase('risk (15–20%) is', '(15-20%)')).toEqual({ start: 5, end: 13 });
  expect(findPhrase('one\ntwo', 'one two')).toBeNull();
});

const item = (n, bold, highlight = '', kind = 'clue', importance = 1) => ({ n, bold, highlight, kind, importance });
const answer = (...sentences) => JSON.stringify({ sentences });

test('the answer parser drops anything that is not a quote and refuses an empty result', () => {
  const ok = parseAutoFormat('```json\n' + answer(item(3, ['endometrial biopsy', 'made up']), item(4, [], 'Treatment is surgery', 'treatment'), item(4, [], 'Treatment is total hysterectomy.', 'treatment', 3)) + '\n```', NOTES);
  expect(ok).toEqual({ bold: [{ text: 'endometrial biopsy', in: 'Evaluation includes an endometrial biopsy.' }], highlights: [{ text: 'Treatment is total hysterectomy.', kind: 'treatment' }] });
  expect(() => parseAutoFormat(answer(item(1, ['made up'])), NOTES)).toThrow();
  expect(() => parseAutoFormat('sorry', NOTES)).toThrow();
});

// The passage from the report: everything between the first and last sentence was left plain.
const FOOT = [
  'X-rays of the foot are the most appropriate next step in diagnosis of this patient.',
  'The patient is presenting with signs of sepsis including fever, tachycardia, hypotension, leukocytosis, and anion gap metabolic acidosis.',
  'These include immune compromise inherent to diabetes, decreased sensation in the feet allowing deep wounds to go undetected by patients, and decreased motor function leading to altered pressure points.',
  'X-rays of the foot will help to evaluate for osteomyelitis and gas in the soft tissue.',
];
const FOOT_TEXT = FOOT.join(' ');

test('long notes go to the AI as numbered sentences, with no total limit on bold', () => {
  expect(splitSentences(FOOT_TEXT)).toEqual(FOOT);
  expect(buildAutoFormatPrompt(FOOT_TEXT)).toContain(`[3] ${FOOT[2]}`);
  const bold = [['fever', 'tachycardia', 'hypotension', 'leukocytosis', 'anion gap metabolic acidosis'], ['immune compromise', 'decreased sensation', 'decreased motor function', 'altered pressure points']];
  const out = parseAutoFormat(answer(item(2, bold[0]), item(3, bold[1])), FOOT_TEXT);
  expect(out.bold.map(b => b.text)).toEqual(bold.flat());
});

test('a sentence is never bolded nearly whole', () => {
  const out = parseAutoFormat(answer(item(4, ['X-rays of the foot will help', 'to evaluate for osteomyelitis', 'gas in the soft tissue'])), FOOT_TEXT);
  expect(out.bold.map(b => b.text)).toEqual(['X-rays of the foot will help', 'gas in the soft tissue']);
});

test('skipped passages are asked about once more; a fully marked text is not', () => {
  const thin = parseAutoFormat(answer(item(1, ['X-rays'])), FOOT_TEXT);
  expect(missedText(FOOT_TEXT, thin)).toBe(FOOT.slice(1).join('\n'));
  const more = parseAutoFormat(answer(item(1, ['sepsis', 'x-rays']), item(2, ['decreased sensation']), item(3, ['osteomyelitis'])), missedText(FOOT_TEXT, thin));
  const all = mergePicks(thin, more, FOOT_TEXT);
  expect(all.bold.map(b => b.text)).toEqual(['X-rays', 'sepsis', 'decreased sensation', 'osteomyelitis']);
  expect(missedText(FOOT_TEXT, all)).toBe('');
});

test('the most important highlights win when there are too many', () => {
  const out = parseAutoFormat(answer(...FOOT.map((t, i) => item(i + 1, [], t, 'clue', i === 3 ? 3 : 1))), FOOT_TEXT);
  expect(highlightBudget(FOOT_TEXT.length)).toBe(2);
  expect(out.highlights.map(h => h.text)).toEqual([FOOT[3], FOOT[0]]);
  expect([80, 200, 2200, 9000].map(highlightBudget)).toEqual([0, 1, 6, 10]);
});

test('a term is bolded in the sentence it was picked from, not at its first mention', () => {
  const out = applyAutoFormat(FOOT_TEXT, [], { start: 0, end: FOOT_TEXT.length }, { bold: [{ text: 'X-rays of the foot', in: FOOT[3] }], highlights: [] });
  expect(out.notes).toBe(`${FOOT.slice(0, 3).join(' ')} **X-rays of the foot** will help to evaluate for osteomyelitis and gas in the soft tissue.`);
});
