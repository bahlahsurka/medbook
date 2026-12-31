import { applyAutoFormat, undoAutoFormat, pastedRange, followRange } from '../lib/autoFormat';
import { findPhrase, parseAutoFormat, formatBudget } from '../services/ai/autoFormat';
import { splitRich, wordsOf, HL_COLORS } from '../lib/highlights';

const words = (s) => wordsOf(splitRich(s));
const marked = (notes, h) => splitRich(notes).map(r => r.t.slice(Math.max(0, h.start - r.start), Math.max(0, h.end - r.start))).join('');
const NOTES = '• My own note on syphilis.\nUterine sarcoma presents with postmenopausal bleeding and a rapidly enlarging mass.\nEvaluation includes an endometrial biopsy.\nTreatment is total hysterectomy.';
const RANGE = { start: words(NOTES).indexOf('Uterine'), end: NOTES.length };
const PICKS = {
  bold: ['uterine  sarcoma', 'endometrial biopsy', 'syphilis', 'not in the notes'],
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
  const none = { bold: ['Uterine sarcoma'], highlights: [{ text: 'Treatment is total hysterectomy.', kind: 'treatment' }] };
  expect(applyAutoFormat(notes, own, { start: 0, end: 999 }, none)).toBeNull();
});

test('a paste that brings its own bold keeps it and only gets highlights', () => {
  const notes = '**One** a **two** b **three** c. Give calcium gluconate now.';
  const picks = { bold: ['calcium gluconate'], highlights: [{ text: 'Give calcium gluconate now.', kind: 'treatment' }] };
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

test('the answer parser drops anything that is not a quote and refuses an empty result', () => {
  const text = NOTES;
  const ok = parseAutoFormat('```json\n' + JSON.stringify({ bold: ['endometrial biopsy', 'made up'], highlights: [{ text: 'Treatment is surgery', kind: 'treatment' }, { text: 'Treatment is total hysterectomy.', kind: 'treatment' }] }) + '\n```', text);
  expect(ok).toEqual({ bold: ['endometrial biopsy'], highlights: [{ text: 'Treatment is total hysterectomy.', kind: 'treatment' }] });
  expect(() => parseAutoFormat('{"bold":["made up"],"highlights":[]}', text)).toThrow();
  expect(() => parseAutoFormat('sorry', text)).toThrow();
  expect(formatBudget(5000).highlights).toBe(5);
});
