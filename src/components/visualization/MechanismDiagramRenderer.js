// components/visualization/MechanismDiagramRenderer.js
//
// Mechanism Diagram: one causal path, with findings, tests and treatments
// beside the step they belong to (mechanismDiagramGraph.js). Shared canvas: GraphDiagram.js.
import GraphDiagram from './GraphDiagram';
import { buildMechanismDiagramFlowGraph, firstCauseOf } from './mechanismDiagramGraph';
import { MIN_INITIAL_ZOOM } from './flowGraph';

const CONFIG = {
  vizType: 'mechanism_diagram',
  build: buildMechanismDiagramFlowGraph,
  focusNodeId: firstCauseOf,
  minInitialZoom: MIN_INITIAL_ZOOM,
  miniMap: false, // the page reads straight down, and the map would cover its text
};

/** @param {{diagram:{topic,nodes,edges}, editable?:boolean, onDraftChange?:(next:object)=>void}} props */
export default function MechanismDiagramRenderer({ diagram, editable = false, onDraftChange }) {
  return <GraphDiagram diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={CONFIG} />;
}
