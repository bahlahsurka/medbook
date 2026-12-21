// lib/systemIcons/classifySystems.js
//
// The AI half of choosing a system's icon (the keyword map in keywords.js
// handles most names instantly). For each system whose name the keywords
// can't place and that has no stored answer for its current name, ask
// /api/classify-system-icon once, then store { iconId, iconFor: name,
// iconSource: 'ai' } on the system. That covers new systems, renamed ones
// (the stored answer no longer matches the name) and the one-time backfill
// of existing systems. It runs in the background after the systems load,
// never on a page's render, and never touches a manual choice.
//
// A failed call (all providers busy, offline) leaves the system on the
// generic study icon and is retried no sooner than RETRY_MS later.
import { supabase } from '../supabase';
import { needsClassifier, isIconId } from './keywords';

export const RETRY_MS = 30 * 60 * 1000;
const retryKey = (name) => `medbook_icon_retry_${name}`;

function recentlyFailed(name, now) {
  try { return now - Number(localStorage.getItem(retryKey(name)) || 0) < RETRY_MS; } catch { return false; }
}
function markFailed(name, now) { try { localStorage.setItem(retryKey(name), String(now)); } catch { /* fine */ } }

/** Names that should be sent to the classifier now. */
export function pendingNames(systems, now = Date.now()) {
  return (systems || []).filter(s => needsClassifier(s) && !recentlyFailed(s.name, now)).map(s => s.name);
}

/** Asks the server for each name, one at a time. Returns { name: iconId } for the ones that worked. */
export async function classifyNames(names, { fetchImpl = fetch, now = Date.now() } = {}) {
  const out = {};
  if (!names.length) return out;
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) return out;
  for (const name of names) {
    try {
      const res = await fetchImpl('/api/classify-system-icon', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name }),
      });
      const body = res.ok ? await res.json() : null;
      if (isIconId(body?.icon)) out[name] = body.icon;
      else markFailed(name, now);
    } catch { markFailed(name, now); }
  }
  return out;
}

/** The systems list with the classifier's answers applied (only where still wanted). */
export function applyIcons(systems, answers) {
  return systems.map(s => (answers[s.name] && needsClassifier(s)
    ? { ...s, iconId: answers[s.name], iconFor: s.name, iconSource: 'ai' } : s));
}
