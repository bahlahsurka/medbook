// The abuse guard every AI endpoint passes before it calls a provider.
// The free providers' allowances are shared by all users, so one account must
// not be able to use them all up. The limit is far above real study use (the
// busiest day so far was 241 requests for everyone together).
import { createClient } from '@supabase/supabase-js';

export const MAX_REQUESTS_PER_DAY = 200;
// The longest real note is under 4,000 characters.
export const MAX_AI_CHARS = 20000;

/** True when the request may go ahead; otherwise it has already been answered. */
export async function allowAI(res, userId, text = '', { key = 'user', max = MAX_REQUESTS_PER_DAY } = {}) {
  if (text.length > MAX_AI_CHARS) {
    res.status(400).json({ error: 'This text is too long for the AI. Split it into shorter notes.', kind: 'validation' });
    return false;
  }
  let count = null;
  try {
    const db = createClient(process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const { data, error } = await db.rpc('increment_ai_usage', { p_provider: `${key}:${userId}` });
    if (!error) count = data;
  } catch { /* A counter that can't be read must not stop studying. */ }
  if (count !== null && count > max) {
    res.status(429).json({ error: 'You have used the AI a lot today. Please try again tomorrow.', kind: 'busy' });
    return false;
  }
  return true;
}
