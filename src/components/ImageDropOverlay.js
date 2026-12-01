import React from 'react';
import { createPortal } from 'react-dom';
import { useTheme, RADIUS, FONT } from '../lib/theme';
import { IconImages } from '../lib/icons';

// Full-window cue while image files are dragged over a screen that accepts
// them (see lib/imageInput.js useImageDrop). Portaled to <body> so an
// animated (transformed) ancestor can't pin it to itself; never intercepts
// pointer events, so the drop still lands on the page underneath.
export default function ImageDropOverlay({ show, color }) {
  const { t } = useTheme();
  if (!show || typeof document === 'undefined') return null;
  return createPortal(
    <div data-testid="image-drop-overlay" aria-hidden="true" style={{
      position: 'fixed', inset: 12, zIndex: 10000, pointerEvents: 'none',
      border: `3px dashed ${color}`, borderRadius: RADIUS.xl,
      background: `${color}14`, display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '12px 20px',
        background: t.surface, color: t.text, borderRadius: RADIUS.pill,
        fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, fontFamily: 'Inter,sans-serif',
        boxShadow: '0 8px 30px rgba(0,0,0,.18)',
      }}>
        <IconImages size={18} style={{ color }} /> Drop images to add them
      </div>
    </div>,
    document.body
  );
}
