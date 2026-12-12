import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useTheme, RADIUS, fs } from '../lib/theme';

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
  const { t } = useTheme();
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
        setMsg({ ok: true, text: 'Account created! Check your email to confirm, then sign in.' });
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

  const lbl = { fontSize:fs(11), color:t.text3, letterSpacing:.5, fontWeight:600, display:'block', marginBottom:6, textTransform:'uppercase' };
  const inp = { width:'100%', background:t.surface2, border:`1px solid ${t.borderStrong}`, borderRadius:14, color:t.text, padding:'10px 12px', fontSize:fs(14), outline:'none', boxSizing:'border-box' };
  const link = { fontSize:fs(13), color:t.accent, cursor:'pointer', textDecoration:'underline', textUnderlineOffset:3 };

  const shell = (children) => (
    <div style={{ minHeight:'100vh', background:t.appBg, display:'flex',
      alignItems:'center', justifyContent:'center', padding:20, fontFamily:'Inter,sans-serif' }}>
      {/* Fades/lifts in on mount — arriving here from a landing-page Get
          Started/Log in click (see App.js's own matching fade-out) reads as
          one continuous motion instead of the page just snapping in.
          prefers-reduced-motion visitors get no animation at all. */}
      <style>{`
        @keyframes mb-auth-fade-in { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:translateY(0); } }
        .mb-auth-card { animation: mb-auth-fade-in 260ms cubic-bezier(0.4,0,0.2,1) both; }
        @media (prefers-reduced-motion: reduce) { .mb-auth-card { animation: none; } }
      `}</style>
      <div className="mb-auth-card" style={{ width:'100%', maxWidth:400 }}>
        <div style={{ textAlign:'center', marginBottom:32 }}>
          <div style={{ display:'inline-flex', alignItems:'center', justifyContent:'center',
            width:48, height:48, borderRadius:RADIUS.lg, background:t.accent,
            marginBottom:14, fontSize:fs(22), color:'#fff' }}>⚕</div>
          <div style={{ fontSize:fs(22), fontWeight:700, color:t.text }}>MedBook</div>
          <div style={{ fontSize:fs(13), color:t.text3, marginTop:4 }}>Your personal USMLE notebook</div>
        </div>
        <div style={{ background:t.surface, border:`1px solid ${t.border}`, borderRadius:RADIUS.lg,
          padding:'28px 24px', boxShadow:`0 1px 3px ${t.shadow}` }}>
          {children}
        </div>
      </div>
    </div>
  );

  if (isRecovery) return shell(
    <>
      <div style={{ fontSize:fs(15), fontWeight:600, color:t.text, marginBottom:20 }}>Set a new password</div>
      <form onSubmit={handleSetNewPassword} style={{ display:'flex', flexDirection:'column', gap:14 }}>
        <div>
          <label style={lbl}>NEW PASSWORD</label>
          <input type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}
            required placeholder="••••••••" style={inp} minLength={6} autoFocus disabled={msg?.ok} />
        </div>
        {msg && <div style={{ padding:'10px 14px', borderRadius:14, fontSize:fs(13),
          background:msg.ok?t.okBg:t.dangerBg, color:msg.ok?t.ok:t.danger,
          border:`1px solid ${msg.ok?t.okBorder:t.dangerBorder}` }}>{msg.text}</div>}
        {msg?.ok ? (
          <button type="button" onClick={continueToApp} style={{ background:t.accent, color:'#fff',
            border:'none', borderRadius:14, padding:11, fontSize:fs(14), fontWeight:600,
            cursor:'pointer', marginTop:4 }}>Continue to MedBook</button>
        ) : (
          <button type="submit" disabled={pwSaving} style={{ background:t.accent, color:'#fff',
            border:'none', borderRadius:14, padding:11, fontSize:fs(14), fontWeight:600,
            cursor:pwSaving?'not-allowed':'pointer', opacity:pwSaving?.7:1, marginTop:4 }}>
            {pwSaving ? 'Saving…' : 'Set New Password'}
          </button>
        )}
      </form>
    </>
  );

  return shell(
    <>
      <div style={{ fontSize:fs(15), fontWeight:600, color:t.text, marginBottom:20 }}>
        {mode==='login'?'Sign in':mode==='signup'?'Create account':'Reset password'}
      </div>
      <form onSubmit={handle} style={{ display:'flex', flexDirection:'column', gap:14 }}>
        <div>
          <label style={lbl}>EMAIL</label>
          <input type="email" value={email} onChange={e=>setEmail(e.target.value)}
            required placeholder="your@email.com" style={inp} />
        </div>
        {mode!=='reset' && (
          <div>
            <label style={lbl}>PASSWORD</label>
            <input type="password" value={password} onChange={e=>setPassword(e.target.value)}
              required placeholder="••••••••" style={inp} minLength={6} />
          </div>
        )}
        {msg && <div style={{ padding:'10px 14px', borderRadius:14, fontSize:fs(13),
          background:msg.ok?t.okBg:t.dangerBg, color:msg.ok?t.ok:t.danger,
          border:`1px solid ${msg.ok?t.okBorder:t.dangerBorder}` }}>{msg.text}</div>}

        {/* Stacked on mobile, side-by-side on desktop. */}
        <style>{`
          .medbook-auth-actions { display:flex; flex-direction:column; gap:10px; margin-top:4px; }
          @media (min-width:640px) {
            .medbook-auth-actions { flex-direction:row; }
            .medbook-auth-actions > button { flex:1; }
          }
        `}</style>
        <div className="medbook-auth-actions">
          <button type="submit" disabled={loading} style={{ background:t.accent, color:'#fff',
            border:'none', borderRadius:14, padding:11, fontSize:fs(14), fontWeight:600,
            cursor:loading?'not-allowed':'pointer', opacity:loading?.7:1 }}>
            {loading?'Please wait…':mode==='login'?'Sign In':mode==='signup'?'Create Account':'Send Reset Email'}
          </button>

          {mode!=='reset' && (
            <button type="button" onClick={handleGoogle} disabled={googleLoading} style={{
              display:'flex', alignItems:'center', justifyContent:'center', gap:10,
              background:t.surface2, color:t.text, border:`1px solid ${t.borderStrong}`,
              borderRadius:14, padding:11, fontSize:fs(14), fontWeight:600,
              cursor:googleLoading?'not-allowed':'pointer', opacity:googleLoading?.7:1,
              fontFamily:'Inter,sans-serif' }}>
              <GoogleIcon />
              {googleLoading ? 'Redirecting…' : (mode==='login' ? 'Continue with Google' : 'Sign up with Google')}
            </button>
          )}
        </div>
      </form>
      <div style={{ marginTop:18, display:'flex', flexDirection:'column', gap:8, alignItems:'center' }}>
        {mode==='login' && <>
          <span style={link} onClick={()=>{setMode('signup');setMsg(null);}}>Don't have an account? Sign up</span>
          <span style={{...link,color:t.text4}} onClick={()=>{setMode('reset');setMsg(null);}}>Forgot password?</span>
        </>}
        {mode!=='login' && <span style={link} onClick={()=>{setMode('login');setMsg(null);}}>← Back to sign in</span>}
      </div>
    </>
  );
}
