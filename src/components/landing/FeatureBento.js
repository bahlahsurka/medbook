// components/landing/FeatureBento.js
//
// The feature tiles under the library: one composed bento (wide, tall and
// narrow tiles on a 12-column grid), not a row of identical cards. Each tile
// carries a small live preview of the real behaviour:
//   - the diagram morphs between all six Visual Learning types (GSAP Flip),
//     drawn in the app's own diagram style (solid root pill, left-stripe
//     branch nodes, right-angle connectors in branch colours, dotted canvas);
//   - Key Points is the app's real KeyPointsContent, with sample sections;
//   - the flashcard flips;
//   - a rating "saves" the instant it's tapped;
//   - Study by time uses the app's own planning rate for its card estimate;
//   - search filters notes across folders as you type;
//   - the insight bars grow as the tile arrives.
// Sample content is the same SIADH material as the library above.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTheme } from '../../lib/theme';
import { IconNetwork, IconBrainSpark, IconCards, IconRepeat, IconDownload, IconClock, IconSearch,
  IconChart, IconDevices, IconCheck } from '../../lib/icons';
import { studyMinutesToCardBudget, OWN_CARDS_DEFAULTS } from '../../lib/ownCards/settings';
import { gsap, Flip, ScrollTrigger, useGSAP, MOTION_OK } from './gsap';
import { DISPLAY_FONT, landingPalette } from './landingTheme';
import { sectionAccent } from '../../lib/keyPoints';
import KeyPointsContent from '../KeyPointsContent';

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ── shared tile ─────────────────────────────────────────────────────────────
function Tile({ P, area, children, tone = 'card' }) {
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <div className={`mb-bento-tile ${area}`} onPointerMove={onMove}
      style={{ background: tone === 'band' ? P.band : P.card, border: tone === 'band' ? 'none' : `1px solid ${P.line}`,
        borderRadius: 20, padding: 30, boxSizing: 'border-box', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {children}
    </div>
  );
}

function TileHead({ P, Icon, title, children }) {
  return (
    <>
      <Icon size={28} style={{ color: P.accent, flexShrink: 0 }} />
      <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px', color: P.ink,
        lineHeight: 1.2 }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: P.muted }}>{children}</p>
    </>
  );
}

function Pill({ P, children, tone }) {
  const tones = {
    red: { color: '#9F1239', bg: '#FFE4E6' }, amber: { color: '#92400E', bg: '#FEF3C7' },
    accent: { color: P.accent, bg: P.accentSoft }, plain: { color: P.body, bg: P.chip },
  };
  const c = tones[tone || 'plain'];
  return <span style={{ fontSize: 12, fontWeight: 600, color: c.color, background: c.bg, borderRadius: 999,
    padding: '5px 11px', whiteSpace: 'nowrap' }}>{children}</span>;
}

// ── diagrams: one set of nodes, six arrangements ───────────────────────────
// [columnStart, columnEnd, row] on a 6×3 grid, plus which nodes connect.
const DIAGRAMS = [
  { name: 'Mind Map', pos: { r: [3, 5, 1], a: [1, 3, 3], b: [3, 5, 3], c: [5, 7, 3] }, edges: [['r', 'a'], ['r', 'b'], ['r', 'c']] },
  { name: 'Knowledge Network', pos: { r: [3, 5, 2], a: [1, 3, 1], b: [5, 7, 1], c: [3, 5, 3] }, edges: [['r', 'a'], ['r', 'b'], ['r', 'c'], ['a', 'b']] },
  { name: 'Clinical Flowchart', pos: { r: [3, 5, 1], b: [3, 5, 2], a: [1, 3, 3], c: [5, 7, 3] }, edges: [['r', 'b'], ['b', 'a'], ['b', 'c']] },
  { name: 'Mechanism Diagram', pos: { r: [1, 3, 1], a: [5, 7, 1], b: [5, 7, 3], c: [1, 3, 3] }, edges: [['r', 'a'], ['a', 'b'], ['b', 'c']] },
  { name: 'Comparison Map', pos: { r: [1, 7, 1], a: [1, 3, 2], b: [3, 5, 2], c: [5, 7, 2] }, edges: [] },
  { name: 'Visual Summary', pos: { r: [1, 7, 1], a: [1, 4, 2], b: [4, 7, 2], c: [1, 7, 3] }, edges: [] },
];
// branch = which muted accent the node's stripe (and its connector) uses,
// the same sectionAccent palette the app's Mind Map and Key Points use.
// marked = the small dot marker the app puts on a high-yield node.
const NODES = [
  { id: 'r', label: 'Hyponatremia', root: true },
  { id: 'a', label: 'Hypovolemic', branch: 0 },
  { id: 'b', label: 'Euvolemic\u00a0· SIADH', branch: 1, marked: true },
  { id: 'c', label: 'Hypervolemic', branch: 2 },
];
const NODE_BY_ID = Object.fromEntries(NODES.map(n => [n.id, n]));

// A right-angle connector with softly rounded corners, like the app's
// diagram edges. Side-to-side when the boxes sit apart horizontally,
// otherwise top/bottom.
function elbowPath(a, b) {
  const gapX = Math.max(b.left - a.right, a.left - b.right);
  const round = (n) => Math.round(n * 10) / 10;
  if (gapX > 12) {
    const leftToRight = b.left >= a.right;
    const x1 = leftToRight ? a.right : a.left; const x2 = leftToRight ? b.left : b.right;
    const y1 = (a.top + a.bottom) / 2; const y2 = (b.top + b.bottom) / 2;
    if (Math.abs(y2 - y1) < 1) return `M${round(x1)} ${round(y1)} L${round(x2)} ${round(y2)}`;
    const mx = (x1 + x2) / 2; const sx = Math.sign(x2 - x1); const sy = Math.sign(y2 - y1);
    const r = Math.min(6, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2);
    return `M${round(x1)} ${round(y1)} L${round(mx - sx * r)} ${round(y1)} Q${round(mx)} ${round(y1)} ${round(mx)} ${round(y1 + sy * r)}`
      + ` L${round(mx)} ${round(y2 - sy * r)} Q${round(mx)} ${round(y2)} ${round(mx + sx * r)} ${round(y2)} L${round(x2)} ${round(y2)}`;
  }
  const down = b.top >= a.bottom;
  const y1 = down ? a.bottom : a.top; const y2 = down ? b.top : b.bottom;
  const x1 = (a.left + a.right) / 2; const x2 = (b.left + b.right) / 2;
  if (Math.abs(x2 - x1) < 1) return `M${round(x1)} ${round(y1)} L${round(x2)} ${round(y2)}`;
  const my = (y1 + y2) / 2; const sx = Math.sign(x2 - x1); const sy = Math.sign(y2 - y1);
  const r = Math.min(6, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2);
  return `M${round(x1)} ${round(y1)} L${round(x1)} ${round(my - sy * r)} Q${round(x1)} ${round(my)} ${round(x1 + sx * r)} ${round(my)}`
    + ` L${round(x2 - sx * r)} ${round(my)} Q${round(x2)} ${round(my)} ${round(x2)} ${round(my + sy * r)} L${round(x2)} ${round(y2)}`;
}

function DiagramMorph({ P, t, isDark }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(false);
  const box = useRef(null);
  const svg = useRef(null);
  const flipState = useRef(null);
  const layout = DIAGRAMS[index];

  const draw = () => {
    const el = box.current; const s = svg.current;
    if (!el || !s) return;
    const base = el.getBoundingClientRect();
    const rectOf = (id) => {
      const r = el.querySelector(`[data-node="${id}"]`).getBoundingClientRect();
      return { left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top };
    };
    s.setAttribute('viewBox', `0 0 ${base.width} ${base.height}`);
    // Edges from the root take their branch's colour (as in the app's Mind
    // Map); any other connection is a quieter neutral line.
    s.innerHTML = layout.edges.map(([from, to]) => {
      const fromRoot = NODE_BY_ID[from].root;
      const stroke = fromRoot ? `${sectionAccent(NODE_BY_ID[to].branch ?? 0, isDark)}cc` : t.borderStrong;
      return `<path d="${elbowPath(rectOf(from), rectOf(to))}" fill="none" stroke="${stroke}" stroke-width="${fromRoot ? 2 : 1.6}" stroke-linecap="round" />`;
    }).join('');
  };

  const choose = (i) => {
    if (i === index || !box.current) return;
    flipState.current = Flip.getState(box.current.querySelectorAll('[data-node]'));
    setIndex(i);
  };

  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    if (state && !reducedMotion()) {
      Flip.from(state, { duration: 0.7, ease: 'power2.inOut', onUpdate: draw, onComplete: draw });
    }
    draw();
  }, [index]);

  useEffect(() => {
    const ro = new ResizeObserver(() => draw());
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [index]);

  // While on screen (and until the visitor picks one), cycle through the six
  // types on its own, so the morph is seen without needing a click.
  useEffect(() => {
    if (picked || reducedMotion() || !box.current) return undefined;
    let timer = null;
    const st = ScrollTrigger.create({
      trigger: box.current, start: 'top 85%', end: 'bottom 15%',
      onToggle: (self) => {
        clearInterval(timer);
        if (self.isActive) timer = setInterval(() => setIndexNext(), 2600);
      },
    });
    function setIndexNext() {
      if (!box.current) return;
      flipState.current = Flip.getState(box.current.querySelectorAll('[data-node]'));
      setIndex(i => (i + 1) % DIAGRAMS.length);
    }
    return () => { clearInterval(timer); st.kill(); };
  }, [picked]);

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'stretch', flex: 1 }}>
      <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <TileHead P={P} Icon={IconNetwork} title="See your notes as diagrams">
          Turn anything you've written into a Mind Map, Knowledge Network, Clinical Flowchart, Mechanism Diagram,
          Comparison Map or Visual Summary that stays saved with your note.
        </TileHead>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }} role="group" aria-label="Diagram type">
          {DIAGRAMS.map((d, i) => (
            <button key={d.name} type="button" aria-pressed={i === index}
              onClick={() => { setPicked(true); choose(i); }}
              style={{ fontFamily: 'inherit', fontSize: 12, fontWeight: 600, cursor: 'pointer', borderRadius: 999,
                padding: '5px 11px', border: `1px solid ${i === index ? P.accent : 'transparent'}`,
                color: i === index ? P.accent : P.body, background: i === index ? P.accentSoft : P.chip,
                transition: 'background-color .2s ease, color .2s ease, border-color .2s ease' }}>
              {d.name}
            </button>
          ))}
        </div>
      </div>
      <div style={{ flex: '1 1 260px', minWidth: 0, background: P.cardAlt, border: `1px solid ${P.lineSoft}`, borderRadius: 16,
        padding: '22px 20px', position: 'relative',
        // Fills the tile's height (its row is set by the taller Key Points
        // tile beside it) with the diagram centred.
        display: 'flex', flexDirection: 'column', justifyContent: 'center',
        // The app's diagram canvas: a faint dot grid.
        backgroundImage: `radial-gradient(${t.border} 1px, transparent 1.2px)`, backgroundSize: '20px 20px',
        backgroundPosition: '10px 10px' }} aria-hidden="true">
        <div ref={box} style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
          gridTemplateRows: 'repeat(3, 52px)', columnGap: 8, rowGap: 14, height: 184 }}>
          <svg ref={svg} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible',
            pointerEvents: 'none', zIndex: 0 }} />
          {NODES.map(n => {
            const [cs, ce, row] = layout.pos[n.id];
            const accent = n.root ? null : sectionAccent(n.branch, isDark);
            return (
              <div key={n.id} className={`mb-dg-node${n.root ? ' mb-dg-root' : ''}`} data-node={n.id} data-flip-id={n.id}
                style={{ gridColumn: `${cs} / ${ce}`, gridRow: row,
                  alignSelf: 'center', justifySelf: 'center', boxSizing: 'border-box',
                  // Single words (and the root) may spill past a narrow cell
                  // rather than crowd the border; longer labels wrap.
                  whiteSpace: n.root ? 'nowrap' : 'normal',
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  fontSize: n.root ? 12.5 : 12, fontWeight: n.root ? 700 : 600, textAlign: n.root ? 'center' : 'left',
                  color: n.root ? '#FFFFFF' : t.text, background: n.root ? t.accent : t.surface,
                  border: `1px solid ${n.root ? t.accent : t.border}`,
                  borderLeft: n.root ? undefined : `3px solid ${accent}`,
                  borderRadius: n.root ? 999 : 10,
                  boxShadow: isDark ? '0 1px 2px rgba(0,0,0,.5), 0 4px 12px -6px rgba(0,0,0,.6)'
                    : '0 1px 2px rgba(15,23,42,.06), 0 4px 12px -6px rgba(15,23,42,.16)',
                  padding: n.root ? '9px 15px' : '8px 11px', position: 'relative', zIndex: 1, lineHeight: 1.3 }}>
                {n.marked && <span style={{ width: 7, height: 7, borderRadius: 4, background: accent, flexShrink: 0 }} />}
                <span>{n.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── small live previews ─────────────────────────────────────────────────────
// The app's own Key Points rendering (KeyPointsContent), inside a mini
// version of the entry page's Key Points card. Sample content is the same
// SIADH material as the diagram.
const SAMPLE_KEY_POINTS = [
  { heading: 'Recognition', bullets: [
    { text: 'Euvolemic hyponatremia: think SIADH', emphasis: 'normal' },
    { text: 'Urine osm > 100, urine Na > 40', emphasis: 'high_yield' },
  ] },
  { heading: 'Management', bullets: [
    { text: 'Fluid restriction first-line', emphasis: 'normal' },
    { text: 'Correct slowly: risk of ODS', emphasis: 'red_flag' },
  ] },
];

function KeyPointsPreview({ P, t }) {
  return (
    <div className="mb-kp-rows" style={{ marginTop: 'auto', paddingTop: 4 }}>
      <div style={{ background: P.cardAlt, border: `1px solid ${P.lineSoft}`, borderRadius: 14, padding: '14px 16px 16px' }}>
        <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10, fontSize: 10.5,
          fontWeight: 600, letterSpacing: 0.8, textTransform: 'uppercase', color: t.text4 }}>
          <IconBrainSpark size={13} style={{ color: t.text4, flexShrink: 0 }} /> Key Points
        </div>
        <KeyPointsContent sections={SAMPLE_KEY_POINTS} compact idPrefix="mb-land-kp" />
      </div>
    </div>
  );
}

function MarkerLegend({ t }) {
  const item = (color, label) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600, color: t.text3 }}>
      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 4, background: color }} />{label}
    </span>
  );
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>{item(t.danger, 'Red flag')}{item(t.warn, 'High yield')}</div>;
}

function FlashcardFlip({ P }) {
  const [flipped, setFlipped] = useState(false);
  const face = { position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
    borderRadius: 14, border: `1px solid ${P.line}`, padding: '14px 16px', boxSizing: 'border-box',
    display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'left' };
  return (
    <button type="button" className="mb-flash" onClick={() => setFlipped(f => !f)} aria-pressed={flipped}
      aria-label={flipped ? 'Flashcard, showing the answer. Tap to see the question.' : 'Flashcard, showing the question. Tap to see the answer.'}
      style={{ marginTop: 'auto', padding: 0, border: 'none', background: 'none', cursor: 'pointer', perspective: 900,
        height: 132, width: '100%', fontFamily: 'inherit' }}>
      <div className="mb-flash-inner" style={{ position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d',
        transform: flipped ? 'rotateY(180deg)' : 'none' }}>
        <div style={{ ...face, background: P.cardAlt }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: P.faint }}>Question</span>
          <span style={{ fontSize: 15, fontWeight: 600, color: P.ink }}>SIADH: what is the volume status?</span>
          <span style={{ marginTop: 'auto', fontSize: 11, color: P.faint }}>Tap to flip</span>
        </div>
        <div style={{ ...face, background: P.card, transform: 'rotateY(180deg)' }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: P.faint }}>Answer</span>
          <span style={{ fontSize: 15, color: P.ink }}>Euvolemic, with inappropriately concentrated urine</span>
          <span style={{ marginTop: 'auto', alignSelf: 'flex-start' }}><Pill P={P} tone="accent">From: Hyponatremia: SIADH</Pill></span>
        </div>
      </div>
    </button>
  );
}

// Same strip as the app's RatingStrip (components/RatingStrip.js): solid
// red / amber / green / blue segments, fixed to the light palette here.
const RATINGS = [
  { key: 'again', label: 'Again', when: '6m', color: '#dc2626' },
  { key: 'hard', label: 'Hard', when: '1d', color: '#d97706' },
  { key: 'good', label: 'Good', when: '3d', color: '#16a34a' },
  { key: 'easy', label: 'Easy', when: '7d', color: '#2563eb' },
];

function RatingRow() {
  const [saved, setSaved] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const rate = (key) => { setSaved(key); clearTimeout(timer.current); timer.current = setTimeout(() => setSaved(null), 1600); };
  return (
    <div style={{ marginTop: 'auto', paddingTop: 8 }}>
      <div style={{ display: 'flex', borderRadius: 18, overflow: 'hidden', boxShadow: '0 1px 3px rgba(15,23,42,.12)' }}>
        {RATINGS.map((r, i) => (
          <button key={r.key} type="button" className="mb-rate-seg" onClick={() => rate(r.key)}
            style={{ flex: 1, minWidth: 0, fontFamily: 'inherit', border: 'none', color: '#fff',
              borderRight: i < RATINGS.length - 1 ? '1px solid rgba(255,255,255,0.22)' : 'none',
              background: `color-mix(in srgb, ${r.color} 90%, #ffffff)`,
              padding: '8px 4px', fontSize: 12, fontWeight: 700, lineHeight: 1.3, cursor: 'pointer', minHeight: 48,
              transition: 'filter .15s ease', filter: saved === r.key ? 'brightness(0.88)' : 'none' }}>
            {r.label}<br />
            <span style={{ fontWeight: 500, opacity: 0.85, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              {saved === r.key ? <><IconCheck size={11} /> Saved</> : r.when}
            </span>
          </button>
        ))}
      </div>
      <span aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {saved ? 'Rating saved' : ''}
      </span>
    </div>
  );
}

function StudyTimePicker({ P }) {
  const [minutes, setMinutes] = useState(30);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 'auto', paddingTop: 8, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', background: P.chip, borderRadius: 12, padding: 3 }} role="group" aria-label="Session length">
        {OWN_CARDS_DEFAULTS.studyTimeChoicesMinutes.map(m => (
          <button key={m} type="button" aria-pressed={m === minutes} onClick={() => setMinutes(m)}
            style={{ fontFamily: 'inherit', border: 'none', borderRadius: 9, padding: '7px 12px', fontSize: 13, cursor: 'pointer',
              fontWeight: m === minutes ? 700 : 600, color: m === minutes ? P.ink : P.muted,
              background: m === minutes ? P.card : 'transparent',
              boxShadow: m === minutes ? '0 1px 2px rgba(17,19,24,.1)' : 'none' }}>{m} min</button>
        ))}
      </div>
      <span style={{ fontSize: 13, color: P.faint }}>≈ {studyMinutesToCardBudget(minutes)} cards</span>
    </div>
  );
}

const SEARCHABLE = [
  { title: 'Hyponatremia: SIADH', folder: 'Nephrology', text: 'Euvolemic hyponatremia with inappropriately concentrated urine.' },
  { title: 'Thiazide diuretics: side effects', folder: 'Pharmacology', text: 'Hyponatremia, hypokalemia, hypercalcemia, hyperglycemia.' },
  { title: 'SSRIs: adverse effects', folder: 'Psychiatry', text: 'SIADH with hyponatremia, especially in older patients.' },
  { title: 'Digoxin toxicity: ECG changes', folder: 'Cardiology', text: 'Scooped ST depression, PR prolongation, coloured-vision complaints.' },
];

function SearchDemo({ P }) {
  const [query, setQuery] = useState('hyponatr');
  const qn = query.trim().toLowerCase();
  const hits = qn ? SEARCHABLE.filter(n => `${n.title} ${n.text}`.toLowerCase().includes(qn)) : SEARCHABLE;
  const mark = (s) => {
    if (!qn) return s;
    const i = s.toLowerCase().indexOf(qn);
    if (i < 0) return s;
    return <>{s.slice(0, i)}<mark style={{ background: '#FDE68A', color: '#713f12', borderRadius: 2 }}>{s.slice(i, i + qn.length)}</mark>{s.slice(i + qn.length)}</>;
  };
  return (
    <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'block' }}>
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
          Search your notes
        </span>
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: 16, color: P.ink, background: P.chip,
            border: `1px solid ${P.chipLine}`, borderRadius: 12, padding: '10px 14px' }} />
      </label>
      <ul aria-live="polite" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6, minHeight: 120 }}>
        {hits.slice(0, 3).map(n => (
          <li key={n.title} style={{ fontSize: 13, color: P.body, display: 'flex', flexDirection: 'column', gap: 1,
            padding: '6px 10px', borderRadius: 10, background: P.cardAlt }}>
            <span style={{ fontWeight: 600, color: P.ink }}>{mark(n.title)}</span>
            <span style={{ fontSize: 12, color: P.faint }}>{n.folder} · {mark(n.text)}</span>
          </li>
        ))}
        {!hits.length && <li style={{ fontSize: 13, color: P.faint, padding: '6px 10px' }}>No notes mention that yet.</li>}
      </ul>
    </div>
  );
}

function InsightBars({ P }) {
  const rows = [
    { name: 'Cardiology', pct: 78, color: P.accent },
    { name: 'Nephrology', pct: 54, color: P.accent },
    { name: 'Neurology', pct: 31, color: '#F59E0B' },
  ];
  return (
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto', paddingTop: 8 }}>
      {rows.map(r => (
        <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: P.muted }}>
          <span style={{ width: 84, flexShrink: 0 }}>{r.name}</span>
          <div style={{ flex: 1, height: 8, background: P.lineSoft, borderRadius: 4, overflow: 'hidden' }}>
            <div className="mb-bar" style={{ width: `${r.pct}%`, height: '100%', background: r.color, borderRadius: 4, transformOrigin: '0 50%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function FeatureBento() {
  const { t, isDark } = useTheme();
  const P = landingPalette(t, isDark);
  const root = useRef(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const q = gsap.utils.selector(root);
      gsap.set(q('.mb-bento-tile'), { opacity: 0, y: 48, scale: 0.97 });
      ScrollTrigger.batch(q('.mb-bento-tile'), {
        start: 'top 88%', once: true,
        onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, scale: 1, duration: 0.8, ease: 'power3.out', stagger: 0.09, overwrite: true }),
      });
      gsap.from(q('.mb-bar'), { scaleX: 0, duration: 1.1, ease: 'power3.out', stagger: 0.12,
        scrollTrigger: { trigger: q('.mb-b-insights')[0], start: 'top 85%', once: true } });
      gsap.from(q('.mb-kp-rows li'), { x: -16, opacity: 0, duration: 0.6, ease: 'power2.out', stagger: 0.15, delay: 0.3,
        scrollTrigger: { trigger: q('.mb-b-keypoints')[0], start: 'top 85%', once: true } });
    });
  }, { scope: root });

  return (
    <section id="mb-land-bento" ref={root} style={{ padding: '72px 24px clamp(96px, 10vw, 130px)', background: P.page }}>
      <style>{`
        .mb-bento { max-width:1200px; margin:0 auto; display:grid; grid-template-columns:repeat(12, minmax(0, 1fr)); gap:20px; }
        .mb-b-diagrams { grid-column:span 8; } .mb-b-keypoints { grid-column:span 4; }
        .mb-b-flash { grid-column:span 5; } .mb-b-revision { grid-column:span 4; } .mb-b-time { grid-column:span 3; }
        .mb-b-anki { grid-column:span 3; } .mb-b-search { grid-column:span 5; } .mb-b-insights { grid-column:span 4; }
        .mb-b-devices { grid-column:1 / -1; flex-direction:row !important; flex-wrap:wrap; align-items:center; gap:20px !important; }
        .mb-bento-tile { position:relative; isolation:isolate; transition:transform .35s cubic-bezier(.2,.7,.2,1), box-shadow .35s ease; }
        .mb-bento-tile::before { content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none; z-index:-1;
          background:radial-gradient(360px circle at var(--mx, 50%) var(--my, 0%), ${P.accentSoft}, transparent 60%);
          opacity:0; transition:opacity .3s ease; }
        @media (hover:hover) {
          .mb-bento-tile:hover { transform:translateY(-4px); box-shadow:${P.shadowSm}; }
          .mb-bento-tile:hover::before { opacity:1; }
        }
        .mb-flash-inner { transition:transform .6s cubic-bezier(.3,.7,.2,1); }
        @media (max-width: 1100px) and (min-width: 1024px) {
          .mb-b-time { grid-column:span 4; } .mb-b-flash { grid-column:span 4; }
        }
        @media (max-width: 1023.98px) {
          .mb-bento { grid-template-columns:repeat(2, minmax(0, 1fr)); }
          .mb-bento > * { grid-column:span 1 !important; }
          .mb-b-diagrams, .mb-b-devices { grid-column:1 / -1 !important; }
        }
        @media (max-width: 640px) {
          .mb-bento { grid-template-columns:minmax(0, 1fr); }
          .mb-bento-tile { padding:24px !important; }
          .mb-dg-node { font-size:11px !important; padding:6px 7px !important; }
          .mb-dg-root { padding:8px 12px !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .mb-bento-tile, .mb-flash-inner { transition:none !important; }
        }
      `}</style>
      <div className="mb-bento">
        <Tile P={P} area="mb-b-diagrams"><DiagramMorph P={P} t={t} isDark={isDark} /></Tile>

        <Tile P={P} area="mb-b-keypoints">
          <TileHead P={P} Icon={IconBrainSpark} title="Key Points in seconds">
            Get a short, exam-focused summary of any note with the red flags and high-yield facts marked, so revision before a
            test takes minutes instead of hours.
          </TileHead>
          <MarkerLegend t={t} />
          <KeyPointsPreview P={P} t={t} />
        </Tile>

        <Tile P={P} area="mb-b-flash">
          <TileHead P={P} Icon={IconCards} title="Flashcards made from your own notes">
            MedBook suggests flashcards in your own words, each one linked back to the note it came from, and you keep the ones
            you want with a single tap.
          </TileHead>
          <FlashcardFlip P={P} />
        </Tile>

        <Tile P={P} area="mb-b-revision">
          <TileHead P={P} Icon={IconRepeat} title="Revision that comes back at the right time">
            Your notes return to you for review just before you'd forget them, and each rating saves the instant you tap it,
            even if your connection drops.
          </TileHead>
          <RatingRow />
        </Tile>

        <Tile P={P} area="mb-b-time">
          <TileHead P={P} Icon={IconClock} title="Study by the time you have">
            Pick fifteen, thirty or forty-five minutes and MedBook builds a session that fits, and when a card from your notes
            trips you up, it takes you straight back to that note.
          </TileHead>
          <StudyTimePicker P={P} />
        </Tile>

        <Tile P={P} area="mb-b-anki">
          <TileHead P={P} Icon={IconDownload} title="Your Anki decks come with you">
            Bring in decks with thousands of cards, images and audio, keep their structure and tags, and study them right
            alongside your own notes.
          </TileHead>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto', paddingTop: 8 }}>
            <Pill P={P}>.apkg</Pill><Pill P={P}>Images &amp; audio</Pill><Pill P={P}>Subdecks &amp; tags</Pill>
          </div>
        </Tile>

        <Tile P={P} area="mb-b-search">
          <TileHead P={P} Icon={IconSearch} title="Find anything you've saved">
            Start typing and every note that mentions the word shows up, whichever folder it's in.
          </TileHead>
          <SearchDemo P={P} />
        </Tile>

        <Tile P={P} area="mb-b-insights">
          <TileHead P={P} Icon={IconChart} title="Know where you stand">
            See how long you've studied, how much of the syllabus you've covered and which subjects are starting to slip, so you
            always know what to open next.
          </TileHead>
          <InsightBars P={P} />
        </Tile>

        <Tile P={P} area="mb-b-devices" tone="band">
          <IconDevices size={30} style={{ color: P.accent, flexShrink: 0 }} />
          <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px', color: P.ink }}>
              On your phone, tablet and laptop
            </h3>
            <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: P.muted }}>
              Install it from your browser and it opens like any other app, with dark mode and adjustable text size for long
              nights.
            </p>
          </div>
        </Tile>
      </div>
    </section>
  );
}
