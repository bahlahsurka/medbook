import { useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect, memo } from 'react';
import { useLightboxKeys } from '../lib/useLightboxKeys';
import PillSlider from './PillSlider';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { SYS_COLOR } from '../lib/constants';
import { useTheme, SPACE, RADIUS, FONT, MOTION, Z, BREAKPOINT, fs } from '../lib/theme';
import { getReviewQueueTheme } from '../lib/reviewQueueTheme';
import { useReviewKeyboard } from '../lib/useReviewKeyboard';
import { buildCycledQueue } from '../lib/reviewQueue';
import { normalizeSections } from '../services/ai';
import { loadSession, saveSession, clearSession, discardSession, newSessionId } from '../lib/reviewSessionStore';
import { onPlaceTaken } from '../lib/reviewPlaces';
import { useRecall } from '../lib/recall/useRecall';
import { resumeNotes } from '../lib/recall/session';
import { RecallRound, RecallMisses } from './RecallRound';
import { flushStudySessionNow } from '../lib/useStudySession';
import { enqueueRating, newRatingId, flushNow } from '../lib/ratingOutbox';
import { ratingAction, undoEntryRating } from '../lib/entryRatingUndo';
import { computeOverallProgress, buildSystemRegister } from '../lib/syllabusProgress';
import { OverallSyllabusProgress, SystemProgressRegister } from './SyllabusProgress';
import { formatDueCount } from '../lib/dueCount';
import ReviewKeyPoints, { hasKeyPoints } from './ReviewKeyPoints';
import { ReviewVisualLearningButton, ReviewVisualLearningDrawer, ReviewCardDiagram } from './ReviewVisualLearning';
import VisualizationService from '../services/visualization';
import { getSavedKeyPoints, isKeyPointsStale } from '../lib/keyPoints';
import { useContentHash } from '../lib/contentHash';
import { IconPlay, IconPause, IconCheck, IconChevronLeft, IconChevronRight,
  IconX, IconEdit, IconMaximize, IconMinimize } from '../lib/icons';
import ZoomControl from './ZoomControl';
import RichRuns from '../lib/RichRuns';
import { rawOffsetAt } from './DetailView';
import { clearRange } from '../lib/useHighlight';
import { adjustHighlights, matchHighlightShortcutEditing, matchRichShortcut,
  toggleRichMarker, isRangeFullyMarked } from '../lib/highlights';
import { trackTextSelection } from '../lib/selectionTracking';
import { STUDY_SCOPE_CLASS, suppressContextMenu } from '../lib/studyInteraction';
import { toTitleCase } from '../lib/titleCase';
import { CountUp } from '../lib/motion';
import RatingStrip from './RatingStrip';
import { sanitizeForStorage } from '../lib/bulletList';
import HLPopover from './HLPopover';
import ZoomableImage from './ZoomableImage';
import useImageDims, { preloadImageDims } from '../lib/useImageDims';
import { useElementWidth, useViewportHeight } from '../lib/useElementSize';
import { atNormalWidths, useColumnBalance } from '../lib/columnBalance';
import { planReviewLayout, planImagesUnderCard, imagesBelongUnderCard, galleryForWidth, LAYOUT as IMG_LAYOUT } from '../lib/reviewImageLayout';
import { useBackClose } from '../lib/backStack';
import { imageSrc } from '../lib/imageUrl';

// Android's own fullscreen notice covers the bottom of the screen for an
// unknown time; the rating bar is lifted clear of it for this long after
// entering fullscreen (see enterFullscreen).
export const FS_NOTICE_LIFT_MS = 8000;
export const FS_NOTICE_LIFT_PX = 112;

const SANS = 'Inter,sans-serif';

// Renders notes with the same highlight colours the entry has in its
// system view. Formatting and highlight colour are composed in ONE pass
// inside RichRuns (buildFormattedParts) — never by slicing `text` at
// highlight boundaries before handing it to RichRuns, which is what used to
// corrupt a **bold** run whenever a highlight landed partway through it.
function RenderedNotes({ text, highlights, isDark }) {
  return (
    <span style={{whiteSpace:'pre-wrap'}}>
      <RichRuns text={text} highlights={highlights} isDark={isDark} />
    </span>
  );
}

// The supporting column (images + AI key points) extracted into its own
// memoized component — performance fix: ReviewQueue's session timer
// re-renders the whole screen every second (elapsedSec ticking), and this
// column, once revealed, is the single most expensive thing on it to
// re-paint (decoded images, laid out again every tick). None of its props
// change on a timer tick — only when the card itself changes — so wrapping
// it here lets React skip re-rendering it on every elapsedSec update while
// changing nothing about what it actually does.
//
// Deliberately NOT extended to the main card/notes/rating area in the same
// way: that content's handlers (rate/skip) close over several pieces of
// fast-changing session state (sessionDone, idx, total), and this file's
// ESLint setup doesn't enforce react-hooks/exhaustive-deps — memoizing
// those without that safety net risks a stale-closure bug silently
// corrupting what gets submitted to spaced-repetition scheduling, which is
// a far worse outcome than the re-render cost it would save. `onImageClick`
// below is a plain useState setter (setLightboxIdx), which React guarantees
// is always referentially stable — no such risk here.
const SideColumn = memo(function SideColumn({ rt, images, aiSections, keyPoints, keyPointsStale, hasKeyPoints, onImageClick }) {
  const hasImages = images?.length > 0;
  return (
    <div className="mb-rq-side-col mb-rise" style={{ '--d': '120ms' }}>
      {hasImages && (
        <div style={{ marginBottom: hasKeyPoints ? SPACE.xl : 0 }}>
          <div style={{ fontSize:FONT.size.xs, color:rt.text4, letterSpacing:.8, fontWeight:FONT.weight.bold,
            textTransform:'uppercase', marginBottom:10 }}>
            Images
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            {images.map((url, i) => (
              <img key={i} src={imageSrc(url)} alt="" onClick={()=>onImageClick(i)} className="mb-rq-img"
                style={{ objectFit:'contain', borderRadius:RADIUS.xl,
                  cursor:'zoom-in', background:rt.surfaceSunken, display:'block',
                  border:`1px solid ${rt.border}`, boxShadow:`0 6px 20px -10px ${rt.shadow}` }} />
            ))}
          </div>
        </div>
      )}
      {hasKeyPoints && <ReviewKeyPoints sections={aiSections} keyPoints={keyPoints} isStale={keyPointsStale} />}
    </div>
  );
});

// Image-aware gallery for the active review card. Each image is shown at
// the exact size planned by lib/reviewImageLayout.js from its real
// dimensions: complete, never cropped or stretched, never larger than its
// real size. Opaque white holder (only visible behind transparent images),
// no opacity or filters on the image itself.
const ReviewImageGallery = memo(function ReviewImageGallery({ rt, images, rows, onImageClick, centered }) {
  // Centered (images below/after the text): the whole block — heading
  // included — is as wide as its widest row and centred under the card.
  const blockWidth = Math.max(...rows.map(r => r.items.reduce((sum, it) => sum + it.width, 0) + (r.items.length - 1) * IMG_LAYOUT.imgGap));
  return (
    <section aria-label="Images" style={centered ? { width:blockWidth, maxWidth:'100%', margin:'0 auto' } : { minWidth:0 }}>
      <div style={{ fontSize:FONT.size.xs, color:rt.text4, letterSpacing:.8, fontWeight:FONT.weight.bold,
        textTransform:'uppercase', marginBottom:10, display:'flex', alignItems:'center', gap:6 }}>
        Images{images.length > 1 && <span style={{ fontWeight:FONT.weight.semibold }}>· {images.length}</span>}
      </div>
      <div style={{ display:'flex', flexDirection:'column', gap:IMG_LAYOUT.imgGap }}>
        {rows.map((row, r) => (
          <div key={r} style={{ display:'flex', gap:IMG_LAYOUT.imgGap, alignItems:'flex-start' }}>
            {row.items.map(it => (
              <img key={it.index} src={imageSrc(images[it.index])} alt={`Entry image ${it.index + 1}`}
                className="mb-rq-gimg" onClick={() => onImageClick(it.index)}
                width={it.width} height={it.height} decoding="async"
                style={{ width:it.width, height:'auto', aspectRatio:`${it.width} / ${it.height}`, maxWidth:'100%',
                  objectFit:'contain', display:'block', background:'#ffffff', cursor:'zoom-in',
                  border:`1px solid ${rt.borderRich}`, borderRadius:RADIUS.md, flexShrink:0,
                  boxShadow:`0 6px 18px -12px ${rt.shadowRich}` }} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
});

function LbBtn({ onClick, title, style, children }) {
  return (
    <button className="mb-rq-btn" onClick={onClick} title={title} aria-label={title} style={{
      background:'rgba(255,255,255,.15)', border:'none', color:'#fff', cursor:'pointer',
      display:'flex', alignItems:'center', justifyContent:'center', ...style }}>
      {children}
    </button>
  );
}

// Arrow-navigable lightbox — matches DetailView.js's. Zoom is the viewer's
// own (ZoomableImage: pinch, double-tap, drag, wheel, − / + buttons), not
// the page's, which an iPhone home-screen app can't do. Swipe-to-navigate is
// deliberately NOT wired up here (unlike DetailView.js's): in review mode
// people routinely zoom into an image and pan around it. Prev/Next stay
// available via the on-screen buttons.
export function Lightbox({ images, start, onClose }) {
  const [idx, setIdx] = useState(start);
  const prev = () => setIdx(i => (i - 1 + images.length) % images.length);
  const next = () => setIdx(i => (i + 1) % images.length);

  // ← → change image, Esc closes (the review keyboard is already off while it's open).
  useLightboxKeys(images.length, setIdx, onClose);

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.92)', zIndex:Z.lightbox,
      display:'flex', alignItems:'center', justifyContent:'center', animation:`medbook-scrim-in ${MOTION.normal} ${MOTION.ease}` }}>
      <ZoomableImage key={idx} src={images[idx]} maxWidth="90vw" maxHeight="85vh" radius={RADIUS.md}
        onBackdropTap={onClose} animation={`medbook-pop-in ${MOTION.normal} ${MOTION.ease}`} />
      <LbBtn onClick={onClose} title="Close" style={{ position:'absolute', top:16, right:20,
        width:40, height:40, borderRadius:RADIUS.circle }}><IconX size={18} /></LbBtn>
      {images.length > 1 && <>
        <div style={{ position:'absolute', top:20, left:'50%', transform:'translateX(-50%)',
          color:'#fff', fontSize:fs(13), background:'rgba(0,0,0,.5)', padding:'4px 14px', borderRadius:RADIUS.pill }}>
          {idx + 1}/{images.length}
        </div>
        <LbBtn onClick={prev} title="Previous image" style={{ position:'absolute', left:12,
          width:44, height:44, borderRadius:RADIUS.circle }}><IconChevronLeft size={22} /></LbBtn>
        <LbBtn onClick={next} title="Next image" style={{ position:'absolute', right:12,
          width:44, height:44, borderRadius:RADIUS.circle }}><IconChevronRight size={22} /></LbBtn>
      </>}
    </div>
  );
}

const RATINGS = [
  { key:'again', label:'Again', tone:'danger' },
  { key:'hard',  label:'Hard',  tone:'warn'   },
  { key:'good',  label:'Good',  tone:'accent' },
  { key:'easy',  label:'Easy',  tone:'ok'     },
];

// Deliberately just these three (+ "All" below) — not the full DIFFICULTY
// list from lib/constants.js, which also has "Flagged". This filter is
// about how hard an entry is to review, not about flagging; Flagged stays
// out unless asked for.
const REVIEW_DIFFICULTIES = ['Easy', 'Medium', 'Hard'];

// One global, fixed scope — unlike System Review (one modal per system),
// there's only ever one Review Queue screen, so one saved session is all
// it needs. See reviewSessionStore.js's own header comment for why this
// exists and how resuming works.
const SESSION_SCOPE = 'queue';

// Quick-pick block sizes for the Card Count selector — 'all' (the existing,
// unchanged behaviour: cycle through everything due+new) plus a few common
// exact counts. A custom number input sits alongside these for "an exact
// block" beyond these presets.
const CARD_COUNT_PRESETS = [10, 20, 30, 50];
const SYSTEMS_COLLAPSED = 8; // systems listed before "Show all"

// The overview's one object: the queue as a small stack of index cards.
// The stack grows with what's waiting (one card per ~15, up to five), each
// card carrying a tab in the colour of a system with cards due — a ruled
// index card on top. Built in CSS; with nothing waiting it's a single card
// with a check. Settles into place once on load (reduced motion: instant).
function CardStack({ rt, count, colors, isDark, top: topSys, countLabel = 'due' }) {
  const n = count <= 0 ? 1 : Math.min(5, Math.max(2, Math.ceil(count / 15)));
  const rule = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(17,24,39,0.07)';
  const cards = Array.from({ length: n }, (_, i) => i); // 0 = bottom
  return (
    <div className="mb-rq-stack" aria-hidden>
      {cards.map(i => {
        const fromTop = n - 1 - i;
        const tab = count > 0 ? (colors[fromTop % Math.max(1, colors.length)] || rt.accent) : rt.border;
        const top = fromTop === 0;
        return (
          <div key={i} className="mb-rq-stackcard" style={{
            '--rot': `${(fromTop % 2 ? -1 : 1) * Math.min(fromTop, 3) * 2.5}deg`,
            '--dx': `${fromTop * 5}px`, '--dy': `${-fromTop * 6}px`,
            zIndex: i, animationDelay: `${200 + i * 90}ms`,
            background: rt.surfaceRaised, borderColor: rt.border,
            backgroundImage: top ? `repeating-linear-gradient(180deg, transparent 0 15px, ${rule} 15px 16px)` : 'none',
            backgroundPosition: '0 40px',
          }}>
            <span className="mb-rq-stacktab" style={{ background: tab, left: 10 + (fromTop * 14) % 44 }} />
            {top && count > 0 && topSys && (
              <span style={{ position:'absolute', left:12, right:12, top:12, display:'block', textAlign:'left' }}>
                <span style={{ display:'block', fontSize:FONT.size.xs, color:rt.text3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                  Most waiting
                </span>
                <span style={{ display:'block', marginTop:2, fontSize:FONT.size.sm, fontWeight:FONT.weight.semibold, color:rt.text,
                  whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{topSys.name}</span>
                <span style={{ display:'block', marginTop:2, fontSize:FONT.size.xs, color:rt.text3, fontVariantNumeric:'tabular-nums' }}>
                  {topSys.count} {countLabel}
                </span>
              </span>
            )}
            {top && count <= 0 && (
              <span style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', color: rt.success }}>
                <IconCheck size={22} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// mm:ss (or h:mm:ss past an hour) for the live header timer — deliberately
// a different shape from Insights' own formatDuration (seconds → "2m"/"1h
// 5m"): this one is a ticking readout mid-session, that one's a finished
// summary, and conflating the two formats would make neither read right.
function formatElapsed(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

// Same scheduling math as before this batch — UNCHANGED. This is the "Review
// Queue data logic" the brief explicitly says not to touch.
function calcNext(entry, rating) {
  let interval = entry.review_interval || 1;
  let ef = entry.ease_factor || 2.5;
  if      (rating === 'again') { interval = 1; }
  else if (rating === 'hard')  { interval = Math.max(1, Math.round(interval * 1.2)); ef = Math.max(1.3, ef - 0.15); }
  else if (rating === 'good')  { interval = Math.max(1, Math.round(interval * ef)); }
  else if (rating === 'easy')  { interval = Math.max(1, Math.round(interval * ef * 1.3)); ef = Math.min(4, ef + 0.1); }
  const next = new Date();
  next.setDate(next.getDate() + interval);
  return {
    review_interval: interval,
    ease_factor: parseFloat(ef.toFixed(2)),
    next_review: next.toISOString(),
    review_count: (entry.review_count || 0) + 1,
    last_reviewed: new Date().toISOString()
  };
}

// Presentation-only formatter for the interval preview under each rating
// button — reads calcNext's OWN output (never re-implements the math), so
// the label can never drift from what actually gets saved.
function formatDays(d) {
  if (d < 1) return `${Math.round(d * 24)}h`;
  if (d < 30) return `${d}d`;
  if (d < 365) return `${(d / 30).toFixed(1)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

// Short, human description of the current session configuration — read by
// the CTA panel's summary line. Pure presentation; reads the same filter
// state the controls themselves set, never a second source of truth.
function describeSession(mode, systemCount, difficulty) {
  const parts = [];
  parts.push(mode === 'due' ? 'Due cards' : mode === 'new' ? 'New cards' : 'Due + new cards');
  parts.push(systemCount === 0 ? 'every system' : systemCount === 1 ? '1 system' : `${systemCount} systems`);
  if (difficulty !== 'All') parts.push(difficulty.toLowerCase());
  return parts.join(' · ');
}

export default function ReviewQueue({ allEntries, onReviewed, userSystems, initialFilterSystem, initialIds, userId }) {
  const { isDark, t } = useTheme();
  const rt = getReviewQueueTheme(isDark);

  // HLPopover normally renders with the app's plain global theme (fine on
  // DetailView's plain white/near-black surfaces) — against this screen's
  // own warm cream/sage (light) or blue/black (dark) card, that read as a
  // stark, mismatched box. Mapping rt's own tokens onto the handful
  // HLPopover actually uses keeps the popover's colors part of THIS card's
  // palette instead of floating on top of it looking out of place.
  const hlPopoverColors = useMemo(() => ({
    text2: rt.text2, surface: rt.surface, border: rt.border,
    shadowStrong: rt.shadowRich, danger: rt.due, text4: rt.text4,
  }), [rt]);

  // The same for the recall quiz's shared screens.
  const recallColors = useMemo(() => ({
    text: rt.text, text2: rt.text2, text3: rt.text3, border: rt.border, borderStrong: rt.borderRich,
    card: rt.surfaceRaised, quiet: rt.surfaceQuiet, sunken: rt.surfaceSunken, accent: rt.accent, accentFill: rt.accent,
    good: rt.success, warn: rt.warn, bad: rt.due, mark: isDark ? 'rgba(234,179,8,.28)' : '#fef08a',
  }), [rt, isDark]);

  // Same adapter pattern as hlPopoverColors above, mapping rt onto the
  // small flat shape SyllabusProgress.js's shared components expect — see
  // that file's own header comment.
  const syllabusColors = useMemo(() => ({
    text: rt.text, text2: rt.text2, text3: rt.text3, text4: rt.text4,
    border: rt.border, borderStrong: rt.borderRich,
    surface: rt.surface, surfaceTrack: rt.surfaceSunken,
    accent: rt.accent, accentBg: rt.accentBg, accentBorder: rt.accentBorder,
  }), [rt]);

  // Overall + per-system syllabus progress — the exact same shared
  // calculation Dashboard.js reads (lib/syllabusProgress.js), so the two
  // screens can never disagree about Reviewed/Total/Coverage. Deliberately
  // excludes due-review stats (see the Due Today/New masthead below, which
  // is a separate, pre-existing SRS concern this composition never mixes
  // with).
  const overallProgress = useMemo(() => computeOverallProgress(allEntries), [allEntries]);
  const syllabusRegister = useMemo(() => buildSystemRegister(allEntries, userSystems, rt.accent),
    [allEntries, userSystems, rt.accent]);
  const [syllabusExpanded, setSyllabusExpanded] = useState(false);

  // Always-current entries, WITHOUT making the queue rebuild on every rating.
  // (Rebuilding mid-session makes the list shift under the cursor and skip cards.)
  const entriesRef = useRef(allEntries);
  entriesRef.current = allEntries;

  // Landing/overview screen (new this batch) — the queue used to drop you
  // straight into the first due card with no "what am I about to do" step.
  // `sessionStarted` gates that; everything below it (queue/idx/flipped/…)
  // is the exact same session machinery as before.
  const [sessionStarted, setSessionStarted] = useState(false);
  const [filterMode, setFilterMode]     = useState('all');   // 'all' | 'due' | 'new'
  const [filterSystem, setFilterSystem] = useState([]);       // [] = every system; else a list of selected system names
  const [filterDifficulty, setFilterDifficulty] = useState('All'); // 'All' | 'Easy' | 'Medium' | 'Hard'

  // Clicking a system row in the syllabus-progress register toggles it
  // into/out of filterSystem — the SAME state the "Medical Systems" chips
  // further down the page already drive — so selecting a system via the
  // register is just another entry point into that one piece of state,
  // never a parallel selection concept.
  const toggleRegisterSystem = (name) =>
    setFilterSystem(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);

  const [queue, setQueue] = useState([]);
  const [idx, setIdx]  = useState(0);
  const [flipped, setFlipped]   = useState(false);
  const [sessionDone, setSess]  = useState(0);
  // This session's ratings, by entry id — what Previous undoes.
  const [actions, setActions] = useState({});
  const [done, setDone]         = useState(false);
  const [ended, setEnded]       = useState(false); // user paused midway
  const [lightboxIdx, setLightboxIdx] = useState(null); // index into card.images, or null
  const [cardLimit, setCardLimit] = useState('all'); // 'all' | exact card count for this session

  // Subtle "quick edit" window — a small Edit button in the header toolbar
  // opens this, lets the current card's title/notes be lightly corrected
  // without leaving the review flow, then returns to the exact same
  // position (idx/flipped/timer all untouched). Deliberately NOT the full
  // DetailView editor (images/difficulty aren't editable here) — this is
  // meant for a quick typo-level fix mid-review, not a replacement for it.
  const [editingCard, setEditingCard] = useState(false);
  // Back closes the image lightbox and the card editor first.
  useBackClose(lightboxIdx !== null, () => setLightboxIdx(null));
  useBackClose(editingCard, () => setEditingCard(false));
  const [editTitleField, setEditTitleField] = useState('');
  const [editNotesField, setEditNotesField] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErr, setEditErr] = useState('');

  // View-mode highlighting of the revealed answer — same model as
  // DetailView.js's view-mode highlight mechanism (selection tracked as raw-
  // string offsets via rawOffsetAt, a floating HLPopover, Alt+letter
  // shortcuts), reused here rather than reinvented. notesRef is attached to
  // the answer's rendered-notes container below.
  const notesRef = useRef(null);
  const [selRect, setSelRect] = useState(null);
  const [selRange, setSelRange] = useState(null); // { start, end }

  // Count-up session timer — elapsedSec is the authoritative displayed/
  // persisted value, ticking via timerRunning rather than a raw Date.now()
  // diff so pausing genuinely freezes it (no "paused time" counted) and
  // resuming continues from exactly where it left off.
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setElapsedSec(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Resumable sessions — see reviewSessionStore.js's own header comment for
  // the full "why": switching apps / backgrounding on mobile can discard and
  // recreate this whole tab's JS context, which used to throw away an
  // in-progress session with no way back except starting over.
  //
  // `pendingResume` is read fresh from localStorage any time the overview
  // screen is about to render (recomputed whenever `sessionStarted` flips
  // back to false, or `resumeVersion` is bumped by an explicit Discard) —
  // deliberately NOT a one-time mount-only read, since a session saved
  // mid-mount (e.g. the user reviews a few cards, then clicks Back to
  // Overview) needs to show up as resumable without requiring an actual
  // component remount.
  const [resumeVersion, setResumeVersion] = useState(0);
  const pendingResume = useMemo(() => loadSession(userId, SESSION_SCOPE),
    [userId, sessionStarted, resumeVersion]);
  const sessionIdRef = useRef(null);
  const createdAtRef = useRef(null);

  // One review_sessions row per session (see SUPABASE_MIGRATION_REVIEW_
  // SESSIONS.sql), written once it ends — loggedRef guards against writing
  // it twice (e.g. reaching "done" and then also unmounting). sessionMetaRef
  // holds the system/target-count this session started with, captured once
  // at the start since filterSystem/cardLimit can change again afterward
  // (picking new filters for the NEXT session shouldn't retroactively alter
  // what gets logged for this one).
  // The recall quiz (lib/recall/useRecall.js): asked between and after the
  // cards of this session, and kept in the same saved session.
  const recall = useRecall({
    userId, active: sessionStarted && !done && queue.length > 0, sessionId: () => sessionIdRef.current, queue, idx, actions,
    entries: () => Object.values(entriesRef.current).flat(),
    patchEntry: (id, fields) => {
      const e = queue.find(x => x.id === id) || Object.values(entriesRef.current).flat().find(x => x.id === id);
      setQueue(q => q.map(c => (c.id === id ? { ...c, ...fields } : c)));
      if (e) onReviewed({ ...e, ...fields });
    },
    setAction: (id, action) => setActions(a => { const next = { ...a }; if (action) next[id] = action; else delete next[id]; return next; }),
    onRoundEnd: (kind) => { if (kind === 'final') completeSession(); },
  });

  const loggedRef = useRef(true); // true = nothing pending (no session started yet)
  const sessionMetaRef = useRef(null);

  // Persist this session's result exactly once, whenever it ends — reaching
  // "done", exiting to the overview, or starting a fresh session before this
  // one got anywhere (abandoning it). Never logged if nothing was actually
  // rated (sessionDone===0, or the override passed from rate() below is 0)
  // — opening Review Queue and immediately leaving isn't "a study session".
  // Fire-and-forget, same as review_log/study_sessions: a missing table or
  // transient failure here must never affect the review itself.
  // `countOverride` exists because rate() calls this in the same tick as
  // setSess(sessionDone+1) — state setters don't apply until the next
  // render, so reading `sessionDone` here would undercount the very last
  // card by one without it.
  const flushSessionLog = (countOverride) => {
    if (loggedRef.current) return;
    loggedRef.current = true;
    // Send the study time so far now, so this session shows in Study Time at
    // once. Not tied to the count below: the time was spent either way.
    flushStudySessionNow();
    const count = countOverride ?? sessionDone;
    if (count === 0 || !userId) return;
    const meta = sessionMetaRef.current || {};
    supabase.from('review_sessions').insert({
      user_id: userId,
      system: meta.system || null,
      card_count: count,
      target_count: meta.targetCount ?? null,
      duration_seconds: elapsedSec,
      started_at: new Date(Date.now() - elapsedSec * 1000).toISOString(),
    }).then(({ error }) => {
      if (error && process.env.NODE_ENV !== 'production') {
        // eslint-disable-next-line no-console
        console.warn('[ReviewQueue] review_sessions insert failed — has SUPABASE_MIGRATION_REVIEW_SESSIONS.sql been run?', error.message);
      }
    });
  };

  // Unmount safety net — navigating away from Review Queue entirely (e.g.
  // to Dashboard) unmounts this component; without this, a session
  // abandoned that way (as opposed to via "Back to Overview") would never
  // get logged. flushRef always holds the LATEST flushSessionLog closure
  // (reassigned every render), so this cleanup — fixed at effect-setup
  // time — still sees current sessionDone/elapsedSec/userId when it
  // actually runs, instead of whatever they were on first mount.
  const flushRef = useRef(flushSessionLog);
  flushRef.current = flushSessionLog;
  useEffect(() => () => flushRef.current(), []);

  // Shared by startNewSession and the initialFilterSystem effect below
  // (which can't call startNewSession directly — see its own comment) so
  // both reset the timer/log bookkeeping identically.
  const beginSession = (builtQueue, meta) => {
    flushSessionLog(); // in case a previous unfinished session is being abandoned
    discardSession(userId, SESSION_SCOPE); // a brand-new session obsoletes any saved one
    sessionIdRef.current = newSessionId();
    createdAtRef.current = new Date().toISOString();
    setQueue(builtQueue);
    setIdx(0); setFlipped(false); setDone(false); setEnded(false); setSess(0); setActions({});
    setSessionStarted(true);
    setElapsedSec(0); setTimerRunning(true);
    loggedRef.current = false;
    sessionMetaRef.current = meta;
    recall.start({ queue: builtQueue }); // opens with any notes an earlier session left unquizzed
  };

  // Reconstruct a saved session by re-mapping its frozen, ordered entry-id
  // list back onto the CURRENT allEntries (never a second fetch — see
  // reviewSessionStore.js's own header comment on why that's safe/correct
  // here) — dropping any id that's since been deleted.
  //
  // Guards against the same race studySessionStore's imported-deck resume
  // does: if the app was interrupted while a rating's Supabase write was
  // in flight, the write can still have reached the server even though
  // `idx` never advanced locally before the interruption. Detected the same
  // way — comparing the resumed card's own `last_reviewed` against this
  // session's last confirmed activity — and, if so, stepping one card
  // forward instead of replaying an already-saved rating.
  const resumeSession = (saved) => {
    flushSessionLog();
    const ordered = resumeNotes(saved, Object.values(entriesRef.current).flat());
    if (ordered.length === 0) {
      clearSession(userId, SESSION_SCOPE);
      alert("That session's cards no longer exist — starting a new session instead.");
      startNewSession();
      return;
    }
    let restoredIdx = Math.min(saved.idx || 0, ordered.length - 1);
    const atSavedIdx = ordered[restoredIdx];
    if (atSavedIdx?.last_reviewed && saved.lastActiveAt
        && new Date(atSavedIdx.last_reviewed) > new Date(saved.lastActiveAt)) {
      restoredIdx = Math.min(restoredIdx + 1, ordered.length - 1);
    }
    sessionIdRef.current = saved.sessionId || newSessionId();
    createdAtRef.current = saved.createdAt || saved.lastActiveAt || new Date().toISOString();
    setQueue(ordered);
    setIdx(restoredIdx);
    setFlipped(false); setDone(false); setEnded(false);
    setSess(saved.sessionDone || 0);
    setActions(saved.actions && typeof saved.actions === 'object' ? saved.actions : {});
    recall.start({ saved: saved.recall || {} });
    setSessionStarted(true);
    setElapsedSec(saved.elapsedSec || 0);
    setTimerRunning(true);
    loggedRef.current = false;
    sessionMetaRef.current = saved.meta || null;
    if (saved.filterMode) setFilterMode(saved.filterMode);
    // Older saved sessions stored a single system name as a plain string;
    // normalize to the array shape so downstream code (the chips' active
    // state, filterEntries, etc.) never has to care which era a resumed
    // session came from.
    if (saved.filterSystem !== undefined) {
      setFilterSystem(Array.isArray(saved.filterSystem)
        ? saved.filterSystem
        : (saved.filterSystem ? [saved.filterSystem] : []));
    }
    if (saved.filterDifficulty) setFilterDifficulty(saved.filterDifficulty);
    if (saved.cardLimit !== undefined) setCardLimit(saved.cardLimit);
  };

  const discardResume = () => {
    discardSession(userId, SESSION_SCOPE);
    setResumeVersion(v => v + 1);
  };

  // Same due/fresh definitions used everywhere else in the app (Dashboard,
  // reviewQueue.js's own buildCycledQueue) — filtering just chooses which
  // entries feed the UNCHANGED queue builder, it doesn't reimplement it.
  const filterEntries = useCallback((mode, system, difficulty = 'All') => {
    let list = Object.values(entriesRef.current).flat();
    // `system` is normally the filterSystem array (possibly several systems
    // selected at once, to mix them into one session), but a couple of call
    // sites (the priority-row quick action, the initialFilterSystem effect)
    // still pass a single system name as a plain string — accept both.
    const systems = Array.isArray(system) ? system : (system ? [system] : []);
    if (systems.length > 0) list = list.filter(e => systems.includes(e.system));
    if (difficulty !== 'All') list = list.filter(e => e.difficulty === difficulty);
    const now = new Date();
    if (mode === 'due') list = list.filter(e => e.next_review && new Date(e.next_review) <= now);
    else if (mode === 'new') list = list.filter(e => !e.next_review);
    return list;
  }, []);

  // Deliberately NOT a useCallback — it closes over flushSessionLog, which
  // in turn closes over sessionDone/elapsedSec/userId; memoizing this on a
  // narrower dep list (filters only) would let it silently call a STALE
  // flushSessionLog whenever those hadn't changed but the session's own
  // progress had. Nothing depends on this function's referential identity
  // (see the initialFilterSystem effect's own comment on why IT avoids
  // that dependency), so there's no cost to leaving it unmemoized.
  const startNewSession = (mode = filterMode, system = filterSystem, difficulty = filterDifficulty, limit = cardLimit) => {
    let built = buildCycledQueue(filterEntries(mode, system, difficulty));
    if (limit !== 'all') built = built.slice(0, limit);
    // Logged/displayed (review_sessions.system, Insights' "Recent study
    // sessions") as a single human-readable label — a plain name for one
    // system, a comma-joined list for a mixed session, null for "every
    // system". Never the raw array: that column is just text.
    const systems = Array.isArray(system) ? system : (system ? [system] : []);
    beginSession(built, { system: systems.length ? systems.join(', ') : null, targetCount: limit === 'all' ? null : limit });
  };

  const backToOverview = () => { flushSessionLog(); setSessionStarted(false); };

  // Persist proactively on every meaningful change — card advances, a
  // rating lands, pause/resume, elapsed time ticking — rather than trying
  // to catch a single "leaving" event, which mobile browsers don't
  // reliably fire at all. Pure localStorage writes — no network request
  // here, so there's no backend "request storm" risk from writing this
  // often. Stops writing once `done` (a completed session has nothing left
  // worth resuming into — cleared explicitly below instead).
  const sessionSnapshotRef = useRef(null);
  useEffect(() => {
    if (!sessionStarted || done || !queue.length || !sessionIdRef.current) {
      sessionSnapshotRef.current = null;
      return;
    }
    const snapshot = {
      sessionId: sessionIdRef.current,
      entryIds: queue.map(e => e.id),
      idx, sessionDone, elapsedSec, actions, recall: recall.state,
      status: 'active',
      createdAt: createdAtRef.current || new Date().toISOString(),
      filterMode, filterSystem, filterDifficulty, cardLimit,
      meta: sessionMetaRef.current,
    };
    sessionSnapshotRef.current = snapshot;
    saveSession(userId, SESSION_SCOPE, snapshot);
  }, [userId, sessionStarted, done, queue, idx, sessionDone, elapsedSec, actions, recall.state,
      filterMode, filterSystem, filterDifficulty, cardLimit]);

  // Belt-and-suspenders flush for exactly the mobile lifecycle events this
  // exists for — pagehide fires more reliably than visibilitychange on some
  // mobile browsers when a PWA is backgrounded/swiped away (same reasoning
  // lib/useStudySession.js's own heartbeat already documents). In practice
  // the effect above already writes on every relevant state change before
  // any of these can fire — this is defensive insurance against a delayed/
  // batched write racing an interruption, not the primary mechanism.
  useEffect(() => {
    const flush = () => { if (sessionSnapshotRef.current) saveSession(userId, SESSION_SCOPE, sessionSnapshotRef.current); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [userId]);

  // This session moved on (or ended) on another device of the account.
  const placeTakenRef = useRef(null);
  placeTakenRef.current = (scope) => {
    if (scope !== SESSION_SCOPE) return;
    if (!sessionStarted || done) { setResumeVersion(v => v + 1); return; }
    const saved = loadSession(userId, SESSION_SCOPE);
    loggedRef.current = true; // the other device logs it
    if (saved) resumeSession(saved); else setSessionStarted(false);
  };
  useEffect(() => onPlaceTaken(scope => placeTakenRef.current(scope)), []);

  // Arriving from Insights' "Needs attention" — jump straight into a due
  // session for that system, exactly like clicking a priority row on this
  // screen's own overview already does.
  //
  // Calls beginSession directly instead of startNewSession: depending on
  // `filterEntries` (stable — a useCallback with no deps) instead of
  // startNewSession itself keeps this effect genuinely single-fire per
  // navigation, since setFilterSystem below would otherwise combine with a
  // startNewSession dependency to fire this effect a second time right
  // after the first, reshuffling the queue twice on landing. A "Needs
  // attention" jump always means every due card in that system, so it
  // bypasses the Card Count limit entirely (targetCount: null) rather than
  // inheriting whatever was last picked on this screen's own overview.
  useEffect(() => {
    if (!initialFilterSystem) return;
    setFilterSystem([initialFilterSystem]);
    // A difficulty picked in some earlier session on this screen shouldn't
    // silently narrow this one too — arriving from "Needs attention" means
    // every due card in this system, not whatever was last selected here.
    setFilterDifficulty('All');
    beginSession(buildCycledQueue(filterEntries('due', initialFilterSystem, 'All')),
      { system: initialFilterSystem, targetCount: null });
  }, [initialFilterSystem, filterEntries]);

  // My Profile's "Start today's N": exactly these notes, in the plan's order.
  // Only the order comes from the plan; ratings schedule them as always.
  useEffect(() => {
    if (!initialIds?.length) return;
    const byId = new Map(Object.values(entriesRef.current).flat().map(e => [e.id, e]));
    const built = initialIds.map(id => byId.get(id)).filter(Boolean);
    if (built.length) beginSession(built, { system: null, targetCount: built.length });
  }, [initialIds]);

  const card = queue[idx];
  const total = queue.length;

  // Before a note that's due after a day or more: sometimes a question first.
  // A layout effect, so the note itself is never glimpsed.
  useLayoutEffect(() => {
    if (sessionStarted && !done && !ended && !recall.round) recall.cold(card);
  }, [sessionStarted, done, ended, !recall.round, card?.id]);

  // The existing AI Analysis output for this card, if any — never generated
  // here, only read back (see services/ai/ResponseParser.js's
  // normalizeSections, the same normaliser DetailView.js uses so an old/
  // partial row can't crash this). Must run on EVERY render, including the
  // overview/done/ended screens below where `card` is undefined — a hook
  // can't be called only on some renders (Rules of Hooks), so this can't
  // live further down past those early returns.
  const cardAiSections = useMemo(() => normalizeSections(card?.ai_sections), [card]);
  const cardKeyPoints = useMemo(() => getSavedKeyPoints(card?.ai_sections), [card]);
  const cardNotesHash = useContentHash(card?.notes || '');
  const cardKeyPointsStale = isKeyPointsStale(cardKeyPoints, card?.notes, cardNotesHash);
  const cardHasKeyPoints = hasKeyPoints(cardAiSections, cardKeyPoints);
  const cardHasImages = card?.images?.length > 0;

  // Image-aware layout (revealed cards with images). Plans from each
  // image's real size, the review area's actual width (follows the
  // sidebar) and the viewport height — see lib/reviewImageLayout.js.
  const cardImages = useMemo(() => (Array.isArray(card?.images) ? card.images : []), [card]);
  const imageDims = useImageDims(cardImages);
  const [contentEl, setContentEl] = useState(null);
  const contentWidth = useElementWidth(contentEl);
  const viewportHeight = useViewportHeight();
  // Images go under the card when it's shorter than the Key Points beside it.
  const [cardColEl, setCardColEl] = useState(null);
  const [keyPointsColEl, setKeyPointsColEl] = useState(null);
  const [imagesUnder, setImagesUnder] = useState(false);
  useLayoutEffect(() => {
    if (!cardColEl || !keyPointsColEl) { setImagesUnder(false); return undefined; }
    // Judged at the normal widths, so widening Key Points can't undo it.
    const read = () => {
      const [cardH, kpH] = atNormalWidths(cardColEl.parentElement, () => [cardColEl.offsetHeight, keyPointsColEl.offsetHeight]);
      setImagesUnder(was => imagesBelongUnderCard(cardH, kpH, was));
    };
    read(); // before first paint, so the gap never flashes
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(cardColEl); ro.observe(keyPointsColEl);
    return () => ro.disconnect();
  }, [cardColEl, keyPointsColEl]);
  // Revealed card with images: plan the image-aware layout (null otherwise,
  // which keeps the existing card / card + Key Points layout).
  const planInput = { dims: imageDims, count: cardImages.length, containerWidth: contentWidth,
    viewportHeight, hasKeyPoints: cardHasKeyPoints };
  const basePlan = flipped && cardHasImages && contentWidth > 0 ? planReviewLayout(planInput) : null;
  const plan = basePlan && imagesUnder && cardHasKeyPoints ? planImagesUnderCard(basePlan, planInput) : basePlan;
  const G = IMG_LAYOUT.gap;
  // Key Points longer than the card beside them get a wider column, until both
  // end level (lib/columnBalance.js). In the 'side' layout the images share
  // that column and set its width, so it stays as planned.
  const balances = flipped && cardHasKeyPoints && (plan ? !!plan.sideWidth && plan.mode !== 'side' : !cardHasImages);
  const findColumns = () => {
    const kp = balances && contentEl && (keyPointsColEl || contentEl.querySelector('.mb-rq-side-col'));
    if (!kp || !cardColEl) return null;
    const heading = plan?.mode === 'left' && contentEl.querySelector('section[aria-label="Images"] > div');
    return { root: contentEl, left: [cardColEl], right: [kp],
      leftBox: cardColEl.firstElementChild, rightBox: kp.lastElementChild,
      extraLeft: heading ? (w) => {
        const { rows } = galleryForWidth(planInput, w);
        return 24 + heading.offsetHeight + 10 + rows.reduce((sum, r) => sum + r.items[0].height, 0) + (rows.length - 1) * IMG_LAYOUT.imgGap;
      } : null };
  };
  const keyPointsWidth = useColumnBalance(findColumns, [idx, balances, !!contentEl, !!cardColEl, !!keyPointsColEl,
    plan?.mode, plan?.textWidth, plan?.sideWidth, plan?.gallery.naturalWidth].join());
  const galleryRows = plan && plan.mode === 'left' && keyPointsWidth
    ? galleryForWidth(planInput, Math.min(plan.textWidth, contentWidth - G - keyPointsWidth)).rows
    : plan?.gallery.rows;

  // Measure the current and next couple of cards' images ahead of time, so
  // the layout is already right the moment an answer is revealed.
  useEffect(() => {
    preloadImageDims(queue.slice(idx, idx + 3).flatMap(e => (Array.isArray(e?.images) ? e.images : [])));
  }, [queue, idx]);

  // Visual Learning drawer — an overlay on top of this still-mounted
  // session. Closed automatically whenever the card changes.
  const [vlOpen, setVlOpen] = useState(false);
  useBackClose(vlOpen, () => setVlOpen(false)); // Back closes the Visual Learning drawer
  const openVl = useCallback(() => setVlOpen(true), []);
  const closeVl = useCallback(() => setVlOpen(false), []);
  useEffect(() => { setVlOpen(false); }, [card?.id]);
  // Saved-diagram counts for the Visual Learning button, ~100 cards at a
  // time in one lightweight read (no-op once known).
  useEffect(() => {
    if (!queue.length || !VisualizationService.isConfigured()) return;
    VisualizationService.prefetchSavedTypes(queue.slice(idx, idx + 100).map(e => e.id));
  }, [queue, idx]);

  // Persists a partial update to the current card to Supabase-synced app
  // state immediately — the same {...card, ...updates} shape rate() below
  // already uses for onReviewed — AND into this screen's own `queue` copy,
  // so the edit/highlight is visible on THIS card right away. `queue` is a
  // one-time snapshot (see its own comment above `entriesRef`), so without
  // the local patch too, an edit made here would only show up the next time
  // this entry happened to be queued into a future session.
  const updateCardInPlace = (updates) => {
    setQueue(q => q.map((c, i) => (i === idx ? { ...c, ...updates } : c)));
    onReviewed({ ...card, ...updates });
  };

  // ── Quick edit (subtle header-bar Edit button) ───────────────────────────
  const openEditCard = () => {
    if (!card) return;
    setEditTitleField(card.title);
    setEditNotesField(card.notes || '');
    setEditErr('');
    setEditingCard(true);
  };
  const cancelEditCard = () => { setEditingCard(false); setEditErr(''); };
  const saveEditCard = async () => {
    if (!card) return;
    const trimmedTitle = editTitleField.trim();
    if (!trimmedTitle) { setEditErr('Title required'); return; }
    setSavingEdit(true); setEditErr('');
    const newTitle = sanitizeForStorage(toTitleCase(trimmedTitle));
    const newNotes = sanitizeForStorage(editNotesField.trim());
    // Editing the notes shifts every character offset after the edit point —
    // adjustHighlights (the same diff-based shift DetailView.js's own save
    // uses) keeps existing highlights pointing at the same words instead of
    // drifting or getting silently dropped.
    const newHighlights = adjustHighlights(card.notes || '', newNotes, card.highlights || []);
    const { error } = await supabase.from('entries')
      .update({ title: newTitle, notes: newNotes, highlights: newHighlights })
      .eq('id', card.id);
    setSavingEdit(false);
    if (error) { setEditErr(error.message); return; }
    updateCardInPlace({ title: newTitle, notes: newNotes, highlights: newHighlights });
    setEditingCard(false);
  };

  // ── View-mode highlighting of the revealed answer ────────────────────────
  // Same model as DetailView.js's own view-mode highlight mechanism (see its
  // header comment for the full "why"): selection is read in raw-string
  // offsets via rawOffsetAt (that file's export — RichRuns.js's
  // data-raw-start annotation this walks is identical here, since this
  // screen's RenderedNotes renders through the exact same RichRuns), synced
  // on every selectionchange, and never gated on pointerDown for selRange
  // itself (only for repositioning the floating popover) — see that file's
  // comment on the Android handle-drag fix this preserves.
  const readCardSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !notesRef.current) return null;
    const range = sel.getRangeAt(0);
    if (!notesRef.current.contains(range.commonAncestorContainer)) return null;
    const start = rawOffsetAt(range.startContainer, range.startOffset);
    const end   = rawOffsetAt(range.endContainer, range.endOffset);
    if (start == null || end == null || start >= end) return null;
    const text = range.toString();
    if (!text.trim()) return null;
    const r = range.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return null;
    return { start, end, rect: r, text, range };
  };
  const clearCardSelState = () => { setSelRect(null); setSelRange(null); };

  useEffect(() => {
    if (!flipped || editingCard) { clearCardSelState(); return; }
    // Shared loop (lib/selectionTracking.js) — also handles iOS's
    // touchcancel/no-touchend selection gestures and mirrors the selection
    // on iPhone/iPad, where the native highlight can go invisible.
    const tracker = trackTextSelection({
      read: readCardSelection,
      onRange: (s) => setSelRange({ start: s.start, end: s.end }),
      onRect: setSelRect,
      onClear: clearCardSelState,
    });
    return tracker.stop;
  }, [flipped, editingCard, idx]);

  const selHasHighlight = !!selRange && (card?.highlights || []).some(h => h.start < selRange.end && h.end > selRange.start);
  const selIsBold = !!selRange && isRangeFullyMarked(card?.notes || '', selRange.start, selRange.end, 'bold');
  const selIsUnderline = !!selRange && isRangeFullyMarked(card?.notes || '', selRange.start, selRange.end, 'underline');

  const applyCardHL = (c) => {
    const s = readCardSelection();
    if (!s || !card) return;
    const newHl = [...clearRange(card.highlights || [], s.start, s.end), { start: s.start, end: s.end, color: c }]
      .sort((a, b) => a.start - b.start);
    window.getSelection()?.removeAllRanges();
    clearCardSelState();
    supabase.from('entries').update({ highlights: newHl }).eq('id', card.id).then(()=>{});
    updateCardInPlace({ highlights: newHl });
  };
  const removeCardHL = () => {
    const s = readCardSelection();
    if (!s || !card) return;
    const newHl = clearRange(card.highlights || [], s.start, s.end);
    window.getSelection()?.removeAllRanges();
    clearCardSelState();
    supabase.from('entries').update({ highlights: newHl }).eq('id', card.id).then(()=>{});
    updateCardInPlace({ highlights: newHl });
  };
  const copyCardSelection = async () => {
    const s = readCardSelection();
    if (!s) return;
    try { await navigator.clipboard.writeText(s.text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = s.text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    window.getSelection()?.removeAllRanges();
    clearCardSelState();
  };

  // Bold/underline toggle, mid-review — same real **bold**/{{u}} marker
  // edit mode/pasting already write (see toggleRichMarker's own comment in
  // lib/highlights.js), so existing highlights need reconciling against
  // the new text via adjustHighlights, same as applyCardHL/removeCardHL's
  // own highlights-only writes but with notes ALSO changing this time.
  const toggleCardRich = (kind) => {
    const s = readCardSelection();
    if (!s || !card) return;
    const newNotes = toggleRichMarker(card.notes || '', s.start, s.end, kind);
    window.getSelection()?.removeAllRanges();
    clearCardSelState();
    if (newNotes === card.notes) return; // selection was empty/no-op
    const newHl = adjustHighlights(card.notes || '', newNotes, card.highlights || []);
    supabase.from('entries').update({ notes: newNotes, highlights: newHl }).eq('id', card.id).then(()=>{});
    updateCardInPlace({ notes: newNotes, highlights: newHl });
  };

  // Bare mnemonic letters (y/g/b/p/o/r) already mean "Good"/"Hard"/"Again"
  // in this screen's own rating shortcuts (useReviewKeyboard below), so the
  // view-mode shortcut used here is the Alt-gated variant
  // (matchHighlightShortcutEditing — Alt+Y/G/B/P/O, Alt+R to remove), same
  // letters DetailView.js's EDIT mode uses for the identical reason.
  // useReviewKeyboard itself already bails out whenever e.altKey is set, so
  // there's no risk of a highlight shortcut also triggering a rating.
  // Bold/underline use Ctrl+B/Ctrl+U (matchRichShortcut) instead — the
  // SAME chord DetailView.js's view mode uses, since it requires a
  // modifier neither the bare rating letters nor the Alt-gated highlight
  // letters do, so it can never collide with either.
  useEffect(() => {
    if (!flipped || editingCard) return;
    const isTypingTarget = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    const onKeyDown = (e) => {
      if (isTypingTarget(document.activeElement)) return;
      const hl = matchHighlightShortcutEditing(e);
      if (hl) {
        if (!readCardSelection()) return;
        e.preventDefault();
        if (hl.remove) removeCardHL(); else applyCardHL(hl.color);
        return;
      }
      const rich = matchRichShortcut(e);
      if (rich) {
        if (!readCardSelection()) return;
        e.preventDefault();
        toggleCardRich(rich.kind);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [flipped, editingCard, card]);

  // This screen's own prev/counter/pause cluster and progress fill portal
  // into App.js's PERSISTENT header bar (#mb-study-toolbar-slot and
  // #mb-header-progress-slot) instead of a second header row drawn inside
  // this component — the same pattern StudySession.js already uses for its
  // own toolbar. That frees the entire top of this screen for the card
  // itself. Those divs are siblings rendered earlier in the same tree, so
  // they already exist by the time this render runs, but `getElementById`
  // still needs an effect (not a render-time call) — see StudySession.js's
  // identical comment on its own headerSlot.
  const [headerSlot, setHeaderSlot] = useState(null);
  const [progressSlot, setProgressSlot] = useState(null);
  useEffect(() => {
    setHeaderSlot(document.getElementById('mb-study-toolbar-slot'));
    setProgressSlot(document.getElementById('mb-header-progress-slot'));
  }, []);

  // Keyboard: Space=reveal, Enter=Easy, g=Good, h=Hard, a=Again.
  // Disabled on the overview screen, once the session is over, or while the
  // image lightbox is open on top.
  useReviewKeyboard(sessionStarted && !done && !ended && !recall.round && !!card && lightboxIdx===null && !editingCard && !vlOpen, {
    flipped, onFlip: () => setFlipped(true),
    onAgain: () => rate('again'), onHard: () => rate('hard'),
    onGood: () => rate('good'),   onEasy: () => rate('easy'),
    onPrev: () => goPrev(),
  });
  const progress = total > 0 ? Math.round((sessionDone / total) * 100) : 0;

  // ── Fullscreen review ──────────────────────────────────────────────────
  // Real (device) fullscreen plus an in-app full-window layer that hides
  // the app's top bar and sidebar; the review controls move into a slim
  // strip of their own. Where supported (Chromium), Esc is captured via
  // the Keyboard Lock API so it closes the image viewer first and only
  // then leaves fullscreen; elsewhere the browser's own Esc exits it and
  // 'fullscreenchange' brings this mode down with it. Where web fullscreen
  // isn't available at all (iPhone), only the in-app layer applies.
  // Stays on between cards; ends on pause/finish or leaving the screen.
  const [fullscreen, setFullscreen] = useState(false);
  // On Android, entering real fullscreen makes the browser show its own
  // notice ("to exit full screen, drag from the top…") as a bar across the
  // bottom of the screen, over the rating buttons. A page can't hide it or
  // tell when it's gone, so for the first FS_NOTICE_LIFT_MS the rating bar
  // sits FS_NOTICE_LIFT_PX higher, then eases back down.
  const [fsNoticeLift, setFsNoticeLift] = useState(false);
  const fsNoticeTimer = useRef(null);
  const endNoticeLift = useCallback(() => {
    clearTimeout(fsNoticeTimer.current);
    fsNoticeTimer.current = null;
    setFsNoticeLift(false);
  }, []);
  const enterFullscreen = useCallback(async () => {
    setFullscreen(true);
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen({ navigationUI: 'hide' });
    } catch { /* not allowed/supported: the in-app layer still applies */ }
    try { if (document.fullscreenElement) await navigator.keyboard?.lock?.(['Escape']); } catch { /* unsupported */ }
    if (document.fullscreenElement && /Android/i.test(navigator.userAgent || '')) {
      clearTimeout(fsNoticeTimer.current);
      setFsNoticeLift(true);
      fsNoticeTimer.current = setTimeout(endNoticeLift, FS_NOTICE_LIFT_MS);
    }
  }, [endNoticeLift]);
  const exitFullscreen = useCallback(() => {
    endNoticeLift();
    setFullscreen(false);
    try { navigator.keyboard?.unlock?.(); } catch { /* unsupported */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, [endNoticeLift]);
  useBackClose(fullscreen, exitFullscreen); // Back leaves full screen first
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) { endNoticeLift(); setFullscreen(false); try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ } } };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [endNoticeLift]);
  useEffect(() => {
    if (fullscreen && (!sessionStarted || done || ended)) exitFullscreen();
  }, [fullscreen, sessionStarted, done, ended, exitFullscreen]);
  useEffect(() => () => {
    clearTimeout(fsNoticeTimer.current);
    try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (!fullscreen) return undefined;
    // Topmost layer first: the image viewer, edit overlay and Visual
    // Learning drawer each handle their own Esc.
    const onKey = (e) => {
      if (e.key !== 'Escape' || lightboxIdx !== null || editingCard || vlOpen) return;
      exitFullscreen();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen, lightboxIdx, editingCard, vlOpen, exitFullscreen]);

  // ── Overview data — all real, all already-used definitions ──────────────
  //
  // Global (unscoped — every system, every difficulty) counts, used ONLY to
  // decide whether to show the "you're caught up" celebratory screen below.
  // That decision has to stay global: if it used the scoped counts instead,
  // picking a system/difficulty combination that happens to have zero due
  // or new cards would swap the ENTIRE overview (filters included) for that
  // dead-end screen, with no way back to change the selection. Starting a
  // session that matches nothing already has its own proper empty state
  // (the "Nothing matches this filter" screen further down, with a Back to
  // Overview button) — this one is reserved for "truly nothing, anywhere".
  const globalDueCount = useMemo(() => {
    const now = new Date();
    return Object.values(allEntries).flat()
      .filter(e => e.next_review && new Date(e.next_review) <= now).length;
  }, [allEntries]);

  const globalNewCount = useMemo(() =>
    Object.values(allEntries).flat().filter(e => !e.next_review).length,
  [allEntries]);

  const globalNextDue = useMemo(() => {
    const now = new Date();
    const upcoming = Object.values(allEntries).flat()
      .filter(e => e.next_review && new Date(e.next_review) > now)
      .map(e => new Date(e.next_review))
      .sort((a, b) => a - b);
    return upcoming[0] || null;
  }, [allEntries]);

  // Scoped to whichever system/difficulty is currently selected below, NOT
  // always every system — this is exactly the bug that made picking a
  // system here do nothing visible: dueCount/newCount used to read straight
  // from `allEntries` regardless of filterSystem, so the StatPills (and the
  // "Due (N)"/"New (N)" filter button labels, which read these same two
  // values) kept showing the all-systems totals no matter what you'd just
  // selected. Deriving everything from one `scopedEntries` memo means
  // picking a system or a difficulty can't leave any one of these three
  // numbers stale while the others update.
  const scopedEntries = useMemo(() => {
    let list = Object.values(allEntries).flat();
    if (filterSystem.length > 0) list = list.filter(e => filterSystem.includes(e.system));
    if (filterDifficulty !== 'All') list = list.filter(e => e.difficulty === filterDifficulty);
    return list;
  }, [allEntries, filterSystem, filterDifficulty]);

  const dueCount = useMemo(() => {
    const now = new Date();
    return scopedEntries.filter(e => e.next_review && new Date(e.next_review) <= now).length;
  }, [scopedEntries]);

  const newCount = useMemo(() =>
    scopedEntries.filter(e => !e.next_review).length,
  [scopedEntries]);

  // Per-system counts for the setup checklist: due (or new, in "New"
  // mode) under the chosen difficulty, most first, so the systems that need
  // attention lead and the list can stay short.
  const systemRows = useMemo(() => {
    const now = new Date();
    const counts = {};
    Object.values(allEntries).flat().forEach(e => {
      if (filterDifficulty !== 'All' && e.difficulty !== filterDifficulty) return;
      const isDueNow = e.next_review && new Date(e.next_review) <= now;
      const isNew = !e.next_review;
      const hit = filterMode === 'new' ? isNew : filterMode === 'due' ? isDueNow : (isDueNow || isNew);
      if (hit) counts[e.system] = (counts[e.system] || 0) + 1;
    });
    return (userSystems || [])
      .map((s, order) => ({ name: s.name, color: s.color || SYS_COLOR[s.name] || rt.accent, count: counts[s.name] || 0, order }))
      .sort((a, b) => (b.count - a.count) || (a.order - b.order));
  }, [allEntries, userSystems, filterMode, filterDifficulty, rt.accent]);
  const [systemsExpanded, setSystemsExpanded] = useState(false);
  // The card stack's tabs: the systems with the most waiting.
  const stackColors = useMemo(() => systemRows.filter(r => r.count > 0).slice(0, 5).map(r => r.color), [systemRows]);

  // Whether the main Start review button is on screen; when it scrolls out
  // of view on a phone, a compact copy stays at the bottom.
  const startBtnRef = useRef(null);
  const [startVisible, setStartVisible] = useState(true);
  useEffect(() => {
    const el = startBtnRef.current;
    if (sessionStarted || !el || typeof IntersectionObserver !== 'function') { setStartVisible(true); return undefined; }
    const io = new IntersectionObserver(([en]) => setStartVisible(en.isIntersecting), { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [sessionStarted, globalDueCount, globalNewCount]);

  const nextDue = useMemo(() => {
    const now = new Date();
    const upcoming = scopedEntries
      .filter(e => e.next_review && new Date(e.next_review) > now)
      .map(e => new Date(e.next_review))
      .sort((a, b) => a - b);
    return upcoming[0] || null;
  }, [scopedEntries]);

  // Instant ratings — tap advances to the next card in the same frame.
  // calcNext is already plain, synchronous JS (no network); the only
  // thing that used to make this choppy was awaiting the entries.update
  // before advancing. Now that write (plus the review_log row) goes
  // through the shared outbox instead: computed locally, applied to this
  // screen's own `queue`/onReviewed state immediately, durably queued,
  // and flushed in the background. See lib/ratingOutbox.js's own header
  // comment for the full design; nothing about calcNext's math changed.
  const rate = (rating) => {
    if (!card) return;
    const updates = calcNext(card, rating);
    const ratingId = newRatingId();

    const action = ratingAction(ratingId, rating, card, { ...card, ...updates });
    setQueue(q => q.map((c, i) => (i === idx ? { ...c, ...updates } : c)));
    onReviewed({ ...card, ...updates });
    setActions(a => ({ ...a, [card.id]: action }));

    if (userId) {
      enqueueRating(userId, {
        id: ratingId,
        kind: 'entry',
        itemId: card.id,
        rating,
        reviewedAt: updates.last_reviewed,
        newFields: {
          review_count: updates.review_count,
          last_reviewed: updates.last_reviewed,
          review_interval: updates.review_interval,
          ease_factor: updates.ease_factor,
          next_review: updates.next_review,
        },
        logFields: { system: card.system },
      });
    }

    const newSessionDone = sessionDone + 1;
    setSess(newSessionDone);
    const ratedNow = { ...actions, [card.id]: action };
    if (idx + 1 >= total) {
      if (!recall.finish(queue, ratedNow)) completeSession(newSessionDone);
    } else {
      setIdx(p => p + 1); setFlipped(false);
      recall.rate(newSessionDone, total - idx - 1, queue, ratedNow);
    }
  };

  // Every card seen and the last recall round over.
  const completeSession = (count) => {
    setDone(true);
    setTimerRunning(false);
    flushSessionLog(count);
    clearSession(userId, SESSION_SCOPE); // completed — nothing left worth resuming into
    flushNow(userId); // safety net: session just ended, don't wait for the next hide/app-start
  };

  const skip = () => {
    if (idx + 1 >= total) { if (!recall.finish(queue, actions)) completeSession(); }
    else { setIdx(p => p + 1); setFlipped(false); }
  };

  // Previous = go back one card AND undo the rating it got this session
  // (lib/entryRatingUndo.js): its scheduling goes back to what it was, the
  // review_log row is marked undone, and the reviewed count steps back, so
  // rating it again counts once. A card not rated this session (or already
  // undone) is plain navigation.
  const goPrev = () => {
    if (idx === 0) return;
    const targetIdx = idx - 1;
    const target = queue[targetIdx];
    const action = target ? actions[target.id] : null;
    if (action) {
      const restored = undoEntryRating(userId, target, action);
      setQueue(q => q.map((c, i) => (i === targetIdx ? restored : c)));
      onReviewed(restored);
      setActions(a => { const next = { ...a }; delete next[target.id]; return next; });
      setSess(n => Math.max(0, n - 1));
    } else if (target && recall.forget(target.id)) {
      // A missed recall question had already undone its rating.
      setSess(n => Math.max(0, n - 1));
    }
    setIdx(targetIdx);
    setFlipped(false);
  };

  const pauseSession = () => { setEnded(true); setTimerRunning(false); };

  // ── Shared local CSS — editorial-luxury interaction language ────────────
  // One rule set for both the setup screen (new composition) and the
  // active-card/paused/complete screens below (lighter-touch restyle of
  // the existing structure) so the whole component reads as one coherent
  // instrument. Motion is collapsed app-wide for prefers-reduced-motion by
  // public/index.html's own global rule — nothing extra needed here.
  const localCss = `
    .mb-rq-btn { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-btn:hover:not(:disabled) { filter: brightness(1.06); }
    .mb-rq-btn:active:not(:disabled) { transform: scale(0.97); }
    .mb-rq-row { transition: background ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-row:hover { background: ${rt.surfaceQuiet}; }
    .mb-rq-row:active { transform: scale(0.99); }
    .mb-rq-fade { animation: medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }

    /* ── Overview ─────────────────────────────────────────────────────
       Graphite surfaces, one blue accent, sentence-case labels. Panels
       share one radius (14) and padding (20/24); controls share 8. */
    .mb-rq-ov { max-width:1120px; margin:0 auto; display:flex; flex-direction:column; gap:${SPACE.lg}px; padding-bottom:${SPACE.xl4}px; }
    .mb-rq-panel { background:${rt.surface}; border:1px solid ${rt.border}; border-radius:28px; padding:${SPACE.xl}px ${SPACE.xl2}px; min-width:0; }
    .mb-rq-paneltitle { font-size:${FONT.size.md}; font-weight:${FONT.weight.semibold}; color:${rt.text}; margin-bottom:${SPACE.lg}px; }
    .mb-rq-eyebrow { font-size:${FONT.size.sm}; font-weight:${FONT.weight.medium}; color:${rt.text3}; margin-bottom:${SPACE.xs}px; }
    .mb-rq-bigfig { font-size:${fs(56)}; font-weight:${FONT.weight.semibold}; color:${rt.text}; line-height:1; letter-spacing:-0.02em; font-variant-numeric:tabular-nums; }
    .mb-rq-subfig { font-size:${FONT.size.lg}; color:${rt.text3}; font-variant-numeric:tabular-nums; }
    .mb-rq-todaytitle { font-size:${fs(28)}; font-weight:${FONT.weight.semibold}; color:${rt.text}; line-height:1.15; }
    .mb-rq-todaymeta { font-size:${FONT.size.sm}; color:${rt.text3}; margin-top:${SPACE.md}px; line-height:1.5; font-variant-numeric:tabular-nums; }
    .mb-rq-today { display:flex; align-items:center; gap:${SPACE.xl2}px; padding:${SPACE.xl2}px ${SPACE.xl3}px; }
    .mb-rq-today-main { flex:1; min-width:0; }
    .mb-rq-start { margin-top:${SPACE.xl}px; height:44px !important; padding:0 ${SPACE.xl2}px !important; }
    .mb-rq-resume { display:flex; align-items:center; gap:${SPACE.md}px; flex-wrap:wrap; padding:${SPACE.md}px ${SPACE.md}px ${SPACE.md}px ${SPACE.xl2}px;
      border-radius:999px; border-color:${rt.accentBorder}; background:${rt.accentBg}; }
    @media (max-width:560px) { .mb-rq-resume { border-radius:24px; padding:${SPACE.lg}px ${SPACE.xl}px; } }

    .mb-rq-primary { display:inline-flex; align-items:center; justify-content:center; gap:${SPACE.sm}px; height:40px; padding:0 ${SPACE.lg}px;
      background:${rt.accent}; color:#fff; border:none; border-radius:999px; font-family:${SANS}; font-size:${FONT.size.base};
      font-weight:${FONT.weight.semibold}; cursor:pointer; white-space:nowrap; }
    .mb-rq-ghost { height:40px; padding:0 ${SPACE.lg}px; background:transparent; color:${rt.text2}; border:1px solid ${rt.border};
      border-radius:999px; font-family:${SANS}; font-size:${FONT.size.base}; font-weight:${FONT.weight.medium}; cursor:pointer; }
    .mb-rq-ghost:hover { background:${rt.surfaceQuiet}; }
    .mb-rq-link { background:none; border:none; padding:${SPACE.xs}px 0; color:${rt.accentText}; font-family:${SANS};
      font-size:${FONT.size.sm}; font-weight:${FONT.weight.medium}; cursor:pointer; }
    .mb-rq-link:hover { text-decoration:underline; text-underline-offset:3px; }
    .mb-rq-primary:focus-visible, .mb-rq-ghost:focus-visible, .mb-rq-link:focus-visible, .mb-rq-seg button:focus-visible,
    .mb-rq-sysrow:focus-visible, .mb-rq-num:focus-visible { outline:2px solid ${rt.accent}; outline-offset:2px; }

    /* Two columns once there's room: setup beside syllabus progress. */
    .mb-rq-cols { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.lg}px; align-items:start; }
    @media (min-width:${BREAKPOINT.tablet}px) { .mb-rq-cols { grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); } }

    .mb-rq-setrow { display:grid; grid-template-columns:96px minmax(0,1fr); align-items:center; gap:${SPACE.md}px; padding:${SPACE.sm}px 0; }
    .mb-rq-setlabel { font-size:${FONT.size.sm}; font-weight:${FONT.weight.medium}; color:${rt.text2}; }
    @media (max-width:520px) { .mb-rq-setrow { grid-template-columns:minmax(0,1fr); gap:${SPACE.sm}px; } }

    /* Segmented control: one sunken track, the chosen option a raised step. */
    .mb-rq-seg { display:inline-flex; max-width:100%; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; background:${rt.surfaceSunken};
      border-radius:999px; padding:3px; gap:2px; }
    .mb-rq-seg::-webkit-scrollbar { display:none; }
    .mb-rq-seg button { flex-shrink:0; height:36px; padding:0 ${SPACE.lg}px; border:none; border-radius:999px; background:transparent;
      color:${rt.text3}; font-family:${SANS}; font-size:${FONT.size.sm}; font-weight:${FONT.weight.medium}; cursor:pointer;
      font-variant-numeric:tabular-nums; transition:background ${MOTION.fast} ${MOTION.ease}, color ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-seg button:hover:not([aria-pressed="true"]) { color:${rt.text}; }
    .mb-rq-seg button[aria-pressed="true"] { background:${rt.surfaceRaised}; color:${rt.text}; font-weight:${FONT.weight.semibold};
      box-shadow:0 1px 2px ${rt.shadow}, 0 0 0 1px ${rt.border}; }
    .mb-rq-segpill { background:${rt.surfaceRaised}; border-radius:999px; box-shadow:0 1px 2px ${rt.shadow}, 0 0 0 1px ${rt.border}; }
    .mb-rq-num { width:96px; height:42px; box-sizing:border-box; padding:0 ${SPACE.lg}px; border:1px solid ${rt.border}; border-radius:999px;
      background:transparent; color:${rt.text}; font-family:${SANS}; font-size:${FONT.size.sm}; outline:none; }

    /* Systems checklist: name, colour dot, how many are waiting. */
    .mb-rq-colhead { font-size:${FONT.size.xs}; color:${rt.text4}; width:32px; text-align:right; }
    .mb-rq-syslist { display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
    .mb-rq-sysrow { display:flex; align-items:center; gap:${SPACE.sm + 2}px; min-height:40px; padding:0 ${SPACE.md}px; border:none;
      border-radius:999px; background:transparent; cursor:pointer; font-family:${SANS}; text-align:left;
      transition:background ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-sysrow:hover { background:${rt.surfaceQuiet}; }
    .mb-rq-sysrow[aria-pressed="true"] { background:${rt.accentBg}; }
    .mb-rq-check { width:18px; height:18px; box-sizing:border-box; border-radius:50%; border:1.5px solid ${rt.borderRich}; flex-shrink:0;
      display:flex; align-items:center; justify-content:center; color:#fff; }
    .mb-rq-sysrow[aria-pressed="true"] .mb-rq-check { background:${rt.accent}; border-color:${rt.accent}; }
    .mb-rq-sysname { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:${FONT.size.base}; color:${rt.text2}; }
    .mb-rq-sysrow[aria-pressed="true"] .mb-rq-sysname { color:${rt.text}; font-weight:${FONT.weight.medium}; }
    .mb-rq-syscount { width:32px; text-align:right; font-size:${FONT.size.sm}; font-variant-numeric:tabular-nums; }

    /* The card stack. */
    .mb-rq-stack { position:relative; width:200px; height:136px; flex-shrink:0; margin-right:${SPACE.sm}px; }
    .mb-rq-stackcard { position:absolute; left:16px; bottom:8px; width:156px; height:100px; box-sizing:border-box; border:1px solid;
      border-radius:16px; box-shadow:0 1px 2px ${rt.shadow}, 0 6px 14px -8px ${rt.shadowRich};
      transform:translate(var(--dx), var(--dy)) rotate(var(--rot)); transform-origin:50% 100%;
      animation:mb-rq-stack-in 820ms cubic-bezier(0.34,1.4,0.64,1) backwards; }
    .mb-rq-stacktab { position:absolute; top:-6px; width:28px; height:8px; border-radius:6px 6px 0 0; }
    @keyframes mb-rq-stack-in { from { opacity:0; transform:translate(0, 28px) rotate(0deg) scale(0.92); } }
    @media (max-width:560px) {
      .mb-rq-today { padding:${SPACE.xl}px; gap:${SPACE.md}px; }
      .mb-rq-today { flex-direction:column; align-items:stretch; }
      .mb-rq-stack { order:-1; transform:scale(0.8); transform-origin:0 100%; height:112px; margin:-${SPACE.sm}px 0 -${SPACE.xs}px -${SPACE.sm}px; }
      .mb-rq-bigfig { font-size:${fs(44)}; }
      .mb-rq-start { width:100%; }
      .mb-rq-panel { padding:${SPACE.lg}px; }
    }

    /* Compact Start bar on phones once the main button is out of view. */
    .mb-rq-startbar { position:fixed; left:${SPACE.md}px; right:${SPACE.md}px; bottom:calc(${SPACE.md}px + env(safe-area-inset-bottom));
      z-index:${Z.fab}; display:flex; align-items:center; gap:${SPACE.md}px; padding:${SPACE.sm}px ${SPACE.sm}px ${SPACE.sm}px ${SPACE.lg}px;
      background:${rt.surfaceRaised}; border:1px solid ${rt.border}; border-radius:999px;
      box-shadow:0 8px 24px -12px ${rt.shadowRich}; animation:medbook-fade-in ${MOTION.normal} ${MOTION.ease}; }
    @media (min-width:${BREAKPOINT.tablet}px) { .mb-rq-startbar { display:none; } }

    /* Card column + supporting column — single column (card alone, or
       card then supporting info stacked) until there's real width to work
       with, matching every other responsive grid in this app (Dashboard). */
    .mb-rq-content { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.xl}px; align-items:start; }
    @media (min-width:${BREAKPOINT.tablet}px) {
      .mb-rq-content.has-side { grid-template-columns:minmax(0,1fr) var(--mb-side, 320px); gap:${SPACE.xl2+4}px; }
    }

    /* Scrollable study surface — the only part of the active-review screen
       that scrolls. A visible but unobtrusive scrollbar so it doesn't read
       as a cramped inner box. */
    .mb-rq-scroll { scrollbar-width:thin; scrollbar-color:${rt.borderRich} transparent; }
    .mb-rq-scroll::-webkit-scrollbar { width:8px; }
    .mb-rq-scroll::-webkit-scrollbar-thumb { background:${rt.borderRich}; border-radius:8px; }

    /* A revealed card with images gets a wider review area; how it's split
       between text, Key Points and images is planned from the images' real
       sizes (lib/reviewImageLayout.js), not a fixed ratio. */
    .mb-rq-img { width:100%; max-height:280px; }
    .mb-rq-wide { max-width:1680px !important; }
    /* Fullscreen strip on narrow screens: icon-only exit, no title, slightly
       smaller (still 36px) buttons; the timer steps aside on the smallest. */
    @media (max-width:600px) {
      .mb-rq-fs-title, .mb-rq-fs-exitlabel { display:none; }
      .mb-rq-fsexit { padding:0 !important; width:40px !important; }
    }
    @media (max-width:480px) {
      .mb-rq-fsroot { padding:0 12px !important; }
      .mb-rq-fsprog { left:-12px !important; right:-12px !important; }
      .mb-rq-fsbar, .mb-rq-fsctl { gap:6px !important; }
      .mb-rq-fsbtn { width:36px !important; height:36px !important; }
      .mb-rq-fsbar .mb-zoom-pct { display:none; }
      .mb-rq-fsbar .mb-zoom-btn { padding:0 8px !important; }
    }
    @media (max-width:360px) { .mb-rq-fs-timer { display:none; } }
    .mb-rq-gimg { transition:box-shadow ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-gimg:hover { box-shadow:0 10px 24px -12px ${rt.shadowRich} !important; }
    .mb-rq-img { transition:transform ${MOTION.fast} ${MOTION.ease}, box-shadow ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-img:hover { transform:translateY(-2px); }

    /* Anchored rating footer — a hairline on top so it reads as a bar
       sitting above the study area as the answer scrolls beneath it. */
    /* The app's content area has ~20px of bottom padding that a sticky
       element stops short of; the second shadow paints the page colour
       over that band so the answer doesn't show through under the bar. */
    .mb-rq-ratingbar { padding:${SPACE.md}px 2px ${SPACE.md}px; border-top:1px solid ${rt.border};
      box-shadow:0 -12px 24px -20px ${rt.shadowRich}, 0 24px 0 0 ${t.bg}; z-index:2; }

    /* The review card: an index card with its system's tab. */
    .mb-rq-card { position:relative; margin-top:6px; background:${rt.surfaceRaised};
      border:1px solid ${rt.border}; border-radius:32px; padding:${SPACE.xl3}px; box-sizing:border-box;
      box-shadow:0 1px 2px ${rt.shadow}, 0 16px 36px -24px ${rt.shadowRich}; }
    .mb-rq-cardtab { position:absolute; top:-6px; left:${SPACE.xl3 + 8}px; width:44px; height:7px; border-radius:8px 8px 0 0; }
    @media (max-width:560px) { .mb-rq-card { padding:${SPACE.xl2}px; border-radius:28px; } .mb-rq-cardtab { left:${SPACE.xl2 + 8}px; } }

    .mb-rq-kbd { display:inline-flex; align-items:center; justify-content:center; min-width:20px; height:20px; padding:0 6px;
      box-sizing:border-box; border:1px solid ${rt.border}; border-bottom-width:2px; border-radius:7px; background:${rt.surface};
      color:${rt.text3}; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:${FONT.size.micro}; font-weight:${FONT.weight.medium}; }
    .mb-rq-reveal { width:100%; height:52px; display:flex; align-items:center; justify-content:center; gap:${SPACE.sm}px;
      background:${rt.surfaceQuiet}; border:1px solid ${rt.border}; border-radius:999px; color:${rt.text2};
      font-family:${SANS}; font-size:${FONT.size.md}; font-weight:${FONT.weight.medium}; cursor:pointer;
      transition:background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}; }
    .mb-rq-reveal:hover { background:${rt.surfaceSunken}; border-color:${rt.accent}; }
    .mb-rq-skip { background:none; border:none; padding:${SPACE.sm}px ${SPACE.md}px; color:${rt.text3}; font-family:${SANS};
      font-size:${FONT.size.sm}; cursor:pointer; border-radius:999px; }
    .mb-rq-skip:hover { color:${rt.text}; background:${rt.surfaceQuiet}; }

    @media (pointer:coarse) { .mb-rq-reveal .mb-rq-kbd { display:none; } }
  `;

  // ── Overview / landing screen ────────────────────────────────────────
  if (!sessionStarted) {
    const nothingAtAll = globalDueCount === 0 && globalNewCount === 0;
    const sessionSummary = describeSession(filterMode, filterSystem.length, filterDifficulty);
    const willReviewCount = cardLimit !== 'all' ? Math.min(cardLimit, dueCount + newCount) : (dueCount + newCount);
    const hasResume = pendingResume && (pendingResume.sessionDone > 0 || pendingResume.idx > 0)
      && Array.isArray(pendingResume.entryIds) && pendingResume.entryIds.length > 0;
    const startLabel = `${dueCount > 0 ? 'Start review' : 'Review new cards'}${cardLimit !== 'all' ? ` · ${willReviewCount}` : ''}`;
    const sysRows = systemsExpanded
      ? systemRows
      : systemRows.filter((r, i) => i < SYSTEMS_COLLAPSED || filterSystem.includes(r.name));
    const countLabel = filterMode === 'new' ? 'New' : 'Due';
    const fmtDate = (d, withYear) => d.toLocaleDateString('en-GB', { day:'2-digit', month:'short', ...(withYear ? { year:'numeric' } : {}) });

    const segmented = (options, value, onChange, label) => (
      <div role="group" aria-label={label} className="mb-rq-seg mb-pill-track">
        <PillSlider className="mb-rq-segpill" />
        {options.map(o => (
          <button key={String(o.key)} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
    );
    const setupRow = (label, control) => (
      <div className="mb-rq-setrow">
        <div className="mb-rq-setlabel">{label}</div>
        <div style={{ minWidth:0 }}>{control}</div>
      </div>
    );

    return (
      <div className="mb-rq-ov mb-stagger" style={{ fontFamily:SANS }}>
        <style>{localCss}</style>

        {/* Pick up where you left off — same logic as before. */}
        {hasResume && (
          <div className="mb-rq-panel mb-rq-resume">
            <div style={{ flex:1, minWidth:180 }}>
              <div style={{ fontSize:FONT.size.base, fontWeight:FONT.weight.semibold, color:rt.text }}>
                Resume your last session
              </div>
              <div style={{ fontSize:FONT.size.sm, color:rt.text3, marginTop:2, fontVariantNumeric:'tabular-nums' }}>
                {pendingResume.sessionDone || 0} of {pendingResume.entryIds.length} cards reviewed
                {pendingResume.elapsedSec > 0 ? ` · ${formatElapsed(pendingResume.elapsedSec)}` : ''}
              </div>
            </div>
            <button className="mb-rq-btn mb-rq-primary" onClick={() => resumeSession(pendingResume)}>Resume</button>
            <button className="mb-rq-btn mb-rq-ghost" onClick={discardResume}>Discard</button>
          </div>
        )}

        {/* Today: what's waiting, as figures and as a small stack of index
            cards, and the one action — Start review. */}
        <div className="mb-rq-panel mb-rq-today">
          <div className="mb-rq-today-main">
            {nothingAtAll ? (
              <>
                <div className="mb-rq-eyebrow">All caught up</div>
                <div className="mb-rq-todaytitle">Nothing due right now</div>
                <div className="mb-rq-todaymeta">
                  {globalNextDue
                    ? <>Next review on <span style={{ color:rt.text }}>{fmtDate(globalNextDue, true)}</span></>
                    : 'Rate entries as you review them to start scheduling'}
                </div>
              </>
            ) : (
              <>
                <div className="mb-rq-eyebrow">Due now</div>
                <div style={{ display:'flex', alignItems:'baseline', gap:SPACE.lg, flexWrap:'wrap' }}>
                  <span className="mb-rq-bigfig" aria-label={formatDueCount(dueCount)}><CountUp value={dueCount} format={formatDueCount} duration={1200} delay={120} /></span>
                  <span className="mb-rq-subfig"><span style={{ color:rt.text }}>{newCount}</span> new</span>
                </div>
                <div className="mb-rq-todaymeta">
                  {dueCount === 0 && nextDue ? <>Next due {fmtDate(nextDue)} · </> : null}
                  {sessionSummary}{cardLimit !== 'all' && <> · up to {willReviewCount} cards</>}
                </div>
                <button ref={startBtnRef} className="mb-rq-btn mb-rq-primary mb-rq-start" onClick={() => startNewSession()}>
                  <IconPlay size={14} /> {startLabel}
                </button>
              </>
            )}
          </div>
          <CardStack rt={rt} count={nothingAtAll ? 0 : dueCount + newCount} colors={stackColors} isDark={isDark}
            top={systemRows[0]?.count ? systemRows[0] : null} countLabel={filterMode === 'new' ? 'new' : filterMode === 'due' ? 'due' : 'waiting'} />
        </div>

        <div className="mb-rq-cols mb-stagger" style={nothingAtAll ? { gridTemplateColumns:'minmax(0,1fr)' } : undefined}>
          {/* Session setup */}
          {!nothingAtAll && (
            <div className="mb-rq-panel">
              <div className="mb-rq-paneltitle">Session setup</div>
              {setupRow('Cards', segmented([
                { key:'all', label:'All' },
                { key:'due', label:`Due ${formatDueCount(dueCount)}` },
                { key:'new', label:`New ${newCount}` },
              ], filterMode, setFilterMode, 'Which cards'))}
              {setupRow('Difficulty', segmented(
                ['All', ...REVIEW_DIFFICULTIES].map(d => ({ key:d, label:d })),
                filterDifficulty, setFilterDifficulty, 'Difficulty'))}
              {setupRow('How many', (
                <div style={{ display:'flex', gap:SPACE.sm, alignItems:'center', flexWrap:'wrap' }}>
                  {segmented([{ key:'all', label:'All' }, ...CARD_COUNT_PRESETS.map(n => ({ key:n, label:String(n) }))],
                    CARD_COUNT_PRESETS.includes(cardLimit) || cardLimit === 'all' ? cardLimit : null, setCardLimit, 'How many cards')}
                  <input type="number" min="1" placeholder="Custom" aria-label="Custom number of cards" className="mb-rq-num"
                    value={typeof cardLimit === 'number' && !CARD_COUNT_PRESETS.includes(cardLimit) ? cardLimit : ''}
                    onChange={e => { const v = parseInt(e.target.value, 10); setCardLimit(v > 0 ? v : 'all'); }} />
                </div>
              ))}

              {userSystems?.length > 0 && (
                <div style={{ marginTop:SPACE.lg }}>
                  <div style={{ display:'flex', alignItems:'baseline', gap:SPACE.sm, marginBottom:SPACE.sm }}>
                    <div className="mb-rq-setlabel" style={{ flex:1 }}>
                      Systems <span style={{ color:rt.text4, fontWeight:FONT.weight.regular }}>
                        · {filterSystem.length ? `${filterSystem.length} selected` : 'all'}
                      </span>
                    </div>
                    {filterSystem.length > 0 && (
                      <button className="mb-rq-link" onClick={() => setFilterSystem([])}>Clear</button>
                    )}
                    <span className="mb-rq-colhead">{countLabel}</span>
                  </div>
                  <div className="mb-rq-syslist" role="group" aria-label="Systems">
                    {sysRows.map(r => {
                      const on = filterSystem.includes(r.name);
                      return (
                        <button key={r.name} type="button" className="mb-rq-sysrow" aria-pressed={on}
                          onClick={() => toggleRegisterSystem(r.name)}>
                          <span className="mb-rq-check" aria-hidden>{on && <IconCheck size={11} />}</span>
                          <span aria-hidden style={{ width:8, height:8, borderRadius:RADIUS.circle, background:r.color, flexShrink:0 }} />
                          <span className="mb-rq-sysname">{r.name}</span>
                          <span className="mb-rq-syscount" style={{ color: r.count ? rt.text2 : rt.text4 }}>{r.count}</span>
                        </button>
                      );
                    })}
                  </div>
                  {systemRows.length > SYSTEMS_COLLAPSED && (
                    <button className="mb-rq-link" style={{ marginTop:SPACE.sm }} onClick={() => setSystemsExpanded(v => !v)}>
                      {systemsExpanded ? 'Show fewer' : `Show all ${systemRows.length} systems`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Syllabus coverage — the same shared calculation Dashboard
              shows (lib/syllabusProgress.js). Clicking a row toggles that
              system in the session setup, as before. */}
          {overallProgress.total > 0 && (
            <div className="mb-rq-panel">
              <div className="mb-rq-paneltitle">Syllabus progress</div>
              <OverallSyllabusProgress colors={syllabusColors} compact isDark={isDark}
                total={overallProgress.total} reviewed={overallProgress.reviewed} unreviewed={overallProgress.unreviewed} />
              <div style={{ height:1, background:rt.border, margin:`${SPACE.lg}px 0 ${SPACE.sm}px` }} />
              <SystemProgressRegister colors={syllabusColors} register={syllabusRegister} isDark={isDark}
                onRowClick={toggleRegisterSystem} selectedNames={filterSystem}
                maxRows={5} expanded={syllabusExpanded} onToggleExpand={() => setSyllabusExpanded(e => !e)} />
            </div>
          )}
        </div>

        {/* Phones and narrow tablets: once Start review has scrolled out of
            view while setting up, a compact copy stays at the bottom. */}
        {!nothingAtAll && !startVisible && (
          <div className="mb-rq-startbar">
            <span style={{ flex:1, minWidth:0, fontSize:FONT.size.sm, color:rt.text3, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {sessionSummary}
            </span>
            <button className="mb-rq-btn mb-rq-primary" onClick={() => startNewSession()}>
              <IconPlay size={13} /> {startLabel}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Paused / complete screens ─────────────────────────────────────────
  // `|| total === 0` closes a pre-existing gap (found during this redesign's
  // own testing, not introduced by it — the original code had the identical
  // unguarded `card.system`/`card.title` access below): starting a session
  // whose filter combination matches zero cards left `ended`/`done` both
  // false, so it fell through past this branch into the active-card return
  // with `card` undefined and crashed, instead of reaching the "Nothing
  // matches this filter" screen that already exists for exactly this case
  // a few lines down. Purely a render guard — no filtering/scheduling logic
  // changed.
  if (ended || done || total === 0) {
    if (total === 0) {
      // A filtered session that matched nothing — different message from
      // "literally nothing due anywhere" on the overview screen.
      return (
        <div className="mb-rq-fade" style={{ maxWidth:480, margin:'0 auto', textAlign:'center', paddingTop:'14vh', fontFamily:SANS }}>
          <style>{localCss}</style>
          <div style={{ fontFamily:SANS, fontSize:FONT.size.xl, fontWeight:FONT.weight.semibold, color:rt.text, marginBottom:8 }}>
            Nothing matches this filter
          </div>
          <button className="mb-rq-btn mb-rq-ghost" onClick={backToOverview} style={{ marginTop:SPACE.md }}>
            Back to overview
          </button>
        </div>
      );
    }
    return (
      <div className="mb-rq-fade" style={{ maxWidth:480, margin:'0 auto', textAlign:'center', paddingTop:'12vh', fontFamily:SANS }}>
        <style>{localCss}</style>
        <div style={{ width:52, height:52, borderRadius:RADIUS.circle,
          background: done ? rt.successBg : rt.surfaceQuiet,
          border:`1px solid ${done ? rt.successBorder : rt.border}`,
          display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 18px' }}>
          {done ? <IconCheck size={22} style={{ color:rt.success }} /> : <IconPause size={20} style={{ color:rt.text3 }} />}
        </div>
        <div style={{ fontFamily:SANS, fontSize:FONT.size.xl2, fontWeight:FONT.weight.semibold, color:rt.text, marginBottom:8 }}>
          {done ? 'Session complete' : 'Paused'}
        </div>
        <div style={{ fontSize:FONT.size.base, color:rt.text3, marginBottom:6 }}>
          Reviewed <strong style={{ color:rt.text2 }}>{sessionDone}</strong> of <strong style={{ color:rt.text2 }}>{total}</strong> cards this session
          {elapsedSec > 0 && <> in <strong style={{ color:rt.text2 }}>{formatElapsed(elapsedSec)}</strong></>}
        </div>
        {!done && (
          <div style={{ fontSize:FONT.size.sm, color:rt.text3, marginBottom:SPACE.xl2 }}>
            {recall.round?.kind === 'final' ? 'Only the recall check is left. It’ll be here when you come back.'
              : <>{total - idx - 1} card{total-idx-1!==1?'s':''} remaining. They'll be here when you come back.</>}
          </div>
        )}
        {done && <div style={{ fontSize:FONT.size.sm, color:rt.text3, marginBottom:SPACE.xl2 }}>Every card in this session is done</div>}

        {done && <RecallMisses recall={recall} c={recallColors} />}

        <div style={{ display:'flex', gap:SPACE.sm, justifyContent:'center', flexWrap:'wrap', alignItems:'center' }}>
          {!done && (
            <button className="mb-rq-btn mb-rq-primary" onClick={() => { setFlipped(false); setEnded(false); setTimerRunning(true); }}>
              <IconPlay size={12} /> Resume
            </button>
          )}
          <button className={`mb-rq-btn ${done ? 'mb-rq-primary' : 'mb-rq-ghost'}`} onClick={()=>startNewSession()}>
            Start new session
          </button>
          <button className="mb-rq-btn mb-rq-link" onClick={backToOverview} style={{ padding:`0 ${SPACE.md}px`, height:40 }}>
            Back to overview
          </button>
        </div>
      </div>
    );
  }

  // ── Active card review ────────────────────────────────────────────────
  const color = SYS_COLOR[card?.system] || rt.accent;
  // Real, per-card interval previews — computed from the same calcNext()
  // that actually persists, so these can never fabricate a number the
  // rating buttons don't back up.
  const previews = card ? RATINGS.reduce((acc, r) => {
    acc[r.key] = formatDays(calcNext(card, r.key).review_interval);
    return acc;
  }, {}) : {};

  // A side column only appears once the answer is revealed AND there's
  // actually something to put in it (images or key points) — never an
  // empty panel reserving dead space.
  const showSide = flipped && (cardHasImages || cardHasKeyPoints);

  // Side by side, one column holds the images and the other a lone block that
  // spans both rows; the second row takes up any extra height.
  const besideKeyPoints = !!plan?.sideWidth && cardHasKeyPoints;
  const planGrid = !plan ? null
    : plan.mode === 'stacked'
      ? { display:'grid', gridTemplateColumns:'minmax(0,1fr)', rowGap:20, columnGap:0 }
      : plan.sideWidth
        ? { display:'grid', gridTemplateColumns:`minmax(0, ${plan.textWidth}px) var(--mb-side, ${plan.sideWidth}px)`,
            columnGap:G, rowGap:24, justifyContent:'center', alignItems:'start',
            ...(besideKeyPoints && plan.mode !== 'below' ? { gridTemplateRows:'auto 1fr' } : null) }
        : { display:'grid', gridTemplateColumns:'minmax(0,1fr)', rowGap:24, columnGap:0, alignItems:'start' };
  const planCardCol = !plan ? null
    : plan.mode === 'below' && !plan.sideWidth
      ? { minWidth:0, maxWidth:plan.textWidth, width:'100%', margin:'0 auto' }
      : { minWidth:0, ...(besideKeyPoints && plan.mode === 'side' ? { gridColumn:1, gridRow:'1 / span 2' } : null) };
  const keyPointsPlace = besideKeyPoints ? { gridColumn:2, gridRow: plan.mode === 'left' ? '1 / span 2' : 1 } : null;
  const galleryPlace = !plan ? null
    : plan.mode === 'left' ? { gridColumn:1, gridRow:2 }
      : plan.mode === 'side' ? { gridColumn:2, gridRow: besideKeyPoints ? 2 : 1 }
        : { gridColumn:'1 / -1' };
  const keyPointsEl = cardHasKeyPoints
    ? <ReviewKeyPoints sections={cardAiSections} keyPoints={cardKeyPoints} isStale={cardKeyPointsStale} />
    : null;
  const galleryEl = plan
    ? <ReviewImageGallery rt={rt} images={cardImages} rows={galleryRows} onImageClick={setLightboxIdx}
        centered={plan.mode === 'below' || plan.mode === 'stacked'} />
    : null;
  // Review controls — shared by the app's top bar (normal) and the slim
  // strip shown in fullscreen, where they're larger. Edit only appears once
  // the answer is revealed (nothing worth correcting before that).
  const reviewControls = (large) => {
    const size = large ? 40 : 28;
    const btn = (disabled) => ({
      background: large ? rt.surface : 'none', border: large ? `1px solid ${rt.border}` : 'none',
      color: disabled ? rt.text4 : (large ? rt.text2 : rt.text3), opacity: disabled ? .45 : 1,
      padding: 0, width: size, height: size, borderRadius: RADIUS.pill, // round, not square
      cursor: disabled ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    });
    const icon = large ? 18 : 13;
    const bc = large ? ' mb-rq-fsbtn' : '';
    return (
      <div className={large ? 'mb-rq-fsctl' : undefined} style={{ display:'flex', alignItems:'center', gap: large ? 10 : 6, marginLeft:'auto' }}>
        {flipped && !recall.round && (
          <button className={`mb-headerbtn${bc}`} onClick={openEditCard} title="Edit this entry" aria-label="Edit this entry" style={btn(false)}>
            <IconEdit size={icon} />
          </button>
        )}
        <button className={`mb-headerbtn${bc}`} onClick={goPrev} disabled={idx===0 || !!recall.round} title="Previous card" aria-label="Previous card" style={btn(idx===0 || !!recall.round)}>
          <IconChevronLeft size={large ? 20 : 14} />
        </button>
        <span style={{ fontSize: large ? FONT.size.md : FONT.size.sm, color: large ? rt.text2 : rt.text3,
          fontWeight: large ? FONT.weight.semibold : FONT.weight.medium, padding:'0 2px', whiteSpace:'nowrap' }}>{idx + 1} / {total}</span>
        {/* Count-up session timer — freezes while paused; tabular-nums keeps
            the cluster from jittering as seconds roll over. */}
        <span className={large ? 'mb-rq-fs-timer' : undefined} style={{ fontSize: large ? FONT.size.sm : FONT.size.xs, color:rt.text4, fontVariantNumeric:'tabular-nums', padding:'0 2px' }}
          title="Session time">
          {formatElapsed(elapsedSec)}
        </span>
        <button className={`mb-headerbtn${bc}`} onClick={pauseSession} title="Pause session" aria-label="Pause session" style={btn(false)}>
          <IconPause size={icon} />
        </button>
        {large ? (
          <button className="mb-headerbtn mb-rq-fsbtn mb-rq-fsexit" onClick={exitFullscreen} title="Exit fullscreen (Esc)" aria-label="Exit fullscreen"
            style={{ ...btn(false), width:'auto', padding:'0 14px', gap:8, fontSize:FONT.size.sm, fontWeight:FONT.weight.semibold, fontFamily:SANS }}>
            <IconMinimize size={18} /> <span className="mb-rq-fs-exitlabel">Exit fullscreen</span>
          </button>
        ) : (
          <button className="mb-headerbtn" onClick={enterFullscreen} title="Fullscreen" aria-label="Enter fullscreen" style={btn(false)}>
            <IconMaximize size={icon} />
          </button>
        )}
      </div>
    );
  };

  // The rating bar lines up with the study content above it.
  const ratingMaxWidth = plan ? (plan.mode === 'below' && !plan.sideWidth ? plan.galleryWidth : plan.totalWidth)
    : (showSide ? undefined : 760);

  return (
    <div className={`mb-rq-fade${showSide && cardHasImages && !fullscreen ? ' mb-rq-wide' : ''}${fullscreen ? ' mb-rq-fsroot' : ''}`}
      style={fullscreen
        ? { position:'fixed', inset:0, zIndex:Z.overlay, background:t.bg, fontFamily:SANS,
            display:'flex', flexDirection:'column', padding:'0 20px' }
        : { maxWidth:1040, margin:'0 auto', width:'100%', fontFamily:SANS, height:'100%', display:'flex', flexDirection:'column' }}>
      {/* Fullscreen: a slim strip with the review controls (larger, easy to
          hit) instead of the app's top bar; the progress fill runs along its
          bottom edge. */}
      {fullscreen && (
        <div className="mb-rq-fsbar" style={{ position:'relative', display:'flex', alignItems:'center', gap:12, height:60, flexShrink:0,
          borderBottom:`1px solid ${rt.border}` }}>
          <span className="mb-rq-fs-title" style={{ fontWeight:FONT.weight.bold, fontSize:FONT.size.md, color:rt.text, whiteSpace:'nowrap' }}>Review Queue</span>
          <ZoomControl />
          {reviewControls(true)}
          <div className="mb-rq-fsprog" style={{ position:'absolute', left:-20, right:-20, bottom:-1, height:3, background:rt.surfaceSunken }}>
            <div style={{ height:'100%', background:rt.accent, width:`${progress}%`, transition:`width ${MOTION.slow} ${MOTION.ease}` }} />
          </div>
        </div>
      )}
      <style>{localCss}</style>

      {lightboxIdx !== null && card?.images?.length > 0 && (
        <Lightbox images={card.images} start={lightboxIdx} onClose={()=>setLightboxIdx(null)} />
      )}
      {vlOpen && card && (
        <ReviewVisualLearningDrawer entryId={card.id} entryTitle={card.title} entryNotes={card.notes || ''} onClose={closeVl} />
      )}

      {/* Floating highlight bar — appears only once real text is selected
          inside the revealed answer; nothing on-screen hints at this until
          then, per "subtle, hidden feature." */}
      {flipped && !editingCard && selRect && (
        <HLPopover
          rect={selRect}
          onApply={applyCardHL}
          onRemove={removeCardHL}
          onCopy={copyCardSelection}
          hasHighlightInSelection={selHasHighlight}
          onToggleBold={() => toggleCardRich('bold')}
          onToggleUnderline={() => toggleCardRich('underline')}
          isBold={selIsBold}
          isUnderline={selIsUnderline}
          colors={hlPopoverColors}
        />
      )}

      {/* Quick-edit overlay — opened by the small Edit button portaled into
          the header bar below. Title/notes only (not the full DetailView
          editor), so a small correction can be made and saved without
          leaving this screen or disturbing idx/flipped/the session timer. */}
      {editingCard && card && (
        <div className="mb-scrim" style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:Z.lightbox,
          display:'flex', alignItems:'center', justifyContent:'center', padding:SPACE.lg,
          animation:`medbook-scrim-in ${MOTION.normal} ${MOTION.ease}` }}
          onClick={cancelEditCard}>
          <div className="mb-dialog" onClick={e=>e.stopPropagation()} style={{ background:rt.surface, border:`1px solid ${rt.borderRich}`,
            borderRadius:28, padding:SPACE.xl2, width:'100%', maxWidth:480, maxHeight:'85vh', overflowY:'auto',
            boxShadow:`0 24px 48px -20px ${rt.shadowRich}`, fontFamily:SANS, boxSizing:'border-box' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:SPACE.lg }}>
              <div style={{ fontSize:FONT.size.md, fontWeight:FONT.weight.semibold, color:rt.text }}>Quick edit</div>
              <button onClick={cancelEditCard} title="Close" aria-label="Close" style={{
                background:'none', border:'none', color:rt.text3, cursor:'pointer', padding:4,
                display:'flex', alignItems:'center', justifyContent:'center' }}><IconX size={16} /></button>
            </div>

            <label style={{ display:'block', fontSize:FONT.size.sm, color:rt.text2,
              fontWeight:FONT.weight.medium, marginBottom:6 }}>Title</label>
            <input value={editTitleField} onChange={e=>setEditTitleField(e.target.value)} style={{
              width:'100%', background:rt.surfaceSunken, border:`1px solid ${rt.border}`, borderRadius:RADIUS.pill,
              color:rt.text, padding:'10px 16px', fontSize:FONT.size.md, outline:'none', boxSizing:'border-box',
              fontFamily:SANS, marginBottom:SPACE.md }} />

            <label style={{ display:'block', fontSize:FONT.size.sm, color:rt.text2,
              fontWeight:FONT.weight.medium, marginBottom:6 }}>Notes</label>
            <textarea value={editNotesField} onChange={e=>setEditNotesField(e.target.value)} rows={8} style={{
              width:'100%', background:rt.surfaceSunken, border:`1px solid ${rt.border}`, borderRadius:20,
              color:rt.text, padding:'12px 16px', fontSize:FONT.size.md, outline:'none', boxSizing:'border-box',
              fontFamily:SANS, resize:'vertical', marginBottom:SPACE.md }} />

            {editErr && <div style={{ color:rt.due, fontSize:FONT.size.sm, marginBottom:SPACE.md }}>{editErr}</div>}

            <div style={{ display:'flex', justifyContent:'flex-end', gap:8 }}>
              <button onClick={cancelEditCard} disabled={savingEdit} style={{
                background:'none', border:`1px solid ${rt.border}`, color:rt.text2, borderRadius:RADIUS.pill,
                padding:'9px 18px', fontSize:FONT.size.sm, fontWeight:FONT.weight.medium, cursor:'pointer', fontFamily:SANS }}>
                Cancel
              </button>
              <button onClick={saveEditCard} disabled={savingEdit} style={{
                background:rt.accent, border:'none', color:'#fff', borderRadius:RADIUS.pill,
                padding:'9px 18px', fontSize:FONT.size.sm, fontWeight:FONT.weight.semibold, cursor:'pointer', fontFamily:SANS,
                opacity:savingEdit?.7:1 }}>
                {savingEdit ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prev/counter/pause — portaled into App.js's persistent header bar
          (see the headerSlot effect above) instead of a row drawn here, so
          this component contributes NOTHING to the top of the screen and
          the card gets the full height below the app's own header. */}
      {headerSlot && !fullscreen && createPortal(reviewControls(false), headerSlot)}

      {/* Progress fill — portaled into App.js's header-bottom-border slot
          (see the progressSlot effect above), so the header's own bottom
          edge doubles as this session's progress bar instead of a static
          line drawn a second time inside this screen. */}
      {progressSlot && createPortal(
        <div style={{ position:'absolute', inset:0, background:rt.surfaceSunken }}>
          <div style={{ height:'100%', background:rt.accent,
            width:`${progress}%`, transition:`width ${MOTION.slow} ${MOTION.ease}` }} />
        </div>,
        progressSlot
      )}

      {/* Scrollable study surface — the ONLY part of this screen that
          scrolls. minHeight:0 is load-bearing on a flex child sized by
          flex:1 — without it this would grow to fit its content instead of
          scrolling internally. The rating bar lives INSIDE this container
          as a sticky footer (see below) rather than a flex sibling pinned
          to the viewport's bottom edge unconditionally — pinning it
          unconditionally left a large dead gap under a short card; sticky
          only pulls it down to the bottom edge once there's enough content
          to scroll, and otherwise it just follows the card normally. */}
      {/* In fullscreen this area is the scroller; otherwise the app's own
          content area scrolls, and the rating bar below sticks to ITS
          bottom edge (an inner scroller that never actually scrolled kept
          the bar off screen under tall content on tablets and laptops). */}
      {recall.round ? (
        <div className="mb-rq-scroll" style={fullscreen ? { flex:1, minHeight:0, overflowY:'auto' } : { flex:1 }}>
          <RecallRound recall={recall} c={recallColors} />
        </div>
      ) : <div className="mb-rq-scroll" style={fullscreen ? { flex:1, minHeight:0, overflowY:'auto' } : { flex:1 }}>
        {/* Card column + supporting info column — the column only appears
            once there's something real to put in it (images and/or AI key
            points, revealed state only); otherwise the card column alone
            takes a comfortably wide, centred measure instead of stretching
            edge to edge with nothing beside it. */}
        <div ref={setContentEl} className={`mb-rq-content${showSide && !plan ? ' has-side' : ''}`}
          style={{ paddingTop:SPACE.lg, paddingBottom:SPACE.md, ...(planGrid || {}) }}>
          <div ref={setCardColEl} className="mb-rq-card-col" style={plan ? planCardCol : (showSide ? undefined : { maxWidth:760, margin:'0 auto', width:'100%' })}>

            {/* Card — an index card: a quiet raised surface with the
                system's colour as a tab on its top edge (the same tab as the
                overview's card stack), no colour wash or glow. */}
            <div key={idx} className="mb-slide-next mb-rq-card">
              <span className="mb-rq-cardtab" aria-hidden style={{ background:color }} />

              <div style={{ display:'flex', gap:SPACE.sm, marginBottom:SPACE.md, flexWrap:'wrap', alignItems:'center',
                fontSize:FONT.size.sm, color:rt.text3 }}>
                <span style={{ fontWeight:FONT.weight.medium, color:rt.text2 }}>{card.system}</span>
                {card.review_count > 0 && <span>· Reviewed {card.review_count}×</span>}
              </div>

              {/* Title — always visible. */}
              <div style={{ fontFamily:SANS, fontSize:FONT.size.xl2, fontWeight:FONT.weight.semibold,
                color:rt.text, lineHeight:1.3, marginBottom:SPACE.xl, textWrap:'balance', overflowWrap:'anywhere' }}>
                {card.title}
              </div>

              {/* Answer */}
              {!flipped ? (
                <button className="mb-rq-btn mb-rq-reveal" onClick={()=>setFlipped(true)}>
                  Show answer <kbd className="mb-rq-kbd">Space</kbd>
                </button>
              ) : (
                <div className="mb-reveal">
                  <div className="mb-grow-x" style={{ height:1, background:rt.border, marginBottom:SPACE.lg, '--d':'0ms' }} />
                  {card.notes && <ReviewCardDiagram key={card.id} entryId={card.id} />}
                  {card.notes ? (
                    // No maxHeight/scroll clamp here — this card sits inside
                    // the shared study-surface scroll area above, so a long
                    // answer gets real room instead of a small inner
                    // scrollbox. maxWidth keeps the LINE LENGTH readable
                    // even though the card column itself can be wide.
                    <div ref={notesRef} className={STUDY_SCOPE_CLASS} data-selectable="true"
                      onContextMenu={suppressContextMenu}
                      style={{ fontSize:FONT.size.lg, color:rt.text2, lineHeight:1.75,
                      whiteSpace:'pre-wrap', marginBottom:SPACE.lg, maxWidth:700 }}>
                      <RenderedNotes text={card.notes} highlights={card.highlights} isDark={isDark} />
                    </div>
                  ) : (
                    <div style={{ fontSize:FONT.size.sm, color:rt.text4, marginBottom:SPACE.lg }}>No notes for this entry.</div>
                  )}
                  {card.notes && (
                    <ReviewVisualLearningButton entryId={card.id} onOpen={openVl}
                      colors={{ text: rt.text2, muted: rt.text4, border: rt.border, bg: rt.surfaceSunken }} />
                  )}
                  {/* Images move to the supporting column once there's room
                      for one (see below); on narrow screens where that
                      column stacks underneath instead, they still end up
                      directly below the answer. */}
                </div>
              )}
            </div>
          </div>

          {/* Supporting column — real images at a size worth looking at
              (replacing the old cramped horizontal-scroll thumbnail strip),
              then the entry's existing AI key points, if any. Reuses the
              recovered space beside the card rather than leaving it empty. */}
          {showSide && !plan && (
            <SideColumn key={idx} rt={rt} images={card.images} aiSections={cardAiSections}
              keyPoints={cardKeyPoints} keyPointsStale={cardKeyPointsStale}
              hasKeyPoints={cardHasKeyPoints} onImageClick={setLightboxIdx} />
          )}

          {/* Image-aware layout. 'side': Key Points above the images in the
              right column. 'left': images under a card that's shorter than
              its Key Points. 'below': images full width under both.
              'stacked': one column, in this order. */}
          {plan && keyPointsEl && (
            <div key={`kp-${idx}`} ref={setKeyPointsColEl} className="mb-rise" style={{ minWidth:0, '--d':'120ms', ...keyPointsPlace }}>{keyPointsEl}</div>
          )}
          {plan && (
            <div key={`img-${idx}`} className="mb-rise" style={{ minWidth:0, '--d':'160ms', ...galleryPlace }}>{galleryEl}</div>
          )}
        </div>

        {/* Rating bar — sticky to the BOTTOM OF THIS SCROLL CONTAINER, not
            the viewport: with a short card it simply sits right after the
            content (no dead gap stretching it down to the screen's edge);
            with a long revealed answer it clings to the bottom of the
            visible area as you scroll, so it's always reachable without
            hunting for it. A top divider + upward shadow reads as an
            anchored action bar rather than content that happens to trail
            the card. */}
        {/* background:t.bg (not rt.page) — rt.page is this screen's own
            bespoke card-gradient token and was never actually the real
            backdrop behind this sticky footer (nothing else in this file
            uses it as a page background); it just sat here as a leftover,
            reading as a visibly mismatched tan/dark box floating on the
            app's real page color. t.bg is that real color — the same one
            already showing everywhere else around the card — so this
            footer now blends into the page instead of standing apart from
            it, while staying opaque enough to still mask the card's own
            content scrolling underneath it. */}
        {flipped ? (
          <div className="mb-rq-fade mb-rq-ratingbar" style={{ position:'sticky', bottom:0, background:t.bg,
            paddingBottom: fullscreen && fsNoticeLift ? FS_NOTICE_LIFT_PX : (fullscreen ? SPACE.md : SPACE.xs),
            transition:`padding-bottom ${MOTION.slow} ${MOTION.ease}` }}>
            <div style={{ maxWidth:ratingMaxWidth, margin:'0 auto' }}>
            <div style={{ fontSize:FONT.size.sm, color:rt.text3, textAlign:'center', marginBottom:SPACE.sm }}>
              How well did you know this?
            </div>
            {/* The shared rating strip (components/RatingStrip.js), the
                same one the flashcard study session and system review use. */}
            <RatingStrip onRate={rate} intervals={previews} showHints />
            </div>
          </div>
        ) : (
          <div style={{ textAlign:'center', padding:'14px 0 2px' }}>
            <button className="mb-rq-btn mb-rq-skip" onClick={skip}>
              Skip this card
            </button>
          </div>
        )}
      </div>}
    </div>
  );
}
