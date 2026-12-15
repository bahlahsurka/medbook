// Card study settings (Cards → Study settings), like Anki's deck options:
// how big a study session is, optional daily limits, and the scheduling
// timings for Again / Hard / Good / Easy.
//
// Saved to the signed-in user's account (Supabase auth
// user_metadata.card_study — no table or migration, same as the text zoom
// in lib/uiZoom.js) so they follow the user to every device, and cached in
// localStorage so they apply instantly on load.
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';

export const SESSION_SIZE_CHOICES = [10, 20, 50, 100];
// "All" is every card ready to study, up to one database page — a single
// read returns at most 1000 rows.
export const SESSION_SIZE_ALL = 'all';
export const ALL_CARDS_CAP = 1000;

export const DEFAULT_CARD_STUDY = {
  sessionSize: 50,        // number, or SESSION_SIZE_ALL
  alwaysAsk: true,        // show the session-size picker before each "Study due"
  newPerDay: null,        // null = no limit
  reviewsPerDay: null,    // null = no limit
  againMinutes: 6,        // Again: relearn step
  hardDays: 1,            // first answer on a new card
  goodDays: 3,
  easyDays: 7,
};

const STORAGE_KEY = 'medbook_card_study';
const META_KEY = 'card_study';
const SYNC_DELAY_MS = 600;

const intIn = (v, min, max) => {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Session size: a whole number of cards (1..ALL_CARDS_CAP) or 'all'. */
export function normalizeSessionSize(v) {
  if (v === SESSION_SIZE_ALL) return SESSION_SIZE_ALL;
  return intIn(v, 1, ALL_CARDS_CAP) ?? DEFAULT_CARD_STUDY.sessionSize;
}

/** Any stored/entered value → a complete, valid settings object. */
export function normalizeCardStudy(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_CARD_STUDY;
  const limit = (v) => (v === null || v === undefined || v === '' ? null : intIn(v, 0, 9999));
  return {
    sessionSize: normalizeSessionSize(s.sessionSize ?? d.sessionSize),
    alwaysAsk: typeof s.alwaysAsk === 'boolean' ? s.alwaysAsk : d.alwaysAsk,
    newPerDay: limit(s.newPerDay),
    reviewsPerDay: limit(s.reviewsPerDay),
    againMinutes: intIn(s.againMinutes, 1, 1440) ?? d.againMinutes,
    hardDays: intIn(s.hardDays, 1, 365) ?? d.hardDays,
    goodDays: intIn(s.goodDays, 1, 365) ?? d.goodDays,
    easyDays: intIn(s.easyDays, 1, 365) ?? d.easyDays,
  };
}

/** A problem with the timings, or '' when they're fine (Hard ≤ Good ≤ Easy). */
export function timingsProblem(s) {
  if (s.hardDays > s.goodDays) return 'Hard can’t be longer than Good.';
  if (s.goodDays > s.easyDays) return 'Good can’t be longer than Easy.';
  return '';
}

/** The number of cards a session asks for. */
export function sessionLimit(size) {
  const n = normalizeSessionSize(size);
  return n === SESSION_SIZE_ALL ? ALL_CARDS_CAP : n;
}

/** Scheduler intervals (lib/srs/Scheduler.js shape) from the settings. */
export function schedulerIntervals(s) {
  const day = 60 * 24;
  const label = (days) => `${days}d`;
  return {
    again: { minutes: s.againMinutes, label: `${s.againMinutes}m` },
    hard:  { minutes: s.hardDays * day, label: label(s.hardDays) },
    good:  { minutes: s.goodDays * day, label: label(s.goodDays) },
    easy:  { minutes: s.easyDays * day, label: label(s.easyDays) },
  };
}

function readCached() {
  try { return normalizeCardStudy(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); }
  catch { return normalizeCardStudy(null); }
}

let settings = readCached();
const listeners = new Set();
let syncTimer = null;

function setLocal(next) {
  settings = next;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
  listeners.forEach(fn => { try { fn(); } catch { /* listener errors are not ours */ } });
}

function scheduleAccountSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncTimer = null;
    try {
      const { data } = await supabase.auth.getSession();
      if (!data?.session) return; // signed out: the device cache is enough
      await supabase.auth.updateUser({ data: { [META_KEY]: settings } });
    } catch { /* offline etc. — the device keeps it; next change retries */ }
  }, SYNC_DELAY_MS);
}

export function getCardStudy() { return settings; }

/** Merge `patch` into the settings, validate, cache, and sync to the account. */
export function updateCardStudy(patch) {
  const next = normalizeCardStudy({ ...settings, ...patch });
  if (JSON.stringify(next) === JSON.stringify(settings)) return;
  setLocal(next);
  scheduleAccountSync();
}

/**
 * Adopt the settings saved on the account (called whenever the session/user
 * changes). A change made on this device that hasn't been sent yet wins; an
 * account with nothing saved leaves this device's settings as they are.
 */
export function syncCardStudyFromUser(user) {
  const saved = user?.user_metadata?.[META_KEY];
  if (!saved || typeof saved !== 'object' || syncTimer) return;
  const next = normalizeCardStudy(saved);
  if (JSON.stringify(next) !== JSON.stringify(settings)) setLocal(next);
}

export function useCardStudy() {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    getCardStudy,
    getCardStudy,
  );
}
