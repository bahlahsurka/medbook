// lib/navLayout.js
//
// How the app's navigation is presented, decided from the window's ACTUAL
// width (not a device label):
//
//   phone   (< 640px)    No rail. The header's menu button opens the
//                        navigation as a drawer; the Systems Explorer opens
//                        full screen.
//   overlay (640–1239px) A slim icon rail is always visible. The expanded
//                        navigation slides over the content (with a scrim),
//                        because pushing the content aside here would leave
//                        it too narrow to read comfortably.
//   push    (>= 1240px)  Same rail. The expanded navigation sits beside the
//                        content and the content contracts to make room
//                        (still at least ~860px wide). It can be pinned open.
//
// The Systems Explorer is always an overlay (or full screen on phones): it's
// a wide browsing surface, and squeezing the content to fit it would defeat
// the point.

export const NAV = {
  railWidth: 76,
  panelWidth: 304,
  phoneMax: 640,      // below this: no rail
  pushMin: 1240,      // from here: the expanded panel pushes content
  explorerMax: 920,
};

export function navLayoutFor(width) {
  const w = Math.max(0, Number(width) || 0);
  if (w < NAV.phoneMax) {
    return {
      mode: 'phone', rail: false, railWidth: 0, push: false,
      panelWidth: Math.max(260, Math.min(360, w - 40)),
      explorerWidth: w, explorerFull: true,
    };
  }
  const push = w >= NAV.pushMin;
  return {
    mode: push ? 'push' : 'overlay', rail: true, railWidth: NAV.railWidth, push,
    panelWidth: NAV.panelWidth,
    explorerWidth: Math.min(NAV.explorerMax, w - NAV.railWidth - 40),
    explorerFull: false,
  };
}
