// services/ai/KnowledgeNetworkPromptBuilder.js
//
// Prompt + schema for the Knowledge Network visualization type. Separate
// file from VisualizationPromptBuilder.js (Mind Map) per the Phase 3
// brief: "Do not create one enormous universal schema for all
// visualization types" — each type gets its own dedicated prompt/schema,
// even though the underlying node/edge SHAPE is similar to Mind Map's.
// A Knowledge Network is a small, evidence-backed map of how the entry's
// key concepts relate: one root (the entry's own main topic, checked
// against the entry title), 5–12 boxes that each teach a fact, and only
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

WHAT THE STUDENT SEES:
- Every node is drawn as a box with its "label" in bold and its "explanation" directly underneath. The student revises by reading the boxes alone, without tapping anything. So every box must TEACH one fact worth remembering: what to do, what it shows, when, how much, or how to tell it apart.
- Test each box: if a student read only this box the night before the exam, would they learn something? If it only announces a topic, rewrite it with the actual fact or remove it.

ROOT:
- Exactly ONE node has category "root": the entry's main topic, named from the ENTRY TITLE given below, 2–8 words, and it must use the title's own key term (e.g. title "Well's criteria for next best step in suspected PE" -> root "Suspected PE: confirm with CT angiography"). Never make a side point the root.
- The root's "sourceRef" is the entry title (verbatim). Its "explanation" is the entry's single most important takeaway (the answer the student must remember) in one sentence, using the notes' own words.

SIZE AND GROUPING:
- About 5 to 12 nodes in total, including the root. Choose the facts that matter most for answering an exam question; leave out minor ones.
- When the notes list several items of one kind (risk factors, a differential, a set of findings), make ONE node for the group and list the items in its explanation, separated by commas. Give an item its own node only when the notes state something specific about that item.
- Connect every branch to the root or to another concept whenever a sentence in the notes supports it. At most about 1.5 edges per node.

NODES:
- Every node needs a short, stable, lowercase_snake_case "id" referenced consistently in every edge touching it.
- "label" is the bold line: 2–8 words, sentence case, natural medical language. Name the specific finding, test, drug or condition TOGETHER WITH its deciding detail whenever the notes give one:
  - "X-ray purpose" -> "X-ray looks for bone infection or gas"
  - "Sepsis signs" -> "Fever or low blood pressure suggests sepsis"
  - "Calcium" -> "IV calcium protects the heart first"
  - "ABG findings" -> "ABG: respiratory alkalosis, wide A-a gradient"
  (These show the style only. Take every fact from the notes, never from these examples.)
- NEVER use a label that only names a topic, such as anything ending in "purpose", "role", "importance", "overview", "considerations" or "details". A plain group name ("Risk factors for foot infection") is allowed only when the explanation lists the items.
- Never use underscores or snake_case in a label, never the id, and never add a number or count the notes don't state.
- "explanation" is the line under the label: at most about 20 words, the specifics that complete the fact (threshold, dose, timing, hedge, why, or a group's items verbatim). It must ADD information, never repeat the label. Use "" when the label already says everything.
- "concept" is the default category. "red_flag" is for findings the notes say need urgent action — never invented. "high_yield" is for the one or two most board-testable facts the notes support.

EDGES:
- "relationship" is the ONE label drawn on the edge: 2–5 plain words, lowercase, medically precise, worded as the notes word it (e.g. "preferred to confirm", "typically shows", "result of", "recommended aid", "risk factor for", "differential includes"). Avoid generic "causes", "leads to", "related to", "associated with" whenever the notes support something more precise. Never repeat the target's own label inside it. Read "source, relationship, target" aloud: it must be a true, sensible statement.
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
    {"id":"hyperkalemia","label":"Hyperkalemia with ECG changes is urgent","explanation":"Treat urgently above 6.5 mEq/L or with ECG changes.","category":"root","sourceType":"entry","sourceRef":"Hyperkalemia with ECG changes — first step"},
    {"id":"ecg_changes","label":"ECG: peaked T waves, widened QRS","explanation":"Either one means urgent treatment.","category":"red_flag","sourceType":"entry","sourceRef":"ECG changes (peaked T waves, widened QRS) needs urgent treatment"},
    {"id":"calcium","label":"IV calcium gluconate stabilizes the heart","explanation":"Works within minutes but does not lower serum potassium.","category":"high_yield","sourceType":"entry","sourceRef":"IV calcium gluconate stabilizes the cardiac membrane within minutes but does not lower serum potassium"},
    {"id":"insulin_glucose","label":"Insulin with glucose shifts potassium into cells","explanation":"Typically works within 15-30 minutes.","category":"concept","sourceType":"entry","sourceRef":"Insulin with glucose shifts potassium intracellularly, typically working within 15-30 minutes"},
    {"id":"kayexalate","label":"Kayexalate removes potassium, but slowly","explanation":"Works over hours, too slow for an acute ECG change.","category":"concept","sourceType":"entry","sourceRef":"Kayexalate removes potassium from the body but works over hours"}
  ],
  "edges": [
    {"source":"hyperkalemia","target":"ecg_changes","relationship":"urgent if present","evidence":"Hyperkalemia above 6.5 mEq/L or with ECG changes (peaked T waves, widened QRS) needs urgent treatment","directed":false},
    {"source":"calcium","target":"hyperkalemia","relationship":"protects the heart in","evidence":"IV calcium gluconate stabilizes the cardiac membrane within minutes","directed":true},
    {"source":"insulin_glucose","target":"hyperkalemia","relationship":"works in minutes for","evidence":"Insulin with glucose shifts potassium intracellularly","directed":true},
    {"source":"kayexalate","target":"hyperkalemia","relationship":"works over hours for","evidence":"Kayexalate removes potassium from the body but works over hours","directed":true},
    {"source":"kayexalate","target":"ecg_changes","relationship":"too slow for","evidence":"too slow for an acute ECG change","directed":true}
  ]
}
Notice: every box teaches a fact on its own; the root comes from the title; each edge has one short label and a verbatim quote; the direct link from Kayexalate to ECG changes is there only because the notes state it; nothing is linked without a quote.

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

Remember: one root from the entry title; about 5–12 boxes, each teaching a fact from the notes (never just a topic name); every edge has one 2–5 word label and a verbatim evidence quote from the notes below; never link concepts the notes don't link.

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
