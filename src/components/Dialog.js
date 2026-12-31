import { useEffect, useRef } from 'react';
import { FONT, Z, fs } from '../lib/theme';
import { useBackClose } from '../lib/backStack';

/** A centred popup. Escape, Back and a tap outside close it. */
export default function Dialog({ t, title, label, onClose, children, footer, role = 'dialog' }) {
  const ref = useRef(null);
  useBackClose(true, onClose);
  useEffect(() => {
    const from = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const els = [...ref.current.querySelectorAll('button:not(:disabled), input:not([type="file"])')];
      const first = els[0], end = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); end?.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); from?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: Z.modal, display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div ref={ref} tabIndex={-1} className="mb-dialog" role={role} aria-modal="true" aria-label={label || title} onClick={e => e.stopPropagation()}
        style={{ background: t.surface, color: t.text, borderRadius: 20, maxWidth: 520, width: '100%', maxHeight: 'calc(100dvh - 32px)', display: 'flex',
          flexDirection: 'column', boxShadow: `0 8px 32px ${t.shadowStrong}`, fontFamily: 'Inter,sans-serif', outline: 'none' }}>
        <h2 style={{ margin: 0, padding: '20px 20px 12px', fontSize: fs(18), fontWeight: FONT.weight.semibold }}>{title}</h2>
        <div style={{ overflowY: 'auto', padding: '4px 20px 20px' }}>{children}</div>
        <div style={{ padding: '12px 20px 18px', borderTop: `1px solid ${t.border}` }}>{footer}</div>
      </div>
    </div>
  );
}
