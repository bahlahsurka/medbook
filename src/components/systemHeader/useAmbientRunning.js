// components/systemHeader/useAmbientRunning.js
//
// Whether the System header's ambient motion should run right now: the
// header is at least partly on screen, the tab/app is visible, the device
// isn't saving battery (as far as the browser can tell: on battery at 20%
// or less, or Data Saver on), and motion is allowed (`still` false).
import { useEffect, useState } from 'react';

export default function useAmbientRunning(ref, still) {
  const [onScreen, setOnScreen] = useState(true);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  const [lowPower, setLowPower] = useState(() => !!(typeof navigator !== 'undefined' && navigator.connection?.saveData));

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);

  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  useEffect(() => {
    let battery = null, gone = false;
    const check = () => setLowPower(!!navigator.connection?.saveData || (!!battery && !battery.charging && battery.level <= 0.2));
    navigator.getBattery?.().then(b => {
      if (gone) return;
      battery = b; check();
      b.addEventListener('levelchange', check); b.addEventListener('chargingchange', check);
    }).catch(() => {});
    return () => {
      gone = true;
      if (battery) { battery.removeEventListener('levelchange', check); battery.removeEventListener('chargingchange', check); }
    };
  }, []);

  return !still && onScreen && visible && !lowPower;
}

/**
 * True while the page is being scrolled (and for a moment after). The
 * backdrop holds its drift then, so scrolling the entry list never shares
 * the GPU with it; nobody watches a 32-second drift mid-scroll anyway.
 */
export function useScrolling(idleMs = 250) {
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    let timer = 0, on = false;
    const onScroll = () => {
      if (!on) { on = true; setScrolling(true); }
      clearTimeout(timer);
      timer = setTimeout(() => { on = false; setScrolling(false); }, idleMs);
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { window.removeEventListener('scroll', onScroll, { capture: true }); clearTimeout(timer); };
  }, [idleMs]);
  return scrolling;
}
