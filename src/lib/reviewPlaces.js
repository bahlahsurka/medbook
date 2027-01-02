// lib/reviewPlaces.js — the place in a paused review, on every device of the
// account. This device's own copy (reviewSessionStore.js) is always written
// first and is all that's needed offline; the copy in the account follows a
// moment later, and the newest one wins. See SUPABASE_MIGRATION_RECALL_QUIZ.sql.
import { useEffect } from 'react';
import { supabase } from './supabase';
import { newId } from './newId';
import { flushNow } from './ratingOutbox';

export const placeKey = (userId, scope) => `medbook_review_session_v1_${userId}_${scope}`;
const endedKey = (userId) => `medbook_review_ended_${userId}`; // finished here, not yet told to the account
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or off */ } };
export const thisDevice = () => {
  let id = read('medbook_device');
  if (!id) { id = newId(); write('medbook_device', id); }
  return id;
};
const time = (v) => new Date(v || 0).getTime() || 0;

const waiting = new Map();   // "user|scope" → what to send next
const listSent = new Set();  // "user|scope|session" whose long list the account has
const listeners = new Set();
let timer = null;

async function send(userId, scope, item) {
  const { entryIds, ...state } = item.session;
  const sent = `${userId}|${scope}|${state.sessionId}`;
  const call = (ids) => supabase.rpc('save_review_place', { p_scope: scope, p_session: String(state.sessionId || ''), p_entry_ids: ids,
    p_state: state, p_device: thisDevice(), p_changed_at: item.changedAt });
  let { data, error } = await call(listSent.has(sent) ? null : entryIds || []);
  if (!error && data === false) ({ error } = await call(entryIds || []));
  if (error) throw error;
  listSent.add(sent);
  if (state.status === 'completed') {
    const ended = read(endedKey(userId)) || {};
    if (ended[scope]?.changedAt === item.changedAt) { delete ended[scope]; write(endedKey(userId), ended); }
  }
}

/** Sends everything waiting. What fails stays waiting for the next try. */
export async function sendPlaces() {
  clearTimeout(timer); timer = null;
  if (!waiting.size) return;
  // Ratings first: another device must never see the place without them.
  await flushNow([...waiting.keys()][0].split('|')[0]);
  for (const [k, item] of [...waiting]) {
    const cut = k.indexOf('|');
    try {
      await send(k.slice(0, cut), k.slice(cut + 1), item);
      if (waiting.get(k) === item) waiting.delete(k);
    } catch { /* offline: kept */ }
  }
}

/** A review moved on: tell the account soon. */
export function placeChanged(userId, scope, session) {
  waiting.set(`${userId}|${scope}`, { session, changedAt: session.changedAt });
  if (!timer) timer = setTimeout(sendPlaces, 1500);
}

/** A review is over here: no device should offer it again. */
export function placeEnded(userId, scope, sessionId) {
  const changedAt = new Date().toISOString();
  write(endedKey(userId), { ...read(endedKey(userId)), [scope]: { sessionId, changedAt } });
  placeChanged(userId, scope, { sessionId, status: 'completed', changedAt });
}

/** Called with (scope) when another device's newer place has been taken over. */
export function onPlaceTaken(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * Compares this device with the account, both ways. `refresh(ids)` brings the
 * notes another device rated up to date before its place is offered here.
 */
export async function syncPlaces(userId, { refresh, retire } = {}) {
  if (!userId) return;
  for (const k of waiting.keys()) if (!k.startsWith(`${userId}|`)) waiting.delete(k); // someone else signed in on this device
  const ended = read(endedKey(userId)) || {};
  for (const [scope, e] of Object.entries(ended)) {
    if (!waiting.has(`${userId}|${scope}`)) waiting.set(`${userId}|${scope}`, { session: { sessionId: e.sessionId, status: 'completed' }, changedAt: e.changedAt });
  }
  await sendPlaces();
  let rows;
  try {
    const { data, error } = await supabase.from('review_places').select('*').eq('user_id', userId);
    if (error || !Array.isArray(data)) return;
    rows = data;
  } catch { return; }

  for (const row of rows) {
    const k = placeKey(userId, row.scope), mine = read(k);
    if (row.device === thisDevice() || time(row.changed_at) <= time(mine?.changedAt || mine?.lastActiveAt)) continue;
    if (ended[row.scope]?.sessionId === row.session_id) continue;
    if (row.state?.status === 'completed') {
      if (mine && mine.sessionId === row.session_id) { write(k, null); listeners.forEach(fn => fn(row.scope)); }
      continue;
    }
    const rated = Object.keys(row.state?.actions || {});
    try { if (refresh && rated.length) await refresh(rated); } catch { continue; } // notes not up to date: try again next time
    if (mine && mine.sessionId !== row.session_id) retire?.(userId, mine);
    write(k, { ...row.state, sessionId: row.session_id, entryIds: row.entry_ids, changedAt: row.changed_at, lastActiveAt: row.changed_at });
    listSent.add(`${userId}|${row.scope}|${row.session_id}`);
    listeners.forEach(fn => fn(row.scope));
  }
  // Places the account doesn't have yet (made offline, or before this existed).
  const known = new Map(rows.map(r => [r.scope, time(r.changed_at)]));
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i), head = placeKey(userId, '');
    if (!k?.startsWith(head)) continue;
    const scope = k.slice(head.length), mine = read(k);
    if (mine?.changedAt && time(mine.changedAt) > (known.get(scope) || 0)) placeChanged(userId, scope, mine);
  }
}

/** Mounted once for the whole app: compare when it opens, comes back, or is online again. */
export function usePlaceSync(active, userId, options) {
  useEffect(() => {
    if (!active || !userId) return undefined;
    const sync = () => { if (document.visibilityState !== 'hidden') syncPlaces(userId, options); else sendPlaces(); };
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', sendPlaces);
    window.addEventListener('online', sync);
    window.addEventListener('focus', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', sendPlaces);
      window.removeEventListener('online', sync);
      window.removeEventListener('focus', sync);
    };
  }, [active, userId, options]);
}
