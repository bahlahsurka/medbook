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
//
// v3: cards are answerable at a glance. The model returns the answer and the
// reason separately (a phrase, then an optional short line), labels what each
// card tests so they come back in clinical order, and works from an example.
// What the prompt asks for is also checked here, because a prompt alone
// doesn't hold: over-long, yes/no and "this patient" cards give way to
// better ones, and a card with a number the notes don't contain is dropped.
//
// v4: no card may lean on the case in the notes ("this patient", "this
// condition"). It is studied weeks later, without the entry. The prompt says
// how to turn the case into a rule, and such a card is never accepted.
export const FLASHCARDS_PROMPT_VERSION = 'v5';

/** How many cards to ask for: about one per 250 characters of notes, 3–8. */
export function flashcardTarget(noteChars) {
  return Math.max(3, Math.min(8, Math.round((Number(noteChars) || 0) / 250)));
}

// What a card tests, in the order the cards are shown.
export const CARD_TYPES = ['clue', 'distinction', 'mechanism', 'test', 'treatment', 'complication', 'other'];

export const FLASHCARDS_SYSTEM_INSTRUCTION = `You write Anki-style flashcards for a student preparing for USMLE Step 2 CK, from the student's own review notes on one question. A good card takes five seconds: one short question, one short answer.

First pick the facts, then write one card for each.

Picking facts
- Use ONLY facts stated in the notes. Never add outside facts, even true ones. Keep hedges ("may", "proposed") as hedges.
- Pick what an exam question turns on: the clue that gives the diagnosis, what separates it from a look-alike, the mechanism behind a finding, the confirming test, a cut-off, the next best step, the treatment, a dangerous complication. Text the student highlighted (==…==) comes first.
- Skip background and obvious definitions.
- Every card tests a different fact. No rewording and no reversing of another card.
- If the notes hold fewer good facts than asked, return fewer cards.

Turning the case into a rule
- The notes often discuss one patient. The student will see the card weeks later without that case, so write the general rule the case teaches.
- Replace the patient with what matters about them: the named condition, or the two or three findings that decide the answer.
- Never write "this patient", "the patient", "this case", "this condition", "this drug", "this finding", he or she, in any field. If you can't say what "this" is, skip the fact.
- Example (style only). Bad: "What is the next step for this patient?" Good: "Suspected testicular torsion: next step?"

front
- One question, at most 15 words, with exactly one right answer.
- It must make sense alone: name the disease, drug or situation in the question itself.
- Use the fewest words. "Risk factor for gout?", not "Which patient factor listed increases the risk of gout?" Never say "listed" or "mentioned".
- Never yes/no. Never "What are the features of…", "List…", "Explain…" or two questions in one.

back
- Only the answer, at most 10 words: a name, a number, a step or a short phrase. Not a full sentence, and don't repeat the question.
- At most three items. Split a longer list into separate cards.

why
- Leave it "" on most cards. A name, number, risk factor or list that answers the question is complete by itself.
- Fill it only when the notes give the mechanism or reason and knowing it helps recall the answer, at most 12 words.
- Never restate the answer, give examples, or comment on the notes ("noted as a cause").

type: clue (findings to diagnosis), distinction (from a look-alike), mechanism, test, treatment (any management step), complication, other.

Copy numbers, units, doses and drug names exactly as written.

Example of the style only. Never use its facts.
Notes: Primary hyperaldosteronism causes hypertension with hypokalemia and metabolic alkalosis because aldosterone wastes K+ and H+. Screen with the aldosterone-renin ratio. Unilateral adenoma: adrenalectomy. Bilateral hyperplasia: spironolactone.
Bad: front "What are the features and management of primary hyperaldosteronism?", back "It presents with hypertension, hypokalemia and metabolic alkalosis, is screened for with the aldosterone-renin ratio and is treated with surgery or spironolactone."
Good:
- clue | "Hypertension with hypokalemia and metabolic alkalosis suggests which diagnosis?" | "Primary hyperaldosteronism" | "Aldosterone wastes K+ and H+"
- test | "Screening test for primary hyperaldosteronism?" | "Aldosterone-renin ratio" | ""
- treatment | "Primary hyperaldosteronism from a unilateral adenoma: treatment?" | "Adrenalectomy" | ""
- treatment | "Primary hyperaldosteronism from bilateral hyperplasia: treatment?" | "Spironolactone" | ""

Return only the JSON the schema requires.`;

export function buildFlashcardsPrompt(reviewText, target) {
  return `Write up to ${target} flashcards from these review notes.

--- BEGIN REVIEW NOTES ---
${reviewText}
--- END REVIEW NOTES ---

Before you answer, read each front as if you had never seen these notes. If it leans on the case ("this patient", "this condition"), rewrite it to name the condition or findings.`;
}

export const FLASHCARDS_SCHEMA = {
  type: 'object',
  properties: {
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: CARD_TYPES },
          front: { type: 'string' },
          back: { type: 'string' },
          why: { type: 'string' },
        },
        required: ['type', 'front', 'back', 'why'],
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
    .split(' ').map(w => w.replace(/\.+$/, '')).filter(w => w && !STOP.has(w)));
}
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0; a.forEach(w => { if (b.has(w)) n++; });
  return n / Math.min(a.size, b.size);
}

/**
 * Whether two cards ask about the same fact: the same question, or a mostly
 * repeated one with a mostly repeated answer. Short questions often differ
 * by one word that matters ("… in pregnancy?"), so the answers must agree too.
 */
export function isSameFact(a, b) {
  const fa = words(a.front), fb = words(b.front);
  const same = overlap(fa, fb);
  if (same === 1 && fa.size === fb.size) return true;
  if (overlap(words(a.back), words(b.back)) < 0.5) return false;
  return same >= 0.8 || overlap(words(`${a.front} ${a.back}`), words(`${b.front} ${b.back}`)) >= 0.85;
}

const CASE_NOUNS = 'case|vignette|scenario|question|stem|passage|note|notes|man|woman|boy|girl|child|infant|newborn|neonate|baby|person|individual'
  + '|presentation|picture|condition|disease|disorder|syndrome|diagnosis|drug|medication|agent|treatment|therapy|test|result|results|finding|findings|symptom|symptoms|lesion|mass|tumou?r|infection|organism';
const CASE_BOUND = [
  /\b(this|that|the|our)\s+([\w-]+\s+)?patient\b/i,
  new RegExp(`\\b(this|these|that|those|above|given)\\s+(${CASE_NOUNS})\\b`, 'i'),
  /\bthe (vignette|scenario|question stem|passage|notes?)\b/i,
  /\b(listed|mentioned|as stated)\b/i,
  /\bhere\b|\b(was|were) (found|noted)\b|\bconstellation of findings\b/i,
  /\b([Hh]e|[Ss]he)\b/, // not HE (hepatic encephalopathy)
];
/** Whether the text only makes sense next to the case it was written from. */
export const isCaseBound = (text) => CASE_BOUND.some(re => re.test(String(text || '')));

/**
 * Whether a deck card is worth replacing with this new one: the same fact, or
 * an old "this patient" card with the same answer (its question can't be
 * compared, because it never said what it was about).
 */
export function isRewordingOf(card, old) {
  return isSameFact(card, old)
    || (isCaseBound(old.front) && overlap(words(card.back.split('\n')[0]), words(old.back.split('\n')[0])) >= 0.8);
}

/** Drops empty cards and any that repeat an earlier one; caps the total. */
export function dedupeFlashcards(cards, max = 12) {
  const kept = [];
  for (const c of Array.isArray(cards) ? cards : []) {
    const front = typeof c?.front === 'string' ? c.front.replace(/==/g, '').trim() : '';
    const back = typeof c?.back === 'string' ? c.back.replace(/==/g, '').trim() : '';
    if (!front || !back) continue;
    if (!kept.some(k => isSameFact(k, { front, back }))) kept.push({ front, back });
    if (kept.length >= max) break;
  }
  return kept;
}

/**
 * Re-generate keeps the cards the student edited, first, and leaves out new
 * ones that would repeat them. Everything else is replaced.
 */
export function mergeRegenerated(current, fresh) {
  const mine = (current || []).filter(c => c.edited);
  return [...mine, ...(fresh || []).filter(c => !mine.some(m => isSameFact(m, c)))];
}

const count = (s) => s.split(/\s+/).filter(Boolean).length;
const numbersIn = (s) => String(s).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) || [];
const VIGNETTE_AGE = /\b\d+[- ]year[- ]old\b/i;
// Reasons that say nothing: examples, or remarks about the notes themselves.
const FILLER = /\b(examples?|e\.g|such as|noted|listed|mentioned|stated|described|notes?|high[- ]yield|commonly tested)\b/i;
const WHY_HELPS = ['treatment', 'test', 'clue', 'distinction', 'complication', 'mechanism'];
const YES_NO = /^(is|are|was|were|does|do|did|can|could|should|has|have|will|would)\b/i;
const isWeak = (c) => count(c.front) > 20 || count(c.back) > 14 || YES_NO.test(c.front)
  || VIGNETTE_AGE.test(c.front) || (c.front.match(/\?/g) || []).length > 1;

/**
 * Parses a model answer into finished cards, in clinical order: the answer,
 * then the reason on its own line. `notes` is the text the cards came from.
 * Throws on an unusable answer.
 */
export function parseFlashcards(raw, max, notes) {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  let obj;
  try { obj = JSON.parse(text); } catch { const e = new Error('Malformed flashcards JSON'); e.kind = 'invalid_output'; throw e; }
  const list = Array.isArray(obj) ? obj : obj?.flashcards;
  if (!Array.isArray(list)) { const e = new Error('No flashcards array'); e.kind = 'invalid_output'; throw e; }

  const known = notes == null ? null : new Set(numbersIn(notes));
  const grounded = (s) => !known || numbersIn(s).every(n => known.has(n));
  const info = new Map();
  for (const c of list) {
    if (typeof c?.front !== 'string' || typeof c?.back !== 'string') continue;
    const front = c.front.replace(/==/g, '').trim();
    if (!info.has(front)) info.set(front, c);
  }
  const cards = dedupeFlashcards(list, Infinity).filter(c => grounded(`${c.front} ${c.back}`) && !isCaseBound(c.front) && !isCaseBound(c.back));
  // Weak cards only fill in when there are fewer than three good ones.
  const good = cards.filter(c => !isWeak(c));
  const spare = cards.filter(isWeak).slice(0, Math.max(0, 3 - good.length));
  const rank = (c) => { const i = CARD_TYPES.indexOf(info.get(c.front)?.type); return i < 0 ? CARD_TYPES.length : i; };
  const chosen = cards.filter(c => good.includes(c) || spare.includes(c)).slice(0, max)
    .sort((a, b) => rank(a) - rank(b));

  // Most answers stand alone: a reason is kept only when it adds something,
  // and on at most a third of the cards, where knowing why helps most.
  const reason = new Map();
  for (const c of chosen) {
    const w = info.get(c.front)?.why;
    const why = typeof w === 'string' ? w.replace(/==/g, '').trim() : '';
    if (why && count(why) <= 18 && !FILLER.test(why) && !isCaseBound(why) && grounded(why)
      && overlap(words(why), words(`${c.front} ${c.back}`)) < 0.6) reason.set(c, why);
  }
  const helps = (c) => { const i = WHY_HELPS.indexOf(info.get(c.front)?.type); return i < 0 ? WHY_HELPS.length : i; };
  const kept = new Set([...reason.keys()].sort((a, b) => helps(a) - helps(b)).slice(0, Math.ceil(chosen.length / 3)));
  return chosen.map(c => ({ front: c.front, back: kept.has(c) ? `${c.back}\n${reason.get(c)}` : c.back }));
}

/**
 * The parser for one request. When case-bound cards had to be thrown out and
 * fewer than three are left, the answer is refused once so the next model
 * writes a proper set; `best()` is what to fall back on if none does.
 */
export function flashcardsParser(max, notes) {
  let best = [];
  let refused = false;
  const invalid = (msg) => { const e = new Error(msg); e.kind = 'invalid_output'; return e; };
  const parse = (raw) => {
    const cards = parseFlashcards(raw, max, notes);
    if (cards.length > best.length) best = cards;
    if (!best.length) throw invalid('No usable flashcards');
    const lost = !refused && cards.length < 3 && JSON.parse(String(raw).replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/, ''))
      .flashcards?.some(c => isCaseBound(c?.front) || isCaseBound(c?.back));
    if (lost) { refused = true; throw invalid('Cards depend on the case in the notes'); }
    return best;
  };
  return { parse, best: () => best };
}
