import { useState } from 'react';
import { useTheme, RADIUS, FONT, MOTION, fs } from '../lib/theme';
import { IconLayers, IconEdit, IconImages, IconRepeat } from '../lib/icons';

const STEPS = [
  { Icon:IconLayers, title:'Welcome to MedBook', body:'Your personal USMLE Step 2 notebook. Organised by organ system, accessible on all your devices.' },
  { Icon:IconEdit, title:'Add entries your way', body:'Create notes system-by-system. Tag an entry to multiple systems at once. Your draft is auto-saved if you switch apps.' },
  { Icon:IconImages, title:'Upload screenshots', body:'Attach screenshots from UWorld, Amboss, or any resource directly to your entries. Tap any image to expand it.' },
  { Icon:IconRepeat, title:'Review and revise', body:'Use the Review Queue for spaced repetition. Highlight key text. Pin important entries. Track what you\'ve revised.' },
];

export default function Onboarding({ onDone }) {
  const { t } = useTheme();
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const btn = { minHeight:44, padding:'0 20px', fontSize:fs(15), fontWeight:FONT.weight.semibold, cursor:'pointer', fontFamily:'inherit' };

  return (
    <div className="mb-scrim mb-ob-scrim" style={{ position:'fixed', inset:0, background:t.overlay, zIndex:300,
      display:'flex', alignItems:'center', justifyContent:'center', padding:20, fontFamily:'Inter,sans-serif' }}>
      <style>{`
        .mb-ob { border-radius:${RADIUS.xl}px; }
        @media (max-width:767px) {
          .mb-ob-scrim { align-items:flex-end !important; padding:0 !important; }
          .mb-ob { max-width:none !important; border-radius:${RADIUS.xl}px ${RADIUS.xl}px 0 0;
            padding-bottom:max(20px, env(safe-area-inset-bottom)) !important; }
        }
        .mb-ob-step { animation: mb-ob-in 320ms ${MOTION.ease} both; }
        @keyframes mb-ob-in { from { opacity:0; transform:translateX(12px); } to { opacity:1; transform:none; } }
        @media (prefers-reduced-motion: reduce) { .mb-ob-step { animation:none; } }
      `}</style>
      <div className="mb-dialog mb-ob" role="dialog" aria-modal="true" aria-labelledby="mb-ob-title"
        style={{ background:t.surface, width:'100%', maxWidth:440, padding:'24px 24px 20px', boxShadow:`0 8px 32px ${t.shadowStrong}` }}>

        <div style={{ display:'flex', gap:6 }} aria-label={`Step ${step + 1} of ${STEPS.length}`} role="img">
          {STEPS.map((_, i) => (
            <span key={i} style={{ flex:1, height:4, borderRadius:2, background: i <= step ? t.accent : t.surface3,
              transition:`background-color ${MOTION.normal} ${MOTION.ease}` }} />
          ))}
        </div>

        <div key={step} className="mb-ob-step" style={{ marginTop:28, minHeight:196 }}>
          <span aria-hidden="true" style={{ width:48, height:48, borderRadius:RADIUS.md, background:t.surface2,
            border:`1px solid ${t.border}`, color:t.text2, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
            <s.Icon size={22} />
          </span>
          <div style={{ fontSize:fs(13), color:t.text3, marginTop:20, fontVariantNumeric:'tabular-nums' }}>
            {step + 1} of {STEPS.length}
          </div>
          <h2 id="mb-ob-title" style={{ margin:'4px 0 0', fontSize:fs(22), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.25 }}>
            {s.title}
          </h2>
          <p style={{ margin:'10px 0 0', fontSize:fs(16), color:t.text2, lineHeight:1.6 }}>{s.body}</p>
        </div>

        <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:24 }}>
          <button type="button" onClick={onDone} className="mb-keep-shape" style={{ ...btn, padding:'0 4px', background:'none', border:0,
            color:t.text3, fontWeight:FONT.weight.regular }}>Skip intro</button>
          <span style={{ flex:1 }} />
          {step > 0 && (
            <button type="button" onClick={()=>setStep(p=>p-1)} style={{ ...btn, background:'transparent',
              border:`1px solid ${t.borderStrong}`, color:t.text2 }}>
              Back
            </button>
          )}
          <button type="button" onClick={()=>{ if(isLast) onDone(); else setStep(p=>p+1); }}
            style={{ ...btn, background:t.accent, color:'#fff', border:'none' }}>
            {isLast ? 'Start using MedBook' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
