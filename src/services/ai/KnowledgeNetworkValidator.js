// services/ai/KnowledgeNetworkValidator.js
//
// Structural validation for Knowledge Network — reuses the shared node/
// edge helpers (visualizationValidationHelpers.js) since the shape is the
// same {nodes, edges} family Mind Map established. Used both for freshly
// generated networks and to re-validate a user's edited one
// (api/visualize-edit.mjs), so it accepts networks saved before the
// single-label/evidence schema (edges with a free-text `label`, no root).
//
// Rules specific to a network:
//  - at most one "root" node (the entry's main topic);
//  - unconnected nodes ARE allowed: a concept the notes don't relate to
//    anything is shown on its own rather than joined by an invented link
//    (the old "every node needs an edge" rule is what pushed the model
//    into fabricating relationships);
//  - edges may carry `evidence` (a quote from the notes) and `directed`.
// See VisualizationValidator.js's own header comment for what structural
// validation does and doesn't guarantee — same disclaimer applies here.
import {
  VisualizationValidationError, stripToJson, nonEmptyString,
  validateCommonNodes, validateCommonEdges,
} from './visualizationValidationHelpers.js';
import { KNOWLEDGE_NETWORK_NODE_CATEGORIES } from './KnowledgeNetworkPromptBuilder.js';

const CATEGORY_SET = new Set(KNOWLEDGE_NETWORK_NODE_CATEGORIES);

export function validateKnowledgeNetwork(rawText, { allowAiContext = false } = {}) {
  const jsonText = stripToJson(rawText);
  if (!jsonText) throw new VisualizationValidationError('The model returned nothing usable.');

  let obj;
  try { obj = JSON.parse(jsonText); }
  catch { throw new VisualizationValidationError('The model returned malformed JSON. Nothing was saved.'); }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new VisualizationValidationError('The model returned an unexpected format. Nothing was saved.');
  }
  if (!nonEmptyString(obj.topic)) throw new VisualizationValidationError('The network is missing its topic.');
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    throw new VisualizationValidationError('The network is missing its nodes or edges.');
  }
  if (obj.nodes.length === 0) throw new VisualizationValidationError('The network has no nodes — nothing usable was generated.');

  const { nodes, idSet } = validateCommonNodes(obj.nodes, {
    categories: CATEGORY_SET, allowAiContext, ErrorCtor: VisualizationValidationError,
  });
  if (nodes.filter(n => n.category === 'root').length > 1) {
    throw new VisualizationValidationError('The network has more than one root topic.');
  }

  // The single-label schema has no `label` on edges; older networks do.
  const rawEdges = obj.edges.map(e => (e && typeof e === 'object' && e.label === undefined ? { ...e, label: '' } : e));
  const edges = validateCommonEdges(rawEdges, { idSet, nodes, ErrorCtor: VisualizationValidationError }).map((e, i) => {
    const raw = rawEdges[i];
    const out = { ...e };
    if (raw.evidence !== undefined) {
      if (typeof raw.evidence !== 'string') throw new VisualizationValidationError(`Edge at index ${i} has invalid evidence.`);
      out.evidence = raw.evidence.trim();
    }
    if (raw.directed !== undefined) {
      if (typeof raw.directed !== 'boolean') throw new VisualizationValidationError(`Edge at index ${i} has an invalid direction flag.`);
      out.directed = raw.directed;
    }
    return out;
  });

  return { topic: obj.topic.trim(), nodes, edges };
}
