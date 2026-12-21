// components/ImportedDecks/StudySession.js
//
// Phase L — study flow using the EXISTING scheduler (lib/srs/Scheduler.js)
// and its buildSessionQuery() ordering. No second scheduler, no invented
// ordering, no manual interval math — every number shown, and every
// rating saved, comes from scheduler.previewIntervals() /
// scheduler.calculateNextReview() directly (see rate()'s own comment —
// Instant ratings call it straight from the component now, not through a
// rateCard() network wrapper).
//
// ── Critical Bug Fix Batch 1 — resumable sessions ──────────────────────
// Root cause of "reopening a deck shuffles the cards and starts over":
// this component used to call api.getSessionCards()/getFavoriteCards()
// fresh on every mount, and only sanity-checked a saved position by
// ARRAY LENGTH (`saved.total === cards.length`) before trusting it — never
// verifying the freshly-fetched cards were even the SAME cards. But
// getSessionCards() isn't stable across repeated calls: its "new" portion
// has no ORDER BY, and its "due" portion depends on the current wall-clock
// time and today's already-studied counts, both of which drift between
// calls. So a saved idx could — and did — end up pointing at a different
// card than the one the user was actually looking at, on ANY remount
// (reopening the deck, or a mobile browser discarding/recreating the tab
// on backgrounding — see studySessionStore.js's own comment for why that
// specific case matters and why localStorage, not sessionStorage, is used).
//
// Fix: once a session is created, its card ORDER is frozen (persisted as
// an id list, via studySessionStore.js) and never rebuilt on remount.
// Resuming re-fetches CURRENT row data for exactly those ids
// (api.getCardsByIds) instead of re-running the query that chose them.
//
// ── Critical Bug Fix Batch 2 — Previous actually undoes the rating ─────
// Root cause: goPrev() used to be `setIdx(p => p - 1)` and nothing else —
// pure UI navigation with zero awareness that rating a card had already
// written a permanent scheduling change (a card row UPDATE plus an
// imported_review_log INSERT, both already committed by the time Previous
// could even be pressed). Pressing Previous then rating the same card
// again computed the new interval from the ALREADY-rated state — Good
// (0d->3d) then Previous then Good again would compute the second Good
// from a 3-day-old interval instead of the original 0, compounding
// instead of replacing.
//
// Fix: rate() snapshots the card's exact pre-rating scheduling fields
// before computing the new ones, and records `{previousState, rating,
// ratedAtIso, ratingId}` keyed by card id in `actions` — the ONLY state
// this needs beyond what Batch 1 already persists, so it's added to that
// same session snapshot rather than a second, incompatible history
// mechanism. goPrev() checks `actions` for the card it's returning to: if
// that card has an undo-able current-session rating, it restores the
// card's local/queue state to `previousState` field-for-field (a plain
// write, not a recomputation — it can't itself produce a wrong interval)
// and, via lib/ratingOutbox.js, either drops the still-queued rating
// outright (never synced — see rate()'s own updated comment for the
// instant-ratings design, and goPrev()'s own comment for the undo
// choice) or enqueues an undo correction that marks that one
// imported_review_log/flashcard_review_log row undone_at (never a
// broader match that could reach into legitimate history from before
// this session). If the returned-to card has NO recorded action (never
// rated, or already undone), Previous is exactly the old plain index
// decrement — no undo work, no added latency.
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTheme, fs, Z, RADIUS, FONT } from '../../lib/theme';
import * as api from '../../lib/importedDecks/api';
import * as favoritesApi from '../../lib/importedDecks/favorites';
import * as ownCardsApi from '../../lib/ownCards/api';
import { renderOwnCardText } from '../../lib/ownCards/cardText';
import { OWN_CARDS_DEFAULTS } from '../../lib/ownCards/settings';
import SourceEntryModal from '../SourceEntryModal';

const { jumpToSourceEnabled } = OWN_CARDS_DEFAULTS;
import { SimpleScheduler } from '../../lib/srs/Scheduler';
import { useCardStudy, schedulerIntervals, sessionLimit } from '../../lib/cardStudySettings';
import { useReviewKeyboard } from '../../lib/useReviewKeyboard';
import { FLAGS, FLAG_COLORS, FLAG_NAMES } from '../../lib/importedDecks/flags';
import { IconChevronLeft, IconPause, IconX, IconMaximize, IconMinimize, IconSearch, IconStar, IconPlay } from '../../lib/icons';
import RatingStrip from '../RatingStrip';
import CardRenderer, { cardMediaFilenames, cardSideImages } from './CardRenderer';
import { deckKeyFor, newSessionId, loadSession, saveSession, clearSession } from '../../lib/importedDecks/studySessionStore';
import { enqueueRating, newRatingId, flushNow, getPendingRating, dropPendingRating, subscribeSynced, mergeOutboxIntoRows } from '../../lib/ratingOutbox';
import { useBackClose } from '../../lib/backStack';
import { useStudyFullscreen, FS_NOTICE_LIFT_PX } from '../../lib/useStudyFullscreen';
import ZoomControl from '../ZoomControl';

// Rating strip — name first, interval (t.tokenKey) secondary. Theme tokens,
// not hardcoded hex: identical to the old hardcoded values in light mode
// (t.danger/t.warn/t.ok/t.accent === the old #dc2626/#d97706/#16a34a/
// #2563eb exactly), but properly softened in dark mode instead of blasting
// the same light-mode saturated hex onto a dark background.
const RATINGS = [
  ['again', 'Again', 'danger'],
  ['hard', 'Hard', 'warn'],
  ['good', 'Good', 'ok'],
  ['easy', 'Easy', 'accent'],
];

export default function StudySession({ deck, userId, onExit }) {
  const { t } = useTheme();
  // Cards → Study settings: the Again/Hard/Good/Easy timings, the daily
  // limits, and the session size used when none was picked.
  const study = useCardStudy();
  const scheduler = useMemo(() => new SimpleScheduler(schedulerIntervals(study)), [study]);
  const studyRef = useRef(study);
  studyRef.current = study;
  const [queue, setQueue] = useState(null);   // null = loading
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [resolvedMedia, setResolvedMedia] = useState({});
  const [err, setErr] = useState('');

  // Batch 4 — favorite state for the WHOLE session, loaded once as a Set
  // (favoritesApi.getFavoriteCardIds), not one request per card — exactly
  // the bulk-read that module's own doc comment says it exists for. The
  // toggle below is the optimistic-UI layer favorites.js deliberately
  // leaves to its caller: flip the local Set immediately so the star
  // reacts the instant it's tapped, persist in the background, and put
  // the Set back exactly as it was — never just "off" — if the write
  // fails, surfacing a concise error instead of silently losing the tap.
  const [favoriteIds, setFavoriteIds] = useState(new Set());
  useEffect(() => {
    // My Cards has no favorites concept (flashcards carries no flag/
    // favorite column) — skip the fetch entirely rather than calling an
    // API scoped to imported_cards ids that could never match.
    if (deck.isOwnCards) return;
    let cancelled = false;
    favoritesApi.getFavoriteCardIds(userId).then(ids => { if (!cancelled) setFavoriteIds(ids); }).catch(() => {});
    return () => { cancelled = true; };
  }, [userId, deck.isOwnCards]);

  // Instant ratings — Imported Decks' total/new/due_cards are denormalized
  // rollups stored ON imported_decks, recomputed by reading imported_cards'
  // CURRENT server state (api.refreshDeckCountsAfterRating). That read is
  // only correct once the rating that moved a card has actually reached
  // the server, so this fires from ratingOutbox's subscribeSynced — the
  // moment a flush confirms an 'imported_card' batch — rather than right
  // after the local, instant rate(). My Cards has no such table (its
  // folder New/Due/Learning counts are computed client-side from a fresh
  // row fetch — see FlashCards.js — which the outbox overlay already
  // covers), so this is skipped entirely for an own-cards session.
  useEffect(() => {
    if (deck.isOwnCards || !userId) return;
    return subscribeSynced(userId, 'imported_card', (items) => {
      const deckIds = new Set(items.map(it => it.logFields?.deck_id).filter(Boolean));
      deckIds.forEach(id => { api.refreshDeckCountsAfterRating(id).catch(() => {}); });
    });
  }, [userId, deck.isOwnCards]);

  // Image lightbox — the enlarged-image URL currently showing, or null.
  const [lightboxSrc, setLightboxSrc] = useState(null);

  // The toolbar renders via a portal into App.js's OWN persistent header bar
  // (#mb-study-toolbar-slot — see its comment there) instead of a second
  // row inside this screen, so a study session reuses chrome that's
  // already on screen rather than adding more. That div is a sibling
  // rendered earlier in the same tree, so it already exists in the DOM by
  // the time this component's own render runs — but `document.getElementById`
  // still needs an effect (not a render-time call) to be safe against
  // React strict-mode's double-render and any future change to render
  // order; null on the very first paint just means the toolbar portal
  // doesn't render that one frame, not that it's ever stuck missing.
  const [headerSlot, setHeaderSlot] = useState(null);
  useEffect(() => { setHeaderSlot(document.getElementById('mb-study-toolbar-slot')); }, []);

  // deck.id/isFavorites/onlyCardId together identify WHICH study target
  // this is — stable for the component's whole mount (a different target
  // means a different `deck` prop, which unmounts and remounts this
  // component entirely, per FlashCards.js's own key/prop wiring). Plain
  // const, not memoized: deckKeyFor() is a cheap string computation, not
  // worth useMemo's own bookkeeping.
  const deckKey = deckKeyFor(deck);

  // Any session previously saved for this exact target — read ONCE, at
  // mount, via a lazy useState initializer (not an effect: this has to be
  // known synchronously on the very first render, so the resume prompt
  // below can show immediately with no loading flash first). It never
  // changes for the life of this mount, which is also why it's safe to
  // reference from the effect below without listing it as a dependency —
  // same reasoning as DeckBrowser's own mount-time-only effect.
  const [pendingResume] = useState(() => loadSession(userId, deckKey));
  // Batch 4 — `deck.isFavorites` is how "Study Favorites" reuses this exact
  // component instead of a second study-session implementation: a virtual
  // deck-shaped object (see FAVORITES_DECK in FlashCards.js), not a real
  // imported_decks row, that swaps WHERE the queue comes from and nothing
  // else — the rest of this component (rating, flagging, Focus Mode, the
  // image lightbox, keyboard shortcuts) doesn't know or care where its
  // cards came from. `deck.onlyCardId`, set alongside it for a single
  // favorited card's own "Study" action, filters that same fetch down to
  // one card — still the real queue/advance/rate machinery below, not a
  // special-cased single-card mode.
  //
  // `resumeChoice` starts already resolved (no prompt) UNLESS there's
  // actual progress worth asking the user about — a saved session that
  // never got past card 1 has nothing meaningful to choose between
  // "resume" and "start new" for, so it's just silently reused/extended
  // rather than interrupting the user with a pointless prompt every time
  // Study is opened. See the render-time early return below for the
  // prompt itself.
  //
  // A session size picked for THIS session (deck.limit — the "How many
  // cards?" picker or Study by time) wins over a saved session with no
  // progress: otherwise an untouched earlier session would be silently
  // reused and the size just picked ignored.
  const [resumeChoice, setResumeChoice] = useState(() => {
    const hasProgress = pendingResume && pendingResume.idx > 0 && Array.isArray(pendingResume.cardIds) && pendingResume.cardIds.length;
    // "Continue" on the Flashcards screen already chose to resume.
    if (hasProgress) return deck.autoResume ? 'resume' : null;
    if (pendingResume && deck.limit && pendingResume.cardIds?.length !== deck.limit) {
      clearSession(userId, deckKey);
      return 'new';
    }
    return pendingResume ? 'resume' : 'new';
  });
  const sessionIdRef = useRef(null);
  const createdAtRef = useRef(null);

  // Critical Bug Fix Batch 2 — undo history for Previous. Keyed by card id
  // (not queue index: the frozen order makes them equivalent, but the id
  // is what actually identifies "this card's most recent current-session
  // rating," which is the thing being undone). Only ever holds an entry
  // for a card that has an UNDO-ABLE rating outstanding — rate() adds one
  // on success, goPrev() removes it once undone, and re-rating an already-
  // undone card overwrites it fresh rather than stacking. Persisted as
  // part of the session snapshot (below) — see this file's header comment
  // on why: Previous has to keep working after a reload, same as the rest
  // of session state does since Batch 1.
  //
  // Instant ratings (lib/ratingOutbox.js) — `ratingId` is the outbox item's
  // own client-generated id. goPrev() uses it to tell "still queued,
  // unsynced" (ratingOutbox.getPendingRating — just drop it, zero network
  // call) apart from "already synced" (enqueue an undo correction instead
  // — see goPrev()'s own comment). This replaced the old logInsertsRef
  // (a live Supabase insert promise to await before deleting its log row)
  // entirely: there's no longer any in-flight network request for Previous
  // to race against, since rate() never sends one directly.
  const [actions, setActions] = useState({}); // { [cardId]: { previousState, rating, ratedAtIso, ratingId } }
  // Stats-only timer for My Cards' per-review log (time_spent_seconds) —
  // when the card currently on screen was shown. Reset on every card
  // change (advance, Previous, or a resumed session landing on a card),
  // never read back into scheduling — the brief requires the 40s/card
  // "Study by time" planning rate stay fixed regardless of what this
  // measures.
  const cardShownAtRef = useRef(Date.now());
  useEffect(() => { cardShownAtRef.current = Date.now(); }, [idx]);
  // Stage 3 item 8 — { sourceEntryId } while a missed (Again/Hard) My
  // Cards card is paused waiting for "Source" or "Continue", else null.
  // `sourceModalOpen` is a separate flag (not folded into missPause)
  // because closing the modal must NOT itself advance — only "Continue"
  // does — so the pause and "is the entry currently showing" states need
  // to vary independently.
  const [missPause, setMissPause] = useState(null);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  // Back leaves focus mode and closes the lightbox / source entry first.
  useBackClose(!!lightboxSrc, () => setLightboxSrc(null));
  useBackClose(sourceModalOpen, () => setSourceModalOpen(false));

  // Clear a pending miss-pause whenever the card actually changes from
  // under it (Previous, a resumed session landing elsewhere) — it only
  // ever makes sense for the exact card that was just rated.
  useEffect(() => { setMissPause(null); setSourceModalOpen(false); }, [idx]);

  // Load session — RESUME re-fetches current row data for the FROZEN set
  // of card ids a previous session already chose (never re-running
  // getSessionCards/getFavoriteCards, which is exactly what was producing
  // a different card set on every remount — see this file's own header
  // comment). NEW builds a fresh queue exactly as before and immediately
  // establishes a session identity for it, so the very next remount — even
  // one caused by a mobile browser discarding the tab mid-session — has
  // something to resume into instead of starting from nothing again.
  useEffect(() => {
    if (resumeChoice === null) return; // waiting on the user's resume/start-new choice
    let cancelled = false;
    (async () => {
      setErr('');
      try {
        if (resumeChoice === 'resume' && pendingResume) {
          sessionIdRef.current = pendingResume.sessionId || newSessionId();
          createdAtRef.current = pendingResume.createdAt || pendingResume.lastActiveAt || new Date().toISOString();
          const rows = deck.isOwnCards
            ? await ownCardsApi.getCardsByIds(pendingResume.cardIds)
            : await api.getCardsByIds(pendingResume.cardIds);
          if (cancelled) return;
          // Instant ratings — a card rated just before the reload/kill that
          // produced this resume may still be sitting in the local outbox,
          // unsynced: the fresh row fetch above would otherwise show it
          // exactly as it was BEFORE that rating (e.g. still due, old
          // interval), which matters here specifically because Previous
          // can navigate back to it and needs its real current state, not
          // a stale one. Same section 5 "merge pending outbox items into
          // what's displayed" overlay App.js's loadEntries already uses.
          const merged = mergeOutboxIntoRows(userId, deck.isOwnCards ? 'own_card' : 'imported_card', rows, 'id');
          const byId = new Map(merged.map(r => [r.id, r]));
          // Reassemble in the FROZEN order, dropping any id that no longer
          // exists (deleted/reset since) rather than erroring on it.
          const ordered = pendingResume.cardIds.map(id => byId.get(id)).filter(Boolean);
          setQueue(ordered);
          let restoredIdx = Math.min(pendingResume.idx || 0, Math.max(0, ordered.length - 1));
          // Duplicate-review guard — see the file header comment and
          // rate()'s own doc comment for the exact race this covers: a
          // rating whose write reached the server but whose response
          // never reached the client before an interruption. Detected via
          // last_reviewed_at moving past this session's own last
          // confirmed activity — not a new column, just the same field
          // getSessionCards' daily-cap query already reads.
          const atSavedIdx = ordered[restoredIdx];
          if (atSavedIdx?.last_reviewed_at && pendingResume.lastActiveAt
              && new Date(atSavedIdx.last_reviewed_at) > new Date(pendingResume.lastActiveAt)) {
            restoredIdx += 1;
          }
          setIdx(restoredIdx);
          setPaused(!!pendingResume.paused && !deck.autoResume); // "Continue" means carry on, not land paused
          setActions(pendingResume.actions || {});
        } else {
          sessionIdRef.current = newSessionId();
          createdAtRef.current = new Date().toISOString();
          // Session size: the one picked for this session, else the
          // Study settings default. Daily limits come from Study settings
          // (null = no limit); a timed session (Study by time) sets its own
          // budget and skips the daily new-card limit, as before.
          const st = studyRef.current;
          const limit = deck.limit || sessionLimit(st.sessionSize);
          const cards = deck.isFavorites
            ? (await favoritesApi.getFavoriteCards(userId))
                .filter(c => !deck.onlyCardId || c.id === deck.onlyCardId)
                .slice(0, deck.onlyCardId ? undefined : limit)
            : deck.isOwnCards
            ? await ownCardsApi.getSessionCards({ userId, system: deck.ownCardsSystem, limit,
                newCardsPerDay: deck.timed ? null : st.newPerDay, reviewsPerDay: deck.timed ? null : st.reviewsPerDay })
            : await api.getSessionCards([deck.id], { limit, userId,
                defaults: { newPerDay: st.newPerDay, reviewsPerDay: st.reviewsPerDay } });
          if (cancelled) return;
          // Same outbox overlay as the resume branch above — a brand new
          // session composed right after an unsynced rating (e.g. exit,
          // reopen quickly) should still show that card's real current
          // state, not what the server has until the next flush.
          setQueue(mergeOutboxIntoRows(userId, deck.isOwnCards ? 'own_card' : 'imported_card', cards, 'id'));
          setIdx(0);
        }
      } catch (e) {
        if (!cancelled) { setErr(e.message || 'Could not load session cards'); setQueue([]); }
      }
    })();
    return () => { cancelled = true; };
    // `pendingResume` is a mount-stable lazy-init value (see above) —
    // intentionally not listed as a dependency, same reasoning as
    // DeckBrowser's own mount-time-only effect.
  }, [deck.id, deck.isFavorites, deck.onlyCardId, deck.isOwnCards, deck.ownCardsSystem, deck.timed, deck.limit, userId, resumeChoice]);

  // Persist proactively on every meaningful change — card advances, a
  // rating lands, pause/resume — rather than trying to catch a single
  // "leaving" event. Mobile browsers don't reliably fire beforeunload at
  // all, which is exactly why this can't be the only mechanism (see
  // pagehide/visibilitychange handling further down for the belt-and-
  // suspenders flush on the way out). Pure localStorage writes — no
  // network request here, so there's no backend "request storm" risk from
  // writing this often.
  // Mirrors the latest snapshot into a ref (not just localStorage) so the
  // pagehide/visibilitychange listener below can re-flush the exact same
  // payload synchronously, without needing to re-subscribe those listeners
  // on every idx/queue/paused change.
  const sessionSnapshotRef = useRef(null);
  useEffect(() => {
    if (queue === null || !queue.length || !sessionIdRef.current) { sessionSnapshotRef.current = null; return; }
    const snapshot = {
      sessionId: sessionIdRef.current,
      deckId: deck.id,
      cardIds: queue.map(c => c.id),
      idx,
      paused,
      status: 'active',
      createdAt: createdAtRef.current || new Date().toISOString(),
      actions, // Critical Bug Fix Batch 2 — undo history, see its own declaration above
    };
    sessionSnapshotRef.current = snapshot;
    saveSession(userId, deckKey, snapshot);
  }, [userId, deckKey, deck.id, idx, queue, paused, actions]);

  // Belt-and-suspenders flush for exactly the mobile lifecycle events this
  // batch is about — pagehide fires more reliably than visibilitychange on
  // some mobile browsers when a PWA is swiped away, so both are handled
  // (same reasoning lib/useStudySession.js's own heartbeat already
  // documents for the App-level "time spent studying" tracker). In
  // practice the effect above already writes on every relevant state
  // change before any of these can fire — this is defensive insurance
  // against a delayed/batched write racing an interruption, not the
  // primary mechanism.
  useEffect(() => {
    const flush = () => { if (sessionSnapshotRef.current) saveSession(userId, deckKey, sessionSnapshotRef.current); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [userId, deckKey]);

  const card = queue?.[idx];

  // Note + model for the current card — never the whole deck's, one card
  // at a time. Async because the real path is a fetch (api.getNoteAndModel),
  // not a synchronous mock lookup.
  const [noteModel, setNoteModel] = useState({ note: null, model: null });
  useEffect(() => {
    // My Cards cards are plain question/answer text, not an Anki note+
    // model — nothing to fetch here. note/model stay permanently null for
    // an own-cards session, which also makes the media-resolve effect
    // below a no-op for free (it only runs once note+model are both set).
    if (!card || deck.isOwnCards) { setNoteModel({ note: null, model: null }); return; }
    let cancelled = false;
    api.getNoteAndModel(card.note_id)
      .then(nm => { if (!cancelled) setNoteModel(nm); })
      .catch(e => { if (!cancelled) { setErr(e.message || 'Could not load card content'); setNoteModel({ note: null, model: null }); } });
    return () => { cancelled = true; };
  }, [card, deck.isOwnCards]);
  const { note, model } = noteModel;

  // Resolve this card's media before rendering — never the whole deck's.
  //
  // Scoped by the CARD's own deck_id, not the static `deck` prop — the
  // media-resolve endpoint walks up from whatever id it's given to that
  // card's real root deck (api/imported-media-resolve.mjs's own comment),
  // so either id reaches the same root in a normal single-deck session.
  // Study Favorites is exactly the case where they can differ: its cards
  // can come from entirely different decks, and the static `deck` prop
  // there is a virtual favorites placeholder with no real row at all — the
  // endpoint would 403 on it immediately. card.deck_id is always a real
  // deck this specific card actually belongs to, regardless of which
  // session pulled it in.
  useEffect(() => {
    if (!card || !note || !model) return;
    let cancelled = false;
    const filenames = cardMediaFilenames({ card, note, model });
    if (!filenames.length) { setResolvedMedia({}); return; }
    api.resolveMedia(card.deck_id || deck.id, filenames).then(map => { if (!cancelled) setResolvedMedia(map); })
      .catch(() => { if (!cancelled) setResolvedMedia({}); });
    return () => { cancelled = true; };
  }, [card, note, model, deck.id]);

  const intervals = useMemo(() => card ? scheduler.previewIntervals(card) : null, [card, scheduler]);

  // Batch 2 — image expansion. Which resolved image (if any) is visible on
  // the currently-shown side of the card, for the "expand image" toolbar
  // icon. See cardSideImages()'s own comment for why this can't just be
  // "whichever image was tapped" — the sandboxed iframe has no channel to
  // tell the parent that.
  const sideImages = useMemo(
    () => (card && note && model) ? cardSideImages({ card, note, model, resolvedMedia, revealed }) : [],
    [card, note, model, resolvedMedia, revealed]
  );

  const advance = useCallback(() => {
    setRevealed(false);
    setIdx(p => p + 1);
  }, []);

  // Stage 3 item 8 — "Continue" is the only thing that advances past a
  // paused miss; closing the Source modal on its own does not (see
  // `missPause`'s own comment on why these are separate flags).
  const continueAfterMiss = () => { setMissPause(null); setSourceModalOpen(false); advance(); };

  // Instant ratings (lib/ratingOutbox.js) — scheduler.calculateNextReview
  // is already plain, synchronous JS (no network); the only thing that
  // used to make this choppy was awaiting rateCard's own imported_cards/
  // flashcards UPDATE before advancing. That write (plus the review-log
  // row) now goes through the shared outbox instead: computed locally,
  // applied to the queue/actions state in this same tick, rendered
  // immediately, and queued for the background flusher — no await on the
  // network in the tap->next-card path, for either Imported Decks/
  // Favorites or My Cards. See lib/ratingOutbox.js's own header comment
  // for the full design; nothing about calculateNextReview's math changed.
  const rate = (label) => {
    if (!card) return;
    const ratedIdx = idx;
    // Critical Bug Fix Batch 2 — snapshot exactly the fields a rating can
    // change, from the card as it stands RIGHT NOW, before computing the
    // patch. This is the only place this snapshot can be taken: once the
    // patch lands, the pre-rating values are gone from every copy of this
    // card MedBook holds (the row itself, and the queue entry rate() is
    // about to overwrite below) except this one.
    const fields = deck.isOwnCards ? ownCardsApi.SCHEDULING_FIELDS : api.SCHEDULING_FIELDS;
    const previousState = Object.fromEntries(fields.map(f => [f, card[f]]));
    const patch = scheduler.calculateNextReview(card, label);
    const updated = { ...card, ...patch };

    // Same reason ReviewQueue.js keeps its cards array live after rating:
    // ← lets you step back to this card and rate it again, and a re-rating
    // has to act on the card's CURRENT (post-rating) scheduling state, not
    // the stale pre-rating snapshot still sitting in the queue array.
    setQueue(q => {
      const next = [...q];
      next[ratedIdx] = updated;
      // My Cards only — "Again" cards come back later in the SAME
      // session (Stage 1 item 1). Imported Decks/Favorites have no such
      // behaviour today and this brief doesn't ask for it there, so it's
      // gated strictly behind isOwnCards: the queue only ever grows for
      // a My Cards session, never for the other two. Re-inserted a fixed
      // number of cards ahead (not literally last) so it doesn't always
      // land at the very end of a long queue; clamped to the queue's own
      // length so it can never be inserted past the end.
      if (deck.isOwnCards && label === 'again') {
        const REQUEUE_AFTER = 8;
        const insertAt = Math.min(ratedIdx + 1 + REQUEUE_AFTER, next.length);
        next.splice(insertAt, 0, updated);
      }
      return next;
    });

    const ratingId = newRatingId();
    // apply_imported_card_ratings/apply_own_card_ratings (SUPABASE_
    // MIGRATION_RATING_OUTBOX.sql) read exactly these newFields/logFields
    // keys — see each RPC body. `deck_id` rides along in logFields purely
    // for this client's own use (the subscribeSynced listener below, which
    // needs it to know which deck's denormalized counts to refresh); the
    // RPC itself only reads the columns imported_review_log actually has
    // and ignores the rest.
    const newFields = { state: patch.state, due_at: patch.due_at, interval_days: patch.interval_days,
      ease_factor: patch.ease_factor, review_count: patch.review_count, lapse_count: patch.lapse_count };
    const logFields = deck.isOwnCards
      ? { prev_interval_days: card.interval_days ?? 0, new_interval_days: patch.interval_days,
          time_spent_seconds: (Date.now() - cardShownAtRef.current) / 1000 }
      : { deck_id: card.deck_id, prev_state: card.state, prev_interval_days: card.interval_days ?? 0,
          new_interval_days: patch.interval_days, next_due_at: patch.due_at };

    if (userId) {
      enqueueRating(userId, {
        id: ratingId,
        kind: deck.isOwnCards ? 'own_card' : 'imported_card',
        itemId: card.id,
        rating: label,
        reviewedAt: patch.last_reviewed_at,
        newFields,
        logFields,
      });
    }

    // Record the undo entry right away — rate() can no longer fail
    // (nothing here touches the network), so there's no "only after the
    // write is confirmed saved" step left to wait on. Overwrites any
    // earlier entry for this same card outright — exactly right for
    // "rate, Previous, rate again": the second rating's own previousState
    // (captured above, from whatever the card looked like at THIS moment
    // — i.e. already back at its pre-first-rating values, since Previous
    // restores before this can run again) is what matters going forward,
    // not the first rating's now-irrelevant history.
    setActions(a => ({ ...a, [card.id]: { previousState, rating: label, ratedAtIso: patch.last_reviewed_at, ratingId } }));

    // Stage 3 item 8 — "jump to source on a miss." A card graded Again
    // or Hard that came from an AI-added entry pauses here instead of
    // auto-advancing, so there's an actual moment to tap Source before
    // the card is gone. Every other case (Good/Easy, no known source,
    // or not a My Cards session at all) advances exactly as before —
    // zero behaviour change for Imported Decks/Favorites, which never
    // set isOwnCards or source_entry_id in the first place.
    if (deck.isOwnCards && jumpToSourceEnabled && (label === 'again' || label === 'hard') && card.source_entry_id) {
      setMissPause({ sourceEntryId: card.source_entry_id });
    } else {
      advance();
    }
  };

  // Optimistic toggle — flip the local Set immediately (the star reacts
  // this frame), persist in the background via toggleFavorite (which
  // itself takes the CURRENT state rather than re-deriving it — see its
  // own doc comment), and roll the Set back to exactly what it was if the
  // write fails, surfacing why rather than leaving a star that lied.
  const toggleCardFavorite = async () => {
    if (!card) return;
    const wasFavorited = favoriteIds.has(card.id);
    setFavoriteIds(prev => {
      const next = new Set(prev);
      wasFavorited ? next.delete(card.id) : next.add(card.id);
      return next;
    });
    try {
      await favoritesApi.toggleFavorite(card.id, userId, wasFavorited);
    } catch (e) {
      setFavoriteIds(prev => {
        const next = new Set(prev);
        wasFavorited ? next.add(card.id) : next.delete(card.id);
        return next;
      });
      setErr(e.message || 'Could not update favorite');
    }
  };

  // Critical Bug Fix Batch 2 — Previous means "go back to the previous
  // card AND undo the most recent CURRENT-SESSION rating on it," not just
  // "decrement the index." If the card being returned to has no recorded
  // action (never rated this session, or already undone and not re-rated
  // — see rate()'s own comment), this degrades to exactly the old plain
  // navigation: nothing to undo, so nothing happens beyond that.
  //
  // Instant ratings (lib/ratingOutbox.js), section 5's undo choice: if the
  // rating being undone is still sitting in the outbox (never reached the
  // server), drop it outright — zero network call, nothing was ever
  // written server-side to correct. If it already synced, enqueue an
  // undo correction instead (isUndo/undoOf) — the RPC marks that log row
  // undone_at rather than deleting it (log history is never deleted) and
  // restores the card's prior scheduling state via the same staleness-
  // protected UPDATE every other outbox item goes through (its own
  // reviewed_at is "now", always newer than the rating it's undoing, so
  // the restore always applies). Either branch is synchronous and can't
  // fail client-side, which is why Previous no longer has a `restoring`
  // state or an error path here — the local card/action state updates
  // immediately, same as rate() itself.
  const goPrev = () => {
    if (idx === 0) return;
    const targetIdx = idx - 1;
    const target = queue[targetIdx];
    const action = target ? actions[target.id] : null;
    if (!action) { setIdx(targetIdx); setRevealed(false); return; }

    const kind = deck.isOwnCards ? 'own_card' : 'imported_card';
    const stillPending = getPendingRating(userId, kind, target.id);
    if (stillPending && stillPending.id === action.ratingId) {
      dropPendingRating(userId, kind, target.id);
    } else {
      enqueueRating(userId, {
        id: newRatingId(),
        kind,
        itemId: target.id,
        rating: action.rating,
        reviewedAt: new Date().toISOString(),
        newFields: action.previousState,
        logFields: {},
        isUndo: true,
        undoOf: action.ratingId,
      });
    }

    setQueue(q => { const next = [...q]; next[targetIdx] = { ...target, ...action.previousState }; return next; });
    setActions(a => { const next = { ...a }; delete next[target.id]; return next; });
    setIdx(targetIdx);
    setRevealed(false);
  };

  // Exiting mid-session is a deliberate "leave for now", not "abandon my
  // progress" — the persisted session is left in place (subject to its own
  // 24h expiry) so a later "Study" click on this same deck offers to
  // resume it, same as recovering from an actual interruption would. Only
  // an actually-finished session (below) gets cleared: there's nothing
  // left to resume into once every card's been seen.
  // Section 3 safety net — flush whatever's still queued the moment a
  // session is paused, exited, or completed, rather than waiting for the
  // next hide/app-start to catch it. Fire-and-forget, same as every other
  // flushNow call site: nothing here ever awaits it.
  const exit = () => { flushNow(userId); onExit(); };
  const finishedNormally = () => { flushNow(userId); clearSession(userId, deckKey); };

  // Toggling the SAME flag again clears it (0) — same convention Anki
  // itself uses, so "flag this card red" and "unflag it" are the same
  // action on the same button rather than needing a separate clear step.
  const [flagPickerOpen, setFlagPickerOpen] = useState(false);
  const setFlag = async (flag) => {
    if (!card) return;
    const next = card.flag === flag ? 0 : flag;
    setFlagPickerOpen(false);
    try {
      const updated = await api.setCardFlag(card.id, next);
      setQueue(q => { const copy = [...q]; copy[idx] = updated; return copy; });
    } catch (e) {
      setErr(e.message || 'Could not set flag');
    }
  };

  // Keyboard shortcuts — same hook, same bindings, same ← semantics as
  // ReviewQueue.js (the main app's review screen): Space to flip, a/h/g/Enter
  // to rate, ← for plain "previous card" navigation (not gated on having
  // just rated). Called unconditionally, before any of the early returns
  // below, per the rules of hooks — `enabled` covers every state where
  // acting on a keypress wouldn't make sense (still loading, paused, no
  // cards, or the session's already finished). Deliberately NOT gated on
  // full screen — it only changes the layout, not what the screen can do,
  // so keyboard-driven studying keeps working exactly as before in it. It IS gated on the lightbox, per this
  // hook's own doc comment ("disabled while a modal like the image
  // lightbox is open on top of it") — otherwise "a" while just looking at
  // an enlarged image would silently rate the card underneath it.
  const activeCard = queue && idx < queue.length ? queue[idx] : null;
  // Full screen, the same way the Review Queue does it (replaces the old
  // Focus Mode, which only hid a few buttons inside the normal app). Leaves
  // by itself when the session pauses or ends.
  const { fullscreen, enter: enterFullscreen, exit: exitFullscreen, noticeLift } = useStudyFullscreen(!!activeCard && !paused);
  useReviewKeyboard(!!activeCard && !paused && !lightboxSrc && !missPause, {
    flipped: revealed,
    onFlip: () => setRevealed(true),
    onAgain: () => rate('again'),
    onHard: () => rate('hard'),
    onGood: () => rate('good'),
    onEasy: () => rate('easy'),
    onPrev: idx > 0 ? goPrev : undefined,
    numericKeys: !!deck.isOwnCards,
  });

  // Close the flag popup and any open image lightbox whenever the card
  // changes (advance, going back, or a flag was just picked) — neither
  // should ever carry over onto the next card.
  useEffect(() => { setFlagPickerOpen(false); setLightboxSrc(null); }, [card?.id]);

  // Escape is the fallback "get me out" key for the lightbox, the flag
  // popover, and Focus Mode — on top of the explicit close/exit affordance
  // each already has (the popover's is now just "click outside", since it
  // dropped its own inline Close button once it became a real anchored
  // dropdown). Checked in topmost-layer-first order. A plain window
  // listener, not useReviewKeyboard: Escape isn't a review action, and
  // this needs to keep working even while the lightbox has that hook
  // disabled.
  useEffect(() => {
    if (!lightboxSrc && !fullscreen && !flagPickerOpen) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (lightboxSrc) setLightboxSrc(null);
      else if (flagPickerOpen) setFlagPickerOpen(false);
      else exitFullscreen();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxSrc, fullscreen, flagPickerOpen, exitFullscreen]);

  // How much real vertical room this screen actually has — measured, not
  // guessed. height:'100%' looked like it should work (App.js's own shell
  // IS a definite-height flex chain all the way down), but there's one
  // plain, non-flex `<div key={view}>` wrapper in between (App.js's
  // per-destination fade-in wrapper) that resets to auto height, which
  // breaks CSS percentage-height resolution for every view rendered inside
  // it — not just this one, and not something to "fix" by changing that
  // shared wrapper for every other screen that relies on its auto sizing.
  // Measuring via getBoundingClientRect().top sidesteps that break
  // entirely: it doesn't care how many auto-height ancestors sit above it.
  const [availHeight, setAvailHeight] = useState(null);
  const rootRef = useRef(null);
  const measureHeight = useCallback((node) => {
    const el = node || rootRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    // 20px matches the app shell's own bottom padding on desktop — a
    // small, deliberately generous buffer so nothing touches the very
    // edge of the window; harmless if it's a couple px off on mobile.
    setAvailHeight(Math.max(360, window.innerHeight - top - 20));
  }, []);
  const setRootRef = useCallback((node) => { rootRef.current = node; measureHeight(node); }, [measureHeight]);
  useEffect(() => {
    const onResize = () => measureHeight();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [measureHeight]);

  const B = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 16,
    padding: '14px 10px', fontSize: fs(13), fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif' });

  // Explicit "Resume Study?" choice — shown only when there's real
  // progress worth asking about (see resumeChoice's own init above). This
  // is the one place "opening the same deck" is NOT allowed to silently
  // mean "start a new session": the user picks, every time, rather than
  // either always resuming (which would be surprising if they genuinely
  // wanted a fresh pass) or always restarting (the bug this whole batch
  // exists to fix).
  // The paused screen and the "Resume study?" prompt share one card: the
  // deck, where you are, a thin progress bar, and two actions.
  const sessionCard = ({ label, at, total, primary, secondary }) => (
    <div style={{ maxWidth: 440, margin: '72px auto 0', padding: '0 16px', fontFamily: 'Inter,sans-serif' }}>
      <div role="group" aria-label={label} style={{ background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.lg,
        padding: '24px 24px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: FONT.size.sm, color: t.text3 }}>
          <IconPause size={14} /> {label}
        </div>
        <div style={{ fontSize: FONT.size.xl, fontWeight: FONT.weight.semibold, color: t.text, marginTop: 8,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{deck.display_name || 'Study session'}</div>
        <div style={{ fontSize: FONT.size.base, color: t.text3, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
          Card {at} of {total} · your place is saved
        </div>
        <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: t.surface3, overflow: 'hidden', marginTop: 16 }}>
          <div style={{ width: `${Math.round(((at - 1) / Math.max(total, 1)) * 100)}%`, height: '100%', background: t.accent, borderRadius: 2 }} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
          <button type="button" onClick={primary.onClick} className="mb-keep-shape"
            style={{ flex: 1, minHeight: 44, border: 'none', borderRadius: RADIUS.md, background: t.accent, color: '#fff',
              fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, cursor: 'pointer', fontFamily: 'inherit',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <IconPlay size={13} /> {primary.label}
          </button>
          <button type="button" onClick={secondary.onClick} className="mb-keep-shape"
            style={{ flex: 1, minHeight: 44, border: `1px solid ${t.border}`, borderRadius: RADIUS.md, background: 'transparent',
              color: t.text2, fontSize: FONT.size.md, fontWeight: FONT.weight.medium, cursor: 'pointer', fontFamily: 'inherit' }}>
            {secondary.label}
          </button>
        </div>
      </div>
    </div>
  );

  // Explicit "Resume study?" choice — shown only when there's real
  // progress worth asking about (see resumeChoice's own init above). The
  // user picks, every time, rather than either always resuming or always
  // restarting.
  if (resumeChoice === null) return sessionCard({
    label: 'Unfinished session', at: pendingResume.idx + 1, total: pendingResume.cardIds.length,
    primary: { label: 'Resume', onClick: () => setResumeChoice('resume') },
    secondary: { label: 'Start over', onClick: () => { clearSession(userId, deckKey); setResumeChoice('new'); } },
  });

  if (queue === null) return (
    <div style={{ textAlign: 'center', paddingTop: 60, color: t.text4, fontFamily: 'Inter,sans-serif' }}>
      Loading session…
    </div>
  );

  if (paused) return sessionCard({
    label: 'Paused', at: idx + 1, total: queue.length,
    primary: { label: 'Resume', onClick: () => setPaused(false) },
    secondary: { label: 'Exit session', onClick: exit },
  });

  if (!queue.length) return (
    <div style={{ maxWidth: 420, margin: '60px auto 0', textAlign: 'center', fontFamily: 'Inter,sans-serif' }}>
      <div style={{ fontSize: fs(36), marginBottom: 12 }}>🎉</div>
      <div style={{ fontSize: fs(15), color: t.text3, marginBottom: 20 }}>No cards are due in "{deck.display_name}" right now.</div>
      <button onClick={onExit} style={{ ...B(t.surface3, t.text2), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><IconChevronLeft size={16} /> Back to deck</button>
    </div>
  );

  if (idx >= queue.length) {
    finishedNormally();
    return (
      <div style={{ maxWidth: 420, margin: '60px auto 0', textAlign: 'center', fontFamily: 'Inter,sans-serif' }}>
        <div style={{ fontSize: fs(40), marginBottom: 14 }}>✅</div>
        <div style={{ fontSize: fs(16), fontWeight: 700, color: t.text, marginBottom: 6 }}>Session Complete</div>
        <div style={{ fontSize: fs(13), color: t.text3, marginBottom: 22 }}>
          You went through all {queue.length} cards in "{deck.display_name}".
        </div>
        <button onClick={onExit} style={{ ...B(t.accent), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><IconChevronLeft size={16} /> Back to deck</button>
      </div>
    );
  }

  // Small, consistently-sized icon tiles — restrained background + subtle
  // border, not a pill — matching ReviewQueue.js's own toolbar-button
  // treatment (same brightness-filter hover/active trick, reused verbatim
  // below for both themes) rather than inventing a second convention.
  // width/height live in the .mb-ss-iconbtn CSS class (below), not here —
  // inline styles always beat a CSS class for the same property, and the
  // narrow-viewport media queries need to be able to override the tile
  // size without an !important fight. Everything else about a tile stays
  // here since it doesn't need to respond to viewport width.
  const iconBtnStyle = (extra = {}) => ({
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    flexShrink: 0, padding: 0,
    background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 14,
    color: t.text3, cursor: 'pointer', ...extra,
  });

  return (
    // Study canvas: the toolbar/progress-bar/rating-row are all trimmed to
    // their minimum comfortable size specifically so the card gets the
    // majority of the viewport — see the width/height comments below for
    // the two axes that make that concrete, and the .mb-ss-root media rule
    // for the tablet-landscape width bump.
    //
    // Fills exactly the vertical room this screen was actually measured to
    // have (see availHeight/measureHeight above) instead of sizing the card
    // off a fixed vh guess independent of the header/buttons around it. A
    // vh cap either clipped a long card early or, on a short one, left a
    // dead gap below the rating buttons — both symptoms of the card's size
    // not actually being tied to the space it had to work with.
    <div ref={setRootRef} className={`mb-ss-root${fullscreen ? ' mb-ss-fsroot' : ''}`} style={fullscreen
      // Full screen: one layer over the whole app, like the Review Queue's.
      ? { position: 'fixed', inset: 0, zIndex: Z.overlay, background: t.bg, fontFamily: 'Inter,sans-serif',
          display: 'flex', flexDirection: 'column', padding: '0 20px', paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)' }
      : { marginLeft: 'auto', marginRight: 'auto', fontFamily: 'Inter,sans-serif',
          height: availHeight != null ? availHeight : undefined, display: 'flex', flexDirection: 'column',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      <style>{`
        .mb-ss-root { max-width: 1100px; }
        /* Pull the screen up flush against the app header, cancelling the
           shared content area's own top padding (App.js: 20px desktop /
           14px <=768px) instead of just leaving it as dead space above the
           toolbar. Scoped to this one screen via negative margin — not a
           change to that shared padding, which every other screen still
           uses as-is. (Set here, not in the inline style object above:
           inline styles always beat a CSS class for the same property, so
           an inline marginTop would silently block this — same reason
           max-width lives in CSS too, a few lines up.) The header's own
           border-bottom already reads as the section divider, so landing
           flush under it looks deliberate rather than cramped. */
        .mb-ss-root { margin-top: -20px; }
        @media (max-width: 768px) {
          .mb-ss-root { margin-top: -14px; }
        }
        /* Tablet landscape (the primary device) — let the card actually use
           the wide viewport instead of capping at the same width as portrait. */
        @media (min-width: 900px) and (orientation: landscape) {
          .mb-ss-root { max-width: 1500px; }
        }
        /* Full screen: the layer fills the window (the normal-mode width cap
           and the pull-up under the app header don't apply). Narrow screens
           get an icon-only exit and no zoom percentage, as in the Review Queue. */
        .mb-ss-root.mb-ss-fsroot { max-width: none; margin: 0; }
        .mb-ss-fsexit { display: inline-flex; align-items: center; }
        @media (max-width: 600px) { .mb-ss-fs-exitlabel { display: none; } .mb-ss-fsexit { padding: 0 !important; width: 34px !important; justify-content: center; } }
        @media (max-width: 480px) {
          .mb-ss-root.mb-ss-fsroot { padding-left: 12px !important; padding-right: 12px !important; }
          .mb-ss-fsprog { left: -12px !important; right: -12px !important; }
          .mb-ss-fsbar .mb-zoom-pct { display: none; }
          .mb-ss-fsbar .mb-zoom-btn { padding: 0 8px !important; }
        }
        .mb-ss-iconbtn { width: 34px; height: 34px; transition: filter .12s ease, transform .12s ease, background-color .12s ease; }
        .mb-ss-iconbtn:hover:not(:disabled) { filter: brightness(0.97); }
        body.medbook-dark .mb-ss-iconbtn:hover:not(:disabled) { filter: brightness(1.25); }
        .mb-ss-iconbtn:active:not(:disabled) { transform: scale(0.93); }
        /* Toolbar counter fix — root cause of "1 /\n50": this span sat in a
           plain flex row (space-between) with no whiteSpace/flexShrink of
           its own, so once the icon tiles on either side genuinely didn't
           fit the viewport, the browser shrank the LEAST-constrained item —
           this text — by wrapping it, rather than the icon tiles (all
           width:34/flexShrink:0, so they can't shrink at all). nowrap makes
           wrapping impossible outright; flexShrink:0 stops it from being
           compressed below its own content width either. min-width reserves
           room for the widest realistic case ("50 / 50") so the icon groups
           on either side don't visibly shift as the digit count changes
           between single- and double-digit positions. */
        .mb-ss-counter { font-size: 13px; white-space: nowrap; flex-shrink: 0; min-width: 46px; text-align: center; }
        /* Icon-group gaps live in CSS (not inline) for the same reason
           iconbtn's size does — the narrow-viewport rules below need to
           shrink them without an inline-style fight. */
        .mb-ss-icongroup { display: flex; align-items: center; gap: 6px; }
        /* Reclaim just enough room for the counter to comfortably read as
           one unit on real phone widths (320-430px) — tiles and gaps step
           down together rather than any one control disappearing. "Do not
           remove controls" is satisfied by construction: every rule here
           only ever resizes/re-spaces what's already there. */
        @media (max-width: 480px) {
          .mb-ss-iconbtn { width: 32px; height: 32px; }
          .mb-ss-icongroup { gap: 4px; }
          .mb-ss-counter { font-size: 12px; min-width: 42px; }
        }
        @media (max-width: 360px) {
          .mb-ss-iconbtn { width: 29px; height: 29px; }
          .mb-ss-icongroup { gap: 3px; }
        }
        /* Measured (not guessed) against a worst-case toolbar — all 7 icon
           tiles including the image-zoom one, plus a realistic "50 / 50"
           counter, which is wider than its min-width once double digits
           appear on both sides — the 360px tier's own numbers start
           genuinely overflowing the available header width below ~332px
           (an iPhone SE/similar being the real case that hits this, not a
           hypothetical). One more step down closes it with room to spare. */
        @media (max-width: 340px) {
          .mb-ss-iconbtn { width: 27px; height: 27px; }
          .mb-ss-icongroup { gap: 2px; }
        }
        .mb-ss-ratebtn { transition: filter .12s ease; }
        .mb-ss-ratebtn:active:not(:disabled) { filter: brightness(0.92); }
        .mb-ss-showanswer { transition: filter .12s ease, transform .12s ease; }
        .mb-ss-showanswer:hover { filter: brightness(1.04); }
        .mb-ss-showanswer:active { transform: scale(0.99); }
        .mb-ss-flagpop { animation: mb-ss-flagpop-in .12s ease; transform-origin: top left; }
        @keyframes mb-ss-flagpop-in { from { opacity: 0; transform: translateY(-4px) scale(0.97); } to { opacity: 1; transform: none; } }
        /* Batch 2 — Focus Mode's own entrance/exit is the one "mode
           transition" in this screen; animating just this one collapsing
           strip (rather than every element that swaps) is what keeps it
           "extremely subtle" instead of turning into a layout shuffle. */
        .mb-ss-progress-wrap { transition: max-height .2s ease, opacity .15s ease, margin-bottom .2s ease; overflow: hidden; }
        .mb-ss-lightbox { animation: mb-ss-lightbox-in .15s ease; }
        @keyframes mb-ss-lightbox-in { from { opacity: 0; } to { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) {
          .mb-ss-iconbtn, .mb-ss-ratebtn, .mb-ss-showanswer, .mb-ss-progress-wrap { transition: none !important; }
          .mb-ss-lightbox, .mb-ss-flagpop { animation: none !important; }
        }
      `}</style>

      {/* Quiet toolbar — icon-only, consistent 34px tiles. Normally it is
          portaled into App.js's own header bar (#mb-study-toolbar-slot), so
          a study session reuses that row instead of adding a second one. In
          full screen the same controls sit in a slim strip at the top of the
          full-screen layer (like the Review Queue's), with text zoom, an
          "Exit fullscreen" button and the progress line along its bottom. */}
      {(() => {
        const toolbar = (inFs) => (
          <div className={inFs ? 'mb-ss-fsctl' : undefined} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flex: 1, minWidth: 0, gap: 8 }}>
          <>
            <div className="mb-ss-icongroup">
              <button className="mb-ss-iconbtn" onClick={goPrev} disabled={idx === 0}
                title="Previous card" aria-label="Previous card"
                style={iconBtnStyle({ opacity: idx === 0 ? 0.4 : 1, cursor: idx === 0 ? 'default' : 'pointer' })}>
                <IconChevronLeft size={16} />
              </button>
              <button className="mb-ss-iconbtn" onClick={() => { flushNow(userId); setPaused(true); }}
                title="Pause session" aria-label="Pause session" style={iconBtnStyle()}>
                <IconPause size={13} />
              </button>
              {/* Flag/favorite — Imported Decks/Favorites only. `flashcards`
                  has no flag column and no favorites concept at all, so
                  these are simply not shown for a My Cards session rather
                  than wired up against data that doesn't exist. */}
              {!deck.isOwnCards && (
                <>
                  {/* position:relative wrapper makes the color popover a true
                      sub-part of this button — anchored right below/beside it
                      via absolute positioning — instead of a full-width bar
                      down in the content area with no visible connection to
                      what opened it. */}
                  <div style={{ position: 'relative' }}>
                    <button className="mb-ss-iconbtn" onClick={() => setFlagPickerOpen(o => !o)}
                      title={card.flag ? `Flagged: ${FLAG_NAMES[card.flag]}` : 'Flag this card'} aria-label="Flag this card"
                      style={iconBtnStyle({ background: flagPickerOpen ? t.surface3 : t.surface2 })}>
                      {/* 🚩 is a fixed-color emoji glyph — CSS `color` can't tint it, so
                          the current flag color is shown as a separate dot instead. */}
                      <span style={{ position: 'relative', fontSize: fs(14), lineHeight: 1 }}>
                        🚩
                        {card.flag > 0 && (
                          <span style={{ position: 'absolute', right: -3, bottom: -2, width: 6, height: 6,
                            borderRadius: '50%', background: FLAG_COLORS[card.flag], border: `1px solid ${t.surface2}` }} />
                        )}
                      </span>
                    </button>
                    {flagPickerOpen && (
                      <>
                        {/* Full-viewport, invisible, dismiss-on-click — NOT a
                            cosmetic backdrop. A plain "click outside closes it"
                            document listener can't work here: most of the
                            screen is the card's sandboxed iframe, and a click
                            that lands inside an iframe never bubbles out to the
                            parent document at all (separate browsing context —
                            true regardless of sandboxing). This scrim sits
                            between the popover (z-index 20, above it) and
                            everything else, so it's what actually catches
                            "clicked the card to dismiss this" rather than that
                            click silently doing nothing. */}
                        <div onClick={() => setFlagPickerOpen(false)}
                          style={{ position: 'fixed', inset: 0, zIndex: 15 }} />
                        <div className="mb-ss-flagpop" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 20,
                          display: 'flex', alignItems: 'center', gap: 6, padding: '8px 9px',
                          background: t.surface, border: `1px solid ${t.border}`, borderRadius: 16,
                          boxShadow: `0 8px 24px ${t.shadowStrong}`, whiteSpace: 'nowrap' }}>
                          {FLAGS.map(f => (
                            <button key={f} onClick={() => setFlag(f)} title={card.flag === f ? `Clear flag (${FLAG_NAMES[f]})` : FLAG_NAMES[f]}
                              style={{ width: 18, height: 18, borderRadius: '50%', background: FLAG_COLORS[f], padding: 0,
                                border: card.flag === f ? `2px solid ${t.text}` : '2px solid transparent', cursor: 'pointer' }} />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <button className="mb-ss-iconbtn" onClick={toggleCardFavorite}
                    title={favoriteIds.has(card.id) ? 'Remove favorite' : 'Favorite this card'}
                    aria-label={favoriteIds.has(card.id) ? 'Remove favorite' : 'Favorite this card'}
                    style={iconBtnStyle({ color: favoriteIds.has(card.id) ? '#eab308' : t.text3 })}>
                    <IconStar size={14} filled={favoriteIds.has(card.id)} />
                  </button>
                </>
              )}
            </div>
            <span className="mb-ss-counter" style={{ color: t.text3, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {idx + 1} / {queue.length}
            </span>
            <div className="mb-ss-icongroup">
              {sideImages.length > 0 && (
                <button className="mb-ss-iconbtn" onClick={() => setLightboxSrc(sideImages[0])}
                  title="Expand image" aria-label="Expand image" style={iconBtnStyle()}>
                  <IconSearch size={14} />
                </button>
              )}
              {inFs ? (
                <>
                  <ZoomControl />
                  <button className="mb-ss-iconbtn mb-ss-fsexit" onClick={exitFullscreen}
                    title="Exit fullscreen (Esc)" aria-label="Exit fullscreen"
                    style={iconBtnStyle({ width: 'auto', padding: '0 12px', gap: 6, fontSize: fs(13), fontWeight: 600, color: t.text2 })}>
                    <IconMinimize size={14} /> <span className="mb-ss-fs-exitlabel">Exit fullscreen</span>
                  </button>
                </>
              ) : (
                <button className="mb-ss-iconbtn" onClick={enterFullscreen}
                  title="Fullscreen" aria-label="Enter fullscreen" style={iconBtnStyle()}>
                  <IconMaximize size={14} />
                </button>
              )}
              <button className="mb-ss-iconbtn" onClick={exit} title="Exit session" aria-label="Exit session" style={iconBtnStyle()}>
                <IconX size={15} />
              </button>
            </div>
          </>
          </div>
        );
        if (fullscreen) {
          return (
            <div className="mb-ss-fsbar" style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 60, flexShrink: 0,
              borderBottom: `1px solid ${t.border}`, marginBottom: 12 }}>
              {toolbar(true)}
              <div className="mb-ss-fsprog" style={{ position: 'absolute', left: -20, right: -20, bottom: -1, height: 3, background: t.surface3 }}>
                <div style={{ height: '100%', background: t.accent, width: `${(idx / queue.length) * 100}%`, transition: 'width .25s ease' }} />
              </div>
            </div>
          );
        }
        return headerSlot ? createPortal(toolbar(false), headerSlot) : null;
      })()}

      {/* In full screen the progress line runs along the strip instead. */}
      <div className="mb-ss-progress-wrap" style={{ maxHeight: fullscreen ? 0 : 13, opacity: fullscreen ? 0 : 1, marginBottom: fullscreen ? 0 : 10, flexShrink: 0 }}>
        <div style={{ height: 3, background: t.surface3, borderRadius: 3 }}>
          <div style={{ height: '100%', background: t.accent, borderRadius: 3,
            width: `${(idx / queue.length) * 100}%`, transition: 'width .25s ease' }} />
        </div>
      </div>

      {err && <div style={{ background: t.dangerBg, border: `1px solid ${t.dangerBorder}`, borderRadius: 14,
        padding: '10px 14px', fontSize: fs(13), color: t.danger, marginBottom: 10, flexShrink: 0 }}>{err}</div>}

      {card && note && model && (
        // flex:1 + minHeight:0 is what actually lets this claim the leftover
        // space instead of just sizing to its own content — minHeight:0
        // overrides a flex item's default "never shrink below content size",
        // which is what was fighting the fixed vh cap before. This is the
        // hero of the screen — everything above/below it is trimmed
        // specifically so this gets the majority of the viewport.
        <div key={idx} className="mb-slide-next" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
          ...(card.flag ? { borderLeft: `4px solid ${FLAG_COLORS[card.flag]}`, borderRadius: 4, paddingLeft: 10 } : {}) }}>
          <CardRenderer card={card} note={note} model={model} resolvedMedia={resolvedMedia} revealed={revealed} fill />
        </div>
      )}

      {/* My Cards — plain question/answer text, not an Anki note+model.
          Cloze ({{c1::...}}) and recognized bare image URLs now render
          via lib/ownCards/cardText.js's renderOwnCardText (Stage 2 item
          6), which itself runs on the SAME shared cloze engine Imported
          Decks uses (templateRender.js's renderCloze, extended with an
          ord===null mode) — one renderer, not two. The question side is
          never "revealed" (that only applies to the cloze mask on the
          ANSWER — see renderOwnCardText's own comment); the question
          always shows its own cloze-masked form. Text sizes are >=16px
          per the brief ("Study text >= 16px"). */}
      {card && deck.isOwnCards && (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', background: t.surface,
          border: `1px solid ${t.border}`, borderRadius: 18, padding: '22px 20px',
          display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: fs(13), color: t.text3, fontWeight: 600, marginBottom: 10 }}>Question</div>
          <div data-selectable="true" style={{ fontSize: fs(18), fontWeight: 600, color: t.text, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}
            dangerouslySetInnerHTML={{ __html: renderOwnCardText(card.question, false) }} />
          {revealed && (
            <div className="mb-reveal" style={{ marginTop: 22, paddingTop: 18, borderTop: `1px solid ${t.border}` }}>
              <div style={{ fontSize: fs(13), color: t.ok, fontWeight: 600, marginBottom: 10 }}>Answer</div>
              <div data-selectable="true" style={{ fontSize: fs(16.5), color: t.text2, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}
                dangerouslySetInnerHTML={{ __html: renderOwnCardText(card.answer, true) }} />
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: 10, flexShrink: 0,
        ...(fullscreen ? { paddingBottom: noticeLift ? FS_NOTICE_LIFT_PX : 14, transition: 'padding-bottom .3s ease' } : {}) }}>
        {missPause ? (
          // Stage 3 item 8 — paused on a miss. Replaces the rating strip
          // (that grading already happened) with exactly two choices:
          // look at where this card came from, or move on. Nothing here
          // is reachable unless the card that was JUST rated Again/Hard
          // had a source_entry_id — see rate()'s own comment.
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setSourceModalOpen(true)} style={{
              flex: 1, background: t.navActiveBg, border: `1px solid ${t.navActiveBorder}`, color: t.navActiveText,
              borderRadius: 18, padding: '14px 10px', fontSize: fs(14), fontWeight: 700, cursor: 'pointer',
              fontFamily: 'Inter,sans-serif' }}>
              Source
            </button>
            <button onClick={continueAfterMiss} style={{
              flex: 1, background: t.accent, color: '#fff', border: 'none', borderRadius: 18,
              padding: '14px 10px', fontSize: fs(14), fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
              Continue →
            </button>
          </div>
        ) : !revealed ? (
          // Large single tap target — the primary touch action (Phase L4).
          <button onClick={() => setRevealed(true)} className="mb-ss-showanswer" style={{
            width: '100%', background: t.accent, color: '#fff', border: 'none', borderRadius: 18,
            padding: '14px 10px', fontSize: fs(14.5), fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
            Show answer
          </button>
        ) : (
          // The shared rating strip (components/RatingStrip.js) — the same
          // control the Review Queue and system review use.
          <RatingStrip onRate={rate}
            intervals={Object.fromEntries(RATINGS.map(([key]) => [key, intervals?.[key]?.label]))} />
        )}
      </div>

      {/* Image expansion — see cardSideImages()'s comment for why this is a
          card-level "expand" affordance rather than a tap directly on the
          image inside the iframe. Sits outside the toolbar's normal flow
          when open (position:fixed covers the viewport regardless of this
          div's own max-width), so it never competes with or covers the
          card itself — the card isn't even visible underneath it. */}
      {lightboxSrc && (
        <div className="mb-ss-lightbox" onClick={() => setLightboxSrc(null)} role="dialog" aria-modal="true"
          aria-label="Enlarged image" style={{
            position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.88)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-out',
            padding: 'max(16px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(16px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px))',
          }}>
          <button className="mb-ss-iconbtn" onClick={() => setLightboxSrc(null)} title="Close" aria-label="Close enlarged image"
            style={iconBtnStyle({ position: 'absolute', top: 16, right: 16, background: 'rgba(255,255,255,0.12)',
              border: '1px solid rgba(255,255,255,0.25)', color: '#fff' })}>
            <IconX size={16} />
          </button>
          <img src={lightboxSrc} alt="" onClick={(e) => e.stopPropagation()} style={{
            maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 10,
            boxShadow: '0 8px 40px rgba(0,0,0,0.5)', cursor: 'default',
          }} />
        </div>
      )}

      {sourceModalOpen && missPause && (
        <SourceEntryModal t={t} entryId={missPause.sourceEntryId} userId={userId} onClose={() => setSourceModalOpen(false)} />
      )}
    </div>
  );
}
