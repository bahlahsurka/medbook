// Confirms the one privacy/isolation guarantee buildMindMapPrompt makes:
// extra context is in its OWN clearly-delimited block and is simply ABSENT
// from the prompt when not supplied — "additional context must only be
// included when explicitly requested" has to be true by construction here,
// not by trusting the model to notice an empty block.
import { buildMindMapPrompt, GROQ_MINDMAP_SCHEMA, SUPPORTED_VIZ_TYPES } from '../services/ai/VisualizationPromptBuilder';

describe('buildMindMapPrompt', () => {
  test('includes the review text', () => {
    const p = buildMindMapPrompt('DKA presents with hyperglycemia.', '');
    expect(p).toContain('DKA presents with hyperglycemia.');
  });

  test('omits the additional-context block entirely when none is supplied', () => {
    const p = buildMindMapPrompt('some review text', '');
    expect(p).not.toMatch(/ADDITIONAL MEDICAL CONTEXT/);
  });

  test('omits the additional-context block when extraContext is only whitespace', () => {
    const p = buildMindMapPrompt('some review text', '   \n  ');
    expect(p).not.toMatch(/ADDITIONAL MEDICAL CONTEXT/);
  });

  test('includes a clearly separate additional-context block when supplied', () => {
    const p = buildMindMapPrompt('some review text', 'Also consider renal dosing adjustments.');
    expect(p).toMatch(/ADDITIONAL MEDICAL CONTEXT/);
    expect(p).toContain('Also consider renal dosing adjustments.');
    // Both blocks present, context clearly separated from the review itself.
    expect(p.indexOf('BEGIN REVIEW NOTES')).toBeLessThan(p.indexOf('ADDITIONAL MEDICAL CONTEXT'));
  });
});

describe('GROQ_MINDMAP_SCHEMA', () => {
  test('is strict: every object requires all of its own properties', () => {
    expect(GROQ_MINDMAP_SCHEMA.additionalProperties).toBe(false);
    expect(GROQ_MINDMAP_SCHEMA.required.sort()).toEqual(['centralTopic', 'edges', 'nodes'].sort());

    const nodeSchema = GROQ_MINDMAP_SCHEMA.properties.nodes.items;
    expect(nodeSchema.additionalProperties).toBe(false);
    expect(new Set(nodeSchema.required)).toEqual(new Set(Object.keys(nodeSchema.properties)));

    const edgeSchema = GROQ_MINDMAP_SCHEMA.properties.edges.items;
    expect(edgeSchema.additionalProperties).toBe(false);
    expect(new Set(edgeSchema.required)).toEqual(new Set(Object.keys(edgeSchema.properties)));
  });
});

describe('SUPPORTED_VIZ_TYPES', () => {
  test('is Mind Map only for Phase 1', () => {
    expect(SUPPORTED_VIZ_TYPES).toEqual(['mind_map']);
  });
});

describe('MINDMAP_SYSTEM_INSTRUCTION — one visible node per fact, filed by clinical category', () => {
  const { MINDMAP_SYSTEM_INSTRUCTION } = require('../services/ai/VisualizationPromptBuilder');
  const { findHiddenDetails } = require('../services/ai/diagramQuality');
  const example = JSON.parse(MINDMAP_SYSTEM_INSTRUCTION.match(/Example correct output:\n([\s\S]*?)\nNotice:/)[1]);

  test('never tells the model to fold details into an explanation', () => {
    expect(MINDMAP_SYSTEM_INSTRUCTION).not.toMatch(/fold the extra detail/i);
    expect(MINDMAP_SYSTEM_INSTRUCTION).toMatch(/NEVER put a list of findings, symptoms, drugs or interventions inside one node's "explanation"/);
  });

  test('files complications apart from clinical features, phases as sub-branches, no duplicates', () => {
    expect(MINDMAP_SYSTEM_INSTRUCTION).toMatch(/death and other serious consequences → Complications \(or Prognosis\), never under Clinical features or Presentation/);
    expect(MINDMAP_SYSTEM_INSTRUCTION).toMatch(/make each phase a sub-branch/);
    expect(MINDMAP_SYSTEM_INSTRUCTION).toMatch(/Each concept appears exactly once/);
  });

  test('the worked example is a valid tree with every fact as its own node', () => {
    const ids = new Set(example.nodes.map(n => n.id));
    expect(example.edges.every(e => ids.has(e.source) && ids.has(e.target))).toBe(true);
    const parents = {};
    example.edges.forEach(e => { parents[e.target] = (parents[e.target] || 0) + 1; });
    example.nodes.filter(n => n.category !== 'central_topic').forEach(n => expect(parents[n.id]).toBe(1));
    expect(findHiddenDetails(example)).toEqual([]);
    const branches = example.nodes.filter(n => n.category === 'branch').map(n => n.label);
    expect(branches).toEqual(expect.arrayContaining(['Clinical features', 'Management', 'Complications']));
    // complications hang off the Complications branch, not Clinical features
    const under = (branchLabel) => {
      const b = example.nodes.find(n => n.label === branchLabel).id;
      return example.edges.filter(e => e.source === b).map(e => example.nodes.find(n => n.id === e.target).label);
    };
    expect(under('Complications')).toEqual(['Necrotizing pancreatitis', 'ARDS']);
    expect(under('Clinical features')).toEqual(['Epigastric pain radiating to the back', 'Nausea', 'Vomiting']);
  });

  test('the worked example passes the real validator (empty explanations allowed)', () => {
    const { validateMindMap } = require('../services/ai/VisualizationValidator');
    const v = validateMindMap(JSON.stringify(example), { allowAiContext: false });
    expect(v.nodes.find(n => n.id === 'nausea').explanation).toBe('Nausea and vomiting.');
  });
});
