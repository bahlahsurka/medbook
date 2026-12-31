// components/visualization/GraphDiagram.js
//
// Shared interactive canvas for the four graph visualization types (Mind
// Map, Knowledge Network, Clinical Flowchart, Mechanism Diagram). Each
// renderer passes a static `config` (how to build its layout, where its
// entry point is, its legend and editing rules); everything else — the
// adaptive frame height, viewport fitting, selection, editing, toolbar,
// legend, minimap, fullscreen — is identical across types, and identical
// wherever a diagram appears (entry page, Review Queue, System Review).
//
// Viewport rules (viewport.js): fit once when the layout is ready; refit on
// container resize (fullscreen, rotation, drawer width) ONLY until the user
// pans/zooms themselves — after that their view is left alone. Fit/Reset
// hand control back to automatic fitting. In edit mode a changed draft
// never moves the viewport.
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useContext } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, MiniMap,
  ConnectionMode, useReactFlow, useNodesState, useEdgesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useTheme, SPACE, RADIUS, FONT, Z } from '../../lib/theme';
import GraphNode from './GraphNode';
import NetworkNode from './NetworkNode';
import { NetworkEdge } from './NetworkEdge';
import DiagramToolbar, { TOOLBAR_HEIGHT } from './DiagramToolbar';
import { placeCard, obstaclesFor, visibleBand } from './cardPlacement';
import DiagramDetailPanel from './DiagramDetailPanel';
import EditableDiagramDetailPanel from './EditableDiagramDetailPanel';
import { EDGE_TYPES as SHARED_EDGE_TYPES } from './diagramEdges';
import { applySelection, connectionsOf } from './diagramSelection';
import { diagramCss, prefersReducedMotion } from './diagramStyles';
import { boundsOf, unionBounds, computeViewport, preferredCanvasHeight, maxCanvasHeight, ABSOLUTE_MIN_ZOOM } from './viewport';
import { toneStyle } from './nodeTheme';
import { addNode, updateNode, deleteNode, addEdge as addDiagramEdge, updateEdge, deleteEdge, moveNode } from './graphDiagramEdits';
import { CATEGORY_OPTIONS_BY_TYPE, DEFAULT_CATEGORY_BY_TYPE } from './graphCategories';
import { useBackClose } from '../../lib/backStack';
import useMediaQuery from '../../lib/useMediaQuery';
import { DiagramScrollContext } from './diagramContext';

const COLUMN = { display: 'flex', flexDirection: 'column', boxSizing: 'border-box' };
const CANVAS = { position: 'relative', width: '100%', flex: 1, minHeight: 0, overflow: 'hidden' };
const NODE_TYPES = { graphNode: GraphNode, mindMapNode: GraphNode, networkNode: NetworkNode };
const EDGE_TYPES = { ...SHARED_EDGE_TYPES, network: NetworkEdge };

function insetsFor(width, hasLegend) {
  const side = width && width < 560 ? 12 : 22;
  // Top: clear of the "Fit shows everything" hint.
  return { top: 40, right: side, bottom: hasLegend ? 46 : side, left: side };
}

function useElementSize(ref) {
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize(prev => (prev && Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1 ? prev : { width: r.width, height: r.height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

function LoadingFill({ t }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 8, color: t.text4, fontSize: FONT.size.xs, fontFamily: 'Inter,sans-serif' }}>
      <span style={{ display: 'inline-block', width: 14, height: 14, border: `2px solid ${t.border}`,
        borderTop: `2px solid ${t.text3}`, borderRadius: RADIUS.circle, animation: 'medbook-spin .7s linear infinite' }} />
      Arranging diagram…
    </div>
  );
}

/** Minimap mark for a disc with text beside it: the disc, and a faint bar for the text. */
function MiniDisc({ x, y, width, height, color }) {
  const r = Math.min(width, height) / 2;
  return (
    <g fill={color}>
      <circle cx={x + r} cy={y + height / 2} r={r} />
      {width > height * 1.2 && <rect x={x + r * 2 + 10} y={y + height / 2 - 7} width={width - r * 2 - 10} height={14} rx={7} opacity={0.4} />}
    </g>
  );
}

function GraphCanvas({ canvasRef, diagram, editable, onDraftChange, config, size, onBounds, isFullscreen, onToggleFullscreen }) {
  const { t, isDark } = useTheme();
  const rf = useReactFlow();
  const [selectedId, setSelectedId] = useState(null);
  const [connecting, setConnecting] = useState(false);

  // Layout options that depend on the container (e.g. Mechanism Diagram's
  // direction) are chosen ONCE, from the first measured width, so a later
  // resize never reshuffles the diagram under the user.
  const optsRef = useRef(null);
  if (!optsRef.current && size) {
    const width = size.width || 760;
    optsRef.current = {
      container: { width, height: maxCanvasHeight(window.innerHeight) - TOOLBAR_HEIGHT, insets: insetsFor(width, false) },
      ...(config.layoutOptionsFor ? config.layoutOptionsFor(width) : {}),
    };
  }
  // Except where the type lays itself out to suit its frame: full screen is a
  // different frame, so it gets its own layout there.
  const fullRef = useRef(null);
  if (config.refitFullscreen && isFullscreen && !fullRef.current) {
    const width = window.innerWidth;
    fullRef.current = { ...optsRef.current, container: { width, height: window.innerHeight - TOOLBAR_HEIGHT, insets: insetsFor(width, false) } };
  }
  const opts = config.refitFullscreen && isFullscreen ? fullRef.current : optsRef.current;

  // The previous layout stays on screen while a new one computes (edits
  // used to unmount the canvas and reset the view on every change).
  const [base, setBase] = useState(null);
  useEffect(() => {
    if (!opts) return undefined;
    let cancelled = false;
    Promise.resolve(config.build(diagram, t, opts)).then(result => { if (!cancelled) setBase({ ...result, opts }); });
    return () => { cancelled = true; };
  }, [diagram, t, opts, config]);

  // Content = nodes plus any edge labels laid out outside them (meta.labelRects).
  const contentBounds = useCallback((b) => unionBounds(boundsOf(b.flowNodes), b.meta?.labelRects), []);
  const bounds = useMemo(() => (base ? contentBounds(base) : null), [base, contentBounds]);
  useEffect(() => { if (bounds) onBounds(bounds); }, [bounds, onBounds]);

  const view = useMemo(() => (base && !editable ? applySelection(base.flowNodes, base.flowEdges, selectedId) : null), [base, editable, selectedId]);

  const [rfNodes, setRfNodes, onNodesChangeRf] = useNodesState([]);
  const [rfEdges, setRfEdges, onEdgesChangeRf] = useEdgesState([]);
  useEffect(() => {
    if (editable && base) {
      setRfNodes(base.flowNodes.map(n => ({ ...n, selected: n.id === selectedId })));
      setRfEdges(base.flowEdges);
    }
  }, [editable, base, selectedId, setRfNodes, setRfEdges]);

  // ---- Viewport ----
  const reduced = prefersReducedMotion();
  const userMoved = useRef(false);
  const lastMode = useRef('initial');
  const fitted = useRef(false);
  const [shown, setShown] = useState(false);
  const [partial, setPartial] = useState(false);
  const [explored, setExplored] = useState(false);
  const insets = useMemo(() => insetsFor(size?.width, false), [size?.width]);

  const applyView = useCallback((mode, animate) => {
    if (!base || !size || !size.width || !size.height) return;
    const focusId = config.focusNodeId?.(diagram, base.flowNodes);
    const fn = focusId && base.flowNodes.find(n => n.id === focusId);
    const focus = fn ? { x: fn.position.x + (fn.data.width || 0) / 2, y: fn.position.y + (fn.data.height || 0) / 2 } : undefined;
    const align = config.alignFor ? config.alignFor(base.meta || {}) : { alignX: config.alignX, alignY: config.alignY };
    const vp = computeViewport({ bounds: contentBounds(base), width: size.width, height: size.height, insets, mode, focus, minZoom: config.minInitialZoom, ...align });
    rf.setViewport({ x: vp.x, y: vp.y, zoom: vp.zoom }, { duration: animate && !reduced ? 260 : 0 });
    lastMode.current = mode;
    setPartial(!vp.fitsAll);
  }, [base, size, insets, config, diagram, rf, reduced, contentBounds]);

  const ready = !!base;
  useEffect(() => {
    if (!ready || !size) return undefined;
    if (!fitted.current) {
      fitted.current = true;
      applyView('initial', false);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(id);
    }
    if (!userMoved.current) applyView(lastMode.current, false);
    return undefined;
    // Deliberately only on readiness/size: a changed edit draft must never move the view.
  }, [ready, size]);

  // A new layout for a new frame is a new picture: show it from its start.
  const drawnFor = useRef(null);
  useEffect(() => {
    if (!base || !size) return;
    const changed = drawnFor.current && drawnFor.current !== base.opts;
    drawnFor.current = base.opts;
    if (changed) { userMoved.current = false; applyView('initial', false); }
  }, [base, size, applyView]);

  const onMoveStart = useCallback((event) => {
    if (event) { userMoved.current = true; setExplored(true); } // null = programmatic
  }, []);
  // Zoom buttons, Fit and Reset move the view under an open detail card.
  const [viewTick, setViewTick] = useState(0);
  const onMoveEnd = useCallback((event) => { if (!event) setViewTick(n => n + 1); }, []);
  const fitAll = useCallback(() => { userMoved.current = false; applyView('all', true); }, [applyView]);
  const reset = useCallback(() => { userMoved.current = false; applyView('initial', true); }, [applyView]);

  // ---- Selection / editing ----
  const onNodeClick = useCallback((_e, node) => setSelectedId(prev => (prev === node.id ? null : node.id)), []);
  const onPaneClick = useCallback(() => setSelectedId(null), []);
  const onNodeDragStop = useCallback((_e, node) => {
    if (editable) onDraftChange(moveNode(diagram, node.id, node.position));
  }, [editable, diagram, onDraftChange]);
  const onConnect = useCallback((params) => {
    if (editable) onDraftChange(addDiagramEdge(diagram, params.source, params.target, { uniquePairs: !!config.uniquePairs }));
  }, [editable, diagram, onDraftChange, config.uniquePairs]);
  const handleAddNode = useCallback(() => {
    const { diagram: next, id } = addNode(diagram, { category: DEFAULT_CATEGORY_BY_TYPE[config.vizType] });
    onDraftChange(next);
    setSelectedId(id);
  }, [diagram, onDraftChange, config.vizType]);

  const nodesById = useMemo(() => new Map((diagram?.nodes || []).map(n => [n.id, n])), [diagram]);
  const selectedNode = selectedId ? nodesById.get(selectedId) : null;
  const locked = selectedNode && selectedNode.category === config.lockedCategory;
  // The selected node's own colours, so its detail card carries the same accent.
  const selectedFlow = selectedId && base ? base.flowNodes.find(n => n.id === selectedId) : null;
  const selectedFlowStyle = selectedFlow?.data?.style || null;
  // The detail card goes where it covers the least of the diagram, within
  // the part of the canvas that's on screen. Measured before paint.
  const cardRef = useRef(null);
  const [cardAt, setCardAt] = useState(null);
  useLayoutEffect(() => {
    const card = cardRef.current, canvas = canvasRef.current;
    if (!card || !canvas || !view || !selectedFlow) { setCardAt(null); return; }
    const vp = rf.getViewport();
    const obstacles = obstaclesFor(view.flowNodes, view.flowEdges, selectedId, vp);
    const anchor = obstacles[view.flowNodes.findIndex(n => n.id === selectedId)];
    const band = visibleBand(canvas, Math.min(Math.max(anchor.x + anchor.w / 2, 4), canvas.clientWidth - 4));
    const area = { x0: 10, x1: canvas.clientWidth - 10, y0: band.top + 10, y1: band.bottom - 10 };
    // A narrower card is tried only when the usual width would cover something.
    let best = null;
    for (const w of [340, 280, 240]) {
      const width = Math.min(w, canvas.clientWidth - 20);
      card.style.width = `${width}px`;
      const h = card.offsetHeight;
      const at = placeCard({ card: { w: width, h }, anchor, obstacles, area });
      if (!best || at.covered < best.covered) best = { ...at, width, h };
      if (!best.covered) break;
    }
    card.style.width = `${best.width}px`;
    // A card taller than the visible part still stays inside the canvas.
    setCardAt({ left: best.left, width: best.width, top: Math.max(10, Math.min(best.top, canvas.clientHeight - best.h - 10)) });
  }, [selectedId, selectedFlow, view, size, viewTick, rf, canvasRef]);

  // Phones and tablets, inline: one finger scrolls the PAGE straight past
  // the diagram instead of getting caught panning it. Exploring (drag and
  // pinch) happens in full screen; +/−, Fit and taps on nodes still work here.
  const coarse = useMediaQuery('(any-pointer: coarse)');
  const { pageScroll } = useContext(DiagramScrollContext);
  const touchScroll = coarse && !isFullscreen && !editable && pageScroll;
  // The graph builders mark nodes draggable; a draggable node would still
  // catch the finger, so inline on touch they're fixed in place.
  const viewNodes = view?.flowNodes;
  const shownNodes = useMemo(() => (touchScroll && viewNodes ? viewNodes.map(n => (n.draggable ? { ...n, draggable: false } : n)) : viewNodes),
    [touchScroll, viewNodes]);

  // Both branches keep the same canvas element, so its size stays observed.
  if (!base) return <><div ref={canvasRef} style={CANVAS}><LoadingFill t={t} /></div><div style={{ height: TOOLBAR_HEIGHT }} /></>;

  const roomForMiniMap = (size?.width || 0) >= 600 && (size?.height || 0) >= 380;
  return (
    <>
    <div ref={canvasRef} style={CANVAS}>
      <ReactFlow
        className={`mb-viz-flow${editable ? ' mb-viz-editing' : ''}${connecting ? ' mb-viz-connecting' : ''}${touchScroll ? ' mb-viz-touchscroll' : ''}${config.plainPage ? ' mb-viz-plain' : ''}`}
        style={{ opacity: shown ? 1 : 0 }}
        nodes={editable ? rfNodes : shownNodes}
        edges={editable ? rfEdges : view.flowEdges}
        onNodesChange={editable ? onNodesChangeRf : undefined}
        onEdgesChange={editable ? onEdgesChangeRf : undefined}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        connectionMode={ConnectionMode.Loose}
        onNodeClick={onNodeClick}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onConnectStart={() => setConnecting(true)}
        onConnectEnd={() => setConnecting(false)}
        onPaneClick={onPaneClick}
        onMoveStart={onMoveStart}
        onMoveEnd={onMoveEnd}
        // Lines, then labels, then nodes. Lifting a selected node would also
        // lift its lines above their own labels.
        elevateNodesOnSelect={false}
        nodesDraggable={!!editable}
        nodesConnectable={!!editable}
        elementsSelectable
        // Inline, the mouse wheel keeps scrolling the page; zoom is pinch,
        // Ctrl/⌘+wheel, or the toolbar. Fullscreen has no page to scroll.
        // Full screen: two-finger trackpad swipe / wheel pans, pinch (or
        // Ctrl/⌘+wheel) zooms — a swipe used to zoom in and out, which
        // read as jitter. Inline, the wheel keeps scrolling the page.
        zoomOnScroll={false}
        panOnScroll={isFullscreen}
        preventScrolling={isFullscreen}
        zoomOnPinch={!touchScroll}
        panOnDrag={!touchScroll}
        zoomOnDoubleClick={!touchScroll}
        minZoom={ABSOLUTE_MIN_ZOOM}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        forceColorMode={isDark ? 'dark' : 'light'}
      >
        {/* Graph paper: a fine grid with a stronger line every fifth square. The network draws on a plain page. */}
        {!config.plainPage && <>
          <Background id="mb-grid-minor" variant={BackgroundVariant.Lines} gap={20} lineWidth={0.5} color={isDark ? 'rgba(255,255,255,.045)' : 'rgba(17,24,39,.05)'} />
          <Background id="mb-grid-major" variant={BackgroundVariant.Lines} gap={100} lineWidth={0.75} color={isDark ? 'rgba(255,255,255,.07)' : 'rgba(17,24,39,.08)'} />
        </>}
        {partial && roomForMiniMap && (
          <MiniMap pannable zoomable position="top-right" style={{ width: 132, height: 88, background: t.surface }}
            nodeColor={n => n.data?.style?.rule || n.data?.style?.border || t.borderStrong}
            nodeStrokeWidth={0} nodeBorderRadius={5} nodeComponent={config.plainPage ? MiniDisc : undefined} maskColor={isDark ? 'rgba(0,0,0,.55)' : 'rgba(238,240,243,.72)'} />
        )}
      </ReactFlow>
      {partial && !explored && shown && (
        <div className="mb-viz-fade" style={{
          position: 'absolute', zIndex: 4, pointerEvents: 'none',
          top: SPACE.md, left: '50%', transform: 'translateX(-50%)',
          fontSize: FONT.size.micro, color: t.text3, background: t.surface, border: `1px solid ${t.border}`,
          borderRadius: RADIUS.pill, padding: '3px 10px', whiteSpace: 'nowrap', fontFamily: 'Inter,sans-serif',
        }}>
          {touchScroll ? 'Full screen to explore · Fit shows everything' : 'Drag to explore · Fit shows everything'}
        </div>
      )}
      {editable ? (
        <EditableDiagramDetailPanel
          node={selectedNode} edges={diagram?.edges || []} nodesById={nodesById}
          // A type's one required anchor (central topic / start) can't be
          // deleted or re-categorized — the validator requires exactly one.
          categoryOptions={locked ? [] : CATEGORY_OPTIONS_BY_TYPE[config.vizType]}
          canDelete={!locked}
          onUpdateNode={patch => onDraftChange(updateNode(diagram, selectedId, patch))}
          onDeleteNode={() => { onDraftChange(deleteNode(diagram, selectedId)); setSelectedId(null); }}
          onUpdateEdge={(i, patch) => onDraftChange(updateEdge(diagram, i, patch))}
          onDeleteEdge={i => onDraftChange(deleteEdge(diagram, i))}
          onClose={() => setSelectedId(null)}
        />
      ) : (
        <DiagramDetailPanel
          ref={cardRef}
          node={selectedNode}
          // Its fact is already on the page; the card adds only what isn't.
          factShown={!!selectedFlow?.data?.complete}
          connections={config.listConnections && selectedId ? connectionsOf(diagram, selectedId) : undefined}
          accent={selectedFlowStyle?.rule || selectedFlowStyle?.border}
          position={{ width: cardAt?.width ?? 240, maxHeight: '60%', left: cardAt?.left ?? 0, top: cardAt?.top ?? 0, visibility: cardAt ? 'visible' : 'hidden' }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
    <DiagramToolbar isFullscreen={isFullscreen} onToggleFullscreen={onToggleFullscreen} onFit={fitAll} onReset={reset}
      onAddNode={editable ? handleAddNode : undefined} animate={!reduced} />
    </>
  );
}

/**
 * @param {{diagram:object, editable?:boolean, onDraftChange?:(next:object)=>void, config:object}} props
 *   `config` must be a stable (module-level) object — see the renderers.
 */
export default function GraphDiagram({ diagram, editable = false, onDraftChange, config }) {
  const { t, isDark } = useTheme();
  const [isFullscreen, setFullscreen] = useState(false);
  useBackClose(isFullscreen, () => setFullscreen(false)); // Back leaves full screen
  const canvasRef = useRef(null); // the drawing area, without the control strip
  const size = useElementSize(canvasRef);
  const [bounds, setBounds] = useState(null);
  const onBounds = useCallback((b) => setBounds(prev => (prev && prev.width === b.width && prev.height === b.height ? prev : b)), []);
  const toggleFullscreen = useCallback(() => setFullscreen(f => !f), []);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setFullscreen(false); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [isFullscreen]);

  const height = bounds && size?.width
    ? Math.min(maxCanvasHeight(window.innerHeight), TOOLBAR_HEIGHT
      + preferredCanvasHeight({ bounds, width: size.width, insets: insetsFor(size.width, false), viewportHeight: window.innerHeight, minZoom: config.minInitialZoom }))
    : 340;

  // The SAME element switches between inline and fullscreen styling, so the
  // canvas (and the user's view) is never remounted by toggling fullscreen.
  return (
    <div className="mb-viz" data-mb-viz-fullscreen={isFullscreen ? 'true' : undefined}
      style={isFullscreen
        ? { position: 'fixed', inset: 0, zIndex: Z.lightbox, background: isDark ? t.bg : t.surface2, paddingTop: 'env(safe-area-inset-top)', ...COLUMN }
        : { position: 'relative', width: '100%', height, borderRadius: RADIUS.lg, overflow: 'hidden', border: `1px solid ${t.border}`, background: isDark ? t.bg : t.surface2, ...COLUMN }}>
      <style>{diagramCss(t, isDark)}</style>
      <ReactFlowProvider>
        <GraphCanvas canvasRef={canvasRef} diagram={diagram} editable={editable} onDraftChange={onDraftChange} config={config}
          size={size} onBounds={onBounds} isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen} />
      </ReactFlowProvider>
    </div>
  );
}
