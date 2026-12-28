import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { useLightboxKeys } from '../lib/useLightboxKeys';
import PillSlider from './PillSlider';
import { supabase } from '../lib/supabase';
import { SYS_COLOR, DIFF_COLOR, DIFFICULTY } from '../lib/constants';
import { toTitleCase } from '../lib/titleCase';
import { adjustHighlights, matchHighlightShortcutView, matchRichShortcut, toggleRichMarker,
  isRangeFullyMarked, richMarkersToHtml, markedTextToHtml } from '../lib/highlights';
import RichRuns from '../lib/RichRuns';
import { useHighlight, clearRange } from '../lib/useHighlight';
import { useTheme, SPACE, RADIUS, FONT, Z, MOTION, elevation, fs } from '../lib/theme';
import { IconChevronLeft, IconChevronRight, IconEdit, IconCheck, IconTrash, IconPin,
  IconImages, IconSparkle, IconX, IconDownload, IconListBullet, IconShare, IconCards, IconLayers } from '../lib/icons';
import HLToolbar from './HLToolbar';
import HLPopover from './HLPopover';
import ZoomableImage from './ZoomableImage';
import { FlashcardSection } from './AISections';
import { fetchDeckRows, fetchGeneratedRows, matchDeck, removeDeckCards, updateDeckCard } from '../lib/entryDeck';
import KeyPointsPanel, { Collapse } from './KeyPointsPanel';
import ShareEntryDialog from './ShareEntryDialog';
import { useContentHash } from '../lib/contentHash';
import { isKeyPointsStale, keyPointsRecord } from '../lib/keyPoints';
import VisualLearningPanel from './visualization/VisualLearningPanel';
import VisualizationService from '../services/visualization';
import useMediaQuery from '../lib/useMediaQuery';
import { useColumnBalance } from '../lib/columnBalance';
import { useAdaptiveImagePlacement, planEntryGallery, entryImageMaxH, GALLERY_GAP, CARD_GAP } from '../lib/entryLayout';
import useImageDims from '../lib/useImageDims';
import AIService, { normalizeSections } from '../services/ai';
import { handleBulletKeyDown, handleRichPaste, handlePlainPaste,
  sanitizeForStorage, inlineTextWithMarks } from '../lib/bulletList';
import { asImageFile, useImageDrop, takePastedImages, stripEmbeddedMedia } from '../lib/imageInput';
import { snapshotImage, uploadEntryImage, deleteEntryImages } from '../lib/imageUpload';
import { fetchImage, imageSrc, settleImage } from '../lib/imageUrl';
import ImageDropOverlay from './ImageDropOverlay';
import { trackTextSelection } from '../lib/selectionTracking';
import { STUDY_SCOPE_CLASS, suppressContextMenu } from '../lib/studyInteraction';
import { enqueueRating, newRatingId, mergeOutboxIntoRows } from '../lib/ratingOutbox';
import { useBackClose } from '../lib/backStack';


// --- helpers -------------------------------------------------------------

// Escape text before injecting into the print/PDF window. Without this, a note
// containing "<", ">" or "&" (e.g. "CD4 < 200", "T&C") corrupts the output.
function esc(str) {
  return String(str ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// Turns the rich-paste markers (bold/italic/size — see lib/bulletList.js)
// into real HTML tags for the exported PDF, so a note that reads formatted
// on screen doesn't lose that the moment it's printed. richMarkersToHtml
// does its own escaping first (same as esc() above) — the markers it
// converts afterward can only ever be ones this app itself wrote, never
// something pasted in from the note's own text. No explicit textColor
// (null): print output is plain black text, not theme-coloured.
function escWithBold(str) {
  return richMarkersToHtml(str, null);
}

// Small "flash" helper for save-confirmation UI feedback — true for `ms`,
// then auto-clears. The timer is cleaned up on unmount so a fast prev/next
// (which remounts DetailView via its `key`) can't warn about setting state
// after unmount.
function useFlash(ms = 1600) {
  const [on, setOn] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const fire = useCallback(() => {
    setOn(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, fire];
}

// Shared by the arrow-key nav effect and the view-mode highlight-letter
// effect below — both need "is the keyboard currently being used to type
// somewhere" as a guard, not just "here".
function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
}

// Maps a Range boundary (container, offset) to its position in the RAW
// stored string, via the nearest ancestor BoldRuns leaf's data-raw-start
// (see BoldRuns above) plus the in-run character count up to that boundary.
// Every leaf BoldRuns renders carries this annotation, so any boundary a
// real text selection can land on is inside one. Returns null only for a
// boundary outside any annotated run (shouldn't happen for a selection
// readSelection has already confirmed is inside notesRef, but checked
// rather than assumed).
//
// A Range boundary isn't always inside a text node — dragging a selection
// past the very last character of the notes (there's nothing after it to
// "attach" the endpoint to) commonly lands the browser's endContainer on a
// common ANCESTOR element instead, with offset === that element's
// childNodes.length. `container` there is never itself inside an annotated
// run — it's an ancestor of every run — so `closest('[data-raw-start]')`
// found nothing and this returned null, which readSelection treats as "no
// selection": selecting to the end of an entry's last line silently failed
// to highlight anything. Resolving the boundary down through childNodes
// first (same rule the DOM itself uses: the boundary sits between
// childNodes[offset-1] and childNodes[offset]) until it reaches an actual
// leaf fixes that, while leaving every already-working in-text-node
// boundary untouched (the loop never runs for those).
export function rawOffsetAt(container, offset) {
  let node = container, off = offset;
  while (node.nodeType !== Node.TEXT_NODE && node.childNodes.length > 0) {
    if (off >= node.childNodes.length) {
      node = node.childNodes[node.childNodes.length - 1];
      off = node.nodeType === Node.TEXT_NODE ? node.textContent.length : node.childNodes.length;
    } else {
      node = node.childNodes[off];
      off = 0;
    }
  }
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  const runEl = el && el.closest('[data-raw-start]');
  if (!runEl) return null;
  const rawStart = parseInt(runEl.getAttribute('data-raw-start'), 10);
  const pre = document.createRange();
  pre.selectNodeContents(runEl);
  pre.setEnd(node, off);
  return rawStart + pre.toString().length;
}

// readSelection() below reads each run's data-raw-start (written by the
// shared RichRuns component — see lib/RichRuns.js) to translate a
// selection made in this RENDERED (marker-stripped) view into the same
// raw-string coordinates everything else (storage, buildFormattedParts,
// edit-mode's own capture) already uses. Without it, a highlight created
// by selecting text here lands at the wrong offset the moment it's
// replayed against the raw string — every marker before the selection
// (a **bold** pair, a {{lg}}…{{/lg}}) shifts it further out.
//
// Formatting and highlight colour are composed in ONE pass inside RichRuns
// (buildFormattedParts) — never by slicing `text` at highlight boundaries
// before handing it to RichRuns, which is what used to corrupt a **bold**
// run (lost styling, or styling leaking onto adjacent text) whenever a
// highlight landed partway through it.
export function RenderedNotes({ text, highlights }) {
  const { isDark } = useTheme();
  return (
    <span style={{whiteSpace:'pre-wrap'}}>
      <RichRuns text={text} highlights={highlights} isDark={isDark} />
    </span>
  );
}

// Small circular icon-button used throughout the lightbox chrome.
function LbBtn({ onClick, title, style, children }) {
  return (
    <button className="mb-detailbtn" onClick={onClick} title={title} aria-label={title} style={{
      background:'rgba(255,255,255,.15)', border:'none', color:'#fff',
      cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
      ...style
    }}>{children}</button>
  );
}

function Lightbox({ images, start, onClose }) {
  const [idx, setIdx] = useState(start);
  const prev = () => setIdx(i=>(i-1+images.length)%images.length);
  const next = () => setIdx(i=>(i+1)%images.length);

  // ← → change image, Esc closes (the screen's own keyboard is off while it's open).
  useLightboxKeys(images.length, setIdx, onClose);

  const download = async () => {
    try {
      const blob = await fetchImage(images[idx]);
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url; a.download = `medbook_image_${idx+1}.jpg`; a.click();
      URL.revokeObjectURL(url);
    } catch { window.open(imageSrc(images[idx]),'_blank'); }
  };

  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.92)',zIndex:Z.lightbox,
      display:'flex',alignItems:'center',justifyContent:'center',
      animation:'medbook-scrim-in 180ms ease'}}>
      {/* The viewer's own zoom (pinch, double-tap, drag, wheel, − / +); a
          swipe changes image only while not zoomed, so panning a zoomed
          image never jumps to the next one. key={idx}: a fresh element per
          image, so the pop-in replays and the zoom resets on prev/next. */}
      <ZoomableImage key={idx} src={images[idx]} maxWidth="90vw" maxHeight="85vh" radius={RADIUS.md}
        onBackdropTap={onClose} onSwipe={images.length>1 ? (dir => (dir>0 ? next() : prev())) : undefined}
        animation="medbook-pop-in 200ms cubic-bezier(0.4,0,0.2,1)" />
      <LbBtn onClick={onClose} title="Close" style={{position:'absolute',top:16,right:20,
        fontSize:fs(20),width:40,height:40,borderRadius:RADIUS.circle}}>
        <IconX size={18} />
      </LbBtn>
      <LbBtn onClick={download} title="Download" style={{position:'absolute',top:16,left:20,
        fontSize:fs(12),padding:'8px 14px',borderRadius:RADIUS.md,fontWeight:600,
        fontFamily:'Inter,sans-serif',gap:6}}>
        <IconDownload size={13} /> Download
      </LbBtn>
      {images.length>1 && <>
        <div style={{position:'absolute',top:20,left:'50%',transform:'translateX(-50%)',
          color:'#fff',fontSize:fs(13),background:'rgba(0,0,0,.5)',padding:'4px 14px',borderRadius:RADIUS.pill}}>
          {idx+1}/{images.length}
        </div>
        <LbBtn onClick={prev} title="Previous image" style={{position:'absolute',left:12,
          fontSize:fs(28),width:44,height:44,borderRadius:RADIUS.circle}}>
          <IconChevronLeft size={22} />
        </LbBtn>
        <LbBtn onClick={next} title="Next image" style={{position:'absolute',right:12,
          fontSize:fs(28),width:44,height:44,borderRadius:RADIUS.circle}}>
          <IconChevronRight size={22} />
        </LbBtn>
      </>}
    </div>
  );
}

// A small "✓ Saved" chip used as save-confirmation feedback wherever an
// async save just completed. Purely visual — always driven by a useFlash().
function SavedChip({ t, children='Saved' }) {
  return (
    <span style={{display:'flex',alignItems:'center',gap:4,fontSize:FONT.size.xs,
      fontWeight:FONT.weight.semibold,color:t.ok,background:t.okBg,
      border:`1px solid ${t.okBorder}`,borderRadius:RADIUS.pill,padding:'2px 9px',
      animation:'medbook-fade-in 200ms ease'}}>
      <IconCheck size={11} /> {children}
    </span>
  );
}

// Quiet icon-only entry-toolbar button. Colour comes entirely from the
// theme's semantic tokens (t.ok/t.accent/t.warn/t.danger/t.text3 +
// t.surface2/t.border), so dark mode is correct by construction rather
// than an ad hoc `${color}22` approximation. No visible label — the
// tooltip/aria-label carries it, deliberately: a row of five bold
// coloured pills reads as loud "dashboard" chrome, working against the
// reading-workspace direction this polish pass asked for. Sized to match
// the Prev/Next nav buttons elsewhere on this screen. The same shape can
// take future actions (bookmark, AI Analyze, …) later without a redesign.
function ActionButton({ t, icon, label, onClick, tone='neutral', disabled, pulse }) {
  const map = {
    ok:      { color:t.ok,     bg:t.surface2, border:t.border },
    accent:  { color:t.accentText, bg:t.surface2, border:t.border },
    warn:    { color:t.warn,   bg:t.warnBg,   border:t.warnBorder },
    danger:  { color:t.danger, bg:t.surface2, border:t.border },
    neutral: { color:t.text3,  bg:t.surface2, border:t.border },
  };
  const c = map[tone] || map.neutral;
  return (
    <button className="mb-detailbtn" onClick={onClick} disabled={disabled}
      title={label} aria-label={label} style={{
      width:34, height:34, flexShrink:0,
      display:'flex', alignItems:'center', justifyContent:'center',
      background:c.bg, border:`1px solid ${c.border}`, color:c.color,
      borderRadius:RADIUS.sm+2, cursor:disabled?'not-allowed':'pointer',
      opacity:disabled?.5:1,
      animation:pulse?'medbook-pulse-once 320ms ease':'none'}}>
      {icon}
    </button>
  );
}

// Gallery thumbnail — fades in once its (lazily-loaded) image actually
// loads, rather than popping in abruptly or showing a broken/blank box.
// No skeleton box behind it: on the mobile horizontal strip each image's
// natural aspect ratio gives it a different width, so a same-sized
// placeholder can't stand in for it without either guessing wrong or
// causing a reflow once the real size is known — a plain opacity fade
// avoids that without adding layout complexity.
// The entry's image gallery, laid out like the Review Queue's: every image
// complete at its real aspect ratio and never above its real size, wide
// images on a row of their own, portrait/square ones paired at one height
// (lib/entryLayout.js planEntryGallery). No tile around the images, so there
// is no letterbox band; the white holder only shows behind transparent
// images. On phones (wide=false) it stays the horizontal swipe strip.
function EntryGallery({ t, images, dims, wide, onOpen }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const [vh, setVh] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 800));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !wide) return undefined;
    const read = () => { setWidth(Math.floor(el.clientWidth)); setVh(window.innerHeight); };
    read();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);

  // The hairline edge is an inset outline, not a border, so it never
  // shrinks the image's box (a border would make `contain` letterbox it
  // by a pixel and show the white holder as a sliver at the edges).
  const imgStyle = { display:'block', objectFit:'contain', background:'#ffffff', cursor:'zoom-in',
    outline:`1px solid ${t.border}`, outlineOffset:-1, borderRadius:RADIUS.md };

  if (!wide) {
    return (
      <div ref={ref} className="mb-detail-images">
        {images.map((url, i) => (
          <img key={i} loading="lazy" src={imageSrc(url)} alt={`Entry image ${i + 1}`} className="mb-e-gimg"
            onClick={() => onOpen(i)} style={imgStyle} />
        ))}
      </div>
    );
  }

  const plan = planEntryGallery(dims, width, entryImageMaxH(vh), GALLERY_GAP);
  return (
    <div ref={ref} className="mb-detail-images">
      {plan.rows.map((row, r) => (
        <div key={r} style={{ display:'flex', gap:GALLERY_GAP, alignItems:'flex-start' }}>
          {row.items.map(it => (
            <img key={it.index} src={imageSrc(images[it.index])} alt={`Entry image ${it.index + 1}`}
              className="mb-e-gimg" onClick={() => onOpen(it.index)} decoding="async"
              width={it.width} height={it.height}
              style={{ ...imgStyle, width:it.width, height:it.height, maxWidth:'100%', flexShrink:0,
                // Sized to its own aspect ratio (to the pixel): fill, so
                // whole-pixel rounding can't leave a letterbox line.
                objectFit: dims[it.index] ? 'fill' : 'contain',
                // Hidden until its real size is known, so it never jumps from
                // the 4:3 placeholder size to its own shape.
                opacity: dims[it.index] ? 1 : 0, transition:`opacity ${MOTION.normal} ${MOTION.ease}` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

// The "Highlight" toggle in the Review Notes section header.
function HighlightToggle({ t, on, onClick }) {
  return (
    <button className="mb-detailbtn"
      onMouseDown={e=>e.preventDefault()} onTouchStart={e=>e.preventDefault()}
      onClick={onClick}
      style={{fontSize:FONT.size.xs,background:on?t.hlBtnBg:t.surface3,
        border:`1px solid ${on?t.hlBtnBorder:t.border}`,
        borderRadius:RADIUS.sm-1,padding:'3px 10px',cursor:'pointer',
        display:'flex',alignItems:'center',gap:5,flexShrink:0,
        color:on?t.hlBtnText:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
        transition:'background 150ms ease, border-color 150ms ease, color 150ms ease'}}>
      <IconEdit size={11} /> {on?'Done':'Highlight'}
    </button>
  );
}

function F({label,children}) {
  const { t } = useTheme();
  return <div>
    <div style={{fontSize:FONT.size.micro,color:t.text4,letterSpacing:.8,
      fontWeight:FONT.weight.semibold,textTransform:'uppercase'}}>{label}</div>
    {children}
  </div>;
}

// localStorage key: whether the entry page's Flashcards card is collapsed.
const FC_COLLAPSED_KEY = 'mb.entry.flashcardsCollapsed';
// The old analysis pipeline's fields inside ai_sections (Key Points is separate).
const ANALYSIS_KEYS = ['keyLearningPoints', 'highYield', 'clinicalPearls', 'redFlags', 'relatedTopics', 'flashcards'];
const asAiObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export default function DetailView({ entry, onBack, onDeleted, onUpdated, userId, color: colorProp,
  onPrev, onNext, hasPrev, hasNext, onDirtyChange, onCopiesUpdated, onMoved, onNotify, systemNames = [] }) {
  const { t, isDark } = useTheme();

  const inp={display:'block',width:'100%',marginTop:8,background:t.surface2,
    border:'1px solid transparent',borderRadius:RADIUS.md,color:t.text,padding:'10px 12px',
    fontSize:FONT.size.md,outline:'none',boxSizing:'border-box',fontFamily:'Inter,sans-serif'};
  const [lb,      setLb]      = useState(null);
  const [editing, setEditing] = useState(false);
  const [deleting,setDel]     = useState(false);
  const [sharing, setSharing] = useState(false);
  // Back closes the image lightbox and the share dialog first.
  useBackClose(lb !== null, () => setLb(null));
  useBackClose(sharing, () => setSharing(false));

  // Edit state
  const [editTitle, setET]  = useState(entry.title);
  const [editNotes, setEN]  = useState(entry.notes||'');
  const [editDiff,  setED]  = useState(entry.difficulty||'Medium');
  const [editImgs,  setEI]  = useState(entry.images||[]);
  const [newImgs,   setNI]  = useState([]);
  const [saving,    setSaving] = useState(false);
  const [err,       setErr]   = useState('');
  const [hlEditOn,  setHEOn]  = useState(false);
  const [plainPaste,setPP]    = useState(false);
  // The edit-mode contentEditable's initial content — set explicitly by
  // openEdit() (below) each time a NEW edit session starts, never derived
  // live from editNotes on every render. dangerouslySetInnerHTML re-applies
  // itself whenever the __html value it's given actually changes, so if
  // this were computed inline from editNotes, React would stomp the live,
  // actively-being-typed-into DOM back to this string on every keystroke —
  // this state is the one piece of edit-mode state that's deliberately NOT
  // kept live-synced with typing, specifically so that can't happen.
  const [editInitialHtml, setEditInitialHtml] = useState('');

  // View highlight state
  const [viewHL,   setVHL]   = useState(entry.highlights||[]);

  // Save-confirmation feedback (batch 6) — purely additive UI state, doesn't
  // change what's persisted or when. See useFlash() above.
  const [savedFlash,    fireSavedFlash]    = useFlash();
  const [aiSavedFlash,  fireAiSavedFlash]  = useFlash();
  const [reviewedFlash, fireReviewedFlash] = useFlash(1400);

  // ---- AI (Sprint 2) --------------------------------------------------------
  // AI output lives entirely apart from `notes` (the Review). No AI code path
  // ever writes `notes`, so the Review cannot be clobbered.
  const [ai, setAi]           = useState(() => normalizeSections(entry.ai_sections));
  const [aiBusy, setAiBusy]   = useState(false);
  const [aiErr, setAiErr]     = useState('');
  const [aiDirty, setAiDirty] = useState(false);
  const [aiNote, setAiNote]   = useState('');
  const [replacing, setReplacing] = useState(null); // { ids, edited }: waiting for a yes to Re-generate
  const [arrived, setArrived] = useState(0);     // generations finished on this screen
  const [deckRows, setDeckRows] = useState([]);  // deck cards that belong to `ai.flashcards`

  // ---- Key Points (Phase 5) --------------------------------------------------
  // A SEPARATE Groq task from the six-section analysis above (`ai`) — see
  // KeyPointsPromptBuilder.js's own header on why that pipeline (which is
  // also "the flashcard generation pipeline", since flashcards is one of
  // its six fields) stays completely untouched. Stored alongside it, nested
  // under entries.ai_sections.keyPoints — no migration, no new column.
  // Both `ai` and `kp` are read from the SAME entry.ai_sections object at
  // mount; whichever one writes next must spread the OTHER's current value
  // back in (see runAnalyze/saveAiEdits/runKeyPoints below), or a save from
  // one pipeline would silently erase whatever the other already stored.
  const [kp, setKp]       = useState(() => entry.ai_sections?.keyPoints || null);
  const [kpBusy, setKpBusy] = useState(false);
  const [kpErr, setKpErr]   = useState('');
  const kpInFlight = useRef(false);

  // AI results written elsewhere while this entry is open (e.g. a
  // background Save + Flashcards from the New Entry screen) show up here
  // without reopening — unless this screen is generating or editing its own.
  const seenAiSections = useRef(entry.ai_sections);
  useEffect(() => {
    const s = entry.ai_sections;
    if (s === seenAiSections.current) return;
    seenAiSections.current = s;
    if (!s || typeof s !== 'object') return;
    if (s.keyPoints && !kpInFlight.current) setKp(s.keyPoints);
    if (!aiDirty && !analyzeInFlight.current && Array.isArray(s.flashcards)) {
      setAi(normalizeSections(s));
      refreshDeck(s.flashcards);
    }
  }, [entry.ai_sections]);

  // The latest entry, for async handlers that finish after re-renders.
  const entryRef = useRef(entry);
  entryRef.current = entry;

  // Every AI write goes through this: it re-reads the entry's CURRENT saved
  // ai_sections and changes only its own part. Key Points and Flashcards
  // are generated independently (often at the same time, and each takes
  // several seconds); building the payload from this screen's state at
  // click time let whichever finished second overwrite the other's fresh
  // result with the stale value it started from — Key Points "not saving".
  //
  // `shared` lists the ai_sections keys this write sets; the same values
  // are then copied to this entry's copies in other systems (see
  // shareWithCopies) so every copy shows the same Key Points/flashcards.
  const writeAiSections = async (change, extra = {}, shared = []) => {
    const { data: row, error: readErr } = await supabase.from('entries')
      .select('ai_sections').eq('id', entry.id).single();
    if (readErr) throw new Error(readErr.message);
    const ai_sections = change(asAiObject(row?.ai_sections));
    const payload = { ai_sections, ...extra };
    const { error } = await supabase.from('entries').update(payload).eq('id', entry.id);
    if (error) throw new Error(error.message);
    onUpdated({ ...entryRef.current, ...payload });
    const sharedFields = Object.fromEntries(shared.filter(k => k in ai_sections).map(k => [k, ai_sections[k]]));
    if (Object.keys(sharedFields).length) shareWithCopies(sharedFields, extra);
    return ai_sections;
  };

  // Saving one entry to several systems creates one copy per system (same
  // title and notes). AI results generated on one copy are written to the
  // others too, so a copy never looks like its Key Points "weren't saved".
  // Best effort: the entry itself is already saved, so a failure here is
  // silent (the copy simply keeps what it had).
  const shareWithCopies = async (fields, extra = {}) => {
    try {
      const self = entryRef.current;
      const { data, error } = await supabase.from('entries')
        .select('id, system, notes, ai_sections')
        .eq('user_id', userId).eq('title', self.title).neq('id', self.id);
      if (error || !data) return;
      const copies = data.filter(r => (r.notes || '') === (self.notes || ''));
      const patches = [];
      for (const r of copies) {
        const next = { ai_sections: { ...asAiObject(r.ai_sections), ...fields }, ...extra };
        const { error: upErr } = await supabase.from('entries').update(next).eq('id', r.id);
        if (!upErr) patches.push({ id: r.id, system: r.system, fields: next });
      }
      if (patches.length) onCopiesUpdated?.(patches);
    } catch { /* best effort — see above */ }
  };
  const notesHash = useContentHash(entry.notes || '');
  const kpIsStale = isKeyPointsStale(kp, entry.notes, notesHash);

  const runKeyPoints = async () => {
    if (kpInFlight.current) return undefined;
    kpInFlight.current = true;
    setKpErr(''); setKpBusy(true);
    let ok = false;
    try {
      const result = await AIService.generateKeyPoints(entry.id);
      const nextKp = keyPointsRecord(result);
      // Only keyPoints changes; the saved flashcards/analysis fields are
      // kept exactly as stored (never this screen's unsaved edits).
      await writeAiSections(current => ({ ...current, keyPoints: nextKp }), {}, ['keyPoints']);
      setKp(nextKp);
      ok = true;
    } catch (e) {
      // Entry is untouched on any failure — same discipline as runAnalyze.
      setKpErr(e.message || 'Key Points generation failed.');
    } finally {
      setKpBusy(false);
      kpInFlight.current = false;
    }
    return ok; // undefined above = a run was already in progress
  };

  // Which suggestions are in the deck is always read from the deck itself
  // (lib/entryDeck.js): on open, after a generation, and again right before
  // anything is added or changed, so a card is never added twice.
  const readDeck = (cards) => fetchDeckRows({ userId, entryId: entry.id, cards });
  const deckMatch = (cards, rows) => matchDeck(cards, rows, { entryId: entry.id, system: entry.system });
  const refreshDeck = (cards) => readDeck(cards).then(setDeckRows, () => {});

  // Snapshot of the entry's flashcards as first loaded — read once, not
  // live-tracked, so the mount-sync effect below only ever runs against
  // what the entry ALREADY had (never retriggered by `entry` changing
  // identity on every edit/save elsewhere on this screen).
  const initialAiFlashcardsRef = useRef(normalizeSections(entry.ai_sections).flashcards);
  const didSyncOnMount = useRef(false);
  useEffect(() => {
    if (didSyncOnMount.current || !userId) return;
    didSyncOnMount.current = true;
    refreshDeck(initialAiFlashcardsRef.current);
  }, [userId]);

  // Session usage bar — intentionally the ONLY piece of AI state that is not
  // saved anywhere. Plain in-memory useState: it appears after an Analyze
  // click and is gone the moment this component unmounts (i.e. when the user
  // leaves this entry). Nothing else on this screen behaves this way.
  const [hlViewOn, setHVOn]  = useState(false);

  const editTaRef = useRef();
  const notesRef  = useRef();

  // --- Selection tracking for the floating highlight bar ---------------------
  // We need three things: whether a valid selection exists, its character offsets
  // (for the highlight math) and its on-screen rect (to place the popover).
  const [selRect, setSelRect] = useState(null);
  const [selRange, setSelRange] = useState(null); // { start, end }

  // Read the current selection, but only if it lies inside the notes element.
  // start/end are positions in the RAW stored string (entry.notes, markers
  // included) — rawOffsetAt maps each Range boundary there via the
  // data-raw-start BoldRuns annotated, rather than counting characters in
  // the rendered (marker-stripped) DOM text directly. The rendered text is
  // shorter than the raw string by however many marker characters precede
  // a given point — e.g. a **bold** pair, a {{lg}}…{{/lg}} heading — so
  // counting in rendered coordinates and using that as a raw-string offset
  // (the previous approach) silently drifted the highlight forward into
  // the wrong word by exactly that many characters once replayed against
  // entry.notes, which is the one and only string buildFormattedParts (and
  // every other render of this entry) ever slices against.
  const readSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !notesRef.current) return null;
    const range = sel.getRangeAt(0);
    if (!notesRef.current.contains(range.commonAncestorContainer)) return null;
    const start = rawOffsetAt(range.startContainer, range.startOffset);
    const end   = rawOffsetAt(range.endContainer, range.endOffset);
    if (start == null || end == null || start >= end) return null;
    const text = range.toString();
    // "Meaningful text" — reject a selection that's whitespace-only (a stray
    // drag across a line break/paragraph gap, common on mobile) so the
    // toolbar doesn't pop up over nothing worth acting on. A short but real
    // token (an abbreviation like "CD4" or "PR") still counts — there's no
    // arbitrary length minimum beyond "isn't just blank space".
    if (!text.trim()) return null;
    const r = range.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return null;
    return { start, end, rect: r, text, range };
  }, []);

  const clearSelState = useCallback(() => {
    setSelRect(null); setSelRange(null);
  }, []);

  // Left/Right arrow keys — same navigation as the on-screen prev/next
  // buttons. Disabled while editing (arrows must move the text cursor
  // instead), while the image lightbox is open, and while any input/
  // textarea/contentEditable has focus generally.
  useEffect(() => {
    if (editing) return;
    const onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (lb !== null || sharing) return; // lightbox / share dialog open — let it own the keyboard
      if (isTypingTarget(document.activeElement)) return;
      if (e.key === 'ArrowLeft' && hasPrev) { e.preventDefault(); onPrev(); }
      else if (e.key === 'ArrowRight' && hasNext) { e.preventDefault(); onNext(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editing, lb, sharing, hasPrev, hasNext, onPrev, onNext]);

  useEffect(() => {
    if (!hlViewOn) { clearSelState(); return; }

    // selRange (what the static toolbar's "Apply:"/"Select text:" state is
    // driven by) is ALWAYS kept in sync with the real selection on every
    // selectionchange — never gated on pointerDown. selRect (the floating
    // popover's position) is gated: while the user is still actively
    // pressing/dragging, repositioning it would pop it up and jump it
    // around under their finger.
    //
    // These used to be set together, both gated on pointerDown — which
    // broke a specific, common mobile gesture: double-tap a word to select
    // it, then drag the native OS selection HANDLE to extend it further
    // (e.g. onward to the end of the paragraph). The handle itself is
    // browser-chrome UI, not a page element — dragging it frequently never
    // fires a matching touchend back to this page's `document` listener,
    // so pointerDown.current (set true by the double-tap's own touchstart)
    // could stay stuck true for the rest of that interaction. With
    // selRange gated the same way, the toolbar then never recognized the
    // extended selection at all — reading as "I can't highlight this",
    // most noticeably when extending onto an entry's LAST line, the
    // natural end point of that exact gesture.
    // The listening loop itself is shared with the Review Queue and System
    // Review (lib/selectionTracking.js), which also covers iOS ending a
    // selection gesture with touchcancel (or nothing), and mirrors the
    // selection on iPhone/iPad where the native highlight can go invisible.
    const tracker = trackTextSelection({
      read: readSelection,
      onRange: (s) => setSelRange({ start: s.start, end: s.end }),
      onRect: setSelRect,
      onClear: clearSelState,
    });
    tracker.sync();
    return tracker.stop;
  }, [hlViewOn, readSelection, clearSelState]);

  // Does the current selection overlap any existing highlight?
  const selHasHighlight = !!selRange && viewHL.some(h => h.start < selRange.end && h.end > selRange.start);
  // The static toolbar needs to know whether a usable selection exists.
  const viewHasSel = !!selRange;
  // Button "active" state for Bold/Underline — is the current selection
  // ALREADY fully that formatting? (same question toggleViewRich asks
  // itself to decide apply vs. remove, see isRangeFullyMarked's own doc).
  const selIsBold = !!selRange && isRangeFullyMarked(entry.notes || '', selRange.start, selRange.end, 'bold');
  const selIsUnderline = !!selRange && isRangeFullyMarked(entry.notes || '', selRange.start, selRange.end, 'underline');

  const copySelection = async () => {
    const s = readSelection();
    if (!s) return;
    try {
      await navigator.clipboard.writeText(s.text);
    } catch {
      // Clipboard API needs a secure context; fall back to the legacy path.
      const ta = document.createElement('textarea');
      ta.value = s.text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    window.getSelection()?.removeAllRanges();
    clearSelState();
  };


  // Phase 5: the Flashcards card's own content-vs-idle check — specifically
  // flashcards, not "any of the old six fields" (aiHasContent's old job),
  // since this card no longer shows the other five.
  const hasFlashcards = Array.isArray(ai?.flashcards) && ai.flashcards.length > 0;
  // Flashcards card collapse: remembered on this device, since a long list
  // is the thing most likely to push the page out of balance. Collapsing
  // only hides the list; Generate/Re-generate re-opens it to show results.
  const [fcCollapsed, setFcCollapsedState] = useState(() => {
    try { return localStorage.getItem(FC_COLLAPSED_KEY) === '1'; } catch { return false; }
  });
  const setFcCollapsed = (v) => {
    setFcCollapsedState(v);
    try { localStorage.setItem(FC_COLLAPSED_KEY, v ? '1' : '0'); } catch { /* storage unavailable */ }
  };
  const fcIsCollapsed = fcCollapsed && hasFlashcards;

  // Hard guard against duplicate in-flight requests. `disabled={aiBusy}` alone
  // isn't enough: setAiBusy(true) is async, so two fast clicks can both pass
  // the check before React re-renders and disables the button. A ref is
  // synchronous, so the second click is dropped immediately.
  const analyzeInFlight = useRef(false);

  // ---- AI handlers ----------------------------------------------------------
  // Runs ONLY when the user clicks. Never automatic (spec).
  // `opts` is used by "Save + Flashcards": it passes the Review it just
  // saved (this render's `entry` is still the pre-save one) and asks for
  // the new cards to go straight into the deck. `opts.replaceIds` are the
  // old deck cards to delete once the new ones are saved.
  const runAnalyze = async (opts = {}) => {
    if (fcCollapsed) setFcCollapsed(false);
    if (analyzeInFlight.current) return undefined;   // ignore clicks while one is running
    analyzeInFlight.current = true;
    setAiErr(''); setAiNote(''); setAiBusy(true);
    let result = null; // { made, added } on success
    try {
      // Only the Review text is sent — no question, images, system or metadata.
      const fresh = await AIService.analyzeReview(opts.notes ?? entry.notes, opts.highlights ?? entry.highlights);
      const made = (fresh.flashcards || []).length;
      if (!made) { // nothing to replace the old cards with, so they stay
        setAiNote('The AI found nothing it could turn into flashcards. Try adding more detail, then generate again.');
        result = { made, added: 0 };
        return result;
      }
      const sections = fresh;

      // Replaces the analysis fields; keyPoints (same jsonb column) is kept
      // as currently saved — see writeAiSections.
      // NOTE: `notes` is deliberately absent from this update.
      await writeAiSections(current => {
        const next = { ...current, ...sections };
        if (current.keyPoints !== undefined) next.keyPoints = current.keyPoints;
        return next;
      }, {
        ai_generated_at: new Date().toISOString(),
        ai_model: AIService.activeModel(),
        ai_provider: AIService.activeProvider(),
      }, ANALYSIS_KEYS);

      // Only flashcards come back now; the old analysis lists stay as saved.
      setAi(prev => ({ ...prev, ...sections }));
      setArrived(n => n + 1);
      setAiDirty(false);
      result = { made, added: 0 };
      if (opts.replaceIds?.length) {
        try {
          await removeDeckCards({ userId, ids: opts.replaceIds });
          setDeckRows(prev => prev.filter(r => !opts.replaceIds.includes(r.id)));
        } catch (e) {
          setAiErr(`The new cards are ready, but the old ones couldn't be deleted from your deck: ${e.message}`);
        }
      }
      if (opts.autoAdd) {
        result.added = await addToDeck(sections.flashcards);
      } else {
        refreshDeck(sections.flashcards); // a freshly-generated card may already be in the deck
      }
    } catch (e) {
      // Entry is untouched on any failure.
      setAiErr(e.message || 'Analysis failed.');
    } finally {
      setAiBusy(false);
      analyzeInFlight.current = false;
    }
    return result;
  };

  // The Generate / Re-generate button. New cards replace this entry's old
  // ones, in the deck too, so it asks first when that loses something: cards
  // in the deck (with their progress) or the student's own wording.
  const startGenerate = async () => {
    if (analyzeInFlight.current) return;
    setAiErr(''); setAiBusy(true);
    let ids;
    try {
      ids = (await fetchGeneratedRows({ userId, entry, cards: ai.flashcards })).map(r => r.id);
    } catch (e) {
      setAiErr(`Couldn't check your deck: ${e.message}`);
      return;
    } finally { setAiBusy(false); }
    const edited = (ai.flashcards || []).some(c => c.edited);
    if (ids.length || edited) setReplacing({ ids, edited });
    else runAnalyze();
  };

  const saveAiEdits = async () => {
    setAiErr(''); setAiBusy(true);
    try {
      // Never `notes`; keyPoints kept as currently saved.
      await writeAiSections(current => {
        const next = { ...current, ...ai };
        if (current.keyPoints !== undefined) next.keyPoints = current.keyPoints;
        return next;
      }, {}, ANALYSIS_KEYS);
    } catch (e) {
      setAiErr(`Couldn't save: ${e.message}`); setAiBusy(false); return;
    }
    setAiDirty(false);
    setAiBusy(false);
    fireAiSavedFlash();
  };

  // Adds the given suggestions to the permanent deck, except any the deck
  // already has, in this or another wording. Returns how many were added.
  const addToDeck = async (cards) => {
    setAiErr('');
    try {
      const all = cards.filter(c => c.front?.trim() && c.back?.trim());
      const rows = await readDeck(all);
      const match = deckMatch(all, rows);
      const pending = all.filter((c, i) => !match[i].status
        && all.findIndex(o => o.front.trim() === c.front.trim()) === i);
      let added = [];
      if (pending.length) {
        const { data, error } = await supabase.from('flashcards').insert(pending.map(c => ({
          user_id: userId, question: c.front.trim(), answer: c.back.trim(),
          // Filed under the entry's system, with a link back to the entry
          // (deleting the entry later only clears the link, never the card).
          system: entry.system, source_entry_id: entry.id,
        }))).select('id, question, answer, system, source_entry_id');
        if (error) throw new Error(error.message);
        added = data || [];
      }
      setDeckRows(prev => [...new Map([...prev, ...rows, ...added].map(r => [r.id, r])).values()]);
      return pending.length;
    } catch (e) {
      setAiErr(`Couldn't add to deck: ${e.message}`);
      return null;
    }
  };

  // Rewrites the deck's copy of a card in place and shows the new rows.
  const rewriteDeckCard = async (row, rows, card) => {
    const changed = await updateDeckCard({ userId, row, rows, front: card.front, back: card.back });
    setDeckRows([...new Map([...rows, ...changed].map(r => [r.id, r])).values()]);
  };

  // Save on an edited card: the deck's copy (if any) and this entry change
  // together. Returns false on failure so the editor stays open.
  const saveCard = async (i, next) => {
    if (analyzeInFlight.current) return false;
    setAiErr(''); setAiBusy(true);
    try {
      const rows = await readDeck(ai.flashcards);
      const { row } = deckMatch(ai.flashcards, rows)[i];
      if (row) await rewriteDeckCard(row, rows, next);
      const list = ai.flashcards.map((c, j) => (j === i ? { ...next, edited: true } : c));
      await writeAiSections(current => ({ ...current, flashcards: list }), {}, ['flashcards']);
      setAi(prev => ({ ...prev, flashcards: list }));
      setAiDirty(false);
      return true;
    } catch (e) {
      setAiErr(`Couldn't save the card: ${e.message}`);
      return false;
    } finally { setAiBusy(false); }
  };

  // A new wording of a card that is already in the deck: replace that card's
  // text instead of adding a second one.
  const replaceInDeck = async (i) => {
    setAiErr('');
    try {
      const rows = await readDeck(ai.flashcards);
      const { status, row } = deckMatch(ai.flashcards, rows)[i];
      if (status === 'similar') await rewriteDeckCard(row, rows, ai.flashcards[i]);
      else setDeckRows(rows);
    } catch (e) { setAiErr(`Couldn't update the card: ${e.message}`); }
  };

  // View-mode changes (highlights, bold/underline) show instantly and save in
  // the background. If that save fails, the change is rolled back and the
  // user is told — previously the failure was ignored, so a highlight could
  // look saved and then be gone on the next visit.
  const [viewErr, setViewErr] = useState('');
  const viewErrTimer = useRef(null);
  const showViewErr = useCallback((msg) => {
    setViewErr(msg);
    clearTimeout(viewErrTimer.current);
    viewErrTimer.current = setTimeout(() => setViewErr(''), 7000);
  }, []);
  useEffect(() => () => clearTimeout(viewErrTimer.current), []);
  const persistView = useCallback((fields, previous) => {
    supabase.from('entries').update(fields).eq('id', entry.id).then(({ error }) => {
      if (!error) return;
      if ('highlights' in previous) setVHL(previous.highlights || []);
      onUpdated({ ...entryRef.current, ...previous });
      showViewErr(`Couldn't save that change (${error.message}). It was undone — please try again.`);
    }, () => {
      if ('highlights' in previous) setVHL(previous.highlights || []);
      onUpdated({ ...entryRef.current, ...previous });
      showViewErr("Couldn't save that change — check your connection. It was undone.");
    });
  }, [entry.id, onUpdated, showViewErr]);

  // Remove every highlight in view mode — explicit and confirmed.
  const clearAllViewHL = () => {
    if (viewHL.length === 0) return;
    if (!window.confirm(`Remove all ${viewHL.length} highlight${viewHL.length!==1?'s':''}?`)) return;
    const previous = { highlights: viewHL };
    setVHL([]);
    persistView({ highlights: [] }, previous);
    onUpdated({...entry,highlights:[]});
  };

  // Highlight hooks
  const editHl = useHighlight(editTaRef, entry.highlights||[], { textColor: t.text, isDark });

  // Reports unsaved-edit state up to App.js, which guards its sidebar/
  // system-switch navigation on it (App.js's `navigate`/`switchView`) —
  // unlike AddEntry.js (which auto-persists a draft to localStorage on
  // every change, so navigating away never loses anything there), editing
  // an EXISTING entry has no such persistence: the sidebar is always
  // rendered and clickable regardless of `editing`, so without this,
  // clicking a different system/screen mid-edit silently discarded every
  // change with zero warning. A partial check (not a deep highlight-array
  // diff) — good enough to catch the common cases without the cost of a
  // real diff on every render while editing.
  const isDirty = editing && (
    editTitle !== entry.title ||
    editNotes !== (entry.notes || '') ||
    editDiff !== (entry.difficulty || 'Medium') ||
    newImgs.length > 0 ||
    editImgs.length !== (entry.images || []).length ||
    editHl.highlights.length !== (entry.highlights || []).length
  );
  useEffect(() => { onDirtyChange?.(isDirty); }, [isDirty, onDirtyChange]);
  // Clear the flag on unmount too — leaving the entry entirely (prev/next,
  // delete) must not leave a stale "unsaved changes" guard armed for
  // whatever gets rendered next.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  // Covers the one navigation path the App.js guard above can't reach:
  // an actual tab close/refresh, not an in-app view change.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // colorProp comes from App (knows user's custom systems); SYS_COLOR is only a fallback.
  const color = colorProp || SYS_COLOR[entry.system] || '#2563eb';
  const fmt   = iso => new Date(iso).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
  const hasImages = entry.images?.length > 0;
  // Tablet and up (≥768px): two columns — notes left, Key Points / Visual
  // Learning / Flashcards right. Once the entry has a saved diagram, Visual
  // Learning moves to a full-width, collapsible slot above both columns.
  const isWide = useMediaQuery('(min-width: 768px)');
  const [vizHasDiagram, setVizHasDiagram] = useState(false);
  const vizTop = isWide && vizHasDiagram;
  // Image gallery placement on tablet and up: under a short Review (where
  // the left column would otherwise end in a tall empty gap), or in the
  // right column for a long one. See lib/entryLayout.js.
  const entryLayoutRef = useRef(null);
  const imageDims = useImageDims(entry.images || []);
  const imgPlan = useAdaptiveImagePlacement(entryLayoutRef, {
    enabled: isWide && !editing, count: entry.images?.length || 0, dims: imageDims,
  });
  const imagesLeft = hasImages && imgPlan.side === 'left';
  // A study panel (Key Points + Flashcards) longer than the Review gets a
  // wider column until both end level. Not while the images share that column.
  const balances = isWide && !editing && (!hasImages || imagesLeft);
  useColumnBalance(() => {
    const root = entryLayoutRef.current;
    const rail = root?.querySelector('.mb-e-rail');
    if (!balances || !rail) return null;
    const notes = root.querySelector('.mb-e-notes');
    const vl = vizTop ? null : root.querySelector('.mb-e-vl');
    const card = root.querySelector('.mb-e-img--left .mb-detail-card');
    const grid = card?.querySelector('.mb-detail-images');
    const chrome = grid ? card.offsetHeight - grid.offsetHeight + CARD_GAP : 0;
    const inset = grid ? card.offsetWidth - grid.clientWidth : 0;
    return { root, left: [notes], right: vl ? [rail, vl] : [rail], leftBox: notes, rightBox: rail,
      extraLeft: (w) => (grid ? chrome + planEntryGallery(imageDims, w - inset, entryImageMaxH(window.innerHeight), GALLERY_GAP).height : 0)
        - (vl ? CARD_GAP : 0) };
  }, [entry.id, balances, vizTop, !!entry.notes, imageDims.map(d => (d ? `${d.w}x${d.h}` : '-'))].join('|'));

  // Returns '' on success, or the error message. The saved row replaces the
  // in-memory entry, with any rating still waiting in the outbox laid back
  // on top (a fresh row would otherwise briefly undo a just-made rating).
  const updateDB = async fields => {
    const {data,error} = await supabase.from('entries').update(fields).eq('id',entry.id).select().single();
    if (error) return error.message || 'Could not save.';
    onUpdated(userId ? mergeOutboxIntoRows(userId, 'entry', [data], 'id')[0] : data);
    return '';
  };

  // Marking reviewed must also advance the SM-2 schedule, otherwise the entry
  // stays permanently "due" and the review queue never lets it go. Same
  // optimistic/outbox pattern as ReviewQueue.js/SystemReview.js's rate():
  // computed locally, applied to in-memory state immediately, queued for
  // the background flusher — no await on the network in this path. "Mark
  // reviewed" has no rating UI, so it's logged as 'good', keeping
  // review_log complete across every path an entry can be marked reviewed
  // from.
  const markReviewed = () => {
    const interval = Math.max(1, Math.round((entry.review_interval || 1) * (entry.ease_factor || 2.5)));
    const next = new Date();
    next.setDate(next.getDate() + interval);
    const updates = {
      review_count: (entry.review_count || 0) + 1,
      last_reviewed: new Date().toISOString(),
      review_interval: interval,
      ease_factor: entry.ease_factor || 2.5,
      next_review: next.toISOString(),
    };

    onUpdated({ ...entry, ...updates });
    fireReviewedFlash();

    if (userId) {
      enqueueRating(userId, {
        id: newRatingId(),
        kind: 'entry',
        itemId: entry.id,
        rating: 'good',
        reviewedAt: updates.last_reviewed,
        newFields: updates,
        logFields: { system: entry.system },
      });
    }
  };
  const togglePin = async () => {
    const e = await updateDB({ pinned:!entry.pinned });
    if (e) showViewErr(`Couldn't update pin: ${e}`);
  };

  // Add images straight to the saved entry, without opening edit mode.
  const addImgRef = useRef(null);
  const [addingImgs, setAddingImgs] = useState(0);
  const addImagesDirect = async (files) => {
    const list = Array.from(files || []).map(asImageFile).filter(Boolean);
    if (addImgRef.current) addImgRef.current.value = '';
    if (!list.length || addingImgs) return;
    setAddingImgs(list.length);
    try {
      const snaps = await Promise.all(list.map(snapshotImage));
      const urls = await Promise.all(snaps.map(s => uploadEntryImage(userId, s)));
      const e = await updateDB({ images: [...(entry.images || []), ...urls] });
      if (e) showViewErr(`Couldn't add the images: ${e}`);
    } catch (err) { showViewErr(err.message || 'Couldn\'t add the images.'); }
    finally { setAddingImgs(0); }
  };

  // Move this one entry to another system (the list's bulk move does many).
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState('');
  const [movingEntry, setMovingEntry] = useState(false);
  const moveTargets = systemNames.filter(n => n !== entry.system);
  const moveEntry = async () => {
    if (!moveTarget || moveTarget === entry.system || movingEntry) return;
    const from = entry.system;
    setMovingEntry(true);
    const { data, error } = await supabase.from('entries').update({ system: moveTarget }).eq('id', entry.id).select().single();
    setMovingEntry(false);
    if (error) { showViewErr(`Couldn't move the entry: ${error.message}`); return; }
    setMoveOpen(false); setMoveTarget('');
    onMoved?.(userId ? mergeOutboxIntoRows(userId, 'entry', [data], 'id')[0] : data, from);
  };

  const deleteEntry = async () => {
    if (!window.confirm('Delete this entry?')) return;
    setDel(true);
    const { error } = await supabase.from('entries').delete().eq('id',entry.id);
    if (error) { setDel(false); setErr(`Delete failed: ${error.message}`); return; }
    // Clean up the entry's images so they don't linger in Storage forever.
    deleteEntryImages(entry.images);
    onDeleted(entry.id,entry.system);
  };

  const exportPDF = () => {
    const win = window.open('','_blank');
    if (!win) { setErr('Pop-up blocked. Allow pop-ups to export a PDF.'); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(entry.title)}</title>
    <style>body{font-family:sans-serif;max-width:700px;margin:0 auto;padding:24px;color:#1f2937}
    h1{font-size:20px;margin-bottom:8px}.meta{font-size:12px;color:#6b7280;margin-bottom:16px}
    .notes{font-size:14px;line-height:1.8;white-space:pre-wrap;border-top:1px solid #e5e7eb;padding-top:16px;margin-top:16px}
    img{max-width:100%;margin:10px 0;border-radius:10px;display:block}
    .back{display:inline-block;margin-bottom:20px;padding:8px 16px;background:#f3f4f6;
    border:1px solid #e5e7eb;border-radius:14px;font-size:13px;cursor:pointer;color:#374151;font-weight:600}
    @media print{.back{display:none}body{padding:0}}</style></head><body>
    <a class="back" onclick="window.close()">← Close & Go Back</a>
    <div class="meta">${esc(entry.system)} · ${esc(entry.difficulty)} · ${esc(fmt(entry.created_at))}</div>
    <h1>${esc(entry.title)}</h1><div class="notes">${escWithBold(entry.notes||'')}</div>
    ${(entry.images||[]).map(u=>`<img src="${esc(imageSrc(u))}"/>`).join('')}
    </body></html>`);
    win.document.close(); win.focus();
    // Print once every image is in (or has failed), not after a fixed moment.
    const images = Promise.all([...win.document.images].map(settleImage));
    Promise.race([images, new Promise(r => setTimeout(r, 10000))])
      .then(() => setTimeout(()=>{ win.print(); win.onafterprint=()=>win.close(); },300));
  };

  // Each image is copied into memory as it's added (see lib/imageUpload.js).
  const loadNewImgs = files => {
    Array.from(files || []).map(asImageFile).filter(Boolean).forEach(f => {
      snapshotImage(f).then(img => setNI(p=>[...p,img]))
        .catch(() => setErr('Could not read that image. Try adding it again'));
    });
  };
  // While editing, image files dropped anywhere on the screen are added
  // (see lib/imageInput.js).
  const editDrop = useImageDrop(loadNewImgs, { enabled: editing && !saving });

  const uploadImg = img => uploadEntryImage(userId, img);

  // View-mode DOM-based highlight. useCallback (not a plain function like
  // the rest of this file's handlers) so the keyboard-shortcut effect below
  // can list them as real dependencies instead of either going stale or
  // re-subscribing its document listeners on every render.
  const applyViewHL = useCallback((c) => {
    const s = readSelection();
    if (!s) return;
    const newHl = [...clearRange(viewHL, s.start, s.end), { start: s.start, end: s.end, color: c }]
      .sort((a, b) => a.start - b.start);
    setVHL(newHl);
    window.getSelection()?.removeAllRanges();
    clearSelState();
    persistView({ highlights: newHl }, { highlights: viewHL });
    onUpdated({...entry,highlights:newHl});
  }, [readSelection, viewHL, clearSelState, entry, onUpdated, persistView]);

  const removeViewHL = useCallback(() => {
    // Requires a real selection inside the notes. Previously, clicking Remove with
    // nothing selected silently deleted EVERY highlight and saved that to the DB.
    const s = readSelection();
    if (!s) return;
    const newHl = clearRange(viewHL, s.start, s.end);
    setVHL(newHl);
    window.getSelection()?.removeAllRanges();
    clearSelState();
    persistView({ highlights: newHl }, { highlights: viewHL });
    onUpdated({...entry,highlights:newHl});
  }, [readSelection, viewHL, clearSelState, entry, onUpdated, persistView]);

  // View-mode bold/underline toggle. Unlike applyViewHL/removeViewHL above
  // (which only ever touch the highlights array), this one rewrites
  // entry.notes itself — a real **bold**/{{u}} marker, the SAME kind edit
  // mode's own typing/pasting already writes (see toggleRichMarker's own
  // comment in lib/highlights.js for why: so this reads correctly
  // everywhere else the note is shown too, not just here) — so the
  // existing highlights need reconciling against that new text via
  // adjustHighlights, the exact same "change the text, then adjust
  // highlights against the diff" sequence saveEdit already uses below for
  // an ordinary edit.
  const toggleViewRich = useCallback((kind) => {
    const s = readSelection();
    if (!s) return;
    const newNotes = toggleRichMarker(entry.notes || '', s.start, s.end, kind);
    window.getSelection()?.removeAllRanges();
    clearSelState();
    if (newNotes === entry.notes) return; // selection was empty/no-op
    const newHl = adjustHighlights(entry.notes || '', newNotes, viewHL);
    setVHL(newHl);
    persistView({ notes: newNotes, highlights: newHl }, { notes: entry.notes, highlights: viewHL });
    onUpdated({ ...entry, notes: newNotes, highlights: newHl });
  }, [readSelection, viewHL, clearSelState, entry, onUpdated, persistView]);

  // Keyboard shortcuts for the floating highlight bar in view mode — bare
  // mnemonic letters (y/g/b/p/o, r to remove) rather than a chord, since
  // the notes aren't editable here: pressing a letter can only ever mean
  // "I selected some text, now highlight it," never "type this letter."
  // Bold/underline use Ctrl+B/Ctrl+U instead (matchRichShortcut), same
  // chord as everywhere else this feature works (ReviewQueue.js, and any
  // real word processor) — it doesn't collide with the bare letters above
  // precisely because it REQUIRES a modifier they don't.
  // Both work whether or not Highlight mode has been toggled on first —
  // selecting text and pressing the shortcut is already unambiguous
  // intent on its own. Still requires a real, live selection inside the
  // notes (readSelection enforces that) and bails out entirely while some
  // other input/textarea has focus, so neither can ever interfere with
  // typing anywhere else on the page.
  useEffect(() => {
    if (editing) return;
    const onKeyDown = (e) => {
      if (isTypingTarget(document.activeElement)) return;
      const hl = matchHighlightShortcutView(e);
      if (hl) {
        if (!readSelection()) return;
        e.preventDefault();
        if (hl.remove) removeViewHL(); else applyViewHL(hl.color);
        return;
      }
      const rich = matchRichShortcut(e);
      if (rich) {
        if (!readSelection()) return;
        e.preventDefault();
        toggleViewRich(rich.kind);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editing, readSelection, applyViewHL, removeViewHL, toggleViewRich]);

  // Resolves to the saved { notes, highlights } on success, null otherwise.
  const saveEdit = async () => {
    if (!editTitle.trim()) { setErr('Title required'); return null; }
    let saved = null;
    setSaving(true); setErr('');
    try {
      const newUrls = await Promise.all(newImgs.map(uploadImg));
      const allImgs = [...editImgs,...newUrls];
      // Saving trims the notes, which shifts every character offset after the
      // trim point if the raw text had leading/trailing whitespace — very
      // common when pasting review text (a stray leading space or blank line
      // from the source page). Highlights were positioned against the
      // UNTRIMMED textarea text, so without this correction every highlight
      // silently drifts by however many characters trim() removed from the
      // front. Reuse the same tested diff logic used for ordinary edits —
      // a trim is just an edit that removes a prefix/suffix.
      const trimmedNotes = editNotes.trim();
      const adjustedHighlights = adjustHighlights(editNotes, trimmedNotes, editHl.highlights);
      // A literal NUL character or an unpaired UTF-16 surrogate (both real
      // fallout from pasting out of some PDFs) makes Supabase/PostgREST
      // reject the whole update with "unsupported Unicode escape sequence"
      // — sanitize right before the payload is built, after highlight
      // offsets are already computed against the untouched text, so this
      // can't shift any highlight position.
      // Belt-and-suspenders alongside the title field's own onBlur: guarantees
      // the SAVED title is title-cased even if Save is clicked in the same
      // tick the field blurs (its state update should already have landed by
      // then, but this makes correctness independent of that timing).
      const saveErr = await updateDB({
        title:sanitizeForStorage(toTitleCase(editTitle.trim())), notes:sanitizeForStorage(trimmedNotes),
        difficulty:editDiff, images:allImgs, highlights:adjustedHighlights
      });
      if (saveErr) {
        // Uploaded images are kept in the form, so retrying doesn't re-upload them.
        setEI(allImgs); setNI([]);
        setErr(`Couldn't save: ${saveErr}. Your changes are still here — try again.`);
      } else {
        setVHL(adjustedHighlights); setEditing(false); setNI([]); fireSavedFlash();
        saved = { notes: sanitizeForStorage(trimmedNotes), highlights: adjustedHighlights };
      }
    } catch(e) { setErr(e.message); }
    setSaving(false);
    return saved;
  };

  // Save + Flashcards: the edit closes as soon as the entry is saved; then,
  // in the background, flashcards only (never Key Points — those have their
  // own button). If the entry has no flashcards they're generated and added
  // to the deck; if it already has some, any not yet in the deck are added
  // instead of spending a new generation. A message reports the outcome.
  const saveAndGenerate = async () => {
    const saved = await saveEdit();
    if (!saved || !saved.notes) return;
    const cards = (ai.flashcards || []).filter(c => c.front?.trim() && c.back?.trim());
    const res = cards.length
      ? await addToDeck(ai.flashcards).then(added => (added == null ? null : { made: 0, added }))
      : await runAnalyze({ notes: saved.notes, highlights: saved.highlights, autoAdd: true });
    if (!onNotify || res === undefined) return; // undefined: a generation was already running
    if (res === null) onNotify("Couldn't make flashcards. Open the entry to try again", 'warn');
    else if (res.added) onNotify(`${res.added} flashcard${res.added === 1 ? '' : 's'} added to your deck`);
    else if (!cards.length) onNotify('No flashcards could be made from this Review', 'warn');
    else onNotify('Flashcards are already in your deck');
  };

  const cancelEdit = () => {
    setEditing(false); setET(entry.title); setEN(entry.notes||'');
    setED(entry.difficulty||'Medium'); setEI(entry.images||[]);
    editHl.setHighlights(entry.highlights||[]);
    setNI([]); setErr(''); setHEOn(false); setPP(false);
  };

  // All the edit-mode fields (including editHl's highlights) are seeded
  // from `entry` only ONCE, at mount — useState ignores its initial-value
  // argument on every render after the first. Highlighting in VIEW mode
  // (applyViewHL/removeViewHL) updates `entry.highlights` via onUpdated
  // WITHOUT remounting this component, so editHl's highlights silently
  // went stale (still whatever they were at mount, often empty) the very
  // first time someone opened Edit after highlighting. Saving from there
  // then persisted that stale (often empty) set, wiping the highlight
  // that was just added — the "highlights vanish after edit" bug. Re-sync
  // every edit field from the current `entry` right before entering edit
  // mode (same fields cancelEdit already resets on the way OUT) so edit
  // mode always starts from what's actually saved, not what existed when
  // this DetailView instance first mounted.
  const openEdit = () => {
    setET(entry.title); setEN(entry.notes||'');
    setED(entry.difficulty||'Medium'); setEI(entry.images||[]);
    editHl.setHighlights(entry.highlights||[]);
    setEditInitialHtml(markedTextToHtml(entry.notes||'', entry.highlights||[], t.text, isDark));
    setNI([]); setErr(''); setHEOn(false); setPP(false);
    setEditing(true);
  };

  // ── EDIT MODE ──────────────────────────────────────────────────────────
  // A narrower cap than view mode even on desktop — a form of stacked
  // fields reads worse stretched to full width than a moderate column does.
  const editLocalCss = `
    .mb-dv-input { transition: border-color ${MOTION.fast} ${MOTION.ease}, box-shadow ${MOTION.fast} ${MOTION.ease}; }
    .mb-dv-input:focus { border-color: ${color}; box-shadow: 0 0 0 3px ${color}1f; outline: none; }
  `;

  if (editing) return (
    <div className="mb-detail-shell-narrow" style={{fontFamily:'Inter,sans-serif'}}>
      <style>{editLocalCss}</style>
      <ImageDropOverlay show={editDrop.dragging} color={color} />
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:SPACE.lg+2}}>
        <IconEdit size={15} style={{color:t.text3,flexShrink:0}} />
        <div style={{fontSize:FONT.size.md,fontWeight:FONT.weight.bold,color:t.text}}>
          Editing: <span style={{color}}>{entry.system}</span>
        </div>
      </div>

      {/* Same gradient-wash + glow treatment as the Add Entry form — one
          premium shell for the whole form, with inner fields staying
          simple (recessed surface2 fill, see .mb-dv-input) rather than
          every element piling on its own gradient. */}
      <div style={{background:`linear-gradient(180deg, ${color}10 0%, ${t.surface} 240px)`,
        border:`1px solid ${t.border}`,borderRadius:RADIUS.xl2,
        boxShadow:`0 24px 56px -30px ${color}40, ${elevation(t,'sm')}`,padding:SPACE.xl2}}>
        <div style={{display:'flex',flexDirection:'column',gap:SPACE.xl}}>
          <F label="TITLE *">
            <input value={editTitle} onChange={e=>setET(e.target.value)}
              onBlur={()=>setET(tt=>toTitleCase(tt))}
              onKeyDown={e=>{ if (e.key==='Enter') e.target.blur(); }}
              className="mb-dv-input" style={inp} autoFocus />
          </F>
          <F label="DIFFICULTY">
<div className="mb-pill-track" role="group" aria-label="Difficulty" style={{display:'inline-flex',gap:4,marginTop:8,flexWrap:'wrap',padding:4,background:t.surface2,borderRadius:RADIUS.pill,maxWidth:'100%'}}>
              <PillSlider style={{background:`${DIFF_COLOR[editDiff]}1f`,borderRadius:RADIUS.pill,boxShadow:`0 2px 10px -4px ${DIFF_COLOR[editDiff]}60`}} />
              {DIFFICULTY.map(d=>(
                <button key={d} type="button" aria-pressed={editDiff===d} className="mb-detailbtn" onClick={()=>setED(d)} style={{
                  padding:'7px 16px',borderRadius:RADIUS.pill,border:'none',
                  cursor:'pointer',fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
                  background:'transparent',
                  color:editDiff===d?DIFF_COLOR[d]:t.text3}}>{d}</button>
              ))}
            </div>
          </F>
          <F label="REVIEW NOTES">
            <div style={{display:'flex',alignItems:'center',gap:8,marginTop:8,marginBottom:6,flexWrap:'wrap'}}>
              <button className="mb-detailbtn"
                onMouseDown={e=>e.preventDefault()} onTouchStart={e=>e.preventDefault()}
                onClick={()=>setHEOn(p=>!p)}
                style={{fontSize:FONT.size.xs,background:hlEditOn?t.hlBtnBg:t.surface2,
                  border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',display:'flex',
                  alignItems:'center',gap:5,
                  color:hlEditOn?t.hlBtnText:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif'}}>
                <IconEdit size={11} /> {hlEditOn?'On':'Highlight'}
              </button>
              <button className="mb-detailbtn"
                onMouseDown={e=>e.preventDefault()} onTouchStart={e=>e.preventDefault()}
                onClick={()=>{ const next = editHl.toggleBullets(); if (next != null) setEN(next); }}
                title="Turn the current line (or selected lines) into bullet points"
                style={{fontSize:FONT.size.xs,background:t.surface2,border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',display:'flex',
                  alignItems:'center',gap:5,
                  color:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif'}}>
                <IconListBullet size={11} /> Bullets
              </button>
              <button className="mb-detailbtn"
                onMouseDown={e=>e.preventDefault()} onTouchStart={e=>e.preventDefault()}
                onClick={()=>setPP(p=>!p)}
                title="While on, pasted text is inserted exactly as copied — no auto bold/italic/bullets — so you can format it yourself"
                style={{fontSize:FONT.size.xs,background:plainPaste?t.hlBtnBg:t.surface2,
                  border:'none',
                  borderRadius:RADIUS.pill,padding:'5px 11px',cursor:'pointer',display:'flex',
                  alignItems:'center',gap:5,
                  color:plainPaste?t.hlBtnText:t.text3,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif'}}>
                {plainPaste?'Plain paste on':'Plain Paste'}
              </button>
              {editHl.highlights.length>0 && <span style={{fontSize:FONT.size.xs,color:t.text4}}>{editHl.highlights.length} highlights</span>}
            </div>
            {hlEditOn && <HLToolbar onApply={editHl.applyHL} onRemove={editHl.removeHL} onClearAll={editHl.clearAllHL} hasSelection={editHl.hasSel}
              onToggleBold={()=>{ const next = editHl.toggleRich('bold'); if (next != null) setEN(next); }}
              onToggleUnderline={()=>{ const next = editHl.toggleRich('underline'); if (next != null) setEN(next); }}
              isBold={editHl.selFmt.bold} isUnderline={editHl.selFmt.underline} />}
            <div style={{position:'relative', marginTop:8}}>
              {/* A real contentEditable, not a <textarea> — bold/italic/size
                  show formatted here, live, the moment you paste or type
                  them, via the exact same rendering (markedTextToHtml)
                  RenderedNotes/RichRuns.js use for the view-mode render
                  just below. Deliberately uncontrolled after the initial
                  mount per edit session (see editInitialHtml, set by
                  openEdit above): typing, pasting and the bullet/highlight
                  helpers all mutate the live DOM directly, and onInput
                  reads it back into `editNotes` state one-directionally —
                  re-rendering this div's content from React state on every
                  keystroke would reset the caret position on every single
                  character typed. */}
              <div ref={editTaRef}
                contentEditable suppressContentEditableWarning
                dangerouslySetInnerHTML={{ __html: editInitialHtml }}
                onInput={() => {
                  // Images never belong inside the text (they go to the
                  // images section below), whatever route they came in by.
                  stripEmbeddedMedia(editTaRef.current);
                  const next = inlineTextWithMarks(editTaRef.current);
                  editHl.handleTextChange(editNotes, next);
                  setEN(next);
                }}
                onMouseUp={editHl.onSelChange} onKeyUp={editHl.onSelChange} onTouchEnd={editHl.onSelChange}
                onKeyDown={e => { handleBulletKeyDown(e); if (!e.defaultPrevented) editHl.handleShortcut(e); }}
                onPaste={e => {
                  if (takePastedImages(e, loadNewImgs)) return; // a pasted image → images section
                  plainPaste ? handlePlainPaste(e) : handleRichPaste(e, t.text);
                }}
                className="mb-dv-input"
                style={{...inp, minHeight:200, lineHeight:'1.7',
                  marginTop:0, borderRadius:RADIUS.xl,
                  fontSize:FONT.size.lg, whiteSpace:'pre-wrap', overflowWrap:'break-word',
                  fontWeight:400, letterSpacing:'normal',
                  WebkitTextSizeAdjust:'100%', textSizeAdjust:'100%',
                  caretColor:t.text, color:t.text}} />
            </div>
          </F>
          {editImgs.length>0 && (
            <F label="EXISTING IMAGES">
              <div style={{display:'flex',flexWrap:'wrap',gap:10,marginTop:8}}>
                {editImgs.map((url,i)=>(
                  <div key={i} style={{position:'relative'}}>
                    <img loading="lazy" src={imageSrc(url)} alt="" className="mb-detailimg"
                      style={{width:100,height:76,objectFit:'cover',borderRadius:RADIUS.lg,boxShadow:elevation(t,'sm')}} />
                    <button className="mb-detailbtn" onClick={()=>setEI(p=>p.filter((_,j)=>j!==i))} style={{
                      position:'absolute',top:-7,right:-7,background:t.danger,border:'none',
                      borderRadius:RADIUS.circle,width:20,height:20,fontSize:fs(10),color:'#fff',
                      cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
                      <IconX size={10} />
                    </button>
                  </div>
                ))}
              </div>
            </F>
          )}
          <F label="ADD MORE IMAGES">
            <label data-image-drop style={{display:'inline-block',marginTop:8,background:t.surface2,
              border:'none',borderRadius:RADIUS.pill,padding:'8px 16px',
              fontSize:FONT.size.base,cursor:'pointer',fontWeight:FONT.weight.medium,color:t.text2,fontFamily:'Inter,sans-serif',
              display:'inline-flex',alignItems:'center',gap:7}}>
              <IconImages size={13} /> Choose images
              <span style={{fontWeight:FONT.weight.regular,color:t.text4}}>· or drop / paste</span>
              <input type="file" accept="image/*" multiple style={{display:'none'}}
                onChange={e=>loadNewImgs(e.target.files)} />
            </label>
            {editDrop.notice && (
              <div role="status" style={{fontSize:FONT.size.sm,color:t.text3,marginTop:8}}>{editDrop.notice}</div>
            )}
            {newImgs.length>0 && (
              <div style={{display:'flex',flexWrap:'wrap',gap:10,marginTop:10}}>
                {newImgs.map((img,i)=>(
                  <div key={i} style={{position:'relative'}}>
                    <img src={img.preview} alt="" className="mb-detailimg"
                      style={{width:100,height:76,objectFit:'cover',borderRadius:RADIUS.lg,boxShadow:elevation(t,'sm')}} />
                    <button className="mb-detailbtn" onClick={()=>setNI(p=>p.filter((_,j)=>j!==i))} style={{
                      position:'absolute',top:-7,right:-7,background:t.danger,border:'none',
                      borderRadius:RADIUS.circle,width:20,height:20,fontSize:fs(10),color:'#fff',
                      cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
                      <IconX size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </F>
          {err && <div style={{background:t.dangerBg,border:`1px solid ${t.dangerBorder}`,borderRadius:RADIUS.md,padding:'10px 14px',fontSize:FONT.size.base,color:t.danger}}>{err}</div>}
          <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
            <button className="mb-detailbtn" onClick={saveEdit} disabled={saving} style={{
              background:color,color:'#fff',border:'none',borderRadius:RADIUS.md,padding:'11px 24px',
              fontSize:FONT.size.md,fontWeight:FONT.weight.semibold,cursor:saving?'not-allowed':'pointer',
              opacity:saving?.7:1,fontFamily:'Inter,sans-serif',
              display:'flex',alignItems:'center',justifyContent:'center',gap:8,
              boxShadow:saving?'none':`0 4px 14px -2px ${color}55`}}>
              {saving ? <>
                <span style={{display:'inline-block',width:14,height:14,
                  border:'2px solid rgba(255,255,255,.4)',borderTop:'2px solid #fff',
                  borderRadius:RADIUS.circle,animation:'medbook-spin .7s linear infinite'}} />
                Saving…
              </> : <><IconCheck size={14} /> Save Changes</>}
            </button>
            {!saving && AIService.isConfigured() && editNotes.trim().length >= 40 && (
              <button className="mb-detailbtn" onClick={saveAndGenerate}
                title="Save, then make flashcards in the background. New cards go straight into your deck."
                style={{background:t.navActiveBg,color:t.navActiveText,border:`1px solid ${t.navActiveBorder}`,
                  borderRadius:RADIUS.md,padding:'11px 20px',fontSize:FONT.size.md,fontWeight:FONT.weight.semibold,
                  cursor:'pointer',fontFamily:'Inter,sans-serif',display:'flex',alignItems:'center',gap:7}}>
                <IconSparkle size={13} /> Save + Flashcards
              </button>
            )}
            <button className="mb-detailbtn" onClick={cancelEdit} style={{background:t.surface3,color:t.text3,
              border:`1px solid ${t.border}`,borderRadius:RADIUS.md,padding:'11px 20px',
              fontSize:FONT.size.md,cursor:'pointer',fontFamily:'Inter,sans-serif'}}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );

  // The image gallery card. `left` = under the Review, `right` = in the side
  // column (lib/entryLayout.js picks the side); either way EntryGallery
  // sizes the images to the column they're in.
  const imagesCard = (left) => (
    <div className={`mb-e-img${left ? ' mb-e-img--left' : ''}`}>
      <div className="mb-detail-card" style={{background:t.surface,border:`1px solid ${t.border}`,borderRadius:RADIUS.lg,
        boxShadow:elevation(t,'sm')}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:SPACE.sm,marginBottom:SPACE.md}}>
          <div style={{display:'flex',alignItems:'center',gap:6,fontSize:FONT.size.micro,color:t.text4,
            letterSpacing:.8,fontWeight:FONT.weight.semibold,textTransform:'uppercase'}}>
            <IconImages size={11} style={{flexShrink:0}} /> Images · {entry.images.length}
          </div>
          <div style={{fontSize:FONT.size.xs,color:t.text4}}>Tap an image to expand</div>
        </div>
        <EntryGallery t={t} images={entry.images} dims={imageDims} wide={isWide} onOpen={setLb} />
      </div>
    </div>
  );

  // ── VIEW MODE ──────────────────────────────────────────────────────────
  // Width/columns are driven by the .mb-detail-shell/.mb-entry CSS
  // classes (public/index.html) rather than inline styles, specifically so
  // they can respond to viewport size — mobile stays a single column;
  // tablet/laptop (≥768px) get a wider shell and, once there are images, a
  // two-column layout with a sticky image rail. A quick fade-in on mount
  // smooths switching between entries via prev/next, since this component
  // remounts (`key`) each time.
  //
  // The System/Title/meta/toolbar header and the Review Notes section are
  // ONE merged, lightly-contained "reading pane" (was two separate bordered+
  // shadowed cards) — see its own comment below for why.
  return (
    <div className="mb-detail-shell" style={{fontFamily:'Inter,sans-serif',animation:'medbook-fade-in 200ms ease'}}>
      {lb!==null && <Lightbox images={entry.images} start={lb} onClose={()=>setLb(null)} />}
      {sharing && <ShareEntryDialog entryId={entry.id} entryTitle={entry.title} userId={userId} color={color}
        onClose={()=>setSharing(false)} />}

      {/* Floating highlight bar — only in view mode, only while Highlight is on,
          and never on top of the fullscreen lightbox. */}
      {hlViewOn && lb===null && selRect && (
        <HLPopover
          rect={selRect}
          onApply={applyViewHL}
          onRemove={removeViewHL}
          onCopy={copySelection}
          hasHighlightInSelection={selHasHighlight}
          onToggleBold={() => toggleViewRich('bold')}
          onToggleUnderline={() => toggleViewRich('underline')}
          isBold={selIsBold}
          isUnderline={selIsUnderline}
        />
      )}

      {/* Prev/Next — walks the same ordered list you'd see on the system
          page, so this is a shortcut for "go back and open the next one",
          not a separate ordering. Hidden entirely when there's nowhere to
          go (e.g. only one entry, or search was narrowing the list). */}
      {(hasPrev || hasNext) && (
        <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',
          marginBottom:SPACE.lg,gap:SPACE.sm,flexWrap:'wrap'}}>
          <div style={{display:'flex',gap:6}}>
            <button className="mb-detailbtn" onClick={onPrev} disabled={!hasPrev} title="Previous entry (←)"
              style={{background:t.surface2,border:`1px solid ${t.border}`,
                color:hasPrev?t.text2:t.text4,borderRadius:RADIUS.sm+1,
                width:34,height:34,fontFamily:'Inter,sans-serif',
                cursor:hasPrev?'pointer':'default',opacity:hasPrev?1:.4,
                display:'flex',alignItems:'center',justifyContent:'center'}}>
              <IconChevronLeft size={16} />
            </button>
            <button className="mb-detailbtn" onClick={onNext} disabled={!hasNext} title="Next entry (→)"
              style={{background:t.surface2,border:`1px solid ${t.border}`,
                color:hasNext?t.text2:t.text4,borderRadius:RADIUS.sm+1,
                width:34,height:34,fontFamily:'Inter,sans-serif',
                cursor:hasNext?'pointer':'default',opacity:hasNext?1:.4,
                display:'flex',alignItems:'center',justifyContent:'center'}}>
              <IconChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      <div ref={entryLayoutRef} className={`mb-entry${hasImages ? ' mb-entry--img' : ''}${vizTop ? ' mb-entry--viztop' : ''}${imagesLeft ? ' mb-entry--img-left' : ''}`}>

      {/* Left stack: the Review, plus the image gallery when it fits better
          under a short Review than in the right column (imgPlan). */}
      <div className="mb-e-main">

      {/* ---- Reading pane: System / Title / meta+toolbar / Review Notes ----
          Merged into ONE lightly-contained block (previously two separate
          bordered+shadowed cards) so the entry reads as a single continuous
          page rather than stacked dashboard slabs. Softer border, no
          shadow, and a smaller radius than the AI/Images cards below it
          keep this the visually lightest element on the screen, on
          purpose — the medical content should carry the weight, not the
          container around it. */}
      <div className="mb-detail-card mb-e-notes" style={{background:t.surface,
        border:`1px solid ${t.border}`,borderRadius:RADIUS.md}}>

        {/* Title row: the title with its date beside it (the system name
            and Back already sit in the top bar). The date wraps under the
            title on a narrow phone. */}
        <div style={{display:'flex',alignItems:'flex-start',gap:SPACE.md,flexWrap:'wrap',marginBottom:SPACE.md}}>
          <div style={{flex:'1 1 240px',minWidth:0,fontSize:FONT.size.xl3,fontWeight:FONT.weight.bold,color:t.text,
            lineHeight:FONT.leading.tight,overflowWrap:'anywhere'}}>
            {entry.title}
            {entry.pinned && <IconPin size={16} style={{marginLeft:8,color:t.warn,verticalAlign:-2}} />}
          </div>
          <div style={{display:'flex',alignItems:'center',gap:10,flexShrink:0,marginLeft:'auto',minHeight:34,paddingTop:4}}>
            {savedFlash && <SavedChip t={t} />}
            <span style={{fontSize:FONT.size.sm,color:t.text4,whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums'}}>
              {fmt(entry.created_at)}
            </span>
          </div>
        </div>

        {/* Difficulty is intentionally not shown here — see the same note
            in EntryCard.js. It's still fully editable in Edit mode. Meta
            and the entry toolbar share a row: compact, and it keeps the
            header short enough to start reading without much scrolling. */}
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
          <span style={{fontSize:FONT.size.xs,color:t.text4}}>
            {entry.review_count>0 && (
              <span style={{color:t.ok,fontWeight:FONT.weight.semibold}}>
                Reviewed {entry.review_count}×{entry.last_reviewed&&` · Last: ${fmt(entry.last_reviewed)}`}
              </span>
            )}
          </span>

          <div style={{display:'flex',gap:6,flexShrink:0}}>
            <ActionButton t={t} tone="ok" icon={<IconCheck size={14} />} label="Mark reviewed"
              onClick={markReviewed} pulse={reviewedFlash} />
            <ActionButton t={t} tone="accent" icon={<IconEdit size={14} />} label="Edit entry"
              onClick={openEdit} />
            <ActionButton t={t} tone="neutral" label={addingImgs ? `Adding ${addingImgs} image${addingImgs > 1 ? 's' : ''}…` : 'Add images'}
              onClick={() => addImgRef.current?.click()} disabled={!!addingImgs}
              icon={addingImgs
                ? <span style={{display:'inline-block',width:12,height:12,border:`2px solid ${t.border}`,
                    borderTop:`2px solid ${t.accent}`,borderRadius:RADIUS.circle,animation:'medbook-spin .7s linear infinite'}} />
                : <IconImages size={14} />} />
            {onMoved && moveTargets.length > 0 && (
              <ActionButton t={t} tone={moveOpen ? 'accent' : 'neutral'} icon={<IconLayers size={14} />}
                label="Move to another system" onClick={() => setMoveOpen(o => !o)} />
            )}
            <ActionButton t={t} tone={entry.pinned?'warn':'neutral'} icon={<IconPin size={14} />}
              label={entry.pinned?'Unpin entry':'Pin entry'} onClick={togglePin} />
            <ActionButton t={t} tone="neutral" icon={<IconShare size={14} />} label="Share entry"
              onClick={()=>setSharing(true)} />
            <ActionButton t={t} tone="neutral" icon={<IconDownload size={14} />} label="Export as PDF"
              onClick={exportPDF} />
            <ActionButton t={t} tone="danger" label={deleting?'Deleting…':'Delete entry'}
              onClick={deleteEntry} disabled={deleting}
              icon={deleting
                ? <span style={{display:'inline-block',width:12,height:12,border:`2px solid ${t.border}`,
                    borderTop:`2px solid ${t.danger}`,borderRadius:RADIUS.circle,
                    animation:'medbook-spin .7s linear infinite'}} />
                : <IconTrash size={14} />} />
          </div>
        </div>
        <input ref={addImgRef} type="file" accept="image/*" multiple style={{display:'none'}}
          onChange={e => addImagesDirect(e.target.files)} />

        {moveOpen && (
          <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginTop:SPACE.md,
            padding:'10px 12px',background:t.surface2,border:`1px solid ${t.border}`,borderRadius:RADIUS.md}}>
            <span style={{fontSize:FONT.size.md,color:t.text2}}>Move to</span>
            <select value={moveTarget} onChange={e => setMoveTarget(e.target.value)} aria-label="System to move this entry to"
              style={{flex:'1 1 180px',minWidth:0,minHeight:40,padding:'0 12px',fontSize:fs(16),color:t.text,
                background:t.surface,border:`1px solid ${t.borderStrong}`,borderRadius:RADIUS.sm,fontFamily:'inherit'}}>
              <option value="" disabled>Choose a system…</option>
              {moveTargets.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="button" onClick={moveEntry} disabled={!moveTarget || movingEntry} style={{minHeight:40,padding:'0 16px',
              background:t.accent,color:'#fff',border:'none',fontSize:FONT.size.md,fontWeight:FONT.weight.semibold,
              cursor:(!moveTarget||movingEntry)?'not-allowed':'pointer',opacity:(!moveTarget||movingEntry)?.6:1}}>
              {movingEntry ? 'Moving…' : 'Move'}
            </button>
            <button type="button" onClick={() => { setMoveOpen(false); setMoveTarget(''); }} style={{minHeight:40,padding:'0 14px',
              background:'transparent',color:t.text3,border:`1px solid ${t.border}`,fontSize:FONT.size.md,cursor:'pointer'}}>
              Cancel
            </button>
          </div>
        )}

        {entry.notes && (
          <>
            <div style={{height:1,background:t.border,margin:`${SPACE.lg}px 0`}} />

            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',
              marginBottom:SPACE.md,flexWrap:'wrap',gap:8}}>
              <div style={{fontSize:FONT.size.micro,color:t.text4,letterSpacing:.8,fontWeight:FONT.weight.semibold,textTransform:'uppercase'}}>
                Review Notes
              </div>
              <HighlightToggle t={t} on={hlViewOn} onClick={()=>setHVOn(p=>!p)} />
            </div>
            {hlViewOn && (
              <>
                {/* Static toolbar — always available, and the reliable path on mobile
                    where the OS selection bubble can crowd the floating bar. */}
                <HLToolbar
                  onApply={applyViewHL}
                  onRemove={removeViewHL}
                  onClearAll={clearAllViewHL}
                  hasSelection={viewHasSel}
                  onToggleBold={() => toggleViewRich('bold')}
                  onToggleUnderline={() => toggleViewRich('underline')}
                  isBold={selIsBold}
                  isUnderline={selIsUnderline}
                />
                <div style={{fontSize:FONT.size.xs,color:t.text4,marginBottom:SPACE.sm}}>
                  Select text, then tap a colour here, or use the bar that pops up above your selection.
                </div>
              </>
            )}
            {viewErr && (
              <div role="alert" style={{background:t.dangerBg,border:`1px solid ${t.dangerBorder}`,color:t.danger,
                borderRadius:RADIUS.md,padding:'8px 12px',fontSize:FONT.size.sm,marginBottom:SPACE.sm}}>
                {viewErr}
              </div>
            )}
            {/* maxWidth keeps line length comfortable rather than running the
                full width of a wide tablet/laptop column, without touching
                notesRef's structure — readSelection()'s character-offset
                math walks notesRef's text content, which this doesn't
                change. On mobile the card is already narrower than this,
                so it has no effect there. */}
            {/* mb-study-scope + data-selectable: native-app selection feel
                (no stray OS "Copy/Select All" callout, no browser right-click
                menu) while text stays fully selectable and copyable — see
                lib/studyInteraction.js. Applied regardless of hlViewOn: text
                selection and Ctrl/Cmd+C keep working either way, and when
                highlight mode is on, HLPopover below gives an in-app
                substitute for the browser menu this suppresses. */}
            <div ref={notesRef}
              className={`${STUDY_SCOPE_CLASS} mb-notes-measure`}
              data-selectable="true"
              onContextMenu={suppressContextMenu}
              style={{lineHeight:1.9,fontSize:FONT.size.lg,color:t.text}}>
              <RenderedNotes text={entry.notes} highlights={viewHL} />
            </div>
          </>
        )}
      </div>
      {imagesLeft && imagesCard(true)}
      </div>{/* /.mb-e-main */}

      {/* ---- Key Points (Phase 5) ---------------------------------------------
          Replaces the old "AI Analysis" card's text-heavy five-section
          presentation. Sits BELOW the Review so your own notes always read
          first; nothing here can modify the Review. A SEPARATE Groq task
          from the Flashcards card further below — see the Key Points state
          block's own comment on why entries.ai_sections.keyPoints and the
          old six-section fields must each preserve the other on write. */}
      {/* Key Points and Flashcards share ONE side panel (.mb-e-rail),
          split by a hairline; Visual Learning follows as its own card.
          lib/entryLayout.js measures the rail as one block when it decides
          where the images go. */}
      {entry.notes && AIService.isConfigured() && (
        <aside className="mb-e-rail" aria-label="Study tools" style={{background:t.surface,border:`1px solid ${t.border}`,
          borderRadius:RADIUS.lg,padding:`0 ${SPACE.xl}px`,boxShadow:elevation(t,'sm')}}>
        <div className="mb-e-kp"><KeyPointsPanel
          keyPoints={kp?.content || null}
          isStale={kpIsStale}
          busy={kpBusy}
          error={kpErr}
          onGenerate={runKeyPoints}
        /></div>

      {/* ---- Flashcards (suggestions) ------------------------------------------
          The one piece of the OLD "AI Analysis" card deliberately KEPT, not
          folded into Key Points or removed — Phase 5's brief explicitly
          protects "the flashcard generation pipeline", and the Groq call
          generating these suggestions (and the six-field schema it returns)
          is exactly that pipeline, so it is completely unchanged here: same
          runAnalyze/saveAiEdits/addCardToDeck/addAllCardsToDeck functions,
          same entries.ai_sections.flashcards field, same "flashcards" table
          writes for "Add to my deck" — only the surrounding presentation
          (this card's own header/labels, and no longer showing the other
          five now-removed sections) changed. */}
        <div className="mb-detail-card mb-e-fc" style={{background:t.surface,border:`1px solid ${t.border}`,borderRadius:RADIUS.lg,
          boxShadow:elevation(t,'sm')}}>

          <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:fcIsCollapsed?0:SPACE.lg,flexWrap:'wrap',
            transition:`margin-bottom ${MOTION.normal} ${MOTION.ease}`}}>
            {/* The title is the collapse toggle, same as Key Points' header. */}
            <button type="button"
              onClick={() => hasFlashcards && setFcCollapsed(!fcCollapsed)}
              aria-expanded={hasFlashcards ? !fcIsCollapsed : undefined}
              disabled={!hasFlashcards}
              style={{fontSize:FONT.size.micro,color:t.text4,letterSpacing:.8,fontWeight:FONT.weight.semibold,
                textTransform:'uppercase',flex:1,display:'flex',alignItems:'center',gap:7,minHeight:32,
                background:'none',border:'none',padding:0,fontFamily:'Inter,sans-serif',textAlign:'left',
                cursor:hasFlashcards?'pointer':'default',userSelect:'none'}}>
              <IconCards size={13} style={{color:t.text4,flexShrink:0}} /> Flashcards
              {fcIsCollapsed && (
                <span style={{textTransform:'none',letterSpacing:0,fontWeight:FONT.weight.medium}}>
                  · {ai.flashcards.length}
                </span>
              )}
              {hasFlashcards && (
                <IconChevronRight size={13} style={{color:t.text4,flexShrink:0,transform:fcIsCollapsed?'none':'rotate(90deg)',
                  transition:`transform ${MOTION.fast} ${MOTION.ease}`}} />
              )}
            </button>
            {aiSavedFlash && <SavedChip t={t} />}
            {aiDirty && (
              <button className="mb-detailbtn" onClick={saveAiEdits} disabled={aiBusy} style={{
                fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
                background:t.okBg,border:`1px solid ${t.okBorder}`,color:t.ok,
                borderRadius:RADIUS.md,padding:'0 16px',height:38,boxSizing:'border-box',cursor:aiBusy?'default':'pointer'}}>
                Save changes
              </button>
            )}
            <button className="mb-detailbtn" onClick={startGenerate} disabled={aiBusy || !!replacing} style={{
              fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif',
              background:aiBusy?t.surface3:t.navActiveBg,
              border:`1px solid ${aiBusy?t.border:t.navActiveBorder}`,
              color:aiBusy?t.text4:t.navActiveText,
              borderRadius:RADIUS.md,padding:'0 16px',height:38,boxSizing:'border-box',
              cursor:aiBusy?'default':'pointer',
              display:'flex',alignItems:'center',gap:6}}>
              {aiBusy ? <>
                <span style={{display:'inline-block',width:10,height:10,
                  border:`2px solid ${t.border}`,borderTop:`2px solid ${t.text3}`,
                  borderRadius:RADIUS.circle,animation:'medbook-spin .7s linear infinite'}} />
                Generating…
              </> : <><IconSparkle size={12} /> {hasFlashcards ? 'Re-generate' : 'Generate'}</>}
            </button>
          </div>

          {replacing && (
            <div role="alertdialog" aria-label="Replace this entry's flashcards?" style={{background:t.surface2,border:`1px solid ${t.border}`,
              borderRadius:18,padding:'14px 16px',margin:fcIsCollapsed?`${SPACE.md}px 0 0`:`0 0 ${SPACE.lg}px`,
              fontFamily:'Inter,sans-serif',fontSize:fs(13),lineHeight:1.5,color:t.text}}>
              {replacing.ids.length > 0
                ? <>New cards will replace the old ones. {replacing.ids.length === 1 ? 'The card' : `The ${replacing.ids.length} cards`} from
                    this entry in your deck will be deleted, with {replacing.ids.length === 1 ? 'its' : 'their'} review
                    progress{replacing.edited ? ' and your edits' : ''}.</>
                : 'New cards will replace the old ones, including the ones you edited.'}
              <div style={{display:'flex',justifyContent:'flex-end',flexWrap:'wrap',gap:SPACE.sm,marginTop:12}}>
                <button type="button" className="mb-detailbtn" onClick={() => setReplacing(null)} style={{
                  fontSize:fs(12.5),fontWeight:600,fontFamily:'Inter,sans-serif',background:'none',color:t.text2,
                  border:`1px solid ${t.border}`,borderRadius:RADIUS.md,padding:'0 14px',height:36,cursor:'pointer'}}>
                  Keep old cards
                </button>
                <button type="button" className="mb-detailbtn" onClick={() => { setReplacing(null); runAnalyze({ replaceIds: replacing.ids }); }} style={{
                  fontSize:fs(12.5),fontWeight:600,fontFamily:'Inter,sans-serif',background:t.dangerBg,color:t.danger,
                  border:`1px solid ${t.dangerBorder}`,borderRadius:RADIUS.md,padding:'0 14px',height:36,cursor:'pointer'}}>
                  Replace cards
                </button>
              </div>
            </div>
          )}

          <Collapse open={!fcIsCollapsed}>
          <div>
            {aiErr && (
              <div style={{background:t.dangerBg,border:`1px solid ${t.dangerBorder}`,
                borderRadius:RADIUS.md,padding:'10px 14px',fontSize:fs(12.5),color:t.danger,marginBottom:SPACE.md}}>
                {aiErr}
                <div style={{marginTop:6,fontSize:FONT.size.xs}}>
                  Your Review and notes are untouched. You can retry.
                </div>
              </div>
            )}
            {aiNote && (
              <div style={{background:t.warnBg,border:`1px solid ${t.warnBorder}`,
                borderRadius:RADIUS.md,padding:'10px 14px',fontSize:fs(12.5),color:t.warn,marginBottom:SPACE.md}}>
                {aiNote}
              </div>
            )}

            {hasFlashcards ? (
              <FlashcardSection
                cards={Array.isArray(ai?.flashcards) ? ai.flashcards : []}
                onChange={list => { setAi(prev => ({ ...prev, flashcards: list })); setAiDirty(true); }}
                deck={deckMatch(ai.flashcards, deckRows)}
                onSaveCard={saveCard}
                onAddToDeck={addToDeck}
                onReplaceInDeck={replaceInDeck}
                busy={aiBusy || !!replacing}
                arrived={arrived}
              />
            ) : !aiBusy && !aiErr && (
              <div style={{fontSize:fs(12.5),color:t.text4,lineHeight:1.6}}>
                Click <strong>Generate</strong> for a few flashcard suggestions built from this Review, which you can
                add to your permanent deck.
              </div>
            )}
          </div>
          </Collapse>
        </div>
        </aside>
      )}

      {/* ---- Visual Learning --------------------------------------------------
          Prioritized second, right after Key Points, per the Phase 5
          brief ("prioritize Key Points first, followed by Visual
          Learning"). Deliberately its OWN card — this never reads or
          writes entry.ai_sections at all. Gated on entry.notes existing
          but NOT on AIService.isConfigured() — Visual Learning has its
          own provider check (VisualizationService.isConfigured(), via the
          same REACT_APP_AI_ENABLED signal) rather than depending on the
          AI Analysis service module at all. */}
      {entry.notes && VisualizationService.isConfigured() && (
        <div className="mb-e-vl">
          <VisualLearningPanel entryId={entry.id} notes={entry.notes || ''}
            collapsible={vizTop} onHasDiagramChange={setVizHasDiagram} />
        </div>
      )}

      {hasImages && !imagesLeft && imagesCard(false)}

      </div>{/* /.mb-entry */}
    </div>
  );
}
