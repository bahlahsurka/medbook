// "Format notes when I paste" (My Profile): whether a paste is auto formatted.
// On unless switched off. Saved to the account (Supabase auth
// user_metadata.auto_format_paste, no table), like the text zoom in uiZoom.js,
// and cached here so it applies before the session is known.
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';

const STORAGE_KEY = 'medbook_auto_format_paste';
const META_KEY = 'auto_format_paste';
const SYNC_DELAY_MS = 600;

let on = true;
try { on = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* storage blocked */ }
const listeners = new Set();
let syncTimer = null;

function setLocal(next) {
  on = next;
  try { localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off'); } catch { /* storage blocked */ }
  listeners.forEach(fn => fn());
}

export const getFormatOnPaste = () => on;

export function setFormatOnPaste(next) {
  if (next === on) return;
  setLocal(next);
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncTimer = null;
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session) await supabase.auth.updateUser({ data: { [META_KEY]: on } });
    } catch { /* offline: this device keeps it; the next change retries */ }
  }, SYNC_DELAY_MS);
}

/** Adopt the account's choice. A change made here that isn't sent yet wins. */
export function syncFormatOnPasteFromUser(user) {
  const saved = user?.user_metadata?.[META_KEY];
  if (typeof saved === 'boolean' && !syncTimer && saved !== on) setLocal(saved);
}

export const useFormatOnPaste = () => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, getFormatOnPaste, getFormatOnPaste);
