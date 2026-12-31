// Generation-time Knowledge Network checks (api/visualize.mjs): root checked
// against the entry title, edges dropped unless their quote is in the notes
// and mentions what they link, one edge per pair, edge cap. Uses the real
// PE entry text the original bug report came from.
import { refineKnowledgeNetwork, findVagueNodes, quoteInNotes, quoteContext } from '../services/ai/knowledgeNetworkQuality';

const TITLE = "Well's Criteria for Next Best Step in Suspected PE";
const NOTES = 'Patients classically present with acute chest pain, shortness of breath, and hypoxemia. Some patients may also experience unexplained syncope. ' +
  'The clinician must maintain a high index of suspicion, and the **use of clinical decision aids (eg, Wells criteria) is recommended**. ' +
  'ECG often shows a normal sinus rhythm or sinus tachycardia. Arterial blood gas analysis typically shows acute respiratory alkalosis, hypoxemia, ' +
  'and an increased A-a gradient as a result of ventilation-perfusion mismatch. CT pulmonary angiography is the preferred method to confirm diagnosis.';

const node = (id, label, category = 'concept', sourceRef = label) => ({ id, label, category, sourceType: 'entry', sourceRef, explanation: '' });
const edge = (source, target, relationship, evidence, directed = true) => ({ source, target, relationship, label: '', evidence, directed });

function network(edges, nodes) {
  return {
    topic: 'Suspected PE',
    nodes: nodes || [
      node('root', 'Suspected pulmonary embolism workup', 'root', TITLE),
      node('ecg', 'ECG findings', 'concept', 'ECG often shows a normal sinus rhythm or sinus tachycardia'),
      node('abg', 'ABG findings', 'concept', 'Arterial blood gas analysis typically shows acute respiratory alkalosis'),
      node('aa', 'Increased A-a gradient'),
      node('vq', 'Ventilation-perfusion mismatch'),
      node('ctpa', 'CT pulmonary angiography', 'high_yield', 'CT pulmonary angiography is the preferred method to confirm diagnosis'),
      node('syncope', 'Unexplained syncope'),
    ],
    edges,
  };
}
const refine = (d) => refineKnowledgeNetwork(d, { notes: NOTES, title: TITLE });

describe('quoteInNotes', () => {
  test('matches verbatim text ignoring case, punctuation and **bold** markup', () => {
    expect(quoteInNotes('use of clinical decision aids (eg, Wells criteria) is recommended', NOTES)).toBe(true);
    expect(quoteInNotes('CT PULMONARY ANGIOGRAPHY is the preferred method', NOTES)).toBe(true);
  });
  test('rejects paraphrase, invented text and too-short quotes', () => {
    expect(quoteInNotes('ECG findings suggest the need for imaging', NOTES)).toBe(false);
    expect(quoteInNotes('CTPA is preferred to confirm PE', NOTES)).toBe(false);
    expect(quoteInNotes('ECG', NOTES)).toBe(false);
  });
  test('an elided quote needs each part, in order', () => {
    expect(quoteInNotes('Arterial blood gas analysis … increased A-a gradient', NOTES)).toBe(true);
    expect(quoteInNotes('increased A-a gradient … Arterial blood gas analysis', NOTES)).toBe(false);
  });
  test('quoteContext adds the sentence the quote comes from', () => {
    expect(quoteContext('as a result of ventilation-perfusion mismatch', NOTES)).toMatch(/arterial blood gas/i);
  });
});

describe('refineKnowledgeNetwork — evidence', () => {
  test('keeps edges whose quote is in the notes and mentions both concepts', () => {
    const { diagram, stats } = refine(network([
      edge('aa', 'vq', 'result of', 'an increased A-a gradient as a result of ventilation-perfusion mismatch'),
      edge('ctpa', 'root', 'preferred to confirm', 'CT pulmonary angiography is the preferred method to confirm diagnosis'),
    ]));
    expect(diagram.edges).toHaveLength(2);
    expect(stats).toMatchObject({ noEvidence: 0, unsupported: 0 });
  });

  test('drops the screenshot\'s fabricated links: quote not in the notes, or never mentioning CTPA', () => {
    const { diagram, stats } = refine(network([
      edge('ecg', 'ctpa', 'suggests need for imaging', 'ECG findings suggest the need for imaging'),
      edge('abg', 'ctpa', 'suggests', 'Arterial blood gas analysis typically shows acute respiratory alkalosis'),
      edge('syncope', 'ctpa', 'may indicate', 'Some patients may also experience unexplained syncope'),
    ]));
    expect(diagram.edges).toHaveLength(0);
    expect(stats).toMatchObject({ noEvidence: 1, unsupported: 2 });
    // The concepts stay, unconnected, rather than being joined by a guess.
    expect(diagram.nodes.map(n => n.id)).toContain('syncope');
  });

  test('an abbreviation counts as naming its concept (ABG = arterial blood gas)', () => {
    const { diagram } = refine(network([
      edge('abg', 'aa', 'shows increased', 'Arterial blood gas analysis typically shows acute respiratory alkalosis, hypoxemia, and an increased A-a gradient'),
    ]));
    expect(diagram.edges).toHaveLength(1);
  });

  test('a short quote counts the concept named earlier in its own sentence', () => {
    const { diagram } = refine(network([edge('abg', 'vq', 'result of', 'as a result of ventilation-perfusion mismatch')]));
    expect(diagram.edges).toHaveLength(1);
  });
});

describe('refineKnowledgeNetwork — one edge per pair, size cap, labels', () => {
  test('merges duplicates and both-ways edges, keeping the first', () => {
    const q = 'CT pulmonary angiography is the preferred method to confirm diagnosis';
    const { diagram, stats } = refine(network([edge('ctpa', 'root', 'preferred to confirm', q), edge('root', 'ctpa', 'confirmed by', q), edge('ctpa', 'root', 'confirms', q)]));
    expect(diagram.edges).toEqual([expect.objectContaining({ source: 'ctpa', target: 'root', relationship: 'preferred to confirm' })]);
    expect(stats.duplicate).toBe(2);
  });

  test('stores one plain-words label (no underscores) and the direction flag', () => {
    const { diagram } = refine(network([edge('aa', 'vq', 'result_of', 'an increased A-a gradient as a result of ventilation-perfusion mismatch', false)]));
    expect(diagram.edges[0]).toMatchObject({ relationship: 'result of', label: '', directed: false });
  });

  test('caps edges at ~1.5x nodes, keeping first the ones that connect a not-yet-connected concept', () => {
    const notes = 'In greek letter study, alpha beta gamma delta and epsilon all interact with one another here.';
    const ids = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
    const nodes = [node('root', 'Greek letter study', 'root', 'Greek letter study'), ...ids.map(i => node(i, i[0].toUpperCase() + i.slice(1)))];
    const q = 'alpha beta gamma delta and epsilon all interact with one another';
    const edges = [];
    ids.forEach((a, i) => ids.slice(i + 1).forEach(b => edges.push(edge(a, b, 'interacts with', q))));
    edges.push(edge('root', 'epsilon', 'studies', q)); // last, but the only edge reaching the root
    const { diagram, stats } = refineKnowledgeNetwork({ topic: 't', nodes, edges }, { notes, title: 'Greek letter study' });
    expect(diagram.edges).toHaveLength(Math.floor(nodes.length * 1.5)); // 9 of 11
    expect(stats.overCap).toBe(2);
    const touched = new Set(diagram.edges.flatMap(e => [e.source, e.target]));
    expect([...touched].sort()).toEqual(['root', ...ids].sort());
  });
});

describe('refineKnowledgeNetwork — root', () => {
  test('accepts a root naming the title\'s topic, including by abbreviation (PE = pulmonary embolism)', () => {
    expect(() => refine(network([]))).not.toThrow();
  });

  test('rejects the screenshot\'s root ("Use of clinical decision aids") — not the entry\'s topic', () => {
    const d = network([]);
    d.nodes[0] = node('root', 'Use of clinical decision aids', 'root', TITLE);
    expect(() => refine(d)).toThrow(expect.objectContaining({ kind: 'invalid_diagram' }));
  });

  test('rejects a network with no root (the next provider tries)', () => {
    const d = network([]);
    d.nodes[0] = { ...d.nodes[0], category: 'concept' };
    expect(() => refine(d)).toThrow(/no root/i);
  });

  test('a title that says nothing about the notes ("Q12") cannot be checked against, so any single root passes', () => {
    const d = network([]);
    d.nodes[0] = node('root', 'Pulmonary embolism', 'root', 'Q12');
    expect(() => refineKnowledgeNetwork(d, { notes: NOTES, title: 'Q12' })).not.toThrow();
  });
});

describe('refineKnowledgeNetwork — facts drawn on the boxes come from the notes', () => {
  const withFact = (label, explanation, category = 'concept', sourceRef = 'CT pulmonary angiography is the preferred method to confirm diagnosis') =>
    network([], [node('root', 'Suspected PE', 'root', TITLE), { ...node('x', label, category, sourceRef), explanation }]);

  test('a fact worded from the notes is kept', () => {
    const { diagram, stats } = refine(withFact('CT angiography confirms PE', 'Preferred method to confirm the diagnosis.'));
    expect(diagram.nodes[1].explanation).toBe('Preferred method to confirm the diagnosis.');
    expect(stats.ungrounded).toBe(0);
  });
  test('an invented fact or number is replaced by the node\'s own quote', () => {
    for (const bad of ['Avoid with renal failure, pregnancy and iodine allergy.', 'Preferred method, confirms diagnosis in 95%.']) {
      const { diagram, stats } = refine(withFact('CT angiography confirms PE', bad));
      expect(diagram.nodes[1].explanation).toBe('CT pulmonary angiography is the preferred method to confirm diagnosis');
      expect(stats.ungrounded).toBe(1);
    }
  });
  test('a label with a number the notes never state is dropped; spelled-out numbers count', () => {
    expect(refine(withFact('CT within 6 hours', '')).diagram.nodes).toHaveLength(1);
    const d = withFact('X-ray changes after 2 weeks', '', 'concept', 'x-ray changes appear after two weeks');
    expect(refineKnowledgeNetwork(d, { notes: 'In suspected PE x-ray changes appear after two weeks.', title: TITLE }).diagram.nodes).toHaveLength(2);
  });
});

describe('findVagueNodes', () => {
  const only = (label, explanation = '', category = 'concept') => findVagueNodes({ nodes: [{ ...node('x', label, category), explanation }] }).length;
  test('flags boxes that only name a topic, like the reported screenshot', () => {
    expect(only('X-ray purpose', 'Evaluate for osteomyelitis.')).toBe(1);
    expect(only('Sepsis signs')).toBe(1);
    expect(only('Risk factors for foot infection', 'Risk factors for foot infection.')).toBe(1);
  });
  test('leaves facts, listed groups, plain names and the root alone', () => {
    expect(only('X-ray looks for bone infection')).toBe(0);
    expect(only('Risk factors for foot infection', 'Immune compromise, decreased sensation.')).toBe(0);
    expect(only('Osteomyelitis')).toBe(0);
    expect(only('PE diagnosis', '', 'root')).toBe(0);
  });
});
