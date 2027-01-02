// components/nav/AppNavigation.js
//
// The whole navigation system: the collapsed rail, the expanded panel, and
// the Systems Explorer, placed according to lib/navLayout.js:
//   phone   — no rail; the panel is a drawer (opened from the header's menu
//             button in App.js); the explorer is full screen.
//   overlay — rail + panel sliding over the content (scrim behind it).
//   push    — rail + panel docked beside the content, which contracts; the
//             panel can be pinned so it stays open while you move around.
// App.js owns `navOpen` (every navigation closes it, unless pinned) and
// `pinned`; the explorer's open state lives here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme, Z } from '../../lib/theme';
import { computeSystemStats } from '../../lib/systemStats';
import { recentSystems, totalDue } from '../../lib/navSystems';
import NavRail from './NavRail';
import NavPanel from './NavPanel';
import SystemsExplorer from './SystemsExplorer';
import { NavStyles, usePresence, useFocusTrap, useReturnFocus, NAV_MS, NAV_EASE } from './navParts';
import { useBackClose } from '../../lib/backStack';
import { useSidebarSwipe } from '../../lib/sidebarSwipe';

const SYSTEM_VIEWS = ['list', 'add', 'detail'];

export default function AppNavigation({ layout, viewportHeight, navOpen, setNavOpen, pinned, setPinned,
  entries, userSystems, activeSystem, view, onNavigateView, onOpenSystem,
  onExport, onImport, onManageSystems, onSharedLinks, onLogout, user, explorerSignal = 0, swipeEnabled = false }) {
  const { t, isDark, toggle } = useTheme();
  const [explorer, setExplorer] = useState(null); // { query } while open
  const explorerOpen = !!explorer;
  // Back closes the explorer first (lib/backStack.js).
  useBackClose(explorerOpen, () => setExplorer(null));
  // /systems asks for the explorer to open (App.js bumps the signal).
  useEffect(() => { if (explorerSignal) setExplorer({ query: '' }); }, [explorerSignal]);

  const stats = useMemo(() => computeSystemStats(entries, userSystems, t.accent), [entries, userSystems, t.accent]);
  const recent = useMemo(() => recentSystems(stats, 3), [stats]);
  const dueTotal = useMemo(() => totalDue(stats), [stats]);
  const entryCount = useMemo(() => Object.values(entries || {}).flat().length, [entries]);
  const inSystem = SYSTEM_VIEWS.includes(view);
  const compactRail = viewportHeight < 620;
  const tinyRail = viewportHeight < 480;

  const overlayPanel = !layout.push && navOpen;
  const panelPresence = usePresence(overlayPanel);

  // Phones: swipe right to open, left to close (lib/sidebarSwipe.js). While
  // a finger is dragging, `drag.p` (0 closed … 1 open) positions the drawer
  // directly; on release it settles, then hands back to the normal
  // open/closed transition.
  const [drag, setDrag] = useState(null); // { p, settling } | null
  const settleTimer = useRef(null);
  const swipeOn = swipeEnabled && !layout.push && !explorerOpen;
  useSidebarSwipe({
    enabled: swipeOn,
    isOpen: navOpen,
    panelWidth: layout.panelWidth,
    panelEl: () => panelRef.current,
    onDrag: (p) => { clearTimeout(settleTimer.current); setDrag({ p, settling: false }); },
    onSettle: (open) => {
      clearTimeout(settleTimer.current);
      if (open === navOpen) {
        // Snap back to where it was.
        setDrag({ p: open ? 1 : 0, settling: true });
        settleTimer.current = setTimeout(() => setDrag(null), NAV_MS);
        return;
      }
      if (open) { setDrag({ p: 1, settling: true }); setNavOpen(true); }
      else { setDrag(null); setNavOpen(false); }
    },
  });
  // Once an opened-by-swipe drawer is showing normally, stop steering it.
  useEffect(() => {
    if (drag?.settling && drag.p === 1 && panelPresence.shown) setDrag(null);
  }, [drag, panelPresence.shown]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  useEffect(() => { if (!swipeOn) setDrag(null); }, [swipeOn]);
  const explorerPresence = usePresence(explorerOpen);
  const panelRef = useRef(null);
  const explorerRef = useRef(null);
  useFocusTrap(panelRef, overlayPanel && !explorerOpen);
  useFocusTrap(explorerRef, explorerOpen);
  useReturnFocus(overlayPanel, panelRef);
  useReturnFocus(explorerOpen, explorerRef);

  // Move focus into an overlay panel when it opens (its container, so a
  // phone keyboard doesn't pop up).
  // (Waits for the panel to mount: usePresence mounts it a render later.)
  const panelMounted = panelPresence.mounted;
  useEffect(() => {
    if (!overlayPanel || explorerOpen || !panelMounted) return undefined;
    const id = requestAnimationFrame(() => {
      if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [overlayPanel, explorerOpen, panelMounted]);

  // Escape: the explorer first, then an unpinned panel. Bubble phase, so a
  // field inside that handles Escape itself (clearing a search) wins.
  useEffect(() => {
    if (!explorerOpen && !navOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (explorerOpen) { e.preventDefault(); setExplorer(null); return; }
      if (navOpen && !(layout.push && pinned)) { e.preventDefault(); setNavOpen(false); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [explorerOpen, navOpen, layout.push, pinned, setNavOpen]);

  // If the window shrinks out of push mode, a docked panel would turn into
  // an overlay covering the content; close it instead.
  const wasPush = useRef(layout.push);
  useEffect(() => {
    if (wasPush.current && !layout.push && navOpen) setNavOpen(false);
    wasPush.current = layout.push;
  }, [layout.push, navOpen, setNavOpen]);

  const openSystem = useCallback((name) => { setExplorer(null); onOpenSystem(name); }, [onOpenSystem]);
  const openExplorer = useCallback((query = '') => setExplorer({ query }), []);
  const navigate = useCallback((v) => { setExplorer(null); onNavigateView(v); }, [onNavigateView]);
  const utilities = {
    onManageSystems: () => { setExplorer(null); onManageSystems(); },
    onSharedLinks, onExport, onImport, onLogout,
  };

  const panelProps = {
    t, isDark, toggleTheme: toggle, width: layout.panelWidth, mode: layout.mode, pinned,
    onTogglePin: () => setPinned(!pinned), onClose: () => setNavOpen(false),
    view, onNavigate: navigate, stats, activeSystem, inSystem, dueTotal,
    onOpenSystem: openSystem, onOpenExplorer: openExplorer,
    user, entryCount, ...utilities,
  };
  const transition = `transform ${NAV_MS}ms ${NAV_EASE}, opacity ${NAV_MS}ms ${NAV_EASE}`;

  return (
    <>
      <NavStyles t={t} />

      {/* In-flow column: the rail, plus the docked panel in push mode. */}
      {layout.rail && (
        <div style={{ display: 'flex', height: '100%', flexShrink: 0, position: 'relative', zIndex: Z.sidebar }}>
          <NavRail t={t} isDark={isDark} toggleTheme={toggle} width={layout.railWidth} compact={compactRail} tiny={tinyRail}
            view={view} activeSystem={activeSystem} inSystem={inSystem} recent={recent} dueTotal={dueTotal}
            menuOpen={navOpen} onToggleMenu={() => setNavOpen(!navOpen)}
            explorerOpen={explorerOpen} onOpenExplorer={() => (explorerOpen ? setExplorer(null) : openExplorer())}
            onNavigate={navigate} onOpenSystem={openSystem}
            user={user} entryCount={entryCount} {...utilities} />
          {layout.push && (
            <div aria-hidden={!navOpen} style={{ width: navOpen ? layout.panelWidth : 0, height: '100%', overflow: 'hidden',
              flexShrink: 0, borderRight: `1px solid ${navOpen ? t.border : 'transparent'}`,
              transition: `width ${NAV_MS}ms ${NAV_EASE}, border-color ${NAV_MS}ms ${NAV_EASE}` }}>
              <div inert={navOpen ? undefined : ''} style={{ width: layout.panelWidth, height: '100%', opacity: navOpen ? 1 : 0,
                transform: navOpen ? 'none' : 'translateX(-14px)',
                transition: `opacity ${navOpen ? NAV_MS : 140}ms ${NAV_EASE} ${navOpen ? '60ms' : '0ms'}, transform ${NAV_MS}ms ${NAV_EASE}` }}>
                <NavPanel {...panelProps} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Overlay panel (tablets, narrow laptops) or drawer (phones). */}
      {!layout.push && (panelPresence.mounted || drag) && (
        <>
          <div aria-hidden onClick={() => setNavOpen(false)} style={{ position: 'fixed', top: 0, right: 0, bottom: 0,
            left: layout.railWidth, background: t.overlay, zIndex: Z.sidebar - 2,
            opacity: drag ? drag.p : panelPresence.shown ? 1 : 0,
            transition: drag && !drag.settling ? 'none' : `opacity ${NAV_MS}ms ${NAV_EASE}` }} />
          <div style={{ position: 'fixed', top: 0, bottom: 0, left: layout.railWidth, width: layout.panelWidth, zIndex: Z.sidebar + 1,
            borderRight: `1px solid ${t.border}`, boxShadow: `24px 0 60px -24px ${t.shadowStrong}`,
            paddingTop: layout.rail ? 0 : 'env(safe-area-inset-top)', background: t.surface, boxSizing: 'border-box',
            // While dragging, the drawer sits wherever the finger has taken
            // it (sliding out from the screen's left edge, over the rail).
            transform: drag
              ? `translateX(calc(${(drag.p - 1).toFixed(4)} * (100% + ${layout.railWidth}px)))`
              : panelPresence.shown ? 'none' : layout.rail ? 'translateX(-16px)' : 'translateX(-100%)',
            opacity: drag ? 1 : panelPresence.shown ? 1 : layout.rail ? 0 : 1,
            transition: drag && !drag.settling ? 'none' : transition }}>
            <NavPanel {...panelProps} panelRef={panelRef} />
          </div>
        </>
      )}

      {/* Systems Explorer. */}
      {explorerPresence.mounted && (
        <>
          {!layout.explorerFull && (
            <div aria-hidden onClick={() => setExplorer(null)} style={{ position: 'fixed', top: 0, right: 0, bottom: 0,
              left: layout.railWidth, background: t.overlay, zIndex: Z.sidebar + 2,
              opacity: explorerPresence.shown ? 1 : 0, transition: `opacity ${NAV_MS}ms ${NAV_EASE}` }} />
          )}
          <div style={{ position: 'fixed', top: 0, bottom: 0, left: layout.railWidth,
            width: layout.explorerFull ? '100%' : layout.explorerWidth, zIndex: Z.sidebar + 3,
            paddingTop: layout.explorerFull ? 'env(safe-area-inset-top)' : 0, background: t.bg, boxSizing: 'border-box',
            borderRight: layout.explorerFull ? 'none' : `1px solid ${t.border}`,
            boxShadow: layout.explorerFull ? 'none' : `32px 0 80px -28px ${t.shadowStrong}`,
            transform: explorerPresence.shown ? 'none' : layout.explorerFull ? 'translateY(18px)' : 'translateX(-20px)',
            opacity: explorerPresence.shown ? 1 : 0, transition }}>
            <SystemsExplorer t={t} isDark={isDark} full={layout.explorerFull} width={layout.explorerWidth}
              initialQuery={explorer?.query || ''} stats={stats} activeSystem={activeSystem} inSystem={inSystem}
              onOpenSystem={openSystem} onClose={() => setExplorer(null)} autoFocusSearch={!layout.explorerFull}
              onManage={onManageSystems ? () => { setExplorer(null); onManageSystems(); } : undefined}
              sheetRef={explorerRef} />
          </div>
        </>
      )}
    </>
  );
}
