// components/visualization/flowLayout.js
//
// Layout of the two diagrams that have an order, Clinical Flowchart and
// Mechanism Diagram, made for reading: one main path runs straight down,
// and what hangs off a step (a branch, a finding, a test) sits beside it.
// On a narrow frame it sits indented under the step instead. Text is always
// to the right of its disc, so no line can cross any.
// Pure and deterministic; nothing can overlap by construction.

const TEXT_GAP = 12;    // disc to its text
const STEP_GAP = 30;    // between steps, with room for the arrow
const ROW_GAP = 20;     // between things that hang off one step
const PATH_GAP = 48;    // between separate paths
const INDENT = 50;
const SIDE_GAP = 76;    // a step's text to what hangs off it
const SIDE_MIN = 640;   // width that puts them side by side
const MAX_TEXT = 420, MIN_TEXT = 160;

/**
 * The order of a directed diagram: every node under the last step that leads
 * to it (so merging branches are read before the step they share). Loops
 * are allowed; they and every other extra link come back as `refs`.
 * @returns {{ kids:Map<string,string[]>, next:(id)=>string|undefined, via:Map<string,object>, joins:Map<string,object[]>, refs:object[], roots:string[] }}
 *   next: the step that carries the path on; via: the edge into a node; joins: edges from causes that lead only here
 */
export function flowTree(nodes, edges, startId, rankOf = () => 0) {
  const out = new Map(nodes.map(n => [n.id, []]));
  edges.forEach(e => out.get(e.source).push(e));
  const hasIn = new Set(edges.map(e => e.target));
  const ids = nodes.map(n => n.id);
  const starts = [...ids.filter(id => id === startId), ...ids.filter(id => id !== startId && !hasIn.has(id)), ...ids];

  // Depth first: links back to a step still being followed are loops, and
  // the reverse of the order steps finish in puts every step after its causes.
  const state = new Map(), back = new Set(), done = [];
  const visit = (id) => {
    state.set(id, 1);
    for (const e of out.get(id)) {
      if (state.get(e.target) === 1) back.add(e);
      else if (!state.has(e.target)) visit(e.target);
    }
    state.set(id, 2);
    done.push(id);
  };
  starts.forEach(id => { if (!state.has(id)) visit(id); });

  const place = new Map(edges.map((e, i) => [e, i]));
  const depth = new Map(ids.map(id => [id, 0])), via = new Map();
  for (const id of done.reverse()) for (const e of out.get(id)) {
    if (back.has(e) || e.target === startId) continue;
    const d = depth.get(id) + 1;
    const had = via.get(e.target); // equally late: the one named first
    if (d > depth.get(e.target) || (d === depth.get(e.target) && had && place.get(e) < place.get(had))) { depth.set(e.target, d); via.set(e.target, e); }
  }
  const kids = new Map(ids.map(id => [id, []]));
  edges.forEach(e => { if (via.get(e.target) === e) kids.get(e.source).push(e.target); });
  const rank = new Map(nodes.map(n => [n.id, rankOf(n)]));
  kids.forEach(list => list.sort((a, b) => rank.get(a) - rank.get(b)));

  // A cause with nothing of its own under it is read just above the step it
  // leads to, where that step continues a path.
  const next = pathOn(kids), goesOn = (e) => next(e.source) === e.target;
  const joins = new Map(), joined = new Set();
  for (const id of ids) {
    if (via.has(id) || id === startId || kids.get(id).length) continue;
    const e = out.get(id).find(x => via.has(x.target) && goesOn(via.get(x.target)));
    if (!e) continue;
    joined.add(id);
    joins.set(e.target, [...(joins.get(e.target) || []), e]);
  }
  const used = new Set([...via.values(), ...[...joins.values()].flat()]);
  return { kids, next, via, joins, refs: edges.filter(e => !used.has(e)), roots: starts.filter((id, i) => starts.indexOf(id) === i && !via.has(id) && !joined.has(id)) };
}

/** The one thing under a step that carries the path on: its only one, or the one with most still to come. */
function pathOn(kids) {
  const height = new Map();
  const tall = (id) => {
    if (!height.has(id)) height.set(id, 1 + Math.max(0, ...kids.get(id).map(tall)));
    return height.get(id);
  };
  return (id) => {
    const under = kids.get(id);
    if (under.length < 2) return under[0];
    const most = Math.max(...under.map(tall));
    return most > 1 ? under.filter(k => tall(k) === most).pop() : undefined;
  };
}

/**
 * @param {{ tree:object, width:number, radiusOf:(id)=>number, measure:(id, maxWidth:number)=>{w,h,top} }} p
 *   top: where the text starts, from its disc's centre
 * @returns {{ rows:Map<string,{x,y,text,shape:string}>, wide:boolean }} disc centres, in reading order;
 *   shape: how the link INTO the row is drawn (networkGeometry.js)
 */
export function layoutFlow({ tree, width, radiusOf, measure }) {
  const { kids, joins, next } = tree;
  let wide = false;

  // A path from `first` down, its first disc's centre at `x`, with `room` from there to the right edge.
  const path = (first, x, room, into) => {
    const items = [], steps = [];
    for (let id = first; id !== undefined; id = next(id)) steps.push(id);
    const beside = room >= SIDE_MIN && steps.some(id => kids.get(id).length > (next(id) === undefined ? 0 : 1));
    if (beside) wide = true;
    const textRoom = (id, from, to) => Math.floor(Math.max(MIN_TEXT, Math.min(MAX_TEXT, to - from - radiusOf(id) - TEXT_GAP)));
    const mainEnd = beside ? x + room * 0.44 : x + room;
    const text = new Map(steps.map(id => [id, measure(id, textRoom(id, x, mainEnd))]));
    const sideX = beside ? x + Math.max(...steps.map(id => radiusOf(id) + TEXT_GAP + text.get(id).w)) + SIDE_GAP : x + INDENT;

    let y = 0;
    steps.forEach((id, i) => {
      if (i) y += STEP_GAP;
      if (i) (joins.get(id) || []).forEach(e => {
        const r = radiusOf(e.source), m = measure(e.source, textRoom(e.source, x + INDENT, x + room));
        const up = Math.max(r, -m.top);
        items.push({ id: e.source, x: x + INDENT, y: y + up, text: m, shape: null });
        y += up + Math.max(r, m.top + m.h) + ROW_GAP;
      });
      const m = text.get(id), r = radiusOf(id), up = Math.max(r, -m.top), down = Math.max(r, m.top + m.h);
      const hanging = kids.get(id).filter(k => k !== next(id)).map(k => path(k, sideX, x + room - sideX, beside ? 'side' : 'stem'));
      const tall = hanging.reduce((h, b) => h + b.h, 0) + ROW_GAP * Math.max(0, hanging.length - 1);
      // Beside: the step stands level with the middle of what hangs off it.
      const at = beside ? Math.max(up, Math.min(tall / 2, up + 90)) : up;
      items.push({ id, x, y: y + at, text: m, shape: i ? 'down' : into });
      let hy = beside ? y + Math.max(0, at - tall / 2) : y + at + down + ROW_GAP;
      const from = hy;
      hanging.forEach(b => { b.items.forEach(it => items.push({ ...it, y: it.y + hy })); hy += b.h + ROW_GAP; });
      const end = hanging.length ? from + tall : 0;
      y = Math.max(y + at + down, end);
    });
    return { items, h: y };
  };

  const rows = new Map();
  let y = 0;
  for (const id of tree.roots) {
    const b = path(id, radiusOf(id), width - radiusOf(id), null);
    b.items.forEach(({ id: key, ...it }) => rows.set(key, { ...it, y: it.y + y }));
    y += b.h + PATH_GAP;
  }
  return { rows, wide };
}

export { TEXT_GAP };
