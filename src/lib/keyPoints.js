// Client-side readers for the Phase 5 Key Points payload stored at
// entries.ai_sections.keyPoints. Read-only: nothing here generates or writes.

const EMPHASIS = new Set(['red_flag', 'high_yield', 'normal']);

/**
 * Returns the saved Key Points in a render-safe shape, or null when the entry
 * has none (legacy-only rows, never-analyzed rows, or a malformed payload).
 * Malformed sections/bullets are dropped rather than crashing a review.
 */
export function getSavedKeyPoints(aiSections) {
  const saved = aiSections && typeof aiSections === 'object' ? aiSections.keyPoints : null;
  const content = saved && typeof saved === 'object' ? saved.content : null;
  if (!content || !Array.isArray(content.sections)) return null;

  const sections = content.sections
    .map(s => ({
      heading: typeof s?.heading === 'string' ? s.heading.trim() : '',
      bullets: (Array.isArray(s?.bullets) ? s.bullets : [])
        .filter(b => typeof b?.text === 'string' && b.text.trim())
        .map(b => ({ text: b.text.trim(), emphasis: EMPHASIS.has(b.emphasis) ? b.emphasis : 'normal' })),
    }))
    .filter(s => s.bullets.length > 0);
  if (sections.length === 0) return null;

  return {
    topic: typeof content.topic === 'string' ? content.topic : '',
    sections,
    fidelityWarnings: Array.isArray(saved.fidelityWarnings) ? saved.fidelityWarnings.filter(w => typeof w === 'string') : [],
    fidelityDisclaimer: typeof saved.fidelityDisclaimer === 'string' ? saved.fidelityDisclaimer : '',
    generatedAt: saved.generatedAt || null,
    model: saved.model || null,
    sourceNotesLength: typeof saved.sourceNotesLength === 'number' ? saved.sourceNotesLength : null,
    sourceContentHash: typeof saved.sourceContentHash === 'string' ? saved.sourceContentHash : null,
  };
}

/**
 * Has the Review changed since these Key Points were generated? Uses the
 * content hash when both sides have one (catches same-length edits);
 * falls back to the notes-length signal for Key Points saved before the
 * hash was stored. `currentHash` is lib/contentHash's hash of the notes.
 */
export function isKeyPointsStale(saved, notes, currentHash) {
  if (!saved) return false;
  if (saved.sourceContentHash && currentHash) return saved.sourceContentHash !== currentHash;
  return typeof saved.sourceNotesLength === 'number' && saved.sourceNotesLength !== (notes || '').length;
}

/**
 * Splits a leading "Term: explanation" label off a bullet so the term can be
 * bolded. Only short labels qualify (≤ 6 words, ≤ 48 chars, no sentence
 * punctuation) so an ordinary sentence containing a colon is left alone.
 */
export function splitLeadTerm(text) {
  if (typeof text !== 'string') return { lead: '', rest: text || '' };
  const i = text.indexOf(': ');
  if (i < 2 || i > 48) return { lead: '', rest: text };
  const lead = text.slice(0, i);
  if (/[.;!?]/.test(lead) || lead.split(/\s+/).length > 6) return { lead: '', rest: text };
  return { lead, rest: text.slice(i + 2) };
}

// ── Presentation helpers (display only — never change the stored text) ──

/**
 * The four legacy AI-analysis lists, as Key Points sections, so entries
 * analysed before Key Points existed render through the same component.
 * Text is passed through untouched; only the Red Flags list is marked as
 * red flags (as the old "Red Flags" box presented them).
 */
export const LEGACY_SECTIONS = [
  { key: 'keyLearningPoints', heading: 'Key Learning Points', emphasis: 'normal' },
  { key: 'highYield', heading: 'High Yield', emphasis: 'normal' },
  { key: 'clinicalPearls', heading: 'Clinical Pearls', emphasis: 'normal' },
  { key: 'redFlags', heading: 'Red Flags', emphasis: 'red_flag' },
];

export function legacyToSections(aiSections) {
  return LEGACY_SECTIONS
    .map(({ key, heading, emphasis }) => ({
      heading,
      bullets: (Array.isArray(aiSections?.[key]) ? aiSections[key] : [])
        .filter(x => typeof x === 'string' && x.trim())
        .map(text => ({ text: text.trim(), emphasis })),
    }))
    .filter(s => s.bullets.length > 0);
}

/**
 * High-yield markers only mean something when they're selective: if most
 * points in a set are flagged high-yield, marking every one of them just
 * adds noise, so none are marked (the flag stays in the data).
 */
export function highYieldIsSelective(sections) {
  const all = (sections || []).flatMap(s => s?.bullets || []);
  const hy = all.filter(b => b?.emphasis === 'high_yield').length;
  return hy > 0 && hy <= all.length * 0.5;
}

// Numbers worth catching the eye while scanning: values, ranges, comparisons
// and their units ("55-69", "> 3.5 g/day", "6.5 mEq/L", "15-30 minutes").
const UNIT = '(?:%|mg\\/dL|mmol\\/L|mEq\\/L|mmHg|g\\/dL|g\\/day|U\\/L|IU|bpm|mcg|µg|mg|kg|mL|cm|mm|g|L' +
  '|hours?|hrs?|days?|weeks?|wks?|months?|years?|yrs?|minutes?|mins?|seconds?|secs?)';
const NUMBER_RE = new RegExp(
  `(^|[^A-Za-z0-9.])((?:[<>≤≥]=?\\s?)?\\d+(?:\\.\\d+)?(?:\\s?(?:-|–|to)\\s?\\d+(?:\\.\\d+)?)?(?:\\s?${UNIT})?)(?![A-Za-z0-9])`, 'g');

/**
 * Splits text into plain and numeric runs, for light inline emphasis.
 * Concatenating the parts' text always gives back the input exactly.
 * @returns {Array<{text:string, number?:true}>}
 */
export function numberSegments(text) {
  const s = String(text || '');
  const out = [];
  let last = 0;
  NUMBER_RE.lastIndex = 0;
  for (let m; (m = NUMBER_RE.exec(s));) {
    const start = m.index + m[1].length;
    if (start > last) out.push({ text: s.slice(last, start) });
    out.push({ text: m[2], number: true });
    last = start + m[2].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.filter(p => p.text);
}

/**
 * Muted, coordinated accents for section headings — they only tell
 * sections apart (assigned by position, no clinical meaning). Each passes
 * WCAG AA (≥ 4.5:1) as heading text on its theme's card surface.
 */
const ACCENTS_LIGHT = ['#3d5a8a', '#2e6b66', '#6a4a7c', '#80602a', '#4a6a3c', '#8a4858'];
const ACCENTS_DARK = ['#9ab2da', '#8fc4bc', '#bea8d0', '#d6b47e', '#adc69c', '#dba0ae'];
export function sectionAccent(index, isDark) {
  const list = isDark ? ACCENTS_DARK : ACCENTS_LIGHT;
  return list[((index % list.length) + list.length) % list.length];
}

/**
 * The stored ai_sections.keyPoints record for a successful Key Points
 * generation (AIService.generateKeyPoints's result). One shape, used by the
 * entry page and by Add Entry's "Save + Key Points".
 */
export function keyPointsRecord(result) {
  return {
    content: result.keyPoints,
    generatedAt: result.generatedAt,
    model: result.model,
    sourceNotesLength: result.sourceNotesLength,
    sourceContentHash: result.sourceContentHash || null,
    fidelityWarnings: result.fidelity?.warnings || [],
    fidelityDisclaimer: result.fidelity?.disclaimer || '',
  };
}
