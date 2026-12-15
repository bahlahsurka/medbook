// lib/appVersion.js
//
// Tells the app when a newer build has been deployed. An installed app or a
// tab Android keeps alive in the background can run the build it first
// loaded for hours, so a fix that's already live never reaches it until a
// full restart. When the app comes back to the foreground (at most every
// five minutes) this compares the main script it is running with the one
// in the deployed asset-manifest.json.
import { useEffect, useState } from 'react';

const MIN_GAP_MS = 5 * 60 * 1000;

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

/** true once a newer build than the running one is deployed. */
export function useNewVersionAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const running = runningMainScript();
    if (!running) return undefined;      // dev server / tests: nothing to compare
    let last = 0; let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState === 'hidden' || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      try {
        const deployed = await deployedMainScript();
        if (!stopped && deployed && deployed !== running) setAvailable(true);
      } catch { /* offline: try again next time */ }
    };
    const timer = setTimeout(check, 20000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, []);
  return available;
}
