// What the AI sees: compact notes that keep their meaning (noteCompression.js).
import { compressNotesForAI, withHighlightInstruction, stripHighlightMarks, HIGHLIGHT_INSTRUCTION } from '../services/ai/noteCompression';

const hl = (notes, phrase, len = phrase.length) => {
  const start = notes.indexOf(phrase);
  return { start, end: start + len, color: { bg: '#fef08a', text: '#713f12', label: 'Yellow' } };
};

test('headings become "##" lines, bullets "-", bold stays **bold**', () => {
  const notes = '{{xl}}**Hyperkalemia**{{/xl}}\n• Give **calcium gluconate** first\n  • then insulin\n- peaked T waves\n* flat P waves\n{{lg}}Causes{{/lg}}\n# Markdown heading';
  expect(compressNotesForAI(notes)).toBe(
    '## Hyperkalemia\n- Give **calcium gluconate** first\n  - then insulin\n- peaked T waves\n- flat P waves\n## Causes\n## Markdown heading');
});

test('italic/underline/size markers, image URLs and extra whitespace are removed', () => {
  const notes = 'Use {{i}}calcium{{/i}} {{u}}gluconate{{/u}} {{sm}}(10%){{/sm}}   first\n\n\n\n![ecg](https://x.co/a.png) <img src="b.jpg"> https://p.supabase.co/storage/v1/object/public/entry-images/u/1.jpg see ECG\ndata:image/png;base64,iVBORw0KGgo= done';
  expect(compressNotesForAI(notes)).toBe('Use calcium gluconate (10%) first\n\nsee ECG\ndone');
});

test('a **bold** line is kept as bold, not turned into a heading', () => {
  expect(compressNotesForAI('**Management:**\nfluids')).toBe('**Management:**\nfluids');
});

test('highlights become inline ==…== around the highlighted words; offset data is not sent', () => {
  const notes = '• Give {{i}}calcium gluconate{{/i}} first\n• Insulin with glucose';
  const out = compressNotesForAI(notes, [hl(notes, 'calcium gluconate'), hl(notes, 'Insulin with glucose')]);
  expect(out).toBe('- Give ==calcium gluconate== first\n- ==Insulin with glucose==');
  expect(out).not.toMatch(/start|end|#fef08a|Yellow/);
});

test('a highlight spanning lines is split per line and never swallows a bullet or heading marker', () => {
  const notes = '{{lg}}DKA{{/lg}}\n• fluids before insulin\n• potassium first';
  const out = compressNotesForAI(notes, [{ start: 0, end: notes.length }]);
  expect(out).toBe('## ==DKA==\n- ==fluids before insulin==\n- ==potassium first==');
});

test('a highlight starting at "- " skips the bullet marker', () => {
  const notes = '- peaked T waves';
  expect(compressNotesForAI(notes, [{ start: 0, end: notes.length }])).toBe('- ==peaked T waves==');
});

test('offsets inside a formatting token, overlapping, out of range or malformed are handled safely', () => {
  const notes = 'Give {{i}}calcium{{/i}} now';
  const out = compressNotesForAI(notes, [
    { start: 7, end: 17 },           // starts inside "{{i}}", ends inside "{{/i}}"
    { start: 10, end: 14 },          // overlaps the first
    { start: 900, end: 1000 },       // past the end
    { start: 'a', end: 3 }, null, {}, { start: 5, end: 2 },
  ]);
  expect(out).toBe('Give ==calcium== now');
  expect(compressNotesForAI(notes, 'not-an-array')).toBe('Give calcium now');
});

test('literal "==" typed in the notes is kept unambiguous', () => {
  expect(compressNotesForAI('A == B')).toBe('A = B');
});

test('the model is told what ==…== means only when the notes have highlights', () => {
  expect(withHighlightInstruction('PROMPT', '- plain')).toBe('PROMPT');
  expect(withHighlightInstruction('PROMPT', '- ==hy==')).toBe(`${HIGHLIGHT_INSTRUCTION}\n\nPROMPT`);
  expect(HIGHLIGHT_INSTRUCTION).toMatch(/high-yield/);
});

test('echoed "==" marks are stripped from model output', () => {
  expect(stripHighlightMarks('{"a":"==x== y"}')).toBe('{"a":"x y"}');
});

test('compression only shortens: nothing meaningful is dropped from a realistic note', () => {
  const notes = '{{xl}}**Succinylcholine**{{/xl}}\n\n• Raises K+ by ~0.5 mEq/L\n• **Avoid** in burns >24 h, crush injury\n  • {{i}}may{{/i}} cause malignant hyperthermia';
  const out = compressNotesForAI(notes, [hl(notes, 'Raises K+ by ~0.5 mEq/L')]);
  for (const fact of ['Succinylcholine', '~0.5 mEq/L', '**Avoid**', 'burns >24 h', 'crush injury', 'may cause malignant hyperthermia']) {
    expect(out).toContain(fact);
  }
  expect(out.length).toBeLessThan(notes.length);
});
