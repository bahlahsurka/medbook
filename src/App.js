import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { supabase } from './lib/supabase';
import { fetchAllEntries } from './lib/entriesApi';
import { loadSystems, saveSystems, cachedSystems, DEFAULT_SYSTEMS } from './lib/systems';
import { useProfile, loadProfile } from './lib/profile';
import { pendingNames, classifyNames, applyIcons } from './lib/systemIcons/classifySystems';
import { SYS_COLOR } from './lib/constants';
import { useScrollRestore } from './lib/useScrollRestore';
import { useDebouncedValue } from './lib/useDebouncedValue';
import { useStudySession, flushStudySessionNow } from './lib/useStudySession';
import { flushSync } from 'react-dom';
import { usePlaceSync } from './lib/reviewPlaces';
import { retireSession } from './lib/recall/owed';
import { useRatingOutboxSync, mergeOutboxIntoRows } from './lib/ratingOutbox';
import { useServiceWorkerUpdate } from './lib/useServiceWorkerUpdate';
import { useTheme, SPACE, RADIUS, FONT, MOTION, Z, elevation, BREAKPOINT, fs } from './lib/theme';
import { IconMenu, IconX, IconChevronLeft, IconPlus, IconInbox, IconSearch, IconCheck } from './lib/icons';
import { useLocation, useNavigate, useBlocker } from 'react-router-dom';
import { parseAppPath, paths, pathForView, rememberReturnTo, takeReturnTo } from './lib/appRoutes';
import { useBackClose } from './lib/backStack';
import Auth from './components/Auth';
import ZoomControl from './components/ZoomControl';
import { syncZoomFromUser } from './lib/uiZoom';
import { syncFormatOnPasteFromUser } from './lib/autoFormatSetting';
import { syncCardStudyFromUser } from './lib/cardStudySettings';
import AppNavigation from './components/nav/AppNavigation';
import { navLayoutFor } from './lib/navLayout';
import EntryCard from './components/EntryCard';
import AddEntry from './components/AddEntry';
import DetailView from './components/DetailView';
import Dashboard from './components/Dashboard';
import Insights from './components/Insights';
import ProfileOnboarding from './components/profile/ProfileOnboarding';
import ManageSystems from './components/ManageSystems';
import ReviewQueue from './components/ReviewQueue';
import FlashCards from './components/FlashCards';
import Onboarding from './components/Onboarding';
import QuickAdd from './components/QuickAdd';
import SystemReview from './components/SystemReview';
import SystemHome from './components/SystemHome';
import FilterChips from './components/FilterChips';

// The public landing page (and its animation library) is its own chunk:
// signed-in users never download it.
const LandingPage = lazy(() => import('./components/LandingPage'));
import { deleteEntryImages } from './lib/imageUpload';
// Owner-only, so nobody else ever downloads it.
const ProfilePage = lazy(() => import('./components/profile/ProfilePage'));
const OwnerImages = lazy(() => import('./components/OwnerImages'));
const ImageHealth = lazy(() => import('./components/ImageHealth'));
import PendingSyncIndicator from './components/PendingSyncIndicator';
import SharedLink from './components/sharing/SharedLink';
import SharedLinks from './components/sharing/SharedLinks';
import { share, countText } from './lib/sharing/client';
import { parseShareToken, rememberPendingShare, takePendingShare } from './lib/entrySharing';
import ClearInputButton from './components/ClearInputButton';
import { useNewVersionAvailable, holdReload } from './lib/appVersion';

const ONBOARD_KEY = 'medbook_onboarded';
const NAV_PINNED_KEY = 'mb.nav.pinned';

export default function App() {
  const { t, isDark } = useTheme();
  const [session, setSession]         = useState(null);
  // Detect Supabase's password-recovery redirect (#...&type=recovery in the
  // URL). getSession()/onAuthStateChange below will make `session` truthy
  // for a recovery session same as any other sign-in — this flag is what
  // lets the render gate below tell the two apart and route to the
  // password-reset screen instead of straight into the app.
  const [isRecovery] = useState(() =>
    typeof window !== 'undefined' && window.location.hash.includes('type=recovery')
  );
  // Every screen has its own URL (lib/appRoutes.js; React Router, set up in
  // index.js), so Back/Forward step between screens instead of leaving the
  // app, and a refresh or a shared link reopens the same screen. The public
  // landing page lives at "/" for a signed-out visitor.
  const location = useLocation();
  const routerNavigate = useNavigate();
  const pathname = location.pathname;
  const route = useMemo(() => parseAppPath(pathname), [pathname]);
  // A shared-entry link (/s/<token>): remembered right away so it survives
  // signing in (Google's sign-in returns to the site root).
  useState(() => {
    const token = typeof window !== 'undefined' ? parseShareToken(window.location.pathname) : null;
    if (token) rememberPendingShare(token);
    return token;
  });
  const [shareToken, setShareToken] = useState(null);
  // Landing page CTAs ("Get Started", nav "Sign In") go through this rather
  // than a plain full navigation — keeps the SPA's already-loaded JS/session
  // state intact instead of forcing a fresh page load just to reach Auth.
  // True for the brief moment between a landing-page CTA click and the
  // actual navigation — lets the landing page fade/lift out instead of
  // being yanked away the instant Auth mounts underneath it.
  const [leavingLanding, setLeavingLanding] = useState(false);
  const goToApp = useCallback(() => {
    const swap = () => {
      routerNavigate('/app');
      setLeavingLanding(false);
    };
    let reduced = false;
    try { reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch {}
    if (reduced) { swap(); return; }
    setLeavingLanding(true);
    setTimeout(swap, 220); // matches the exit transition duration below
  }, [routerNavigate]);
  const [authLoading, setAL]          = useState(true);
  const [entries, setEntries]         = useState({});
  const [fetching, setFetching]       = useState(false);
  const [fetchErr, setFetchErr]       = useState('');
  // The screen, system and entry on show all come from the URL. `view` keeps
  // the app's existing names ('stats' is the Dashboard, the default; 'list'
  // a system's entries; 'detail' one entry; 'cards' Flashcards).
  const view = ['root', 'unknown', 'share'].includes(route.view) ? 'stats' : route.view;
  const entryById = useMemo(() => {
    const m = new Map();
    Object.values(entries).forEach(list => list.forEach(e => m.set(String(e.id), e)));
    return m;
  }, [entries]);
  const selected = route.entryId ? (entryById.get(String(route.entryId)) || null) : null;
  // The system the user is "in": the one in the URL, the open entry's, or
  // (on screens without one) the last one visited — what Quick add and the
  // header fall back to, as before.
  const [lastSystem, setLastSystem]   = useState('Internal Medicine');
  const routeSystem = route.system || selected?.system || null;
  useEffect(() => { if (routeSystem) setLastSystem(routeSystem); }, [routeSystem]);
  const activeSystem = routeSystem || lastSystem;
  // A click that should land in one system's due queue (Dashboard/Insights
  // rows) carries that system in the history entry's state; ReviewQueue
  // reads it once on mount (its initialFilterSystem effect) and App then
  // clears it, so returning to /review later doesn't start it again.
  const reviewFilterSystem = view === 'review' ? (location.state?.reviewSystem || '') : '';
  // My Profile's "Start today's N" hands over exact notes, in order, the same way.
  const profileDay = view === 'profile' ? location.state?.day : undefined; // a day tapped on the Dashboard
  const reviewIds = view === 'review' ? (location.state?.reviewIds || null) : null;
  // Navigation (components/nav/AppNavigation.js). Its presentation follows
  // the window's real width (lib/navLayout.js): a drawer on phones, an icon
  // rail plus an overlay panel on tablets and narrow laptops, and a rail plus
  // a docked panel on wide screens. `sidebarOpen` is whether the expanded
  // panel is open. It starts closed (the rail is always there), except a
  // panel the user pinned open on a wide screen, which stays docked.
  const [vw, setVw]                   = useState(() => window.innerWidth);
  const [vh, setVh]                   = useState(() => window.innerHeight);
  const navLayout                     = useMemo(() => navLayoutFor(vw), [vw]);
  const [navPinned, setNavPinnedRaw]  = useState(() => {
    try { return localStorage.getItem(NAV_PINNED_KEY) === '1'; } catch { return false; }
  });
  const setNavPinned = useCallback((v) => {
    setNavPinnedRaw(v);
    try { localStorage.setItem(NAV_PINNED_KEY, v ? '1' : '0'); } catch { /* storage unavailable */ }
  }, []);
  const [sidebarOpen, setSB]          = useState(() => navPinned && navLayoutFor(window.innerWidth).push);
  // Every navigation closes the expanded panel, unless it's pinned open
  // beside the content. Refs so the callbacks below don't churn.
  const navKeepOpenRef = useRef(false);
  navKeepOpenRef.current = navPinned && navLayout.push;
  const closeNavAfterNavigate = useCallback(() => { if (!navKeepOpenRef.current) setSB(false); }, []);
  const [isMobile, setMobile]         = useState(window.innerWidth <= BREAKPOINT.mobile);
  const [search, setSearch]           = useState('');
  const [globalSearch, setGS]         = useState('');
  // Batch 5: lightweight client-side filters layered on top of search —
  // shared between the per-system list and Global Search (one consistent
  // lens rather than two independent ones), same reset-on-system-switch
  // behavior `search` already has (see `navigate` below).
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [pinnedOnly, setPinnedOnly]   = useState(false);
  const [toast, setToast]             = useState(null);
  const [userSystems, setUS]          = useState(DEFAULT_SYSTEMS);
  const [systemsLoaded, setSysLoaded] = useState(false);
  // True once the list came from the server (not the cache or defaults).
  // Saving is only safe then: otherwise a save would overwrite the real list.
  const [systemsSynced, setSysSynced] = useState(false);
  const [showManage, setManage]       = useState(false);
  const [showOnboard, setOnboard]     = useState(false);
  // Profile onboarding: 'new' (first run, with suggested systems) or 'existing'.
  const [profileSetup, setProfileSetup] = useState('');
  const [entriesLoaded, setEntriesLoaded] = useState(false);
  const [noSavedSystems, setNoSavedSystems] = useState(false);
  const { status: profileStatus, profile } = useProfile();
  const [showQuickAdd, setQuickAdd]   = useState(false);
  const [showSysReview, setSysReview] = useState(false);
  const [selected2, setSelected2]     = useState(new Set());
  const [bulkMode, setBulkMode]       = useState(false);
  // The System page's Select/Done toggle. Leaving select mode drops the
  // selection, as every other way out of it does, so a later Select starts
  // fresh instead of silently carrying old picks into the next bulk action.
  const toggleBulkMode = useCallback((v) => {
    const next = typeof v === 'function' ? v(bulkMode) : v;
    setBulkMode(next);
    if (!next) setSelected2(new Set());
  }, [bulkMode]);

  const toastRef  = useRef();
  const importRef = useRef();

  // Scroll restoration
  const { scrollRef, saveScroll, restoreScroll } = useScrollRestore();

  // Study Time (Insights) — tracks TOTAL app usage time, not just time on
  // specific "study" screens. Previously this was wired up per-screen
  // (DetailView while viewing an entry, ReviewQueue during an active
  // review, FlashCards while flipping through cards), which undercounted:
  // adding entries, browsing the dashboard/lists, searching, and managing
  // systems all counted as zero. Hoisting the single source of truth here
  // means "active" is just "signed in and the tab is in front of you" —
  // the hook's own visibilitychange/pagehide/heartbeat handling already
  // takes care of pausing while backgrounded and persisting periodically.
  useStudySession(!!session && !isRecovery, session?.user?.id, 'app', session?.access_token);
  useRatingOutboxSync(!!session && !isRecovery, session?.user?.id, session?.access_token);
  // A review carried on from another device: bring the notes it rated up to
  // date first (at once, so the review screen resumes with them).
  const placeUser = session?.user?.id;
  const placeOptions = useMemo(() => ({
    retire: retireSession,
    refresh: async (ids) => {
      const rows = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase.from('entries').select('*').in('id', ids.slice(i, i + 100));
        if (error) throw error;
        rows.push(...data);
      }
      const fresh = new Map(mergeOutboxIntoRows(placeUser, 'entry', rows, 'id').map(r => [r.id, r]));
      flushSync(() => setEntries(prev => Object.fromEntries(Object.entries(prev).map(([sys, list]) => [sys, list.map(e => fresh.get(e.id) || e)]))));
    },
  }), [placeUser]);
  usePlaceSync(!!session && !isRecovery && entriesLoaded, session?.user?.id, placeOptions);

  // A new deployed version has finished installing in the background (see
  // lib/useServiceWorkerUpdate.js's own comment for why this matters for a
  // long-lived study session). Deliberately a separate, persistent banner
  // rather than the auto-dismissing `toast` below — "tap to reload" needs
  // to stay on screen until acted on, not vanish after 3.5s.
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  useServiceWorkerUpdate(useCallback(() => setSwUpdateReady(true), []));

  // Resize
  useEffect(() => {
    // NOTE: this used to also force the sidebar back open on any resize past
    // 768px (`if (window.innerWidth > 768) setSB(true)`). On a tablet, the
    // on-screen keyboard opening/closing, orientation nuances, and browser
    // chrome show/hide can all fire a resize event — so that line was
    // reopening the sidebar after essentially any input, overriding an
    // explicit close. The sidebar is now ONLY opened by the hamburger button.
    // Phones fire resize while scrolling (the browser bar collapses and
    // expands). Re-rendering the whole app for that stuttered the scroll,
    // so small height-only changes are ignored.
    const fn = () => {
      setVw(window.innerWidth);
      const touch = window.matchMedia?.('(any-pointer: coarse)').matches;
      setVh(prev => (!touch || Math.abs(window.innerHeight - prev) > 150 ? window.innerHeight : prev));
      setMobile(window.innerWidth <= BREAKPOINT.mobile);
    };
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  }, []);

  // Auth
  useEffect(() => {
    (async () => {
      // OAuth return handling. Modern Supabase uses the PKCE flow, where
      // Google sends the user back with "?code=..." that must be EXCHANGED
      // for a session — an async step. Calling getSession() immediately can
      // win that race and return null, leaving the user apparently signed
      // out despite having just authenticated successfully. So we complete
      // the exchange explicitly first.
      try {
        const url = new URL(window.location.href);
        const code = url.searchParams.get('code');
        const hasImplicitToken = window.location.hash.includes('access_token');

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) console.error('[auth] code exchange failed:', error.message);
          // Clean the code out of the URL so a refresh can't retry a
          // single-use code (which would error).
          routerNavigate(window.location.pathname, { replace: true });
        } else if (hasImplicitToken) {
          // Older implicit flow: the client picks this up itself, but give
          // it a moment to finish before we read the session.
          await new Promise(r => setTimeout(r, 100));
          routerNavigate(window.location.pathname, { replace: true });
        }
      } catch (e) {
        console.error('[auth] OAuth return handling error:', e);
      }

      const { data: { session } } = await supabase.auth.getSession();
      setSession(session);
      setAL(false);
    })();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  // Text zoom follows the account: adopt the zoom saved on the user's
  // profile whenever the signed-in user (or their metadata) changes.
  useEffect(() => { syncZoomFromUser(session?.user); }, [session]);
  useEffect(() => { syncCardStudyFromUser(session?.user); }, [session]);
  useEffect(() => { syncFormatOnPasteFromUser(session?.user); }, [session]);

  // A signed-in visitor should never be sitting on "/" — the render check
  // below already guarantees an active session skips the public landing
  // page regardless of pathname, but the PWA's start_url is "/" (see
  // public/manifest.json), so every relaunch of an installed/bookmarked
  // MedBook briefly arrives there. Swap the URL itself over to "/app" once
  // we know who's signed in, so the address bar (and browser back-button
  // history) match what's actually on screen instead of quietly diverging
  // from it — a repeated visitor is never one accidental Back tap away
  // from landing back on the marketing page.
  //
  // "/" and the old "/app" both become "/dashboard" — or, after a signed-out
  // deep link sent the visitor through sign-in (Google and the reset email
  // both return to the site root), the screen they originally asked for.
  // Unknown paths fall back to the Dashboard too.
  const rootRedirectedRef = useRef(null);
  useEffect(() => {
    // The password-recovery screen owns the URL (its #type=recovery marker)
    // until the new password is set; leave it alone.
    if (authLoading || isRecovery) return;
    if (!session) {
      // Remember where a signed-out visitor was headed, for after sign-in.
      // Arriving on the landing page instead starts afresh.
      if (route.view === 'root' && !location.search) takeReturnTo();
      else if (!isRecovery) rememberReturnTo(pathname + location.search);
      return;
    }
    if (route.view === 'root' || route.alias) {
      // Once per history entry: a session re-emitted before the redirect
      // has landed must not redirect again (and lose the return path).
      if (rootRedirectedRef.current === location.key) return;
      rootRedirectedRef.current = location.key;
      routerNavigate(takeReturnTo() || paths.dashboard(), { replace: true });
      return;
    }
    takeReturnTo(); // signed in on the page itself: nothing left to return to
    if (route.view === 'unknown') routerNavigate(paths.dashboard(), { replace: true });
  }, [authLoading, session, pathname]);

  // Stable identity for "who's signed in", used instead of the raw `session`
  // object below. Supabase's client automatically re-validates the session
  // and re-emits a SIGNED_IN auth event every time the tab/PWA regains
  // visibility — even after being backgrounded for just a second or two
  // (GoTrueClient's _onVisibilityChanged -> _recoverAndRefresh; this is
  // intentional upstream behavior, not a bug in it). Each re-emission hands
  // App.js a brand-new `session` object with identical data, so an effect
  // keyed on `[session]` used to re-fire on every app-switch/minimize/
  // notification-glance — re-fetching every system and every entry from
  // scratch and swapping the whole in-memory dataset out from under
  // whatever the user was looking at. The signed-in user practically never
  // changes on a mere re-emission, so keying these effects on their stable
  // id instead of the object reference fixes the unwanted refetch at the
  // root, without touching Supabase's own revalidation behavior at all.
  const userId = session?.user?.id;

  // Load systems from Supabase
  useEffect(() => {
    if (!userId) return;
    let cancelled = false, timer = null, tries = 0;
    setSysSynced(false);
    // Show the last known list straight away so a slow or offline start
    // still has the user's own systems, then confirm from the server.
    const cached = cachedSystems(userId);
    if (cached) { setUS(cached); setSysLoaded(true); }
    const attempt = () => {
      clearTimeout(timer);
      loadSystems(userId).then(sys => {
        if (cancelled) return;
        setUS(sys); setSysLoaded(true); setSysSynced(true);
        setNoSavedSystems(sys === DEFAULT_SYSTEMS); // no row yet: nothing of the user's own to protect
        window.removeEventListener('online', attempt);
        if (!localStorage.getItem(ONBOARD_KEY)) setOnboard(true);
      }).catch(() => {
        if (cancelled) return;
        setSysLoaded(true); // entries can still load; saving stays blocked
        tries += 1;
        timer = setTimeout(attempt, Math.min(30000, 1500 * 2 ** Math.min(tries, 5)));
      });
    };
    window.addEventListener('online', attempt);
    attempt();
    return () => { cancelled = true; clearTimeout(timer); window.removeEventListener('online', attempt); };
  }, [userId]);

  // Load entries
  const loadEntries = useCallback(async (uid, systems) => {
    if (!uid) { setEntries({}); return; }
    setFetching(true); setFetchErr('');
    try {
      const { data, error } = await fetchAllEntries(uid);
      if (error) throw error;
      // Instant ratings (lib/ratingOutbox.js) — a rating made just before a
      // reload/kill may still be sitting in the local outbox, unsynced.
      // Without this overlay, this fresh fetch would show that card as if
      // it had never been rated until the background flush catches up —
      // section 5's "reads must include unsynced ratings," applied at the
      // one place entries are loaded from scratch (every other place
      // `entries` state changes already goes through onReviewed/setEntries
      // directly, which is already up to date in memory).
      const merged = mergeOutboxIntoRows(uid, 'entry', data || [], 'id');
      const g = {};
      (systems || DEFAULT_SYSTEMS).forEach(s => { g[s.name] = []; });
      merged.forEach(e => {
        if (!g[e.system]) g[e.system] = [];
        g[e.system].push(e);
      });
      setEntries(g); setEntriesLoaded(true);
    } catch(e) { setFetchErr(e.message || 'Could not load entries'); }
    setFetching(false);
  }, []);

  useEffect(() => {
    if (userId && systemsLoaded) loadEntries(userId, userSystems);
  }, [userId, systemsLoaded]);

  // Notes that couldn't load are fetched again once there's a connection.
  useEffect(() => {
    if (!fetchErr || !userId) return undefined;
    const again = () => loadEntries(userId, userSystems);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [fetchErr, userId, userSystems, loadEntries]);

  // Profile (private, lib/profile.js) and first-run questions. A NEW user is
  // one we're sure about: the account is days old, everything loaded, and
  // there's no profile, no saved systems and no entries. Anyone else is asked
  // by the Dashboard's dismissible card instead.
  useEffect(() => { loadProfile(userId || null); setEntriesLoaded(false); }, [userId]);
  const userSince = session?.user?.created_at;
  useEffect(() => {
    if (profileStatus !== 'ready' || profile || !systemsSynced || !noSavedSystems || !entriesLoaded || route.view === 'share') return;
    if (Date.now() - new Date(userSince).getTime() > 7 * 86400000) return;
    if (Object.values(entries).some(l => l.length)) return;
    setProfileSetup(s => s || 'new');
  }, [profileStatus, profile, systemsSynced, noSavedSystems, entriesLoaded, entries, userSince, route.view]);

  const showToast = useCallback((msg, type = 'ok') => {
    // `id` gives each toast a distinct key so the enter animation replays
    // even if one fires again before the previous one's timeout clears —
    // without it, React would just update the same DOM node in place and
    // the mount-triggered animation wouldn't re-fire.
    // The pill shows its own check/warning icon, so a trailing ✓ in the
    // message is dropped. Warnings stay up a little longer to be read.
    const ms = type === 'ok' ? 3500 : 5500;
    setToast({ msg: String(msg).replace(/\s*✓\s*$/, ''), type, id: Date.now(), ms });
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), ms);
  }, []);

  // ── Moving between screens ────────────────────────────────────────────
  // go() adds a history entry (remembering where it came from, so a screen's
  // own Back button can step back instead of piling up entries). Leaving
  // from inside an overlay (the drawer, a modal) replaces the overlay's own
  // history entry instead, so Back afterwards skips the closed overlay.
  const overlayDepth = Array.isArray(location.state?.mbOverlays) ? location.state.mbOverlays.length : 0;
  const go = useCallback((to, { replace = false, state } = {}) => {
    const here = location.pathname + location.search;
    if (to === here && !state) return;
    const viaOverlay = overlayDepth > 0;
    routerNavigate(to, {
      replace: replace || viaOverlay,
      state: { ...(state || {}), from: (replace && !viaOverlay) ? location.state?.from : here },
    });
  }, [location, routerNavigate, overlayDepth]);
  // A screen's own "back to X": step back in history when that's where we
  // came from (so Back/Forward stay in order), otherwise swap this screen for
  // X — e.g. an entry opened straight from a link goes to its system page.
  const returnTo = useCallback((to) => {
    if (location.pathname === to) return;
    if (location.state?.from === to) routerNavigate(-(1 + overlayDepth));
    else routerNavigate(to, { replace: true, state: { from: location.state?.from } });
  }, [location, routerNavigate, overlayDepth]);

  // Navigation — save scroll before leaving list, restore when returning
  const openEntry = useCallback((entry) => {
    if (view === 'list') saveScroll(activeSystem);
    go(paths.entry(entry.id));
    closeNavAfterNavigate();
  }, [view, activeSystem, saveScroll, closeNavAfterNavigate, go]);

  // Set by DetailView while an entry edit has unsaved changes (see its own
  // onDirtyChange comment). The sidebar and every other navigation trigger
  // stay rendered/clickable the whole time editing is open — without this,
  // clicking a different system or screen mid-edit silently discarded
  // every change. Guarded centrally here (navigate/switchView), rather
  // than at each of their many call sites, since those two functions are
  // the actual choke point every "go somewhere else" action already routes
  // through.
  const [hasUnsavedEdit, setHasUnsavedEdit] = useState(false);
  // Set once the user has already confirmed discarding, so the history
  // blocker below doesn't ask a second time for the same navigation.
  const discardConfirmedRef = useRef(false);
  useEffect(() => { if (hasUnsavedEdit) discardConfirmedRef.current = false; }, [hasUnsavedEdit]);
  const confirmDiscardEdit = useCallback(() => {
    if (!hasUnsavedEdit) return true;
    if (!window.confirm('Discard unsaved changes to this entry?')) return false;
    discardConfirmedRef.current = true;
    setHasUnsavedEdit(false);
    return true;
  }, [hasUnsavedEdit]);

  // The same guard for Back/Forward (and any other route change): leaving
  // an entry mid-edit asks first. Overlay entries on the same URL never ask.
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }) => {
    if (!hasUnsavedEdit || currentLocation.pathname === nextLocation.pathname) return false;
    if (discardConfirmedRef.current) { discardConfirmedRef.current = false; return false; }
    return true;
  }, [hasUnsavedEdit]));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Discard unsaved changes to this entry?')) { setHasUnsavedEdit(false); blocker.proceed(); }
    else blocker.reset();
  }, [blocker]);

  const backToList = useCallback(() => {
    if (!confirmDiscardEdit()) return;
    returnTo(paths.system(activeSystem));
  }, [activeSystem, confirmDiscardEdit, returnTo]);

  // Back on an entry (any way: its own button, the browser, the phone's
  // gesture) puts the system list back where it was scrolled to.
  // restoreScroll already waits for layout via requestAnimationFrame.
  const prevViewRef = useRef(view);
  useEffect(() => {
    if (prevViewRef.current === 'detail' && view === 'list') restoreScroll(activeSystem);
    prevViewRef.current = view;
  }, [view]);

  const navigate = useCallback((sys, v = 'list') => {
    if (!confirmDiscardEdit()) return;
    go(pathForView(v, { system: sys }));
    setSearch('');
    setDifficultyFilter('All'); setPinnedOnly(false);
    setBulkMode(false); setSelected2(new Set());
    closeNavAfterNavigate();
  }, [confirmDiscardEdit, closeNavAfterNavigate, go]);

  const switchView = useCallback((v, state) => {
    if (!confirmDiscardEdit()) return;
    go(pathForView(v, { system: activeSystem }), { state });
    setBulkMode(false); setSelected2(new Set());
    closeNavAfterNavigate();
  }, [confirmDiscardEdit, closeNavAfterNavigate, go, activeSystem]);
  const reviewSystem = useCallback((sys) => switchView('review', { reviewSystem: sys }), [switchView]);
  // For screens that know a note only by its id (My Profile).
  const openEntryById = (id) => { const e = entryById.get(String(id)); if (e) openEntry(e); else showToast(fetchErr ? 'Your notes couldn’t load. Check your connection.' : 'This entry is no longer available', 'warn'); };
  const startReviewOf = (ids) => {
    const have = ids.filter(id => entryById.has(String(id)));
    if (have.length) switchView('review', { reviewIds: have });
    else showToast(fetchErr ? 'Your notes couldn’t load. Check your connection.' : 'Your notes are still loading. Try again in a moment.', 'warn');
  };


  // Entry handlers
  const onSaved = useCallback((saved) => {
    const arr = Array.isArray(saved) ? saved : [saved];
    setEntries(prev => {
      const next = { ...prev };
      arr.forEach(e => { next[e.system] = [e, ...(next[e.system] || [])]; });
      return next;
    });
    returnTo(paths.system(activeSystem));
    showToast(arr.length > 1 ? `Saved to ${arr.length} systems ✓` : 'Entry saved ✓');
  }, [showToast, returnTo, activeSystem]);

  const onDeleted = useCallback((id, system) => {
    setEntries(prev => ({ ...prev, [system]: (prev[system]||[]).filter(e=>e.id!==id) }));
    backToList();
    showToast('Entry deleted', 'warn');
  }, [showToast, backToList]);

  const onUpdated = useCallback((updated) => {
    setEntries(prev => ({
      ...prev,
      [updated.system]: (prev[updated.system]||[]).map(e=>e.id===updated.id?updated:e)
    }));
    // The open entry is read from `entries` by its id in the URL, so it
    // refreshes by itself — and a generation that finishes after the user
    // moved on can't pull them back to it.
  }, []);

  // One entry moved to another system from its own page: out of the old
  // system's list, onto the top of the new one's.
  const onMoved = useCallback((updated, fromSystem) => {
    setEntries(prev => ({
      ...prev,
      [fromSystem]: (prev[fromSystem]||[]).filter(e=>e.id!==updated.id),
      [updated.system]: [updated, ...(prev[updated.system]||[]).filter(e=>e.id!==updated.id)],
    }));
    showToast(`Moved to ${updated.system} ✓`);
  }, [showToast]);

  // Field patches for an entry's copies in other systems (DetailView shares
  // AI results across copies); never changes which entry is open.
  const onCopiesUpdated = useCallback((patches) => {
    setEntries(prev => {
      const next = { ...prev };
      for (const { id, system, fields } of patches) {
        if (!next[system]) continue;
        next[system] = next[system].map(e => (e.id === id ? { ...e, ...fields } : e));
      }
      return next;
    });
  }, []);

  // ── Shared-entry links ─────────────────────────────────────────────────
  // Opened once signed in and the notebook has loaded (an own-entry link
  // opens that entry, which needs the loaded list).
  const entriesReady = systemsLoaded && !fetching && Object.keys(entries).length > 0;
  useEffect(() => {
    if (!session || !entriesReady || shareToken) return;
    const token = takePendingShare();
    if (!token) return;
    setShareToken(token);
    if (window.location.pathname.startsWith('/s/')) routerNavigate(paths.dashboard(), { replace: true });
  }, [session, entriesReady, shareToken, routerNavigate]);

  // An /entry/:id link to an entry that no longer exists: say so and go to
  // the Dashboard rather than leaving a blank screen.
  useEffect(() => {
    if (!entriesReady || route.view !== 'detail' || selected) return;
    showToast('This entry is no longer available', 'warn');
    routerNavigate(paths.dashboard(), { replace: true });
  }, [entriesReady, route.view, selected]);

  // /systems opens the Dashboard with the Systems Explorer on top of it.
  // (Opened once the URL has become /dashboard, so the explorer's own
  // history entry sits on top of the Dashboard's.)
  const [explorerSignal, setExplorerSignal] = useState(0);
  const explorerPendingRef = useRef(false);
  useEffect(() => {
    if (!session) return;
    if (route.explorer) {
      explorerPendingRef.current = true;
      routerNavigate(paths.dashboard(), { replace: true });
    } else if (explorerPendingRef.current && route.view === 'stats') {
      explorerPendingRef.current = false;
      setExplorerSignal(n => n + 1);
    }
  }, [session, pathname]);

  // The review-system hand-off (see reviewFilterSystem) is used once.
  useEffect(() => {
    if (!location.state?.reviewSystem && !location.state?.reviewIds) return;
    const { reviewSystem: _used, reviewIds: _ids, ...rest } = location.state;
    routerNavigate(location.pathname + location.search, { replace: true, state: rest });
  }, [location.key]);

  const [showLinks, setShowLinks] = useState(false);
  // A link's content just added: { token, path, text }. Undo shows on the screen it opened.
  const [added, setAdded] = useState(null);
  const reloadLibrary = useCallback(async () => {
    const systems = await loadSystems(userId).catch(() => null);
    if (systems) setUS(systems);
    await loadEntries(userId, systems || userSystems);
  }, [userId, userSystems, loadEntries]);
  const closeShare = useCallback((changed) => { setShareToken(null); if (changed === true) reloadLibrary(); }, [reloadLibrary]);
  const onShareAdded = useCallback(async (result) => {
    await reloadLibrary();
    const token = shareToken;
    setShareToken(null);
    const path = result.entries ? paths.system(result.system) : result.system ? paths.cards.folder(result.system) : paths.cards.home();
    routerNavigate(path);
    if (!result.added) { showToast('Everything in this link is already in your library'); return; }
    setAdded({ token, path, text: `Added ${countText(result)}${result.lostImages ? `. ${result.lostImages} image${result.lostImages === 1 ? ' was' : 's were'} already gone` : ''}` });
  }, [shareToken, reloadLibrary, routerNavigate, showToast]);
  const onShareUndone = useCallback(async ({ entries: gone, cards, kept }) => {
    setShareToken(null); setAdded(null);
    routerNavigate(paths.dashboard());
    await reloadLibrary();
    showToast(`Removed ${countText({ entries: gone, cards })}${kept ? `. Kept ${kept} you had already used` : ''}`);
  }, [reloadLibrary, routerNavigate, showToast]);
  const undoAdded = async () => {
    const { token } = added;
    setAdded(a => ({ ...a, busy: true }));
    try { await onShareUndone(await share('undo', { token })); }
    catch (e) { setAdded(a => a && { ...a, busy: false }); showToast(e.message, 'err'); }
  };
  const openOwnShared = useCallback((entryId) => {
    setShareToken(null);
    const own = Object.values(entries).flat().find(e => e.id === entryId);
    if (own) openEntry(own);
    else showToast('This entry is no longer available', 'warn');
  }, [entries, openEntry, showToast]);
  const onSharedSaved = useCallback(({ entry, systems, addedSystem, failedImages, failedDiagrams }) => {
    setShareToken(null);
    if (addedSystem) setUS(systems);
    setEntries(prev => ({ ...prev, [entry.system]: [entry, ...(prev[entry.system] || [])] }));
    openEntry(entry);
    const missed = [
      failedImages ? `${failedImages} image${failedImages !== 1 ? 's' : ''}` : '',
      failedDiagrams ? `${failedDiagrams} diagram${failedDiagrams !== 1 ? 's' : ''}` : '',
    ].filter(Boolean);
    showToast(missed.length ? `Saved to ${entry.system} · ${missed.join(' and ')} couldn't be copied` : `Saved to ${entry.system} ✓`,
      missed.length ? 'warn' : 'ok');
  }, [openEntry, showToast]);

  const onReviewed = useCallback((updated) => {
    setEntries(prev => ({
      ...prev,
      [updated.system]: (prev[updated.system]||[]).map(e=>e.id===updated.id?updated:e)
    }));
  }, []);

  // Bulk handlers
  const toggleSelect = useCallback((id) => {
    setSelected2(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  // Stable callback so memoised cards don't re-render: enter bulk mode + select.
  const startBulk = useCallback((id) => {
    setBulkMode(true);
    setSelected2(prev => new Set(prev).add(id));
  }, []);

  const bulkDelete = useCallback(async () => {
    if (!window.confirm(`Delete ${selected2.size} entr${selected2.size===1?'y':'ies'}?`)) return;
    const ids = [...selected2];
    // Collect the images before the rows disappear, to mark them as trash.
    const imgs = Object.values(entries).flat()
      .filter(e => ids.includes(e.id))
      .flatMap(e => e.images || []);
    const { error } = await supabase.from('entries').delete().in('id', ids);
    if (error) { showToast('Delete failed: '+error.message, 'err'); return; }
    deleteEntryImages(imgs);
    setEntries(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(sys => { next[sys] = next[sys].filter(e=>!ids.includes(e.id)); });
      return next;
    });
    setBulkMode(false); setSelected2(new Set());
    showToast(`Deleted ${ids.length} entr${ids.length===1?'y':'ies'}`, 'warn');
  }, [selected2, entries, showToast]);

  const bulkPin = useCallback(async (pin) => {
    const ids = [...selected2];
    const { error } = await supabase.from('entries').update({ pinned: pin }).in('id', ids);
    if (error) { showToast('Failed: '+error.message, 'err'); return; }
    setEntries(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(sys => {
        next[sys] = next[sys].map(e=>ids.includes(e.id)?{...e,pinned:pin}:e);
      });
      return next;
    });
    setBulkMode(false); setSelected2(new Set());
    showToast(`${pin?'Pinned':'Unpinned'} ${ids.length} entr${ids.length===1?'y':'ies'} ✓`);
  }, [selected2, showToast]);

  const bulkMove = useCallback(async (targetSystem) => {
    const ids = [...selected2];
    const { error } = await supabase.from('entries').update({ system: targetSystem }).in('id', ids);
    if (error) { showToast('Move failed: '+error.message, 'err'); return; }
    setEntries(prev => {
      const next = { ...prev };
      const moved = [];
      Object.keys(next).forEach(sys => {
        const keep=[], mv=[];
        next[sys].forEach(e => ids.includes(e.id) ? mv.push({...e,system:targetSystem}) : keep.push(e));
        next[sys]=keep; moved.push(...mv);
      });
      if (!next[targetSystem]) next[targetSystem]=[];
      next[targetSystem]=[...moved,...next[targetSystem]];
      return next;
    });
    setBulkMode(false); setSelected2(new Set());
    showToast(`Moved to ${targetSystem} ✓`);
  }, [selected2, showToast]);

  // Systems
  // Manage systems saves every change as it happens. Throws on failure so
  // the dialog can show it and roll back.
  const persistSystems = useCallback(async (list, rename = null) => {
    if (!systemsSynced) throw new Error("Your systems are still loading. Check your connection and try again.");
    if (rename) {
      // Move the entries first, so a failure leaves both lists unchanged.
      const { error } = await supabase.from('entries').update({ system: rename.to })
        .eq('system', rename.from).eq('user_id', session.user.id);
      if (error) throw new Error(`Couldn't move entries to "${rename.to}": ${error.message}`);
    }
    try {
      await saveSystems(session.user.id, list);
    } catch (e) {
      if (rename) {
        await supabase.from('entries').update({ system: rename.from })
          .eq('system', rename.to).eq('user_id', session.user.id);
      }
      throw e;
    }
    setUS(list);
    if (rename) {
      setEntries(prev => {
        const moved = (prev[rename.from] || []).map(e => ({ ...e, system: rename.to }));
        const next = { ...prev, [rename.to]: [...moved, ...(prev[rename.to] || [])] };
        delete next[rename.from];
        return next;
      });
      if (activeSystem === rename.from) {
        if (route.system) routerNavigate(paths.system(rename.to), { replace: true });
        else setLastSystem(rename.to);
        return;
      }
    }
    if (!list.find(s=>s.name===activeSystem)) {
      // The open system was removed or renamed: move to the first one.
      if (route.system) routerNavigate(list[0] ? paths.system(list[0].name) : paths.dashboard(), { replace: true });
      else setLastSystem(list[0]?.name || '');
    }
  }, [session, systemsSynced, activeSystem, route.system, routerNavigate]);

  // System header: save an "Edit cover" change on one system.
  const userSystemsRef = useRef(userSystems);
  userSystemsRef.current = userSystems;
  const saveSystemCover = useCallback(async (name, patch) => {
    const list = userSystemsRef.current.map(s => {
      if (s.name !== name) return s;
      const next = { ...s, ...patch };
      Object.keys(next).forEach(k => next[k] === undefined && delete next[k]);
      return next;
    });
    await persistSystems(list);
  }, [persistSystems]);

  // System icons the keyword map can't place: ask the AI once per name, in
  // the background (create, rename, and the first run on existing systems).
  const iconPending = systemsSynced ? pendingNames(userSystems).join('\n') : '';
  const iconRunning = useRef(false);
  useEffect(() => {
    if (!iconPending || iconRunning.current) return;
    iconRunning.current = true;
    classifyNames(iconPending.split('\n')).then(answers => {
      if (!Object.keys(answers).length) return;
      const list = applyIcons(userSystemsRef.current, answers);
      return persistSystems(list);
    }).catch(() => { /* stays on the generic icon; retried later */ })
      .finally(() => { iconRunning.current = false; });
  }, [iconPending, persistSystems]);

  // Export / Import
  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(Object.values(entries).flat(),null,2)],{type:'application/json'});
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `medbook_backup_${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported ✓');
  };

  const importJSON = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!Array.isArray(data)) throw new Error('Invalid format');
        const rows = data.map(({id,...rest})=>({...rest,user_id:session.user.id}));
        const {error} = await holdReload(supabase.from('entries').insert(rows));
        if (error) throw error;
        showToast(`Imported ${rows.length} entries ✓`);
        loadEntries(userId, userSystems);
      } catch(err) { showToast('Import failed: '+err.message,'err'); }
    };
    reader.readAsText(f); e.target.value='';
  };

  // Computed
  // Debounce so filtering 250+ entries runs at most once per typing pause,
  // while the input stays instantly responsive.
  const debSearch = useDebouncedValue(search, 150);
  const debGlobal = useDebouncedValue(globalSearch, 150);

  const sysEntries = useMemo(() => {
    const all = entries[activeSystem] || [];
    let filtered = debSearch.trim()
      ? all.filter(e => {
          const q = debSearch.toLowerCase();
          return e.title?.toLowerCase().includes(q) || e.notes?.toLowerCase().includes(q);
        })
      : all;
    // Difficulty/pinned filters (batch 5) — pure client-side narrowing on
    // top of the existing search match, same fields EntryCard already
    // displays. Applied before the existing sort so pinned-first ordering
    // and prev/next arrow navigation both keep working unchanged.
    if (difficultyFilter !== 'All') filtered = filtered.filter(e => e.difficulty === difficultyFilter);
    if (pinnedOnly) filtered = filtered.filter(e => e.pinned);
    return [...filtered].sort((a,b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return 0;
    });
  }, [entries, activeSystem, debSearch, difficultyFilter, pinnedOnly]);

  // Left/right arrow navigation inside DetailView — walks the SAME ordered
  // list currently shown behind it (same filter, same pinned-first sort),
  // so arrows always match what you'd see if you went back and tapped the
  // next card yourself.
  const detailIndex = useMemo(() => {
    if (!selected) return -1;
    return sysEntries.findIndex(e => e.id === selected.id);
  }, [sysEntries, selected]);

  const navigateEntry = useCallback((dir) => {
    if (detailIndex === -1) return;
    const next = sysEntries[detailIndex + dir];
    if (!next) return;
    // Swaps this history entry rather than adding one, so Back still goes
    // to the system list (or wherever the entry was opened from).
    routerNavigate(paths.entry(next.id), { replace: true, state: { from: location.state?.from } });
  }, [detailIndex, sysEntries, routerNavigate, location.state]);

  const globalResults = useMemo(() => {
    if (!debGlobal.trim()) return [];
    const q = debGlobal.toLowerCase();
    let filtered = Object.values(entries).flat().filter(e =>
      e.title?.toLowerCase().includes(q) || e.notes?.toLowerCase().includes(q)
    );
    if (difficultyFilter !== 'All') filtered = filtered.filter(e => e.difficulty === difficultyFilter);
    if (pinnedOnly) filtered = filtered.filter(e => e.pinned);
    return filtered.slice(0,50);
  }, [debGlobal, entries, difficultyFilter, pinnedOnly]);

  const color = userSystems.find(s=>s.name===activeSystem)?.color
    || SYS_COLOR[activeSystem] || '#2563eb';

  // Global Search's results list can run up to 50 EntryCards (each wrapped
  // in React.memo — see its own comment: "Parent must pass stable props").
  // A `.find()` per card per App.js render (search debounce aside, App.js
  // re-renders on any unrelated state change — toast, sidebar, filters)
  // and a fresh per-card onClick closure both defeated that memoization
  // outright, so every visible card re-rendered on changes that had
  // nothing to do with search results. Memoizing the system->color lookup
  // and giving EntryCard one stable, entry-taking callback (see its own
  // handleClick) fixes both.
  const systemColorMap = useMemo(() => {
    const m = {};
    userSystems.forEach(s => { m[s.name] = s.color; });
    return m;
  }, [userSystems]);
  const onGlobalEntryClick = useCallback((e) => { openEntry(e); }, [openEntry]);

  // Distinguishes "this system truly has nothing yet" (show the Add First
  // Entry CTA) from "search/filters narrowed it to nothing" (don't — the
  // fix there is to loosen the filter, not add a duplicate entry).
  const hasActiveFilter = !!search || difficultyFilter !== 'All' || pinnedOnly;

  // Screens that only show what's already saved: safe to reload into a new version.
  const newVersion = useNewVersionAvailable(!!session && !isRecovery && !hasActiveFilter && ['stats', 'list', 'insights'].includes(view));

  // Small header progress readout for the active system's entry list
  // (batch 4) — same "due"/"reviewed" definitions ReviewQueue and Dashboard
  // already use, just sliced to the one system currently open.
  const activeSystemProgress = useMemo(() => {
    const list = entries[activeSystem] || [];
    const now = new Date();
    return {
      due: list.filter(e => e.next_review && new Date(e.next_review) <= now).length,
      reviewed: list.filter(e => e.review_count > 0).length,
    };
  }, [entries, activeSystem]);

  // Back closes what's open on top of the screen before leaving it: the
  // navigation drawer/overlay panel (not the docked one), select mode on a
  // system page, and the app-level modals (lib/backStack.js).
  useBackClose(!!session && sidebarOpen && !navLayout.push, () => setSB(false));

  // Pin the page while the app is open (see .mb-app-locked in index.html).
  const appOpen = !!session && !isRecovery;
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('mb-app-locked', appOpen);
    return () => root.classList.remove('mb-app-locked');
  }, [appOpen]);
  useBackClose(bulkMode && view === 'list', () => { setBulkMode(false); setSelected2(new Set()); });
  useBackClose(showQuickAdd, () => setQuickAdd(false));
  useBackClose(showManage, () => setManage(false));
  useBackClose(showSysReview, () => setSysReview(false));

  // Recovery takes priority over everything else, including an active
  // session — a recovery-flow sign-in still makes `session` truthy below,
  // which is exactly what was routing people straight into the app instead
  // of the "set new password" screen. This check has to run before the
  // authLoading/session checks, not after, or it's too late to matter.
  if (isRecovery) return <Auth />;

  if (authLoading) return (
    <div style={{minHeight:'100vh',background:t.appBg,display:'flex',
      alignItems:'center',justifyContent:'center'}}>
      <Spinner track={t.spinnerTrack} accent={t.accent} />
    </div>
  );

  if (!session) {
    // Fades/lifts out on the way to Auth (see goToApp) instead of the
    // instant cut a plain conditional swap would give — Auth's own shell
    // then fades/lifts in on mount (see its own <style> block), so a Get
    // Started/Log in click reads as one continuous motion rather than two
    // unrelated screens snapping past each other. Reduced-motion visitors
    // skip the delay entirely (see goToApp) and never see this opacity dip.
    if (pathname === '/') return (
      // The landing page keeps its own type sizes: the in-app zoom doesn't apply.
      // No transform at rest: any transform here would become the containing
      // block for position:fixed, breaking the landing page's pinned scenes.
      <div style={{ '--mb-fs': 'var(--mb-fs-base)', opacity: leavingLanding ? 0 : 1,
        transform: leavingLanding ? 'translateY(-10px)' : 'none',
        transition: `opacity 220ms ${MOTION.ease}, transform 220ms ${MOTION.ease}` }}>
        <Suspense fallback={<div style={{ minHeight: '100vh' }} />}>
          <LandingPage onGetStarted={goToApp} />
        </Suspense>
      </div>
    );
    if (route.view === 'share' && parseShareToken(pathname)) return <SharedLink token={parseShareToken(pathname)} signedIn={false} onSignIn={() => routerNavigate('/app')} />;
    return <Auth />;
  }

  return (
    <div onClick={e => {
        // "Click anywhere on screen except the entries" to exit bulk mode
        // — one delegated handler for the whole app (sidebar included, not
        // just the main pane) rather than several e.target===e.currentTarget
        // checks scattered across nested wrapper divs, which required a
        // click to land on exact background pixels of one specific element
        // and kept missing in practice. This instead asks a simpler
        // question of whatever was actually clicked: is it a card, or a
        // form control that needs the click for its own purpose (the
        // Move-to <select>, Pin/Delete/Select toggle buttons, search
        // inputs, sidebar buttons)? Anything else exits bulk mode.
        if (bulkMode && !e.target.closest('[data-bulk-card], button, select, input, a, textarea')) {
          setBulkMode(false); setSelected2(new Set());
        }
      }}
      className="mb-app-shell"
      style={{display:'flex',background:t.bg,overflow:'hidden'}}>

      {/* Instant ratings (lib/ratingOutbox.js), section 6 — tiny, non-
          intrusive, only shows itself once something's been pending a
          while or a flush has actually failed. Mounted app-wide (not per
          study screen) for the same reason useRatingOutboxSync is. */}
      <PendingSyncIndicator userId={session.user.id} />

      {/* New version available — persistent until acted on, unlike the
          auto-dismissing toast below. Opposite corner so the two can never
          visually collide if both happen to be showing at once. */}
      {swUpdateReady && (
        <div onClick={() => window.location.reload()} style={{position:'fixed',bottom:SPACE.xl,left:SPACE.xl,zIndex:Z.toast,
          background:t.surface,border:`1px solid ${t.borderStrong}`,color:t.text,
          borderRadius:RADIUS.md,padding:'11px 16px',fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,
          boxShadow:elevation(t,'lg'),cursor:'pointer',display:'flex',alignItems:'center',gap:10,
          animation:`medbook-fade-in ${MOTION.normal} ${MOTION.ease}`,
          maxWidth:'calc(100vw - 40px)'}}>
          Update available
          <span style={{fontSize:FONT.size.sm,fontWeight:FONT.weight.semibold,color:t.accentText}}>Tap to reload</span>
        </div>
      )}

      {/* Toast */}
      {/* A quiet neutral pill, bottom centre: theme surface, hairline border,
          a small icon carrying the meaning. Fades in, holds, fades out. */}
      {toast && (
        <div style={{position:'fixed',left:0,right:0,zIndex:Z.toast,
          // On phones it sits above the round add button instead of over it.
          bottom:`calc(env(safe-area-inset-bottom, 0px) + ${isMobile ? 92 : 20}px)`,
          display:'flex',justifyContent:'center',padding:'0 16px',pointerEvents:'none'}}>
          <div key={toast.id} role="status" aria-live="polite" className="mb-toast" onClick={()=>setToast(null)}
            style={{pointerEvents:'auto',cursor:'pointer',display:'inline-flex',alignItems:'center',gap:8,maxWidth:520,
              background:t.surface,color:t.text,border:`1px solid ${t.border}`,borderRadius:18,
              padding:'9px 16px 9px 12px',fontSize:FONT.size.sm,fontWeight:FONT.weight.medium,lineHeight:1.35,
              boxShadow:elevation(t,'md'),animationDuration:`${toast.ms}ms`}}>
            {toast.type === 'ok'
              ? <IconCheck size={15} style={{color:t.ok,flexShrink:0}} />
              : <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden style={{color:toast.type==='err'?t.danger:t.warn,flexShrink:0}}>
                  <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M8 4.75v3.75M8 11h.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>}
            <span>{toast.msg}</span>
          </div>
        </div>
      )}

      {added && pathname === added.path && !toast && (
        <div role="status" style={{position:'fixed',left:0,right:0,zIndex:Z.toast,display:'flex',justifyContent:'center',padding:'0 16px',pointerEvents:'none',
          bottom:`calc(env(safe-area-inset-bottom, 0px) + ${isMobile ? 92 : 20}px)`}}>
          <div className="mb-added" style={{pointerEvents:'auto',display:'flex',alignItems:'center',gap:4,maxWidth:520,background:t.surface,color:t.text,
            border:`1px solid ${t.border}`,borderRadius:18,padding:'4px 4px 4px 16px',fontSize:FONT.size.base,lineHeight:1.35,boxShadow:elevation(t,'md')}}>
            <style>{`.mb-added { transition: opacity 250ms cubic-bezier(0.23,1,0.32,1), transform 250ms cubic-bezier(0.23,1,0.32,1); }
              @starting-style { .mb-added { opacity: 0; transform: translateY(8px); } }
              @media (prefers-reduced-motion: reduce) { .mb-added { transition: opacity 200ms ease; } @starting-style { .mb-added { transform: none; } } }`}</style>
            <span style={{flex:1}}>{added.text}</span>
            <button type="button" disabled={added.busy} onClick={undoAdded} style={{minHeight:40,padding:'0 12px',border:'none',background:'none',color:t.accentText,
              fontFamily:'inherit',fontSize:FONT.size.base,fontWeight:FONT.weight.semibold,cursor:'pointer'}}>{added.busy ? 'Removing…' : 'Undo'}</button>
            <button type="button" aria-label="Dismiss" onClick={()=>setAdded(null)} style={{width:40,height:40,padding:0,border:'none',background:'none',color:t.text3,cursor:'pointer',
              display:'grid',placeItems:'center'}}><IconX size={15} /></button>
          </div>
        </div>
      )}

      {newVersion && (
        <div role="status" style={{position:'fixed',left:'50%',transform:'translateX(-50%)',
          bottom:'max(20px, env(safe-area-inset-bottom))',zIndex:400,display:'flex',alignItems:'center',gap:12,
          background:t.surface,color:t.text,border:`1px solid ${t.borderStrong}`,borderRadius:RADIUS.lg,
          padding:'10px 10px 10px 16px',boxShadow:elevation(t,'lg'),fontSize:FONT.size.md,maxWidth:'calc(100vw - 32px)'}}>
          <span>A new version of MedBook is ready</span>
          <button type="button" onClick={()=>window.location.reload()} style={{minHeight:40,padding:'0 16px',
            background:t.accent,color:'#fff',border:'none',fontSize:FONT.size.md,fontWeight:FONT.weight.semibold,cursor:'pointer',flexShrink:0}}>
            Reload
          </button>
        </div>
      )}

      {profileSetup && (
        <ProfileOnboarding user={session.user} isNew={profileSetup === 'new'} onDone={() => { localStorage.setItem(ONBOARD_KEY, '1'); setProfileSetup(''); }}
          onSystems={list => { if (!list) return; setUS(list); setNoSavedSystems(false); setLastSystem(list[0].name); }} />
      )}
      {/* The older tour only runs where profiles aren't set up. */}
      {showOnboard && profileStatus === 'unavailable' && <Onboarding onDone={()=>{localStorage.setItem(ONBOARD_KEY,'1');setOnboard(false);}} />}
      {showManage  && <ManageSystems systems={userSystems} synced={systemsSynced} onPersist={persistSystems} onClose={()=>setManage(false)} userId={session.user.id} />}
      {showQuickAdd && <QuickAdd userId={session.user.id} activeSystem={activeSystem} userSystems={userSystems} color={color} onSaved={onSaved} onClose={()=>setQuickAdd(false)} />}
      {shareToken && <SharedLink token={shareToken} signedIn userId={session.user.id} userSystems={userSystems}
        onClose={closeShare} onOpenOwn={openOwnShared} onSaved={onSharedSaved} onAdded={onShareAdded} onUndone={onShareUndone} />}
      {showLinks && <SharedLinks onClose={() => setShowLinks(false)} />}
      {showSysReview && <SystemReview system={activeSystem} entries={entries[activeSystem]||[]} color={color} onReviewed={onReviewed} onClose={()=>setSysReview(false)} userId={session.user.id} />}

      <input ref={importRef} type="file" accept=".json" style={{display:'none'}} onChange={importJSON} />

      {/* Navigation: icon rail + expanded panel + Systems Explorer, placed
          for the window's width (components/nav/AppNavigation.js). */}
      <AppNavigation layout={navLayout} viewportHeight={vh}
        navOpen={sidebarOpen} setNavOpen={setSB} pinned={navPinned} setPinned={setNavPinned}
        entries={entries} userSystems={userSystems} activeSystem={activeSystem} view={view}
        onNavigateView={switchView} onOpenSystem={sys=>navigate(sys,'list')}
        onExport={exportJSON} onImport={()=>importRef.current?.click()}
        onManageSystems={()=>setManage(true)} onSharedLinks={()=>setShowLinks(true)} onLogout={()=>flushStudySessionNow().then(()=>supabase.auth.signOut())}
        user={session.user} explorerSignal={explorerSignal}
        swipeEnabled={isMobile /* phones only (≤768px): swipe to open/close the drawer */} />

      {/* Main */}
      <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden',minWidth:0}}>

        {/* Header */}
        <div className={`mb-app-header${view==='cards' ? ' mb-app-header--cards' : ''}`} style={{display:'flex',alignItems:'center',gap:SPACE.sm+2,padding:`${SPACE.md}px ${SPACE.lg}px`,
          borderBottom:`1px solid ${t.border}`,background:t.surface,flexShrink:0,position:'relative',
          boxShadow:elevation(t,'sm')}}>
          <style>{`
            .mb-headerbtn { transition: background ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
            .mb-headerbtn:hover { background: ${t.surface2}; }
            .mb-headerbtn:active { transform: scale(0.92); }
            .mb-actionbtn-ghost:active { transform: scale(0.96); }
            .mb-headerbtn2 { transition: filter ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
            .mb-headerbtn2:hover { filter: brightness(0.97); }
            .mb-headerbtn2:active { transform: scale(0.96); }
            .mb-bulkbtn { transition: background ${MOTION.fast} ${MOTION.ease}, border-color ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}; }
            .mb-bulkbtn:active { transform: scale(0.96); }
            .mb-hero-cta:active { transform: scale(0.97); }
            /* A study session (Flashcards) or an active Review Queue card
               portals its own toolbar into #mb-study-toolbar-slot (see that
               div's own comment below) and on a narrow phone needs every
               pixel of this row to fit Previous/Pause/Flag/Favorite/the
               "N / N" counter/Fullscreen/Exit without the counter wrapping
               (StudySession.js's own .mb-ss-counter fix, and ReviewQueue.js's
               own counter, each handle that once there's room to work
               with). The view's own title label here is genuinely redundant
               the moment that's happening — the portaled toolbar itself
               already makes it obvious what screen this is — so it steps
               aside on narrow viewports specifically while a session has
               actually populated the slot (:has, not a bare width check:
               DeckBrowser/Browse/Stats/Favorites/the Review Queue overview
               screen never portal anything into it, so the label stays for
               those, unchanged). */
            @media (max-width: 480px) {
              .mb-app-header:has(#mb-study-toolbar-slot > *) .mb-portal-header-label { display: none; }
              /* The flashcard study toolbar is sized to fill this row exactly
                 on phones, so the text-size button steps aside while a study
                 session is running there (it's back on the deck screens).
                 During a review session it stays, as a compact icon-only pill. */
              .mb-app-header--cards:has(#mb-study-toolbar-slot > *) .mb-zoom-wrap { display: none !important; }
              .mb-app-header:has(#mb-study-toolbar-slot > *) .mb-zoom-pct { display: none; }
              .mb-app-header:has(#mb-study-toolbar-slot > *) .mb-zoom-btn { padding: 0 8px !important; }
            }
          `}</style>
          {/* Phones only: there's no rail, so the header carries the menu
              button that opens the navigation drawer. */}
          {!navLayout.rail && (
          <button className="mb-headerbtn" onClick={()=>setSB(p=>!p)}
            aria-label={sidebarOpen?'Close navigation':'Open navigation'} aria-expanded={sidebarOpen} aria-controls="mb-nav-panel"
            style={{background:'none',border:'none',
            color:t.text2,cursor:'pointer',padding:0,flexShrink:0,position:'relative',width:36,height:36,marginLeft:-6,
            borderRadius:RADIUS.md}}>
            <IconMenu size={19} style={{position:'absolute',top:8.5,left:8.5,
              transition:`opacity ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}`,
              opacity:sidebarOpen?0:1, transform:sidebarOpen?'rotate(90deg)':'rotate(0deg)'}} />
            <IconX size={19} style={{position:'absolute',top:8.5,left:8.5,
              transition:`opacity ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}`,
              opacity:sidebarOpen?1:0, transform:sidebarOpen?'rotate(0deg)':'rotate(-90deg)'}} />
          </button>
          )}

          {view==='stats'  && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Dashboard</span>}
          {view==='search' && !isMobile && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Global Search</span>}
          {view==='review' && <span className="mb-portal-header-label" style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Review Queue</span>}
          {view==='cards'  && <span className="mb-portal-header-label" style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Flashcards</span>}
          {view==='insights' && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Insights</span>}
          {view==='profile' && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Profile</span>}
          {view==='image-health' && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Image health</span>}
          {view==='owner-images' && <span style={{fontWeight:FONT.weight.bold,color:t.text,fontSize:FONT.size.md}}>Image copy</span>}
          {['list','add','detail'].includes(view) && (
            <>
              <div style={{width:7,height:7,borderRadius:RADIUS.circle,background:color,flexShrink:0}} />
              <span style={{fontSize:FONT.size.md,fontWeight:FONT.weight.bold,color:t.text,
                overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{activeSystem}</span>
            </>
          )}

          {/* Universal text size — right after the page title, as a
              highlighted blue pill so it can't be mistaken for Search. */}
          <ZoomControl />

          {/* Plain spacer for every view except 'cards' — there, it doubles
              as a portal target StudySession renders its own toolbar into
              (see its own comment), so a study session gets the entire rest
              of this ALREADY-PERSISTENT header row instead of needing a
              second row of its own in the content area below. Renders as
              an ordinary empty spacer for every other 'cards'-area screen
              (DeckBrowser, BrowseDeck, etc.) that never portals into it —
              zero behavior change for them. */}
          <div id="mb-study-toolbar-slot" style={{flex:1, display:'flex', alignItems:'center', minWidth:0}} />

          {/* Sits flush along this header's own bottom edge — bare/invisible
              for every view that doesn't portal into it (no inline
              background here, same "usually empty" idiom as the toolbar
              slot above). Review Queue portals a live progress fill into it
              so the header's bottom border doubles as a session progress
              bar instead of a static line, without this bar needing a row
              of its own anywhere else. */}
          <div id="mb-header-progress-slot" style={{position:'absolute', left:0, right:0, bottom:0, height:3, overflow:'hidden'}} />

          {view==='search' && (
            <div style={{position:'relative',width:isMobile?'auto':260,flex:isMobile?'8 1 0':'none',minWidth:0}}>
              <input value={globalSearch} onChange={e=>setGS(e.target.value)}
                placeholder="Search all systems…" autoFocus
                onKeyDown={e=>{ if (e.key==='Escape' && globalSearch) { e.preventDefault(); e.stopPropagation(); setGS(''); } }}
                style={{background:t.surface2,border:`1px solid ${t.border}`,borderRadius:RADIUS.sm+1,
                  color:t.text,padding:'7px 36px 7px 12px',fontSize:FONT.size.base,outline:'none',
                  width:'100%',boxSizing:'border-box'}} />
              <ClearInputButton value={globalSearch} onClear={()=>setGS('')} right={5} size={24} />
            </div>
          )}

          {/* Dashboard-only quick-search trigger — a clean, understated
              entry point into the existing Global Search view, rather than
              a second search implementation. Icon-only on narrow
              viewports to stay out of the way of the Menu button. */}
          {view==='stats' && (
            <button className="mb-headerbtn" onClick={()=>switchView('search')} title="Search all entries"
              style={{background:'none',border:`1px solid ${t.border}`,color:t.text3,cursor:'pointer',
                borderRadius:RADIUS.sm+1,padding:isMobile?'7px':'7px 12px',display:'flex',alignItems:'center',gap:6,
                fontSize:FONT.size.sm}}>
              <IconSearch size={14} />
              {!isMobile && <span>Search</span>}
            </button>
          )}

          {(view==='add'||view==='detail') && (
            <button className="mb-actionbtn-ghost" onClick={()=>{ if(view==='detail') backToList(); else returnTo(paths.system(activeSystem)); }}
              style={{background:t.surface3,color:t.text3,border:`1px solid ${t.border}`,
                borderRadius:RADIUS.sm+1,padding:'7px 14px',fontSize:FONT.size.base,cursor:'pointer',
                display:'flex',alignItems:'center',gap:5,
                transition:`background ${MOTION.fast} ${MOTION.ease}, transform ${MOTION.fast} ${MOTION.ease}`}}>
              <IconChevronLeft size={14} /> Back
            </button>
          )}

        </div>

        {/* Content — scrollRef attached here for scroll restoration.
            The System page (view==='list') manages its own padding — its
            header, divider and notes list each need the same centred
            max-width column, so this pane can't also be padding it in from
            the sides. */}
        <div ref={scrollRef}
          style={{flex:1,overflowY:'auto',padding: view==='list' ? 0 : (isMobile?'14px 12px':'20px')}}>

          {fetching && (
            ['list','search'].includes(view) ? (
              <EntryListSkeleton t={t} />
            ) : (
              <div style={{textAlign:'center',paddingTop:80}}>
                <Spinner track={t.spinnerTrack} accent={t.accent} />
                <div style={{fontSize:fs(13),color:t.text3,marginTop:16}}>Loading your notebook…</div>
              </div>
            )
          )}

          {!fetching && fetchErr && view!=='profile' && (
            <div style={{textAlign:'center',paddingTop:60}}>
              <div style={{fontSize:fs(14),color:'#dc2626',marginBottom:8}}>Could not load entries</div>
              <div style={{fontSize:fs(12),color:t.text4,marginBottom:20}}>{fetchErr}</div>
              <button onClick={()=>loadEntries(userId,userSystems)}
                style={{background:t.accent,color:'#fff',border:'none',borderRadius:14,
                  padding:'10px 24px',fontSize:fs(14),fontWeight:600,cursor:'pointer'}}>Retry</button>
            </div>
          )}

          {/* My Profile keeps its own copy, so it opens without a connection */}
          {!fetching && (!fetchErr || view==='profile') && (
            // Keyed on `view` only (not the selected entry) so switching
            // between nav destinations gets a soft transition, while
            // browsing entries inside DetailView via prev/next — same view,
            // different `selected` — does not retrigger it. Purely a
            // presentational wrapper around each destination's own render
            // output; nothing inside any of them changes.
            <div key={view} className="mb-view">
              {view==='search' && (
                <div style={{maxWidth:760,margin:'0 auto'}}>
                  {!globalSearch && (
                    <EmptyHint t={t} Icon={IconSearch} text="Search every entry's title and notes, across all your systems" />
                  )}
                  {globalSearch && (
                    <div style={{marginBottom:10}}>
                      <FilterChips t={t} difficultyFilter={difficultyFilter} setDifficultyFilter={setDifficultyFilter}
                        pinnedOnly={pinnedOnly} setPinnedOnly={setPinnedOnly} />
                    </div>
                  )}
                  {globalSearch && globalResults.length===0 && (
                    <EmptyHint t={t} Icon={IconInbox} text="No results match your search and filters" />
                  )}
                  {globalResults.length>0 && (
                    <div style={{fontSize:FONT.size.sm,color:t.text3,margin:'4px 2px 10px',fontVariantNumeric:'tabular-nums'}}>
                      {globalResults.length===50 ? 'First 50' : globalResults.length} {globalResults.length===1?'result':'results'} for <strong style={{color:t.text,fontWeight:FONT.weight.semibold}}>“{debGlobal.trim()}”</strong>
                    </div>
                  )}
                  {/* One list panel; rows split by hairlines (.mb-gs-list). */}
                  <div key={`${debGlobal}-${difficultyFilter}-${pinnedOnly}`} className="mb-gs-list"
                    style={{display:'flex',flexDirection:'column',
                      ...(globalResults.length>0 ? {background:t.surface,border:`1px solid ${t.border}`,borderRadius:20,overflow:'hidden'} : {}),
                      animation:globalResults.length>0?`medbook-fade-in ${MOTION.fast} ${MOTION.ease}`:'none'}}>
                    <style>{`.mb-gs-list > .mb-gs-row + .mb-gs-row { border-top: 1px solid ${t.border}; }
                      .mb-gs-list > .mb-gs-row:hover { transform: none !important; box-shadow: none !important; filter: none !important; background: ${t.surface2}; }`}</style>
                    {globalResults.map(e=>(
                      <EntryCard key={e.id} entry={e} query={debGlobal}
                        color={systemColorMap[e.system]||SYS_COLOR[e.system]||'#2563eb'}
                        showSystem onClick={onGlobalEntryClick} />
                    ))}
                  </div>
                </div>
              )}

              {view==='review' && <ReviewQueue allEntries={entries} onReviewed={onReviewed} userSystems={userSystems}
                initialFilterSystem={reviewFilterSystem} initialIds={reviewIds} userId={session.user.id} />}
              {view==='cards'  && <FlashCards userId={session.user.id} userSystems={userSystems} onEntriesPatched={onCopiesUpdated} />}
              {view==='stats'  && (
                <Dashboard entries={entries} userSystems={userSystems} userId={session.user.id}
                  user={session.user} onCompleteProfile={()=>setProfileSetup('existing')}
                  onOpenEntry={openEntry}
                  onNavigateSystem={sys=>navigate(sys,'list')}
                  onReviewSystem={reviewSystem}
                  onStartReview={()=>switchView('review')}
                  onAddEntry={()=>switchView('add')}
                  onStartPlanned={startReviewOf} onOpenProfile={day=>switchView('profile', { day })} onNotify={showToast} />
              )}
              {view==='insights' && (
                <Insights entries={entries} userSystems={userSystems} userId={session.user.id}
                  onNavigateSystem={sys=>navigate(sys,'list')}
                  onReviewSystem={reviewSystem} />
              )}

              {view==='profile' && (
                <Suspense fallback={null}>
                  <ProfilePage user={session.user} entries={entries} onOpenSystem={sys=>navigate(sys,'list')}
                    onOpenEntry={openEntryById} onAddEntry={()=>switchView('add')} onReview={()=>switchView('review')}
                    onStartReview={startReviewOf} onNotify={showToast} openDay={profileDay} />
                </Suspense>
              )}

              {view==='image-health' && <Suspense fallback={null}><ImageHealth /></Suspense>}
              {view==='owner-images' && <Suspense fallback={null}><OwnerImages /></Suspense>}

              {view==='add' && (
                <AddEntry key={activeSystem} activeSystem={activeSystem} color={color}
                  userId={session.user.id} onSaved={onSaved} onNotify={showToast} onAiPatched={onCopiesUpdated}
                  onCancel={()=>returnTo(paths.system(activeSystem))} userSystems={userSystems} />
              )}

              {view==='detail' && selected && (
                <DetailView key={selected.id} entry={selected} onBack={backToList}
                  onDeleted={onDeleted} onUpdated={onUpdated} onCopiesUpdated={onCopiesUpdated} userId={session.user.id}
                  onMoved={onMoved} systemNames={userSystems.map(s=>s.name)}
                  color={userSystems.find(s=>s.name===selected.system)?.color
                    || SYS_COLOR[selected.system] || '#2563eb'}
                  onPrev={()=>navigateEntry(-1)} onNext={()=>navigateEntry(1)}
                  hasPrev={detailIndex > 0}
                  hasNext={detailIndex !== -1 && detailIndex < sysEntries.length - 1}
                  onDirtyChange={setHasUnsavedEdit} onNotify={showToast} />
              )}

              {view==='list' && (
                <div style={{position:'relative'}}>
                  <SystemHome
                    t={t} isDark={isDark} system={activeSystem} color={color}
                    allEntries={entries[activeSystem]||[]} sysEntries={sysEntries}
                    progress={activeSystemProgress}
                    search={search} setSearch={setSearch}
                    difficultyFilter={difficultyFilter} setDifficultyFilter={setDifficultyFilter}
                    pinnedOnly={pinnedOnly} setPinnedOnly={setPinnedOnly}
                    bulkMode={bulkMode} setBulkMode={toggleBulkMode}
                    selected2={selected2} toggleSelect={toggleSelect}
                    onOpen={openEntry} onStartBulk={startBulk}
                    onAdd={()=>{ go(paths.addEntry(activeSystem)); closeNavAfterNavigate(); }}
                    onReview={()=>setSysReview(true)}
                    userSystems={userSystems} bulkPin={bulkPin} bulkMove={bulkMove} bulkDelete={bulkDelete}
                    userId={session.user.id} onSaveSystemCover={saveSystemCover}
                    isMobile={isMobile}
                  />

                  {/* Mobile FAB */}
                  {isMobile && !bulkMode && (
                    <button className="mb-hero-cta" onClick={()=>setQuickAdd(true)} style={{
                      position:'fixed',bottom:24,right:20,width:56,height:56,
                      borderRadius:RADIUS.circle,background:color,color:'#fff',border:'none',
                      cursor:'pointer',boxShadow:elevation(t,'lg'),zIndex:Z.fab,
                      display:'flex',alignItems:'center',justifyContent:'center',
                      transition:`transform ${MOTION.fast} ${MOTION.ease}`}}>
                      <IconPlus size={22} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Entry-list-shaped loading placeholder (batch 5) — shown instead of the
// generic spinner specifically while the destination is the list or search
// view, so the loading state already hints at what's about to appear.
function EntryListSkeleton({ t }) {
  return (
    <div style={{maxWidth:880,margin:'20px auto 0',padding:'0 20px',boxSizing:'border-box',display:'flex',flexDirection:'column',gap:8}}>
      {[0,1,2,3,4].map(i => (
        <div key={i} className="mb-skeleton" style={{background:t.surface,border:`1px solid ${t.border}`,
          borderLeft:`4px solid ${t.surface3}`, borderRadius:RADIUS.md, padding:`${SPACE.md+1}px ${SPACE.lg}px`,
          animationDelay:`${i*80}ms`}}>
          <div style={{width:`${60-i*4}%`,height:14,background:t.surface3,borderRadius:RADIUS.sm}} />
          <div style={{display:'flex',gap:6,marginTop:8}}>
            <div style={{width:60,height:16,background:t.surface3,borderRadius:RADIUS.pill}} />
            <div style={{width:44,height:16,background:t.surface3,borderRadius:RADIUS.pill}} />
          </div>
          <div style={{width:'85%',height:11,background:t.surface3,borderRadius:RADIUS.sm,marginTop:9}} />
        </div>
      ))}
    </div>
  );
}

function Spinner({ track='#e5e7eb', accent='#2563eb' }) {
  // The reduced-motion media query in index.html collapses this animation's
  // duration to effectively 0 for anyone with that OS preference set — no
  // per-component branching needed.
  return (
    <div style={{width:32,height:32,border:`3px solid ${track}`,borderTop:`3px solid ${accent}`,
      borderRadius:'50%',animation:'spin .8s linear infinite',margin:'0 auto'}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

// Small icon + text empty/prompt state, shared by Global Search's two
// blank moments (nothing typed yet / no matches) — matches the icon-based
// empty-state treatment the per-system list already uses (batch 4).
function EmptyHint({ t, Icon, text }) {
  return (
    <div style={{textAlign:'center',paddingTop:40,paddingBottom:8}}>
      <div style={{width:44,height:44,borderRadius:RADIUS.xl2,background:t.surface3,
        display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 10px'}}>
        <Icon size={19} style={{color:t.text4}} />
      </div>
      <div style={{color:t.text4,fontSize:FONT.size.base}}>{text}</div>
    </div>
  );
}

