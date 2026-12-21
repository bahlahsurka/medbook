// lib/useStudyFullscreen.js
//
// Full screen for a study screen, the same way the Review Queue does it:
// the screen covers the whole app (the caller renders a fixed layer when
// `fullscreen` is true) and the browser goes truly full screen where it's
// allowed (not on iPhone Safari, where the in-app layer alone applies).
//   - Esc, Back, or the browser's own exit leave it.
//   - It leaves by itself when `active` turns false (paused, finished).
//   - On Android the browser shows its own "drag from the top to exit"
//     notice over the bottom of the screen for a few seconds; `noticeLift`
//     is true meanwhile so the caller can lift its bottom buttons above it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBackClose } from './backStack';

export const FS_NOTICE_LIFT_MS = 8000;
export const FS_NOTICE_LIFT_PX = 112;

export function useStudyFullscreen(active) {
  const [fullscreen, setFullscreen] = useState(false);
  const [noticeLift, setNoticeLift] = useState(false);
  const timer = useRef(null);

  const endLift = useCallback(() => { clearTimeout(timer.current); timer.current = null; setNoticeLift(false); }, []);

  const enter = useCallback(async () => {
    setFullscreen(true);
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen({ navigationUI: 'hide' });
    } catch { /* not allowed/supported: the in-app layer still applies */ }
    try { if (document.fullscreenElement) await navigator.keyboard?.lock?.(['Escape']); } catch { /* unsupported */ }
    if (document.fullscreenElement && /Android/i.test(navigator.userAgent || '')) {
      clearTimeout(timer.current);
      setNoticeLift(true);
      timer.current = setTimeout(endLift, FS_NOTICE_LIFT_MS);
    }
  }, [endLift]);

  const exit = useCallback(() => {
    endLift();
    setFullscreen(false);
    try { navigator.keyboard?.unlock?.(); } catch { /* unsupported */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, [endLift]);

  useBackClose(fullscreen, exit); // Back leaves full screen first

  // The browser's own exit (Esc without a keyboard lock, a swipe, F11…).
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) { endLift(); setFullscreen(false); try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ } }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [endLift]);

  useEffect(() => { if (fullscreen && !active) exit(); }, [fullscreen, active, exit]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, []);

  return { fullscreen, enter, exit, noticeLift };
}
