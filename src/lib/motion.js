import { useEffect, useRef, useState } from 'react';

// Motion helpers shared by every screen. The CSS half lives in
// src/styles/motion.css; this file holds what CSS can't do on its own.

export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

// Count-up animations are skipped under Jest (tests assert final text) and
// wherever requestAnimationFrame or motion is unavailable.
function canAnimate() {
  return process.env.NODE_ENV !== 'test'
    && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    && !prefersReducedMotion();
}

const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));

/**
 * Tweens a number from its previous value (0 on first mount) to `value`.
 * Returns the in-between value to render.
 */
export function useCountUp(value, { duration = 1100, delay = 0 } = {}) {
  const target = Number.isFinite(value) ? value : 0;
  const animate = canAnimate();
  const [shown, setShown] = useState(animate ? 0 : target);
  const fromRef = useRef(animate ? 0 : target);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  useEffect(() => {
    if (!animate) { setShown(target); return undefined; }
    const from = shownRef.current;
    fromRef.current = from;
    if (from === target) return undefined;
    let raf = 0;
    let start = 0;
    const step = (now) => {
      if (!start) start = now + delay;
      const p = Math.max(0, Math.min(1, (now - start) / duration));
      setShown(from + (target - from) * easeOutExpo(p));
      if (p < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [target, animate, duration, delay]);

  return animate ? shown : target;
}

/**
 * <CountUp value={491} /> renders a number that counts up to `value`.
 * `format` turns the in-between number into text (defaults to a rounded,
 * locale-grouped integer); `decimals` rounds before formatting.
 */
export function CountUp({ value, decimals = 0, format, duration, delay, suffix = '' }) {
  const v = useCountUp(value, { duration, delay });
  const rounded = decimals > 0 ? Number(v.toFixed(decimals)) : Math.round(v);
  const text = format ? format(rounded) : rounded.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return <>{text}{suffix}</>;
}

/** Inline style for a stagger delay: style={delay(2)} → --d: 110ms. */
export function delay(step, stepMs = 55, base = 0) {
  return { '--d': `${base + step * stepMs}ms` };
}
