// components/SourceEntryModal.js
//
// "Source" on a flashcard: a read-only reading sheet for the entry the card
// came from, opened over the study session (closing it returns to the same
// card, since the session never unmounts underneath). It shows what helps
// while studying — the title, the Review notes with their highlights beside
// Key Points, the images full width, then the latest Visual Learning
// diagram — and
// nothing for editing. Sections with nothing saved are left out; this
// sheet never calls the AI.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { SYS_COLOR } from '../lib/constants';
import { useTheme, SPACE, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { IconX, IconSearch } from '../lib/icons';
import { useContentHash } from '../lib/contentHash';
import { getSavedKeyPoints, isKeyPointsStale } from '../lib/keyPoints';
import { normalizeSections } from '../services/ai';
import { RenderedNotes } from './DetailView';
import ReviewKeyPoints, { hasKeyPoints } from './ReviewKeyPoints';
import { ReviewCardDiagram } from './ReviewVisualLearning';
import { Lightbox } from './ReviewQueue';
import useImageDims from '../lib/useImageDims';
import { useColumnBalance } from '../lib/columnBalance';
import { arrangeGallery, LAYOUT as IMG_LAYOUT } from '../lib/reviewImageLayout';
import { imageSrc } from '../lib/imageUrl';

// The entry's images, sized the way the Review Queue shows them: each at
// its real shape and size (never cropped or enlarged), wide images on a row
// of their own, portrait/square ones paired at a shared height, using the
// sheet's full width (lib/reviewImageLayout.js). Tap one to zoom.
function SourceImages({ images, onImage }) {
  const { t } = useTheme();
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setWidth(Math.floor(el.clientWidth));
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const dims = useImageDims(images);
  const maxH = Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.7);
  const { rows } = useMemo(() => arrangeGallery(images.map((_, i) => (dims[i] && dims[i].w > 0 ? dims[i] : { w: 4, h: 3 })),
    Math.max(width, 1), maxH), [images, dims, width, maxH]);

  return (
    <section aria-label="Images" ref={ref} style={{ marginTop: SPACE.xl2 }}>
      <div style={{ fontSize: FONT.size.sm, fontWeight: FONT.weight.medium, color: t.text3, marginBottom: SPACE.sm }}>
        Images{images.length > 1 ? ` · ${images.length}` : ''}
      </div>
      {width > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: IMG_LAYOUT.imgGap }}>
          {rows.map((row, r) => (
            <div key={r} style={{ display: 'flex', gap: IMG_LAYOUT.imgGap, alignItems: 'flex-start', justifyContent: 'center' }}>
              {row.items.map(it => (
                <img key={it.index} src={imageSrc(images[it.index])} alt={`Entry image ${it.index + 1}`} className="mb-se-gimg"
                  onClick={() => onImage(it.index)} width={it.width} height={it.height} decoding="async"
                  style={{ width: it.width, height: 'auto', aspectRatio: `${it.width} / ${it.height}`, maxWidth: '100%',
                    objectFit: 'contain', display: 'block', background: '#ffffff', cursor: 'zoom-in', flexShrink: 0,
                    border: `1px solid ${t.border}`, borderRadius: RADIUS.md, boxShadow: `0 6px 18px -12px ${t.shadowStrong}` }} />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Body({ entry, onImage }) {
  const { t } = useTheme();
  const keyPoints = useMemo(() => getSavedKeyPoints(entry.ai_sections), [entry]);
  const sections = useMemo(() => normalizeSections(entry.ai_sections), [entry]);
  const notesHash = useContentHash(entry.notes || '');
  const stale = isKeyPointsStale(keyPoints, entry.notes, notesHash);
  const showKp = hasKeyPoints(sections, keyPoints);
  const images = Array.isArray(entry.images) ? entry.images : [];
  const label = { fontSize: FONT.size.sm, fontWeight: FONT.weight.medium, color: t.text3, marginBottom: SPACE.sm };

  // Key Points longer than the notes get a wider column until both end level.
  const gridRef = useRef(null);
  useColumnBalance(() => {
    const root = gridRef.current;
    if (!showKp || !root) return null;
    const [notes, side] = root.children;
    return { root, left: [notes], right: [side], leftBox: notes, rightBox: side.firstElementChild };
  }, `${entry.id}|${showKp}`);

  return (
    <>
      <h1 className="mb-se-title" style={{ fontWeight: FONT.weight.semibold, color: t.text, lineHeight: 1.25,
        margin: `0 0 ${SPACE.xl2}px`, maxWidth: 900, overflowWrap: 'anywhere' }}>
        {entry.title}
      </h1>

      <div ref={gridRef} className={`mb-se-grid${showKp ? '' : ' mb-se-grid--single'}`}>
        <section aria-label="Review notes" className="mb-se-panel">
          <div style={label}>Review notes</div>
          {entry.notes ? (
            <div className="mb-se-notes" style={{ color: t.text }}>
              <RenderedNotes text={entry.notes} highlights={entry.highlights || []} />
            </div>
          ) : (
            <div style={{ fontSize: FONT.size.base, color: t.text4 }}>No notes for this entry</div>
          )}
        </section>

        {showKp && (
          <aside className="mb-se-side">
            <ReviewKeyPoints sections={sections} keyPoints={keyPoints} isStale={stale} />
          </aside>
        )}
      </div>

      {images.length > 0 && <SourceImages images={images} onImage={onImage} />}

      {/* The diagram sizes itself to most of the screen, so it follows the
          notes and Key Points instead of pushing them out of view. */}
      {entry.notes && <div style={{ marginTop: SPACE.xl2 }}><ReviewCardDiagram entryId={entry.id} /></div>}
    </>
  );
}

export default function SourceEntryModal({ entryId, onClose }) {
  const { t } = useTheme();
  const [entry, setEntry] = useState(undefined); // undefined=loading, null=not found, else the row
  const [err, setErr] = useState('');
  const [lightbox, setLightbox] = useState(null);

  useEffect(() => {
    let cancelled = false;
    supabase.from('entries').select('*').eq('id', entryId).single()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { setErr('Could not load this entry'); setEntry(null); return; }
        setEntry(data);
      });
    return () => { cancelled = true; };
  }, [entryId]);

  // Esc closes the image viewer, then this sheet — and stops there, so it
  // doesn't also leave the study session's full screen underneath.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      if (lightbox != null) setLightbox(null); else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightbox, onClose]);

  const sysColor = entry ? (SYS_COLOR[entry.system] || t.text4) : t.text4;
  const date = entry?.created_at
    ? new Date(entry.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  return (
    <div className="mb-scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: t.overlay, zIndex: 400,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <style>{`
        .mb-se-dialog { width:100%; max-width:1120px; height:min(92vh, 980px); }
        .mb-se-title { font-size:${fs(24)}; }
        .mb-se-body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:${SPACE.xl2}px ${SPACE.xl3}px ${SPACE.xl3}px; }
        .mb-se-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.xl}px; align-items:start; }
        @media (min-width:900px) { .mb-se-grid { grid-template-columns:minmax(0,1.55fr) var(--mb-side, minmax(300px,1fr)); }
          .mb-se-grid--single { grid-template-columns:minmax(0,1fr); }
          .mb-se-side { position:sticky; top:0; } }
        .mb-se-panel { background:${t.surface}; border:1px solid ${t.border}; border-radius:${RADIUS.lg}px; padding:20px 24px 24px; min-width:0; }
        .mb-se-notes { font-size:${fs(16)}; line-height:1.7; max-width:68ch; overflow-wrap:anywhere; }
        .mb-se-gimg { transition:border-color ${MOTION.fast} ${MOTION.ease}; }
        @media (hover:hover) { .mb-se-gimg:hover { border-color:${t.borderStrong} !important; } }
        @media (max-width:640px) {
          .mb-se-dialog { height:100%; max-height:none; border-radius:${RADIUS.lg}px; }
          .mb-se-body { padding:${SPACE.lg}px ${SPACE.lg}px ${SPACE.xl2}px; }
          .mb-se-panel { padding:16px 16px 20px; }
          .mb-se-title { font-size:${fs(20)}; }
        }
      `}</style>
      <div className="mb-dialog mb-se-dialog" role="dialog" aria-modal="true" aria-label="Source entry" onClick={e => e.stopPropagation()}
        style={{ background: t.appBg, borderRadius: RADIUS.xl, boxShadow: `0 8px 40px ${t.shadowStrong}`,
          display: 'flex', flexDirection: 'column', overflow: 'hidden', fontFamily: 'Inter,sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: SPACE.md, padding: '12px 12px 12px 24px',
          borderBottom: `1px solid ${t.border}`, flexShrink: 0 }}>
          <span style={{ fontSize: FONT.size.base, fontWeight: FONT.weight.medium, color: t.text2 }}>Source entry</span>
          {entry && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, fontSize: FONT.size.base, color: t.text3 }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: sysColor, flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.system}</span>
              {date && <span style={{ color: t.text4, whiteSpace: 'nowrap' }}>· {date}</span>}
            </span>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="mb-keep-shape"
            style={{ marginLeft: 'auto', flexShrink: 0, width: 40, height: 40, borderRadius: RADIUS.md, border: 'none',
              background: 'transparent', color: t.text3, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconX size={18} />
          </button>
        </div>
        <div className="mb-se-body">
          {entry === undefined && (
            <div style={{ textAlign: 'center', padding: '60px 0', color: t.text4, fontSize: FONT.size.base }}>Loading…</div>
          )}
          {entry === null && (
            <div style={{ textAlign: 'center', padding: '60px 20px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10, color: t.text4 }}><IconSearch size={24} /></div>
              <div style={{ fontSize: FONT.size.md, color: t.text3 }}>{err || 'This entry is no longer available'}</div>
            </div>
          )}
          {entry && <Body entry={entry} onImage={setLightbox} />}
        </div>
      </div>
      {lightbox != null && entry?.images?.length > 0 && (
        <div onClick={e => e.stopPropagation()}>
          <Lightbox images={entry.images} start={lightbox} onClose={() => setLightbox(null)} />
        </div>
      )}
    </div>
  );
}
