// lib/sharing/client.js — the browser's side of /api/share.
import { supabase } from '../supabase';

const wait = (ms) => new Promise(r => setTimeout(r, ms));

/** One action. Brief connection problems are tried again; every action but `create` is safe to repeat. */
export async function share(action, body = {}) {
  const tries = action === 'create' ? 1 : 4;
  for (let i = 1; ; i++) {
    let status = 0, data = null;
    try {
      const { data: s } = await supabase.auth.getSession();
      const token = s?.session?.access_token;
      const res = await fetch('/api/share', { method: 'POST', body: JSON.stringify({ share: action, ...body }),
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      status = res.status; data = await res.json().catch(() => null);
      if (res.ok && data) return data;
    } catch { /* offline: tried again below */ }
    if ((status >= 400 && status < 500) || i >= tries) throw Object.assign(new Error(data?.error || 'No connection. Try again when you’re online.'), { status });
    await wait(1500 * i);
  }
}

/**
 * Adds everything in the link that isn't in the library yet, a batch at a time.
 * Stopping anywhere is safe: the next call carries on and never adds twice.
 */
export async function addToLibrary(token, onProgress) {
  let p = await share('begin', { token });
  const added = p.total - p.done; // 0: everything was there already
  onProgress(p);
  while (p.done < p.total) {
    const next = await share('next', { token });
    if (next.done <= p.done) throw new Error('Adding stopped. Press the button to carry on.');
    p = next;
    onProgress(p);
  }
  return { ...p, added };
}

const some = (n, one, many = `${one}s`) => (n ? [`${n.toLocaleString()} ${n === 1 ? one : many}`] : []);
/** "42 notes, 90 flashcards and 12 images" */
export function countText({ entries, cards, images }) {
  const parts = [...some(entries, 'note'), ...some(cards, 'flashcard'), ...some(images, 'image')];
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'Nothing';
}

/** Opens the phone's share menu. false: there isn't one, or it needs its own tap. */
export async function openShareMenu(url, title) {
  if (typeof navigator.share !== 'function') return false;
  try { await navigator.share({ title, url }); return true; } catch (e) { return e?.name === 'AbortError'; }
}

export async function copyText(text, input) {
  try { await navigator.clipboard.writeText(text); } catch {
    input?.select();
    try { document.execCommand('copy'); } catch { /* the text stays selected, to copy by hand */ }
  }
}
