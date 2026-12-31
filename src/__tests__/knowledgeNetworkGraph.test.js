import { buildKnowledgeNetworkFlowGraph } from '../components/visualization/knowledgeNetworkGraph';

const FAKE_THEME = {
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
    expect(flowNodes.every(n => n.type === 'graphNode')).toBe(true);
  });

  test('a red_flag node gets a distinct icon from a plain concept node', async () => {
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    const byId = Object.fromEntries(flowNodes.map(n => [n.id, n]));
    expect(byId.b.data.icon).toBe('flag');
    expect(byId.a.data.icon).toBeUndefined();
  });

  test('cross-link edges not touching a "first" node still resolve correctly (a real network, not a tree)', async () => {
    const { flowEdges } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    expect(flowEdges.some(e => e.source === 'a' && e.target === 'c')).toBe(true);
  });

  test('Phase 4: a node carrying a `position` field overrides ELK\'s own computed placement for that node only', async () => {
    const withOverride = { ...DIAGRAM, nodes: DIAGRAM.nodes.map(n => (n.id === 'b' ? { ...n, position: { x: 555, y: 42 } } : n)) };
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(withOverride, FAKE_THEME);
    expect(flowNodes.find(n => n.id === 'b').position).toEqual({ x: 555, y: 42 });
  });
});

describe('buildKnowledgeNetworkFlowGraph — layered layout, one label per edge', () => {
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

  test('never joins two labels with " · " (the "suggests · suggests need for imaging" bug)', async () => {
    const legacy = { ...DIAGRAM, edges: [{ source: 'a', target: 'b', relationship: 'suggests', label: 'suggests need for imaging' }] };
    const { flowEdges } = await buildKnowledgeNetworkFlowGraph(legacy, FAKE_THEME);
    expect(flowEdges[0].label).toBe('suggests need for imaging');
  });

  test('one edge per pair of nodes: duplicates and both-ways edges are drawn once', async () => {
    const { flowEdges } = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    expect(flowEdges).toHaveLength(2);
    expect(flowEdges.map(e => e.label).sort()).toEqual(['often shows', 'preferred to confirm']);
  });

  test('the root sits on top; an edge into it is laid out downward with its arrow at the start', async () => {
    const { flowNodes, flowEdges, meta } = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    const y = Object.fromEntries(flowNodes.map(n => [n.id, n.position.y]));
    expect(y.root).toBeLessThan(y.ctpa);
    expect(y.root).toBeLessThan(y.ecg);
    const intoRoot = flowEdges.find(e => e.label === 'preferred to confirm');
    expect(intoRoot).toMatchObject({ source: 'root', target: 'ctpa' });
    expect(intoRoot.markerStart).toBeTruthy();
    expect(intoRoot.markerEnd).toBeUndefined();
    expect(meta.rootId).toBe('root');
  });

  test('routed edges carry ELK\'s route and label box; nothing overlaps', async () => {
    const { flowNodes, flowEdges } = await buildKnowledgeNetworkFlowGraph(ROOTED, FAKE_THEME);
    expect(flowEdges.every(e => e.type === 'routed' && e.data.points.length >= 2 && e.data.labelBox)).toBe(true);
    const rects = [...flowNodes.map(n => ({ x: n.position.x, y: n.position.y, w: n.data.width, h: n.data.height })),
      ...flowEdges.map(e => ({ x: e.data.labelBox.x, y: e.data.labelBox.y, w: e.data.labelBox.width, h: e.data.labelBox.height }))];
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    rects.forEach((a, i) => rects.forEach((b, j) => { if (j > i) expect(hit(a, b)).toBe(false); }));
  });

  test('an undirected edge has no arrow; root styling only for the root category', async () => {
    const d = { ...ROOTED, edges: [{ ...ROOTED.edges[1], directed: false }] };
    const { flowEdges, flowNodes } = await buildKnowledgeNetworkFlowGraph(d, FAKE_THEME);
    expect(flowEdges[0].markerEnd).toBeUndefined();
    expect(flowEdges[0].markerStart).toBeUndefined();
    expect(flowNodes.find(n => n.id === 'root').data.variant).toBe('primary');
    expect(flowNodes.find(n => n.id === 'ecg').data.variant).toBe('standard');
  });

  test('no degree-based "hub": a legacy network without a root gets no root styling', async () => {
    const { flowNodes } = await buildKnowledgeNetworkFlowGraph(DIAGRAM, FAKE_THEME);
    expect(flowNodes.every(n => n.data.variant === 'standard')).toBe(true);
  });

  test('with a narrow container, left-to-right is chosen when top-down is too wide to read at full size', async () => {
    const star = {
      topic: 't',
      nodes: [{ id: 'r', label: 'Root topic', explanation: '', category: 'root', sourceType: 'entry', sourceRef: 'y' },
        ...[1, 2, 3, 4, 5, 6, 7].map(i => ({ id: `c${i}`, label: `Concept number ${i}`, explanation: '', category: 'concept', sourceType: 'entry', sourceRef: 'y' }))],
      edges: [1, 2, 3, 4, 5, 6, 7].map(i => ({ source: 'r', target: `c${i}`, relationship: 'relates to', label: '' })),
    };
    const container = { width: 700, height: 600, insets: { top: 60, right: 22, bottom: 22, left: 22 } };
    const { meta } = await buildKnowledgeNetworkFlowGraph(star, FAKE_THEME, { container });
    expect(meta.direction).toBe('RIGHT');
    const wide = await buildKnowledgeNetworkFlowGraph(star, FAKE_THEME, { container: { ...container, width: 2400 } });
    expect(wide.meta.direction).toBe('DOWN');
  });
});

describe('buildKnowledgeNetworkFlowGraph — the fact is on the box', () => {
  const one = async (label, explanation, extra = {}) => {
    const n = { id: 'a', label, explanation, category: 'concept', sourceType: 'entry', sourceRef: 'q', ...extra };
    return (await buildKnowledgeNetworkFlowGraph({ topic: 't', nodes: [n], edges: [] }, FAKE_THEME)).flowNodes[0].data;
  };
  test('shows the explanation, makes room for it, and needs no detail card', async () => {
    const plain = await one('Risk factors for foot infection', '');
    const full = await one('Risk factors for foot infection', 'Immune compromise, decreased sensation, decreased motor function.');
    expect(full.fact).toMatch(/^Immune compromise/);
    expect(full.height).toBeGreaterThan(plain.height + 15);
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
