// api/visualize.mjs
//
// Visual Learning backend: generates an interactive diagram (one of six
// types — see visualizationRegistry.js) from an entry's Review text via
// Groq. Deliberately its own endpoint, not an addition to api/analyze.mjs —
// same separation VisualizationPromptBuilder.js/VisualizationValidator.js
// already keep from the AI Analysis pipeline. The only thing genuinely
// shared with analyze.mjs is GroqService.js's transport (auth header,
// retry/backoff, error-kind mapping) — the prompt, schema, validation,
// caching, and database model here are all new and independent, so this
// feature can never accidentally corrupt or depend on entries.ai_sections /
// the flashcards pipeline.
//
// Everything below this header is type-agnostic by design: it dispatches
// on vizType through visualizationRegistry.js's lookup table (buildPrompt/
// systemInstruction/schema/schemaName/validate/isRealDiagram/
// extractCoveragePairs) rather than branching per type inline, so adding a
// 7th visualization type later means adding one entry to that registry —
// nothing in this file needs to change.
//
// Differs from api/analyze.mjs in one deliberate way: analyze.mjs trusts
// whatever reviewText the client sends. This endpoint does NOT — it takes
// only an entryId and fetches entry.notes itself, server-side, through a
// Supabase client scoped to the caller's own access token (so Postgres RLS
// — "Users see own entries" — is the actual enforcer of ownership, not an
// app-level string comparison alone). A client could lie about entryId
// belonging to it; RLS silently returns no row either way, which this
// handler treats as 404 regardless of WHY no row came back (wrong id,
// someone else's entry — never leak which).
//
// GROQ_API_KEY stays exactly where api/analyze.mjs already keeps it:
// server-side only, no REACT_APP_ prefix, read once inside GroqService.js.
// Nothing new here changes that.

import { createClient } from '@supabase/supabase-js';
import { allowAI } from '../src/services/ai/dailyLimit.js';
import { runAI, AIRouteError, statusForRouteKind, LONG_NOTE_CHARS } from '../src/services/ai/aiRouter.js';
import { compressNotesForAI, withHighlightInstruction } from '../src/services/ai/noteCompression.js';
import { computeContentHash } from '../src/services/ai/contentHash.js';
import { normalizeGraphDiagram, checkDiagramQuality, findHiddenDetails } from '../src/services/ai/diagramQuality.js';
import { refineKnowledgeNetwork, findVagueNodes } from '../src/services/ai/knowledgeNetworkQuality.js';
import { findUncoveredStatements, SOURCE_COVERAGE_DISCLAIMER } from '../src/services/ai/sourceCoverage.js';
import { SUPPORTED_VIZ_TYPES, getVisualizationDefinition } from '../src/services/ai/visualizationRegistry.js';
import { unwrapGraphData, toVisualizationResponseShape } from '../src/services/ai/visualizationStorage.js';

// Same floor api/analyze.mjs enforces on the same underlying field
// (entry.notes) — a Review too short to meaningfully analyze is equally
// too short to meaningfully diagram.
const MIN_NOTES_LENGTH = 40;

// The mind-map correction pass (see below) only runs while there is time
// for it inside the 60 s function limit; otherwise the first diagram is saved.
const CORRECTION_DEADLINE_MS = 50_000;
const CORRECTION_MIN_MS = 12_000;

// Reusable "someone else is already generating this" response — kept as
// one function since it's returned from two different call sites below
// (an in-progress claim found on first look, and a 23505 insert race).
function inProgressResponse(res) {
  return res.status(409).json({
    error: 'This visualization is already being generated for this entry — please wait a few seconds and try again.',
    kind: 'in_progress',
  });
}

// How long an unfinished "claim" row (graph_data still {}) is trusted to
// mean "actively generating" rather than "abandoned after a failure" — see
// the claim/dedup block below. Comfortably longer than this endpoint's own
// realistic worst case after the 'medium' reasoning-effort and adaptive
// token-budget changes, short enough that a genuinely abandoned claim
// doesn't block retries for long. Shared across all six types — none of
// them have a reason to need a different value.
// 65 s: longer than the whole provider chain may take (aiRouter.js stops at
// 55 s inside the 60 s function limit), so a live claim is never mistaken
// for an abandoned one.
const CLAIM_STALE_MS = 65_000;

// Maps a transport/validation-level failure to an HTTP status the client
// can react to sensibly — same vocabulary api/analyze.mjs's statusForKind
// uses for the kinds they share (quota/auth/config/overloaded), plus a few
// specific to this endpoint.
function statusForKind(kind) {
  switch (kind) {
    case 'validation': return 400;
    case 'not_found': return 404;
    case 'in_progress': return 409;
    case 'quota': return 429;
    case 'rate_tpm': return 429;
    case 'auth': return 401;
    case 'config': return 500;
    case 'overloaded': return 503;
    case 'invalid_diagram': return 502;
    default: return 502; // network / truncated / empty / api / invalid_output
  }
}

// Clear, plain-language copy per failure kind for the client to show
// as-is — api/analyze.mjs's own `error` message was already written to be
// shown directly (never a raw Groq string), and this keeps that same
// discipline explicit in one place rather than trusting every call site to
// phrase its own message well. Never includes an API key, a model
// identifier string from Groq's internals beyond MODEL (already public
// via activeModel()), or any part of a raw provider response body.
const USER_MESSAGE_FOR_KIND = {
  // Never a provider's own error text — aiRouter.js logs that server-side.
  invalid_output: 'The AI had trouble structuring this diagram. Please try again.',
  api: 'Something went wrong generating this diagram. Please try again.',
  config: 'Visual Learning isn’t set up yet.',
  in_progress: 'This visualization is already being generated for this entry — please wait a few seconds and try again.',
};
function userMessageFor(kind, fallback) {
  return USER_MESSAGE_FOR_KIND[kind] || fallback;
}

// Not a medical claim, just an accurate description of what the 200 response
// below actually guarantees — included in the payload itself (not just a
// code comment) so nothing downstream can forget it or silently drop it.
// See VisualizationValidator.js's own header comment for the full reasoning.
const STRUCTURAL_VALIDATION_DISCLAIMER =
  'This diagram has passed structural validation only (unique node ids, valid edge references, required fields present). ' +
  'It has NOT been checked for medical correctness — treat it as an organization of the source review, not a verified-accurate ' +
  'reference, and note that any node/edge marked with "ai_context" provenance came from supplementary context, not the review itself.';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token', kind: 'auth' });

  const supabaseUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

  // One client, scoped to the CALLER's own access token (not the service
  // role) — every read/write below goes through this, so Postgres RLS
  // ("Users see/insert/update own ...") is what actually enforces
  // ownership end to end, exactly like every client-side Supabase call in
  // this app already relies on, just moved server-side for this one field
  // (entry.notes) that must not be trusted from the client directly.
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

  const { data: { user }, error: authErr } = await userClient.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session', kind: 'auth' });

  const { entryId, vizType, extraContext, regenerate } = req.body || {};

  if (typeof entryId !== 'string' || !entryId.trim()) {
    return res.status(400).json({ error: 'entryId is required.', kind: 'validation' });
  }
  if (typeof vizType !== 'string' || !SUPPORTED_VIZ_TYPES.includes(vizType)) {
    return res.status(400).json({
      error: `vizType must be one of: ${SUPPORTED_VIZ_TYPES.join(', ')}.`,
      kind: 'validation',
    });
  }
  // Looked up once, used for every type-specific step below (prompt,
  // schema, validator, "is this a real diagram" check, coverage pair
  // extraction) — see visualizationRegistry.js's own header for why this
  // table exists instead of a six-way if/else repeated at each step.
  const vizDef = getVisualizationDefinition(vizType);
  const trimmedExtraContext = String(extraContext || '').trim();
  const wantsRegenerate = regenerate === true;

  // ---- Fetch the entry server-side — never trust client-supplied notes.
  // A row coming back at all already means this user owns it (RLS), but
  // the explicit check below makes that guarantee legible in this code,
  // not just implicit in a policy defined elsewhere. ----
  const { data: entry, error: entryErr } = await userClient
    .from('entries')
    .select('id, user_id, title, notes, highlights')
    .eq('id', entryId)
    .maybeSingle();

  if (entryErr || !entry || entry.user_id !== user.id) {
    // Same response whether the id is simply wrong or belongs to someone
    // else — never confirm another user's entry exists.
    return res.status(404).json({ error: 'Entry not found.', kind: 'not_found' });
  }

  const notes = String(entry.notes || '').trim();
  if (!notes) {
    return res.status(400).json({ error: 'This entry has no Review text to build a diagram from.', kind: 'validation' });
  }
  if (notes.length < MIN_NOTES_LENGTH) {
    return res.status(400).json({ error: 'The Review is too short to diagram meaningfully. Write a bit more first.', kind: 'validation' });
  }

  const contentHash = computeContentHash(notes, trimmedExtraContext);

  // ---- Cache check: same entry + type + hash means the source content
  // hasn't changed since this was last generated — return it as-is, no
  // Groq call. entry_visualizations has at most ONE row per (entry_id,
  // viz_type) (its own unique constraint), so a hash MISMATCH on that one
  // row means the Review was edited since — this is the stale-cache case,
  // and it falls straight through to generation below without needing a
  // separate "is this stale" flag anywhere. `regenerate: true` is the only
  // thing that skips an otherwise-valid, up-to-date cache hit. ----
  const { data: existing, error: existingErr } = await userClient
    .from('entry_visualizations')
    .select('*')
    .eq('entry_id', entryId)
    .eq('viz_type', vizType)
    .maybeSingle();

  if (existingErr) {
    console.error(`[visualize] existing-diagram lookup failed: ${existingErr.message}`);
    return res.status(502).json({ error: 'Something went wrong. Please try again.', kind: 'api' });
  }

  // Phase 4: `existing.graph_data` may be the empty claim sentinel, a raw
  // diagram (legacy or freshly generated, never edited), or a Phase 4
  // envelope ({original, current, edited} — see visualizationStorage.js)
  // once a user has saved an edit for this entry+type. unwrapGraphData()
  // is what lets every check below ignore which shape it's looking at and
  // just ask about the CURRENT diagram, exactly as before Phase 4.
  const existingCurrent = existing ? unwrapGraphData(existing.graph_data).current : null;

  const existingIsReal = !!existing && vizDef.isRealDiagram(existingCurrent);
  // A saved diagram is returned as-is unless the user explicitly asked to
  // regenerate — including when the Review changed since (hash mismatch):
  // then it's returned flagged `stale`, never silently regenerated, since a
  // regenerate replaces the saved diagram and any of the user's edits.
  if (existingIsReal && !wantsRegenerate) {
    return res.status(200).json({
      cached: true,
      stale: existing.source_content_hash !== contentHash,
      visualization: toVisualizationResponseShape(existing),
      disclaimer: STRUCTURAL_VALIDATION_DISCLAIMER,
      coverage: coverageResponse(notes, existingCurrent, vizDef, vizType),
      timing: { totalMs: 0 }, // no Groq call on this path, by construction — not a measurement, a fact
    });
  }

  if (!await allowAI(res, user.id, notes + trimmedExtraContext)) return undefined;

  // ---- Dedup: claim this (entry_id, viz_type) slot BEFORE calling Groq,
  // so a second concurrent request for the exact same thing (a double
  // click, two open tabs) doesn't also pay for its own Groq call. Uses
  // only existing columns — graph_data left at its own default ('{}') is
  // the "claimed, not yet generated" sentinel (vizDef.isRealDiagram() is
  // what tells a claim apart from a real cached diagram, per-type since
  // Comparison Map/Visual Summary have no `nodes` array to check), and
  // updated_at is what lets a genuinely abandoned claim (the generation
  // that claimed it crashed or errored) self-heal via CLAIM_STALE_MS
  // rather than wedging this slot shut forever. No schema change — see
  // the audit's own "no schema change unless absolutely necessary"
  // guidance; this dedup mechanism works unmodified for all six types. ----
  if (existing && !existingIsReal) {
    const claimAgeMs = Date.now() - new Date(existing.updated_at || existing.created_at).getTime();
    if (claimAgeMs < CLAIM_STALE_MS) return inProgressResponse(res);
    // Stale/abandoned claim — re-claim it below rather than leaving it
    // wedged for every future request to also bounce off.
  }
  // Never claim over a real saved diagram: the claim sentinel ({}) would
  // wipe it (and the user's edits) before Groq has produced a replacement,
  // and lose it outright if generation then fails. Regenerating an existing
  // diagram relies on the client's per-type in-flight guard instead.
  let claimed = false;
  if (!existing) {
    claimed = true;
    const { error: claimErr } = await userClient.from('entry_visualizations').insert({
      entry_id: entryId, user_id: user.id, viz_type: vizType,
      source_content_hash: contentHash, extra_context: trimmedExtraContext || null,
      graph_data: {},
    });
    if (claimErr) {
      // 23505 = unique_violation — a concurrent request claimed this
      // exact slot in the gap between our SELECT above and this INSERT.
      if (claimErr.code === '23505') return inProgressResponse(res);
      console.error(`[visualize] claim insert failed: ${claimErr.message}`);
      return res.status(502).json({ error: 'Something went wrong. Please try again.', kind: 'api' });
    }
  } else if (!existingIsReal) {
    claimed = true;
    await userClient.from('entry_visualizations')
      .update({ source_content_hash: contentHash, extra_context: trimmedExtraContext || null, graph_data: {}, updated_at: new Date().toISOString() })
      .eq('entry_id', entryId).eq('viz_type', vizType);
  }
  // On failure, release a claim this request made (only while it's still
  // an empty claim) so the next attempt isn't blocked for CLAIM_STALE_MS.
  const releaseClaim = async () => {
    if (!claimed) return;
    try {
      await userClient.from('entry_visualizations').delete()
        .eq('entry_id', entryId).eq('viz_type', vizType).eq('graph_data', '{}');
    } catch { /* best effort — the stale-claim timeout still self-heals */ }
  };

  // ---- Generate through the shared provider chain (Groq first, then
  // the other free providers, then Gemini — see aiRouter.js). The AI gets the
  // compressed notes (headings/bullets/bold kept, highlights as ==…==);
  // validation and the quality checks still use the stored notes. A diagram
  // that fails validation on one provider is retried on the next. ----
  const aiNotes = compressNotesForAI(entry.notes, entry.highlights);
  const generationStartedAt = Date.now();
  let diagram;
  let provider;
  let model;
  const baseTask = {
    systemInstruction: vizDef.systemInstruction,
    prompt: withHighlightInstruction(vizDef.buildPrompt(aiNotes, trimmedExtraContext, { title: entry.title || '' }), aiNotes),
    responseSchema: vizDef.schema,
    schemaName: vizDef.schemaName,
  };
  // Mechanical repairs before saving (readable labels, merged duplicate
  // concepts, restored hedges/qualifiers) — see diagramQuality.js.
  // Knowledge Network: root checked against the entry title (a wrong or
  // missing root throws, so the next provider tries); edges whose evidence
  // quote isn't in the notes dropped; one edge per pair; edge cap — see
  // knowledgeNetworkQuality.js. Counts only are logged.
  const finish = (validated) => {
    const normalized = normalizeGraphDiagram(validated, vizType, { notes });
    if (vizType !== 'knowledge_network') return normalized;
    const { diagram: refined, stats } = refineKnowledgeNetwork(normalized, { notes, title: entry.title || '' });
    if (Object.values(stats).some(Boolean)) {
      console.log(`[visualize] knowledge_network refined: dropped ${stats.noEvidence} no-evidence, ${stats.unsupported} unsupported, ${stats.duplicate} duplicate, ${stats.overCap} over-cap edge(s), ${stats.badNumber} node(s) with an unknown number; ${stats.ungrounded} fact(s) replaced by their quote; ${refined.edges.length} edge(s) kept`);
    }
    return refined;
  };
  // Mind maps: facts should be visible nodes, not a list tucked into one
  // node's explanation. Such a diagram is no longer thrown away (that left
  // students with nothing after ~55 s): it is kept, the AI is asked once to
  // fix it, and whichever version hides fewer facts is saved. Only counts
  // are logged, never the student's note text.
  const parseDiagram = (raw) => {
    const validated = vizDef.validate(raw, { allowAiContext: !!trimmedExtraContext });
    const hidden = vizType === 'mind_map' ? findHiddenDetails(validated) : [];
    const finished = finish(validated);
    // Knowledge Network: boxes that only name a topic get the same one-time fix.
    const vague = vizType === 'knowledge_network' ? findVagueNodes(finished) : [];
    return { diagram: finished, hidden, vague };
  };
  // A rewrite that lost most of the network isn't an improvement.
  const keepsNetwork = (next, prev) => next.nodes.length >= prev.nodes.length * 0.7 && next.edges.length >= prev.edges.length * 0.7;
  const hiddenCount = (h) => h.reduce((n, x) => n + x.items.length, 0);
  try {
    const result = await runAI({
      feature: 'diagram',
      label: `diagram/${vizType}`,
      longNote: notes.length > LONG_NOTE_CHARS,
      noteChars: notes.length,
      task: baseTask,
      parse: parseDiagram,
    });
    let best = result.value;
    provider = result.provider;
    model = result.model;
    const timeLeft = CORRECTION_DEADLINE_MS - (Date.now() - generationStartedAt);
    if (best.hidden.length && timeLeft >= CORRECTION_MIN_MS) {
      const list = best.hidden.map(h => `- In "${h.label}": ${h.items.join('; ')}`).join('\n');
      console.log(`[visualize] mind_map hid ${hiddenCount(best.hidden)} fact(s) in ${best.hidden.length} explanation(s); asking for one correction`);
      try {
        const fix = await runAI({
          feature: 'diagram',
          label: `diagram/${vizType}/correction`,
          noteChars: notes.length,
          deadlineMs: timeLeft,
          task: { ...baseTask, prompt: `${baseTask.prompt}\n\nCORRECTION: a previous answer listed these facts inside a node's explanation instead of showing each one as its own node. Return the complete mind map again, with every one of these facts as its own child node of that node:\n${list}` },
          parse: parseDiagram,
        });
        if (hiddenCount(fix.value.hidden) <= hiddenCount(best.hidden)) {
          best = fix.value; provider = fix.provider; model = fix.model;
        }
        console.log(`[visualize] mind_map correction: ${hiddenCount(fix.value.hidden)} fact(s) still hidden; saved the ${best === fix.value ? 'corrected' : 'first'} version`);
      } catch (e) {
        // The first diagram is still good to save.
        console.log(`[visualize] mind_map correction failed (${e?.kind || e?.name || 'error'}); saving the first version`);
      }
    }
    if (best.vague.length && timeLeft >= CORRECTION_MIN_MS) {
      const list = best.vague.map(n => `- "${n.label}"`).join('\n');
      try {
        const fix = await runAI({
          feature: 'diagram',
          label: `diagram/${vizType}/correction`,
          noteChars: notes.length,
          deadlineMs: timeLeft,
          task: { ...baseTask, prompt: `${baseTask.prompt}\n\nCORRECTION: a previous answer had these boxes, which only name a topic and teach nothing. Return the complete network again, with each of them stating the actual fact from the notes (or left out if the notes give none):\n${list}` },
          parse: parseDiagram,
        });
        const better = fix.value.vague.length < best.vague.length && keepsNetwork(fix.value.diagram, best.diagram);
        console.log(`[visualize] knowledge_network correction: ${best.vague.length} topic-only box(es) before, ${fix.value.vague.length} after; saved the ${better ? 'corrected' : 'first'} version`);
        if (better) { best = fix.value; provider = fix.provider; model = fix.model; }
      } catch (e) {
        console.log(`[visualize] knowledge_network correction failed (${e?.kind || e?.name || 'error'}); saving the first version`);
      }
    }
    diagram = best.diagram;
  } catch (e) {
    await releaseClaim();
    if (e instanceof AIRouteError) {
      return res.status(statusForRouteKind(e.kind)).json({
        error: userMessageFor(e.kind, e.message), kind: e.kind,
        timing: { totalMs: Date.now() - generationStartedAt },
      });
    }
    throw e;
  }
  const totalGenerationMs = Date.now() - generationStartedAt;

  // ---- Persist. upsert on (entry_id, viz_type) — a regenerate REPLACES
  // this entry+type's one cached row in place rather than accumulating
  // history (see the migration's own comment); a different viz_type for
  // the same entry is an entirely different row and is never touched by
  // this. created_at is deliberately left out of the payload so an UPDATE
  // path never resets it — only a fresh INSERT gets the column default. ----
  const { data: saved, error: saveErr } = await userClient
    .from('entry_visualizations')
    .upsert({
      entry_id: entryId,
      user_id: user.id,
      viz_type: vizType,
      source_content_hash: contentHash,
      extra_context: trimmedExtraContext || null,
      graph_data: diagram,
      ai_provider: provider,
      ai_model: model,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'entry_id,viz_type' })
    .select()
    .single();

  if (saveErr) {
    await releaseClaim();
    return res.status(502).json({
      error: 'The diagram was generated but could not be saved. Try again.', kind: 'api',
      timing: { totalMs: totalGenerationMs },
    });
  }

  return res.status(200).json({
    cached: false,
    visualization: toVisualizationResponseShape(saved),
    disclaimer: STRUCTURAL_VALIDATION_DISCLAIMER,
    coverage: coverageResponse(notes, diagram, vizDef, vizType),
    timing: { totalMs: totalGenerationMs },
    provider,
  });
}

/**
 * Runs the source-coverage heuristic and wraps it with its own disclaimer
 * — see sourceCoverage.js's header for what this is and isn't. Computed
 * fresh against the CURRENT notes on every response (cache hit or not),
 * so it can never silently go stale the way a value computed only at
 * generation time would once the Review is edited afterward. `vizDef`
 * supplies the right pair-extractor for this type's actual shape — the
 * default {nodes:[...]} one for the four graph-based types, a dedicated
 * one for Comparison Map/Visual Summary (see visualizationRegistry.js).
 */
function coverageResponse(notes, graphData, vizDef, vizType) {
  return {
    uncoveredStatements: findUncoveredStatements(notes, graphData, { extractPairs: vizDef.extractCoveragePairs }),
    // Heuristic "double-check this" notes for graph diagrams (unsupported
    // quotes/links, lost details) — never a statement of medical accuracy.
    qualityWarnings: checkDiagramQuality(notes, graphData, vizType),
    disclaimer: SOURCE_COVERAGE_DISCLAIMER,
  };
}
