// Highlighting, bolding or bulleting in the notes editor must never change
// the words or the line breaks, and every highlight must stay on its words.
// The bug: line breaks inside a bold run were squeezed into a space when the
// editor was read back, joining the lines and sliding later highlights along.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useHighlight } from '../lib/useHighlight';
import { inlineTextWithMarks } from '../lib/bulletList';
import { HL_COLORS, markedTextToHtml, splitRich, adjustHighlights } from '../lib/highlights';

global.IS_REACT_ACT_ENVIRONMENT = true;
const [YELLOW, GREEN, BLUE] = HL_COLORS;
const plain = (s) => splitRich(s).map(r => r.t).join('');
const words = (notes, h) => splitRich(notes).map(r =>
  r.t.slice(Math.max(0, h.start - r.start), Math.max(0, h.end - r.start))).join('');

const NOTES = '• After an assault, treat without waiting for results:**\n  ◦ Gonorrhea: ceftriaxone, once\n  ◦ Chlamydia: doxycycline\n  ◦ Trichomonas: metronidazole**\n\n• D: resistant. For **syphilis**, the drug is penicillin, and **you test for it.**\n• B: not used.';
const on = (text, w, color) => ({ start: text.indexOf(w), end: text.indexOf(w) + w.length, color });

let box, root, api;
function Editor({ initial, hls }) {
  const ref = React.useRef(null);
  const [notes, setNotes] = React.useState(initial);
  const hl = useHighlight(ref, hls, { textColor: '#111', isDark: false }, notes);
  const [html] = React.useState(() => markedTextToHtml(initial, hls, '#111', false));
  const read = () => { const next = inlineTextWithMarks(ref.current); hl.handleTextChange(notes, next); setNotes(next); };
  api = { hl, notes, setNotes, el: ref.current || api?.el, read, ref };
  return <div ref={ref} contentEditable suppressContentEditableWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
const mount = (initial, hls = []) => act(() => { root.render(<Editor initial={initial} hls={hls} />); });
beforeEach(() => { box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

// Selects plain-text characters [a, b) in the editor, like a finger would.
function select(a, b) {
  const el = api.ref.current;
  const at = (n) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = n, node, last;
    while ((node = w.nextNode())) { last = node; if (left <= node.length) return [node, left]; left -= node.length; }
    return [last, last.length];
  };
  const r = document.createRange();
  r.setStart(...at(a)); r.setEnd(...at(b));
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
}
const selectWords = (w) => { const i = api.ref.current.textContent.indexOf(w); select(i, i + w.length); };
const doing = (fn) => act(async () => { fn(); await new Promise(r => setTimeout(r, 25)); });
const marks = () => [...api.ref.current.querySelectorAll('mark')].map(m => m.textContent);

test('highlighting across bold lines keeps the lines and the other highlights', async () => {
  mount(NOTES, [on(NOTES, 'syphilis', YELLOW), on(NOTES, 'you test for it.', BLUE)]);
  const before = api.ref.current.textContent;
  const block = before.slice(2, before.indexOf('metronidazole') + 13);
  selectWords(block);
  await doing(() => api.hl.applyHL(GREEN));
  expect(api.ref.current.textContent).toBe(before);
  expect(marks()).toEqual([block, 'syphilis', 'you test for it.']);
  expect(api.hl.highlights.map(h => words(api.notes, h))).toEqual([block, 'syphilis', 'you test for it.']);
});

test('a highlight starting inside bold text does not move the next ones', async () => {
  mount(NOTES);
  for (const [w, c] of [['doxy', GREEN], ['philis', YELLOW], ['test for', BLUE]]) {
    selectWords(w);
    await doing(() => api.hl.applyHL(c));
  }
  expect(marks()).toEqual(['doxy', 'philis', 'test for']);
  expect(plain(api.notes)).toBe(plain(NOTES));
  // Typing afterwards reads the editor back: still the same words.
  const first = document.createTreeWalker(api.ref.current, NodeFilter.SHOW_TEXT).nextNode();
  await doing(() => { first.textContent = first.textContent.replace('• After', '• Soon after'); api.read(); });
  expect(api.hl.highlights.map(h => words(api.notes, h))).toEqual(['doxy', 'philis', 'test for']);
  expect(plain(api.notes)).toBe(plain(NOTES).replace('• After', '• Soon after'));
});

test('bold, bullets and remove keep highlights on their words', async () => {
  mount(NOTES, [on(NOTES, 'syphilis', YELLOW), on(NOTES, 'test for', BLUE)]);
  selectWords('D: resistant');
  await doing(() => { const n = api.hl.toggleRich('bold'); if (n != null) api.setNotes(n); });
  expect(marks()).toEqual(['syphilis', 'test for']);
  selectWords('B: not used');
  await doing(() => { const n = api.hl.toggleBullets(); if (n != null) api.setNotes(n); });
  expect(marks()).toEqual(['syphilis', 'test for']);
  selectWords('syph');
  await doing(() => api.hl.removeHL());
  expect(marks()).toEqual(['ilis', 'test for']);
  expect(plain(api.notes)).toBe(plain(NOTES).replace('• B', 'B'));
});

test('any mix of formatting and highlights reads back as the same words, on the same lines', async () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const bits = ['alpha', ' ', '\n', '\n\n', '  ◦ ', '• ', 'beta gamma', 'x', ', '];
  const wraps = [s => s, s => `**${s}**`, s => `{{i}}${s}{{/i}}`, s => `{{lg}}${s}{{/lg}}`, s => `**{{u}}${s}{{/u}}**`, s => `{{xl}}**${s}**{{/xl}}`];
  for (let n = 0; n < 60; n++) {
    const text = 'start ' + Array.from({ length: 8 }, () => wraps[rnd(6)](Array.from({ length: 3 }, () => bits[rnd(9)]).join(''))).join('') + ' end';
    act(() => root.unmount()); root = createRoot(box);
    mount(text);
    const full = plain(text);
    const paint = Array(full.length).fill(null);
    for (let k = 0; k < 4; k++) {
      const a = rnd(full.length - 1), b = a + 1 + rnd(full.length - a), c = HL_COLORS[rnd(5)];
      select(a, b);
      await act(async () => { api.hl.applyHL(c); await new Promise(r => requestAnimationFrame(r)); });
      paint.fill(c.label, a, b);
    }
    expect(api.ref.current.textContent).toBe(full);
    const got = []; // the colour each character ends up with
    for (const r of splitRich(api.notes)) for (let i = 0; i < r.t.length; i++) {
      const h = api.hl.highlights.find(x => x.start <= r.start + i && x.end > r.start + i);
      got.push(h ? h.color.label : null);
    }
    expect(got).toEqual(paint);
    expect(plain(inlineTextWithMarks(api.ref.current))).toBe(full);
  }
}, 20000); // 60 random notes: close to the default 5 s on a busy machine

test('adjustHighlights follows the words when only the markers change', () => {
  const a = '**one two** three', b = '**one ****two** three';
  const out = adjustHighlights(a, b, [on(a, 'three', YELLOW)]);
  expect(words(b, out[0])).toBe('three');
});
