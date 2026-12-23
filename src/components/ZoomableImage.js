// components/ZoomableImage.js
//
// The image viewers' own zoom (entry page, Review Queue, System Review).
// They used to rely on the browser's page pinch-zoom, which doesn't work
// when the page can't be zoomed (an iPhone home-screen app with the
// viewport's maximum-scale=1, which stops iOS zooming into text fields).
// This handles it inside the viewer instead:
//   - two-finger pinch (with pan) on touch screens,
//   - double-tap / double-click to zoom in at that spot, again to reset,
//   - drag to pan once zoomed,
//   - mouse wheel / trackpad pinch,
//   - − / + / reset buttons, and the - + 0 keys.
// touch-action:none limits this to the viewer: the rest of the page keeps
// the browser's own gestures. Geometry lives in lib/zoomMath.js.
import { useCallback, useEffect, useRef, useState } from 'react';
import { IDENTITY, MAX_SCALE, DOUBLE_TAP_SCALE, zoomAround, pinchView, settleView, wheelFactor, clamp } from '../lib/zoomMath';
import { imageSrc } from '../lib/imageUrl';

const TAP_SLOP = 8;          // px a tap may wander
const DOUBLE_TAP_MS = 300;
const SETTLE = 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * src, alt
 * maxWidth / maxHeight — the image's normal (unzoomed) size limits (CSS).
 * onBackdropTap — a tap outside the image while not zoomed (closes the viewer).
 * onSwipe(dir) — optional: a horizontal swipe while not zoomed, dir -1 / +1.
 */
export default function ZoomableImage({ src, alt = '', maxWidth = '90vw', maxHeight = '85vh', radius = 8,
  onBackdropTap, onSwipe, animation }) {
  const surface = useRef(null);
  const img = useRef(null);
  const view = useRef({ ...IDENTITY });
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const lastTap = useRef(null);
  const [pct, setPct] = useState(100);

  const center = () => {
    const r = surface.current.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const rel = (e) => { const c = center(); return { x: e.clientX - c.x, y: e.clientY - c.y }; };

  const apply = (v, animate) => {
    view.current = v;
    const el = img.current;
    if (!el) return;
    el.style.transition = animate ? SETTLE : 'none';
    el.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.s})`;
  };
  const settle = useCallback((v, animate = true) => {
    const el = img.current; const box = surface.current;
    if (!el || !box) return;
    const next = settleView(v, { w: el.offsetWidth, h: el.offsetHeight }, { w: box.clientWidth, h: box.clientHeight });
    apply(next, animate);
    setPct(Math.round(next.s * 100));
  }, []);

  const zoomTo = useCallback((s, p = { x: 0, y: 0 }) => settle(zoomAround(view.current, clamp(s, 1, MAX_SCALE), p)), [settle]);

  // Wheel / trackpad pinch (non-passive so the page doesn't scroll or zoom).
  useEffect(() => {
    const el = surface.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const s = clamp(view.current.s * wheelFactor(e.deltaY, e.ctrlKey, e.deltaMode), 1, MAX_SCALE);
      const r = el.getBoundingClientRect();
      const p = { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
      settle(zoomAround(view.current, s, p), false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [settle]);

  // Keyboard: + / - / 0.
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(view.current.s * 1.5); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(view.current.s / 1.5); }
      else if (e.key === '0') { e.preventDefault(); settle({ ...IDENTITY }); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [zoomTo, settle]);

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    surface.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts; const c = center();
      gesture.current = { type: 'pinch', start: { ...view.current },
        m0: { x: (a.x + b.x) / 2 - c.x, y: (a.y + b.y) / 2 - c.y }, d0: Math.hypot(a.x - b.x, a.y - b.y) };
    } else if (pts.length === 1) {
      gesture.current = { type: 'pan', start: { ...view.current }, p0: { x: e.clientX, y: e.clientY },
        t0: performance.now(), moved: false, onImage: e.target === img.current };
    }
  };

  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.type === 'pinch') {
      const [a, b] = [...pointers.current.values()]; const c = center();
      const m = { x: (a.x + b.x) / 2 - c.x, y: (a.y + b.y) / 2 - c.y };
      apply(pinchView(g.start, g.m0, g.d0, m, Math.hypot(a.x - b.x, a.y - b.y)), false);
      return;
    }
    const dx = e.clientX - g.p0.x; const dy = e.clientY - g.p0.y;
    if (!g.moved && Math.hypot(dx, dy) > TAP_SLOP) g.moved = true;
    if (g.moved && g.start.s > 1.001) apply({ s: g.start.s, x: g.start.x + dx, y: g.start.y + dy }, false);
  };

  const onPointerUp = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === 'pinch') {
      if (pointers.current.size === 0) { gesture.current = null; settle(view.current); }
      else {
        // One finger still down: carry on as a pan from here.
        const [p] = [...pointers.current.values()];
        settle(view.current, false);
        gesture.current = { type: 'pan', start: { ...view.current }, p0: p, t0: performance.now(), moved: true, onImage: false };
      }
      return;
    }
    gesture.current = null;
    if (e.type === 'pointercancel') { settle(view.current); return; }
    const dx = e.clientX - g.p0.x; const dy = e.clientY - g.p0.y;
    const zoomed = view.current.s > 1.001;
    if (g.moved) {
      if (zoomed) settle(view.current);
      else if (onSwipe && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1);
      return;
    }
    // A tap.
    const now = performance.now();
    const prev = lastTap.current;
    if (prev && now - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30 && (g.onImage || zoomed)) {
      lastTap.current = null;
      if (zoomed) settle({ ...IDENTITY });
      else zoomTo(DOUBLE_TAP_SCALE, rel(e));
      return;
    }
    lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    if (!g.onImage && !zoomed) onBackdropTap?.();
  };

  const zoomed = pct > 100;
  return (
    <div ref={surface} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
        cursor: zoomed ? 'grab' : 'default' }}>
      <img ref={img} src={imageSrc(src)} alt={alt} draggable={false}
        style={{ maxWidth, maxHeight, borderRadius: radius, objectFit: 'contain', display: 'block',
          transformOrigin: 'center center', willChange: 'transform', cursor: zoomed ? 'grab' : 'zoom-in',
          WebkitUserDrag: 'none', WebkitTouchCallout: 'none', animation }} />

      {/* Zoom controls */}
      <div onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}
        style={{ position: 'absolute', left: '50%', bottom: 'max(18px, env(safe-area-inset-bottom))', transform: 'translateX(-50%)',
          display: 'flex', alignItems: 'center', gap: 2, padding: 4, borderRadius: 999,
          background: 'rgba(20,20,24,.72)', boxShadow: '0 6px 24px rgba(0,0,0,.35)', backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)', color: '#fff', fontFamily: 'Inter,sans-serif' }}>
        <ZoomBtn label="Zoom image out" disabled={pct <= 100} onClick={() => zoomTo(view.current.s / 1.5)}>−</ZoomBtn>
        <button type="button" onClick={() => settle({ ...IDENTITY })} disabled={!zoomed} aria-label="Reset image zoom" title="Reset zoom (0)"
          style={{ minWidth: 58, height: 36, border: 'none', borderRadius: 999, background: 'transparent', color: '#fff',
            fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', cursor: zoomed ? 'pointer' : 'default', padding: '0 6px' }}>
          {pct}%
        </button>
        <ZoomBtn label="Zoom image in" disabled={pct >= MAX_SCALE * 100} onClick={() => zoomTo(view.current.s * 1.5)}>+</ZoomBtn>
      </div>
    </div>
  );
}

function ZoomBtn({ label, onClick, disabled, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
      style={{ width: 36, height: 36, border: 'none', borderRadius: 999, background: 'transparent', color: '#fff',
        fontSize: 20, lineHeight: 1, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.4 : 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </button>
  );
}
