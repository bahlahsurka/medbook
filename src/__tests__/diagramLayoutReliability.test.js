// Phase 7 — diagram layout reliability. Pure-math coverage for the layout
// engine (viewport fitting, text measurement, selection). The rendered result is
// verified separately in a real browser; these pin the rules down.
import { computeViewport, readableMinZoom, preferredCanvasHeight, boundsOf, ABSOLUTE_MIN_ZOOM } from '../components/visualization/viewport';
import { wrapText, measureNode } from '../components/visualization/nodeMetrics';
import { applySelection } from '../components/visualization/diagramSelection';

const INSETS = { top: 60, right: 22, bottom: 46, left: 22 };

describe('viewport: initial zoom and fitting', () => {
  test('a small diagram is never blown up past 1x, and is centred', () => {
    const vp = computeViewport({ bounds: { x: 0, y: 0, width: 300, height: 120 }, width: 860, height: 400, insets: INSETS });
    expect(vp.zoom).toBe(1);
    expect(vp.fitsAll).toBe(true);
    const left = vp.x, right = 860 - (vp.x + 300);
    expect(Math.abs(left - right)).toBeLessThan(1);
  });

  test('a medium diagram that fits at a readable zoom is shown whole', () => {
    const vp = computeViewport({ bounds: { x: 0, y: 0, width: 900, height: 400 }, width: 860, height: 600, insets: INSETS });
    expect(vp.zoom).toBeGreaterThanOrEqual(readableMinZoom(860));
    expect(vp.zoom).toBeLessThan(1);
    expect(vp.fitsAll).toBe(true);
  });

  test('a large diagram starts at a readable zoom (not shrunk to fit) anchored on its entry point', () => {
    const bounds = { x: 0, y: 0, width: 2400, height: 1800 };
    const focus = { x: 1200, y: 30 };
    const vp = computeViewport({ bounds, width: 860, height: 600, insets: INSETS, focus, alignY: 'start' });
    expect(vp.zoom).toBeCloseTo(readableMinZoom(860), 5);
    expect(vp.fitsAll).toBe(false);
    expect(vp.y).toBeCloseTo(INSETS.top, 5);                       // top of the flowchart sits just under the toolbar
    expect(vp.x + focus.x * vp.zoom).toBeCloseTo(INSETS.left + (860 - INSETS.left - INSETS.right) / 2, 5); // start node centred
  });

  test('anchoring never scrolls past the content edge into empty space', () => {
    const bounds = { x: 0, y: 0, width: 2000, height: 1500 };
    const vp = computeViewport({ bounds, width: 860, height: 600, insets: INSETS, focus: { x: 10, y: 10 } });
    expect(vp.x).toBeLessThanOrEqual(INSETS.left + 1e-6);
    expect(vp.y).toBeLessThanOrEqual(INSETS.top + 1e-6);
  });

  test('"Fit" (mode all) shows everything even when that needs a small zoom', () => {
    const vp = computeViewport({ bounds: { x: 0, y: 0, width: 4000, height: 3000 }, width: 860, height: 600, insets: INSETS, mode: 'all' });
    expect(vp.fitsAll).toBe(true);
    expect(vp.zoom).toBeGreaterThanOrEqual(ABSOLUTE_MIN_ZOOM);
  });

  test('canvas height adapts: short for small diagrams, capped for tall ones', () => {
    const small = preferredCanvasHeight({ bounds: { x: 0, y: 0, width: 300, height: 100 }, width: 860, insets: INSETS, viewportHeight: 900 });
    const tall = preferredCanvasHeight({ bounds: { x: 0, y: 0, width: 400, height: 3000 }, width: 860, insets: INSETS, viewportHeight: 900 });
    expect(small).toBeLessThan(300);
    expect(tall).toBeLessThanOrEqual(Math.round(900 * 0.72));
    expect(tall).toBeGreaterThan(small);
  });

  test('boundsOf uses each node\'s layout size', () => {
    const b = boundsOf([{ position: { x: 10, y: 20 }, data: { width: 100, height: 40 } }, { position: { x: 200, y: 100 }, data: { width: 50, height: 30 } }]);
    expect(b).toEqual({ x: 10, y: 20, width: 240, height: 110 });
  });
});

describe('text measurement', () => {
  test('wrapping: narrower width means more lines, never wider than allowed', () => {
    const text = 'Evidence-based beta blocker (carvedilol, bisoprolol, metoprolol succinate)';
    const wide = wrapText(text, { fontSize: 12, weight: 500, maxWidth: 400 });
    const narrow = wrapText(text, { fontSize: 12, weight: 500, maxWidth: 150 });
    expect(narrow.lines).toBeGreaterThan(wide.lines);
    expect(narrow.width).toBeLessThanOrEqual(150);
  });

  test('an over-long single word (a drug name) is broken rather than overflowing', () => {
    const r = wrapText('Pneumonoultramicroscopicsilicovolcanoconiosis', { fontSize: 12, weight: 600, maxWidth: 120 });
    expect(r.lines).toBeGreaterThan(1);
    expect(r.width).toBeLessThanOrEqual(120);
  });

  test('node size honours min/max width and grows in height for long labels', () => {
    const spec = { fontSize: 12, weight: 500, lineHeight: 1.4, padX: 10, padY: 8, minWidth: 90, maxWidth: 200 };
    expect(measureNode('Ok', spec).width).toBe(90);
    const long = measureNode('A long medical finding that will need several lines to wrap inside the node', spec);
    expect(long.width).toBeLessThanOrEqual(200);
    expect(long.height).toBeGreaterThan(measureNode('Short', spec).height);
  });
});

describe('selection', () => {
  test('selection dims everything outside the selected node\'s neighbourhood and reveals its link labels', () => {
    const nodes = ['a', 'b', 'c'].map(id => ({ id, position: { x: 0, y: 0 }, data: {} }));
    const edges = [{ id: 'ab', source: 'a', target: 'b', data: { showLabel: false } }, { id: 'bc', source: 'b', target: 'c', data: { showLabel: false } }];
    const { flowNodes, flowEdges } = applySelection(nodes, edges, 'a');
    expect(flowNodes.find(n => n.id === 'c').data.dimmed).toBe(true);
    expect(flowNodes.find(n => n.id === 'b').data.dimmed).toBe(false);
    expect(flowEdges.find(e => e.id === 'ab').data).toMatchObject({ dimmed: false, showLabel: true });
    expect(flowEdges.find(e => e.id === 'bc').data.dimmed).toBe(true);
  });
});
