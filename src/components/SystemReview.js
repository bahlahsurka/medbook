import { useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { useLightboxKeys } from '../lib/useLightboxKeys';
import { supabase } from '../lib/supabase';
import { DIFF_COLOR } from '../lib/constants';
import { useTheme, SPACE, RADIUS, FONT, MOTION, elevation, BREAKPOINT, fs } from '../lib/theme';
import { useColumnBalance } from '../lib/columnBalance';
import { useReviewKeyboard } from '../lib/useReviewKeyboard';
import { buildCycledQueue, buildCycledQueueWithScheduled } from '../lib/reviewQueue';
import { normalizeSections } from '../services/ai';
import { loadSession, saveSession, clearSession, discardSession, newSessionId } from '../lib/reviewSessionStore';
import { onPlaceTaken } from '../lib/reviewPlaces';
import { useRecall } from '../lib/recall/useRecall';
import { resumeNotes } from '../lib/recall/session';
import { RecallRound, RecallMisses } from './RecallRound';
import { enqueueRating, newRatingId, flushNow } from '../lib/ratingOutbox';
import { ratingAction, undoEntryRating } from '../lib/entryRatingUndo';
import ReviewKeyPoints, { hasKeyPoints } from './ReviewKeyPoints';
import { ReviewVisualLearningButton, ReviewVisualLearningDrawer, ReviewCardDiagram } from './ReviewVisualLearning';
import VisualizationService from '../services/visualization';
import { getSavedKeyPoints, isKeyPointsStale } from '../lib/keyPoints';
import { useContentHash } from '../lib/contentHash';
import { IconX, IconChevronLeft } from '../lib/icons';
import RichRuns from '../lib/RichRuns';
import { rawOffsetAt } from './DetailView';
import { clearRange } from '../lib/useHighlight';
import { adjustHighlights, matchHighlightShortcutEditing, matchRichShortcut,
  toggleRichMarker, isRangeFullyMarked } from '../lib/highlights';
import { trackTextSelection } from '../lib/selectionTracking';
import { STUDY_SCOPE_CLASS, suppressContextMenu } from '../lib/studyInteraction';
import HLPopover from './HLPopover';
import RatingStrip from './RatingStrip';
import ZoomableImage from './ZoomableImage';
import { useBackClose } from '../lib/backStack';
import { imageSrc } from '../lib/imageUrl';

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

// Arrow-navigable lightbox — matches the one in DetailView.js. Zoom is the
// viewer's own (ZoomableImage: pinch, double-tap, drag, wheel, − / +), not
// the page's. Swipe-to-navigate is deliberately NOT wired up here (unlike
// DetailView.js's): in review mode people routinely zoom into an image and
// pan around it. Prev/Next stay available via the on-screen buttons.
function Lightbox({ images, start, onClose }) {
  const [idx, setIdx] = useState(start);
  const prev = () => setIdx(i => (i - 1 + images.length) % images.length);
  const next = () => setIdx(i => (i + 1) % images.length);

  // ← → change image, Esc closes (the screen's own keyboard is off while it's open).
  useLightboxKeys(images.length, setIdx, onClose);

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.92)', zIndex:400,
      display:'flex', alignItems:'center', justifyContent:'center' }}>
      <ZoomableImage key={idx} src={images[idx]} maxWidth="90vw" maxHeight="88vh" radius={8} onBackdropTap={onClose} />
      <button onClick={onClose} aria-label="Close" style={{ position:'absolute', top:16, right:20,
        background:'rgba(255,255,255,.15)', border:'none', color:'#fff', fontSize:fs(20),
        cursor:'pointer', width:40, height:40, borderRadius:'50%',
        display:'flex', alignItems:'center', justifyContent:'center' }}>✕</button>
      {images.length > 1 && <>
        <div style={{ position:'absolute', top:20, left:'50%', transform:'translateX(-50%)',
          color:'#fff', fontSize:fs(13), background:'rgba(0,0,0,.5)', padding:'4px 14px', borderRadius:20 }}>
          {idx + 1}/{images.length}
        </div>
        <button onClick={prev} style={{ position:'absolute', left:12, background:'rgba(255,255,255,.15)',
          border:'none', color:'#fff', fontSize:fs(28), cursor:'pointer', width:44, height:44,
          borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' }}>‹</button>
        <button onClick={next} style={{ position:'absolute', right:12, background:'rgba(255,255,255,.15)',
          border:'none', color:'#fff', fontSize:fs(28), cursor:'pointer', width:44, height:44,
          borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' }}>›</button>
      </>}
    </div>
  );
}

// Same four ratings ReviewQueue.js uses. They render through the shared
// RatingStrip; the interval under each one is a REAL per-card preview
// (formatDays(calcNext(...))), not a generic "~1 week".
const RATINGS = [
  { key:'again', label:'Again', tone:'danger' },
  { key:'hard',  label:'Hard',  tone:'warn'   },
  { key:'good',  label:'Good',  tone:'accent' },
  { key:'easy',  label:'Easy',  tone:'ok'     },
];

// Presentation-only — reads calcNext's OWN output, same as ReviewQueue.js's
// identical helper, so the label can never drift from what actually saves.
function formatDays(d) {
  if (d < 1) return `${Math.round(d * 24)}h`;
  if (d < 30) return `${d}d`;
  if (d < 365) return `${(d / 30).toFixed(1)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

function calcNext(entry, rating) {
  let interval = entry.review_interval || 1;
  let ef = entry.ease_factor || 2.5;
  if      (rating==='again') { interval=1; }
  else if (rating==='hard')  { interval=Math.max(1,Math.round(interval*1.2)); ef=Math.max(1.3,ef-0.15); }
  else if (rating==='good')  { interval=Math.max(1,Math.round(interval*ef)); }
  else if (rating==='easy')  { interval=Math.max(1,Math.round(interval*ef*1.3)); ef=Math.min(4,ef+0.1); }
  const next = new Date();
  next.setDate(next.getDate() + interval);
  return {
    review_interval: interval,
    ease_factor: parseFloat(ef.toFixed(2)),
    next_review: next.toISOString(),
    review_count: (entry.review_count||0)+1,
    last_reviewed: new Date().toISOString()
  };
}

export default function SystemReview({ system, entries, color, onReviewed, onClose, userId }) {
  const { t, isDark } = useTheme();

  // Latest entries available WITHOUT rebuilding the queue on every rating.
  // Rebuilding mid-session made the list shift under the index and SKIP cards.
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  // Resumable sessions — see reviewSessionStore.js's own header comment.
  // One independent saved session per system (this modal can be opened for
  // any system at any time), keyed off the `system` prop, which is stable
  // for this component's whole mount.
  const sessionScope = `system:${system}`;
  // Read once, at mount, via a lazy useState initializer — this component
  // fully unmounts when the modal closes (unlike Review Queue's own
  // overview screen, which stays mounted), so a fresh mount is always
  // exactly "just opened this system's review", making a one-time read
  // correct here (no later re-entry into the same mount to keep in sync
  // with, unlike Review Queue's `pendingResume`).
  const [pendingResume, setPendingResume] = useState(() => loadSession(userId, sessionScope));
  // No prompt unless there's actual progress worth asking about — a saved
  // session that never got past card 1 is just silently reused/extended.
  const [resumeChoice, setResumeChoice] = useState(() => (
    pendingResume && (pendingResume.reviewed > 0 || pendingResume.idx > 0)
      && Array.isArray(pendingResume.entryIds) && pendingResume.entryIds.length
      ? null
      : 'new'
  ));
  const sessionIdRef = useRef(null);
  const createdAtRef = useRef(null);

  // Queue is snapshotted at session start — stable while you work through
  // it. Starts `null` ("not yet decided") until resumeChoice resolves, via
  // the effect below — unlike the old unconditional lazy-init, which never
  // left room for a resume path to supply it instead.
  const [queue, setQueue] = useState(null);
  const [idx, setIdx]       = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone]     = useState(false);
  const [ended, setEnded]   = useState(false);
  const [reviewed, setReviewed] = useState(0);
  // This session's ratings, by entry id — what Previous undoes.
  const [actions, setActions] = useState({});
  const [lightboxIdx, setLightboxIdx] = useState(null); // index into card.images, or null
  useBackClose(lightboxIdx !== null, () => setLightboxIdx(null)); // Back closes the lightbox

  // The recall quiz, the same one Review Queue uses.
  const recall = useRecall({
    userId, active: !!queue?.length && !done, sessionId: () => sessionIdRef.current, queue, idx, actions,
    entries: () => entriesRef.current,
    patchEntry: (id, fields) => {
      const e = queue?.find(x => x.id === id) || entriesRef.current.find(x => x.id === id);
      setQueue(q => q && q.map(c => (c.id === id ? { ...c, ...fields } : c)));
      if (e) onReviewed({ ...e, ...fields });
    },
    setAction: (id, action) => setActions(a => { const next = { ...a }; if (action) next[id] = action; else delete next[id]; return next; }),
    onRoundEnd: (kind) => { if (kind === 'final') completeSession(); },
  });
  const recallRef = useRef(recall);
  recallRef.current = recall;
  const recallColors = useMemo(() => ({
    text: t.text, text2: t.text2, text3: t.text3, border: t.border, borderStrong: t.borderStrong,
    card: isDark ? t.surface2 : '#fff', quiet: isDark ? t.surface : t.surface2, sunken: t.surface3, accent: t.accent, accentFill: t.accent,
    good: isDark ? t.ok : '#15803d', warn: isDark ? t.warn : '#b45309', bad: isDark ? t.danger : '#c2410c', mark: isDark ? 'rgba(234,179,8,.28)' : '#fef08a',
  }), [t, isDark]);

  // Explicit rebuild — from the latest data — so a new session reflects what you
  // just rated instead of replaying it. Always obsoletes any saved session.
  const startNewSession = useCallback((includeScheduled = false) => {
    discardSession(userId, sessionScope);
    sessionIdRef.current = newSessionId();
    createdAtRef.current = new Date().toISOString();
    const built = includeScheduled
      ? buildCycledQueueWithScheduled(entriesRef.current)
      : buildCycledQueue(entriesRef.current);
    setQueue(built);
    setIdx(0); setFlipped(false); setDone(false); setEnded(false); setReviewed(0); setActions({});
    if (built.length) recallRef.current.start({ queue: built }); // opens with any notes an earlier session left unquizzed
  }, [userId, sessionScope]);

  // Resolve resumeChoice into an actual queue — resume re-maps the saved,
  // frozen entry-id order onto the CURRENT entries (never a second fetch,
  // see reviewSessionStore.js's own header comment), dropping any id
  // that's since been deleted. Guards against the same race
  // studySessionStore's imported-deck resume does: if the app was
  // interrupted while a rating's Supabase write was in flight, the write
  // can still have reached the server even though `idx` never advanced
  // locally — detected by comparing the resumed card's own `last_reviewed`
  // against this session's last confirmed activity, stepping one card
  // forward instead of replaying an already-saved rating.
  useEffect(() => {
    if (resumeChoice === null) return; // waiting on the user's resume/start-new choice
    if (resumeChoice !== 'resume' || !pendingResume) { startNewSession(false); return; }
    const ordered = resumeNotes(pendingResume, entriesRef.current);
    if (ordered.length === 0) {
      startNewSession(false);
      return;
    }
    let restoredIdx = Math.min(pendingResume.idx || 0, ordered.length - 1);
    const atSavedIdx = ordered[restoredIdx];
    if (atSavedIdx?.last_reviewed && pendingResume.lastActiveAt
        && new Date(atSavedIdx.last_reviewed) > new Date(pendingResume.lastActiveAt)) {
      restoredIdx = Math.min(restoredIdx + 1, ordered.length - 1);
    }
    sessionIdRef.current = pendingResume.sessionId || newSessionId();
    createdAtRef.current = pendingResume.createdAt || pendingResume.lastActiveAt || new Date().toISOString();
    setQueue(ordered);
    setIdx(restoredIdx); setFlipped(false); setDone(false); setEnded(false);
    recallRef.current.start({ saved: pendingResume.recall || {} });
    setReviewed(pendingResume.reviewed || 0);
    setActions(pendingResume.actions && typeof pendingResume.actions === 'object' ? pendingResume.actions : {});
    // `pendingResume`/`startNewSession` are intentionally not listed as
    // dependencies — `pendingResume` is a mount-stable lazy-init value (see
    // above), same reasoning StudySession.js's own equivalent effect uses.
  }, [resumeChoice, pendingResume]);

  // This session moved on (or ended) on another device of the account.
  const doneRef = useRef(done);
  doneRef.current = done;
  useEffect(() => onPlaceTaken(scope => {
    if (scope !== sessionScope || doneRef.current) return;
    const saved = loadSession(userId, sessionScope);
    setPendingResume(saved);
    setResumeChoice(c => (saved ? (c === null ? null : 'resume') : 'new'));
  }), [userId, sessionScope]);

  // Persist proactively on every meaningful change, same reasoning as
  // Review Queue's own identical effect (see its own comment) — mobile
  // browsers don't reliably fire a single "leaving" event, so this can't
  // be the only mechanism.
  const sessionSnapshotRef = useRef(null);
  useEffect(() => {
    if (!queue || !queue.length || done || !sessionIdRef.current) {
      sessionSnapshotRef.current = null;
      return;
    }
    const snapshot = {
      sessionId: sessionIdRef.current,
      entryIds: queue.map(e => e.id),
      idx, reviewed, actions, recall: recall.state,
      status: 'active',
      createdAt: createdAtRef.current || new Date().toISOString(),
    };
    sessionSnapshotRef.current = snapshot;
    saveSession(userId, sessionScope, snapshot);
  }, [userId, sessionScope, queue, idx, reviewed, actions, recall.state, done]);

  // Belt-and-suspenders flush for exactly the mobile lifecycle events this
  // exists for — see Review Queue's identical effect for the full reasoning.
  useEffect(() => {
    const flush = () => { if (sessionSnapshotRef.current) saveSession(userId, sessionScope, sessionSnapshotRef.current); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [userId, sessionScope]);

  // Live counts from current data (not the frozen queue).
  const upcoming = useMemo(() => {
    const now = new Date();
    return entries.filter(e => e.next_review && new Date(e.next_review) > now);
  }, [entries]);
  const nextDue = useMemo(() => {
    if (upcoming.length === 0) return null;
    return upcoming
      .map(e => new Date(e.next_review))
      .sort((a,b) => a - b)[0];
  }, [upcoming]);

  const card  = queue ? queue[idx] : undefined;
  const total = queue ? queue.length : 0;

  // Before a note that's due after a day or more: sometimes a question first.
  useLayoutEffect(() => {
    if (queue && !done && !ended && !recall.round) recall.cold(card);
  }, [!queue, done, ended, !recall.round, card?.id]);

  // The existing AI Analysis output for this card, if any — never generated
  // here, only read back (same normalizeSections ReviewQueue.js/DetailView.js
  // use), so an old/partial row can't crash this.
  const cardAiSections = useMemo(() => normalizeSections(card?.ai_sections), [card]);
  const cardKeyPoints = useMemo(() => getSavedKeyPoints(card?.ai_sections), [card]);
  const cardNotesHash = useContentHash(card?.notes || '');
  const cardKeyPointsStale = isKeyPointsStale(cardKeyPoints, card?.notes, cardNotesHash);
  const cardHasKeyPoints = hasKeyPoints(cardAiSections, cardKeyPoints);

  // Visual Learning drawer — overlays this still-mounted session; closed
  // automatically whenever the card changes.
  const [vlOpen, setVlOpen] = useState(false);
  useBackClose(vlOpen, () => setVlOpen(false)); // Back closes the Visual Learning drawer
  const openVl = useCallback(() => setVlOpen(true), []);
  const closeVl = useCallback(() => setVlOpen(false), []);
  useEffect(() => { setVlOpen(false); }, [card?.id]);
  // Saved-diagram counts for the Visual Learning button, ~100 cards at a
  // time in one lightweight read (no-op once known).
  useEffect(() => {
    if (!queue?.length || !VisualizationService.isConfigured()) return;
    VisualizationService.prefetchSavedTypes(queue.slice(idx, idx + 100).map(e => e.id));
  }, [queue, idx]);
  const cardHasImages = card?.images?.length > 0;

  // Key Points longer than the card get a wider column until both end level.
  const [contentEl, setContentEl] = useState(null);
  const balances = flipped && cardHasKeyPoints && !cardHasImages;
  useColumnBalance(() => {
    if (!balances || !contentEl || contentEl.children.length < 2) return null;
    const [card_, side] = contentEl.children;
    return { root: contentEl, left: [card_], right: [side], leftBox: card_.firstElementChild, rightBox: side.lastElementChild };
  }, `${card?.id}|${balances}|${!!contentEl}`);

  // Keyboard: Space=reveal, Enter=Easy, g=Good, h=Hard, a=Again.
  useReviewKeyboard(!done && !ended && !recall.round && !!card && lightboxIdx===null && !vlOpen, {
    flipped, onFlip: () => setFlipped(true),
    onAgain: () => rate('again'), onHard: () => rate('hard'),
    onGood: () => rate('good'),   onEasy: () => rate('easy'),
    onPrev: () => goPrev(),
  });
  const progress = total > 0 ? Math.round((reviewed/total)*100) : 0;
  const dc = DIFF_COLOR[card?.difficulty] || '#6b7280';

  // Instant ratings — same shared outbox ReviewQueue.js's rate() now uses
  // (lib/ratingOutbox.js), same reason: calcNext is already plain,
  // synchronous JS, and the entries.update() this used to await was the
  // only thing making this choppy. Math unchanged.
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

    setReviewed(p => p+1);
    const ratedNow = { ...actions, [card.id]: action };
    if (idx+1 >= total) { if (!recall.finish(queue, ratedNow)) completeSession(); }
    else { setIdx(p=>p+1); setFlipped(false); recall.rate(reviewed + 1, total - idx - 1, queue, ratedNow); }
  };

  // Every card seen and the last recall round over.
  const completeSession = () => { setDone(true); clearSession(userId, sessionScope); flushNow(userId); };

  const skip = () => {
    if (idx+1 >= total) { if (!recall.finish(queue, actions)) completeSession(); }
    else { setIdx(p=>p+1); setFlipped(false); }
  };

  // Previous = go back one card AND undo the rating it got this session
  // (lib/entryRatingUndo.js), same as Review Queue.
  const goPrev = () => {
    if (idx === 0 || !queue) return;
    const targetIdx = idx - 1;
    const target = queue[targetIdx];
    const action = target ? actions[target.id] : null;
    if (action) {
      const restored = undoEntryRating(userId, target, action);
      setQueue(q => q.map((c, i) => (i === targetIdx ? restored : c)));
      onReviewed(restored);
      setActions(a => { const next = { ...a }; delete next[target.id]; return next; });
      setReviewed(n => Math.max(0, n - 1));
    } else if (target && recall.forget(target.id)) {
      // A missed recall question had already undone its rating.
      setReviewed(n => Math.max(0, n - 1));
    }
    setIdx(targetIdx);
    setFlipped(false);
  };

  // ── View-mode highlighting + bold/underline of the revealed answer ──────
  // Same model as ReviewQueue.js's own identical mechanism (see its header
  // comment for the full "why"): selection is read in raw-string offsets
  // via rawOffsetAt (RichRuns.js's data-raw-start annotation this walks is
  // identical here, since this screen's RenderedNotes renders through the
  // exact same RichRuns), synced on every selectionchange, and a floating
  // HLPopover exposes highlight colors + bold/underline + remove/copy —
  // ported here (previously DetailView.js view mode and ReviewQueue.js
  // review mode only) so this third "reading" surface isn't left behind.
  const notesRef = useRef(null);
  const [selRect, setSelRect] = useState(null);
  const [selRange, setSelRange] = useState(null); // { start, end }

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
    if (!flipped) { clearCardSelState(); return; }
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
  }, [flipped, idx]);

  const selHasHighlight = !!selRange && (card?.highlights || []).some(h => h.start < selRange.end && h.end > selRange.start);
  const selIsBold = !!selRange && isRangeFullyMarked(card?.notes || '', selRange.start, selRange.end, 'bold');
  const selIsUnderline = !!selRange && isRangeFullyMarked(card?.notes || '', selRange.start, selRange.end, 'underline');

  const updateCardInPlace = (updates) => {
    setQueue(q => q.map((c, i) => (i === idx ? { ...c, ...updates } : c)));
    onReviewed({ ...card, ...updates });
  };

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

  // Bare mnemonic letters (a/h/g, Enter, Space) already mean Again/Hard/
  // Good/Easy/flip (useReviewKeyboard above), so highlighting uses the
  // Alt-gated variant (matchHighlightShortcutEditing — same letters
  // ReviewQueue.js's review mode uses for the identical reason), and bold/
  // underline use Ctrl+B/Ctrl+U (matchRichShortcut) — a modifier neither
  // scheme uses, so it can't collide with either. useReviewKeyboard itself
  // already bails out on any ctrl/meta/alt chord, so ratings are safe too.
  useEffect(() => {
    if (!flipped || lightboxIdx !== null) return;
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
  }, [flipped, lightboxIdx, card]);

  // No entries at all in this system
  if (entries.length === 0) return (
    <div className="mb-scrim mb-sr-overlay" style={{position:'fixed',inset:0,background:t.overlay,zIndex:300,
      display:'flex',alignItems:'center',justifyContent:'center',padding:16,fontFamily:'Inter,sans-serif'}}>
      <div className="mb-dialog" style={{background:t.surface,borderRadius:20,padding:32,maxWidth:440,width:'100%',textAlign:'center',boxShadow:`0 8px 32px ${t.shadowStrong}`}}>
        <div style={{fontSize:fs(40),marginBottom:12}}>📋</div>
        <div style={{fontSize:fs(16),fontWeight:700,color:t.text,marginBottom:8}}>No entries in {system}</div>
        <div style={{fontSize:fs(14),color:t.text3,marginBottom:20}}>Add some entries first.</div>
        <button onClick={onClose} style={B(t.surface3,t.text2)}>Close</button>
      </div>
    </div>
  );

  // A saved session exists with real progress — ask before silently either
  // resuming OR discarding it. No separate overview screen exists here
  // (unlike Review Queue) for a banner to live on, so this mirrors
  // StudySession.js's own blocking resume-or-new prompt instead.
  if (resumeChoice === null) return (
    <div className="mb-scrim" style={{position:'fixed',inset:0,background:t.overlay,zIndex:300,
      display:'flex',alignItems:'center',justifyContent:'center',padding:16,fontFamily:'Inter,sans-serif'}}>
      <div className="mb-dialog" style={{background:t.surface,borderRadius:20,padding:32,maxWidth:440,width:'100%',textAlign:'center',boxShadow:`0 8px 32px ${t.shadowStrong}`}}>
        <div style={{fontSize:fs(40),marginBottom:12}}>↩️</div>
        <div style={{fontSize:fs(16),fontWeight:700,color:t.text,marginBottom:8}}>Resume your last session?</div>
        <div style={{fontSize:fs(14),color:t.text3,marginBottom:20}}>
          You reviewed <strong>{pendingResume.reviewed || 0}</strong> of <strong>{pendingResume.entryIds.length}</strong> {system} cards last time.
        </div>
        <div style={{display:'flex',gap:10,justifyContent:'center',flexWrap:'wrap'}}>
          <button onClick={()=>setResumeChoice('resume')} style={B(t.accent)}>▶ Resume</button>
          <button onClick={()=>setResumeChoice('new')} style={B(t.surface3,t.text2)}>
            Start New
          </button>
        </div>
      </div>
    </div>
  );

  // resumeChoice is resolved but the effect above hasn't set a queue yet —
  // a one-frame guard, not a real loading state.
  if (queue === null) return null;

  // Entries exist but none are due right now — scheduling is working as intended.
  if (total === 0) return (
    <div className="mb-scrim" style={{position:'fixed',inset:0,background:t.overlay,zIndex:300,
      display:'flex',alignItems:'center',justifyContent:'center',padding:16,fontFamily:'Inter,sans-serif'}}>
      <div className="mb-dialog" style={{background:t.surface,borderRadius:20,padding:32,maxWidth:440,width:'100%',textAlign:'center',boxShadow:`0 8px 32px ${t.shadowStrong}`}}>
        <div style={{fontSize:fs(40),marginBottom:12}}>✅</div>
        <div style={{fontSize:fs(16),fontWeight:700,color:t.text,marginBottom:8}}>All caught up in {system}</div>
        <div style={{fontSize:fs(14),color:t.text3,marginBottom:6}}>
          Nothing due right now. {upcoming.length} card{upcoming.length!==1?'s':''} scheduled for later.
        </div>
        {nextDue && (
          <div style={{fontSize:fs(12),color:t.text4,marginBottom:20}}>
            Next due {nextDue.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}
          </div>
        )}
        <div style={{display:'flex',gap:10,justifyContent:'center',flexWrap:'wrap'}}>
          <button onClick={()=>startNewSession(true)} style={B(t.accent)}>Review all anyway</button>
          <button onClick={onClose} style={B(t.surface3,t.text2)}>Close</button>
        </div>
      </div>
    </div>
  );

  if (done || ended) return (
    <div className="mb-scrim" style={{position:'fixed',inset:0,background:t.overlay,zIndex:300,
      display:'flex',alignItems:'center',justifyContent:'center',padding:16,fontFamily:'Inter,sans-serif'}}>
      <div className="mb-dialog" style={{background:t.surface,borderRadius:20,padding:32,maxWidth:440,width:'100%',textAlign:'center',boxShadow:`0 8px 32px ${t.shadowStrong}`}}>
        <div style={{fontSize:fs(40),marginBottom:12}}>{done?'✅':'⏸️'}</div>
        <div style={{fontSize:fs(16),fontWeight:700,color:t.text,marginBottom:8}}>
          {done?'Session complete!':'Session ended'}
        </div>
        <div style={{fontSize:fs(14),color:t.text3,marginBottom:20}}>
          Reviewed <strong>{reviewed}</strong> of <strong>{total}</strong> {system} cards.
        </div>
        {done && <RecallMisses recall={recall} c={recallColors} />}
        <div style={{display:'flex',gap:10,justifyContent:'center',flexWrap:'wrap'}}>
          {!done && (
            <button onClick={()=>setEnded(false)} style={B(t.accent)}>Resume</button>
          )}
          <button onClick={()=>startNewSession(false)} style={B(done?t.accent:t.surface3, done?'#fff':t.text2)}>
            Start New Session
          </button>
          <button onClick={onClose} style={B(t.surface3,t.text2)}>Back to {system}</button>
        </div>
      </div>
    </div>
  );

  // Real, per-card interval previews — computed from the same calcNext()
  // that actually persists, so these can never fabricate a number the
  // rating buttons don't back up. Same approach ReviewQueue.js's rating
  // row uses.
  const previews = card ? RATINGS.reduce((acc, r) => {
    acc[r.key] = formatDays(calcNext(card, r.key).review_interval);
    return acc;
  }, {}) : {};


  // A side column only appears once the answer is revealed AND there's
  // actually something to put in it (images or key points) — same rule
  // ReviewQueue.js uses, never an empty panel reserving dead space.
  const showSide = flipped && (cardHasImages || cardHasKeyPoints);

  const localCss = `
    .mb-sr-btn { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
    .mb-sr-btn:hover:not(:disabled) { filter: brightness(0.97); }
    body.medbook-dark .mb-sr-btn:hover:not(:disabled) { filter: brightness(1.15); }
    .mb-sr-btn:active:not(:disabled) { transform: scale(0.96); }
    @media (pointer: coarse) { .mb-sr-btn { min-height: 44px; min-width: 44px; } }
    /* Phones: a full-screen study sheet instead of a floating modal. */
    @media (max-width: 767px) {
      .mb-sr-overlay { padding: 0 !important; }
      .mb-sr-sheet { max-width: none !important; max-height: none !important; height: 100dvh; border-radius: 0 !important;
        padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
    }
    .mb-sr-content { display:grid; grid-template-columns:minmax(0,1fr); gap:${SPACE.xl}px; align-items:start; }
    @media (min-width:${BREAKPOINT.tablet}px) {
      .mb-sr-content.has-side { grid-template-columns:minmax(0,1fr) var(--mb-side, 280px); gap:${SPACE.xl2}px; }
    }
    .mb-sr-scroll { scrollbar-width:thin; scrollbar-color:${t.borderStrong} transparent; }
    .mb-sr-scroll::-webkit-scrollbar { width:8px; }
    .mb-sr-scroll::-webkit-scrollbar-thumb { background:${t.borderStrong}; border-radius:14px; }
    /* Tablet/laptop + revealed card with images: wider modal, text left (45%),
       images right (55%) shown as close to their real size as fits. */
    .mb-sr-img { width:100%; max-height:240px; }
    @media (min-width:768px) {
      .mb-sr-wide { max-width:min(1680px, 96vw) !important; }
      .mb-sr-content.has-side.has-images { grid-template-columns:minmax(0,45fr) minmax(0,55fr); gap:${SPACE.xl2+8}px; }
      .mb-sr-content.has-images .mb-sr-img { width:auto; max-width:100%; height:auto; max-height:75vh; }
    }
    .mb-sr-img { transition:transform ${MOTION.fast} ${MOTION.ease}; }
    .mb-sr-img:hover { transform:translateY(-2px); }
    .mb-sr-ratingbar {
      padding:${SPACE.lg}px 2px ${SPACE.xs}px; border-top:1px solid ${t.border};
      box-shadow:0 -16px 28px -20px ${isDark?'rgba(0,0,0,.6)':'rgba(15,23,42,.14)'};
    }
  `;

  return (
    <div className="mb-scrim" style={{position:'fixed',inset:0,background:t.overlay,zIndex:300,
      display:'flex',alignItems:'center',justifyContent:'center',padding:16,fontFamily:'Inter,sans-serif'}}>
      <style>{localCss}</style>

      {lightboxIdx !== null && card?.images?.length > 0 && (
        <Lightbox images={card.images} start={lightboxIdx} onClose={()=>setLightboxIdx(null)} />
      )}
      {vlOpen && card && (
        <ReviewVisualLearningDrawer entryId={card.id} entryTitle={card.title} entryNotes={card.notes || ''} onClose={closeVl} />
      )}

      {/* Floating highlight/bold/underline bar — same selection toolbar
          ReviewQueue.js's review mode uses, appearing once real text is
          selected inside the revealed answer. */}
      {flipped && selRect && (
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
        />
      )}

      {/* Wider than before (900 vs the old 580) — room for the card +
          supporting column, same two-column study surface ReviewQueue.js
          uses, just presented as a focused modal instead of a full page. */}
      <div className={`mb-sr-sheet${showSide && cardHasImages ? ' mb-sr-wide' : ''}`} style={{background:t.surface,borderRadius:RADIUS.xl2,width:'100%',maxWidth:900,
        maxHeight:'92vh',display:'flex',flexDirection:'column',
        boxShadow:`0 8px 32px ${t.shadowStrong}`}}>

        {/* Header — lean: title + a simple counter, trusting the progress
            bar below for "how far am I" rather than restating it in text. */}
        <div style={{padding:`${SPACE.lg}px ${SPACE.xl}px ${SPACE.md}px`,
          display:'flex',alignItems:'center',justifyContent:'space-between',flexShrink:0}}>
          <div style={{display:'flex',alignItems:'center',gap:8,minWidth:0}}>
            <span aria-hidden style={{width:8,height:8,borderRadius:RADIUS.circle,background:color,flexShrink:0}} />
            <span style={{fontSize:FONT.size.md,fontWeight:FONT.weight.semibold,color:t.text,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{system}</span>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:6}}>
          <span style={{fontSize:FONT.size.sm,color:t.text3,fontVariantNumeric:'tabular-nums',marginRight:6}}>
            <strong style={{color:t.text,fontWeight:FONT.weight.semibold}}>{idx+1}</strong> of {total}
          </span>
          <button className="mb-sr-btn" onClick={goPrev} disabled={idx===0 || !!recall.round} title="Previous card" aria-label="Previous card"
            style={{background:t.surface2,border:'none',color:t.text3,borderRadius:RADIUS.circle,opacity:idx===0 || recall.round?.4:1,
            width:36,height:36,cursor:idx===0?'default':'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
            <IconChevronLeft size={14} />
          </button>
          <button className="mb-sr-btn" onClick={()=>setEnded(true)} title="End session" aria-label="End session"
            style={{background:t.surface2,border:'none',color:t.text3,borderRadius:RADIUS.circle,
            width:36,height:36,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
            <IconX size={14} />
          </button>
          </div>
        </div>

        {/* Progress bar */}
        <div style={{height:6,background:t.surface3,flexShrink:0,margin:`0 ${SPACE.xl}px`,
          borderRadius:3,overflow:'hidden',width:`calc(100% - ${SPACE.xl*2}px)`}}>
          <div style={{height:'100%',background:color,width:`${progress}%`,
            transition:`width ${MOTION.slow} ${MOTION.ease}`}} />
        </div>

        {/* Scrollable study surface — same sticky-rating-footer-inside-
            scroll-container pattern as ReviewQueue.js: sits right after a
            short card (no dead gap), clings to the bottom of the visible
            area once a long answer actually needs scrolling. */}
        <div className="mb-sr-scroll" style={{flex:1,minHeight:0,overflowY:'auto',padding:`${SPACE.lg}px ${SPACE.xl}px`}}>
          {recall.round ? <RecallRound recall={recall} c={recallColors} /> : <div ref={setContentEl} className={`mb-sr-content${showSide?' has-side':''}${showSide && cardHasImages?' has-images':''}`}>
            <div className="mb-sr-card-col" style={showSide?undefined:{maxWidth:620,margin:'0 auto',width:'100%'}}>

              {/* The question sits straight on the study sheet — no card
                  inside the card. It fades in per card. */}
              <div key={idx} className="mb-reveal" style={{ padding:`${SPACE.sm}px 0`, marginBottom:SPACE.md }}>

                <div style={{display:'flex',gap:8,marginBottom:SPACE.lg,flexWrap:'wrap',alignItems:'center'}}>
                  <span style={{width:7,height:7,borderRadius:RADIUS.circle,background:dc,flexShrink:0}} />
                  <span style={{fontSize:FONT.size.sm,fontWeight:FONT.weight.semibold,color:dc}}>{card.difficulty}</span>
                  {card.review_count>0 && (
                    <span style={{fontSize:FONT.size.xs,color:t.text4}}>· Reviewed {card.review_count}×</span>
                  )}
                  {card.next_review && new Date(card.next_review)<=new Date() && (
                    <span style={{fontSize:FONT.size.xs,color:t.danger,fontWeight:FONT.weight.semibold}}>· Due</span>
                  )}
                  {!card.next_review && (
                    <span style={{fontSize:FONT.size.xs,color:t.accentText,fontWeight:FONT.weight.semibold}}>· New</span>
                  )}
                </div>

                <div style={{fontSize:'calc(clamp(22px, 2.6vw, 30px) * var(--mb-fs, 1))',fontWeight:FONT.weight.semibold,color:t.text,
                  lineHeight:1.25,letterSpacing:'-0.01em',marginBottom:SPACE.xl}}>
                  {card.title}
                </div>

                {!flipped ? (
                  <button className="mb-sr-btn" onClick={()=>setFlipped(true)} style={{width:'100%',
                    background:t.surface2,border:`1px solid ${t.borderStrong}`,borderRadius:RADIUS.pill,
                    padding:16,minHeight:56,fontSize:FONT.size.md,color:t.text2,cursor:'pointer',
                    fontWeight:FONT.weight.semibold,fontFamily:'Inter,sans-serif'}}>
                    Tap to reveal <span style={{opacity:.7,fontWeight:FONT.weight.regular}}>· Space</span>
                  </button>
                ) : (
                  <div>
                    <div style={{height:1,background:t.border,marginBottom:SPACE.lg}} />
                    {card.notes && <ReviewCardDiagram key={card.id} entryId={card.id} />}
                    {card.notes ? (
                      <div ref={notesRef} className={STUDY_SCOPE_CLASS} data-selectable="true"
                        onContextMenu={suppressContextMenu}
                        style={{fontSize:FONT.size.lg,color:t.text2,lineHeight:1.75,
                        whiteSpace:'pre-wrap',marginBottom:SPACE.lg,maxWidth:620}}>
                        <RenderedNotes text={card.notes} highlights={card.highlights} isDark={isDark} />
                      </div>
                    ) : (
                      <div style={{fontSize:FONT.size.sm,color:t.text4,marginBottom:SPACE.lg}}>No notes.</div>
                    )}
                    {card.notes && <ReviewVisualLearningButton entryId={card.id} onOpen={openVl} />}
                  </div>
                )}
              </div>
            </div>

            {/* Supporting column — real images at a size worth looking at,
                then this entry's existing AI key points, if any. Reuses the
                recovered space beside the card rather than leaving it empty. */}
            {showSide && (
              <div className="mb-sr-side-col">
                {cardHasImages && (
                  <div style={{marginBottom: cardHasKeyPoints ? SPACE.xl : 0}}>
                    <div style={{fontSize:FONT.size.md,color:t.text2,fontWeight:FONT.weight.semibold,marginBottom:SPACE.md}}>
                      Images
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:12}}>
                      {card.images.map((url,i)=>(
                        <img key={i} src={imageSrc(url)} alt="" onClick={()=>setLightboxIdx(i)} className="mb-sr-img"
                          style={{objectFit:'contain',borderRadius:RADIUS.xl,
                            cursor:'zoom-in',background:t.surface2,display:'block',boxShadow:elevation(t,'sm')}} />
                      ))}
                    </div>
                  </div>
                )}
                {cardHasKeyPoints && <ReviewKeyPoints sections={cardAiSections} keyPoints={cardKeyPoints} isStale={cardKeyPointsStale} />}
              </div>
            )}
          </div>}

          {/* Rating bar — sticky to the bottom of this scroll container
              (not the viewport), so a short card doesn't leave a dead gap
              and a long one keeps the buttons reachable without hunting. */}
          {recall.round ? null : flipped ? (
            <div className="mb-sr-ratingbar" style={{position:'sticky',bottom:0,background:t.surface,marginTop:SPACE.lg}}>
              <div style={{fontSize:FONT.size.sm,color:t.text3,fontWeight:FONT.weight.medium,
                textAlign:'center',marginBottom:SPACE.md}}>
                How well did you know this?
              </div>
              <RatingStrip onRate={rate} intervals={previews} showHints />
            </div>
          ) : (
            <div style={{textAlign:'center',marginTop:SPACE.md}}>
              <button className="mb-sr-btn" onClick={skip} style={{background:'none',border:'none',
                color:t.text4,fontSize:FONT.size.xs,cursor:'pointer',
                textDecoration:'underline',fontFamily:'Inter,sans-serif'}}>
                Skip this card
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function B(bg, color='#fff') {
  return {background:bg,color,border:'none',borderRadius:14,padding:'10px 20px',
    fontSize:fs(13),fontWeight:600,cursor:'pointer',fontFamily:'Inter,sans-serif'};
}
