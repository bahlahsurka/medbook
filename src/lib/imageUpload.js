// lib/imageUpload.js
//
// Getting an entry's attached images safely to Supabase Storage. Used by
// Add Entry and by an entry's edit mode.
//
// Why "Upload failed: Failed to fetch" kept happening on Android: an
// attachment used to be kept as a File/Blob, and Chrome stores Blob data
// outside the page. After switching apps (e.g. to copy the next screenshot
// from a question bank) that data could become unreadable, so the upload's
// CORS preflight went out but the request itself never did — Supabase's
// logs show OPTIONS 200 with no POST, while the app's other requests in the
// same minute went through. Reconnecting didn't help; only re-adding the
// images did. Compression couldn't save it either: when it failed to read
// the image it fell back to that same unreadable File.
//
// Now an attachment is just its data: URL (a string in the page's own
// memory, which Android can't take away), and a fresh File is built from it
// at the moment of upload. If the direct upload still fails on the network,
// the image goes as base64 in a plain JSON request through MedBook's own
// server instead (api/entry-image-upload.mjs).
import { supabase } from './supabase';
import { compressImage } from './imageCompress';

const BUCKET = 'entry-images';

function read(file, as) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('Could not read the image'));
    if (as === 'url') r.readAsDataURL(file); else r.readAsArrayBuffer(file);
  });
}

/** An attachment `{ preview, name, type }`: the picked file read once, into a data: URL. */
export async function snapshotImage(file) {
  const preview = await read(file, 'url');
  return { preview, name: file.name || 'image', type: file.type || (preview.match(/^data:([^;,]+)/) || [])[1] || '' };
}

/** A new File built from a data: URL (decoded now, in page memory). */
export function dataUrlToFile(dataUrl, name = 'image', type = '') {
  const comma = dataUrl.indexOf(',');
  const head = dataUrl.slice(0, comma);
  const mime = type || (head.match(/^data:([^;,]+)/) || [])[1] || 'application/octet-stream';
  const body = dataUrl.slice(comma + 1);
  let bytes;
  if (/;base64$/i.test(head)) {
    const bin = atob(body);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(body));
  }
  return new File([bytes], name, { type: mime });
}

const isNetworkError = (msg) => /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(String(msg || ''));
const wait = (ms) => new Promise(r => setTimeout(r, ms));

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// The same image as base64 in a same-origin JSON request, stored by
// api/entry-image-upload.mjs. Used only after the direct upload failed with
// a network error: plain JSON requests kept working on the tablet while the
// direct upload didn't.
async function uploadViaServer(path, bytes, type, directError) {
  const { data: { session } = {} } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Not signed in');
  const res = await fetch('/api/entry-image-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ path, contentType: type, data: toBase64(bytes), directError: String(directError || '') }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.publicUrl) throw new Error(body.error || `Server upload failed (${res.status})`);
  return body.publicUrl;
}

/**
 * Compresses, uploads and returns the public URL. `img` is an attachment
 * from snapshotImage (a bare File also works). A network failure is retried
 * once directly, then sent through MedBook's own server instead.
 */
export async function uploadEntryImage(userId, img, { retryDelays = [800], serverDelays = [0, 1500] } = {}) {
  const source = img instanceof Blob ? img : dataUrlToFile(img.preview, img.name, img.type);
  const compressed = await compressImage(source);
  // Read the final bytes right away and rebuild the upload body from them on
  // every attempt, so nothing the upload needs lives outside the page.
  const bytes = new Uint8Array(await read(compressed, 'buffer'));
  const type = compressed.type || source.type || 'application/octet-stream';
  const name = compressed.name || source.name || 'image';
  const ext = (name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${userId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  let error = null;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    if (attempt) await wait(retryDelays[attempt - 1]);
    let res;
    try { res = await supabase.storage.from(BUCKET).upload(path, new File([bytes], name, { type }), { contentType: type, cacheControl: '31536000' }); }
    catch (e) { res = { error: e }; }
    error = res.error;
    // A retry after a lost response can find the first attempt already stored.
    if (!error || (attempt && /already exists|duplicate/i.test(error.message))) {
      return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    }
    if (!isNetworkError(error.message)) {
      throw new Error(`Image upload failed: ${error.message || 'unknown error'}`);
    }
  }
  // The direct route is failing on the network: go through the server.
  let serverErr = null;
  for (const delay of serverDelays) {
    if (delay) await wait(delay);
    try { return await uploadViaServer(path, bytes, type, error?.message); }
    catch (e) { serverErr = e; }
  }
  throw new Error(isNetworkError(serverErr?.message)
    ? 'Image upload failed: no connection to the server. Check your internet and tap Save again'
    : `Image upload failed: ${serverErr?.message || 'unknown error'}`);
}
