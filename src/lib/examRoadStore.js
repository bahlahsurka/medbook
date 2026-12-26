// lib/examRoadStore.js
//
// Loads My Profile's summary in one database call and saves the small things
// the page can change (SUPABASE_MIGRATION_EXAM_ROAD.sql). Every change shows
// at once and is put back if it couldn't be saved. The last summary is kept on
// this device, so the page still opens without a connection.
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { flushNow } from './ratingOutbox';
import { holdReload } from './appVersion';
import { DEFAULT_SETTINGS } from './examRoad';

const cacheKey = (userId) => `medbook_road_${userId}`;
const readCache = (userId) => { try { return JSON.parse(localStorage.getItem(cacheKey(userId))); } catch { return null; } };
const writeCache = (userId, v) => { try { localStorage.setItem(cacheKey(userId), JSON.stringify(v)); } catch { /* full or blocked */ } };
const missing = (e) => ['PGRST202', 'PGRST205', '42883', '42P01'].includes(e?.code);
const settle = async (query) => { try { return await query; } catch (e) { return { data: null, error: e }; } };

// The device's distance from UTC as a zone any database accepts, e.g.
// '<+05:30>-05:30' for India (Postgres writes the second sign reversed).
export function fixedZone(minutesWest = new Date().getTimezoneOffset()) {
  const m = Math.abs(minutesWest), t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return minutesWest > 0 ? `<-${t}>+${t}` : `<+${t}>-${t}`;
}

export async function fetchRoad() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const res = await settle(supabase.rpc('exam_road', { p_tz: tz }));
  // 22023: a timezone name this database doesn't know.
  return res.error?.code === '22023' ? settle(supabase.rpc('exam_road', { p_tz: fixedZone() })) : res;
}

/** status: 'loading' | 'ready' | 'saved' (offline copy) | 'unavailable' | 'error' */
export function useExamRoad(userId, onNotify, enabled = true) {
  const [state, setState] = useState(() => ({ status: 'loading', data: readCache(userId) }));
  const good = useRef(null);  // what the server has
  const shown = useRef(null); // what is on screen
  const gone = useRef(false);
  const notify = useRef(onNotify);
  notify.current = onNotify;

  const show = useCallback((status, data) => { shown.current = data; if (!gone.current) setState(s => ({ status: status || s.status, data })); }, []);

  const save = useCallback(async (patch, query) => {
    show(null, { ...shown.current, ...patch });
    const { error } = await holdReload(settle(query()));
    if (!error) { good.current = { ...good.current, ...patch }; writeCache(userId, good.current); return true; }
    const back = Object.fromEntries(Object.keys(patch).map(k => [k, good.current[k]]));
    show(null, { ...shown.current, ...back });
    if (!gone.current) notify.current?.("Couldn't save. Check your connection and try again.", 'err');
    return false;
  }, [userId, show]);

  const setSettings = useCallback((patch) => {
    const settings = { ...DEFAULT_SETTINGS, started_on: shown.current.start, ...(shown.current.settings || {}), ...patch };
    return save({ settings, ...(patch.started_on ? { start: patch.started_on } : {}) },
      () => supabase.from('study_settings').upsert({ ...settings, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
  }, [userId, save]);

  const load = useCallback(async () => {
    await settle(flushNow(userId)); // ratings still waiting on this device count too
    const { data, error } = await fetchRoad();
    if (gone.current) return;
    if (data && !error) {
      good.current = data; writeCache(userId, data); show('ready', data);
      if (!data.settings) setSettings({}); // remembers the day this plan started
      return;
    }
    if (missing(error)) { show('unavailable', null); return; }
    const kept = shown.current || readCache(userId);
    if (kept) { good.current = kept; show('saved', kept); } else show('error', null);
  }, [userId, show, setSettings]);

  useEffect(() => {
    if (!enabled) return undefined;
    gone.current = false;
    load();
    const again = () => load();
    window.addEventListener('online', again);
    return () => { gone.current = true; window.removeEventListener('online', again); };
  }, [load, enabled]);

  /** Replaces the whole list; only what changed is sent. */
  const setTests = useCallback(async (next) => {
    const before = new Map(shown.current.tests.map(t => [t.id, t]));
    const rows = next.filter(t => before.get(t.id) !== t);
    const ids = shown.current.tests.filter(t => !next.some(n => n.id === t.id)).map(t => t.id);
    return save({ tests: next }, async () => {
      if (rows.length) {
        const res = await supabase.from('practice_tests').upsert(rows.map(t => ({ ...t, user_id: userId })));
        if (res.error) return res;
      }
      return ids.length ? supabase.from('practice_tests').delete().eq('user_id', userId).in('id', ids) : { error: null };
    });
  }, [userId, save]);

  const setOff = useCallback((day, isOff) => save({ off: { ...shown.current.off, [day]: isOff } },
    () => supabase.from('study_days_off').upsert({ user_id: userId, day, is_off: isOff }, { onConflict: 'user_id,day' })), [userId, save]);

  const addPlan = useCallback((day, body) => {
    const id = newId();
    return save({ plans: [...shown.current.plans, { id, day, body }] }, () => supabase.from('study_plans').insert({ id, user_id: userId, plan_date: day, body }));
  }, [userId, save]);
  const removePlan = useCallback((id) => save({ plans: shown.current.plans.filter(p => p.id !== id) },
    () => supabase.from('study_plans').delete().eq('user_id', userId).eq('id', id)), [userId, save]);

  return { ...state, load, setSettings, setTests, setOff, addPlan, removePlan };
}

export function newId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ (window.crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
}
