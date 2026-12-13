// Google sign-in through Google Identity Services (GIS).
//
// The redirect flow (supabase.auth.signInWithOAuth) sends people to Google
// with Supabase's own callback URL, so Google's account chooser names the
// Supabase project domain ("continue to <ref>.supabase.co"). With GIS the
// sign-in happens on this site: Google's popup names this site, hands back
// an ID token, and supabase.auth.signInWithIdToken() turns it into a normal
// session (App.js's onAuthStateChange picks it up as before).
//
// Only used where it is configured: REACT_APP_GOOGLE_CLIENT_ID must be the
// same Web client ID as in Supabase → Authentication → Providers → Google,
// and this origin must be listed in that client's "Authorized JavaScript
// origins" in Google Cloud. Everywhere else (previews, missing env, the GIS
// script failing to load) Auth.js keeps the redirect flow.

const CLIENT_ID = (process.env.REACT_APP_GOOGLE_CLIENT_ID || '').trim();
const ORIGINS = (process.env.REACT_APP_GOOGLE_GIS_ORIGINS || 'https://medbook-six.vercel.app,http://localhost:3000')
  .split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);

export function gisAvailable(origin = typeof window !== 'undefined' ? window.location.origin : '') {
  return !!CLIENT_ID && ORIGINS.includes(origin);
}

let scriptPromise = null;
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error('Google sign-in did not load')));
      s.onerror = () => { scriptPromise = null; reject(new Error('Google sign-in did not load')); };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

// Google gets the SHA-256 of the nonce; Supabase gets the raw value and
// checks it against the token.
async function makeNonce() {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

/**
 * Renders Google's own sign-in button into `el`. `onToken(idToken, nonce)`
 * runs after the person picks an account. Rejects if GIS can't load, so the
 * caller can keep its redirect button.
 */
export async function renderGoogleButton(el, { theme = 'outline', text = 'continue_with', width = 380, onToken }) {
  const google = await loadGis();
  const { raw, hashed } = await makeNonce();
  google.accounts.id.initialize({
    client_id: CLIENT_ID,
    nonce: hashed,
    callback: (resp) => onToken(resp.credential, raw),
    itp_support: true,
  });
  el.innerHTML = '';
  google.accounts.id.renderButton(el, {
    type: 'standard', theme, size: 'large', text, shape: 'pill', logo_alignment: 'center',
    width: Math.max(200, Math.min(400, Math.round(width))),
  });
}
