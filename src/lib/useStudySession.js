// lib/useStudySession.js — the app-wide study timer behind Insights' Study
// Time, the Dashboard greeting and My Profile (table `study_sessions`).
//
// Time is added to a total on this device every 30 seconds and whenever the
// app is hidden, and sent to the server in larger pieces:
//   - every 5 minutes of studying;
//   - when the app is hidden or closed with a minute or more waiting;
//   - right away when something asks for it (flushStudySessionNow): the end of
//     a review session, or a screen about to show study time.
// Smaller leftovers wait on the device and join the next piece, so quick app
// switches don't each cost a request and no time is dropped.
//
// A piece stays on the device until the server confirms it, and carries its
// own id, so being offline loses nothing and a resend can't count twice.
import { useEffect, useRef } from 'react';

// Raw `fetch`, not the supabase-js client, so it can pass `keepalive: true`:
// the request then survives the page being closed.
const SUPABASE_URL = process.env.REACT_APP_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.REACT_APP_SUPABASE_ANON_KEY;

const MIN_SECONDS = 5;        // never a row shorter than this
const HIDDEN_SECONDS = 60;    // sent when the app is hidden
const RUNNING_SECONDS = 300;  // sent while studying
const TICK_MS = 30000;        // how much a sudden kill can lose, at most

const keyOf = (userId) => `medbook_study_time_${userId}`;
const memory = {};            // used when the browser blocks storage
const sending = new Set();    // ids on their way, shared by every sender

// { ms, endedAt, rows }: time not yet in a row, when it ended, rows not yet confirmed.
function load(userId) {
  let saved = memory[userId];
  try { saved = JSON.parse(localStorage.getItem(keyOf(userId))) || saved; } catch { /* memory copy */ }
  return { ms: saved?.ms || 0, endedAt: saved?.endedAt || 0, rows: Array.isArray(saved?.rows) ? saved.rows : [] };
}
function save(userId, state) {
  memory[userId] = state;
  try { localStorage.setItem(keyOf(userId), JSON.stringify(state)); delete memory[userId]; } catch { /* memory copy */ }
}

// The row's id has to be a real uuid; very old browsers lack randomUUID.
const uuid = () => window.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

// Rounded once, here, never per piece: short pieces would round to zero.
function toRow(state, minSeconds, context) {
  const seconds = Math.round(state.ms / 1000);
  if (seconds < minSeconds) return state;
  const row = { id: uuid(), started_at: new Date(state.endedAt - seconds * 1000).toISOString(), duration_seconds: seconds, context };
  return { ms: 0, endedAt: state.endedAt, rows: [...state.rows, row] };
}

// Time left over from another day keeps its own day.
const closeOldDay = (state, context) => (
  state.ms && new Date(state.endedAt).toDateString() !== new Date().toDateString()
    ? { ...toRow(state, MIN_SECONDS, context), ms: 0 } : state);

function send(userId, token) {
  if (!token) return Promise.resolve();
  return Promise.all(load(userId).rows.filter(r => !sending.has(r.id)).map(async (row) => {
    sending.add(row.id);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/study_sessions`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify([{ ...row, user_id: userId }]),
      });
      // 409: it had arrived already. 400: it can never be accepted.
      if (res.ok || res.status === 409 || res.status === 400) {
        const state = load(userId);
        save(userId, { ...state, rows: state.rows.filter(r => r.id !== row.id) });
      }
    } catch { /* offline: it stays for the next try */ } finally { sending.delete(row.id); }
  }));
}

// The running timer's "send what you have" (there is only one timer).
let liveFlush = null;

/** Sends all time so far without stopping the clock. Resolves when it has
 *  arrived, or after 2 seconds, so a caller about to read never hangs. */
export function flushStudySessionNow() {
  if (!liveFlush) return Promise.resolve();
  return Promise.race([liveFlush(), new Promise(r => { setTimeout(r, 2000); })]);
}

/** Called once, from App.js. `active`: signed in. The clock stops while the
 *  app is hidden. Analytics never block or break a screen. */
export function useStudySession(active, userId, context, accessToken) {
  // A ref, not a dependency: a token refresh must not restart the timer.
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;

  useEffect(() => {
    if (!active || !userId) return undefined;
    let startedAt = null;

    // Moves the time since the last call into the saved total, then into a row
    // once there is enough of it. Each step re-reads storage: two open tabs
    // add to the same total.
    const commit = (minSeconds) => {
      const now = Date.now();
      let state = closeOldDay(load(userId), context);
      if (startedAt) {
        state = { ...state, ms: state.ms + now - startedAt, endedAt: now };
        startedAt = now;
      }
      save(userId, toRow(state, minSeconds, context));
      return send(userId, tokenRef.current);
    };
    const start = () => { commit(RUNNING_SECONDS); startedAt = Date.now(); };
    const stop = () => {
      if (!startedAt) return;
      commit(HIDDEN_SECONDS);
      startedAt = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
      else if (!startedAt) start();
    };

    start();
    liveFlush = () => commit(MIN_SECONDS);
    const tick = setInterval(() => { if (startedAt) commit(RUNNING_SECONDS); }, TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    // Some phones fire only pagehide when an app is swiped away.
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stop);
      clearInterval(tick);
      stop();
      liveFlush = null;
    };
  }, [active, userId, context]);
}
