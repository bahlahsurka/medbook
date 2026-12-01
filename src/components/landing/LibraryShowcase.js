// components/landing/LibraryShowcase.js
//
// "This is what all those scattered notes become." — the lead feature: the
// same SIADH fact from the problem scene, now kept once, in a MedBook
// library. Its two headlines are live tiles (sources landing in your own
// words; folders you can rearrange and recolour), and the three feature
// chips under the library window light up the part of the note they
// describe (formatting kept, the five highlight colours, the pin), so each
// claim points at the real thing.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTheme, RADIUS } from '../../lib/theme';
import { HL_COLORS, resolveHL } from '../../lib/highlights';
import { IconPin, IconImages, IconSearch } from '../../lib/icons';
import { gsap, Flip, ScrollTrigger, useGSAP, MOTION_OK } from './gsap';
import { DISPLAY_FONT, HAND_FONT, landingPalette, markStyle } from './landingTheme';

const FOLDERS = [
  { name: 'Cardiology', color: '#E11D48' },
  { name: 'Pulmonology', color: '#0891B2' },
  { name: 'Nephrology', active: true },
  { name: 'Neurology', color: '#7C3AED' },
  { name: 'Endocrine', color: '#D97706' },
  { name: 'GI & Hepatology', color: '#16A34A' },
];

const CHIPS = [
  { key: 'paste', label: 'Paste from anywhere, formatting kept' },
  { key: 'highlight', label: 'Highlight in five colours' },
  { key: 'pin', label: 'Pin what matters most' },
];

function LibraryWindow({ P, isDark, focus }) {
  const hl = HL_COLORS.map(c => resolveHL(c, isDark));
  const ring = (on) => ({
    borderRadius: 10, transition: 'box-shadow .25s ease, background-color .25s ease',
    boxShadow: on ? `0 0 0 2px ${P.accent}, 0 0 0 6px ${P.accentSoft}` : '0 0 0 0 transparent',
  });
  const mark = (i) => ({ ...markStyle(hl[i].bg, hl[i].text),
    outline: focus === 'highlight' ? `2px solid ${hl[i].text}33` : 'none', outlineOffset: 1 });

  return (
    <div className="mb-lib-window" style={{ flex: '1.25 1 520px', minWidth: 0, background: P.card,
      border: `1px solid ${P.line}`, borderRadius: 22, boxShadow: P.shadow, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', borderBottom: `1px solid ${P.lineSoft}` }}>
        <span style={{ fontFamily: DISPLAY_FONT, fontWeight: 800, fontSize: 16, color: P.accent }}>MedBook</span>
        <span style={{ flex: 1, maxWidth: 260, marginLeft: 'auto', fontSize: 13, color: P.faint, background: P.chip,
          borderRadius: 10, padding: '7px 12px', display: 'flex', alignItems: 'center', gap: 7 }}>
          <IconSearch size={12} aria-hidden="true" /> Search your library
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap' }}>
        <nav className="mb-lib-folders" aria-label="Your folders" style={{ flex: '0 1 190px', minWidth: 0, padding: '16px 12px',
          borderRight: `1px solid ${P.lineSoft}`, background: P.cardAlt, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.8, textTransform: 'uppercase', color: P.faint,
            padding: '4px 10px 8px' }}>Your folders</div>
          {FOLDERS.map(f => (
            <div key={f.name} className="mb-lib-folder" style={{ display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 10px', borderRadius: 10, fontSize: 14,
              fontWeight: f.active ? 600 : 400, color: f.active ? P.ink : P.body,
              background: f.active ? P.accentSoft : 'transparent' }}>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: f.active ? P.accent : f.color, flexShrink: 0 }} />
              {f.name}
            </div>
          ))}
          <div className="mb-lib-folder" style={{ padding: '8px 10px', fontSize: 14, color: P.faint }}>+ New folder</div>
        </nav>

        <article className="mb-lib-note" style={{ flex: '1 1 300px', minWidth: 0, padding: '24px 26px 28px',
          display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: P.accent, background: P.accentSoft, borderRadius: 999,
              padding: '4px 10px' }}>Nephrology</span>
            <span style={{ ...ring(focus === 'pin'), display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12,
              padding: '3px 8px', color: focus === 'pin' ? P.accent : P.faint, fontWeight: focus === 'pin' ? 600 : 400 }}>
              <IconPin size={11} aria-hidden="true" /> Pinned
            </span>
          </div>
          <h4 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 24, fontWeight: 700, letterSpacing: '-0.4px', color: P.ink }}>
            Hyponatremia: SIADH
          </h4>
          <div style={{ ...ring(focus === 'paste'), padding: '2px 4px', margin: '0 -4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: P.body }}>
              <strong style={{ color: P.ink }}>Euvolemic</strong> hyponatremia with{' '}
              <span className="mb-lib-mark" style={mark(0)}>inappropriately concentrated urine</span>.
              Always <span className="mb-lib-mark" style={mark(1)}>check volume status first</span>.
            </p>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, lineHeight: 1.8, color: P.body }}>
              <li>Urine osm <span className="mb-lib-mark" style={mark(2)}>&gt; 100</span>, urine Na{' '}
                <span className="mb-lib-mark" style={mark(2)}>&gt; 40</span></li>
              <li>Differs from <span className="mb-lib-mark" style={mark(3)}>cerebral salt wasting</span> by volume status</li>
              <li>Correct slowly: <span className="mb-lib-mark" style={mark(4)}>risk of ODS</span></li>
            </ul>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
            {['Your screenshot', 'Lecture slide'].map(label => (
              <div key={label} style={{ width: 112, height: 72, borderRadius: 10, background: P.chip, display: 'flex',
                flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 11, color: P.faint }}>
                <IconImages size={14} aria-hidden="true" />{label}
              </div>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
}

// ── The two headline tiles ─────────────────────────────────────────────────
// Each headline is a small live tile with a one-line caption, instead of a
// paragraph: the first shows notes from different places landing in your
// own words (pick a source, or let it cycle); the second is a folder list
// you can rearrange and recolour, the way the app's own folders work.
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function tileSpotlight(e) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

function TileHeading({ P, title, caption }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 'clamp(22px, 2.2vw, 26px)', fontWeight: 700,
        letterSpacing: '-0.5px', lineHeight: 1.15, color: P.ink }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: P.muted }}>{caption}</p>
    </div>
  );
}

const SOURCES = [
  { key: 'Lecture', before: 'SIADH: ', mark: 'euvolemic hyponatremia', after: ' with concentrated urine.', hl: 0 },
  { key: 'Textbook', before: 'Causes: ', mark: 'small cell lung cancer', after: ', CNS disease, SSRIs.', hl: 1 },
  { key: 'Question bank', before: 'Trap: ', mark: 'cerebral salt wasting', after: ' looks the same, but the patient is dry.', hl: 3 },
  { key: 'Ward round', before: 'Fluid restrict first. ', mark: 'Correct slowly', after: ': risk of ODS.', hl: 4 },
];

function SourcesTile({ P, isDark }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(false);
  const box = useRef(null);
  const note = useRef(null);
  const first = useRef(true);
  const src = SOURCES[index];
  const hl = resolveHL(HL_COLORS[src.hl], isDark);

  // Each new note slides in and its highlight is drawn across it.
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reducedMotion() || !note.current) return;
    gsap.fromTo(note.current, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power2.out' });
    gsap.fromTo(note.current.querySelector('.mb-src-mark'), { backgroundSize: '0% 100%' },
      { backgroundSize: '100% 100%', duration: 0.5, delay: 0.25, ease: 'power1.inOut' });
  }, [index]);

  // Until the visitor picks a source, cycle through them while on screen.
  useEffect(() => {
    if (picked || reducedMotion() || !box.current) return undefined;
    let timer = null;
    const st = ScrollTrigger.create({
      trigger: box.current, start: 'top 85%', end: 'bottom 15%',
      onToggle: (self) => {
        clearInterval(timer);
        if (self.isActive) timer = setInterval(() => setIndex(i => (i + 1) % SOURCES.length), 2800);
      },
    });
    return () => { clearInterval(timer); st.kill(); };
  }, [picked]);

  return (
    <div ref={box} className="mb-lib-tile" onPointerMove={tileSpotlight}>
      <TileHeading P={P} title="Your medicine, in your own words"
        caption="Lecture, textbook, question bank or ward round. Kept your way." />
      <div role="group" aria-label="Where the note came from" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {SOURCES.map((s, i) => {
          const on = i === index;
          return (
            <button key={s.key} type="button" aria-pressed={on} className="mb-src-chip"
              onClick={() => { setPicked(true); setIndex(i); }}
              style={{ fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', borderRadius: 999,
                padding: '6px 12px', color: on ? '#fff' : P.body, background: on ? P.accent : P.chip,
                border: `1px solid ${on ? P.accent : P.chipLine}`,
                transition: 'background-color .25s ease, color .25s ease, border-color .25s ease' }}>
              {s.key}
            </button>
          );
        })}
      </div>
      <div style={{ position: 'relative', background: P.cardAlt, border: `1px solid ${P.lineSoft}`, borderRadius: 14,
        padding: '16px 18px 18px', minHeight: 92, overflow: 'hidden', flex: 1, display: 'flex', flexDirection: 'column',
        justifyContent: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.6, textTransform: 'uppercase', color: P.faint }}>
            From {src.key.toLowerCase()}
          </span>
          <span style={{ flex: 1 }} />
          <span aria-hidden="true" style={{ fontFamily: HAND_FONT, fontSize: 20, color: P.accent, lineHeight: 1,
            transform: 'rotate(-4deg)' }}>my words</span>
        </div>
        <p ref={note} aria-live="polite" style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: P.body }}>
          {src.before}<span className="mb-src-mark" style={{ ...markStyle(hl.bg, hl.text), fontWeight: 600 }}>{src.mark}</span>{src.after}
        </p>
      </div>
    </div>
  );
}

const FOLDER_COLOURS = ['#E11D48', '#D97706', '#16A34A', '#0891B2', '#2563EB', '#7C3AED'];
const START_FOLDERS = [
  { name: 'Cardiology', colour: 0 },
  { name: 'Neurology', colour: 5 },
  { name: 'Nephrology', colour: 4 },
  { name: 'Endocrine', colour: 1 },
];

function FoldersTile({ P }) {
  const [folders, setFolders] = useState(START_FOLDERS);
  const [moved, setMoved] = useState(null);
  const list = useRef(null);
  const flipState = useRef(null);
  const touched = useRef(false);

  const snapshot = () => { if (list.current && !reducedMotion()) flipState.current = Flip.getState(list.current.querySelectorAll('[data-folder]')); };
  const moveUp = (name) => {
    snapshot();
    setMoved(name);
    setFolders(fs => { const f = fs.find(x => x.name === name); return [f, ...fs.filter(x => x.name !== name)]; });
  };
  const recolour = (name) => setFolders(fs => fs.map(f => (f.name === name ? { ...f, colour: (f.colour + 1) % FOLDER_COLOURS.length } : f)));

  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    if (state) Flip.from(state, { duration: 0.55, ease: 'power3.inOut', absolute: false });
  }, [folders]);

  // Once, as it arrives: Nephrology moves to the top by itself, so the tile
  // shows what it does before anyone touches it.
  useEffect(() => {
    if (reducedMotion() || !list.current) return undefined;
    let timer = null;
    const st = ScrollTrigger.create({
      trigger: list.current, start: 'top 75%', once: true,
      onEnter: () => { timer = setTimeout(() => { if (!touched.current) moveUp('Nephrology'); }, 900); },
    });
    return () => { clearTimeout(timer); st.kill(); };
  }, []);

  return (
    <div className="mb-lib-tile" onPointerMove={tileSpotlight}>
      <TileHeading P={P} title="Organised the way your brain works"
        caption="Your folders, by organ system. Named, coloured and arranged by you." />
      <ul ref={list} aria-label="Folders" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {folders.map((f, i) => {
          const c = FOLDER_COLOURS[f.colour];
          const top = i === 0;
          return (
            <li key={f.name} data-folder={f.name} data-flip-id={f.name} style={{ display: 'flex', alignItems: 'center', gap: 10,
              background: top ? `${c}14` : P.cardAlt, border: `1px solid ${top ? `${c}55` : P.lineSoft}`, borderRadius: 12,
              padding: '4px 6px 4px 8px', transition: 'background-color .3s ease, border-color .3s ease' }}>
              <button type="button" className="mb-folder-dot" aria-label={`Change ${f.name} colour`}
                onClick={() => { touched.current = true; recolour(f.name); }}
                style={{ width: 28, height: 28, borderRadius: 999, border: 'none', background: 'transparent', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }}>
                <span style={{ width: 12, height: 12, borderRadius: 999, background: c, boxShadow: `0 0 0 3px ${c}26`,
                  transition: 'background-color .3s ease, box-shadow .3s ease' }} />
              </button>
              <button type="button" className="mb-folder-name" disabled={top}
                aria-label={top ? `${f.name} is at the top` : `Move ${f.name} to the top`}
                onClick={() => { touched.current = true; moveUp(f.name); }}
                style={{ flex: 1, minWidth: 0, textAlign: 'left', fontFamily: 'inherit', fontSize: 15,
                  fontWeight: top ? 600 : 500, color: top ? P.ink : P.body, background: 'transparent', border: 'none',
                  padding: '8px 4px', cursor: top ? 'default' : 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                {top
                  ? <span style={{ fontSize: 11, fontWeight: 600, color: c, letterSpacing: 0.4,
                      animation: moved === f.name && !reducedMotion() ? 'mb-fold-pop .45s ease' : 'none' }}>Top</span>
                  : <span className="mb-folder-up" aria-hidden="true" style={{ fontSize: 15, color: P.faint }}>↑</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div style={{ fontSize: 12, color: P.faint }}>Tap a folder to move it up, or its dot to recolour.</div>
    </div>
  );
}

export default function LibraryShowcase() {
  const { t, isDark } = useTheme();
  const P = landingPalette(t, isDark);
  const root = useRef(null);
  const [focus, setFocus] = useState(null);
  const [pinnedFocus, setPinnedFocus] = useState(null); // a tap keeps a chip lit (touch screens)
  const active = focus || pinnedFocus;

  const { contextSafe } = useGSAP(() => {
    const q = gsap.utils.selector(root);
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      gsap.from(q('.mb-lib-head > *'), { y: 30, opacity: 0, duration: 0.8, ease: 'power3.out', stagger: 0.08,
        scrollTrigger: { trigger: root.current, start: 'top 80%', once: true } });
      const tl = gsap.timeline({ scrollTrigger: { trigger: q('.mb-lib-lead')[0], start: 'top 75%', once: true } });
      tl.from(q('.mb-lib-tiles > *, .mb-lib-chips'), { y: 26, opacity: 0, duration: 0.7, ease: 'power2.out', stagger: 0.12 }, 0)
        .from(q('.mb-lib-window'), { y: 70, rotationX: 9, transformPerspective: 1400, transformOrigin: '50% 100%',
          opacity: 0, duration: 1, ease: 'power3.out' }, 0.1)
        .from(q('.mb-lib-folder'), { x: -14, opacity: 0, duration: 0.45, ease: 'power2.out', stagger: 0.05 }, 0.45)
        .from(q('.mb-lib-note > *'), { y: 14, opacity: 0, duration: 0.5, ease: 'power2.out', stagger: 0.07 }, 0.55)
        .fromTo(q('.mb-lib-mark'), { backgroundSize: '0% 100%' },
          { backgroundSize: '100% 100%', duration: 0.35, ease: 'power1.inOut', stagger: 0.12 }, 1.0);
    });
  }, { scope: root });

  // "Highlight in five colours": redraw the highlights, one after another.
  const replayMarks = contextSafe(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    gsap.fromTo(root.current.querySelectorAll('.mb-lib-mark'), { backgroundSize: '0% 100%' },
      { backgroundSize: '100% 100%', duration: 0.3, ease: 'power1.inOut', stagger: 0.09, overwrite: true });
  });
  const enter = (key) => { setFocus(key); if (key === 'highlight') replayMarks(); };

  return (
    <section id="mb-land-features" ref={root} style={{ padding: 'clamp(80px, 9vw, 120px) 24px 40px', background: P.page }}>
      <style>{`
        /* The two headline tiles side by side (equal height), then the
           library window at its natural height with its chips under it. */
        .mb-lib-lead { display:flex; flex-direction:column; gap:40px; }
        .mb-lib-tiles { display:grid; grid-template-columns:minmax(0, 1fr); gap:20px; align-items:stretch; }
        .mb-lib-main { display:flex; flex-direction:column; gap:18px; min-width:0; width:100%; max-width:1000px; margin:0 auto; }
        .mb-lib-main .mb-lib-window { flex:none !important; }
        @media (min-width: 760px) { .mb-lib-tiles { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
        .mb-lib-tile { position:relative; isolation:isolate; display:flex; flex-direction:column; gap:16px; min-width:0;
          background:${P.card}; border:1px solid ${P.line}; border-radius:20px; padding:26px; box-sizing:border-box;
          transition:transform .35s cubic-bezier(.2,.7,.2,1), box-shadow .35s ease; }
        .mb-lib-tile::before { content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none; z-index:-1;
          background:radial-gradient(340px circle at var(--mx, 50%) var(--my, 0%), ${P.accentSoft}, transparent 60%);
          opacity:0; transition:opacity .3s ease; }
        @media (hover:hover) {
          .mb-lib-tile:hover { transform:translateY(-4px); box-shadow:${P.shadowSm}; }
          .mb-lib-tile:hover::before { opacity:1; }
          .mb-folder-name:not(:disabled):hover .mb-folder-up { color:${P.accent} !important; transform:translateY(-2px); }
          .mb-folder-dot:hover span { transform:scale(1.25); }
        }
        .mb-folder-up, .mb-folder-dot span { display:inline-block; transition:transform .2s ease, color .2s ease, background-color .3s ease; }
        .mb-src-chip:focus-visible, .mb-folder-dot:focus-visible, .mb-folder-name:focus-visible, .mb-lib-chip:focus-visible {
          outline:2px solid ${P.accent}; outline-offset:2px; }
        @keyframes mb-fold-pop { 0% { transform:scale(.4); opacity:0; } 70% { transform:scale(1.15); opacity:1; } 100% { transform:scale(1); } }
        @media (max-width: 640px) { .mb-lib-tile { padding:22px; } }
        @media (prefers-reduced-motion: reduce) { .mb-lib-tile, .mb-folder-up, .mb-folder-dot span { transition:none !important; } }
      `}</style>
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 72 }}>
        <div className="mb-lib-head" style={{ textAlign: 'center' }}>
          <h2 style={{ margin: '0 auto', maxWidth: 860, fontFamily: DISPLAY_FONT, fontWeight: 700,
            fontSize: 'clamp(34px, 4.6vw, 60px)', lineHeight: 1.06, letterSpacing: '-1.5px', color: P.ink }}>
            This is what all those scattered notes become.
          </h2>
        </div>

        <div className="mb-lib-lead">
          <div className="mb-lib-tiles">
            <SourcesTile P={P} isDark={isDark} />
            <FoldersTile P={P} />
          </div>
          <div className="mb-lib-main">
            <LibraryWindow P={P} isDark={isDark} focus={active} />
            <div className="mb-lib-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              {CHIPS.map(c => {
                const on = active === c.key;
                return (
                  <button key={c.key} type="button" className="mb-lib-chip" aria-pressed={pinnedFocus === c.key}
                    onMouseEnter={() => enter(c.key)} onMouseLeave={() => setFocus(null)}
                    onFocus={() => enter(c.key)} onBlur={() => setFocus(null)}
                    onClick={() => { setPinnedFocus(p => (p === c.key ? null : c.key)); if (c.key === 'highlight') replayMarks(); }}
                    style={{ fontFamily: 'inherit', fontSize: 14, fontWeight: 500, cursor: 'pointer',
                      color: on ? P.accent : P.body, background: on ? P.accentSoft : P.chip,
                      border: `1px solid ${on ? P.accent : P.chipLine}`, borderRadius: 999, padding: '8px 14px',
                      transition: 'background-color .2s ease, border-color .2s ease, color .2s ease' }}>
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
