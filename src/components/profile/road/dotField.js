// components/profile/road/dotField.js
//
// One dot per note, drawn on a canvas behind the hero and calendar. A dot
// waits in its week on the chart and flies to its own day as the calendar
// scrolls into view. Runs only while something is moving.
import { dow, fmt } from '../../../lib/examRoad';

const MAX_DOTS = 3000; // beyond this, one dot stands for several notes
const MAX_ROWS = 48;
const TURN = Math.PI * 2;
const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/** What the chart spans: from the plan's first weeks to the finish date. */
export function chartRange(plan) {
  const { today, exam, start, wait } = plan;
  const from = Math.max(start, today - 84), w0 = from - dow(from);
  // A finish date years away is drawn no further than this; its date is still written in full.
  const far = Math.max(exam, Math.min(wait || 0, today + Math.max(3 * (exam - today), 120)));
  const squeeze = wait && wait > far ? (far - exam) / (wait - exam) : 1;
  const see = (d) => (d <= exam ? d : exam + (d - exam) * squeeze);
  const unsee = (v) => (v <= exam ? v : exam + (v - exam) / squeeze);
  const weeks = Math.max(Math.floor((exam - w0) / 7) + 2, Math.floor((far - w0) / 7) + 1);
  return { w0, weeks, see, unsee, x: (d) => (see(d) - w0) / 7 / weeks, dayAt: (f) => unsee(f * weeks * 7 + w0) };
}

export function createDotField({ canvas, flow, track, scroller, onDate, onSettled, still }) {
  const cx = canvas.getContext('2d');
  const dots = [];
  let m = null, G = null, C = {}, raf = 0, last = 0, shown = null, wave = 0, edge = -1, t0 = 0, intro = !still, live = true, dragging = false, Q = 1;

  const count = (d) => (d < m.plan.today ? m.plan.doneBy[d] || 0 : m.plan.by[d] || 0);

  function measure() {
    const { plan, range } = m, box = flow.getBoundingClientRect(), w = track.clientWidth;
    if (!w) return;
    const cols = w < 560 ? 2 : 3, cw = (w - 20) / range.weeks, p = cw / (cols + 0.5), wk = {};
    for (let d = range.w0; d < plan.exam; d++) { const i = Math.floor((d - range.w0) / 7); wk[i] = (wk[i] || 0) + count(d); }
    const most = Math.max(Math.min(plan.left, (plan.left / (plan.exam - plan.today)) * 7), ...Object.values(wk));
    m.per = Math.max(1, Math.ceil(plan.total / MAX_DOTS), Math.ceil(most / (cols * MAX_ROWS)));
    const vh = scroller.clientHeight, rows = Math.max(1, Math.ceil(most / m.per / cols));
    const py = Math.min(p * (w < 560 ? 1.4 : 1), (vh * (vh < 720 ? 0.26 : 0.34)) / rows, 14), h = Math.max(24, rows * py);
    track.style.setProperty('--h', `${Math.round(h)}px`);
    const tr = track.getBoundingClientRect();
    G = { cols, cw, p, py, h: Math.round(h), x: tr.left - box.left, base: tr.top - box.top + Math.round(h), cell: {} };
    flow.querySelectorAll('[data-dots]').forEach(e => {
      const r = e.getBoundingClientRect(), s = e.firstElementChild.getBoundingClientRect(), c = w < 560 ? 5 : 7, gap = Math.min(w < 560 ? 6.4 : 8.4, (r.width - 6) / c);
      const y = s.bottom - box.top + 11;
      G.cell[+e.dataset.dots] = { x: r.left - box.left + r.width / 2 - ((c - 1) * gap) / 2, y, c, gap, max: Math.max(1, Math.floor((r.bottom - box.top - 4 - y) / gap + 1)) * c };
    });
    const W = Math.ceil(box.width), H = Math.ceil(box.height);
    Q = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== W * Q || canvas.height !== H * Q) { canvas.width = W * Q; canvas.height = H * Q; canvas.style.width = `${W}px`; canvas.style.height = `${H}px`; }
  }

  function assign() {
    if (!G) return;
    const { plan, range, F } = m, { today, exam } = plan;
    let i = 0, seen = 0;
    const inWeek = {};
    const put = (day, home, slot, done) => {
      if (seen++ % m.per) return;
      const o = dots[i] || (dots[i] = { x: 0, y: 0, r: 0, c: 0, q: (i * 0.618) % 1, at: 0, fresh: true });
      i++;
      const w = Math.floor((range.see(day) - range.w0) / 7), j = inWeek[w] = (inWeek[w] ?? -1) + 1, cell = G.cell[home], n = Math.floor(slot / m.per);
      const fits = cell && n < cell.max;
      o.cx = G.x + w * G.cw + ((j % G.cols) + 0.5) * G.p + G.p * 0.2;
      o.cy = G.base - (Math.floor(j / G.cols) + 0.5) * G.py;
      o.cr = Math.min(G.p, G.py) * 0.4;
      o.done = done; o.w = w; o.live = true; o.lost = day >= exam;
      o.gx = fits ? cell.x + (n % cell.c) * cell.gap : null;
      o.gy = fits ? cell.y + Math.floor(n / cell.c) * cell.gap : null;
      o.gr = fits ? cell.gap * 0.34 : 0;
      if (o.fresh) {
        o.fresh = false; o.x = o.cx; o.y = o.cy;
        if (intro) {
          o.at = t0 + (done ? 0 : o.lost ? 620 + (range.see(day) - exam) * 7 + o.q * 160 : 140 + Math.min(480, (day - today) * 4));
          if (o.lost) { o.x = G.x + ((exam - range.w0) / 7) * G.cw - 6; o.y = o.cy - 20 - o.q * G.h * 0.6; }
        }
      }
    };
    for (let d = range.w0; d < today; d++) for (let q = 0, c = count(d); q < c; q++) put(d, d, q, true);
    // On time: each note sits on its planned day. Otherwise at the pace that ends on day F.
    const byPlan = F === null || F === exam - 1; // null: no pace yet, so nothing is predicted
    let j = 0;
    for (let d = today; d < exam; d++) for (let q = 0, c = count(d); q < c; q++, j++) put(byPlan ? d : today + Math.floor((j / plan.left) * (F - today + 1)), d, q, d === today && q < plan.did);
    for (; i < dots.length; i++) dots[i].live = false;
  }

  const release = () => { edge = scroller.scrollTop < 24 ? -1 : scroller.getBoundingClientRect().top + scroller.clientHeight * 0.86 - flow.getBoundingClientRect().top; };
  const go = () => { if (!raf && live) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  function tick(now) {
    const dt = Math.min(40, now - last);
    last = now; raf = 0;
    if (!m || !G) return;
    let busy = false;
    if (m.F !== null) {
      if (now > t0 + (intro ? 620 : 0)) {
        if (shown === null) shown = still ? m.F : Math.min(m.plan.exam, m.F);
        shown += (m.F - shown) * (still || dragging ? 1 : 1 - Math.exp(-dt / (intro ? 340 : 110)));
        if (Math.abs(m.F - shown) < 1.2) shown = m.F; else busy = true;
      } else busy = true;
      onDate(Math.round(shown ?? Math.min(m.plan.exam, m.F)));
    }
    const wt = (now - wave) / 1000;
    if (wave && wt < 1.1) busy = true;
    cx.setTransform(Q, 0, 0, Q, 0, 0);
    cx.clearRect(0, 0, canvas.width, canvas.height);
    for (const o of dots) {
      if (now < o.at) { busy = true; continue; }
      const home = o.live && o.gx !== null && o.gy < edge, tx = home ? o.gx : o.cx, ty = home ? o.gy : o.cy, tr = !o.live ? 0 : home ? o.gr : o.cr, tc = o.lost && !home ? 1 : 0;
      // x and y settle at different speeds, so a note travels on a curve and can be redirected mid-flight
      const kx = still ? 1 : 1 - Math.exp(-dt / (80 + o.q * 70)), ky = still ? 1 : 1 - Math.exp(-dt / (130 + o.q * 120)), kr = still ? 1 : 1 - Math.exp(-dt / 110);
      o.x += (tx - o.x) * kx; o.y += (ty - o.y) * ky; o.r += (tr - o.r) * kr; o.c += (tc - o.c) * kr;
      if (Math.abs(tx - o.x) + Math.abs(ty - o.y) > 0.3 || Math.abs(tr - o.r) > 0.05 || Math.abs(tc - o.c) > 0.02) busy = true;
      else { o.x = tx; o.y = ty; o.r = tr; o.c = tc; }
      const a = o.done ? C.ac : C.soft, b = C.red;
      if (home) { cx.fillStyle = `rgba(${o.lost ? b : a},.2)`; cx.beginPath(); cx.arc(o.cx, o.cy, o.cr, 0, TURN); cx.fill(); }
      let r = o.r;
      if (wave && !home) { const u = wt * 1.5 - o.w / m.range.weeks; if (u > 0 && u < 0.4) r *= 1 + 0.45 * Math.sin((u / 0.4) * Math.PI); }
      if (r < 0.1) continue;
      cx.fillStyle = `rgb(${a.map((v, i) => (v + (b[i] - v) * o.c) | 0)})`;
      cx.beginPath(); cx.arc(o.x, o.y, r, 0, TURN); cx.fill();
    }
    if (!busy && intro) { intro = false; onSettled(); }
    if (busy) go();
  }

  const resized = () => { if (m) { measure(); assign(); release(); go(); } };
  const scrolled = () => { release(); go(); };
  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resized);
  watch?.observe(flow); watch?.observe(scroller);
  scroller.addEventListener('scroll', scrolled, { passive: true });

  return {
    update({ plan, range, F, layout, colours, drag }) {
      const first = !m, safeBefore = m && m.F !== null && m.F < m.plan.exam, moved = first || m.layout !== layout || m.plan !== plan, per = m?.per || 1;
      if (first) t0 = performance.now();
      if (drag) { intro = false; dots.forEach(o => { o.at = 0; }); }
      dragging = drag;
      m = { plan, range, F, layout, per };
      C = { ac: colours.dark ? [88, 146, 255] : rgb(colours.ac), soft: rgb(colours.soft), red: rgb(colours.red) };
      if (moved) measure();
      assign(); release();
      if (!first && !still && F !== null && F < plan.exam && !safeBefore) wave = performance.now() + 260;
      go();
    },
    destroy() { live = false; cancelAnimationFrame(raf); watch?.disconnect(); scroller.removeEventListener('scroll', scrolled); },
    stats: () => ({ live: dots.filter(o => o.live).length, lost: dots.filter(o => o.live && o.lost).length }),
  };
}

export const bigDate = (n, today, narrow) => (n - today > 330 ? fmt(n, { month: 'short', year: 'numeric' })
  : fmt(n, { day: 'numeric', month: narrow || fmt(n, { day: 'numeric', month: 'long' }).length <= 8 ? 'long' : 'short' }));
