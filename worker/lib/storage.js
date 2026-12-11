/**
 * Video storage on Cloudflare R2 through the Worker binding (env.VIDEOS). No access keys needed.
 *
 * Uploads use R2 multipart: the browser sends the file in ~50 MB pieces (Workers accept up to 100 MB per
 * request), so match films of several GB work. Playback streams through the Worker with HTTP Range
 * support so the player can seek; R2 does not charge for egress.
 */
export const PART_SIZE = 50 * 1024 * 1024;
const KEY_RE = /^videos\/\d{4}-\d{2}\/[0-9a-f-]{36}\.[a-z0-9]{1,5}$/;
export const validKey = (k) => typeof k === 'string' && KEY_RE.test(k);

export function newVideoKey(filename) {
  const ext = ((filename || '').match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || 'mp4').toLowerCase();
  return `videos/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
}

/** Streams an R2 object, honoring Range requests. */
export async function streamObject(env, req, key, fallbackType) {
  // Parse a single "bytes=a-b" / "bytes=a-" / "bytes=-n" range (what video players send).
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let range;
  if (m && m[1]) range = { offset: Number(m[1]), ...(m[2] ? { length: Number(m[2]) - Number(m[1]) + 1 } : {}) };
  else if (m && m[2]) range = { suffix: Number(m[2]) };
  const obj = await env.VIDEOS.get(key, range ? { range } : undefined);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  if (!h.get('content-type') && fallbackType) h.set('content-type', fallbackType);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', 'private, max-age=3600');
  if (range) {
    const size = obj.size;
    const offset = 'suffix' in range ? Math.max(0, size - range.suffix) : range.offset;
    const length = Math.min(size - offset, 'suffix' in range ? range.suffix : range.length ?? size - offset);
    h.set('content-range', `bytes ${offset}-${offset + length - 1}/${size}`);
    h.set('content-length', String(length));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(obj.body, { headers: h });
}

export const storageStatus = (env) => ({ driver: 'r2', configured: Boolean(env.VIDEOS), bucket: env.R2_BUCKET_NAME || 'cradle-monster-videos' });
