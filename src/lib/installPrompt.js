// lib/installPrompt.js
//
// Keeps Chrome/Edge/Android's "beforeinstallprompt" event so the landing
// page can offer a one-tap "Install MedBook" button. The browser fires the
// event once, early, usually before the (lazily loaded) landing page is on
// screen, so it is captured here from index.js at startup. preventDefault()
// is deliberately NOT called: the browser's own install UI (address-bar
// icon, Android's mini-infobar) keeps working exactly as before; this only
// remembers the event so the page can also show its own button.
let deferred = null;
let installed = false;
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

export function initInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => { deferred = e; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}

export function installState() {
  const standalone = typeof window !== 'undefined'
    && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);
  return { canPrompt: !!deferred && !installed && !standalone, installed: installed || !!standalone };
}

// Shows the browser's install dialog. Resolves to 'accepted', 'dismissed'
// or 'unavailable' (no saved event, or the browser refused to show it).
export async function promptInstall() {
  const e = deferred;
  if (!e) return 'unavailable';
  deferred = null; // an event can only be prompted once
  notify();
  try {
    await e.prompt();
    const choice = await e.userChoice;
    if (choice?.outcome === 'accepted') installed = true;
    notify();
    return choice?.outcome || 'dismissed';
  } catch {
    return 'unavailable';
  }
}

export function subscribeInstall(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
