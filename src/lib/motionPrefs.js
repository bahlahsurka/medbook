// lib/motionPrefs.js
//
// "Reduce animations" (account menu). When on, the System page backdrops
// show one still frame: no drift, no icon draw-in, no breathing. Saved on
// this device only (it's about this device's battery and comfort), and
// read through useSyncExternalStore so every open backdrop follows a change
// at once. The OS-level prefers-reduced-motion is honoured separately, and
// always wins.
import { useSyncExternalStore } from 'react';

const KEY = 'medbook_reduce_animations';
const listeners = new Set();
let value = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();

export function getReduceAnimations() { return value; }
export function setReduceAnimations(next) {
  value = !!next;
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* storage blocked: this session only */ }
  listeners.forEach(fn => fn());
}
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useReduceAnimations = () => useSyncExternalStore(subscribe, getReduceAnimations, () => false);

const RM_QUERY = '(prefers-reduced-motion: reduce)';
const subscribeRM = (fn) => {
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(RM_QUERY) : null;
  mq?.addEventListener?.('change', fn);
  return () => mq?.removeEventListener?.('change', fn);
};
const getRM = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(RM_QUERY).matches : false);
/** True when the OS asks for reduced motion OR the app's own toggle is on. */
export function useStillBackdrops() {
  const os = useSyncExternalStore(subscribeRM, getRM, () => false);
  return useReduceAnimations() || os;
}
