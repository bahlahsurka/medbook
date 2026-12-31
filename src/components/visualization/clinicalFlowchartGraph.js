// components/visualization/clinicalFlowchartGraph.js
//
// A Clinical Flowchart as one path to follow (flowGraph.js): the start, each
// decision as a diamond, and every branch with its condition written on it.
import { buildFlowDiagram } from './flowGraph';
import { kindOf } from './networkTheme';

const KIND = { start: 'start', decision: 'ask', outcome: 'done', red_flag: 'flag' };

/** An action shows what it is, a test or a treatment, when its words say so. */
function kindFor(node, label) {
  if (KIND[node.category]) return KIND[node.category];
  const kind = kindOf('', label);
  return kind === 'test' || kind === 'treat' ? kind : 'step';
}

export const startIdOf = (diagram) => (diagram?.nodes || []).find(n => n.category === 'start')?.id;

export function buildClinicalFlowchartFlowGraph(diagram, t, { container } = {}) {
  return buildFlowDiagram(diagram, t, {
    kindFor, startId: startIdOf(diagram), container, preStyle: 'condition',
    textOf: e => String(e.label || '').replace(/\s+/g, ' ').trim(),
    linkLine: (condition, name) => (condition ? `${condition} → ${name}` : `Then → ${name}`),
  });
}
