// Cloudflare Worker: serves MedBook's entry images from the private R2 bucket
// at a permanent address. Paste into the Cloudflare dashboard (steps in
// cloudflare/README.md). It needs one binding: MEDIA → the R2 bucket.
//
// It can only read, and only one exact image at a time: the full address
// (<user id>/<random file name>) has to be known, as it does in Supabase
// today. There is no way to list files, and imported deck media, which sits
// one folder deeper in the same bucket, is never served.
const IMAGE = /^\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[A-Za-z0-9_-][A-Za-z0-9._-]*)$/;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const text = (body, status) => new Response(body, { status, headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return text('Not allowed', 405);
    const { pathname } = new URL(request.url);
    if (pathname === '/') return text(env.MEDIA ? 'MedBook images: ready' : 'MedBook images: the R2 bucket is not connected yet (binding MEDIA)', 200);
    const key = IMAGE.exec(pathname)?.[1];
    const file = key && await env.MEDIA[request.method === 'HEAD' ? 'head' : 'get'](key);
    if (!file || !TYPES.has(file.httpMetadata?.contentType)) return text('Not found', 404);
    return new Response(file.body ?? null, { headers: {
      'Content-Type': file.httpMetadata.contentType,
      'Content-Length': String(file.size),
      ETag: file.httpEtag,
      'Cache-Control': 'public, max-age=31536000, immutable', // file names are never reused
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    } });
  },
};
