// components/visualization/diagramSelection.js
//
// Cheap, synchronous selection overlay (never re-runs layout): the
// selected node and its direct neighbours stay fully visible, everything
// else dims, and the selected node's own links always show their labels —
// so even a dense network can be read one concept at a time.
export function applySelection(flowNodes, flowEdges, selectedId) {
  if (!selectedId) {
    return {
      flowNodes: flowNodes.map(n => (n.selected || n.data?.dimmed ? { ...n, selected: false, data: { ...n.data, dimmed: false } } : n)),
      flowEdges: flowEdges.map(e => (e.data?.active ? { ...e, data: { ...e.data, active: false } } : e)),
    };
  }
  const near = new Set([selectedId]);
  for (const e of flowEdges) {
    if (e.source === selectedId) near.add(e.target);
    if (e.target === selectedId) near.add(e.source);
  }
  return {
    flowNodes: flowNodes.map(n => ({ ...n, selected: n.id === selectedId, data: { ...n.data, dimmed: !near.has(n.id) } })),
    flowEdges: flowEdges.map(e => {
      const touches = e.source === selectedId || e.target === selectedId;
      // A lit Knowledge Network link shows above the faded ones it runs along.
      return { ...e, ...(touches && e.type === 'network' && { zIndex: 1 }), data: { ...e.data, dimmed: !touches, active: touches, showLabel: touches ? true : e.data?.showLabel } };
    }),
  };
}
