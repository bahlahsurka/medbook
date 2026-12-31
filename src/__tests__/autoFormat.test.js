import { applyAutoFormat, undoAutoFormat, pastedRange, followRange } from '../lib/autoFormat';
import { findPhrase, parseAutoFormat, splitSentences, missedText, mergePicks, finishPicks, buildAutoFormatPrompt } from '../services/ai/autoFormat';
import { completeRanges } from '../services/ai/markRules';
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

test('a paste that brings its own bold still gets what that bold left out', () => {
  const notes = '**One** a **two** b **three** c. Give calcium gluconate now.';
  const picks = { bold: [{ text: 'calcium gluconate' }], highlights: [{ text: 'Give calcium gluconate now.', kind: 'treatment' }] };
  const range = { start: 0, end: words(notes).length };
  const out = applyAutoFormat(notes, [], range, picks, { keepBold: true });
  expect(out.notes).toBe('**One** a **two** b **three** c. Give **calcium gluconate** now.');
  expect(out.highlights).toHaveLength(1);
});

test('a mostly bold paste only gets bold in sentences that have none', () => {
  const notes = '**Hyperkalemia with peaked T waves** needs calcium. Then give insulin.';
  const picks = { bold: [{ text: 'calcium', in: 'Hyperkalemia with peaked T waves needs calcium.', at: 39 }, { text: 'insulin', in: 'Then give insulin.', at: 10 }], highlights: [] };
  const out = applyAutoFormat(notes, [], { start: 0, end: words(notes).length }, picks, { keepBold: true });
  expect(out.notes).toBe('**Hyperkalemia with peaked T waves** needs calcium. Then give **insulin**.');
});

test('a phrase the notes had partly bold is completed, and undo gives back exactly the old bold', () => {
  const notes = '• Give **calcium** gluconate first.';
  const pick = { text: 'calcium gluconate', in: '• Give calcium gluconate first.', at: 7 };
  const out = applyAutoFormat(notes, [], { start: 0, end: words(notes).length }, { bold: [pick], highlights: [] });
  expect(out.notes).toBe('• Give **calcium gluconate** first.');
  expect(undoAutoFormat(out.notes, out.highlights, out.undo).notes).toBe(notes);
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
  const ok = parseAutoFormat('```json\n' + answer(item(3, ['Endometrial biopsy', 'made up']), item(4, [], 'Treatment is surgery', 'treatment'), item(4, [], 'Treatment is total hysterectomy.', 'treatment', 3)) + '\n```', NOTES);
  expect(ok).toEqual({
    bold: [{ text: 'endometrial biopsy', in: 'Evaluation includes an endometrial biopsy.', at: 23 }],
    highlights: [{ text: 'Treatment is total hysterectomy.', kind: 'treatment', importance: 3 }],
  });
  expect(() => parseAutoFormat(answer(item(1, ['made up'])), NOTES)).toThrow();
  expect(() => parseAutoFormat('sorry', NOTES)).toThrow();
});

// The passage from an earlier report: everything between the first and last sentence was left plain.
const FOOT = [
  'X-rays of the foot are the most appropriate next step in diagnosis of this patient.',
  'The patient is presenting with signs of sepsis including fever, tachycardia, hypotension, leukocytosis, and anion gap metabolic acidosis.',
  'These include immune compromise inherent to diabetes, decreased sensation in the feet allowing deep wounds to go undetected by patients, and decreased motor function leading to altered pressure points.',
  'X-rays of the foot will help to evaluate for osteomyelitis and gas in the soft tissue.',
];
const FOOT_TEXT = FOOT.join(' ');
const boldOf = (picks) => picks.bold.map(b => b.text);

test('every sentence goes to the AI numbered, and no limit cuts a long list short', () => {
  expect(splitSentences(FOOT_TEXT)).toEqual(FOOT);
  expect(buildAutoFormatPrompt(FOOT_TEXT)).toContain(`[3] ${FOOT[2]}`);
  const signs = ['fever', 'tachycardia', 'hypotension', 'leukocytosis', 'rash', 'delirium', 'oliguria', 'ileus', 'mottled skin'];
  const list = `Signs of sepsis include ${signs.slice(0, -1).join(', ')}, and ${signs[8]}.`;
  expect(boldOf(parseAutoFormat(answer(item(1, signs)), list))).toEqual(signs);
});

test('a term is kept in every sentence it was picked from, in the right place', () => {
  const text = 'Give insulin first. Later give insulin again.';
  const out = finishPicks(parseAutoFormat(answer(item(1, ['insulin']), item(2, ['insulin'])), text), text);
  expect(applyAutoFormat(text, [], { start: 0, end: text.length }, out).notes).toBe('Give **insulin** first. Later give **insulin** again.');
});

test('a sentence is never bolded nearly whole', () => {
  const out = parseAutoFormat(answer(item(4, ['X-rays of the foot will help to evaluate for osteomyelitis', 'osteomyelitis', 'gas in the soft tissue'])), FOOT_TEXT);
  expect(boldOf(out)).toEqual(['osteomyelitis', 'gas in the soft tissue']);
});

test('anything skipped is asked about once more, also inside a sentence that has a mark', () => {
  const thin = parseAutoFormat(answer(item(1, ['X-rays', 'next step']), item(2, ['sepsis', 'hypotension']), item(3, ['immune compromise'])), FOOT_TEXT);
  expect(missedText(FOOT_TEXT, thin)).toBe([FOOT[2], FOOT[3]].join('\n'));
  const more = parseAutoFormat(answer(item(1, ['immune compromise', 'decreased sensation', 'decreased motor function', 'altered pressure points']), item(2, ['osteomyelitis'])), missedText(FOOT_TEXT, thin));
  const all = mergePicks(thin, more);
  expect(boldOf(all)).toEqual(['X-rays', 'next step', 'sepsis', 'hypotension', 'immune compromise', 'decreased sensation', 'decreased motor function', 'altered pressure points', 'osteomyelitis']);
  expect(missedText(FOOT_TEXT, all)).toBe('');
  const one = 'Aortic dissection causes tearing chest pain in the back.';
  expect(missedText(`Overview. ${one}`, { bold: [], highlights: [{ text: one }] })).toBe(one);
});

test('about half of the notes can be highlighted, most important first, and short notes too', () => {
  const pick = (levels) => finishPicks(parseAutoFormat(answer(...FOOT.map((t, i) => item(i + 1, [], t, 'clue', levels[i]))), FOOT_TEXT), FOOT_TEXT).highlights.map(h => FOOT.indexOf(h.text));
  expect(pick([2, 2, 1, 3])).toEqual([3, 0]);
  expect(pick([1, 3, 1, 3])).toEqual([1, 3]);
  const short = 'Treatment is total hysterectomy.';
  expect(finishPicks(parseAutoFormat(answer(item(1, [], short, 'wrong kind')), short), short).highlights).toEqual([{ text: short, kind: 'clue' }]);
});

test('a highlight never loses the "not" or "unless" of its sentence', () => {
  const text = 'Thrombolysis is not given to patients who are stable. Alteplase is given within 4.5 hours, unless platelets are low.';
  const out = parseAutoFormat(answer(item(1, [], 'patients who are stable'), item(2, [], 'Alteplase is given within 4.5 hours')), text);
  expect(out.highlights.map(h => h.text)).toEqual(splitSentences(text));
});

// "**" shows what ends up bold; the second value is all the AI picked.
test.each([
  ['Signs of **sepsis** include **fever**, **tachycardia**, **hypotension**, and **anion gap metabolic acidosis**.', ['sepsis', 'fever', 'tachycardia']],
  ['**Risk factors** are **obesity**, **smoking** (**>20 pack-years**), **immobilization**, and **oral contraceptive use**.', ['Risk factors', 'obesity', 'smoking']],
  ['Thrombolysis **is not routinely indicated** in stable patients.', ['indicated']],
  ['**Beta blockers** **should be avoided** in cocaine toxicity.', ['Beta blockers']],
  ['**Methotrexate** is **contraindicated in pregnancy**, and warfarin too.', ['Methotrexate']],
  ['**Alteplase** is given **within 4.5 hours**, **unless platelets** are **<100,000/µL**.', ['Alteplase', 'platelets']],
  ['A 45-year-old man has **chest pain** for **3 days**, and his ejection fraction is **35–40%**.', ['chest pain']],
  ['Give **1 g** of **tranexamic acid** **within 3 hours**, then **1 g** **over 8 hours**.', ['tranexamic acid']],
  ['The **most common cause** is prior PID, and the **gold standard** is laparoscopy.', []],
  ['It is **not only fever** but a rash, and the ratio is 1:2 on day 4 of the course.', ['fever']],
  ['It presents with epigastric pain that spreads to the back, **nausea**, **vomiting**, and **abdominal tenderness**.', ['nausea']],
  ['Diagnosis needs two of **three criteria**: **typical pain**, **lipase** **more than 3 times the upper limit**, or **imaging findings**.', ['lipase']],
  ['**Warfarin** lowers factors **II**, **VII**, **IX**, and **X**.', ['Warfarin', 'II']],
  ['Over time, **untreated disease** leads to **fibrosis**, **cirrhosis**, and **hepatocellular carcinoma**.', ['cirrhosis']],
  ['Therefore, after stabilization, the patient needs a **CT scan**, and a surgeon should be called.', ['CT scan']],
  ['Let us look at this one, then that one, and move on.', []],
])('marked without the AI: %s', (shown, picked) => {
  const sentence = shown.replace(/\*\*/g, '');
  const ranges = completeRanges(sentence, picked.map(p => ({ start: sentence.indexOf(p), end: sentence.indexOf(p) + p.length })));
  let out = '', at = 0;
  for (const r of ranges) { out += `${sentence.slice(at, r.start)}**${sentence.slice(r.start, r.end)}**`; at = r.end; }
  expect(out + sentence.slice(at)).toBe(shown);
});

test('whatever the AI answers, the words and the undo stay exact', () => {
  const text = `• ${FOOT[1]}\n${FOOT[2]} Give 5 mg/kg, not more than 300 mg.\n${FOOT[3]}`;
  const notes = text.replace('fever, tachycardia', '**fever, tachy**cardia').replace('altered', '*altered*');
  const all = splitSentences(text);
  for (let seed = 1; seed <= 150; seed++) {
    let n = seed; const rnd = (k) => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % k; };
    const cut = (x) => { const w = x.split(' '), a = rnd(w.length); return w.slice(a, a + 1 + rnd(5)).join(' '); };
    const raw = answer(...all.map((x, i) => item(i + 1, Array.from({ length: 1 + rnd(5) }, () => cut(x)), rnd(2) ? x : cut(x), 'risk', 1 + rnd(3))));
    const picks = finishPicks(parseAutoFormat(raw, text), text);
    const out = applyAutoFormat(notes, [], { start: 0, end: words(notes).length }, picks);
    expect(words(out.notes)).toBe(words(notes));
    expect(undoAutoFormat(out.notes, out.highlights, out.undo)).toEqual({ notes, highlights: [] });
    for (const b of picks.bold) expect(b.in.slice(b.at, b.at + b.text.length)).toBe(b.text);
  }
});

test('a term is bolded in the sentence it was picked from, not at its first mention', () => {
  const out = applyAutoFormat(FOOT_TEXT, [], { start: 0, end: FOOT_TEXT.length }, { bold: [{ text: 'X-rays of the foot', in: FOOT[3] }], highlights: [] });
  expect(out.notes).toBe(`${FOOT.slice(0, 3).join(' ')} **X-rays of the foot** will help to evaluate for osteomyelitis and gas in the soft tissue.`);
});
