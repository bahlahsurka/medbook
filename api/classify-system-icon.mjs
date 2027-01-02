// POST /api/classify-system-icon  { name } → { icon }
//
// Picks one catalogue icon for a study-system name that the app's keyword
// map couldn't place (see src/lib/systemIcons/keywords.js). Runs on the
// shared free provider chain (aiRouter.js) with server-side keys. Only the
// system name and the catalogue's ids are sent. The answer is always a
// catalogue id: anything else becomes the generic study icon.
import { createClient } from '@supabase/supabase-js';
import { allowAI } from '../src/services/ai/dailyLimit.js';
import { runAI, AIRouteError, statusForRouteKind } from '../src/services/ai/aiRouter.js';
import {
  CLASSIFY_ICON_SCHEMA, CLASSIFY_ICON_SYSTEM_INSTRUCTION, buildClassifyIconPrompt, parseIconAnswer,
} from '../src/services/ai/systemIconClassifier.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token', kind: 'auth' });
  const supabaseUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const client = createClient(supabaseUrl, process.env.REACT_APP_SUPABASE_ANON_KEY);
  const { data: { user }, error: authErr } = await client.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session', kind: 'auth' });

  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 80) return res.status(400).json({ error: 'A system name is required.', kind: 'validation' });
  if (!await allowAI(res, user.id)) return undefined;

  try {
    const { value: icon } = await runAI({
      feature: 'classifyIcon',
      label: 'classifyIcon',
      task: {
        systemInstruction: CLASSIFY_ICON_SYSTEM_INSTRUCTION,
        prompt: buildClassifyIconPrompt(name),
        responseSchema: CLASSIFY_ICON_SCHEMA,
        schemaName: 'medbook_system_icon',
      },
      parse: (raw) => parseIconAnswer(raw),
      deadlineMs: 25_000,
    });
    return res.status(200).json({ icon });
  } catch (e) {
    if (e instanceof AIRouteError) return res.status(statusForRouteKind(e.kind)).json({ error: 'Could not pick an icon right now.', kind: e.kind });
    throw e;
  }
}
