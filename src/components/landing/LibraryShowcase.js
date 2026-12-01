// components/landing/LibraryShowcase.js
//
// "This is what all those scattered notes become." — the lead feature: the
// same SIADH fact from the problem scene, now kept once, in a MedBook
// library. The three feature chips are live: hovering, focusing or tapping
// one lights up the part of the note it describes (formatting kept, the five
// highlight colours, the pin), so each claim points at the real thing.
import { useRef, useState } from 'react';
import { useTheme, RADIUS } from '../../lib/theme';
import { HL_COLORS, resolveHL } from '../../lib/highlights';
import { IconPin, IconImages, IconSearch } from '../../lib/icons';
import { gsap, useGSAP, MOTION_OK } from './gsap';
import { DISPLAY_FONT, landingPalette, markStyle } from './landingTheme';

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
      tl.from(q('.mb-lib-copy > *'), { y: 26, opacity: 0, duration: 0.7, ease: 'power2.out', stagger: 0.09 }, 0)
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
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 72 }}>
        <div className="mb-lib-head" style={{ textAlign: 'center' }}>
          <h2 style={{ margin: '0 auto', maxWidth: 860, fontFamily: DISPLAY_FONT, fontWeight: 700,
            fontSize: 'clamp(34px, 4.6vw, 60px)', lineHeight: 1.06, letterSpacing: '-1.5px', color: P.ink }}>
            This is what all those scattered notes become.
          </h2>
        </div>

        <div className="mb-lib-lead" style={{ display: 'flex', flexWrap: 'wrap', gap: 56, alignItems: 'center' }}>
          <div className="mb-lib-copy" style={{ flex: '1 1 400px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 34 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 30, fontWeight: 700, letterSpacing: '-0.6px',
                lineHeight: 1.15, color: P.ink }}>Your medicine, in your own words</h3>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.65, color: P.muted }}>
                Whatever you learn from a lecture, a textbook, a question bank or a ward round, you keep it here the way
                you understood it, with your own wording, your own highlights and your own screenshots.
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 30, fontWeight: 700, letterSpacing: '-0.6px',
                lineHeight: 1.15, color: P.ink }}>Organised the way your brain works</h3>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.65, color: P.muted }}>
                Sort your notes into your own folders by organ system, name them, colour them and arrange them however
                makes sense to you, so you always know exactly where something lives.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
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

          <LibraryWindow P={P} isDark={isDark} focus={active} />
        </div>
      </div>
    </section>
  );
}
