// components/systemHeader/PatternBackdrop.js
//
// The System page's generative backdrop: contour lines, like an atlas plate,
// drawn by one small WebGL fragment shader on one canvas. The field is a sum
// of a few plane waves whose directions, sizes and phases come from the
// system's NAME (so every system has its own plate and keeps it), tinted
// with the system's colour. Every fourth contour is a little heavier, like
// the index lines on a survey map.
//
// Motion: each wave advances a whole number of cycles per LOOP_MS, so the
// drift loops seamlessly. It is constant motion, so it is linear: no easing.
//
// Cost control:
//   - drawn at most 30 times a second, at CSS-pixel resolution;
//   - held while the page scrolls (useScrolling), so the entry list scrolls
//     with the GPU to itself;
//   - only while `running` (the hero is on screen, the tab is visible, no
//     battery saver, motion allowed). Otherwise one still frame is drawn
//     and the loop stops completely;
//   - the canvas is a transparent overlay (premultiplied alpha), so it
//     needs no background colour and costs nothing to composite.
//
// Readability: the shader is told where the header's text sits (every
// element marked data-bd-text inside the hero) and keeps the pattern down
// to a trace under it, so text contrast is the same at every frame.
// On a phone the text spans the whole header, so that would hide nearly all
// of the pattern: LOOK lets more through there, as far as 4.5:1 text allows.
import React, { useEffect, useRef } from 'react';
import { hexToRgb } from '../../lib/backdropColor';

const LOOP_MS = 32000;
const FRAME_MS = 1000 / 30;
// Drawn at CSS-pixel resolution: the lines are thin, soft and faint, so
// device pixels would cost 2-4x the fill rate for no visible gain.
const MAX_DPR = 1;
const WAVES = 6;
// lines: line, index line, wash opacity. quiet: how much of that is left
// under the text, and far from the icon.
const LOOK = {
  wide:  { dark: { lines: [0.3, 0.5, 0.08], quiet: [0.07, 0.3] }, light: { lines: [0.28, 0.46, 0.05], quiet: [0.07, 0.3] } },
  phone: { dark: { lines: [0.5, 0.7, 0.1], quiet: [0.4, 0.6] }, light: { lines: [0.42, 0.58, 0.05], quiet: [0.2, 0.6] } },
};

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;
const FRAG = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec2 uRes;        // canvas size, device px
uniform float uDpr;
uniform float uPhase;     // 0..1 around the loop
uniform vec3 uTint;
uniform vec4 uW[${WAVES}];      // kx, ky, phase, amplitude
uniform float uN[${WAVES}];     // whole cycles per loop
uniform vec2 uWarp;       // warp phases
uniform vec4 uText;       // text box, css px (x0, y0, x1, y1), y down
uniform vec2 uFocus;      // icon centre, css px
uniform vec3 uAlpha;      // line, index line, wash
uniform vec2 uQuiet;      // share left under the text, far from the icon
const float TAU = 6.2831853;
const float SCALE = 150.0; // css px per field unit
const float LEVELS = 3.2;

void main() {
  vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 size = uRes / uDpr;
  vec2 p = css / SCALE;
  float ph = uPhase * TAU;
  // A slow, looping domain warp keeps the lines organic rather than wavy.
  p += 0.22 * vec2(sin(1.3 * p.y + ph + uWarp.x), sin(1.1 * p.x - ph + uWarp.y));

  float f = 0.0;
  for (int i = 0; i < ${WAVES}; i++) {
    f += uW[i].w * sin(dot(uW[i].xy, p) + uW[i].z + ph * uN[i]);
  }
  // A gentle rise under the icon, so the contours gather around it.
  vec2 fp = uFocus / SCALE;
  f += 1.1 * exp(-dot(p - fp, p - fp) / 0.55);

  float v = f * LEVELS;
  float w = max(fwidth(v), 1e-4);
  float dist = abs(fract(v - 0.5) - 0.5) / w;          // px to the nearest contour
  float idx = floor(v + 0.5);
  float isIdx = 1.0 - step(0.5, mod(idx, 4.0));
  float halfW = mix(0.5, 0.8, isIdx) * uDpr;
  float line = clamp(halfW + 0.5 - dist, 0.0, 1.0);

  // Where the pattern may show.
  vec2 dxy = max(max(uText.xy - css, css - uText.zw), 0.0);
  float mText = mix(uQuiet.x, 1.0, smoothstep(6.0, 64.0, length(dxy)));
  float mBottom = smoothstep(size.y, size.y * 0.5, css.y);
  float r2 = dot(css - uFocus, css - uFocus) / pow(max(size.y, 280.0), 2.0);
  float mFocus = mix(uQuiet.y, 1.0, exp(-r2 * 1.4));
  float mask = mText * mBottom * mFocus;

  float a = line * mix(uAlpha.x, uAlpha.y, isIdx) * mask + uAlpha.z * exp(-r2 * 2.2) * mText * mBottom;
  gl_FragColor = vec4(uTint * a, a);
}`;

// FNV-1a + mulberry32: a stable little random stream per system name.
function seeded(name) {
  let h = 2166136261;
  for (const ch of String(name || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function wavesFor(name) {
  const rnd = seeded(name);
  const base = rnd() * Math.PI;
  const w = [], n = [];
  for (let i = 0; i < WAVES; i++) {
    const ang = base + (i * Math.PI) / WAVES + (rnd() - 0.5) * 0.7; // spread out, never all parallel
    const k = 0.7 + rnd() * 1.1;
    w.push(Math.cos(ang) * k, Math.sin(ang) * k, rnd() * Math.PI * 2, (0.45 + rnd() * 0.4) / Math.sqrt(k));
    n.push((rnd() < 0.5 ? -1 : 1) * (i < 4 ? 1 : 2));
  }
  return { w, n, warp: [rnd() * 6.28, rnd() * 6.28] };
}

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

function setup(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl || !gl.getExtension('OES_standard_derivatives')) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(prog, n);
  return { gl, u: { res: u('uRes'), dpr: u('uDpr'), phase: u('uPhase'), tint: u('uTint'), w: u('uW'), n: u('uN'),
    warp: u('uWarp'), text: u('uText'), focus: u('uFocus'), alpha: u('uAlpha'), quiet: u('uQuiet') } };
}

/** Text box and icon centre inside the hero, in css px. */
function measure(hero) {
  const box = hero.getBoundingClientRect();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  hero.querySelectorAll('[data-bd-text]').forEach(el => {
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
  });
  const text = x0 === Infinity ? [0, 0, 0, 0] : [x0 - box.left, y0 - box.top, x1 - box.left, y1 - box.top];
  const f = hero.querySelector('[data-bd-focus]')?.getBoundingClientRect();
  const focus = f && f.width ? [f.left + f.width / 2 - box.left, f.top + f.height / 2 - box.top] : [box.width * 0.82, box.height * 0.45];
  return { w: box.width, h: box.height, text, focus };
}

export default function PatternBackdrop({ name, tint, isDark, isMobile, running, heroRef }) {
  const canvasRef = useRef(null);
  const stateRef = useRef(null);       // { ctx, layout, elapsed, raf, last, ... }
  const propsRef = useRef({});
  propsRef.current = { name, tint, isDark, isMobile, running };

  // One GL context for the life of the hero.
  useEffect(() => {
    const canvas = canvasRef.current; const hero = heroRef.current;
    if (!canvas || !hero) return undefined;
    let ctx = null;
    try { ctx = setup(canvas); } catch { ctx = null; }
    if (!ctx) { canvas.style.display = 'none'; return undefined; }
    const st = { ctx, layout: null, elapsed: 0, raf: 0, last: 0, waves: null, wavesFor: null, lost: false };
    stateRef.current = st;

    const draw = () => {
      if (st.lost || !st.layout) return;
      const { gl, u } = st.ctx; const p = propsRef.current; const L = st.layout;
      if (st.wavesFor !== p.name) { st.waves = wavesFor(p.name); st.wavesFor = p.name; }
      const rgb = (hexToRgb(p.tint) || [37, 99, 235]).map(c => c / 255);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.res, canvas.width, canvas.height);
      gl.uniform1f(u.dpr, L.dpr);
      gl.uniform1f(u.phase, (st.elapsed % LOOP_MS) / LOOP_MS);
      gl.uniform3f(u.tint, rgb[0], rgb[1], rgb[2]);
      gl.uniform4fv(u.w, st.waves.w);
      gl.uniform1fv(u.n, st.waves.n);
      gl.uniform2f(u.warp, st.waves.warp[0], st.waves.warp[1]);
      gl.uniform4f(u.text, ...L.text);
      gl.uniform2f(u.focus, ...L.focus);
      const look = LOOK[p.isMobile ? 'phone' : 'wide'][p.isDark ? 'dark' : 'light'];
      gl.uniform3f(u.alpha, ...look.lines);
      gl.uniform2f(u.quiet, ...look.quiet);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    st.draw = draw;

    const relayout = () => {
      const m = measure(hero);
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const w = Math.max(1, Math.round(m.w * dpr)), h = Math.max(1, Math.round(m.h * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      st.layout = { dpr, text: m.text, focus: m.focus };
      draw();
    };
    st.relayout = relayout;
    const ro = new ResizeObserver(relayout);
    ro.observe(hero);
    hero.querySelectorAll('[data-bd-text],[data-bd-focus]').forEach(el => ro.observe(el));
    relayout();

    const onLost = (e) => { e.preventDefault(); st.lost = true; };
    // Phones take the GPU back from apps in the background. Everything on the
    // context is gone by then, so it's built again; the loop just carries on.
    const onRestored = () => {
      try { st.ctx = setup(canvas) || st.ctx; } catch { return; }
      st.lost = false; relayout();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      ro.disconnect(); cancelAnimationFrame(st.raf); canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      st.ctx.gl.getExtension('WEBGL_lose_context')?.loseContext();
      stateRef.current = null;
    };
  }, [heroRef]);

  // Name / colour / theme changes: redraw (and re-measure: the title changed).
  useEffect(() => { stateRef.current?.relayout?.(); }, [name, tint, isDark, isMobile]);

  // The single animation loop, only while running.
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return undefined;
    if (!running) { cancelAnimationFrame(st.raf); st.raf = 0; st.draw(); return undefined; }
    st.last = performance.now();
    const tick = (now) => {
      st.raf = requestAnimationFrame(tick);
      const dt = now - st.last;
      if (dt < FRAME_MS - 2) return;
      st.last = now; st.elapsed += Math.min(dt, 100); // a long stall never jumps the pattern
      st.draw();
    };
    st.raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(st.raf); st.raf = 0; };
  }, [running]);

  return (
    <canvas ref={canvasRef} aria-hidden="true" className="mb-bd-canvas"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }} />
  );
}
