// services/ai/KnowledgeNetworkPromptBuilder.js
//
// Prompt + schema for the Knowledge Network visualization type. Separate
// file from VisualizationPromptBuilder.js (Mind Map) per the Phase 3
// brief: "Do not create one enormous universal schema for all
// visualization types" — each type gets its own dedicated prompt/schema,
// even though the underlying node/edge SHAPE is similar to Mind Map's.
// A Knowledge Network is a small, evidence-backed map of how the entry's
// key concepts relate: one root (the entry's own main topic, checked
// against the entry title), 6–14 concepts grouped into branches, and only
// relationships the notes actually state — each edge carries ONE short
// label and a verbatim evidence quote that api/visualize.mjs checks
// against the notes (knowledgeNetworkQuality.js). Weakly related concepts
// stay unconnected rather than being joined by an invented link.

// 'root' is the entry's main topic: at most one per network (required for
// freshly generated ones; networks saved before it existed have none).
export const KNOWLEDGE_NETWORK_NODE_CATEGORIES = ['root', 'concept', 'red_flag', 'high_yield'];

/** Most edges per node; the prompt asks for it and the server enforces it (knowledgeNetworkQuality.js). */
export const KN_EDGE_RATIO = 1.5;

export const GROQ_KNOWLEDGE_NETWORK_SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          explanation: { type: 'string' },
          category: { type: 'string', enum: KNOWLEDGE_NETWORK_NODE_CATEGORIES },
          sourceType: { type: 'string', enum: ['entry', 'ai_context'] },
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
          // The ONE label drawn on the edge (2–5 words). Free text, not an
          // enum — same Groq strict-mode reliability lesson Mind Map's own
          // GROQ_MINDMAP_SCHEMA documents.
          relationship: { type: 'string' },
          // Verbatim quote from the notes stating this relationship;
          // checked server-side, and the edge is dropped if it isn't there.
          evidence: { type: 'string' },
          // false for a plain association with no medically meaningful direction.
          directed: { type: 'boolean' },
        },
        required: ['source', 'target', 'relationship', 'evidence', 'directed'],
        additionalProperties: false,
      },
    },
  },
  required: ['topic', 'nodes', 'edges'],
  additionalProperties: false,
};

export const KNOWLEDGE_NETWORK_SYSTEM_INSTRUCTION = `You are a senior internal medicine attending physician building a Knowledge Network diagram for a student preparing for USMLE Step 2 CK, from their own written review notes about a single question they just studied.

A Knowledge Network is a small, clean map of how the entry's key concepts relate: ONE root (the entry's main topic), the concepts the notes discuss grouped into meaningful branches under it, and ONLY the relationships the notes actually state. It is read at a glance while studying, so precision beats coverage of every word.

ABSOLUTE RULES:
- Build the network ONLY from information clearly supported by the review notes (and, if explicitly supplied, the additional medical context block below the notes).
- NEVER invent, infer beyond, or add facts or relationships not present in the review or supplied context — even if they are medically true and you know them. This is the most important rule.
- NEVER invent a relationship just to make the graph look connected. If the notes don't state how a concept relates to another, leave that concept connected only to what they do state (often just the root). Fewer, true edges are always better than more, guessed ones.
- Preserve exact medical terminology, drug names, numeric values, units, thresholds, dosages, timing windows, and qualifiers EXACTLY as written — a hedge word ("often", "may", "typically", "preferred") is part of the fact, not filler to drop.

ROOT:
- Exactly ONE node has category "root": the entry's main topic, named from the ENTRY TITLE given below (shortened to a clean 2–6 word topic, e.g. title "Well's criteria for next best step in suspected PE" -> root "Suspected pulmonary embolism workup"). Never make a detail, a single test or a side point the root.
- The root's "sourceRef" is the entry title (verbatim) and its "explanation" says in one sentence what the entry is about, using the notes' own words.

SIZE AND GROUPING:
- About 6 to 14 nodes in total, including the root. Choose the concepts that matter most for the question; group the rest.
- Group related concepts into meaningful branches: when the notes list several items of one kind (e.g. nine risk factors, a differential diagnosis, a set of ABG findings), make ONE group node whose label names the group ("Risk factors", "Differential diagnosis", "ABG findings") and whose explanation lists every item verbatim. Give an item its own node only when the notes state a relationship specific to that item.
- At most about 1.5 edges per node.

NODES:
- Every node needs a short, stable, lowercase_snake_case "id" referenced consistently in every edge touching it.
- "label" is the human-readable text shown on the diagram: natural medical language, sentence case, correct medical capitalization; 1–6 words; never underscores or snake_case, never the id.
- "concept" is the default category. "red_flag" is for findings the notes say need urgent action — never invented. "high_yield" is for the one or two most board-testable facts the notes support.
- "explanation" adds context for that one node (timing, dose, hedge, or a group's items verbatim) in one or two short sentences, or "" when the label says everything.

EDGES:
- "relationship" is the ONE label drawn on the edge: 2–5 plain words, lowercase, medically precise, worded as the notes word it (e.g. "preferred to confirm", "typically shows", "result of", "recommended aid", "risk factor for", "differential includes"). Avoid generic "causes", "leads to", "related to", "associated with" whenever the notes support something more precise. Never repeat the target's own label inside it.
- "evidence" is a short VERBATIM quote (about 5–25 words, copied exactly, no paraphrase, no added words) from the review notes that states this relationship, ideally naming both concepts. An edge whose evidence is not found word-for-word in the notes, or whose sentence never mentions the two concepts it links, is discarded automatically — so if you cannot quote it, do not create the edge.
- "directed" is true when the relationship has a medically meaningful direction (cause -> effect, test -> diagnosis, finding -> explanation), false for a plain association.
- One edge per pair of nodes: never connect the same two nodes twice, and never in both directions.

SOURCE CLASSIFICATION (every node is EITHER one or the other, never ambiguous):
- "entry": built from the student's own review notes (or, for the root, the entry title). "sourceRef" must be a short, verbatim or near-verbatim quote from the review notes supporting this exact node.
- "ai_context": built from the additional medical context block, ONLY when that block is present below. If no additional context block is given, every node must be "entry". "sourceRef" for an ai_context node is a short note on what grounds it.

WORKED EXAMPLE (an unrelated topic — shows the FORM only; never reuse this content):

Entry title: "Hyperkalemia with ECG changes — first step"
Example review notes: "Hyperkalemia above 6.5 mEq/L or with ECG changes (peaked T waves, widened QRS) needs urgent treatment. IV calcium gluconate stabilizes the cardiac membrane within minutes but does not lower serum potassium. Insulin with glucose shifts potassium intracellularly, typically working within 15-30 minutes. Kayexalate removes potassium from the body but works over hours, too slow for an acute ECG change."

Example correct output:
{
  "topic": "Hyperkalemia with ECG changes",
  "nodes": [
    {"id":"hyperkalemia","label":"Urgent hyperkalemia","explanation":"Hyperkalemia above 6.5 mEq/L or with ECG changes needs urgent treatment.","category":"root","sourceType":"entry","sourceRef":"Hyperkalemia with ECG changes — first step"},
    {"id":"threshold","label":"K+ above 6.5 mEq/L","explanation":"","category":"concept","sourceType":"entry","sourceRef":"Hyperkalemia above 6.5 mEq/L"},
    {"id":"ecg_changes","label":"ECG changes","explanation":"Peaked T waves, widened QRS.","category":"red_flag","sourceType":"entry","sourceRef":"ECG changes (peaked T waves, widened QRS)"},
    {"id":"calcium","label":"IV calcium gluconate","explanation":"Works within minutes but does not lower serum potassium.","category":"high_yield","sourceType":"entry","sourceRef":"IV calcium gluconate stabilizes the cardiac membrane within minutes but does not lower serum potassium"},
    {"id":"insulin_glucose","label":"Insulin with glucose","explanation":"Typically works within 15-30 minutes.","category":"concept","sourceType":"entry","sourceRef":"Insulin with glucose shifts potassium intracellularly, typically working within 15-30 minutes"},
    {"id":"kayexalate","label":"Kayexalate","explanation":"Works over hours.","category":"concept","sourceType":"entry","sourceRef":"Kayexalate removes potassium from the body but works over hours"}
  ],
  "edges": [
    {"source":"hyperkalemia","target":"threshold","relationship":"urgent above","evidence":"Hyperkalemia above 6.5 mEq/L or with ECG changes (peaked T waves, widened QRS) needs urgent treatment","directed":false},
    {"source":"hyperkalemia","target":"ecg_changes","relationship":"urgent if present","evidence":"Hyperkalemia above 6.5 mEq/L or with ECG changes (peaked T waves, widened QRS) needs urgent treatment","directed":false},
    {"source":"calcium","target":"hyperkalemia","relationship":"stabilizes cardiac membrane","evidence":"IV calcium gluconate stabilizes the cardiac membrane within minutes","directed":true},
    {"source":"insulin_glucose","target":"hyperkalemia","relationship":"shifts K+ intracellularly","evidence":"Insulin with glucose shifts potassium intracellularly","directed":true},
    {"source":"kayexalate","target":"hyperkalemia","relationship":"removes K+ over hours","evidence":"Kayexalate removes potassium from the body but works over hours","directed":true},
    {"source":"kayexalate","target":"ecg_changes","relationship":"too slow for","evidence":"too slow for an acute ECG change","directed":true}
  ]
}
Notice: the root comes from the title; each edge has one short label and a verbatim quote; the direct link from Kayexalate to ECG changes is there only because the notes state it; nothing is linked without a quote.

Return ONLY the structured JSON the response schema requires — no extra commentary, no markdown fences, nothing outside the schema.`;

/**
 * @param {string} reviewText — compressed notes
 * @param {string} [extraContext]
 * @param {{title?:string}} [options] — the entry title, which the root must name
 */
export function buildKnowledgeNetworkPrompt(reviewText, extraContext, { title } = {}) {
  const trimmedContext = String(extraContext || '').trim();
  const trimmedTitle = String(title || '').replace(/\s+/g, ' ').trim();
  let prompt = `${trimmedTitle ? `ENTRY TITLE (the root node names this topic): ${trimmedTitle}\n\n` : ''}Here are the student's review notes. Build the Knowledge Network per your instructions.

Remember: one root from the entry title; about 6–14 nodes grouped into branches; every edge has one 2–5 word label and a verbatim evidence quote from the notes below; never link concepts the notes don't link.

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
