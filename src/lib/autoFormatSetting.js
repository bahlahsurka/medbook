// "Format notes when I paste" (My Profile): whether a paste is auto formatted.
// Off until someone turns it on. Add entry offers it once per account
// (FormatOffer.js): a user with no answer yet has not been offered it.
// Saved to the account (Supabase auth user_metadata, no table), like the text
// zoom in uiZoom.js, and cached here so it applies before the session is known.
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';

const STORAGE_KEY = 'medbook_format_on_paste';
const META_KEY = 'format_on_paste';
const SYNC_DELAY_MS = 600;

let userId = null;
let choice = null; // true, false, or null: not offered yet
try { ({ userId = null, choice = null } = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}); } catch { /* storage blocked */ }
let offering = false; // the offer is on screen; here, so it survives Add entry mounting again
const listeners = new Set();
let syncTimer = null;

function setLocal(next) {
  choice = next;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId, choice })); } catch { /* storage blocked */ }
  listeners.forEach(fn => fn());
}

export const getFormatOnPaste = () => choice === true;

export function setFormatOnPaste(next) {
  if (next === choice) return;
  setLocal(next);
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncTimer = null;
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session) await supabase.auth.updateUser({ data: { [META_KEY]: choice } });
    } catch { /* offline: this device keeps it; the next change retries */ }
  }, SYNC_DELAY_MS);
}

/** Adopt the account's choice. A change made here that isn't sent yet wins. */
export function syncFormatOnPasteFromUser(user) {
  if (!user) return;
  if (user.id !== userId) { // another account on this device starts fresh
    clearTimeout(syncTimer); syncTimer = null;
    userId = user.id; offering = false;
    setLocal(null);
  }
  const saved = user.user_metadata?.[META_KEY];
  if (typeof saved === 'boolean' && !syncTimer && saved !== choice) setLocal(saved);
}

/**
 * Puts the offer on screen, once per account. Asks the server first: another
 * device may have shown it. Seen counts as "off", so it never comes back.
 */
export async function offerFormatOnPaste() {
  if (choice !== null) return;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return; // offline: offer it another time
  syncFormatOnPasteFromUser(data.user);
  if (choice !== null) return;
  offering = true;
  setFormatOnPaste(false);
}

export function closeFormatOffer() {
  offering = false;
  listeners.forEach(fn => fn());
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const isOffering = () => offering;
export const useFormatOnPaste = () => useSyncExternalStore(subscribe, getFormatOnPaste, getFormatOnPaste);
export const useFormatOffer = () => useSyncExternalStore(subscribe, isOffering, isOffering);
