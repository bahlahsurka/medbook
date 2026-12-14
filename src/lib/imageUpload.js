// lib/imageUpload.js
//
// Getting an entry's attached images safely to Supabase Storage. Used by
// Add Entry and by an entry's edit mode.
//
// Why "Upload failed: Failed to fetch" kept happening on Android: a picked
// image is only a handle to a file the browser reads at send time. Switching
// apps (e.g. to copy notes from a question bank) can cost the browser its
// access to that file, so the upload's CORS preflight went out but the
// request itself never did (Supabase logs showed OPTIONS with no POST).
// Images under 300KB were uploaded straight from that handle. Now every
// picked image is copied into memory the moment it is added, and the upload
// only ever reads that copy. A dropped connection is retried twice.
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

/** `{ preview, file }` for an attachment, with `file` held in memory (see above). */
export async function snapshotImage(file) {
  const bytes = await read(file, 'buffer');
  const copy = new File([bytes], file.name || 'image', { type: file.type, lastModified: file.lastModified || Date.now() });
  return { preview: await read(copy, 'url'), file: copy };
}

const isNetworkError = (msg) => /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(String(msg || ''));
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/** Compresses, uploads (retrying a dropped connection) and returns the public URL. */
export async function uploadEntryImage(userId, file, { retryDelays = [800, 2000] } = {}) {
  const uploadFile = await compressImage(file);
  const ext = (uploadFile.name || '').split('.').pop() || 'jpg';
  const path = `${userId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  let error = null;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    if (attempt) await wait(retryDelays[attempt - 1]);
    let res;
    try { res = await supabase.storage.from(BUCKET).upload(path, uploadFile, { contentType: uploadFile.type }); }
    catch (e) { res = { error: e }; }
    error = res.error;
    // A retry after a lost response can find the first attempt already stored.
    if (!error || (attempt && /already exists|duplicate/i.test(error.message))) {
      return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    }
    if (!isNetworkError(error.message)) break;
  }
  throw new Error(isNetworkError(error?.message)
    ? 'Image upload failed: no connection to the server. Check your internet and tap Save again'
    : `Image upload failed: ${error?.message || 'unknown error'}`);
}
