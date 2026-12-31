// services/ai/markRules.js
//
// The part of "Auto format" that does not depend on the AI. In medical notes
// a missed cut-off or a lost "not" changes the meaning, so these rules mark
// what can be recognised from the words alone, on top of the AI's picks:
//   - a bolded term takes the "not", "avoid", "except" before it along
//   - a list the AI marked in part is marked to the end
//   - numbers with a unit or a cut-off, "not …" phrases, and the words exams
//     turn on ("contraindicated", "first-line", "most common cause")
// Everything works on positions in one sentence; no word is ever changed.

const UNIT = ['%', 'percent', 'mm ?Hg', 'cm ?H2O', 'mOsm', 'mmol', 'μmol', 'µmol', 'mEq', 'mcg', 'μg', 'µg', 'mg', 'ng', 'pg', 'kg', 'dL', 'mL', 'IU', 'units?',
  'bpm', 'mm', 'cm', '°\\s?[CF]', 'cells?', 'copies', 'seconds?', 'minutes?', 'mins?', 'hours?', 'hrs?', 'days?', 'weeks?', 'wks?', 'months?', 'years?', 'yrs?', 'fold', 'times(?: the upper limit(?: of normal)?)?', 'points?', 'mSv', 'pack[- ]years?', 'Gy', 'L', 'g', 'U'].join('|');
const NUM = '\\d+(?:[.,]\\d+)*';
const RANGE = `${NUM}(?:\\s?(?:[-‐‑–—/×]|to)\\s?${NUM})*`;
const LIMIT = '(?:[<>≤≥~±]=?\\s?|(?:(?:more|less|greater|fewer|higher|lower|older|younger) than|at least|at most|up to|over|under|above|below|within|after|every)\\s+)';
const END = '(?![\\p{L}\\p{N}])';
const FACTS = [
  // 90 mm Hg, 5–10 mg/kg, within 24 hours; not an age ("45-year-old")
  new RegExp(`(?<![\\p{L}\\p{N}.])${LIMIT}?${RANGE}(?:\\s?|-)(?:${UNIT})(?:\\s?/\\s?[\\p{L}]+(?:\\d+)?)*${END}(?![-\\s](?:years?[-\\s])?old)`, 'giu'),
  // > 40, ≤ 7.35
  new RegExp(`[<>≤≥]=?\\s?${RANGE}(?:\\s?/\\s?\\p{L}+\\d*)?`, 'gu'),
  // is not indicated, should never be given
  /\b(?:(?:is|are|was|were|does|do|did|should|must|can|may|will|has|have)\s+)?(?:not|never|cannot)(?:\s+be)?\s+(?!(?:only|just|a|an|the|all|to|in|on|of|for|by|as|be|been|yet|have|necessarily|and|or)\b)[\p{L}-]+/giu,
  /\b(?:absolute(?:ly)?\s+|relative(?:ly)?\s+)?contraindicat(?:ed|ions?)\b(?:\s+(?:in|with|during|for|to)(?:\s+(?!(?:and|or|but|because|as|since|due|is|are|which|that|unless|if|when)\b)[\p{L}-]+){1,4})?/giu,
  /\b(?:(?:should|must|is|are|to)\s+(?:always\s+)?(?:be\s+)?)?avoid(?:ed|ing|ance)?\b/gi,
  /\b(?:first|second|third)[- ]line\b/gi,
  /\b(?:gold standard|pathognomonic|life[- ]threatening|(?:drug|treatment|test|procedure|imaging|study) of choice)\b/gi,
  /\b(?:most|least) common(?:\s+(?:causes?|types?|sites?|locations?|organisms?|pathogens?|complications?|presentations?|symptoms?|signs?|findings?))?\b/gi,
  /\b(?:most|next) (?:sensitive|specific|accurate|appropriate|likely|important|best)(?:\s+(?:initial\s+|next\s+)?(?:step|test|diagnosis|treatment|cause))?\b/gi,
  /\b(?:best|next) (?:initial |next )?(?:step|test|treatment)\b/gi,
  /\bdefinitive (?:treatment|therapy|management|diagnosis|test)\b/gi,
  /\b(?:medical|surgical|true) emergency\b/gi,
];

// Words that turn a fact round, up to two words before it ("not routinely indicated").
const TURNED = /(?:\b(?:not|no|never|without|cannot|avoid(?:s|ed|ing)?|nor|rather than|instead of|unless|except(?: for)?|only (?:if|when|after)|absence of|lack of|rules? out|ruled out|den(?:y|ies|ied))\b|\b\w+n['’]t\b)(?:\s+[\p{L}-]+){0,2}\s+$/iu;
/** Whether leaving this part of a sentence out could turn its meaning round. */
export const turnsMeaning = (part) => /\b(?:not|no|never|without|cannot|avoid\w*|unless|except\w*|only|but|however|although|contraindicated|rather than|instead of|if)\b|n['’]t\b/i.test(part);

/** Sorted, overlapping and touching ranges joined. */
export function joinRanges(ranges) {
  const out = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

const NOT_AN_ITEM = /\b(?:is|are|was|were|has|have|had|can|could|may|might|should|will|would|must|does|do|did|that|which|who|whom|whose|because|when|while|if|although|though|however|therefore|thus|then|so|it|he|she|they|this|these|there|we|you|but)\b/i;
const SMALL = /^(?:(?:and|or|the|a|an|as well as|also|especially|particularly|e\.?g\.?|i\.?e\.?|eg|ie|including|such as)\b[\s,.]*)+/i;

/** The items of a list in this sentence, or [] when it has no list. `long` ones are phrases to leave to the AI. */
export function listItems(sentence) {
  if ((sentence.match(/[,;](?=\s)/g) || []).length < 2 && !/,\s.*\b(?:and|or)\b/.test(sentence)) return [];
  const out = [];
  const cut = /(?:[,;:](?=\s)|[()]|\s[–—-]\s|\b(?:and|or|including|includes?|such as|leads? to|leading to|results? in|resulting in|causes|causing)\b|[.!?]+(?=\s|$|["”)]))/gi;
  let from = 0;
  const take = (to) => {
    const raw = sentence.slice(from, to);
    const lead = raw.match(/^\s*/)[0].length;
    const small = raw.slice(lead).match(SMALL)?.[0].length || 0;
    const end = from + raw.trimEnd().length;
    let start = from + lead + small;
    // The first item follows the words that introduce the list: "Risk factors are obesity".
    const intro = !from && raw.match(/^.*\b(?:is|are|was|were|has|have|with|by|of|causes?|like)\s+(?=\S)/i);
    if (intro) start = intro[0].length;
    const text = sentence.slice(start, end);
    const size = text.split(/\s+/).length;
    const opening = !from && !intro && /^(?:in|on|at|of|over|for|after|before|during|with|overall|initially|typically|usually|often|unlike|like)\b/i.test(text);
    if (!opening && size <= 10 && (/\p{L}{3}/u.test(text) || /^[A-Z][A-Z0-9+-]*$/.test(text)) && !NOT_AN_ITEM.test(text)) out.push({ start, end, long: size > 5 });
  };
  for (const m of sentence.matchAll(cut)) { take(m.index); from = m.index + m[0].length; }
  take(sentence.length);
  return out.length >= 3 ? out : [];
}

/** The AI's bold ranges in a sentence, with everything the rules add. */
export function completeRanges(sentence, picked) {
  const inside = (r, all) => all.some(x => x.start <= r.start && x.end >= r.end);
  const touches = (r, all) => all.some(x => x.start < r.end && r.start < x.end);
  let all = joinRanges(picked.map(r => {
    const before = sentence.slice(0, r.start), turned = before.match(TURNED);
    return turned ? { start: turned.index, end: r.end } : r;
  }));
  const items = listItems(sentence);
  if (items.some(i => touches(i, all))) all = joinRanges([...all, ...items.filter(i => !i.long && !touches(i, all))]);
  for (const re of FACTS) for (const m of sentence.matchAll(re)) {
    const r = { start: m.index, end: m.index + m[0].length };
    if (!inside(r, all)) all = joinRanges([...all, r]);
  }
  return all;
}

/** The longest stretch of a sentence, in characters, with nothing marked. */
export function longestPlain(sentence, ranges) {
  let at = 0, most = 0;
  for (const r of joinRanges(ranges)) { most = Math.max(most, r.start - at); at = r.end; }
  return Math.max(most, sentence.length - at);
}
