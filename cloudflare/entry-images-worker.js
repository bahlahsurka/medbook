// Cloudflare Worker: serves MedBook's entry images from the private R2 bucket
// at a permanent address, and saves new ones. Paste into the Cloudflare
// dashboard (steps in cloudflare/README.md). It needs one binding:
// MEDIA → the R2 bucket. It holds no secrets.
//
// Reading: only one exact image at a time. The full address
// (<user id>/<random file name>) has to be known, as it does in Supabase
// today. There is no way to list files, and imported deck media, which sits
// one folder deeper in the same bucket, is never served.
//
// Saving (POST /, the image itself as the body): signed-in users only. Supabase
// says who the session belongs to, and that alone decides the folder. The name
// is always new and random, nothing can be overwritten, nothing can be deleted.
const SUPABASE_URL = 'https://nddlxdndowsrgnicpkkj.supabase.co'; // public: it is in the app itself
const MAX_BYTES = 10 * 1024 * 1024;
const FOREVER = 'public, max-age=31536000, immutable'; // file names are never reused
const USER = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const IMAGE = new RegExp(`^/(${USER}/[A-Za-z0-9_-][A-Za-z0-9._-]*)$`);
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const text = (body, status) => new Response(body, { status, headers: CORS });
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });

/** What the bytes really are, whatever the browser called them. */
function sniff(b) {
  const s = String.fromCharCode(...b.subarray(0, 12));
  if (s.startsWith('\xff\xd8\xff')) return ['image/jpeg', 'jpg'];
  if (s.startsWith('\x89PNG\r\n\x1a\n')) return ['image/png', 'png'];
  if (/^GIF8[79]a/.test(s)) return ['image/gif', 'gif'];
  if (s.startsWith('RIFF') && s.slice(8) === 'WEBP') return ['image/webp', 'webp'];
  return [];
}

async function signedInUser(request, env) {
  const token = request.headers.get('Authorization');
  if (!token) return null;
  const res = await fetch(`${env.SUPABASE_URL || SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: token, apikey: request.headers.get('apikey') || '' },
  });
  const id = res.ok && (await res.json()).id;
  return new RegExp(`^${USER}$`).test(id) ? id : null;
}

async function save(request, env, origin) {
  const size = Number(request.headers.get('Content-Length'));
  if (size > MAX_BYTES) return json({ error: 'This image is too large. The limit is 10 MB' }, 413);
  if (!size || !request.headers.get('Authorization')) return json({ error: size ? 'Not signed in' : 'No image' }, size ? 401 : 400);
  const [user, bytes] = await Promise.all([signedInUser(request, env), request.arrayBuffer().then(b => new Uint8Array(b))]);
  if (!user) return json({ error: 'Invalid or expired session' }, 401);
  const [contentType, ext] = sniff(bytes);
  if (!contentType) return json({ error: 'Use a JPG, PNG, WebP or GIF image' }, 400);
  const key = `${user}/${Date.now()}_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
  const stored = await env.MEDIA.put(key, bytes, {
    httpMetadata: { contentType, cacheControl: FOREVER },
    onlyIf: new Headers({ 'If-None-Match': '*' }), // never overwrite
  });
  return stored ? json({ publicUrl: `${origin}/${key}` }) : json({ error: 'The image could not be saved. Try again' }, 502);
}

/** The Worker's own address: is it set up, and how quickly does storage answer from here? */
async function status(request, env) {
  if (!env.MEDIA) return text('MedBook images: the R2 bucket is not connected yet (binding MEDIA)', 200);
  const start = Date.now();
  await env.MEDIA.head('speed-check');
  return text(`MedBook images: ready (version 2). Storage answered in ${Date.now() - start} ms from ${request.cf?.colo || 'here'}`, 200);
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    if (pathname === '/') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Max-Age': '86400' } });
      if (request.method === 'POST') return save(request, env, origin).catch(() => json({ error: 'The image could not be saved. Try again' }, 502));
      if (request.method === 'GET') return status(request, env);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return text('Not allowed', 405);
    const key = IMAGE.exec(pathname)?.[1];
    const file = key && await env.MEDIA[request.method === 'HEAD' ? 'head' : 'get'](key);
    if (!file || !TYPES.has(file.httpMetadata?.contentType)) return text('Not found', 404);
    return new Response(file.body ?? null, { headers: {
      'Content-Type': file.httpMetadata.contentType,
      'Content-Length': String(file.size),
      ETag: file.httpEtag,
      'Cache-Control': FOREVER,
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    } });
  },
};
