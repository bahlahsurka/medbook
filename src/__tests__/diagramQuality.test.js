// Diagram text quality: readable labels, relationship text, repairs and
// warnings — using a real saved Mechanism Diagram (retropharyngeal abscess)
// whose labels came back as snake_case ids.
import { humanizeLabel, humanizeRelationship, isMachineLabel, conceptKey, edgeDisplayLabel } from '../services/ai/diagramLabels';
import { normalizeGraphDiagram, checkDiagramQuality } from '../services/ai/diagramQuality';
import { buildMechanismDiagramFlowGraph } from '../components/visualization/mechanismDiagramGraph';
import fixture from './fixtures/retropharyngealMechanism.json';

const { notes, diagram } = fixture;
const FAKE_THEME = new Proxy({}, { get: () => '#888' });

describe('humanizeLabel', () => {
  test.each([
    ['penetrating_trauma_to_posterior_pharynx', 'penetrating trauma to the posterior pharynx', 'Penetrating trauma to the posterior pharynx'],
    ['thrombosis_of_internal_jugular_vein', 'thrombosis of the internal jugular vein', 'Thrombosis of the internal jugular vein'],
    ['cranial_nerve_deficits', 'deficits in cranial nerves IX, X, XI, and XII', 'Deficits in cranial nerves IX, X, XI, and XII'],
    ['neck_stiffness', 'neck stiffness', 'Neck stiffness'],
    ['ecg_changes', '', 'ECG changes'],
    ['low_ph', '', 'Low pH'],
    ['cn_ix_palsy', '', 'CN IX palsy'],
  ])('%s -> %s', (label, sourceRef, expected) => {
    expect(humanizeLabel(label, { sourceRef })).toBe(expected);
  });

  test('natural labels are kept as written (only the first letter capitalised)', () => {
    expect(humanizeLabel('IV calcium gluconate')).toBe('IV calcium gluconate');
    expect(humanizeLabel('pH below 7.3')).toBe('pH below 7.3');
    expect(humanizeLabel('neck stiffness')).toBe('Neck stiffness');
    expect(isMachineLabel('Fever')).toBe(false);
    expect(isMachineLabel('neck_stiffness')).toBe(true);
  });

  test('relationship text and concept keys', () => {
    expect(humanizeRelationship('can_extend_into')).toBe('can extend into');
    expect(conceptKey('The Fever!')).toBe(conceptKey('fever'));
  });
});

describe('normalizeGraphDiagram (new generations only)', () => {
  const fixed = normalizeGraphDiagram(diagram, 'mechanism_diagram', { notes });
  const label = (id) => fixed.nodes.find(n => n.id === id).label;
  const rel = (s, t) => fixed.edges.find(e => e.source === s && e.target === t).relationship;

  test('no machine-style labels remain', () => {
    fixed.nodes.forEach(n => expect(n.label).not.toMatch(/_/));
    expect(label('thrombosis_internal_jugular')).toBe('Thrombosis of the internal jugular vein');
  });

  test('restores hedges the notes use ("can extend", "potentially resulting in")', () => {
    expect(rel('infection_retropharyngeal', 'extension_posterior_alar')).toBe('can_lead_to');
    expect(rel('spread_carotid_sheath', 'thrombosis_internal_jugular')).toBe('can_lead_to');
    expect(rel('cause_trauma', 'infection_retropharyngeal')).toBe('causes'); // not hedged in the notes
  });

  test('does not modify the input', () => {
    expect(diagram.nodes[0].label).toBe('penetrating_trauma_to_posterior_pharynx');
  });

  test('merges duplicate concepts and drops repeated links', () => {
    const d = {
      nodes: [
        { id: 'a', label: 'Fever', explanation: 'x', category: 'cause', sourceType: 'entry', sourceRef: 'fever' },
        { id: 'b', label: 'the fever', explanation: 'x', category: 'consequence', sourceType: 'entry', sourceRef: 'fever' },
        { id: 'c', label: 'Sepsis', explanation: 'x', category: 'consequence', sourceType: 'entry', sourceRef: 'sepsis' },
      ],
      edges: [
        { source: 'a', target: 'c', relationship: 'causes', label: '' },
        { source: 'b', target: 'c', relationship: 'causes', label: '' },
      ],
    };
    const out = normalizeGraphDiagram(d, 'mechanism_diagram');
    expect(out.nodes.map(n => n.id)).toEqual(['a', 'c']);
    expect(out.edges).toHaveLength(1);
  });

  test('restores a qualifier the explanation dropped, from the node quote', () => {
    const d = { nodes: [{ id: 'k', label: 'High potassium', explanation: 'Potassium is high.', category: 'cause', sourceType: 'entry', sourceRef: 'K+ above 6.5 mEq/L' }], edges: [] };
    expect(normalizeGraphDiagram(d, 'knowledge_network').nodes[0].explanation).toBe('K+ above 6.5 mEq/L.');
  });

  test('a "cause" with something before it is re-classified as a mechanism', () => {
    const d = {
      nodes: [
        { id: 'r', label: 'Root', explanation: 'x', category: 'cause', sourceType: 'entry', sourceRef: 'root' },
        { id: 'm', label: 'Not a root', explanation: 'x', category: 'cause', sourceType: 'entry', sourceRef: 'not' },
        { id: 'z', label: 'End', explanation: 'x', category: 'consequence', sourceType: 'entry', sourceRef: 'end' },
      ],
      edges: [{ source: 'r', target: 'm', relationship: 'causes', label: '' }, { source: 'm', target: 'z', relationship: 'causes', label: '' }],
    };
    expect(normalizeGraphDiagram(d, 'mechanism_diagram').nodes.find(n => n.id === 'm').category).toBe('mechanism');
  });

  test('comparison map / visual summary pass through untouched', () => {
    const cm = { subjects: [], dimensions: [], cells: [] };
    expect(normalizeGraphDiagram(cm, 'comparison_map')).toBe(cm);
  });
});

describe('checkDiagramQuality', () => {
  test('flags a node whose quote is not in the notes, and an unstated link', () => {
    const d = {
      nodes: [
        { id: 'a', label: 'Retropharyngeal abscess', explanation: 'x', category: 'cause', sourceType: 'entry', sourceRef: 'retropharyngeal abscess' },
        { id: 'b', label: 'Kawasaki disease', explanation: 'x', category: 'consequence', sourceType: 'entry', sourceRef: 'coronary aneurysm in Kawasaki disease' },
      ],
      edges: [{ source: 'a', target: 'b', relationship: 'causes', label: '' }],
    };
    const w = checkDiagramQuality(notes, d, 'mechanism_diagram');
    expect(w.some(x => /Kawasaki disease.*wasn't found/.test(x))).toBe(true);
    expect(w.some(x => /isn't stated together/.test(x))).toBe(true);
  });

  test('the real saved diagram: every quote is from the notes', () => {
    expect(checkDiagramQuality(notes, diagram, 'mechanism_diagram').filter(x => /wasn't found/.test(x))).toEqual([]);
  });

  test('only for graph types', () => {
    expect(checkDiagramQuality(notes, { cells: [] }, 'comparison_map')).toEqual([]);
  });
});

describe('rendering a saved diagram (display-only normalization)', () => {
  const { flowNodes, flowEdges } = buildMechanismDiagramFlowGraph(diagram, FAKE_THEME, { direction: 'DOWN' });
  test('shows readable labels without changing the saved data', () => {
    flowNodes.forEach(n => expect(n.data.label).not.toMatch(/_/));
    expect(diagram.nodes.find(n => n.id === 'fever').label).toBe('fever');
  });

  test('a fan-out is drawn as a bracket: straight drops, each label on its own drop', () => {
    const fan = flowEdges.filter(e => e.source === 'infection_retropharyngeal');
    expect(fan.length).toBe(6);
    fan.forEach(e => {
      expect(e.type).toBe('routed');
      expect(e.data.smooth).toBe(false);
      expect(e.data.points).toHaveLength(4);
    });
    const busY = new Set(fan.map(e => Math.round(e.data.points[1].y)));
    expect(busY.size).toBe(1); // one shared bus
    const labelXs = fan.filter(e => e.data.labelBox).map(e => Math.round(e.data.labelBox.x));
    expect(new Set(labelXs).size).toBe(labelXs.length); // no two labels stacked
  });

  test('continuing chains are grouped apart from end findings (no interleaving)', () => {
    const x = (id) => flowNodes.find(n => n.id === id).position.x;
    const chains = ['extension_posterior_alar', 'extension_superior_mediastinum'].map(x);
    const findings = ['neck_stiffness', 'bulging_pharyngeal_wall', 'fever', 'odynophagia'].map(x);
    expect(Math.max(...chains)).toBeLessThan(Math.min(...findings));
  });
});

describe('findHiddenDetails — facts listed inside an explanation instead of shown as nodes', () => {
  const { findHiddenDetails } = require('../services/ai/diagramQuality');
  // The diagram a student actually got (nicotine poisoning in children).
  const real = { nodes: [
    { id: 'c', label: 'Nicotine poisoning in children', explanation: 'Nicotine poisoning in children.' },
    { id: 'p', label: 'Presentation', explanation: 'Biphasic presentation.' },
    { id: 'cv', label: 'Cardiovascular collapse and death', explanation: 'Severe ingestions can lead to cardiovascular collapse and death.' },
    { id: 'e', label: 'Early phase (<1 hr) – stimulatory', explanation: 'Agitation, nausea/vomiting, hypertension, tachycardia, myoclonus, seizures from sympathetic stimulation.' },
    { id: 'l', label: 'Late phase (~1-4 hr) – inhibitory', explanation: 'Late phase (~1-4 hr) is the inhibitory phase. Larger concentrations of nicotine overwhelm the nicotinic receptors, resulting in functional inhibition that can manifest as delayed parasympathetic effects (eg, bradycardia, hypotension, coma) and neuromuscular blockade (eg, muscle paralysis, weakness).' },
    { id: 's', label: 'Supportive treatment', explanation: 'Intravenous fluids, airway management, benzodiazepines for seizures, atropine for bradycardia and muscarinic symptoms.' },
  ] };

  test('flags each node hiding a list, with the hidden items', () => {
    const found = findHiddenDetails(real);
    expect(found.map(f => f.id)).toEqual(['e', 'l', 's']);
    expect(found[0].items).toEqual(['Agitation', 'nausea/vomiting', 'hypertension', 'tachycardia', 'myoclonus', 'seizures from sympathetic stimulation']);
    expect(found[1].items).toEqual(['bradycardia', 'hypotension', 'coma']);
  });

  test('passes once every item is its own node', () => {
    const items = ['Agitation', 'Nausea and vomiting', 'Hypertension', 'Tachycardia', 'Myoclonus', 'Seizures', 'Bradycardia',
      'Hypotension', 'Coma', 'Intravenous fluids', 'Airway management', 'Benzodiazepines for seizures', 'Atropine for bradycardia'];
    expect(findHiddenDetails({ nodes: [...real.nodes, ...items.map((label, i) => ({ id: `x${i}`, label, explanation: '' }))] })).toEqual([]);
  });

  test('ordinary sentences, doses and timings are not lists', () => {
    const prose = ['Compensatory neurohormonal activation keeps blood pressure up short-term, but it also drives remodeling.',
      'Started at 12 weeks\' gestation and continued until delivery.', 'Stabilizes cardiac membrane within minutes; does not lower serum K+.',
      'Given IV, 1 g, over 10 minutes.', 'Most common in children under 5, especially toddlers.', 'Can progress to ARDS.'];
    expect(findHiddenDetails({ nodes: prose.map((explanation, i) => ({ id: `p${i}`, label: `Node ${i}`, explanation })) })).toEqual([]);
  });

  test('saved diagrams that hide facts get a warning to regenerate', () => {
    const w = checkDiagramQuality('notes', { ...real, edges: [] }, 'mind_map');
    expect(w[0]).toMatch(/lists \d facts inside its explanation instead of showing them as branches\. Regenerate to show them\./);
  });
});

describe('edgeDisplayLabel — one label per edge', () => {
  test('a label restating the relationship replaces it instead of doubling up', () => {
    expect(edgeDisplayLabel({ relationship: 'suggests', label: 'suggests need for imaging' })).toBe('suggests need for imaging');
    expect(edgeDisplayLabel({ relationship: 'helps_assess', label: 'assesses risk factors for PE' })).toBe('assesses risk factors for PE');
  });
  test('a qualifier is kept, in parentheses — never joined with " · "', () => {
    expect(edgeDisplayLabel({ relationship: 'transmits_infection_to', label: 'rapidly' })).toBe('transmits infection to (rapidly)');
    expect(edgeDisplayLabel({ relationship: 'may_indicate', label: 'possible PE cause' })).toBe('may indicate (possible PE cause)');
  });
  test('a restating label that drops the relationship\'s hedge does not replace it', () => {
    expect(edgeDisplayLabel({ relationship: 'can_cause', label: 'causes arrhythmia' })).toBe('can cause (causes arrhythmia)');
  });
  test('only one of the two set → that one', () => {
    expect(edgeDisplayLabel({ relationship: 'preferred to confirm', label: '' })).toBe('preferred to confirm');
    expect(edgeDisplayLabel({ relationship: '', label: 'rapidly' })).toBe('rapidly');
  });
});

describe('Knowledge Network quality warnings', () => {
  test('no hidden-details warning (a KN groups long lists on purpose) and no notes check for the root\'s title quote', () => {
    const notes = 'Risk factors include immobility, obesity, recent surgery, malignancy and pregnancy.';
    const d = { nodes: [
      { id: 'r', label: 'Suspected PE', category: 'root', sourceType: 'entry', sourceRef: 'Wells criteria in suspected PE', explanation: '' },
      { id: 'rf', label: 'Risk factors', category: 'concept', sourceType: 'entry', sourceRef: 'Risk factors include immobility', explanation: 'Immobility, obesity, recent surgery, malignancy and pregnancy.' },
    ], edges: [{ source: 'rf', target: 'r', relationship: 'risk factors for', label: '', evidence: 'Risk factors include immobility, obesity' }] };
    expect(checkDiagramQuality(notes, d, 'knowledge_network')).toEqual([]);
  });
  test('warns when an edge\'s evidence quote is no longer in the (edited) notes', () => {
    const d = { nodes: [
      { id: 'a', label: 'A thing', category: 'concept', sourceType: 'entry', sourceRef: 'a thing', explanation: '' },
      { id: 'b', label: 'B thing', category: 'concept', sourceType: 'entry', sourceRef: 'b thing', explanation: '' },
    ], edges: [{ source: 'a', target: 'b', relationship: 'causes', label: '', evidence: 'a thing causes b thing directly' }] };
    expect(checkDiagramQuality('A thing and B thing are unrelated here.', d, 'knowledge_network').join(' ')).toMatch(/no longer in your notes/);
  });
});
