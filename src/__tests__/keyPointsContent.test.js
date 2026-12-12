// The shared Key Points renderer (entry page, ReviewQueue, SystemReview):
// text rendered exactly as stored, no emoji, selective high-yield markers,
// collapsible sections, and the legacy four-list format through the same UI.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../lib/theme';
import KeyPointsContent from '../components/KeyPointsContent';
import ReviewKeyPoints from '../components/ReviewKeyPoints';
import KeyPointsPanel from '../components/KeyPointsPanel';
import { numberSegments, highYieldIsSelective, legacyToSections, sectionAccent } from '../lib/keyPoints';

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
const SECTIONS = [
  { heading: 'Screening Decision', bullets: [
    { text: 'Shared decision-making is essential for patients aged 55-69 to decide on screening', emphasis: 'high_yield' },
    { text: 'Threshold: PSA results can lead to biopsy', emphasis: 'normal' }] },
  { heading: 'Red flags', bullets: [{ text: 'Severe ingestions can lead to cardiovascular collapse and death.', emphasis: 'red_flag' },
    { text: 'Mild cases: GI symptoms only.', emphasis: 'normal' }] },
];
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
const wrap = (ui) => { act(() => { root.render(<ThemeProvider>{ui}</ThemeProvider>); }); return { container }; };
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const buttonNamed = (re) => [...container.querySelectorAll('button')].find(b => re.test(b.textContent));
const visibleText = (el) => el.textContent.replace(/Red flag|High yield:/g, '');

describe('numberSegments', () => {
  test('marks values, ranges and units, and always reassembles to the exact input', () => {
    const cases = ['aged 55-69 to decide', 'Early phase (<1 hr) and late (~1-4 hr)', 'Na > 40 mEq/L in 24 hours', 'BRCA1 and type 2', 'no numbers here', ''];
    for (const c of cases) expect(numberSegments(c).map(p => p.text).join('')).toBe(c);
    expect(numberSegments('aged 55-69 to decide').filter(p => p.number).map(p => p.text)).toEqual(['55-69']);
    expect(numberSegments('Na > 40 mEq/L in 24 hours').filter(p => p.number).map(p => p.text)).toEqual(['> 40 mEq/L', '24 hours']);
    expect(numberSegments('BRCA1 mutation').some(p => p.number)).toBe(false);
  });
});

describe('highYieldIsSelective', () => {
  test('only when high-yield is at most half of the points', () => {
    const hy = (n, total) => [{ bullets: Array.from({ length: total }, (_, i) => ({ text: 'x', emphasis: i < n ? 'high_yield' : 'normal' })) }];
    expect(highYieldIsSelective(hy(9, 9))).toBe(false);
    expect(highYieldIsSelective(hy(1, 8))).toBe(true);
    expect(highYieldIsSelective(hy(4, 8))).toBe(true);
    expect(highYieldIsSelective(hy(0, 8))).toBe(false);
  });
});

describe('legacyToSections', () => {
  test('maps the four legacy lists in order, text untouched, red flags marked', () => {
    const out = legacyToSections({ redFlags: ['hypoxemia'], keyLearningPoints: ['  Point one '], highYield: [], clinicalPearls: ['Pearl'], relatedTopics: ['ignored'] });
    expect(out.map(s => s.heading)).toEqual(['Key Learning Points', 'Clinical Pearls', 'Red Flags']);
    expect(out[0].bullets).toEqual([{ text: 'Point one', emphasis: 'normal' }]);
    expect(out[2].bullets).toEqual([{ text: 'hypoxemia', emphasis: 'red_flag' }]);
  });
  test('section accents differ between neighbours and exist for both themes', () => {
    expect(sectionAccent(0, false)).not.toBe(sectionAccent(1, false));
    expect(sectionAccent(7, true)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('KeyPointsContent', () => {
  test('renders every bullet exactly as stored, with no emoji', () => {
    const { container } = wrap(<KeyPointsContent sections={SECTIONS} />);
    const items = [...container.querySelectorAll('li')].map(visibleText).map(s => s.trim());
    expect(items).toEqual(SECTIONS.flatMap(s => s.bullets.map(b => b.text)));
    expect(EMOJI.test(container.textContent)).toBe(false);
  });

  test('a red flag in a mixed section is labelled in words', () => {
    const { container } = wrap(<KeyPointsContent sections={SECTIONS} />);
    const red = [...container.querySelectorAll('li')][2];
    expect(red.textContent).toMatch(/^Red flag/);
  });

  test('sections collapse and expand from their heading', () => {
    wrap(<KeyPointsContent sections={SECTIONS} idPrefix="t" />);
    const head = buttonNamed(/Screening Decision/);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('t-s0').getAttribute('aria-hidden')).toBe('true');
    expect(head.textContent).toMatch(/2 points/);
    click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('panels using it', () => {
  test('ReviewKeyPoints renders a legacy-only entry through the shared renderer, without emoji', () => {
    const { container } = wrap(<ReviewKeyPoints sections={{ keyLearningPoints: ['Point one'], redFlags: ['hypoxemia', 'hypercapnia'] }} keyPoints={null} />);
    expect(container.querySelector('.mb-kp')).toBeTruthy();
    expect(container.textContent).toContain('Key Learning Points');
    expect(container.textContent).toContain('hypoxemia');
    expect(EMOJI.test(container.textContent)).toBe(false);
  });

  test('KeyPointsPanel shows the red-flag count in words when collapsed, without emoji', () => {
    const { container } = wrap(<KeyPointsPanel keyPoints={{ topic: 'x', sections: SECTIONS }} onGenerate={() => {}} />);
    click(buttonNamed(/^\s*Key points/i));
    expect(container.textContent).toMatch(/1 red flag/);
    expect(EMOJI.test(container.textContent)).toBe(false);
  });
});
