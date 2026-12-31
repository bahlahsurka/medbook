// components/visualization/ClinicalFlowchartRenderer.js
//
// Clinical Flowchart: one path to follow from the start, each branch marked
// with its condition (clinicalFlowchartGraph.js). Shared canvas: GraphDiagram.js.
import GraphDiagram from './GraphDiagram';
import { buildClinicalFlowchartFlowGraph, startIdOf } from './clinicalFlowchartGraph';
import { MIN_INITIAL_ZOOM } from './flowGraph';

const CONFIG = {
  vizType: 'clinical_flowchart',
  build: buildClinicalFlowchartFlowGraph,
  focusNodeId: startIdOf,
  minInitialZoom: MIN_INITIAL_ZOOM,
  miniMap: false, // the page reads straight down, and the map would cover its text
  lockedCategory: 'start',
};

/** @param {{diagram:{topic,nodes,edges}, editable?:boolean, onDraftChange?:(next:object)=>void}} props */
export default function ClinicalFlowchartRenderer({ diagram, editable = false, onDraftChange }) {
  return <GraphDiagram diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={CONFIG} />;
}
