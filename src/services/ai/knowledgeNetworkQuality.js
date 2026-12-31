// services/ai/knowledgeNetworkQuality.js
//
// Generation-time checks for a freshly generated Knowledge Network, run by
// api/visualize.mjs after validation and normalizeGraphDiagram(), before
// anything is saved. Never applied to saved or user-edited networks.
//
//  1. Root: the network must have exactly one root, and it must name the
//     entry's own main topic — checked against the ENTRY TITLE, not left to
//     the model. Otherwise the network is rejected so the next provider
//     tries (no node is ever promoted by guesswork).
//  2. Evidence: every edge's verbatim quote must actually appear in the
//     notes, and it (or the sentence it comes from) must mention the
//     concept(s) it links (the root excepted — the whole entry is about it). Edges that fail are DROPPED, never
//     repaired: a concept the notes don't relate to anything stays
//     unconnected rather than being joined by an invented link.
//  3. One edge per pair of nodes: duplicates and reverse ("both ways")
//     edges are merged, keeping the first.
//  4. Size: at most ~1.5 edges per node; the edges kept first are the ones
//     that connect a concept not yet connected.
//  5. Facts: a node's explanation is drawn on its box, so one that isn't
//     worded from the notes (or has a number the notes don't) is replaced
//     by the node's own quote, and a node whose LABEL has such a number is
//     dropped.
//
// findVagueNodes() lists boxes that only announce a topic ("X-ray
// purpose"); api/visualize.mjs asks the AI once to rewrite them.
//
// These are text heuristics. They catch quotes that aren't in the notes and
// links whose quote never mentions the linked concept; they cannot judge
// medical accuracy.
import { KN_EDGE_RATIO } from './KnowledgeNetworkPromptBuilder.js';
import { nodeFact } from './diagramLabels.js';

const STOP = new Set(('the a an and or of to in into on for with is are was were be been this that it its as by at from has have had ' +
  'not but if than then their also can will such these those which who whom within through after before during may might ' +
  'could should would there here more most less very some any each both all patient patients eg ie vs').split(' '));

/** Lower-case word tokens with markup ({{lg}}, **, ==) and punctuation removed. */
export function tokensOf(s) {
  return String(s || '')
    .replace(/\{\{\/?[a-z]+\}\}/gi, ' ')
    .replace(/\*\*|==/g, ' ')
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
    .replace(/'s\b/g, '')
    .match(/[a-z0-9]+/g) || [];
}

const stem = (w) => w.slice(0, 5);
const contentStems = (s) => [...new Set(tokensOf(s).filter(w => w.length >= 2 && !STOP.has(w)).map(stem))];

/** Upper-case abbreviations as written ("PE", "ABG", "CTPA"). */
const abbreviationsOf = (s) => [...new Set((String(s || '').match(/\b[A-Z][A-Z0-9]{1,5}\b/g) || []).map(a => a.toLowerCase()))];
const initialsOf = (s) => tokensOf(s).filter(w => !STOP.has(w)).map(w => w[0]).join('');

/** Does text `a` name the same thing as `b`: a shared content word, or an abbreviation in one spelled out in the other. */
function sharesTerm(a, b) {
  const sa = new Set(contentStems(a));
  if (contentStems(b).some(w => sa.has(w))) return true;
  const ia = initialsOf(a), ib = initialsOf(b);
  return abbreviationsOf(a).some(x => x.length >= 2 && ib.includes(x)) || abbreviationsOf(b).some(x => x.length >= 2 && ia.includes(x));
}

/**
 * Is the quote in the notes, word for word (case, punctuation and
 * formatting ignored)? An elided quote ("A … B") must have each part, in order.
 */
export function quoteInNotes(quote, notes) {
  const hay = ` ${tokensOf(notes).join(' ')} `;
  const parts = String(quote || '').split(/\s*(?:\.{3}|…)\s*/).map(p => tokensOf(p)).filter(p => p.length);
  if (!parts.length || parts.reduce((n, p) => n + p.length, 0) < 3) return false;
  let from = 0;
  for (const p of parts) {
    const at = hay.indexOf(` ${p.join(' ')} `, from);
    if (at < 0) return false;
    from = at + p.join(' ').length;
  }
  return true;
}

/**
 * The quote plus the whole sentence(s) of the notes it comes from, so a
 * short quote ("which can rapidly transmit infection…") still counts the
 * concept its sentence names ("the danger space").
 */
export function quoteContext(quote, notes) {
  const sentences = String(notes || '')
    .replace(/\{\{\/?[a-z]+\}\}/gi, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(sen => ` ${tokensOf(sen).join(' ')} `);
  const windows = [];
  for (const part of String(quote || '').split(/\s*(?:\.{3}|…)\s*/)) {
    const t = tokensOf(part);
    if (t.length < 3) continue;
    windows.push(t.slice(0, 3).join(' '), t.slice(-3).join(' '));
  }
  const hit = sentences.filter(sen => windows.some(w => sen.includes(` ${w} `)));
  return [quote, ...hit].join(' ');
}

/** Does the text mention this node (its label, or several words of its own quote/explanation)? */
function mentions(quote, node) {
  // A label that states a whole fact must share more than one stray word.
  const label = contentStems(node.label);
  if (label.length < 5 ? sharesTerm(node.label, quote) : contentStems(quote).filter(w => label.includes(w)).length >= 2) return true;
  const q = new Set(contentStems(quote));
  const own = contentStems(`${node.sourceRef || ''} ${node.explanation || ''}`);
  return own.filter(w => q.has(w)).length >= 2;
}

/** Relationship as plain words ("confirms_diagnosis" -> "confirms diagnosis"). */
const cleanRelationship = (r) => String(r || '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').replace(/[.;:,]+$/, '').trim().toLowerCase();

/**
 * Throws (so the next provider tries) unless the network has exactly one
 * root that names the entry's topic — i.e. shares a term with the entry
 * title. Never guesses a replacement: promoting some other node would just
 * pick a detail ("Wells criteria") as the topic. Only a title too short
 * to describe anything and sharing no term with the notes ("Q12") can't be
 * checked against; then any single root is accepted.
 */
function checkRoot(nodes, { title, notes }) {
  const roots = nodes.filter(n => n.category === 'root');
  if (roots.length !== 1) {
    throw Object.assign(new Error('The network has no root topic.'), { kind: 'invalid_diagram' });
  }
  const t = String(title || '').trim();
  const stems = contentStems(t);
  const checkable = stems.length >= 3 || (stems.length > 0 && sharesTerm(t, notes));
  if (checkable && !sharesTerm(roots[0].label, t)) {
    throw Object.assign(new Error('The network\'s root does not name the entry\'s topic.'), { kind: 'invalid_diagram' });
  }
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const numbersOf = (s) => tokensOf(s).map(w => (NUMBER_WORDS.includes(w) ? String(NUMBER_WORDS.indexOf(w)) : w)).filter(w => /^\d+$/.test(w));

/** Puts only facts worded from the notes on the boxes (see 5. above). */
function groundFacts(nodes, { notes, title }, stats) {
  const source = `${title || ''} ${notes || ''}`;
  const known = new Set(contentStems(source));
  const numbers = new Set(numbersOf(source));
  const numbersOk = (s) => numbersOf(s).every(x => numbers.has(x));
  return nodes.filter(n => {
    const ok = n.category === 'root' || n.sourceType !== 'entry' || numbersOk(n.label);
    if (!ok) stats.badNumber++;
    return ok;
  }).map(n => {
    if (n.sourceType !== 'entry' || !n.explanation) return n;
    const own = contentStems(n.explanation);
    if (numbersOk(n.explanation) && own.filter(w => known.has(w)).length >= own.length * 0.6) return n;
    stats.ungrounded++;
    const quote = String(n.sourceRef || '').trim();
    return { ...n, explanation: n.category !== 'root' && quoteInNotes(quote, notes) ? `${quote[0].toUpperCase()}${quote.slice(1)}` : '' };
  });
}

const TOPIC_ONLY = /\b(?:purpose|role|importance|significance|relevance|overview|considerations?|rationale|explanation|details?|information)$/i;
const GROUP_NAME = /\b(?:signs?|symptoms?|findings?|features?|factors?|causes?|complications?|management|treatment|diagnosis|evaluation|work-?up|criteria|presentation|mechanism|differential|options)$|^(?:risk factors|causes|signs|symptoms|features|complications|types) (?:for|of)\b/i;

/**
 * Non-root nodes that teach nothing: the label only names a topic, or it
 * names a group and nothing underneath lists what is in it.
 */
export function findVagueNodes(diagram) {
  return (diagram?.nodes || []).filter(n => {
    if (n.category === 'root') return false;
    const label = String(n.label || '').trim();
    return TOPIC_ONLY.test(label) || (GROUP_NAME.test(label) && label.split(/\s+/).length <= 6 && !nodeFact(n));
  });
}

/**
 * @param {{topic:string, nodes:Array, edges:Array}} diagram — validated + normalized
 * @param {{notes:string, title?:string}} options — the stored notes and entry title
 * @returns {{diagram:object, stats:{noEvidence:number, unsupported:number, duplicate:number, overCap:number, ungrounded:number, badNumber:number}}}
 * @throws {Error & {kind:'invalid_diagram'}} when the root is missing or doesn't name the entry's topic
 */
export function refineKnowledgeNetwork(diagram, { notes, title } = {}) {
  const stats = { noEvidence: 0, unsupported: 0, duplicate: 0, overCap: 0, ungrounded: 0, badNumber: 0 };
  checkRoot(diagram.nodes, { title, notes });
  const rooted = groundFacts(diagram.nodes, { notes, title }, stats);
  const byId = new Map(rooted.map(n => [n.id, n]));

  // 2. Evidence.
  const supported = [];
  for (const e of diagram.edges) {
    const a = byId.get(e.source), b = byId.get(e.target);
    if (!a || !b) continue;
    const evidence = String(e.evidence || '').trim();
    if (!quoteInNotes(evidence, notes)) { stats.noEvidence++; continue; }
    const context = quoteContext(evidence, notes);
    const ok = (n) => n.category === 'root' || n.sourceType === 'ai_context' || mentions(context, n);
    if (!ok(a) || !ok(b)) { stats.unsupported++; continue; }
    supported.push({ ...e, relationship: cleanRelationship(e.relationship), label: '', evidence, directed: e.directed !== false });
  }

  // 3. One edge per pair.
  const seen = new Set();
  const unique = supported.filter(e => {
    const k = [e.source, e.target].sort().join('\u0000');
    if (seen.has(k)) { stats.duplicate++; return false; }
    seen.add(k);
    return true;
  });

  // 4. Cap: edges that connect a not-yet-connected concept first.
  const cap = Math.max(rooted.length - 1, Math.floor(rooted.length * KN_EDGE_RATIO));
  let edges = unique;
  if (unique.length > cap) {
    const touched = new Set();
    const first = [], rest = [];
    for (const e of unique) {
      if (!touched.has(e.source) || !touched.has(e.target)) { first.push(e); touched.add(e.source); touched.add(e.target); }
      else rest.push(e);
    }
    const keep = new Set([...first, ...rest].slice(0, cap));
    edges = unique.filter(e => keep.has(e));
    stats.overCap = unique.length - edges.length;
  }

  return { diagram: { ...diagram, nodes: rooted, edges }, stats };
}
