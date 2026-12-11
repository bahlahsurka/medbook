// lib/backStack.js
//
// Back closes overlays first. Opening a modal, drawer, lightbox, fullscreen
// mode or select mode adds one history entry on the SAME URL (marked in the
// history entry's state), so the browser's Back, the Android back gesture or
// an installed PWA's back pops that entry and closes the overlay instead of
// leaving the screen. Closing the overlay any other way (its X, Escape, a tap
// outside) removes its entry again, so Back is never "used up" by an overlay
// that is already gone.
//
//   useBackClose(open, onClose)
//
// Outside <BackStackProvider> (e.g. a component rendered on its own in a
// test) the hook does nothing.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

const KEY = 'mbOverlays';
const Ctx = createContext(null);

const stackOf = (state) => (Array.isArray(state?.[KEY]) ? state[KEY] : []);
// React Router keeps its own position counter in history.state.idx.
const historyIdx = () => {
  try { const i = window.history.state?.idx; return typeof i === 'number' ? i : null; } catch { return null; }
};
const newId = () => `o${Math.random().toString(36).slice(2, 10)}`;

export function BackStackProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const open = useRef(new Set());     // overlay ids currently open
  const popping = useRef(new Set());  // ids already being removed by a close
  const lastIdx = useRef(historyIdx());
  const first = useRef(true);
  // The router's current location, kept fresh during render so a closing
  // overlay (even one being unmounted by a route change) sees where the
  // app actually is now, not where it was when it last rendered.
  const latest = useRef(location);
  latest.current = location;

  // A history entry can outlive its overlay: after a reload, or when the
  // screen that owned it was left while it was open. Landing on one is a
  // "dead" Back press (nothing visibly changes), so step past it in the
  // direction the user was going; on the first load just clear the marker.
  useEffect(() => {
    const idx = historyIdx();
    const prev = lastIdx.current;
    lastIdx.current = idx;
    popping.current.clear();
    const stack = stackOf(location.state);
    const isFirst = first.current;
    first.current = false;
    if (!stack.length) return;
    const top = stack[stack.length - 1];
    if (open.current.has(top)) return;
    if (isFirst) {
      const { [KEY]: _drop, ...rest } = location.state || {};
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: Object.keys(rest).length ? rest : null });
      return;
    }
    if (navType !== 'POP') return;
    const forward = idx != null && prev != null && idx > prev;
    navigate(forward ? 1 : -1);
  }, [location.key]);

  const value = useMemo(() => ({ location, navigate, open, popping, latest }), [location, navigate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBackClose(isOpen, onClose) {
  const ctx = useContext(Ctx);
  const id = useRef(null);
  if (!id.current) id.current = newId();
  const status = useRef('none'); // 'none' | 'pushing' | 'pushed'
  const pushedPath = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  // Removes this overlay's entry (and any opened on top of it) from history.
  const popSelf = () => {
    const c = ctxRef.current;
    if (!c) return;
    // In the browser, window.history is updated the moment a navigation
    // starts (before React has re-rendered with it), so it is the freshest
    // view of where the app is; elsewhere (tests) use the router's own.
    const browser = typeof window.history.state?.idx === 'number';
    const now = browser
      ? { state: window.history.state?.usr, pathname: window.location.pathname }
      : c.latest.current;
    const stack = stackOf(now.state);
    const at = stack.indexOf(id.current);
    if (at < 0 || c.popping.current.has(id.current)) return;
    if (now.pathname !== pushedPath.current) return;
    stack.slice(at).forEach((x) => c.popping.current.add(x));
    c.navigate(-(stack.length - at));
  };

  // Open → add an entry; closed by the UI → remove it.
  useEffect(() => {
    if (!ctx) return;
    const self = id.current;
    if (isOpen && status.current === 'none') {
      status.current = 'pushing';
      ctx.open.current.add(self);
      const loc = ctx.location;
      pushedPath.current = loc.pathname;
      const state = { ...(loc.state || {}), [KEY]: [...stackOf(loc.state), self] };
      ctx.navigate(`${loc.pathname}${loc.search}${loc.hash}`, { state });
    } else if (!isOpen && status.current !== 'none') {
      const wasPushed = status.current === 'pushed';
      status.current = 'none';
      ctx.open.current.delete(self);
      if (wasPushed) popSelf();
    }
  }, [isOpen]);

  // Watch history: our entry landed, or Back popped it.
  const stackKey = ctx ? stackOf(ctx.location.state).join('|') : '';
  useEffect(() => {
    if (!ctx) return;
    const self = id.current;
    const has = stackOf(ctx.location.state).includes(self);
    if (status.current === 'pushing' && has) { status.current = 'pushed'; return; }
    if (status.current === 'pushed' && !has) {
      status.current = 'none';
      ctx.open.current.delete(self);
      onCloseRef.current?.();
      return;
    }
    // Closed before its entry even landed: take the entry back off.
    if (status.current === 'none' && has && !ctx.popping.current.has(self)) popSelf();
  }, [stackKey, ctx?.location.key]);

  // Unmounted while open (its screen re-rendered it away on the same URL).
  useLayoutEffect(() => () => {
    const c = ctxRef.current;
    if (!c) return;
    c.open.current.delete(id.current);
    if (status.current === 'pushed') { status.current = 'none'; popSelf(); }
  }, []);
}
