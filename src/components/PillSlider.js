import { useLayoutEffect, useRef } from 'react';

// The selected-pill background that slides from one option to the next.
// Drop it in as the first child of a pill group (the group gets the class
// `mb-pill-track`): it follows whichever child has aria-pressed="true",
// sizing and moving itself to that child, and the child's own selected
// background is hidden (see motion.css) so only this one shows. A child
// marked data-pill-skip (e.g. an independent toggle in the same row) is
// ignored and keeps its own look.
const ACTIVE = ':scope > [aria-pressed="true"]:not([data-pill-skip])';
// Last position per `memoryKey`, for groups that remount when the choice
// changes (e.g. tabs that switch the route): the new copy starts where the
// old one was and slides from there.
const LAST = new Map();

export default function PillSlider({ style, className = '', memoryKey }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const track = el && el.parentElement;
    if (!track) return undefined;
    let first = true;
    let last = null;
    const place = () => {
      const on = track.querySelector(ACTIVE);
      if (!on || !on.offsetWidth) { el.style.opacity = '0'; return; }
      const set = (r) => {
        el.style.width = `${r.w}px`; el.style.height = `${r.h}px`;
        el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      };
      const next = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
      el.style.opacity = '1';
      if (first) {
        // Appear in place the first time (or where the previous copy was).
        el.style.transition = 'none';
        set((memoryKey && LAST.get(memoryKey)) || next);
        void el.offsetWidth;
        el.style.transition = '';
        first = false;
      }
      set(next);
      // In a row that scrolls sideways, bring a newly chosen option fully into view.
      if (last && last !== on && track.scrollWidth > track.clientWidth) {
        const gap = 24, left = next.x - gap, right = next.x + next.w + gap;
        const to = left < track.scrollLeft ? left : right > track.scrollLeft + track.clientWidth ? right - track.clientWidth : null;
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (to !== null) track.scrollTo?.({ left: to, behavior: still ? 'auto' : 'smooth' });
      }
      last = on;
      if (memoryKey) LAST.set(memoryKey, next);
    };
    place();
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => { watch(); place(); }) : null;
    mo?.observe(track, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled'] });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    function watch() { if (ro) { ro.observe(track); Array.from(track.children).forEach(c => ro.observe(c)); } }
    watch();
    return () => { mo?.disconnect(); ro?.disconnect(); };
  }, [memoryKey]);
  return <span ref={ref} aria-hidden className={`mb-pill-slider ${className}`} style={{ opacity: 0, ...style }} />;
}
