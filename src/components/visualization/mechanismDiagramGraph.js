// components/visualization/mechanismDiagramGraph.js
//
// A Mechanism Diagram as one causal path (flowGraph.js): what leads to what
// runs straight down, with the verb above each step; findings, tests and
// treatments sit beside the step they belong to.
import { buildFlowDiagram } from './flowGraph';
import { edgeDisplayLabel } from '../../services/ai/diagramLabels';

const KIND = {
  cause: 'risk', mechanism: 'process', manifestation: 'sign', consequence: 'effect',
  red_flag: 'flag', investigation: 'test', management: 'treat',
};
// What hangs off one step, in the order it is studied.
const RANK = { cause: 0, mechanism: 0, consequence: 1, red_flag: 1, manifestation: 2, investigation: 3, management: 4 };

export const firstCauseOf = (diagram) => (diagram?.nodes || []).find(n => n.category === 'cause')?.id;

export function buildMechanismDiagramFlowGraph(diagram, t, { container } = {}) {
  return buildFlowDiagram(diagram, t, {
    kindFor: n => KIND[n.category] || 'process',
    rankOf: n => RANK[n.category] ?? 0,
    container, preStyle: 'verb', textOf: edgeDisplayLabel,
    linkLine: (verb, name, only) => `${only ? '' : 'Also '}${verb || 'leads to'} “${name}”`.replace(/^./, c => c.toUpperCase()),
  });
}
