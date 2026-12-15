// Flashcards from one entry's review notes — the only thing the entry's
// "Generate flashcards" button needs.
//
// This replaces the old six-section analysis prompt (keyLearningPoints,
// highYield, clinicalPearls, redFlags, relatedTopics + flashcards) that the
// button used to run: ~1.8k tokens of instructions and worked examples,
// "no fixed count" on every section, Groq at high reasoning with a 32k
// answer budget, and a separate older prompt for Gemini — slow, costly,
// long and repetitive, for five sections the entry page no longer shows
// (Key Points is its own feature). Now: one short prompt for every
// provider, a card count scaled to the note, and near-duplicates removed.
export const FLASHCARDS_PROMPT_VERSION = 'v2';

/** How many cards to ask for: about one per 250 characters of notes, 3–10. */
export function flashcardTarget(noteChars) {
  return Math.max(3, Math.min(10, Math.round((Number(noteChars) || 0) / 250)));
}

export const FLASHCARDS_SYSTEM_INSTRUCTION = `You write Anki-style flashcards for a student preparing for USMLE Step 2 CK, from the student's own review notes on one question.

Rules:
- Use ONLY facts stated in the notes. Never add outside facts, even true ones. Keep hedges ("may", "proposed") as hedges.
- One card = one testable fact: a diagnosis clue, a threshold or number, a mechanism step, a next best step, a drug and why, or a distinguishing feature.
- Prefer the facts most likely to be tested and the student's highlighted text (==…==).
- Every card tests something different. No two cards may ask about the same fact, even worded differently. No card that is just the reverse of another.
- Front: a specific question, at most 20 words. Not yes/no. Not "What is X?" when a more clinical question fits.
- Back: the answer first, at most 25 words; add a short "because …" only when the notes give the reason.
- Copy numbers, units, doses and drug names exactly as written.
- Fewer good cards beat more weak ones. If the notes support fewer cards than asked, return fewer.

Return only the JSON the schema requires.`;

export function buildFlashcardsPrompt(reviewText, target) {
  return `Write up to ${target} flashcards from these review notes.

--- BEGIN REVIEW NOTES ---
${reviewText}
--- END REVIEW NOTES ---`;
}

export const FLASHCARDS_SCHEMA = {
  type: 'object',
  properties: {
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
        additionalProperties: false,
      },
    },
  },
  required: ['flashcards'],
  additionalProperties: false,
};

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'is', 'are', 'what', 'which', 'for', 'to', 'and', 'or', 'with', 'on', 'by', 'does', 'do', 'how', 'why', 'when', 'patient', 'patients']);
function words(s) {
  return new Set(String(s || '').toLowerCase().replace(/==/g, '').replace(/[^a-z0-9.%<>≥≤+-]+/g, ' ')
    .split(' ').filter(w => w && !STOP.has(w)));
}
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0; a.forEach(w => { if (b.has(w)) n++; });
  return n / Math.min(a.size, b.size);
}

/**
 * Trims and de-duplicates cards: drops empty ones, and any card whose
 * question — or whose question and answer together — mostly repeats an
 * earlier card's. Keeps the first of each, caps the total.
 */
export function dedupeFlashcards(cards, max = 12) {
  const kept = [];
  for (const c of Array.isArray(cards) ? cards : []) {
    const front = typeof c?.front === 'string' ? c.front.replace(/==/g, '').trim() : '';
    const back = typeof c?.back === 'string' ? c.back.replace(/==/g, '').trim() : '';
    if (!front || !back) continue;
    const fw = words(front), aw = words(`${front} ${back}`);
    const dup = kept.some(k => overlap(fw, k.fw) >= 0.8 || overlap(aw, k.aw) >= 0.85);
    if (!dup) kept.push({ front, back, fw, aw });
    if (kept.length >= max) break;
  }
  return kept.map(({ front, back }) => ({ front, back }));
}

/** Parses a model answer into de-duplicated cards; throws on an unusable answer. */
export function parseFlashcards(raw, max) {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  let obj;
  try { obj = JSON.parse(text); } catch { const e = new Error('Malformed flashcards JSON'); e.kind = 'invalid_output'; throw e; }
  const list = Array.isArray(obj) ? obj : obj?.flashcards;
  if (!Array.isArray(list)) { const e = new Error('No flashcards array'); e.kind = 'invalid_output'; throw e; }
  return dedupeFlashcards(list, max);
}
