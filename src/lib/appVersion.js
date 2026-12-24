// lib/appVersion.js
//
// Tells the app when a newer build has been deployed. An installed app or a
// tab Android keeps alive in the background can run the build it first
// loaded for hours, so a fix that's already live never reaches it until a
// full restart. When the app comes back to the foreground (at most every
// five minutes) this compares the main script it is running with the one
// in the deployed asset-manifest.json.
//
// Coming back to a screen where nothing can be lost reloads into the new build
// by itself. Anywhere else the "new version" banner shows, and the person
// chooses when.
import { useEffect, useRef, useState } from 'react';

const MIN_GAP_MS = 5 * 60 * 1000;
const RELOADED_KEY = 'mb.autoReloadedTo';

export function runningMainScript(doc = typeof document !== 'undefined' ? document : null) {
  const el = doc && doc.querySelector('script[src*="/static/js/main."]');
  if (!el) return null;
  try { return new URL(el.getAttribute('src'), 'https://x').pathname; } catch { return null; }
}

export async function deployedMainScript(fetchImpl = fetch) {
  const res = await fetchImpl('/asset-manifest.json', { cache: 'no-store' });
  if (!res.ok) return null;
  const m = await res.json();
  return (m && m.files && m.files['main.js']) || null;
}

let working = 0;
/** Keeps the app from reloading itself until background work (`promise`) is done. */
export async function holdReload(promise) {
  working += 1;
  try { return await promise; } finally { working -= 1; }
}

// Anything open on top of the screen: a dialog, or whatever Back would close (lib/backStack.js).
const somethingOpen = () => !!document.querySelector('[aria-modal="true"]') || !!window.history.state?.usr?.mbOverlays?.length;

// Once per version, so a device that keeps getting the old build can't loop.
function firstReloadTo(version) {
  try {
    if (sessionStorage.getItem(RELOADED_KEY) === version) return false;
    sessionStorage.setItem(RELOADED_KEY, version);
    return true;
  } catch { return false; }
}

/**
 * true once a newer build than the running one is deployed and the person
 * should be asked. `idleScreen`: the current screen holds nothing unsaved.
 */
export function useNewVersionAvailable(idleScreen = false, reload = () => window.location.reload()) {
  const [available, setAvailable] = useState(false);
  const idle = useRef(idleScreen);
  idle.current = idleScreen;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const running = runningMainScript();
    if (!running) return undefined;      // dev server / tests: nothing to compare
    let last = 0, stopped = false, found = false, wasHidden = false, touched = false;
    const check = async () => {
      if (stopped) return;
      if (document.visibilityState === 'hidden') { wasHidden = true; return; }
      const cameBack = wasHidden;
      wasHidden = false;
      if (found ? !cameBack : Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      touched = false;
      try {
        const deployed = await deployedMainScript();
        if (stopped || !deployed || deployed === running) return;
        found = true;
        // Only on return, and never under someone's finger.
        if (cameBack && !touched && document.visibilityState !== 'hidden' && idle.current && !working && !somethingOpen() && firstReloadTo(deployed)) reloadRef.current();
        else setAvailable(true);
      } catch { /* offline: try again next time */ }
    };
    const touch = () => { touched = true; };
    const timer = setTimeout(check, 20000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    return () => {
      stopped = true; clearTimeout(timer);
      document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check);
      window.removeEventListener('pointerdown', touch, true); window.removeEventListener('keydown', touch, true);
    };
  }, []);
  return available;
}
