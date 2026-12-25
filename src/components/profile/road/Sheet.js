// components/profile/road/Sheet.js — the page's colours, and its one kind of
// pop-up: a drawer on phones, a card on wide windows. It sits on <body>, so
// nothing on the page can clip it.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme, Z } from '../../../lib/theme';
import { useBackClose } from '../../../lib/backStack';
import { mutedText } from '../fields';

/** useTheme() tokens as the custom properties road.css reads. */
export function roadVars(t, isDark) {
  return { '--bg': t.bg, '--sf': t.surface, '--s2': isDark ? t.surface2 : t.surface3, '--bd': t.border, '--tx': t.text, '--t2': t.text2, '--t3': mutedText(t),
    '--ac': '#2563eb', '--acT': isDark ? t.navActiveText : '#1d4ed8', '--soft': isDark ? '#41639f' : '#8fb1f3', '--red': isDark ? '#f0524f' : t.danger,
    '--un': isDark ? '#444c59' : '#c1c8d1', '--sh': t.shadowStrong, '--ov': t.overlay, '--cs': t.name };
}

export const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function Sheet({ label, onClose, children }) {
  const { t, isDark } = useTheme();
  const ref = useRef(null);
  const [closing, setClosing] = useState(false);
  const done = useRef(onClose);
  done.current = onClose;
  const close = useCallback(() => {
    if (calm()) { done.current(); return; }
    setClosing(true);
    setTimeout(() => done.current(), 200);
  }, []);
  useBackClose(true, close);

  useLayoutEffect(() => {
    const from = document.activeElement;
    ref.current.focus({ preventScroll: true });
    return () => { if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  useLayoutEffect(() => { ref.current.focus({ preventScroll: true }); ref.current.scrollTop = 0; }, [label]); // one sheet leading to another
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const els = [...ref.current.querySelectorAll('button:not(:disabled), input, select')], at = document.activeElement, end = els[els.length - 1];
      if (e.shiftKey ? at === els[0] || at === ref.current : at === end || !els.length) { e.preventDefault(); (e.shiftKey ? end : els[0])?.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [close]);

  // Drag it away on a phone; a quick flick is enough.
  const drag = useRef(null);
  const down = (e) => {
    if (window.innerWidth >= 660 || drag.current || ref.current.scrollTop > 0 || e.target.closest('input, select')) return;
    drag.current = { y: e.clientY, at: performance.now(), dy: 0, id: e.pointerId };
  };
  const move = (e) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    g.dy = e.clientY - g.y;
    if (Math.abs(g.dy) > 4) { ref.current.style.transition = 'none'; ref.current.style.transform = `translateY(${g.dy > 0 ? g.dy : g.dy / 6}px)`; }
  };
  const up = () => {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    ref.current.style.transition = '';
    ref.current.style.transform = '';
    if (g.dy > 120 || (g.dy > 24 && g.dy / (performance.now() - g.at) > 0.35)) close();
  };

  return createPortal(
    <div style={{ position: 'relative', zIndex: Z.modal }}>
      <div className="xr xr-scrim" style={roadVars(t, isDark)} data-closing={closing || undefined} onClick={close} />
      <div ref={ref} className="xr xr-sheet" style={{ ...roadVars(t, isDark), touchAction: 'pan-y' }} data-closing={closing || undefined}
        role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {typeof children === 'function' ? children(close) : children}
      </div>
    </div>, document.body);
}

/** The element's own width, kept up to date. */
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setW(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

/** The app scrolls inside its own pane, not the window. */
export function scrollerOf(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return document.scrollingElement;
}
export const jumpTo = (el) => {
  if (!el) return;
  el.closest('section').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
};

/** Reveals a section once, when it first scrolls into view. */
export function useReveal() {
  const ref = useRef(null);
  const [on, setOn] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (on || !ref.current) return undefined;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); o.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [on]);
  return { ref, 'data-on': on || undefined };
}
