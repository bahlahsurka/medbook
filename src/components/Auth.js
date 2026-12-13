import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useTheme, RADIUS, FONT, MOTION, fs, elevation } from '../lib/theme';
import { IconPulse, IconChevronLeft } from '../lib/icons';
import { gisAvailable, renderGoogleButton } from '../lib/googleSignIn';

// Google's standard multi-colour "G" mark, permitted for use on
// "Sign in with Google" buttons.
function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" style={{ flexShrink:0 }}>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62z"/>
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18z"/>
      <path fill="#FBBC05" d="M3.96 10.71A5.4 5.4 0 0 1 3.68 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.04l3-2.33z"/>
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58z"/>
    </svg>
  );
}

export default function Auth() {
  const { t, isDark } = useTheme();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [msg, setMsg] = useState(null);

  // ---- Password recovery -------------------------------------------------
  // Supabase sends the user back with "#...type=recovery" in the URL and an
  // active temporary session. We read the URL directly rather than relying
  // only on the PASSWORD_RECOVERY event, which fires once and can be missed
  // if this component subscribes slightly late.
  const [isRecovery] = useState(() =>
    typeof window !== 'undefined' && window.location.hash.includes('type=recovery')
  );
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const handleSetNewPassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) { setMsg({ ok:false, text:'Password must be at least 6 characters.' }); return; }
    setPwSaving(true); setMsg(null);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPwSaving(false);
    if (error) { setMsg({ ok:false, text:error.message }); return; }
    window.history.replaceState(null, '', window.location.pathname);
    setMsg({ ok:true, text:'Password updated. You are signed in.' });
  };

  // App.js reads the recovery flag once at mount, so a full reload (with the
  // recovery marker now cleared) is what lets it see a normal session and
  // show the app instead of leaving this as a dead end.
  const continueToApp = () => { window.location.href = window.location.pathname; };

  const handle = async (e) => {
    e.preventDefault();
    setLoading(true); setMsg(null);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setMsg({ ok: true, text: 'Account created. Check your email to confirm, then sign in.' });
        setMode('login');
      } else {
        // redirectTo was missing before, so reset links landed on Supabase's
        // own page instead of coming back to MedBook — meaning the "set a new
        // password" step below could never be reached.
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setMsg({ ok: true, text: 'Password reset email sent.' });
      }
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setLoading(false);
  };

  const handleGoogle = async () => {
    setMsg(null); setGoogleLoading(true);
    // Supabase automatically links a Google sign-in to an existing
    // email/password account when the email matches — so returning users sign
    // into their existing account, and new users get one created. No separate
    // "account already exists" handling is needed.
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    // On success the browser navigates away to Google; only a synchronous
    // failure (e.g. provider not enabled) returns here.
    if (error) { setMsg({ ok:false, text:error.message }); setGoogleLoading(false); }
  };

  // Google's own button (see lib/googleSignIn.js) where it's configured, so
  // Google's popup names this site rather than the Supabase project domain.
  // Until it has rendered — or if it can't — the button below keeps the
  // redirect flow above.
  const useGis = gisAvailable() && mode !== 'reset';
  const gisWrapRef = useRef(null);
  const gisRef = useRef(null);
  const [gisReady, setGisReady] = useState(false);
  useEffect(() => {
    if (!useGis || !gisRef.current) return undefined;
    let cancelled = false;
    renderGoogleButton(gisRef.current, {
      theme: isDark ? 'filled_black' : 'outline',
      text: mode === 'signup' ? 'signup_with' : 'continue_with',
      width: gisWrapRef.current?.offsetWidth || 380,
      onToken: async (token, nonce) => {
        setMsg(null); setGoogleLoading(true);
        const { error } = await supabase.auth.signInWithIdToken({ provider:'google', token, nonce });
        // On success App.js's onAuthStateChange swaps this screen for the app.
        if (error) { setMsg({ ok:false, text:error.message }); setGoogleLoading(false); }
      },
    }).then(() => { if (!cancelled) setGisReady(true); })
      .catch(() => { if (!cancelled) setGisReady(false); });
    return () => { cancelled = true; };
  }, [useGis, mode, isDark]);

  const lbl = { fontSize:fs(14), color:t.text2, fontWeight:FONT.weight.medium, display:'block', marginBottom:6 };
  const inp = { width:'100%', minHeight:48, background:t.surface, border:`1px solid ${t.borderStrong}`, color:t.text,
    padding:'0 16px', fontSize:fs(16), outline:'none', boxSizing:'border-box', fontFamily:'inherit' };
  const linkBtn = { background:'none', border:0, padding:'6px 0', minHeight:32, fontSize:fs(14), color:t.accent, cursor:'pointer',
    fontFamily:'inherit', fontWeight:FONT.weight.medium };
  const primary = (busy) => ({ width:'100%', minHeight:48, background:t.accent, color:'#fff', border:'none', fontSize:fs(16),
    fontWeight:FONT.weight.semibold, cursor:busy?'not-allowed':'pointer', opacity:busy?.7:1, fontFamily:'inherit' });
  const notice = msg && (
    <div role={msg.ok ? 'status' : 'alert'} style={{ padding:'12px 14px', borderRadius:RADIUS.sm, fontSize:fs(14), lineHeight:1.45,
      background:msg.ok?t.okBg:t.dangerBg, color:msg.ok?t.ok:t.danger,
      border:`1px solid ${msg.ok?t.okBorder:t.dangerBorder}` }}>{msg.text}</div>
  );

  const brand = (
    <div style={{ display:'flex', alignItems:'center', gap:10 }}>
      <span aria-hidden="true" style={{ width:32, height:32, borderRadius:RADIUS.md, background:t.accent, color:'#fff',
        display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
        <IconPulse size={17} />
      </span>
      <span style={{ fontSize:fs(18), fontWeight:FONT.weight.semibold, color:t.text }}>MedBook</span>
    </div>
  );

  // The one bright element: a real-looking entry as it appears in review,
  // with a highlight and the rating strip. Purely illustrative (aria-hidden).
  const RATE = [['Again', t.danger], ['Hard', t.warn], ['Good', t.accent], ['Easy', t.ok]];
  const preview = (
    <div aria-hidden="true" className="mb-auth-preview" style={{ position:'relative', width:'100%', maxWidth:400 }}>
      <div style={{ position:'absolute', inset:'14px -14px -14px 14px', background:t.surface2, border:`1px solid ${t.border}`,
        borderRadius:RADIUS.xl, transform:'rotate(2.5deg)' }} />
      <div style={{ position:'relative', background:t.surface, border:`1px solid ${t.border}`, borderRadius:RADIUS.xl,
        padding:'24px 24px 20px', boxShadow:elevation(t, 'xl') }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:fs(13), color:t.text3 }}>
          <span style={{ width:8, height:8, borderRadius:'50%', background:'#7c3aed' }} />
          Psychiatry <span style={{ color:t.text4 }}>·</span> Due today
        </div>
        <div style={{ fontSize:fs(24), fontWeight:FONT.weight.semibold, color:t.text, marginTop:10, lineHeight:1.2 }}>
          Lithium toxicity
        </div>
        <div style={{ fontSize:fs(16), color:t.text2, lineHeight:1.7, marginTop:12 }}>
          <mark style={{ background:'rgba(250,204,21,.38)', color:'inherit', borderRadius:3, padding:'0 2px' }}>Narrow therapeutic index</mark>;
          {' '}coarse tremor, ataxia and confusion. Thiazides and NSAIDs raise levels.
        </div>
        <div style={{ display:'flex', gap:6, marginTop:20 }}>
          {RATE.map(([label, c]) => (
            <span key={label} style={{ flex:1, textAlign:'center', padding:'9px 0', borderRadius:RADIUS.sm, background:c,
              color:'#fff', fontSize:fs(13), fontWeight:FONT.weight.semibold }}>{label}</span>
          ))}
        </div>
      </div>
    </div>
  );

  const shell = (title, sub, children) => (
    <div className="mb-auth" style={{ minHeight:'100vh', background:t.appBg, display:'grid', fontFamily:'Inter,sans-serif' }}>
      {/* Fades/lifts in on mount — arriving here from a landing-page Get
          Started/Log in click (see App.js's own matching fade-out) reads as
          one continuous motion instead of the page just snapping in.
          prefers-reduced-motion visitors get no animation at all. */}
      <style>{`
        @keyframes mb-auth-fade-in { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:translateY(0); } }
        .mb-auth-card { animation: mb-auth-fade-in 260ms cubic-bezier(0.4,0,0.2,1) both; }
        .mb-auth-preview { animation: mb-auth-fade-in 520ms ${MOTION.ease} 120ms both; }
        @media (prefers-reduced-motion: reduce) { .mb-auth-card, .mb-auth-preview { animation: none; } }
        .mb-auth { grid-template-columns:minmax(0,1fr); }
        .mb-auth-side { display:none; }
        @media (min-width:1024px) {
          .mb-auth { grid-template-columns:minmax(0,1.1fr) minmax(0,1fr); }
          .mb-auth-side { display:flex; }
          .mb-auth-brand-top { display:none; }
        }
        .mb-auth input:focus-visible { border-color:${t.accent} !important; box-shadow:0 0 0 3px ${t.accent}33; }
        .mb-auth-link:hover { text-decoration:underline; text-underline-offset:3px; }
      `}</style>

      <aside className="mb-auth-side" style={{ flexDirection:'column', padding:'32px 48px', background:t.surface,
        borderRight:`1px solid ${t.border}` }}>
        {brand}
        <div style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:40 }}>
          {preview}
          <div style={{ maxWidth:400, width:'100%' }}>
            <div style={{ fontSize:fs(22), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.3 }}>
              Your personal USMLE notebook
            </div>
            <div style={{ fontSize:fs(16), color:t.text3, lineHeight:1.6, marginTop:8 }}>
              Notes organised by organ system, with spaced review and highlights, on all your devices
            </div>
          </div>
        </div>
      </aside>

      <main style={{ display:'flex', alignItems:'center', justifyContent:'center', padding:'32px 20px',
        paddingBottom:'max(32px, env(safe-area-inset-bottom))' }}>
        <div className="mb-auth-card" style={{ width:'100%', maxWidth:380 }}>
          <div className="mb-auth-brand-top" style={{ marginBottom:40 }}>{brand}</div>
          <h1 style={{ margin:0, fontSize:fs(28), fontWeight:FONT.weight.semibold, color:t.text, lineHeight:1.2 }}>{title}</h1>
          {sub && <div style={{ fontSize:fs(16), color:t.text3, marginTop:8, lineHeight:1.5 }}>{sub}</div>}
          <div style={{ marginTop:28 }}>{children}</div>
        </div>
      </main>
    </div>
  );

  if (isRecovery) return shell('Set a new password', 'Choose a password with at least 6 characters',
    <form onSubmit={handleSetNewPassword} style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <div>
        <label htmlFor="mb-auth-newpw" style={lbl}>New password</label>
        <input id="mb-auth-newpw" type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}
          required placeholder="••••••••" style={inp} minLength={6} autoFocus disabled={msg?.ok} autoComplete="new-password" />
      </div>
      {notice}
      {msg?.ok ? (
        <button type="button" onClick={continueToApp} style={primary(false)}>Continue to MedBook</button>
      ) : (
        <button type="submit" disabled={pwSaving} style={primary(pwSaving)}>
          {pwSaving ? 'Saving…' : 'Set new password'}
        </button>
      )}
    </form>
  );

  const title = mode==='login' ? 'Sign in' : mode==='signup' ? 'Create account' : 'Reset password';
  const sub = mode==='reset' ? 'We will email you a link to set a new password' : 'Use your email or your Google account';
  return shell(title, sub,
    <>
      <form onSubmit={handle} style={{ display:'flex', flexDirection:'column', gap:16 }}>
        <div>
          <label htmlFor="mb-auth-email" style={lbl}>Email</label>
          <input id="mb-auth-email" type="email" value={email} onChange={e=>setEmail(e.target.value)}
            required placeholder="you@example.com" style={inp} autoComplete="email" />
        </div>
        {mode!=='reset' && (
          <div>
            <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between' }}>
              <label htmlFor="mb-auth-pw" style={lbl}>Password</label>
              {mode==='login' && (
                <button type="button" className="mb-auth-link mb-keep-shape" style={{ ...linkBtn, color:t.text3, fontWeight:FONT.weight.regular }}
                  onClick={()=>{setMode('reset');setMsg(null);}}>Forgot password?</button>
              )}
            </div>
            <input id="mb-auth-pw" type="password" value={password} onChange={e=>setPassword(e.target.value)}
              required placeholder="••••••••" style={inp} minLength={6}
              autoComplete={mode==='signup' ? 'new-password' : 'current-password'} />
          </div>
        )}
        {notice}
        <button type="submit" disabled={loading} style={{ ...primary(loading), marginTop:4 }}>
          {loading?'Please wait…':mode==='login'?'Sign in':mode==='signup'?'Create account':'Send reset email'}
        </button>
      </form>

      {mode!=='reset' && (
        <>
          <div aria-hidden="true" style={{ display:'flex', alignItems:'center', gap:12, margin:'20px 0', color:t.text4, fontSize:fs(13) }}>
            <span style={{ flex:1, height:1, background:t.border }} /> or <span style={{ flex:1, height:1, background:t.border }} />
          </div>
          <div ref={gisWrapRef}>
            {useGis && <div ref={gisRef} aria-busy={googleLoading} style={{ display: gisReady ? 'flex' : 'none', justifyContent:'center', minHeight:44,
              opacity: googleLoading ? .6 : 1, pointerEvents: googleLoading ? 'none' : 'auto' }} />}
            {!gisReady && (
            <button type="button" onClick={handleGoogle} disabled={googleLoading} style={{
              width:'100%', minHeight:48, display:'flex', alignItems:'center', justifyContent:'center', gap:10,
              background:t.surface, color:t.text, border:`1px solid ${t.borderStrong}`, fontSize:fs(16), fontWeight:FONT.weight.medium,
              cursor:googleLoading?'not-allowed':'pointer', opacity:googleLoading?.7:1, fontFamily:'inherit' }}>
              <GoogleIcon />
              {googleLoading ? 'Redirecting…' : (mode==='login' ? 'Continue with Google' : 'Sign up with Google')}
            </button>
            )}
          </div>
        </>
      )}

      <div style={{ marginTop:28, fontSize:fs(14), color:t.text3, display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
        {mode==='login' ? (
          <>No account yet?
            <button type="button" className="mb-auth-link mb-keep-shape" style={linkBtn} onClick={()=>{setMode('signup');setMsg(null);}}>Create one</button>
          </>
        ) : (
          <button type="button" className="mb-auth-link mb-keep-shape" style={{ ...linkBtn, display:'inline-flex', alignItems:'center', gap:4 }}
            onClick={()=>{setMode('login');setMsg(null);}}>
            <IconChevronLeft size={16} /> Back to sign in
          </button>
        )}
      </div>
    </>
  );
}
