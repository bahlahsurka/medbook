// components/landing/ImageLightbox.js
//
// Expandable images for the landing page. <ExpandableImage> renders the
// picture as a button; tapping it opens <ImageLightbox>, which grows the
// image out of the spot it was tapped (a FLIP animation) into a full-screen
// view on the same dark scrim the app's own entry lightbox uses
// (DetailView.js). Inside, tapping the image (or the zoom button) zooms to
// full resolution around the tapped point and the view scrolls/pans
// natively, which is what makes a dense diagram readable on a phone.
// Escape, the close button or the backdrop close it, focus returns to the
// image that opened it, and the page underneath doesn't scroll meanwhile.
// With reduced motion it opens and closes without the grow animation.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Z } from '../../lib/theme';
import { IconX, IconZoom, IconZoomOut, IconMaximize } from '../../lib/icons';
import { gsap } from './gsap';

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// The largest size that fits the viewport (with room for the controls),
// keeping the image's own aspect ratio and never upscaling past 2x.
export function fitSize(w, h, vw, vh) {
  const maxW = vw * 0.92, maxH = vh * 0.8;
  const s = Math.min(maxW / w, maxH / h, 2);
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

function ChromeButton({ onClick, label, children, style, btnRef }) {
  return (
    <button ref={btnRef} type="button" onClick={onClick} aria-label={label} title={label} className="mb-lb-btn"
      style={{ background: 'rgba(17,19,24,.66)', border: '1px solid rgba(255,255,255,.16)', color: '#fff', cursor: 'pointer',
        backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 4px 14px rgba(0,0,0,.25)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 999,
        fontFamily: 'Inter, sans-serif', fontSize: 13, fontWeight: 600, minWidth: 40, height: 40,
        padding: '0 12px', ...style }}>
      {children}
    </button>
  );
}

export function ImageLightbox({ image, originEl, onClose, overlay, actions }) {
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [zoomed, setZoomed] = useState(false);
  const scroller = useRef(null);
  const frame = useRef(null);
  const scrim = useRef(null);
  const closeBtn = useRef(null);
  const closing = useRef(false);
  const zoomAt = useRef(null);

  const fit = fitSize(image.width, image.height, vp.w, vp.h);
  const big = (() => {
    const w = Math.max(image.width, fit.w * 1.8);
    return { w: Math.round(w), h: Math.round(w * image.height / image.width) };
  })();
  const size = zoomed ? big : fit;

  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus({ preventScroll: true });
    return () => { window.removeEventListener('resize', onResize); document.body.style.overflow = prevOverflow; };
  }, []);

  // Grow out of the tapped thumbnail.
  useLayoutEffect(() => {
    const el = frame.current;
    gsap.fromTo(scrim.current, { opacity: 0 }, { opacity: 1, duration: reducedMotion() ? 0 : 0.3, ease: 'power1.out' });
    if (!originEl || reducedMotion()) return;
    const from = originEl.getBoundingClientRect();
    const to = el.getBoundingClientRect();
    if (!from.width || !to.width) return;
    gsap.fromTo(el, {
      x: from.left + from.width / 2 - (to.left + to.width / 2),
      y: from.top + from.height / 2 - (to.top + to.height / 2),
      scaleX: from.width / to.width, scaleY: from.height / to.height,
    }, { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.55, ease: 'power3.out' });
  }, []);

  // Keep the tapped point under the finger/cursor after zooming in.
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    if (zoomed && zoomAt.current) {
      const { fx, fy } = zoomAt.current;
      sc.scrollLeft = fx * big.w - sc.clientWidth / 2 + 32;
      sc.scrollTop = fy * big.h - sc.clientHeight / 2 + 32;
    } else {
      sc.scrollLeft = 0; sc.scrollTop = 0;
    }
  }, [zoomed]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const done = () => { onClose(); originEl?.focus?.({ preventScroll: true }); };
    if (reducedMotion() || !originEl || zoomed) {
      gsap.to(scrim.current, { opacity: 0, duration: reducedMotion() ? 0 : 0.2, onComplete: done });
      return;
    }
    const from = originEl.getBoundingClientRect();
    const to = frame.current.getBoundingClientRect();
    gsap.to(frame.current, {
      x: from.left + from.width / 2 - (to.left + to.width / 2),
      y: from.top + from.height / 2 - (to.top + to.height / 2),
      scaleX: from.width / to.width, scaleY: from.height / to.height,
      duration: 0.4, ease: 'power3.inOut',
    });
    gsap.to(scrim.current, { opacity: 0, duration: 0.4, ease: 'power1.in', onComplete: done });
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }); // re-bound each render so close() sees the current zoom state

  const toggleZoom = (e) => {
    if (e && e.currentTarget && e.clientX != null && !zoomed) {
      const r = e.currentTarget.getBoundingClientRect();
      zoomAt.current = { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
    } else {
      zoomAt.current = { fx: 0.5, fy: 0.5 };
    }
    setZoomed(z => !z);
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={image.alt} className="mb-lightbox"
      style={{ position: 'fixed', inset: 0, zIndex: Z.lightbox, fontFamily: 'Inter, sans-serif' }}>
      <div ref={scrim} onClick={close} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.92)' }} />
      <div ref={scroller} onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        style={{ position: 'absolute', inset: 0, overflow: zoomed ? 'auto' : 'hidden', display: 'grid',
          placeItems: zoomed ? 'start' : 'center', padding: zoomed ? 32 : 0, boxSizing: 'border-box',
          overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}>
        <div ref={frame} style={{ position: 'relative', width: size.w, height: size.h, flexShrink: 0,
          borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 30px 80px rgba(0,0,0,.5)',
          transformOrigin: '50% 50%' }}>
          <img src={image.src} alt={image.alt} width={image.width} height={image.height} draggable={false}
            onClick={toggleZoom}
            style={{ display: 'block', width: '100%', height: '100%', cursor: zoomed ? 'zoom-out' : 'zoom-in',
              userSelect: 'none' }} />
          {overlay}
        </div>
      </div>

      <div style={{ position: 'absolute', top: 14, left: 14, right: 14, display: 'flex', alignItems: 'center', gap: 8,
        pointerEvents: 'none' }}>
        <span style={{ color: 'rgba(255,255,255,.86)', fontSize: 13, fontWeight: 500, background: 'rgba(17,19,24,.66)',
          backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
          borderRadius: 999, padding: '7px 13px', maxWidth: '50vw', overflow: 'hidden', textOverflow: 'ellipsis',
          whiteSpace: 'nowrap' }}>{image.caption}</span>
        <span style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 8, pointerEvents: 'auto' }}>
          {actions}
          <ChromeButton onClick={() => toggleZoom()} label={zoomed ? 'Zoom out' : 'Zoom in'}>
            {zoomed ? <IconZoomOut size={17} /> : <IconZoom size={17} />}
          </ChromeButton>
          <ChromeButton btnRef={closeBtn} onClick={close} label="Close" style={{ padding: 0, width: 40 }}>
            <IconX size={18} />
          </ChromeButton>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// The thumbnail: the picture itself is the button. A small "expand" badge
// sits in the corner (always shown on touch screens, on hover elsewhere).
export function ExpandableImage({ image, imgStyle, overlay, lightboxOverlay, actions, label, className }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  return (
    <>
      <button ref={btn} type="button" onClick={() => setOpen(true)} className={`mb-expand ${className || ''}`}
        aria-label={label || `Expand image: ${image.caption}`}
        style={{ position: 'relative', display: 'block', width: '100%', padding: 0, margin: 0, border: 'none',
          background: 'none', cursor: 'zoom-in', borderRadius: 'inherit', overflow: 'hidden' }}>
        <img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" decoding="async"
          style={{ display: 'block', width: '100%', height: 'auto', ...imgStyle }} />
        {overlay}
        <span className="mb-expand-badge" aria-hidden="true" style={{ position: 'absolute', right: 10, bottom: 10,
          width: 34, height: 34, borderRadius: 999, background: 'rgba(17,19,24,.72)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconMaximize size={15} />
        </span>
      </button>
      {open && <ImageLightbox image={image} originEl={btn.current} onClose={() => setOpen(false)}
        overlay={lightboxOverlay} actions={actions} />}
    </>
  );
}

// A standalone expand button, for an image whose own tap already does
// something else (the occlusion card reveals its labels). The viewer still
// grows out of the image itself (originRef), not out of the button.
export function ExpandButton({ image, originRef, label, lightboxOverlay, actions, style }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={label} title={label} className="mb-expand-btn"
        style={{ width: 34, height: 34, borderRadius: 999, border: 'none', background: 'rgba(17,19,24,.72)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-in', padding: 0, ...style }}>
        <IconMaximize size={15} />
      </button>
      {open && <ImageLightbox image={image} originEl={originRef?.current} onClose={() => setOpen(false)}
        overlay={lightboxOverlay} actions={actions} />}
    </>
  );
}
