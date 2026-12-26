import { useEffect } from 'react';

/**
 * Keyboard for the full-screen image viewers: ← and → change image, Esc closes.
 * Listens before the screen behind it and keeps the arrows to itself, so an
 * entry or a review card never moves while an image is open on top.
 */
export function useLightboxKeys(count, setIdx, onClose) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (count > 1) setIdx(i => (i + step + count) % count);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [count, setIdx, onClose]);
}
