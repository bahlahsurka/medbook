// Structural validation for Knowledge Network output — same shape family
// as Mind Map (visualizationValidator.test.js), with at most one root and
// unconnected nodes allowed (a concept the notes don't relate to anything
// is shown alone rather than joined by an invented link).
import { validateKnowledgeNetwork } from '../services/ai/KnowledgeNetworkValidator';
import { VisualizationValidationError } from '../services/ai/VisualizationValidator';

function validDiagram(overrides = {}) {
  return {
    topic: 'Hyperkalemia management',
    nodes: [
      { id: 'hyperkalemia', label: 'Hyperkalemia', explanation: 'Elevated serum potassium.', category: 'concept', sourceType: 'entry', sourceRef: 'Hyperkalemia is defined as K+ > 5.5' },
      { id: 'calcium_gluconate', label: 'IV calcium gluconate', explanation: 'Stabilizes the cardiac membrane.', category: 'high_yield', sourceType: 'entry', sourceRef: 'Give IV calcium gluconate first to stabilize the membrane' },
      { id: 'arrhythmia', label: 'Cardiac arrhythmia', explanation: 'Can occur with severe hyperkalemia.', category: 'red_flag', sourceType: 'entry', sourceRef: 'Severe hyperkalemia can cause arrhythmia' },
    ],
    edges: [
      { source: 'hyperkalemia', target: 'calcium_gluconate', relationship: 'treated_by', label: '' },
      { source: 'hyperkalemia', target: 'arrhythmia', relationship: 'can_cause', label: '' },
      { source: 'calcium_gluconate', target: 'arrhythmia', relationship: 'prevents', label: 'if given promptly' },
    ],
    ...overrides,
  };
}
const raw = (d) => JSON.stringify(d);

describe('validateKnowledgeNetwork — happy path', () => {
  test('accepts a well-formed network and normalizes it', () => {
    const out = validateKnowledgeNetwork(raw(validDiagram()));
    expect(out.topic).toBe('Hyperkalemia management');
    expect(out.nodes).toHaveLength(3);
    expect(out.edges).toHaveLength(3);
  });

  test('accepts cross-links between two non-"first" nodes (a real network, not a tree)', () => {
    const out = validateKnowledgeNetwork(raw(validDiagram()));
    expect(out.edges.some(e => e.source === 'calcium_gluconate' && e.target === 'arrhythmia')).toBe(true);
  });
});

describe('validateKnowledgeNetwork — structural rejections', () => {
  test('rejects malformed JSON', () => {
    expect(() => validateKnowledgeNetwork('{not json')).toThrow(VisualizationValidationError);
  });

  test('rejects an empty network (no nodes)', () => {
    expect(() => validateKnowledgeNetwork(raw(validDiagram({ nodes: [], edges: [] })))).toThrow(/no nodes/i);
  });

  test('accepts an unconnected node — never forces an invented link', () => {
    const d = validDiagram();
    d.nodes.push({ id: 'isolated', label: 'Unrelated fact', explanation: 'x', category: 'concept', sourceType: 'entry', sourceRef: 'y' });
    expect(validateKnowledgeNetwork(raw(d)).nodes).toHaveLength(4);
  });

  test('accepts one root, rejects two', () => {
    const d = validDiagram();
    d.nodes[0].category = 'root';
    expect(() => validateKnowledgeNetwork(raw(d))).not.toThrow();
    d.nodes[1].category = 'root';
    expect(() => validateKnowledgeNetwork(raw(d))).toThrow(/more than one root/i);
  });

  test('rejects a node with an unrecognized category', () => {
    const d = validDiagram();
    d.nodes[0].category = 'central_topic'; // a Mind-Map-only category, not valid here
    expect(() => validateKnowledgeNetwork(raw(d))).toThrow(/category/i);
  });

  test('does NOT require exactly one "central" node — a flat set of concepts is valid', () => {
    const d = validDiagram();
    d.nodes = d.nodes.map(n => ({ ...n, category: 'concept' }));
    expect(() => validateKnowledgeNetwork(raw(d))).not.toThrow();
  });

  test('rejects an ai_context node when extra context was not requested', () => {
    const d = validDiagram();
    d.nodes.push({ id: 'ctx', label: 'Dosing reference', explanation: 'x', category: 'concept', sourceType: 'ai_context', sourceRef: 'external' });
    d.edges.push({ source: 'hyperkalemia', target: 'ctx', relationship: 'related_to', label: '' });
    expect(() => validateKnowledgeNetwork(raw(d), { allowAiContext: false })).toThrow(/additional context was requested/i);
  });

  test('Phase 4: accepts a user_added node regardless of allowAiContext (shared validateCommonNodes helper)', () => {
    const d = validDiagram();
    d.nodes.push({ id: 'mine', label: 'My note', explanation: 'x', category: 'concept', sourceType: 'user_added', sourceRef: 'Added by you during editing' });
    d.edges.push({ source: 'hyperkalemia', target: 'mine', relationship: 'related_to', label: '' });
    expect(() => validateKnowledgeNetwork(raw(d), { allowAiContext: false })).not.toThrow();
  });
});

describe('validateKnowledgeNetwork — single-label edges with evidence', () => {
  test('keeps evidence and direction, and fills the missing legacy label', () => {
    const d = validDiagram();
    d.edges = [{ source: 'hyperkalemia', target: 'arrhythmia', relationship: 'can cause', evidence: ' Severe hyperkalemia can cause arrhythmia ', directed: true }];
    const out = validateKnowledgeNetwork(raw(d));
    expect(out.edges[0]).toMatchObject({ relationship: 'can cause', label: '', evidence: 'Severe hyperkalemia can cause arrhythmia', directed: true });
  });

  test('rejects a non-boolean direction flag or non-string evidence', () => {
    const d = validDiagram();
    d.edges[0].directed = 'yes';
    expect(() => validateKnowledgeNetwork(raw(d))).toThrow(/direction/i);
    const e = validDiagram();
    e.edges[0].evidence = 42;
    expect(() => validateKnowledgeNetwork(raw(e))).toThrow(/evidence/i);
  });

  test('still accepts a network saved before evidence existed (re-validated when edited)', () => {
    const out = validateKnowledgeNetwork(raw(validDiagram()));
    expect(out.edges[0].evidence).toBeUndefined();
    expect(out.edges[2].label).toBe('if given promptly');
  });
});
