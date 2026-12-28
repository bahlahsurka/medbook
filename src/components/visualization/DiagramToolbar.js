// components/visualization/DiagramToolbar.js
//
// One control strip, docked under the canvas so it never covers the diagram,
// shared by every graph diagram (and, via
// `toolbarButtonStyle`, the header controls of Comparison Map / Visual
// Summary), so all six types share the same controls and touch sizes.
// Must render inside a <ReactFlowProvider>.
//
// "Fit" shows the whole diagram; "Reset" returns to the initial readable
// view (see viewport.js). Both hand viewport control back to the automatic
// fitting, so a later resize/fullscreen re-centres again.
import { useReactFlow } from '@xyflow/react';
import { useTheme, RADIUS, FONT } from '../../lib/theme';
import { IconMaximize, IconMinimize } from '../../lib/icons';

export function toolbarButtonStyle(t, { active } = {}) {
  return {
    background: active ? t.navActiveBg : 'transparent',
    border: 'none',
    color: active ? t.navActiveText : t.text3,
    fontSize: FONT.size.xs, fontWeight: FONT.weight.semibold, fontFamily: 'Inter,sans-serif',
    padding: '0 10px', minWidth: 36, height: 36, borderRadius: RADIUS.pill, cursor: 'pointer',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, whiteSpace: 'nowrap',
  };
}

export function toolbarGroupStyle(t) {
  return {
    display: 'inline-flex', alignItems: 'center', gap: 2, padding: 3,
    background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.pill,
    boxShadow: '0 6px 18px -8px rgba(0,0,0,.28)',
  };
}

const Divider = ({ t }) => <span aria-hidden style={{ width: 1, alignSelf: 'stretch', margin: '6px 2px', background: t.border }} />;

/** Height of the docked strip (plus the iPhone home indicator in fullscreen). */
export const TOOLBAR_HEIGHT = 52;

export default function DiagramToolbar({ isFullscreen, onToggleFullscreen, onFit, onReset, onAddNode, animate = true }) {
  const { t } = useTheme();
  const { zoomIn, zoomOut } = useReactFlow();
  const d = animate ? 160 : 0;
  const group = { ...toolbarGroupStyle(t), border: 'none', boxShadow: 'none' };
  return (
    <div style={{ flexShrink: 0, boxSizing: 'content-box', height: TOOLBAR_HEIGHT,
      paddingBottom: isFullscreen ? 'env(safe-area-inset-bottom)' : 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      background: t.surface, borderTop: `1px solid ${t.border}` }}>
      <div style={group}>
        <button className="mb-viz-btn" style={toolbarButtonStyle(t)} onClick={() => zoomOut({ duration: d })} title="Zoom out" aria-label="Zoom out">−</button>
        <button className="mb-viz-btn" style={toolbarButtonStyle(t)} onClick={() => zoomIn({ duration: d })} title="Zoom in" aria-label="Zoom in">+</button>
        <Divider t={t} />
        <button className="mb-viz-btn" style={toolbarButtonStyle(t)} onClick={onFit} title="Show the whole diagram">Fit</button>
        <button className="mb-viz-btn" style={toolbarButtonStyle(t)} onClick={onReset} title="Back to the starting view">Reset</button>
        <Divider t={t} />
        <button className="mb-viz-btn" style={toolbarButtonStyle(t, { active: isFullscreen })} onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
          {isFullscreen ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
        </button>
      </div>
      {onAddNode && (
        <div style={group}>
          <button className="mb-viz-btn" style={toolbarButtonStyle(t, { active: true })} onClick={onAddNode} title="Add a new node">+ Add node</button>
        </div>
      )}
    </div>
  );
}
