// lib/imageUrl.js — where an entry image is loaded from.
//
// Entries keep the address each image was saved with; it's never rewritten.
// Images saved in Supabase have an identical copy in R2 at the same path, so
// the R2 address is worked out from the saved address alone, when shown.
// REACT_APP_IMAGE_BASE_URL (the Cloudflare Worker, cloudflare/) turns this on.
// Without it every image loads from its saved address, as before.
const PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const BUCKET_PATH = '/storage/v1/object/public/entry-images/';

const clean = (v) => String(v || '').trim().replace(/\/+$/, '');
export function imageBase() {
  const base = clean(process.env.REACT_APP_IMAGE_BASE_URL);
  return base && !/^https?:\/\//.test(base) ? `https://${base}` : base;
}

function after(prefix, url) {
  if (typeof url !== 'string' || !url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length);
  return PATH.test(path) ? path : null;
}

/** The bucket path (<user id>/<file name>) in a Supabase image address, or null. */
export const pathFromSavedUrl = (url, supabaseUrl = process.env.REACT_APP_SUPABASE_URL) =>
  (clean(supabaseUrl) ? after(clean(supabaseUrl) + BUCKET_PATH, url) : null);

/** The same for either kind of address: Supabase's, or R2's (new uploads). */
export const imagePath = (url) => pathFromSavedUrl(url) || (imageBase() ? after(`${imageBase()}/`, url) : null);

const saved = new Map();   // path → its Supabase address
const failed = new Set();  // paths R2 couldn't deliver, until the next reload

/** The address to load an image from. Anything that isn't ours is returned as it is. */
export function imageSrc(url) {
  const path = imageBase() && imagePath(url);
  if (!path) return url;
  // Images saved straight to R2 get a Supabase copy at the same path every night.
  const copy = clean(process.env.REACT_APP_SUPABASE_URL) + BUCKET_PATH + path;
  saved.set(path, copy);
  return failed.has(path) ? copy : `${imageBase()}/${path}`;
}

/** After `src` failed to load: the Supabase address to try once instead, or null. */
export function fallbackFor(src) {
  const path = imageBase() && after(`${imageBase()}/`, src);
  if (!path || !saved.has(path)) return null;
  if (navigator.onLine !== false) failed.add(path); // offline says nothing about R2
  return saved.get(path);
}

/** The image itself, for downloading or copying: from R2, else its saved address. */
export async function fetchImage(url) {
  const src = imageSrc(url);
  let res = await fetch(src).catch(() => null);
  const copy = !res?.ok && fallbackFor(src);
  if (copy) res = await fetch(copy);
  if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
  return res.blob();
}

/** Resolves once an <img> has loaded (true) or finally failed (false), fallback included. */
export function settleImage(img) {
  return new Promise((resolve) => {
    const onFail = () => { const next = fallbackFor(img.src); if (next) img.src = next; else resolve(false); };
    img.onload = () => resolve(true);
    img.onerror = onFail;
    if (img.complete && img.src) { if (img.naturalWidth) resolve(true); else onFail(); }
  });
}
