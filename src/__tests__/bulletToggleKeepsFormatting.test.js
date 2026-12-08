// The "Bullets" button on a formatted, highlighted paragraph (the MDD note
// from a real report): it must add "• " and nothing else — bold stays bold
// (no literal "**"), and each of the three highlights stays on its own words
// in its own colour, instead of the whole paragraph turning yellow.
import React, { useRef, useEffect } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { planBulletToggle, inlineTextWithMarks, domPositionAt } from '../lib/bulletList';
import { useHighlight, applyEditsToHighlights } from '../lib/useHighlight';
import { markedTextToHtml, HL_COLORS } from '../lib/highlights';

global.IS_REACT_ACT_ENVIRONMENT = true;

const LINE1 = 'This patient demonstrates signs of major depressive disorder (MDD), including decreased mood, fatigue, and decreased motivation.';
const LINE2 = 'Whereas many women with MDD present with sadness, **men with MDD may not present with overt sadness but may present with irritability, decreased interest in work, and fatigue**. Depression in men also commonly presents with **somatic symptoms**. MDD and somatic symptoms (especially pain symptoms) commonly co-occur, which is **postulated to arise from a common descending pain pathway**. MDD is commonly treated with the combination of antidepressant medication and psychotherapy.';
const NOTES = `${LINE1}\n${LINE2}`;
const span = (text, from, to) => { const s = text.indexOf(from); return { start: s, end: text.indexOf(to, s) + to.length }; };
const HLS = [
  { ...span(NOTES, 'Whereas many women', 'and fatigue**'), color: HL_COLORS[0] },
  { ...span(NOTES, 'Depression in men', 'somatic symptoms**'), color: HL_COLORS[3] },
  { ...span(NOTES, '**postulated', 'pain pathway**'), color: HL_COLORS[1] },
];
const covered = (text, hls) => hls.map(h => text.slice(h.start, h.end));

describe('planBulletToggle + applyEditsToHighlights', () => {
  test('caret in the paragraph: only "• " is added; every highlight keeps its exact words', () => {
    const caret = NOTES.indexOf('present with overt');
    const plan = planBulletToggle(NOTES, caret, caret);
    expect(plan.text).toBe(`${LINE1}\n• ${LINE2}`);
    expect(plan.edits).toEqual([{ at: LINE1.length + 1, remove: 0, insert: '• ' }]);
    expect(plan.caret).toBe(caret + 2); // the caret stays on the same word
    const next = applyEditsToHighlights(HLS, plan.edits);
    expect(covered(plan.text, next)).toEqual(covered(NOTES, HLS));
    expect(next.map(h => h.color)).toEqual(HLS.map(h => h.color));
    // the bullet itself is not inside the first highlight
    expect(next[0].start).toBe(LINE1.length + 3);
  });

  test('several selected lines: highlights on the middle line stay on their words; toggling again removes the markers', () => {
    const text = 'Alpha line\nBeta has **bold** and a mark\nGamma line';
    const hls = [{ ...span(text, 'a mark', 'mark'), color: HL_COLORS[2] }, { ...span(text, 'Gamma', 'line'), color: HL_COLORS[0] }];
    const on = planBulletToggle(text, 0, text.length);
    expect(on.text).toBe('• Alpha line\n• Beta has **bold** and a mark\n• Gamma line');
    const hlOn = applyEditsToHighlights(hls, on.edits);
    expect(covered(on.text, hlOn)).toEqual(covered(text, hls));

    const off = planBulletToggle(on.text, 0, on.text.length);
    expect(off.text).toBe(text);
    expect(off.caret).toBe(text.length);
    // a caret inside a removed marker lands where the marker was
    expect(planBulletToggle('• one', 1, 1).caret).toBe(0);
    expect(applyEditsToHighlights(hlOn, off.edits)).toEqual(hls);
  });

  test('blank lines are left alone; a block that is only blank does nothing', () => {
    expect(planBulletToggle('a\n\nb', 0, 4).text).toBe('• a\n\n• b');
    expect(planBulletToggle('a\n\n\nb', 2, 2)).toBeNull();
  });

  test('a mixed block gets bullets only where missing; nested indents are kept on removal', () => {
    expect(planBulletToggle('• one\ntwo', 0, 9).text).toBe('• one\n• two');
    expect(planBulletToggle('  • one\n  - two', 0, 15).text).toBe('  one\n  two');
  });
});

describe('the Bullets button in the live editor (useHighlight.toggleBullets)', () => {
  let container, root, api;
  function Editor() {
    const ref = useRef(null);
    api = useHighlight(ref, HLS, { textColor: '#111', isDark: false });
    api.ref = ref;
    useEffect(() => { ref.current.innerHTML = markedTextToHtml(NOTES, HLS, '#111', false); }, []);
    return <div ref={ref} contentEditable suppressContentEditableWarning />;
  }
  beforeEach(() => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0; });
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container);
    act(() => { root.render(<Editor />); });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); });

  test('keeps bold as bold and all three highlights in their own colours', () => {
    const el = api.ref.current;
    expect(el.querySelectorAll('mark')).toHaveLength(3);
    const { node, offset } = domPositionAt(el, NOTES.indexOf('present with overt'));
    const r = document.createRange(); r.setStart(node, offset); r.collapse(true);
    window.getSelection().removeAllRanges(); window.getSelection().addRange(r);

    let returned;
    act(() => { returned = api.toggleBullets(); });

    expect(returned).toBe(`${LINE1}\n• ${LINE2}`);
    expect(inlineTextWithMarks(el)).toBe(returned);
    expect(el.textContent).not.toContain('**');                 // no literal markers on screen
    expect(el.querySelectorAll('strong')).toHaveLength(3);      // bold still bold
    const marks = [...el.querySelectorAll('mark')];
    expect(marks).toHaveLength(3);                             // not merged into one
    expect(marks.map(m => m.textContent)).toEqual([
      'Whereas many women with MDD present with sadness, men with MDD may not present with overt sadness but may present with irritability, decreased interest in work, and fatigue',
      'Depression in men also commonly presents with somatic symptoms',
      'postulated to arise from a common descending pain pathway',
    ]);
    expect(new Set(marks.map(m => m.style.background)).size).toBe(3);
    expect(marks[0].textContent.startsWith('•')).toBe(false);  // the bullet isn't highlighted
    expect(covered(returned, api.highlights)).toEqual(covered(NOTES, HLS));
  });
});

describe('domPositionAt lands on the exact character inside formatted runs', () => {
  test('bold inside a highlight, both ways round', () => {
    const el = document.createElement('div');
    el.innerHTML = markedTextToHtml(NOTES, HLS, '#111', false);
    for (const word of ['present with overt', 'irritability', 'somatic symptoms', 'descending pain', 'psychotherapy']) {
      const at = NOTES.indexOf(word);
      const { node, offset } = domPositionAt(el, at);
      expect(node.nodeType).toBe(Node.TEXT_NODE);
      expect(node.data.slice(offset, offset + word.length)).toBe(word);
    }
    // a position on the "**" markers snaps to the edge of the bold text
    const open = NOTES.indexOf('**men');
    const p = domPositionAt(el, open + 1);
    expect(p.node.data.slice(p.offset, p.offset + 3)).toBe('men');
  });
});
