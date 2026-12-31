// components/visualization/diagramStyles.js
//
// Shared CSS for every Visual Learning diagram, scoped under .mb-viz.
// Motion is deliberately small: a short fade/settle when nodes first
// appear and when the canvas has finished fitting, plus hover/selection
// feedback. Nothing animates on drag, zoom, or pan, and everything is
// switched off under prefers-reduced-motion.
export function diagramCss(t, isDark) {
  return `
  .mb-viz {
    --mb-viz-node-shadow: ${isDark ? '0 1px 2px rgba(0,0,0,.5), 0 4px 12px -6px rgba(0,0,0,.6)' : '0 1px 2px rgba(15,23,42,.06), 0 4px 12px -6px rgba(15,23,42,.16)'};
    --mb-viz-badge-bg: ${t.surface3};
    --mb-viz-badge-fg: ${t.text2};
    --mb-viz-label-bg: ${t.surface};
    --mb-viz-label-border: ${t.border};
    --mb-viz-label-fg: ${t.text3};
    --mb-viz-canvas: ${isDark ? t.bg : t.surface2};
  }
  .mb-viz .react-flow__pane { cursor: grab; }
  .mb-viz .react-flow__pane.dragging { cursor: grabbing; }
  .mb-viz-node { transition: opacity 160ms ease, filter 140ms ease, outline-color 140ms ease; outline: 2px solid transparent; outline-offset: 2px;
    animation: mb-viz-node-in 220ms cubic-bezier(.2,.7,.2,1) backwards; }
  .mb-viz-node:hover { outline-color: ${t.accent}40; }
  .mb-viz-node--hex:hover { outline-color: transparent; filter: brightness(${isDark ? 1.15 : 0.98}); }
  .mb-viz-node--dim { opacity: .28; }
  @keyframes mb-viz-node-in { from { opacity: 0; transform: scale(.97); } to { opacity: 1; transform: none; } }
  /* Knowledge Network (NetworkNode.js, NetworkEdge.js): the hub appears,
     then each link and its fact, in reading order. Once, on opening. */
  .mb-viz-flow.mb-viz-plain { --xy-background-color: transparent; background: transparent; }
  .mb-kn-node { outline: none; animation: mb-kn-node-in 280ms cubic-bezier(.23,1,.32,1) backwards; animation-delay: calc(var(--kn-i) * 40ms); }
  .mb-kn-link { animation: mb-viz-fade 240ms ease-out backwards; animation-delay: calc(var(--kn-i) * 40ms); transition: opacity 160ms ease, fill 160ms ease; }
  .mb-kn-node .mb-kn-disc { transition: transform 160ms cubic-bezier(.23,1,.32,1), border-color 160ms ease; }
  .mb-kn-node:active .mb-kn-disc { transform: scale(.97); }
  @media (hover: hover) and (pointer: fine) { .mb-kn-node:hover .mb-kn-disc { transform: scale(1.05); } .mb-kn-node:active .mb-kn-disc { transform: scale(.97); } }
  .react-flow__node:focus-visible .mb-kn-disc { outline: 2px solid ${t.accent}; outline-offset: 3px; }
  @keyframes mb-kn-node-in { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: none; } }
  .mb-viz-flow { transition: opacity 200ms ease; }
  /* While a drag/pinch is in progress the moving layer is kept on the GPU
     instead of being repainted every frame (choppy on phones); afterwards
     it is redrawn crisp at the new zoom. */
  .mb-viz .react-flow__pane.dragging .react-flow__viewport { will-change: transform; }
  .mb-viz-touchscroll .react-flow__pane, .mb-viz-touchscroll .react-flow__node, .mb-viz-touchscroll .react-flow__edge { touch-action: pan-y !important; }
  .mb-viz-edge-label { animation: mb-viz-fade 200ms ease backwards; }
  .mb-viz-fade { animation: mb-viz-fade 180ms ease backwards; }
  .mb-viz-pop { animation: mb-viz-pop 160ms cubic-bezier(.2,.7,.2,1) backwards; }
  @keyframes mb-viz-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes mb-viz-pop { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
  .mb-viz .react-flow__handle.mb-viz-handle { width: 10px; height: 10px; min-width: 0; min-height: 0; border: 2px solid ${t.surface};
    background: ${t.accent}; opacity: 0; pointer-events: none; transition: opacity 120ms ease; }
  .mb-viz .react-flow__handle.mb-viz-handle--live { pointer-events: auto; }
  .mb-viz-editing .mb-viz-node:hover .mb-viz-handle--live,
  .mb-viz-editing .react-flow__node.selected .mb-viz-handle--live,
  .mb-viz-editing.mb-viz-connecting .mb-viz-handle--live { opacity: 1; }
  .mb-viz-btn { transition: background 120ms ease, color 120ms ease, border-color 120ms ease; }
  .mb-viz-btn:hover:not(:disabled) { background: ${t.surface3}; color: ${t.text}; }
  .mb-viz-btn:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 1px; }
  .mb-viz .react-flow__minimap { border: 1px solid ${t.border}; border-radius: 8px; overflow: hidden; box-shadow: var(--mb-viz-node-shadow); }
  @media (max-width: 480px) { .mb-viz-legend-label { display: none; } }
  @media (prefers-reduced-motion: reduce) {
    .mb-viz *, .mb-viz { animation: none !important; transition: none !important; }
  }
  `;
}

export function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}
