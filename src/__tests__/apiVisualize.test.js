// Focused integration test for api/visualize.mjs's handler — Supabase and
// Groq are both mocked (no real network/DB), exercising exactly the
// behaviors the architecture audit (and the subsequent reliability/speed
// fix pass) called out as needing verification: auth, ownership
// enforcement, cache hit/miss, stale-content detection, duplicate-request
// dedup via the claim mechanism, and that an invalid Groq response never
// gets persisted.
import { createClient } from '@supabase/supabase-js';
import * as GroqService from '../services/ai/GroqService';
import handler from '../../api/visualize.mjs';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('../services/ai/GroqService', () => ({
  isConfigured: jest.fn(),
  generate: jest.fn(),
  activeModel: jest.fn(),
  getRequestCount: jest.fn(() => 0),
  getLastUsage: jest.fn(() => null),
}));

const USER_ID = 'user-123';
const ENTRY_ID = 'entry-abc';

const VALID_DIAGRAM_JSON = JSON.stringify({
  centralTopic: 'DKA',
  nodes: [
    { id: 'central', label: 'DKA', explanation: 'Hyperglycemia + acidosis + ketosis.', category: 'central_topic', sourceType: 'entry', sourceRef: 'DKA presents with hyperglycemia' },
    { id: 'mgmt', label: 'Management', explanation: 'Fluids before insulin.', category: 'branch', sourceType: 'entry', sourceRef: 'saline before starting insulin' },
  ],
  edges: [
    { source: 'central', target: 'mgmt', relationship: 'treats', label: '' },
  ],
});

const OLD_REAL_DIAGRAM = {
  centralTopic: 'old',
  nodes: [{ id: 'x', label: 'x', explanation: 'x', category: 'subtopic', sourceType: 'entry', sourceRef: 'x' }],
  edges: [],
};

// Every write the handler makes to entry_visualizations, in order.
const writes = [];

function makeQueryChain({ selectResult, upsertResult, insertResult = { error: null }, updateResult = { error: null } }) {
  const selectChain = {
    eq: () => selectChain,
    maybeSingle: async () => selectResult,
  };
  const deleteChain = { eq: () => deleteChain, then: (r) => r({ error: null }) };
  return {
    select: () => selectChain,
    upsert: (payload) => { writes.push(['upsert', payload]); return { select: () => ({ single: async () => upsertResult }) }; },
    insert: async (payload) => { writes.push(['insert', payload]); return insertResult; },
    update: (payload) => { writes.push(['update', payload]); return { eq: () => ({ eq: async () => updateResult }) }; },
    delete: () => { writes.push(['delete']); return deleteChain; },
  };
}

function makeSupabaseMock({
  user = { id: USER_ID },
  authError = null,
  entryResult = { data: { id: ENTRY_ID, user_id: USER_ID, notes: 'A review long enough to pass the 40-character minimum length floor.' }, error: null },
  existingVizResult = { data: null, error: null },
  savedVizResult = { data: null, error: null },
  insertResult = { error: null },
} = {}) {
  return {
    auth: { getUser: async () => ({ data: { user: authError ? null : user }, error: authError }) },
    from: (table) => {
      if (table === 'entries') return makeQueryChain({ selectResult: entryResult });
      if (table === 'entry_visualizations') return makeQueryChain({ selectResult: existingVizResult, upsertResult: savedVizResult, insertResult });
      throw new Error(`unexpected table ${table}`);
    },
  };
}

function makeReqRes({ body, auth = 'Bearer test-token', method = 'POST' } = {}) {
  const req = { method, headers: auth ? { authorization: auth } : {}, body };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return { req, res };
}

beforeEach(() => {
  jest.clearAllMocks();
  writes.length = 0;
  GroqService.getRequestCount.mockReturnValue(0);
  GroqService.getLastUsage.mockReturnValue(null);
  process.env.REACT_APP_SUPABASE_URL = 'https://example.supabase.co';
  process.env.REACT_APP_SUPABASE_ANON_KEY = 'anon-key';
});

describe('api/visualize.mjs — auth and ownership', () => {
  test('rejects a request with no Authorization header', async () => {
    const { req, res } = makeReqRes({ auth: null, body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects an invalid/expired session', async () => {
    createClient.mockReturnValue(makeSupabaseMock({ authError: { message: 'bad token' } }));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('returns 404 (not 403) when the entry does not belong to the caller', async () => {
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: 'someone-else', notes: 'x'.repeat(60) }, error: null },
    }));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('returns 404 when the entry simply does not exist', async () => {
    createClient.mockReturnValue(makeSupabaseMock({ entryResult: { data: null, error: null } }));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('rejects an unsupported visualization type', async () => {
    createClient.mockReturnValue(makeSupabaseMock());
    // Not a real vizType — all six real types (mind_map, knowledge_network,
    // clinical_flowchart, mechanism_diagram, comparison_map, visual_summary)
    // are now supported as of Phase 3.
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'timeline' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('rejects a Review that is too short to diagram', async () => {
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes: 'too short' }, error: null },
    }));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(GroqService.generate).not.toHaveBeenCalled();
  });
});

describe('api/visualize.mjs — caching', () => {
  test('cache hit: same hash, no regenerate -> returns cached result without calling Groq', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    const { computeContentHash } = require('../services/ai/contentHash');
    const hash = computeContentHash(notes, '');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: hash, graph_data: { centralTopic: 'cached', nodes: [{ id: 'a', label: 'a', explanation: 'a', category: 'central_topic', sourceType: 'entry', sourceRef: 'a' }], edges: [] }, extra_context: null, ai_provider: 'groq', ai_model: 'openai/gpt-oss-20b', created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.cached).toBe(true);
    expect(payload.visualization.graphData.centralTopic).toBe('cached');
    expect(payload.timing).toEqual({ totalMs: 0 });
    expect(payload.coverage).toBeDefined();
  });

  test('stale hash (Review edited since) -> returns the saved diagram flagged stale; no Groq call, nothing overwritten', async () => {
    const notes = 'A DIFFERENT review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'stale-hash-does-not-match', graph_data: OLD_REAL_DIAGRAM, created_at: 't0', updated_at: new Date().toISOString() }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ cached: true, stale: true });
    expect(writes).toEqual([]);
  });

  test('regenerating a stale, user-EDITED diagram never wipes it before Groq — a failed generation leaves it intact', async () => {
    const notes = 'A DIFFERENT review long enough to pass the 40-character minimum length floor.';
    const edited = { __medbookViz: 1, original: OLD_REAL_DIAGRAM, current: { ...OLD_REAL_DIAGRAM, centralTopic: 'edited' }, edited: true, editedAt: 't1' };
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    const err = new Error('Groq rate limit reached.');
    err.kind = 'quota';
    GroqService.generate.mockRejectedValue(err);
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'old', graph_data: edited, created_at: 't0', updated_at: 't1' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map', regenerate: true } });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(writes).toEqual([]); // no claim over the saved diagram, no delete
  });

  test('a failed FIRST generation releases its own claim so the next attempt is not blocked', async () => {
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    const err = new Error('overloaded');
    err.kind = 'overloaded';
    GroqService.generate.mockRejectedValue(err);
    createClient.mockReturnValue(makeSupabaseMock());

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(writes.map(w => w[0])).toEqual(['insert', 'delete']);
  });

  test('regenerate:true bypasses an otherwise-valid cache hit', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    const { computeContentHash } = require('../services/ai/contentHash');
    const hash = computeContentHash(notes, '');
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.generate.mockResolvedValue(VALID_DIAGRAM_JSON);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: hash, graph_data: OLD_REAL_DIAGRAM, created_at: 't0', updated_at: new Date().toISOString() }, error: null },
      savedVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: hash, graph_data: JSON.parse(VALID_DIAGRAM_JSON), extra_context: null, ai_provider: 'groq', ai_model: 'openai/gpt-oss-20b', created_at: 't0', updated_at: 't1' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map', regenerate: true } });
    await handler(req, res);

    expect(GroqService.generate).toHaveBeenCalledTimes(1);
    expect(res.json.mock.calls[0][0].cached).toBe(false);
  });

  test('no existing row at all -> generates and saves (first-ever generation for this entry+type)', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.generate.mockResolvedValue(VALID_DIAGRAM_JSON);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: null, error: null },
      savedVizResult: { data: { id: 'viz-new', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'h', graph_data: JSON.parse(VALID_DIAGRAM_JSON), extra_context: null, ai_provider: 'groq', ai_model: 'openai/gpt-oss-20b', created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.coverage.uncoveredStatements).toBeDefined();
    expect(payload.timing.totalMs).toBeGreaterThanOrEqual(0);
  });

  test('generation uses Groq\'s own diagram settings: low reasoning, answer room by note length', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.generate.mockResolvedValue(VALID_DIAGRAM_JSON);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: null, error: null },
      savedVizResult: { data: { id: 'viz-new', entry_id: ENTRY_ID, viz_type: 'mind_map', graph_data: JSON.parse(VALID_DIAGRAM_JSON), created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      reasoningEffort: 'low',
      maxCompletionTokens: 8192, // a short note (aiRouter.js GROQ_SETTINGS)
    }));
  });
});

describe('api/visualize.mjs — duplicate-generation dedup', () => {
  test('a fresh in-progress claim (no existing row yet) causes a concurrent request to get 409, not a second Groq call', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: null, error: null },
      // Simulates the race: by the time THIS request tries to INSERT its
      // own claim, a concurrent request already has one — Postgres's
      // unique_violation surfaces as error.code '23505'.
      insertResult: { error: { code: '23505', message: 'duplicate key' } },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json.mock.calls[0][0].kind).toBe('in_progress');
  });

  test('an existing FRESH claim row (graph_data still empty, updated_at just now) also returns 409 without calling Groq', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'whatever', graph_data: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
  });

  test('a STALE claim row (graph_data still empty, updated_at long ago) is treated as abandoned — generation proceeds', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.generate.mockResolvedValue(VALID_DIAGRAM_JSON);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');

    const longAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 minutes ago
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'whatever', graph_data: {}, created_at: longAgo, updated_at: longAgo }, error: null },
      savedVizResult: { data: { id: 'viz-1', entry_id: ENTRY_ID, viz_type: 'mind_map', graph_data: JSON.parse(VALID_DIAGRAM_JSON), created_at: longAgo, updated_at: 't1' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(GroqService.generate).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

describe('api/visualize.mjs — invalid Groq output never gets persisted', () => {
  test('a structurally invalid diagram (dangling edge) surfaces as an error, not a save', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    GroqService.generate.mockResolvedValue(JSON.stringify({
      centralTopic: 'DKA',
      nodes: [{ id: 'central', label: 'DKA', explanation: 'x', category: 'central_topic', sourceType: 'entry', sourceRef: 'x' }],
      edges: [{ source: 'central', target: 'ghost_node_that_does_not_exist', relationship: 'treats', label: '' }],
    }));

    let upsertCalled = false;
    createClient.mockReturnValue({
      auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
      from: (table) => {
        if (table === 'entries') {
          return makeQueryChain({ selectResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null } });
        }
        if (table === 'entry_visualizations') {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
            insert: async () => ({ error: null }),
            upsert: () => { upsertCalled = true; return { select: () => ({ single: async () => ({ data: null, error: null }) }) }; },
          };
        }
        throw new Error('unexpected table');
      },
    });

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(upsertCalled).toBe(false); // never reached the save step
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json.mock.calls[0][0].kind).toBe('invalid_output');
    expect(res.json.mock.calls[0][0].error).toBe('The AI had trouble structuring this diagram. Please try again.');
  });

  // A Mind Map that tucks facts into one node's explanation is no longer
  // thrown away: the AI is asked once to fix it, and the version that hides
  // fewer facts is saved.
  function hidingSetup(responses) {
    const notes = 'Nicotine poisoning in children. Early phase: agitation, vomiting, tachycardia and seizures.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    responses.forEach(r => GroqService.generate.mockResolvedValueOnce(JSON.stringify(r)));
    const saved = [];
    createClient.mockReturnValue({
      auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
      from: (table) => {
        if (table === 'entries') return makeQueryChain({ selectResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null } });
        if (table === 'entry_visualizations') {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
            insert: async () => ({ error: null }),
            delete: () => ({ eq: () => ({ eq: () => ({ eq: async () => ({ error: null }), is: async () => ({ error: null }) }) }) }),
            upsert: (row) => { saved.push(row); return { select: () => ({ single: async () => ({ data: { id: 'v', entry_id: ENTRY_ID, viz_type: 'mind_map', source_content_hash: 'h', graph_data: row.graph_data, extra_context: null, ai_provider: row.ai_provider, ai_model: row.ai_model, created_at: 't0', updated_at: 't0' }, error: null }) }) }; },
          };
        }
        throw new Error('unexpected table');
      },
    });
    return saved;
  }
  const HIDING = {
    centralTopic: 'Nicotine poisoning',
    nodes: [
      { id: 'central', label: 'Nicotine poisoning in children', explanation: '', category: 'central_topic', sourceType: 'entry', sourceRef: 'Nicotine poisoning in children' },
      { id: 'early', label: 'Early phase', explanation: 'Agitation, vomiting, tachycardia and seizures.', category: 'branch', sourceType: 'entry', sourceRef: 'Early phase: agitation, vomiting, tachycardia and seizures' },
    ],
    edges: [{ source: 'central', target: 'early', relationship: 'has_phase', label: '' }],
  };
  const FIXED = {
    centralTopic: 'Nicotine poisoning',
    nodes: [
      HIDING.nodes[0],
      { ...HIDING.nodes[1], explanation: 'The first phase after exposure.' },
      ...['Agitation', 'Vomiting', 'Tachycardia', 'Seizures'].map(l => ({ id: l.toLowerCase(), label: l, explanation: '', category: 'subtopic', sourceType: 'entry', sourceRef: l.toLowerCase() })),
    ],
    edges: [HIDING.edges[0], ...['agitation', 'vomiting', 'tachycardia', 'seizures'].map(t => ({ source: 'early', target: t, relationship: 'includes', label: '' }))],
  };
  const getNodes = (row) => (row.graph_data.nodes || row.graph_data.diagram?.nodes || []);

  test('a Mind Map that hides facts gets one correction; the fixed version is saved', async () => {
    const saved = hidingSetup([HIDING, FIXED]);
    const logs = [];
    jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
    jest.spyOn(console, 'error').mockImplementation((...a) => logs.push(a.join(' ')));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(GroqService.generate).toHaveBeenCalledTimes(2);
    const correction = GroqService.generate.mock.calls[1][0];
    expect(correction).toMatch(/CORRECTION:/);
    expect(correction).toMatch(/In "Early phase": .*tachycardia/i);
    expect(saved).toHaveLength(1);
    expect(getNodes(saved[0]).map(n => n.label)).toEqual(expect.arrayContaining(['Agitation', 'Vomiting', 'Tachycardia', 'Seizures']));
    // Logs carry counts only, never the student's note text.
    const logged = logs.filter(l => l.includes('[visualize] mind_map'));
    expect(logged.join(' ')).toMatch(/hid 4 fact\(s\) in 1 explanation/);
    expect(logged.join(' ')).toMatch(/saved the corrected version/);
    expect(logged.join(' ')).not.toMatch(/tachycardia/i);
  });

  test('if the correction still hides them (or fails), the first diagram is saved, not an error', async () => {
    const saved = hidingSetup([HIDING, HIDING]);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(saved).toHaveLength(1);
    expect(getNodes(saved[0]).map(n => n.id)).toEqual(['central', 'early']);

    GroqService.generate.mockReset();
    const saved2 = hidingSetup([HIDING]);
    GroqService.generate.mockRejectedValueOnce(Object.assign(new Error('busy'), { kind: 'rate_tpm' }));
    const r2 = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(r2.req, r2.res);
    expect(r2.res.status).toHaveBeenCalledWith(200);
    expect(saved2).toHaveLength(1);
  });

  test('Groq quota exhaustion maps to 429', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    const err = new Error('Groq rate limit reached.');
    err.kind = 'quota';
    GroqService.generate.mockRejectedValue(err);

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(429);
  });

  test('Groq invalid_output maps to a clear, non-technical user message', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    const err = new Error('Groq produced output that did not match the required structure.');
    err.kind = 'invalid_output';
    GroqService.generate.mockRejectedValue(err);

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(502);
    const payload = res.json.mock.calls[0][0];
    expect(payload.error).not.toContain('json_validate_failed');
    expect(payload.error.toLowerCase()).toContain('try again');
  });

  test('Groq not configured at all -> 500 config error, no cache row needed', async () => {
    GroqService.isConfigured.mockReturnValue(false);
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes: 'x'.repeat(60) }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'mind_map' } });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].kind).toBe('config');
  });
});

describe('api/visualize.mjs — method guard', () => {
  test('rejects non-POST methods', async () => {
    const { req, res } = makeReqRes({ method: 'GET', body: {} });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(405);
  });
});

// Phase 3: the handler dispatches on vizType through visualizationRegistry.js
// instead of hardcoding Mind Map — these exercise that dispatch for two of
// the other five types (one graph-shaped, one not) to confirm the SAME
// caching/dedup/validation logic above works unmodified for them too.
describe('api/visualize.mjs — multi-type dispatch (Phase 3)', () => {
  const VALID_CLINICAL_FLOWCHART_JSON = JSON.stringify({
    topic: 'Suspected PE workup',
    nodes: [
      { id: 'start', label: 'Suspected PE', explanation: 'x', category: 'start', sourceType: 'entry', sourceRef: 'y' },
      { id: 'dec', label: 'Stable?', explanation: 'x', category: 'decision', sourceType: 'entry', sourceRef: 'y' },
      { id: 'out1', label: 'Thrombolysis', explanation: 'x', category: 'red_flag', sourceType: 'entry', sourceRef: 'y' },
      { id: 'out2', label: 'CTPA', explanation: 'x', category: 'outcome', sourceType: 'entry', sourceRef: 'y' },
    ],
    edges: [
      { source: 'start', target: 'dec', relationship: 'then', label: '' },
      { source: 'dec', target: 'out1', relationship: 'branches_to', label: 'Unstable' },
      { source: 'dec', target: 'out2', relationship: 'branches_to', label: 'Stable' },
    ],
  });

  const VALID_COMPARISON_MAP_JSON = JSON.stringify({
    topic: "Crohn's vs UC",
    subjects: [
      { id: 'crohns', label: "Crohn's disease", sourceType: 'entry', sourceRef: 'x' },
      { id: 'uc', label: 'Ulcerative colitis', sourceType: 'entry', sourceRef: 'y' },
    ],
    dimensions: [{ id: 'location', label: 'Location' }],
    cells: [
      { subjectId: 'crohns', dimensionId: 'location', value: 'Mouth to anus', distinguishing: true, sourceType: 'entry', sourceRef: 'x' },
      { subjectId: 'uc', dimensionId: 'location', value: 'Colon only', distinguishing: true, sourceType: 'entry', sourceRef: 'y' },
    ],
  });

  test('generates a non-mind-map graph type (clinical_flowchart) through the registry and persists it under that viz_type', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.generate.mockResolvedValue(VALID_CLINICAL_FLOWCHART_JSON);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: null, error: null },
      savedVizResult: { data: { id: 'viz-cf', entry_id: ENTRY_ID, viz_type: 'clinical_flowchart', graph_data: JSON.parse(VALID_CLINICAL_FLOWCHART_JSON), created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'clinical_flowchart' } });
    await handler(req, res);

    expect(GroqService.generate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ schemaName: 'medbook_clinical_flowchart' }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].visualization.vizType).toBe('clinical_flowchart');
  });

  test('a non-graph type (comparison_map) is cache-hit correctly via its own isRealDiagram (no `nodes` array at all)', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    const { computeContentHash } = require('../services/ai/contentHash');
    const hash = computeContentHash(notes, '');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-cm', entry_id: ENTRY_ID, viz_type: 'comparison_map', source_content_hash: hash, graph_data: JSON.parse(VALID_COMPARISON_MAP_JSON), extra_context: null, ai_provider: 'groq', ai_model: 'openai/gpt-oss-20b', created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'comparison_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].cached).toBe(true);
  });

  test('a comparison_map claim row ({} graph_data, no `cells`) is correctly treated as in-progress, not a real cached diagram', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    GroqService.isConfigured.mockReturnValue(true);

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-cm', entry_id: ENTRY_ID, viz_type: 'comparison_map', source_content_hash: 'whatever', graph_data: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'comparison_map' } });
    await handler(req, res);

    expect(GroqService.generate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
  });

  test('coverage uses the comparison_map-specific pair extractor (subjects + cells), not the default {nodes} shape', async () => {
    const notes = 'A review long enough to pass the 40-character minimum length floor.';
    const { computeContentHash } = require('../services/ai/contentHash');
    const hash = computeContentHash(notes, '');

    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, notes }, error: null },
      existingVizResult: { data: { id: 'viz-cm', entry_id: ENTRY_ID, viz_type: 'comparison_map', source_content_hash: hash, graph_data: JSON.parse(VALID_COMPARISON_MAP_JSON), created_at: 't0', updated_at: 't0' }, error: null },
    }));

    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'comparison_map' } });
    await handler(req, res);

    // Would throw/return nothing useful if the handler fell back to the
    // default {nodes:[...]} extractor on a diagram shape that has no nodes.
    expect(res.json.mock.calls[0][0].coverage.uncoveredStatements).toBeDefined();
  });
});

describe('api/visualize.mjs — Knowledge Network generation', () => {
  const TITLE = "Well's Criteria for Next Best Step in Suspected PE";
  const NOTES = 'Some patients may also experience unexplained syncope. ECG often shows a normal sinus rhythm or sinus tachycardia. ' +
    'CT pulmonary angiography is the preferred method to confirm diagnosis.';
  const node = (id, label, category = 'concept', sourceRef = label) => ({ id, label, explanation: '', category, sourceType: 'entry', sourceRef });
  const KN_JSON = (rootLabel) => JSON.stringify({
    topic: 'Suspected PE',
    nodes: [node('root', rootLabel, 'root', TITLE), node('ecg', 'ECG findings', 'concept', 'ECG often shows a normal sinus rhythm'),
      node('ctpa', 'CT pulmonary angiography', 'high_yield', 'CT pulmonary angiography is the preferred method'), node('syncope', 'Unexplained syncope')],
    edges: [
      { source: 'ctpa', target: 'root', relationship: 'preferred_to_confirm', evidence: 'CT pulmonary angiography is the preferred method to confirm diagnosis', directed: true },
      { source: 'ecg', target: 'ctpa', relationship: 'suggests', evidence: 'ECG findings suggest the need for imaging', directed: true },
      { source: 'syncope', target: 'ctpa', relationship: 'may indicate', evidence: 'Some patients may also experience unexplained syncope', directed: true },
      { source: 'root', target: 'ctpa', relationship: 'confirmed by', evidence: 'CT pulmonary angiography is the preferred method to confirm diagnosis', directed: true },
    ],
  });
  const setup = () => {
    GroqService.isConfigured.mockReturnValue(true);
    GroqService.activeModel.mockReturnValue('openai/gpt-oss-20b');
    createClient.mockReturnValue(makeSupabaseMock({
      entryResult: { data: { id: ENTRY_ID, user_id: USER_ID, title: TITLE, notes: NOTES }, error: null },
      savedVizResult: { data: { id: 'viz-kn', entry_id: ENTRY_ID, viz_type: 'knowledge_network', source_content_hash: 'h', graph_data: {}, extra_context: null, ai_provider: 'groq', ai_model: 'm', created_at: 't0', updated_at: 't0' }, error: null },
    }));
  };

  test('sends the entry title, and saves only edges whose evidence is in the notes — one per pair', async () => {
    setup();
    GroqService.generate.mockResolvedValue(KN_JSON('Suspected pulmonary embolism workup'));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'knowledge_network' } });
    await handler(req, res);

    expect(GroqService.generate.mock.calls[0][0]).toContain(`ENTRY TITLE (the root node names this topic): ${TITLE}`);
    expect(res.status).toHaveBeenCalledWith(200);
    const saved = writes.find(w => w[0] === 'upsert')[1].graph_data;
    expect(saved.edges).toEqual([expect.objectContaining({ source: 'ctpa', target: 'root', relationship: 'preferred to confirm', label: '', directed: true })]);
    expect(saved.nodes.map(n => n.id)).toEqual(['root', 'ecg', 'ctpa', 'syncope']); // unconnected concepts kept, not linked by a guess
  });

  test('a box that only names a topic is sent back once, and the rewritten network is saved', async () => {
    setup();
    const good = KN_JSON('Suspected pulmonary embolism workup');
    GroqService.generate.mockResolvedValueOnce(good.replace('"label":"CT pulmonary angiography"', '"label":"CT angiography purpose"')).mockResolvedValueOnce(good);
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'knowledge_network' } });
    await handler(req, res);
    expect(GroqService.generate).toHaveBeenCalledTimes(2);
    expect(GroqService.generate.mock.calls[1][0]).toContain('- "CT angiography purpose"');
    expect(writes.find(w => w[0] === 'upsert')[1].graph_data.nodes.map(n => n.label)).toContain('CT pulmonary angiography');
  });

  test('if the rewrite fails, the first network is still saved', async () => {
    setup();
    GroqService.generate.mockResolvedValueOnce(KN_JSON('Suspected pulmonary embolism workup').replace('"label":"CT pulmonary angiography"', '"label":"CT angiography purpose"')).mockResolvedValue('nope');
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'knowledge_network' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(writes.some(w => w[0] === 'upsert')).toBe(true);
  });

  test('a root that does not name the entry topic is never saved', async () => {
    setup();
    GroqService.generate.mockResolvedValue(KN_JSON('Use of clinical decision aids'));
    const { req, res } = makeReqRes({ body: { entryId: ENTRY_ID, vizType: 'knowledge_network' } });
    await handler(req, res);
    expect(writes.some(w => w[0] === 'upsert')).toBe(false);
    expect(res.status).not.toHaveBeenCalledWith(200);
  });
});
