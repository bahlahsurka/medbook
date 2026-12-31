// Mind Map, Clinical Flowchart and Mechanism Diagram: the diagram -> React
// Flow shape. What must hold for any of them: every fact and every link can
// be read, nothing overlaps, no line crosses text, and it reads in order.
import { buildFlowGraph } from '../components/visualization/mindMapGraph';
import { buildClinicalFlowchartFlowGraph } from '../components/visualization/clinicalFlowchartGraph';
import { buildMechanismDiagramFlowGraph } from '../components/visualization/mechanismDiagramGraph';
import { linkPoints } from '../components/visualization/networkGeometry';
import { branchKindOf } from '../components/visualization/networkTheme';
import { applySelection } from '../components/visualization/diagramSelection';

const T = { name: 'light', accent: '#2563eb', text: '#111', text2: '#333' };
const DARK = { ...T, name: 'dark' };
const insets = { top: 40, right: 12, bottom: 12, left: 12 };
const FRAMES = { phone: { width: 390, height: 780, insets }, tablet: { width: 627, height: 480, insets }, full: { width: 1205, height: 700, insets } };

const n = (id, category, label = `Heading of ${id}`, explanation = '') => ({ id, category, label, explanation, sourceType: 'entry', sourceRef: 'quote' });
const e = (source, target, label = '', relationship = 'then') => ({ source, target, label, relationship });
const node = (g, id) => g.flowNodes.find(x => x.id === id);
const discOf = (f) => ({ x: f.position.x + f.data.disc.x, y: f.position.y + f.data.disc.y, r: f.data.disc.r });
const textOf = (f) => f.data.caption && { x: f.position.x + f.data.caption.x, y: f.position.y + f.data.caption.y, w: f.data.caption.w, h: f.data.captionH ?? (f.position.y + f.data.height - (f.position.y + f.data.caption.y)) };

/** Everything wrong with how a graph is laid out, in words. */
function faults({ flowNodes, flowEdges }) {
  const out = [];
  const parts = flowNodes.map(f => {
    const d = discOf(f), t = textOf(f);
    return { id: f.id, boxes: [{ x: d.x - d.r, y: d.y - d.r, w: d.r * 2, h: d.r * 2 }, ...(t ? [t] : [])], d, t };
  });
  const hit = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  parts.forEach((a, i) => {
    if (a.boxes.some(b => Object.values(b).some(v => !Number.isFinite(v)))) out.push(`${a.id} has no place`);
    parts.slice(i + 1).forEach(b => { if (a.boxes.some(x => b.boxes.some(y => hit(x, y)))) out.push(`${a.id} overlaps ${b.id}`); });
  });
  flowEdges.forEach(l => {
    const pts = l.data.points;
    for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 8; k++) {
      const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / 8, y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / 8;
      if (!Number.isFinite(x + y)) out.push(`${l.id} is broken`);
      parts.forEach(p => {
        if (p.t && x > p.t.x + 1 && x < p.t.x + p.t.w - 1 && y > p.t.y + 1 && y < p.t.y + p.t.h - 1) out.push(`${l.id} crosses the text of ${p.id}`);
        if (Math.hypot(x - p.d.x, y - p.d.y) < p.d.r - 2) out.push(`${l.id} crosses ${p.id}`);
      });
    }
  });
  return [...new Set(out)];
}
/** Links neither drawn nor written out. */
const unread = ({ flowNodes, flowEdges }) => flowEdges.filter(l => l.data.shape === 'none'
  && !flowNodes.some(f => f.data.caption?.links.some(line => [l.source, l.target].some(id => id !== f.id && line.includes(flowNodes.find(x => x.id === id).data.label)))));

// Repeatable random diagrams, loops and merges included.
function rng(seed) { let s = seed; return (k) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % k; }; }
const WORDS = 'acute portal vein pressure above ten mm Hg raises bleeding risk after therapy needs urgent review of the liver and spleen'.split(' ');
function sample(seed, cats, first) {
  const r = rng(seed), size = 2 + r(24), words = (k) => Array.from({ length: k }, () => WORDS[r(WORDS.length)]).join(' ');
  const nodes = Array.from({ length: size }, (_, i) => n(`n${i}`, i ? cats[r(cats.length)] : first, `${i} ${words(1 + r(9))}`, r(3) ? words(3 + r(25)) : ''));
  const edges = [];
  for (let i = 1; i < size; i++) if (r(12)) edges.push(e(`n${r(i)}`, `n${i}`, r(2) ? words(1 + r(6)) : '', 'leads_to'));
  for (let k = r(6); k > 0; k--) edges.push(e(`n${r(size)}`, `n${r(size)}`, r(2) ? words(2) : '', 'causes'));
  return { nodes, edges };
}

const TYPES = {
  'mind map': [buildFlowGraph, ['branch', 'subtopic', 'subtopic', 'red_flag', 'high_yield'], 'central_topic'],
  flowchart: [buildClinicalFlowchartFlowGraph, ['decision', 'action', 'action', 'outcome', 'red_flag'], 'start'],
  mechanism: [buildMechanismDiagramFlowGraph, ['cause', 'mechanism', 'consequence', 'manifestation', 'investigation', 'management', 'red_flag'], 'cause'],
};

describe.each(Object.entries(TYPES))('%s: any diagram, any frame', (_name, [build, cats, first]) => {
  test.each(Object.entries(FRAMES))('%s: all there, no overlaps, no line through text, every link readable', (_frame, container) => {
    for (let seed = 1; seed <= 60; seed++) {
      const d = sample(seed, cats, first), g = build(d, T, { container });
      expect(g.flowNodes.map(f => f.id)).toEqual(d.nodes.map(x => x.id));
      expect({ seed, faults: faults(g) }).toEqual({ seed, faults: [] });
      expect({ seed, unread: unread(g) }).toEqual({ seed, unread: [] });
    }
  });

  test('phones never scroll sideways, unless facts hang many levels deep', () => {
    const d = { nodes: [n('a', first), ...['b', 'c', 'd'].map(id => n(id, cats[1], undefined, 'A fact long enough to need more than one line on a phone.'))], edges: [e('a', 'b'), e('a', 'c'), e('b', 'd')] };
    const { flowNodes } = build(d, T, { container: FRAMES.phone });
    for (const f of flowNodes) expect(f.position.x + f.data.width).toBeLessThanOrEqual((390 - 24) / 0.96);
  });

  test('the fact is on the page; only one cut short still opens the detail card', () => {
    const d = { nodes: [n('a', first), n('b', cats[1], 'Low albumin', 'The liver makes less of it.'), n('c', cats[1], 'Ascites', 'long words here '.repeat(30))], edges: [e('a', 'b'), e('a', 'c')] };
    const g = build(d, T);
    expect(node(g, 'b').data).toMatchObject({ label: 'Low albumin', fact: 'The liver makes less of it.', complete: true });
    expect(node(g, 'c').data.complete).toBe(false);
    expect(node(g, 'c').data.fact).toMatch(/…$/);
  });

  test('a node moved while editing keeps its place, and its links follow it', () => {
    const d = { nodes: [n('a', first), { ...n('b', cats[1]), position: { x: -300, y: -120 } }], edges: [e('a', 'b')] };
    const g = build(d, T);
    expect(node(g, 'b').position).toEqual({ x: -300, y: -120 });
    expect(g.flowEdges[0].data.points.every(p => Number.isFinite(p.x + p.y))).toBe(true);
  });

  test('empty, and links to missing nodes, are fine; dark mode has its own colours; selecting keeps neighbours lit', () => {
    expect(build({ nodes: [], edges: [] }, T)).toMatchObject({ flowNodes: [], flowEdges: [] });
    const d = { nodes: [n('a', first), n('b', cats[1]), n('c', 'red_flag')], edges: [e('a', 'b'), e('b', 'gone'), e('b', 'b'), e('b', 'c')] };
    const g = build(d, T);
    expect(g.flowEdges).toHaveLength(2);
    expect(node(build(d, DARK), 'c').data.style.fill).not.toBe(node(g, 'c').data.style.fill);
    const lit = applySelection(g.flowNodes, g.flowEdges, 'a').flowNodes.filter(f => !f.data.dimmed).map(f => f.id);
    expect(lit).toEqual(['a', 'b']);
  });
});

describe('Mind Map', () => {
  const d = {
    nodes: [n('t', 'central_topic', 'Pancreatitis'), n('c', 'branch', 'Causes'), n('g', 'high_yield', 'Gallstones'), n('m', 'branch', 'Management'), n('f', 'subtopic', 'IV fluids'), n('x', 'red_flag', 'ERCP for cholangitis')],
    edges: [e('t', 'c'), e('t', 'm'), e('c', 'g'), e('m', 'f'), e('m', 'x')],
  };
  test('each branch is followed by its own facts, which share its colour unless they carry a warning', () => {
    const g = buildFlowGraph(d, T);
    const read = [...g.flowNodes].sort((a, b) => a.data.order - b.data.order).map(f => f.id);
    expect(read).toEqual(['t', 'c', 'g', 'm', 'f', 'x']);
    expect(node(g, 'f').data.style.fill).toBe(node(g, 'm').data.style.fill);
    expect(node(g, 'x').data.kind).toBe('flag');
    expect(node(g, 'x').data.style.fill).not.toBe(node(g, 'm').data.style.fill);
  });
  test('the central topic is the hub and stays put while editing', () => {
    const g = buildFlowGraph(d, T);
    expect(node(g, 't').data.hub).toBeTruthy();
    expect(g.flowNodes.filter(f => !f.draggable).map(f => f.id)).toEqual(['t']);
  });
  test('one column on a phone, more where there is room for them', () => {
    const big = { nodes: [n('t', 'central_topic')], edges: [] };
    for (let b = 0; b < 6; b++) { big.nodes.push(n(`b${b}`, 'branch')); big.edges.push(e('t', `b${b}`)); for (let k = 0; k < 6; k++) { big.nodes.push(n(`b${b}k${k}`, 'subtopic')); big.edges.push(e(`b${b}`, `b${b}k${k}`)); } }
    expect(buildFlowGraph(big, T, { container: FRAMES.phone }).meta.columns).toBe(1);
    expect(buildFlowGraph(big, T, { container: FRAMES.full }).meta.columns).toBeGreaterThan(1);
  });
  test('branchKindOf reads the usual headings and stays neutral otherwise', () => {
    expect(['Causes', 'Clinical features', 'Diagnosis', 'Management', 'Complications', 'Mechanism', 'Anatomy'].map(x => branchKindOf('branch', x)))
      .toEqual(['risk', 'sign', 'test', 'treat', 'effect', 'process', 'idea']);
  });
});

describe('Clinical Flowchart', () => {
  const d = {
    nodes: [n('s', 'start', 'Suspected PE'), n('q', 'decision', 'Stable?'), n('l', 'red_flag', 'Thrombolysis'), n('w', 'decision', 'Wells above 4?'), n('dd', 'action', 'D-dimer'), n('ct', 'action', 'CT angiogram'), n('a', 'outcome', 'Anticoagulate')],
    edges: [e('s', 'q'), e('q', 'l', 'Unstable (SBP < 90)'), e('q', 'w', 'Stable'), e('w', 'dd', '4 or less'), e('w', 'ct', 'Above 4'), e('dd', 'ct', 'Raised'), e('ct', 'a', 'Clot seen')],
  };
  test('reads down one path; a merge is placed after everything that leads to it', () => {
    const g = buildClinicalFlowchartFlowGraph(d, T);
    const ys = ['s', 'q', 'w', 'dd', 'ct', 'a'].map(id => discOf(node(g, id)));
    ys.slice(1).forEach((p, i) => { expect(p.y).toBeGreaterThan(ys[i].y); expect(Math.round(p.x)).toBe(Math.round(ys[0].x)); });
  });
  test('every branch shows its condition, also when its step is placed elsewhere', () => {
    const g = buildClinicalFlowchartFlowGraph(d, T);
    expect(node(g, 'l').data.caption.pre).toBe('Unstable (SBP < 90)');
    expect(node(g, 'ct').data.caption.pre).toBe('Raised');
    expect(node(g, 'w').data.caption.links).toEqual(['Above 4 → CT angiogram']);
  });
  test('a loop back is written out, and two conditions for one step are both kept', () => {
    const g = buildClinicalFlowchartFlowGraph({ nodes: d.nodes.slice(0, 3), edges: [e('s', 'q'), e('q', 'l', 'Yes'), e('q', 'l', 'Unsure'), e('l', 'q', 'No response')] }, T);
    expect(node(g, 'l').data.caption.pre).toBe('Yes / Unsure');
    expect(node(g, 'l').data.caption.links).toEqual(['No response → Stable?']);
  });
  test('kinds: decisions are marked, actions say when they are a test or a treatment', () => {
    const g = buildClinicalFlowchartFlowGraph(d, T);
    expect(['s', 'q', 'l', 'dd', 'a'].map(id => node(g, id).data.kind)).toEqual(['start', 'ask', 'flag', 'test', 'done']);
  });
});

describe('Mechanism Diagram', () => {
  const d = {
    nodes: [n('a', 'cause', 'Alcohol'), n('b', 'cause', 'Hepatitis C'), n('f', 'mechanism', 'Fibrosis'), n('p', 'consequence', 'Portal hypertension'), n('v', 'red_flag', 'Varices'), n('as', 'manifestation', 'Ascites'), n('l', 'consequence', 'Low albumin')],
    edges: [e('a', 'f', '', 'triggers'), e('b', 'f', '', 'triggers'), e('f', 'p', '', 'leads_to'), e('f', 'l', '', 'causes'), e('p', 'v', 'rapidly', 'can_lead_to'), e('p', 'as', '', 'causes'), e('l', 'as', '', 'contributes_to')],
  };
  test('causes come first, together, and the verb is above each step', () => {
    const g = buildMechanismDiagramFlowGraph(d, T);
    const y = (id) => discOf(node(g, id)).y;
    expect(y('a')).toBeLessThan(y('b'));
    expect(y('b')).toBeLessThan(y('f'));
    expect(y('f')).toBeLessThan(y('p'));
    expect(node(g, 'f').data.caption.pre).toBe('triggers');
    expect(node(g, 'v').data.caption.pre).toBe('can lead to (rapidly)');
    expect(node(g, 'b').data.caption.links).toEqual(['Triggers “Fibrosis”']);
  });
  test('a second cause of the same finding is written out', () => {
    const g = buildMechanismDiagramFlowGraph(d, T);
    expect([...node(g, 'p').data.caption.links, ...node(g, 'l').data.caption.links]).toEqual(['Also contributes to “Ascites”']);
  });
});

test('links fall back to a plain curve when a dragged node leaves no room for their shape', () => {
  const a = { x: 0, y: 0, r: 20, port: 100 }, b = { x: -200, y: -80, r: 20 };
  for (const shape of ['down', 'join', 'side', 'drop', 'stem']) {
    const pts = linkPoints(a, b, shape, false, { x: 0, y: 40 });
    expect(pts.every(p => Number.isFinite(p.x + p.y))).toBe(true);
    expect(pts[pts.length - 1].x).toBeCloseTo(b.x + b.r + 3, 5);
  }
});
