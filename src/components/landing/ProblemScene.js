// components/landing/ProblemScene.js
//
// "Sound familiar?" — the problem, told with the same fact scattered across
// five places (notebook, notes app, sticky note, a PDF, somewhere else).
//
// Laptop and up, with motion allowed: the scene pins while you scroll and the
// fragments converge into one MedBook note, the moment the transition line
// ("MedBook is where all of it goes from now on.") arrives. Everywhere else
// (phones, reduced motion) the same content is composed statically: the
// fragments sit in a row (a swipeable strip on phones) and the transition
// line follows them.
import { useRef } from 'react';
import { useTheme, RADIUS } from '../../lib/theme';
import { HL_COLORS, resolveHL } from '../../lib/highlights';
import { gsap, useGSAP, CINEMATIC, MOTION_OK } from './gsap';
import { DISPLAY_FONT, HAND_FONT, landingPalette, markStyle } from './landingTheme';

// Physical objects keep their own colours in either theme (paper is paper).
const PAPER = { ink: '#23324D', text: '#3B4150', faint: '#8A8F9C', rule: '#DCE6F7', margin: '#F3B4B4',
  sticky: '#FCE68A', stickyInk: '#4A3A06', hl: '#FDE68A', bar: '#E3E5EA',
  shadow: '0 1px 2px rgba(17,19,24,.06), 0 12px 28px rgba(17,19,24,.10)' };

function Fragment({ caption, rotate, offset = 0, width, children }) {
  return (
    <figure className="mb-pb-frag" style={{ margin: 0, width, marginTop: offset, transform: `rotate(${rotate}deg)` }}>
      <div className="mb-pb-frag-in">
        {children}
        <figcaption className="mb-pb-cap">{caption}</figcaption>
      </div>
    </figure>
  );
}

function Fragments({ P }) {
  const card = { boxShadow: PAPER.shadow, boxSizing: 'border-box', textAlign: 'left' };
  return (
    <>
      <Fragment caption="Your notebook" rotate={-3} offset={18} width={230}>
        <div style={{ ...card, height: 180, background: '#FFFFFF', borderRadius: 6, position: 'relative',
          backgroundImage: `repeating-linear-gradient(180deg, transparent 0 27px, ${PAPER.rule} 27px 28px)`,
          padding: '18px 18px 18px 30px' }}>
          <div aria-hidden="true" style={{ position: 'absolute', left: 20, top: 0, bottom: 0, width: 1, background: PAPER.margin }} />
          <p style={{ margin: 0, fontFamily: HAND_FONT, fontSize: 23, lineHeight: '28px', color: PAPER.ink }}>
            Hyponatremia —<br />SIADH = euvolemic,<br />urine osm HIGH
          </p>
        </div>
      </Fragment>

      <Fragment caption="Your notes app" rotate={2} width={230}>
        <div style={{ ...card, height: 180, background: '#FFFFFF', borderRadius: 16, padding: 18,
          display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: PAPER.faint }}>Tuesday, 11:42 PM</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#111318' }}>rounds q's</div>
          <div style={{ fontSize: 14, lineHeight: 1.5, color: PAPER.text }}>
            SIADH vs cerebral salt wasting?? both low Na… ask resident tmrw
          </div>
        </div>
      </Fragment>

      <Fragment caption="A sticky note" rotate={-1.5} offset={30} width={190}>
        <div style={{ ...card, height: 170, background: PAPER.sticky, borderRadius: 2, padding: 20,
          boxShadow: '0 1px 2px rgba(17,19,24,.08), 0 14px 26px rgba(120,90,0,.16)' }}>
          <p style={{ margin: 0, fontFamily: HAND_FONT, fontSize: 26, lineHeight: 1.15, color: PAPER.stickyInk }}>
            Na &lt; 135 → check volume status first!!
          </p>
        </div>
      </Fragment>

      <Fragment caption="A PDF at 2 a.m." rotate={3} offset={8} width={240}>
        <div style={{ ...card, height: 186, background: '#FFFFFF', borderRadius: 4, padding: 18,
          display: 'flex', flexDirection: 'column', gap: 7 }}>
          {[92, 84].map(w => <div key={w} style={{ height: 6, width: `${w}%`, background: PAPER.bar, borderRadius: 3 }} />)}
          <p style={{ margin: '2px 0', fontSize: 12, lineHeight: 1.55, color: PAPER.text }}>
            <span style={{ background: PAPER.hl }}>…euvolemic hyponatremia with inappropriately concentrated urine…</span>
          </p>
          {[88, 70].map(w => <div key={w} style={{ height: 6, width: `${w}%`, background: PAPER.bar, borderRadius: 3 }} />)}
          <div style={{ marginTop: 'auto', fontSize: 10, color: PAPER.faint }}>Chapter 7 · p. 214</div>
        </div>
      </Fragment>

      <Fragment caption="Somewhere else" rotate={-2} offset={24} width={170}>
        <div style={{ height: 170, border: `2px dashed ${P.line === '#E6E8EC' ? '#C9CDD6' : P.line}`, borderRadius: 14,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18, boxSizing: 'border-box' }}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: P.faint, textAlign: 'center' }}>
            …and a few more places you've already forgotten
          </p>
        </div>
      </Fragment>
    </>
  );
}

// The note everything converges into — the same note the library below
// opens on, so the story carries straight through.
function ConvergedNote({ P, isDark }) {
  const [y, g] = [resolveHL(HL_COLORS[0], isDark), resolveHL(HL_COLORS[1], isDark)];
  return (
    <div className="mb-pb-note" aria-hidden="true" style={{ width: 'min(440px, 86vw)', background: P.card,
      border: `1px solid ${P.line}`, borderRadius: RADIUS.xl2, boxShadow: P.shadow, padding: '22px 24px',
      textAlign: 'left' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: P.accent, background: P.accentSoft,
          borderRadius: 999, padding: '4px 10px' }}>Nephrology</span>
        <span style={{ fontSize: 12, color: P.faint }}>Pinned</span>
      </div>
      <div style={{ fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: 700, letterSpacing: '-0.4px',
        color: P.ink, marginBottom: 8 }}>Hyponatremia: SIADH</div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: P.body }}>
        <strong>Euvolemic</strong> hyponatremia with{' '}
        <span className="mb-pb-mark" style={markStyle(y.bg, y.text)}>inappropriately concentrated urine</span>.
        Always <span className="mb-pb-mark" style={markStyle(g.bg, g.text)}>check volume status first</span>.
      </p>
    </div>
  );
}

export default function ProblemScene() {
  const { t, isDark } = useTheme();
  const P = landingPalette(t, isDark);
  const root = useRef(null);
  const yellow = resolveHL(HL_COLORS[0], isDark);

  useGSAP(() => {
    const q = gsap.utils.selector(root);
    const mm = gsap.matchMedia();

    // Any motion: the headline's highlighter stroke, and the fragments
    // dropping onto the desk as the section arrives.
    mm.add(MOTION_OK, () => {
      gsap.fromTo(q('.mb-pb-hl'), { backgroundSize: '0% 100%' }, {
        backgroundSize: '100% 100%', duration: 0.9, ease: 'power2.inOut',
        scrollTrigger: { trigger: root.current, start: 'top 65%', once: true },
      });
      gsap.from(q('.mb-pb-frag-in'), {
        y: 56, rotation: (i) => (i % 2 ? 6 : -6), opacity: 0, duration: 0.8, ease: 'power3.out',
        stagger: 0.09, scrollTrigger: { trigger: q('.mb-pb-frags')[0], start: 'top 85%', once: true },
      });
      gsap.from(q('.mb-pb-copy > *'), {
        y: 24, opacity: 0, duration: 0.7, ease: 'power2.out', stagger: 0.08,
        scrollTrigger: { trigger: root.current, start: 'top 75%', once: true },
      });
    });

    // Laptop and up: pin the scene and converge the fragments into one note.
    mm.add(CINEMATIC, () => {
      root.current.classList.add('is-cinematic');
      const stage = q('.mb-pb-stage')[0];
      const frags = q('.mb-pb-frag');
      const centerOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      const target = () => centerOf(stage);

      gsap.set(q('.mb-pb-merge'), { opacity: 0 });
      gsap.set(q('.mb-pb-note'), { scale: 0.55, y: 40 });
      gsap.set(q('.mb-pb-line'), { y: 24, opacity: 0 });
      gsap.set(q('.mb-pb-mark'), { backgroundSize: '0% 100%' });

      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: { trigger: stage, start: 'top top', end: '+=170%', pin: true, scrub: 0.8,
          anticipatePin: 1, invalidateOnRefresh: true },
      });
      tl.to(q('.mb-pb-copy'), { y: -70, opacity: 0, duration: 0.3 }, 0.08);
      frags.forEach((f, i) => {
        tl.to(f, {
          x: () => target().x - centerOf(f).x,
          y: () => target().y - centerOf(f).y + 40,
          rotation: 0, scale: 0.32, opacity: 0, ease: 'power2.in', duration: 0.42,
        }, 0.06 + i * 0.035);
      });
      tl.to(q('.mb-pb-merge'), { opacity: 1, duration: 0.12 }, 0.42)
        .to(q('.mb-pb-note'), { scale: 1, y: 0, ease: 'power3.out', duration: 0.3 }, 0.42)
        .to(q('.mb-pb-line'), { y: 0, opacity: 1, ease: 'power2.out', duration: 0.2 }, 0.52)
        .to(q('.mb-pb-mark'), { backgroundSize: '100% 100%', ease: 'power1.inOut', duration: 0.16, stagger: 0.1 }, 0.66)
        .to({}, { duration: 0.12 });
      return () => root.current?.classList.remove('is-cinematic');
    });
  }, { scope: root });

  return (
    <section id="mb-land-problem" ref={root} className="mb-pb" style={{ background: P.band }}>
      <style>{`
        .mb-pb-stage { box-sizing:border-box; padding:clamp(72px,10vw,120px) 24px clamp(48px,7vw,80px);
          display:flex; flex-direction:column; align-items:center; position:relative; overflow:hidden; }
        .mb-pb-copy { max-width:900px; display:flex; flex-direction:column; align-items:center; gap:22px; text-align:center; }
        .mb-pb-frags { margin-top:52px; width:100%; max-width:1180px; display:flex; flex-wrap:wrap;
          justify-content:center; align-items:flex-start; gap:28px; }
        .mb-pb-cap { margin-top:12px; font-size:13px; font-weight:500; color:${P.faint}; text-align:center; }
        .mb-pb-merge { display:flex; flex-direction:column; align-items:center; gap:22px; margin-top:72px; text-align:center; }
        .mb-pb-rule { width:1px; height:64px; background:${P.line}; }
        .mb-pb-note { display:none; }
        .mb-pb.is-cinematic .mb-pb-stage { height:100vh; min-height:680px; justify-content:flex-start; }
        .mb-pb.is-cinematic .mb-pb-merge { position:absolute; inset:0; margin:0; justify-content:center; gap:28px; padding:0 24px; }
        .mb-pb.is-cinematic .mb-pb-rule { display:none; }
        .mb-pb.is-cinematic .mb-pb-note { display:block; }
        @media (max-width: 720px) {
          .mb-pb-frags { flex-wrap:nowrap; justify-content:flex-start; overflow-x:auto; scroll-snap-type:x mandatory;
            padding:18px 24px 26px; margin:36px -24px 0; width:calc(100% + 48px); max-width:none; gap:18px;
            scrollbar-width:none; }
          .mb-pb-frags::-webkit-scrollbar { display:none; }
          .mb-pb-frag { flex:0 0 auto; scroll-snap-align:center; margin-top:0 !important; }
        }
      `}</style>
      <div className="mb-pb-stage">
        <div className="mb-pb-copy">
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, letterSpacing: 1.4, textTransform: 'uppercase', color: P.faint }}>
            Sound familiar?
          </p>
          <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 700, fontSize: 'clamp(34px, 5vw, 64px)',
            lineHeight: 1.06, letterSpacing: '-1.6px', color: P.ink }}>
            You've written the same thing down in so many places you've{' '}
            <span className="mb-pb-hl" style={markStyle(yellow.bg, yellow.text, { pad: '0 8px', radius: 6 })}>lost count.</span>
          </h2>
          <p style={{ margin: 0, maxWidth: 640, fontSize: 'clamp(17px, 1.6vw, 20px)', lineHeight: 1.6, color: P.muted }}>
            Your notebook, your notes app, a sticky note, a PDF you highlighted at 2 a.m.
          </p>
        </div>

        {/* the same fact, written in five places */}
        <div className="mb-pb-frags" aria-label="The same note, written in five places">
          <Fragments P={P} />
        </div>

        <div className="mb-pb-merge">
          <div className="mb-pb-rule" aria-hidden="true" />
          <p className="mb-pb-line" style={{ margin: 0, maxWidth: 900, fontFamily: DISPLAY_FONT, fontWeight: 600,
            fontSize: 'clamp(26px, 3.2vw, 40px)', lineHeight: 1.2, letterSpacing: '-0.8px', color: P.ink }}>
            <span style={{ color: P.accent }}>MedBook</span> is where all of it goes from now on.
          </p>
          <ConvergedNote P={P} isDark={isDark} />
        </div>
      </div>
    </section>
  );
}
