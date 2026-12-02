// services/ai/VisualizationPromptBuilder.js
//
// Prompt + schema for ONE visualization type so far: Mind Maps. Deliberately
// its own file, not an addition to PromptBuilder.js — per the Visual
// Learning architecture audit, generation for this feature stays separate
// from the existing six-section AI Analysis pipeline (PromptBuilder.js/
// ResponseParser.js/AISections.js) rather than sharing its prompt, schema,
// or parsing code. The two features happen to both call Groq, which is the
// ONLY thing they share (GroqService.js's transport — see its own header
// comment on why that's reuse, not coupling).
//
// Runs server-side only (imported by api/visualize.mjs), same as
// PromptBuilder.js's own GROQ_* exports, but unlike that file this one has
// no client-side reason to exist yet (no UI reads these constants), so
// nothing here needs to stay browser-bundle-safe the way PromptBuilder.js's
// LIMITS/FREE_TIER_LIMITS do.

export const VISUALIZATION_PROMPT_VERSION = 'v2';

export const SUPPORTED_VIZ_TYPES = ['mind_map'];

// Keep in sync with the GROQ_MINDMAP_SCHEMA enums below — these are
// re-checked independently in VisualizationValidator.js (never trust the
// schema alone: Groq's strict mode constrains what the MODEL can emit, but
// the validator is what actually enforces it on the way into the database).
export const MINDMAP_NODE_CATEGORIES = ['central_topic', 'branch', 'subtopic', 'red_flag', 'high_yield'];
export const MINDMAP_SOURCE_TYPES = ['entry', 'ai_context'];

// A reference vocabulary of common relationship words — deliberately NOT a
// schema `enum` anymore (see GROQ_MINDMAP_SCHEMA's own comment on why) and
// NOT enforced by VisualizationValidator.js either, and NOT injected into
// the prompt (every word of prompt here costs tokens/latency on every
// request — not worth it for a free-text field nothing downstream branches
// on). Kept exported only as documentation of the kind of label to expect,
// e.g. useful if a future renderer wants to recognize a few common ones for
// styling (an arrowhead variant for "causes" vs "part_of", say) without
// that being required for the diagram to render correctly either way.
export const MINDMAP_RELATIONSHIPS = [
  'causes', 'treats', 'prevents', 'diagnoses', 'is_a', 'part_of',
  'associated_with', 'contrasts_with', 'precedes', 'requires',
  'contraindicates', 'presents_with', 'related_to',
];

/**
 * The persona + rules, sent as Groq's system message — mirrors
 * PromptBuilder.js's GROQ_SYSTEM_INSTRUCTION in spirit (same model,
 * openai/gpt-oss-20b, needs the same explicit, example-driven guidance to
 * avoid generic filler — see that file's own comment on why), but scoped
 * to producing a graph instead of flat bullet lists, which is a strictly
 * harder structured-output task: every edge's source/target must resolve
 * to a real node id, so sloppiness here doesn't just read as generic, it
 * produces a diagram the validator has to reject outright.
 *
 * A WORKED EXAMPLE was added here after real-world testing surfaced two
 * compounding problems a purely rule-based prompt (the version below
 * before this fix) didn't solve: (1) hedged/qualified source language —
 * "proposed mechanism", "used with some success", a timing WINDOW rather
 * than a single value — was being flattened into confident, unqualified
 * statements, exactly the failure mode PromptBuilder.js's own
 * GROQ_SYSTEM_INSTRUCTION history already proved gpt-oss-20b needs a
 * concrete example (not just an abstract rule) to avoid; and (2) nodes
 * were sometimes dropped outright to keep the diagram small, discarding
 * real clinical content the review stated. The example below is an
 * unrelated topic, exactly like PromptBuilder.js's own DKA example —
 * NEVER reuse its content, it exists only to show the FORM: hedges kept
 * as hedges, a timing window kept as a window, nothing summarized away.
 *
 * Rewritten after a real diagram hid its symptoms and treatments inside
 * node explanations (the old prompt even said to "fold the extra detail
 * into that node's own explanation") and filed "cardiovascular collapse and
 * death" under Presentation: the rules now require one visible node per
 * fact, filing by clinical category (complications never under clinical
 * features), phases as sub-branches, and no duplicate concepts; the worked
 * example shows exactly that. diagramQuality.js's findHiddenDetails() checks
 * the output for lists hidden in explanations, and a diagram that still
 * hides them is rejected (the next provider tries) rather than saved.
 */
export const MINDMAP_SYSTEM_INSTRUCTION = `You are a senior internal medicine attending physician building a Mind Map study diagram for a student preparing for USMLE Step 2 CK, from their own written review notes. A good Mind Map shows every fact ON the map, as its own small branch, filed under the clinical category it truly belongs to, so the student can revise from the map at a glance without opening anything.

ABSOLUTE RULES:
- Use ONLY information clearly stated in the review notes (and, if present, the additional medical context block). NEVER add facts that are not there, even true ones. This is the most important rule.
- Preserve exact terminology, drug names, numbers, units, thresholds, doses, timing windows and qualifiers. A hedge ("may", "can", "proposed", "usually", "variable") is part of the fact: keep it.

ONE FACT PER NODE (never hide facts):
- Every individual symptom, sign, finding, cause, risk factor, test, lab value, drug, intervention, complication and outcome in the notes is its OWN node with a short label (1-6 words) naming that fact, e.g. "Tachycardia", "Atropine for bradycardia", "Lipase >3x ULN".
- When the notes list several items ("agitation, vomiting, tachycardia and seizures"), each item becomes its own child node. NEVER put a list of findings, symptoms, drugs or interventions inside one node's "explanation" — that hides them, and is the worst error you can make here.
- "explanation" adds context for THAT one node only (a timing, a dose, a hedge, why it matters), at most one short sentence. Use an empty string "" when the label already says everything.
- Completeness: every fact in the notes appears on the map. Never drop or merge facts to keep the map small; never pad it with facts the notes don't contain.

FILE EACH FACT UNDER ITS TRUE CLINICAL CATEGORY:
- Depth-1 "branch" nodes are the clinical categories the notes actually cover, named plainly, e.g. "Cause / exposure", "Mechanism", "Clinical features", "Diagnosis", "Management", "Complications", "Prognosis". Only categories with at least one fact under them.
- Place every fact by what it IS medically, not by where it sits in the notes: symptoms and signs → Clinical features; tests, criteria and lab values → Diagnosis; drugs, procedures and supportive measures → Management; organ failure, collapse, arrest, death and other serious consequences → Complications (or Prognosis), never under Clinical features or Presentation, even when the notes mention them in the same sentence.
- When the notes describe phases, stages, types or severity grades that each have their own features (e.g. an early and a late phase), make each phase a sub-branch ("subtopic") under the right category, with its own facts as children.
- Each concept appears exactly once. Never add a second node that restates another (e.g. "Biphasic timing" next to "Biphasic response"). "red_flag" and "high_yield" are tags you put ON the fact's own node, not extra copies of it.

CATEGORIES AND SHAPE:
- Exactly ONE "central_topic" node: the topic the notes are about.
- "branch": a depth-1 clinical category (above). "subtopic": a sub-group (a phase, a subtype) or a plain fact.
- "red_flag": a fact the notes mark as dangerous or needing urgent action. "high_yield": the most board-testable facts (specific, numeric, named). Use these on fact nodes instead of "subtopic" when they apply; none is fine if the notes support none.
- The map is a tree: every node except the central topic has exactly one parent edge (central → category → [sub-group →] fact).
- "id": short, unique lowercase_snake_case, used consistently in every edge. "label": natural medical language, sentence case, normal spaces, never an id or snake_case.
- Each edge: "relationship" is a short lowercase word or phrase (e.g. "has_feature", "treated_with", "can_progress_to"); "label" is usually "".
- "sourceType" "entry": "sourceRef" is a short quote (at most ~12 words) from the notes supporting that node, keeping any hedge word. "sourceType" "ai_context" only for facts from the additional context block, and only if that block is present; its "sourceRef" says what grounds it.

WORKED EXAMPLE (unrelated topic — shows the FORM only; never reuse its content):

Example notes: "Acute pancreatitis is most commonly caused by gallstones or alcohol. It presents with epigastric pain radiating to the back, nausea and vomiting. Diagnosis needs 2 of 3: characteristic pain, lipase >3x the upper limit of normal, or imaging findings. Treat with aggressive IV fluids, analgesia and early enteral feeding. It can progress to necrotizing pancreatitis or ARDS."

Example correct output:
{"centralTopic":"Acute pancreatitis","nodes":[
{"id":"central","label":"Acute pancreatitis","explanation":"","category":"central_topic","sourceType":"entry","sourceRef":"Acute pancreatitis"},
{"id":"causes","label":"Causes","explanation":"","category":"branch","sourceType":"entry","sourceRef":"most commonly caused by gallstones or alcohol"},
{"id":"gallstones","label":"Gallstones","explanation":"One of the two most common causes.","category":"high_yield","sourceType":"entry","sourceRef":"most commonly caused by gallstones"},
{"id":"alcohol","label":"Alcohol","explanation":"One of the two most common causes.","category":"subtopic","sourceType":"entry","sourceRef":"most commonly caused by gallstones or alcohol"},
{"id":"features","label":"Clinical features","explanation":"","category":"branch","sourceType":"entry","sourceRef":"presents with epigastric pain"},
{"id":"pain","label":"Epigastric pain radiating to the back","explanation":"","category":"high_yield","sourceType":"entry","sourceRef":"epigastric pain radiating to the back"},
{"id":"nausea","label":"Nausea","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"nausea and vomiting"},
{"id":"vomiting","label":"Vomiting","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"nausea and vomiting"},
{"id":"diagnosis","label":"Diagnosis: 2 of 3 criteria","explanation":"Any two of the three criteria below.","category":"branch","sourceType":"entry","sourceRef":"Diagnosis needs 2 of 3"},
{"id":"dx_pain","label":"Characteristic pain","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"characteristic pain"},
{"id":"lipase","label":"Lipase >3x upper limit of normal","explanation":"","category":"high_yield","sourceType":"entry","sourceRef":"lipase >3x the upper limit of normal"},
{"id":"imaging","label":"Imaging findings","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"or imaging findings"},
{"id":"management","label":"Management","explanation":"","category":"branch","sourceType":"entry","sourceRef":"Treat with aggressive IV fluids"},
{"id":"fluids","label":"Aggressive IV fluids","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"aggressive IV fluids"},
{"id":"analgesia","label":"Analgesia","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"analgesia"},
{"id":"feeding","label":"Early enteral feeding","explanation":"","category":"subtopic","sourceType":"entry","sourceRef":"early enteral feeding"},
{"id":"complications","label":"Complications","explanation":"","category":"branch","sourceType":"entry","sourceRef":"can progress to necrotizing pancreatitis or ARDS"},
{"id":"necrotizing","label":"Necrotizing pancreatitis","explanation":"Can progress to it.","category":"subtopic","sourceType":"entry","sourceRef":"can progress to necrotizing pancreatitis"},
{"id":"ards","label":"ARDS","explanation":"Can progress to ARDS.","category":"red_flag","sourceType":"entry","sourceRef":"can progress to necrotizing pancreatitis or ARDS"}],
"edges":[
{"source":"central","target":"causes","relationship":"caused_by","label":""},
{"source":"central","target":"features","relationship":"presents_with","label":""},
{"source":"central","target":"diagnosis","relationship":"diagnosed_by","label":""},
{"source":"central","target":"management","relationship":"treated_with","label":""},
{"source":"central","target":"complications","relationship":"can_progress_to","label":""},
{"source":"causes","target":"gallstones","relationship":"includes","label":""},
{"source":"causes","target":"alcohol","relationship":"includes","label":""},
{"source":"features","target":"pain","relationship":"has_feature","label":""},
{"source":"features","target":"nausea","relationship":"has_feature","label":""},
{"source":"features","target":"vomiting","relationship":"has_feature","label":""},
{"source":"diagnosis","target":"dx_pain","relationship":"criterion","label":""},
{"source":"diagnosis","target":"lipase","relationship":"criterion","label":""},
{"source":"diagnosis","target":"imaging","relationship":"criterion","label":""},
{"source":"management","target":"fluids","relationship":"includes","label":""},
{"source":"management","target":"analgesia","relationship":"includes","label":""},
{"source":"management","target":"feeding","relationship":"includes","label":""},
{"source":"complications","target":"necrotizing","relationship":"can_progress_to","label":""},
{"source":"complications","target":"ards","relationship":"can_progress_to","label":""}]}
Notice: every symptom, criterion, treatment and complication is its own visible node; nothing is listed inside an explanation; complications have their own branch, separate from clinical features; the hedge "can progress to" is kept. Do the same for the real notes below, whatever their topic.

Return ONLY the structured JSON the response schema requires — no extra commentary, no markdown fences, nothing outside the schema.`;

/**
 * Groq structured-output schema for a Mind Map — standard JSON Schema,
 * `strict: true` dialect (every object lists ALL of its own properties in
 * `required` and sets `additionalProperties: false`, exactly like
 * PromptBuilder.js's GROQ_RESPONSE_SCHEMA already does for the same
 * documented reason: Groq rejects the request outright otherwise).
 *
 * `relationship` is `type: 'string'` with NO `enum` — it was constrained
 * to MINDMAP_RELATIONSHIPS originally, which turned out to be a real
 * contributor to "Groq produced output that did not match the required
 * structure" (json_validate_failed): under strict-mode constrained
 * decoding, every enum on every one of potentially a dozen+ edges is
 * another place a close-but-not-exact word choice (the model picking a
 * reasonable synonym Groq didn't generate the constrained grammar for)
 * fails the WHOLE request, not just that one edge. `category` and
 * `sourceType` stay enums — those ARE load-bearing (rendering and the
 * ai_context safety check branch on them), a 5-value and 2-value set is
 * far less surface area than a 13-value one across every edge, and
 * relationship is purely a display label with nothing downstream keyed
 * to its exact value either way, so constraining it bought restyling
 * consistency at the cost of reliability — not a trade worth making.
 */
export const GROQ_MINDMAP_SCHEMA = {
  type: 'object',
  properties: {
    centralTopic: { type: 'string' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          explanation: { type: 'string' },
          category: { type: 'string', enum: MINDMAP_NODE_CATEGORIES },
          sourceType: { type: 'string', enum: MINDMAP_SOURCE_TYPES },
          sourceRef: { type: 'string' },
        },
        required: ['id', 'label', 'explanation', 'category', 'sourceType', 'sourceRef'],
        additionalProperties: false,
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          source: { type: 'string' },
          target: { type: 'string' },
          relationship: { type: 'string' },
          label: { type: 'string' },
        },
        required: ['source', 'target', 'relationship', 'label'],
        additionalProperties: false,
      },
    },
  },
  required: ['centralTopic', 'nodes', 'edges'],
  additionalProperties: false,
};

/**
 * Build the user turn. Mirrors PromptBuilder.js's own privacy discipline:
 * ONLY the review text (plus, only when the caller explicitly supplied it,
 * the extra context block) — never the entry's title, system, difficulty,
 * or images. `extraContext` is kept in its OWN clearly-delimited block
 * specifically so the model can honor the "ai_context nodes only from this
 * block" rule in MINDMAP_SYSTEM_INSTRUCTION; it is simply absent from the
 * prompt entirely when not supplied, which is what makes "additional
 * context must only be included when explicitly requested" true by
 * construction rather than by hoping the model notices an empty string.
 */
export function buildMindMapPrompt(reviewText, extraContext) {
  const trimmedContext = String(extraContext || '').trim();

  let prompt = `Here are the student's review notes. Build the Mind Map per your instructions.

Remember: every node must trace back to a specific statement below (or, only if present, the additional context block) — extract only what is actually there.

--- BEGIN REVIEW NOTES ---
${reviewText}
--- END REVIEW NOTES ---`;

  if (trimmedContext) {
    prompt += `

--- BEGIN ADDITIONAL MEDICAL CONTEXT (supplied separately by the user, NOT part of their review notes — nodes built from this block, and ONLY this block, must be marked sourceType "ai_context") ---
${trimmedContext}
--- END ADDITIONAL MEDICAL CONTEXT ---`;
  }

  return prompt;
}
