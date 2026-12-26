// components/profile/road/helix.js
//
// The line to the exam, on a canvas: one dot per note, stacked in its week.
// While the finish date is held, the dots swarm into a double helix that winds
// tighter as the days get fuller, with a red rung for every mock test. Letting
// go drops them back into their weeks, and notes fly to their new days.
// Runs only while something is moving.
import { dow, fmt } from '../../../lib/examRoad';

const MAX_DOTS = 1500; // beyond this, one dot stands for several notes
const TURN = Math.PI * 2;
export const EASE = 'cubic-bezier(.23,1,.32,1)';
export const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** A one-off animation of an element's own transform or opacity. */
export const play = (el, frames, opts) => (el && el.animate && !calm() ? el.animate(frames, { duration: 300, easing: EASE, fill: 'backwards', ...opts }) : undefined);

export const bigDate = (n, today, narrow) => (n - today > 330 ? fmt(n, { month: 'short', year: 'numeric' })
  : fmt(n, { day: 'numeric', month: narrow && fmt(n, { day: 'numeric', month: 'long' }).length > 8 ? 'short' : 'long' }));

/** The earliest finish the handle reaches: two fifths of the way to the exam. */
export const earliest = ({ today, exam }) => Math.min(exam - 1, today + Math.ceil((exam - today) * 0.4));

/** What the line spans: from this plan's first weeks to the exam, or to the finish date when that is later. */
export function lineRange({ today, exam, start, wait }) {
  const from = Math.max(start, today - 84), first = from - dow(from);
  // A finish date years away is drawn no further than this; its date is still written in full.
  const far = Math.max(exam, Math.min(wait || 0, today + Math.max(3 * (exam - today), 120)));
  const squeeze = wait && wait > far ? (far - exam) / (wait - exam) : 1;
  const see = (d) => (d <= exam ? d : exam + (d - exam) * squeeze);
  const end = Math.max(far, exam + (exam - first) * 0.04), span = end - first;
  return { first, end, span, see, x: (d) => (see(d) - first) / span, dayAt: (f) => { const v = first + f * span; return v <= exam ? v : exam + (v - exam) / squeeze; } };
}

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
function fit(canvas, w, h) {
  const q = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * q), H = Math.round(h * q);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
  const x = canvas.getContext('2d');
  x.setTransform(q, 0, 0, q, 0, 0);
  x.clearRect(0, 0, w, h);
  return x;
}

export function createHelix({ hero, line, canvas, scroller, still, intro: withIntro }) {
  const $ = (s) => hero.querySelector(s);
  let m = null, dots = [], pastDots = 0, per = 1, raf = 0, last = 0, alive = true;
  let F = 0, open = 0, speed = 0, held = false, until = 0, turn = 0, wound = 0, switched = 0, wave = 0, intro = 0;
  let fly = [], sky = null;

  const kick = () => { if (!raf && alive && m) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  // One dot per note, or per few notes when there are too many to tell apart.
  function measure() {
    const { plan, range } = m, W = line.clientWidth, weeks = range.span / 7, cw = W / weeks, small = W < 440;
    const tall = line.offsetHeight - 58, span = Math.max(plan.wait || 0, plan.exam - 1) - plan.today + 1;
    const days = Object.keys(plan.doneBy).map(Number).filter(d => d >= range.first).sort((a, b) => a - b), week = {};
    days.forEach(d => { const w = Math.floor((d - range.first) / 7); week[w] = (week[w] || 0) + plan.doneBy[d]; });
    const inWeek = (n) => (plan.left / Math.max(1, n)) * Math.min(7, n), usual = Math.max(1, inWeek(span), ...Object.values(week));
    per = Math.max(1, Math.ceil(plan.total / MAX_DOTS), Math.ceil(Math.max(usual, inWeek(earliest(plan) - plan.today + 1)) / ((cw * tall) / 9)));
    // As far apart as lets the fullest week fill most of the height.
    const apart = Math.max(3, Math.min(small ? 6 : 8, Math.sqrt((cw * tall * 0.72 * per) / usual))), cols = Math.max(1, Math.floor(cw / apart)), at = [];
    let sum = 0;
    days.forEach(d => { sum += plan.doneBy[d]; while (at.length < Math.round(sum / per)) at.push(d); });
    pastDots = at.length;
    const count = pastDots + Math.round(plan.left / per);
    if (dots.length !== count) dots = Array.from({ length: count }, (_, i) => dots[i] || { x: null, y: 0, r: 0, z: 0, q: (i * 0.618) % 1, day: 0 });
    dots.forEach((o, i) => { o.day = at[i] ?? 0; });
    Object.assign(m, { W, cw, cols, small, tall, gapX: cw / (cols + 0.5), apart, pastRows: Math.ceil(Math.max(0, ...Object.values(week)) / per / cols) });
  }

  function draw(now, dt) {
    const { plan, range, W, cw, cols, small, tall, gapX, apart, pastRows, tests, colours: C, words } = m;
    if (!W) return false;
    const { today, exam, left, did } = plan, x = fit(canvas, W + 28, tall + 40), ox = 14, oy = 14, X = (d) => range.x(d) * W;
    const end = X(F), ex = X(exam), late = F >= exam, cy = tall / 2, amp = tall * 0.39, gap = small ? 10 : 14;
    // Fuller days, shorter turns.
    const own = left / Math.max(1, m.slowest - today + 1), ratio = left ? left / Math.max(1, F - today + 1) / own : 1;
    const k = TURN / (Math.max(58, Math.min(190, 187 / ratio)) * Math.max(0.6, Math.min(1, W / 700)));
    const on = wound === 1, front = (now - switched) * 1.5, share = Math.max(0, Math.min(1, open)), rows = {}, strands = [[], []];
    const env = (s) => 0.12 + 0.88 * ease(s / 46) * ease((end - s) / 50), swell = (now - wave) / 900;
    const doneDots = pastDots + Math.round(did / per), future = dots.length - pastDots;
    const daysTo = Math.max(1, F + 1 - today), gapY = Math.min(apart, tall / Math.max(1, pastRows, Math.ceil(((left / daysTo) * Math.min(7, daysTo)) / per / cols) + 1));
    let moving = false;

    dots.forEach((o, i) => {
      const past = i < pastDots, day = past ? o.day : today + ((i - pastDots + 0.5) / future) * (F + 1 - today);
      const w = Math.floor((range.see(day) - range.first) / 7), j = rows[w] = (rows[w] ?? -1) + 1;
      let tx = w * cw + ((j % cols) + 0.75) * gapX, ty = Math.max(1, tall - (Math.floor(j / cols) + 0.5) * gapY), tr = Math.min(2.8, Math.min(gapX, gapY) * 0.42), tz = 0;
      const s = X(past ? day + o.q : day);
      if (!still && (on ? front > end - s : switched && front <= end - s)) {
        const part = i % 6, side = part < 3 ? 1 : -1;
        if (part === 5) { // a rung between the strands
          const u = Math.min(end - 4, (Math.floor(s / gap) + 0.5) * gap);
          tx = u; ty = cy + (((i * 7) % 11) / 5.5 - 1) * Math.sin(k * u + turn) * amp * env(u); tr = 1.25;
        } else {
          tz = side * Math.cos(k * s + turn);
          tx = s + (o.q - 0.5) * 3; ty = cy + side * Math.sin(k * s + turn) * amp * env(s) + (o.q - 0.5) * 4; tr = (small ? 1.75 : 2.1) + 0.85 * tz;
        }
      }
      if (o.x === null || still || !dt) { o.x = tx; o.y = ty; o.r = tr; o.z = tz; } else {
        // Across and down settle at different speeds, so a dot travels on a curve and can be turned mid-flight.
        const kx = 1 - Math.exp(-dt / (0.05 + o.q * 0.06)), ky = 1 - Math.exp(-dt / (0.07 + o.q * 0.1)), kr = 1 - Math.exp(-dt / 0.09);
        o.x += (tx - o.x) * kx; o.y += (ty - o.y) * ky; o.r += (tr - o.r) * kr; o.z += (tz - o.z) * kr;
        if (Math.abs(tx - o.x) + Math.abs(ty - o.y) > 0.4) moving = true;
      }
      o.c = i < doneDots ? C.ac : day >= exam ? C.late : C.soft;
      strands[o.z >= 0 ? 1 : 0].push(o);
    });

    const dot = (px, py, r, c) => { x.fillStyle = c; x.beginPath(); x.arc(ox + px, oy + py, r, 0, TURN); x.fill(); };
    const rung = (u, y) => { x.beginPath(); x.moveTo(ox + u, oy + cy - y); x.lineTo(ox + u, oy + cy + y); x.stroke(); };
    if (share > 0.02) {
      x.lineWidth = 1.25; x.globalAlpha = 0.3 * share;
      for (let u = gap * 1.5; u < end - 8; u += gap) if (front >= end - u) { x.strokeStyle = u > ex ? C.late : C.ac; rung(u, Math.sin(k * u + turn) * amp * env(u)); }
      x.lineWidth = 2.5; x.strokeStyle = C.red; x.globalAlpha = share;
      tests.forEach(d => { const u = X(d), y = Math.sin(k * u + turn) * amp * env(u); if (u < end - 4 && front >= end - u) { rung(u, y); dot(u, cy - y, 3.6, C.red); dot(u, cy + y, 3.6, C.red); } });
    }
    strands.forEach(list => list.forEach(o => {
      let r = o.r;
      if (wave && swell < 1.2) { const u = swell * 1.25 - o.x / W; if (u > 0 && u < 0.3) r *= 1 + 0.55 * Math.sin((u / 0.3) * Math.PI); }
      x.globalAlpha = 1 - share * 0.21 * (1 - o.z);
      if (r > 0.2) dot(o.x, o.y, r, o.c);
    }));
    x.globalAlpha = 1;
    tests.forEach(d => { dot(X(d), tall + 11, small ? 6 : 7.5, C.sf); dot(X(d), tall + 11, small ? 4 : 5, C.red); });

    // The parts that are ordinary elements follow along, without a render.
    const upTo = `${range.x(Math.min(F, exam)) * 100}%`, l2 = $('.xr-l2');
    $('.xr-l1').style.width = upTo;
    l2.style.left = upTo; l2.style.right = late ? `${100 - range.x(F) * 100}%` : 0;
    hero.toggleAttribute('data-late', late);
    const knob = $('.xr-knob'), big = $('[data-date]');
    if (knob) knob.style.left = `${range.x(F) * 100}%`;
    if (big) big.textContent = words(Math.round(F));
    return moving;
  }

  // Notes in flight over the page, drawn above everything the app scrolls.
  function flight(now) {
    if (!fly.length) { sky?.remove(); sky = null; return; }
    if (!sky) { sky = document.createElement('canvas'); sky.setAttribute('aria-hidden', 'true'); sky.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:30'; document.body.appendChild(sky); }
    const x = fit(sky, window.innerWidth, window.innerHeight), top = scroller.scrollTop;
    fly = fly.filter(o => now < o.t + o.d);
    fly.forEach(o => {
      const u = (now - o.t) / o.d;
      if (u < 0) return;
      const e = 1 - (1 - u) ** 2.6, i = 1 - e;
      x.globalAlpha = Math.min(1, u * 7, (1 - u) * 6); x.fillStyle = m.colours.ac;
      x.beginPath(); x.arc(i * i * o.x + 2 * i * e * o.mx + e * e * o.X, i * i * o.y + 2 * i * e * o.my + e * e * o.Y - top, 3.4 - 1.1 * u, 0, TURN); x.fill();
    });
  }
  const send = (a, b, wait, d) => {
    const bend = ((b[0] * 7 + b[1] * 3) % 60) - 30;
    fly.push({ x: a[0], y: a[1], X: b[0], Y: b[1], mx: (a[0] + b[0]) / 2 + bend * 1.6, my: Math.min(a[1], b[1]) + Math.abs(a[1] - b[1]) * 0.32 - 26, t: performance.now() + wait, d });
  };
  const mid = (el) => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2 + scroller.scrollTop]; };
  const onLine = (d) => { const b = line.getBoundingClientRect(); return [b.left + m.range.x(Math.min(d, m.F)) * b.width, b.top + b.height * 0.4 + scroller.scrollTop]; };

  function tick(now) {
    const dt = Math.min(0.034, (now - last) / 1000);
    last = now; raf = 0;
    let busy = false;
    if (intro) {
      const u = Math.max(0, Math.min(1, (now - intro) / 1500)), from = m.plan.today + Math.min(6, (m.F - m.plan.today) / 4);
      F = from + (m.F - from) * (1 - (1 - u) ** 2.4); busy = true;
      if (u >= 1) intro = 0;
    } else if (held || Math.abs(m.F - F) < 0.15) F = m.F;
    else { F += (m.F - F) * (1 - Math.exp(-dt / 0.13)); busy = true; }
    const to = held || intro || now < until ? 1 : 0;
    if (to !== wound) { wound = to; switched = now; }
    speed += (-(to ? 150 : 95) * (open - to) - (to ? 19 : 13) * speed) * dt; open += speed * dt;
    if (Math.abs(open - to) + Math.abs(speed) * 0.1 < 0.004) { open = to; speed = 0; } else busy = true;
    turn -= dt * (1.1 + 1.3 * Math.abs(open));
    if (wave && now - wave > 1100) wave = 0;
    const moving = draw(now, dt);
    flight(now);
    if (busy || moving || to || wave || fly.length || now - switched < 1200) kick();
  }

  const o = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (m && line.clientWidth !== m.W) { measure(); draw(performance.now(), 0); kick(); } });
  o?.observe(line);

  return {
    update(next) {
      const first = !m, was = m?.F, resized = first || m.plan.total !== next.plan.total || m.plan.today !== next.plan.today || m.plan.exam !== next.plan.exam || m.plan.left !== next.plan.left || m.plan.wait !== next.plan.wait;
      m = { ...(m || {}), ...next, slowest: Math.max(next.plan.wait || 0, next.plan.exam - 1) };
      if (resized) measure();
      if (first) {
        F = m.F;
        if (withIntro && !still && m.plan.left > m.plan.did) { intro = performance.now() + 120; open = 1; wound = 1; switched = intro - 400; F = m.plan.today + Math.min(6, (m.F - m.plan.today) / 4); }
      } else if (still) F = m.F;
      if (!first && was >= m.plan.exam && m.F < m.plan.exam) wave = performance.now(); // in time now
      draw(performance.now(), 0.001);
      if (!still) kick();
    },
    hold(v) { held = v; intro = 0; if (!still) kick(); },
    /** Opens the helix for a moment, for a tap or a key. */
    nudge(ms) { intro = 0; until = performance.now() + ms; if (!still) kick(); },
    /** Planned days on screen catch their notes. `from` is an element, or nothing for the line itself. */
    deal(cells, { from, wait = 0, fill } = {}) {
      if (still || !m) return;
      cells.forEach((el, i) => {
        const w = wait + i * (cells.length > 12 ? 16 : 42), b = mid(el), a = from ? mid(from) : onLine(+el.dataset.d);
        for (let q = 0; q < 3; q++) send(a, b, w + q * 46, 520 + (i % 5) * 34);
        if (fill) play(el, [{ backgroundColor: 'transparent' }, {}], { delay: w + 430, duration: 260 });
        play(el, [{ transform: 'none' }, { transform: 'scale(1.09)' }, { transform: 'none' }], { delay: w + 500, fill: 'none' });
      });
      kick();
    },
    /** A day's notes leave it for the others, or come to it from them. */
    gather(cells, to) { if (still || !m) return; cells.forEach((el, i) => send(mid(el), mid(to), i * 9, 520)); kick(); },
    /** Notes done since last time go into the ring. */
    ring(from, svg, n) {
      if (still || !m) return;
      const a = mid(from), z = mid(svg), r = svg.getBoundingClientRect().width * 0.44;
      for (let i = 0; i < n; i++) { const g = (i / n) * TURN - TURN / 4; send(a, [z[0] + Math.cos(g) * r, z[1] + Math.sin(g) * r], 300 + i * 38, 560); }
      kick();
    },
    destroy() { alive = false; cancelAnimationFrame(raf); o?.disconnect(); sky?.remove(); },
  };
}
