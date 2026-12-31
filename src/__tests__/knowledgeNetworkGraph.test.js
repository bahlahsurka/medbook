import { linkPoints, taperPath } from '../components/visualization/networkGeometry';
import { kindOf } from '../components/visualization/networkTheme';
import { connectionsOf, applySelection } from '../components/visualization/diagramSelection';
import { buildKnowledgeNetworkFlowGraph } from '../components/visualization/knowledgeNetworkGraph';

const FAKE_THEME = {
  accent: '#2563eb',
  surface: '#fff', text2: '#333', border: '#ddd', borderStrong: '#999',
  text: '#111', danger: '#dc2626', warn: '#d97706', text3: '#666', text4: '#999',
};

const DIAGRAM = {
  topic: 'Test network',
  nodes: [
    { id: 'a', label: 'Concept A', explanation: 'x', category: 'concept', sourceType: 'entry', sourceRef: 'y' },
    { id: 'b', label: 'Concept B', explanation: 'x', category: 'red_flag', sourceType: 'entry', sourceRef: 'y' },
    { id: 'c', label: 'Concept C', explanation: 'x', category: 'high_yield', sourceType: 'entry', sourceRef: 'y' },
  ],
  edges: [
    { source: 'a', target: 'b', relationship: 'causes', label: '', provenance: 'entry' },
    { source: 'b', target: 'c', relationship: 'treated_by', label: '', provenance: 'entry' },
    { source: 'a', target: 'c', relationship: 'associated_with', label: '', provenance: 'entry' },
  ],
};

describe('buildKnowledgeNetworkFlowGraph', () => {
  test('resolves to a flow graph with every node and edge represented', async () => {
    const { flowNodes, flowEdges } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    expect(flowNodes).toHaveLength(3);
    expect(flowEdges).toHaveLength(3);
    expect(flowNodes.every(n => n.type === 'networkNode')).toBe(true);
  });

  test('a red_flag node is marked apart from a plain concept node', async () => {
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    const byId = Object.fromEntries(flowNodes.map(n => [n.id, n]));
    expect(byId.b.data.kind).toBe('flag');
    expect(byId.a.data.kind).toBe('idea');
    expect(byId.b.data.style.rule).not.toBe(byId.a.data.style.rule);
  });

  test('cross-link edges not touching a "first" node still resolve correctly (a real network, not a tree)', async () => {
    const { flowEdges } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    expect(flowEdges.some(e => e.source === 'a' && e.target === 'c')).toBe(true);
  });

  test('Phase 4: a node carrying a `position` field overrides the computed placement for that node only', async () => {
    const withOverride = { ...DIAGRAM, nodes: DIAGRAM.nodes.map(n => (n.id === 'b' ? { ...n, position: { x: 555, y: 42 } } : n)) };
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(withOverride, FAKE_THEME);
    expect(flowNodes.find(n => n.id === 'b').position).toEqual({ x: 555, y: 42 });
  });
});

describe('buildKnowledgeNetworkFlowGraph — hub and one reading column', () => {
  const ROOTED = {
    topic: 'Suspected PE',
    nodes: [
      { id: 'ctpa', label: 'CT pulmonary angiography', explanation: '', category: 'high_yield', sourceType: 'entry', sourceRef: 'y' },
      { id: 'root', label: 'Suspected PE workup', explanation: '', category: 'root', sourceType: 'entry', sourceRef: 'y' },
      { id: 'ecg', label: 'ECG findings', explanation: '', category: 'concept', sourceType: 'entry', sourceRef: 'y' },
      { id: 'lonely', label: 'Unconnected concept', explanation: '', category: 'concept', sourceType: 'entry', sourceRef: 'y' },
    ],
    edges: [
      { source: 'ctpa', target: 'root', relationship: 'preferred to confirm', label: '', evidence: 'q', directed: true },
      { source: 'root', target: 'ecg', relationship: 'often shows', label: '', evidence: 'q', directed: true },
      { source: 'root', target: 'ctpa', relationship: 'confirmed by', label: '', evidence: 'q', directed: true }, // reverse duplicate
      { source: 'root', target: 'ecg', relationship: 'suggests', label: 'suggests need for imaging' },             // duplicate
    ],
  };

  const FRAME = { width: 1200, height: 700, insets: { top: 40, right: 22, bottom: 22, left: 22 } };
  const PHONE = { width: 390, height: 780, insets: { top: 40, right: 12, bottom: 12, left: 12 } };
  const net = (n, links, cat = () => 'concept') => ({
    topic: 't',
    nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: i ? `Fact number ${i} with a longer heading` : 'Main topic', explanation: i % 2 ? 'The detail that completes the fact, long enough to wrap on a phone.' : '', category: i ? cat(i) : 'root', sourceType: 'entry', sourceRef: 'y' })),
    edges: links.map(([a, b]) => ({ source: `n${a}`, target: `n${b}`, relationship: 'often shows', label: '' })),
  });
  const discOf = (n) => ({ x: n.position.x + n.data.disc.x, y: n.position.y + n.data.disc.y, r: n.data.disc.r });

  test('one edge per pair of nodes: duplicates and both-ways edges are drawn once', async () => {
    const { flowEdges } = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    expect(flowEdges).toHaveLength(2);
  });

  test('every link leaves the main topic, whichever way it was stated', async () => {
    const { flowEdges, meta } = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    expect(flowEdges.map(e => e.source)).toEqual(['root', 'root']);
    expect(meta.rootId).toBe('root');
  });

  test('only a real root becomes the hub (no degree-based hub)', async () => {
    const rooted = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    expect(rooted.flowNodes.filter(n => n.data.hub).map(n => n.id)).toEqual(['root']);
    const legacy = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    expect(legacy.flowNodes.every(n => !n.data.hub)).toBe(true);
    expect(new Set(legacy.flowNodes.map(n => n.position.y)).size).toBe(3);
  });

  test.each([['laptop', FRAME], ['phone', PHONE]])('nothing overlaps on a %s, and a fact sits right after the one it hangs off', async (_, container) => {
    const d = net(24, [...Array.from({ length: 23 }, (_x, i) => [i < 6 ? 0 : 1 + (i % 6), i + 1]), [2, 9], [5, 12]]);
    const { flowNodes, flowEdges } = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME, { container });
    const box = flowNodes.map(n => ({ x0: n.position.x, y0: n.position.y, x1: n.position.x + n.data.width, y1: n.position.y + n.data.height }));
    box.forEach((a, i) => box.forEach((b, j) => { if (j > i) expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false); }));
    // No link runs through any fact's text.
    const texts = flowNodes.filter(n => n.data.caption).map(n => ({ x0: n.position.x + n.data.caption.x, y0: n.position.y, x1: n.position.x + n.data.width, y1: n.position.y + n.data.height }));
    flowEdges.filter(e => e.data.shape !== 'arc').forEach(e => e.data.points.forEach(p => texts.forEach(q => expect(p.x > q.x0 && p.x < q.x1 && p.y > q.y0 && p.y < q.y1).toBe(false))));
    const at = Object.fromEntries(flowNodes.map(n => [n.id, discOf(n)]));
    flowEdges.filter(e => e.data.shape === 'stem' && e.source !== 'n0').forEach(e => { expect(at[e.target].y).toBeGreaterThan(at[e.source].y); expect(at[e.target].x).toBeGreaterThan(at[e.source].x); });
  });

  test('the hub stands beside the column with room, and on top of it on a phone, where text stays inside the screen', async () => {
    const d = net(8, [1, 2, 3, 4, 5, 6, 7].map(i => [0, i]));
    const wide = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME, { container: FRAME });
    const facts = wide.flowNodes.slice(1);
    expect(wide.meta.layout).toBe('fan');
    expect(facts.every(n => n.position.x > wide.flowNodes[0].position.x + wide.flowNodes[0].data.width)).toBe(true);
    const phone = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME, { container: PHONE });
    expect(phone.meta.layout).toBe('stem');
    expect(phone.flowNodes.slice(1).every(n => n.position.y > phone.flowNodes[0].data.height && (n.position.x + n.data.width) * 0.96 <= 366)).toBe(true);
  });

  test('facts of one kind sit together, in the order the kinds first appear', async () => {
    const d = net(6, [1, 2, 3, 4, 5].map(i => [0, i]), i => (i % 2 ? 'concept' : 'red_flag'));
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME, { container: FRAME });
    expect(flowNodes.slice(1).sort((a, b) => a.position.y - b.position.y).map(n => n.id)).toEqual(['n1', 'n3', 'n5', 'n2', 'n4']);
  });

  test('tapping a fact lists its links as sentences and lights them, including the ones not drawn', async () => {
    const d = net(4, [[0, 1], [0, 2], [0, 3], [1, 3]]);
    const { flowNodes, flowEdges } = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME, { container: FRAME });
    expect(flowEdges.filter(e => e.data.shape === 'arc')).toHaveLength(1);
    const lit = applySelection(flowNodes, flowEdges, 'n3').flowEdges.filter(e => e.data.active);
    expect(lit.map(e => e.source).sort()).toEqual(['n0', 'n1']);
    expect(lit.every(e => e.zIndex === 1 && e.data.w0 > 0 && e.data.shape)).toBe(true);
    expect(applySelection(flowNodes, lit, null).flowEdges.some(e => e.data.active)).toBe(false);
    expect(connectionsOf(d, 'n3').inc).toHaveLength(2);
  });

  test('a link drawn between discs in any position, even on top of each other, is a valid shape', () => {
    const spots = [[300, 0], [-300, 40], [0, 200], [0, -200], [10, 5], [0, 0], [60, 400]];
    for (const shape of ['fan', 'stem', 'arc']) for (const [x, y] of spots) for (const hub of [true, false]) {
      expect(taperPath(linkPoints({ x: 0, y: 0, r: hub ? 100 : 22 }, { x, y, r: 22 }, shape, hub), 9, 2)).not.toMatch(/NaN|Infinity/);
    }
  });
});

describe('kindOf — says what a fact is about only when its heading does', () => {
  test.each([
    ['red_flag', 'X-ray first', 'flag'], ['high_yield', 'IV antibiotics', 'star'],
    ['concept', 'X-ray looks for osteomyelitis', 'test'], ['concept', 'MRI if x-rays are not diagnostic', 'test'],
    ['concept', 'Infected or dead bone needs debridement', 'treat'], ['concept', 'Start heparin before imaging', 'treat'],
    ['concept', 'Avoid beta blocker therapy in asthma', 'idea'], ['concept', 'Metoprolol is contraindicated', 'idea'],
    ['concept', 'Risk factors for foot infection', 'risk'], ['concept', 'Pleuritic chest pain', 'idea'], ['concept', '', 'idea'],
  ])('%s "%s" is %s', (category, label, kind) => { expect(kindOf(category, label)).toBe(kind); });
});

describe('buildKnowledgeNetworkFlowGraph — the fact is on the page', () => {
  const one = async (label, explanation, extra = {}) => {
    const n = { id: 'a', label, explanation, category: 'concept', sourceType: 'entry', sourceRef: 'q', ...extra };
    return (await buildKnowledgeNetworkFlowGraph({ topic: 't', nodes: [n], edges: [] }, FAKE_THEME)).flowNodes[0].data;
  };
  test('shows the explanation, makes room for it, and needs no detail card', async () => {
    const plain = await one('Risk factors for foot infection', '');
    const full = await one('Risk factors for foot infection', 'Immune compromise, decreased sensation, decreased motor function.');
    expect(full.fact).toMatch(/^Immune compromise/);
    expect(full.caption.w).toBeGreaterThan(plain.caption.w);
    expect(full.complete).toBe(true);
  });
  test('a fact that only repeats the label, or a root that only quotes the title, is not shown twice', async () => {
    expect((await one('Deep foot ulcer', 'Deep foot ulcer.')).fact).toBe('');
    expect((await one('Foot ulcer', 'Next step in a diabetic foot ulcer.', { category: 'root', sourceRef: 'Next step in a diabetic foot ulcer' })).fact).toBe('');
  });
  test('a very long fact is cut with "…" and still opens its card', async () => {
    const d = await one('Osteomyelitis', 'bone infection spreading '.repeat(12));
    expect(d.fact.endsWith('…')).toBe(true);
    expect(d.complete).toBe(false);
  });
});
