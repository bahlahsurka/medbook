// api/imported-blob-upload.mjs
//
// Browser-safe adaptation of scripts/upload-to-blob.mjs (Phase H2).
//
// That script calls put() directly with BLOB_READ_WRITE_TOKEN — the raw
// read-write secret for the entire Blob store. That's fine run locally from
// a terminal; it is NOT fine shipped to a browser, where any visitor could
// read it out of the bundle and upload/overwrite/delete anything in the
// store. The token never leaves this server-side function.
//
// The correct browser-safe equivalent is Vercel Blob's CLIENT UPLOAD flow:
// the browser asks THIS route for a short-lived, scoped upload token
// (handleUpload below), then uploads directly to Blob storage with it —
// same private access, same multipart chunking, same progress events as
// the original script, just without ever exposing the long-lived secret.
//
// Auth: onBeforeGenerateToken verifies the caller's Supabase access token
// server-side (never trusts a client-supplied user id) before minting a
// token, and scopes the resulting pathname under that verified user's own
// prefix — one user cannot mint a token that writes into another user's
// import path.

import { handleUpload } from '@vercel/blob/client';
import { createClient } from '@supabase/supabase-js';
import { isOwnArchivePath } from '../src/lib/importedDecks/archivePath.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers?.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!accessToken) return res.status(401).json({ error: 'Missing Authorization bearer token' });

  const supabase = createClient(
    process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL,
    process.env.REACT_APP_SUPABASE_ANON_KEY
  );
  const { data: { user }, error: authErr } = await supabase.auth.getUser(accessToken);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid or expired session' });

  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        // handleUpload signs the path the BROWSER asked for and ignores any
        // pathname returned here, so the user's own folder has to be checked,
        // not assigned. import-process.mjs only opens files in that folder.
        if (!isOwnArchivePath(pathname, user.id)) throw new Error('Please refresh the page and try again.');
        return {
          maximumSizeInBytes: 1024 ** 3, // the whole free storage allowance
          allowedContentTypes: ['application/octet-stream', 'application/zip', 'application/x-zip-compressed'],
          addRandomSuffix: true, // the address can't be guessed
          tokenPayload: JSON.stringify({ userId: user.id }),
        };
      },
      onUploadCompleted: async () => {
        // Nothing to do here — the browser creates the import_jobs row
        // itself once upload() resolves with the blob URL (Phase H2 spec:
        // "After successful upload: 1. Create the import_jobs row").
        // Vercel calls this webhook-style after the upload lands; on a
        // preview deployment behind Vercel's own SSO/deployment protection
        // this callback can be unreachable, which is fine — it's not on
        // the critical path for the browser's own upload() promise to
        // resolve.
      },
    });
    return res.status(200).json(jsonResponse);
  } catch (error) {
    // Was silently swallowed — a 400 reached the browser, but nothing was
    // ever logged server-side, so a real failure (quota, content-type,
    // size limit, whatever @vercel/blob actually rejected it for) left no
    // trace to investigate from here. Same class of bug as the cleanup
    // silent-catch in api/import-process.mjs.
    console.error('[imported-blob-upload] handleUpload failed', { message: error.message, name: error.name });
    return res.status(400).json({ error: error.message });
  }
}
