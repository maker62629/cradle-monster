import { Hono } from 'hono';
import { all, batch, get, logActivity, ph, run, stmt } from '../lib/db.js';
import { isCoach, requireAuth } from '../lib/auth.js';
import { PART_SIZE, newVideoKey, streamObject, validKey } from '../lib/storage.js';
import { aiStatus, runAnalysis } from '../lib/ai/index.js';
import { notify } from '../lib/notify.js';
import { currentSeason } from '../lib/stats.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireAuth);

export const NOTE_TAGS = ['note', 'takedown', 'escape', 'reversal', 'near_fall', 'pin', 'mistake', 'opportunity', 'strength'];
const MAX_MB = (env) => Number(env.MAX_UPLOAD_MB || 4096);

/** Video visibility rules. `sharedIds` is the set of video ids shared with this user. */
export function canView(user, v, sharedIds) {
  if (!v) return false;
  if (isCoach(user) || v.uploaded_by === user.id || sharedIds.has(v.id)) return true;
  if (v.visibility !== 'team') return false;
  if (user.role === 'wrestler') return true;
  return user.role === 'parent' && user.children.includes(v.wrestler_id);
}
export const sharedWith = async (db, uid) => new Set((await all(db, 'SELECT video_id FROM video_shares WHERE user_id = ?', uid)).map((x) => x.video_id));
const canEdit = (user, v) => isCoach(user) || v.uploaded_by === user.id;

const BASE = `SELECT v.*, w.first_name || ' ' || w.last_name AS wrestler_name, u.name AS uploader_name,
  (SELECT COUNT(*) FROM video_notes n WHERE n.video_id = v.id) note_count,
  (SELECT status FROM analyses a WHERE a.video_id = v.id ORDER BY a.id DESC LIMIT 1) analysis_status
  FROM videos v LEFT JOIN wrestlers w ON w.id = v.wrestler_id LEFT JOIN users u ON u.id = v.uploaded_by`;

r.get('/', async (c) => {
  const u = c.get('user'), db = c.env.DB;
  const { q, wrestler_id, season, competition, favorites, sort = 'date' } = c.req.query();
  const where = [], args = [];
  if (q) { where.push("(v.title LIKE ? OR v.opponent LIKE ? OR v.competition LIKE ? OR (w.first_name || ' ' || w.last_name) LIKE ?)"); args.push(...Array(4).fill(`%${q}%`)); }
  if (wrestler_id) { where.push('v.wrestler_id = ?'); args.push(wrestler_id); }
  if (season) { where.push('v.season = ?'); args.push(season); }
  if (competition) { where.push('v.competition = ?'); args.push(competition); }
  if (favorites) { where.push('EXISTS (SELECT 1 FROM video_favorites f WHERE f.video_id = v.id AND f.user_id = ?)'); args.push(u.id); }
  const order = sort === 'uploaded' ? 'v.created_at DESC' : 'COALESCE(v.match_date, v.created_at) DESC';
  const [rows, favRows, shared] = await Promise.all([
    all(db, `${BASE} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`, ...args),
    all(db, 'SELECT video_id FROM video_favorites WHERE user_id = ?', u.id),
    sharedWith(db, u.id),
  ]);
  const favs = new Set(favRows.map((x) => x.video_id));
  const visible = rows.filter((v) => canView(u, v, shared)).map((v) => ({ ...v, favorite: favs.has(v.id) }));
  return c.json({
    videos: visible,
    facets: {
      seasons: [...new Set(visible.map((v) => v.season).filter(Boolean))].sort().reverse(),
      competitions: [...new Set(visible.map((v) => v.competition).filter(Boolean))].sort(),
    },
  });
});

// ---- Uploads (R2 multipart, see lib/storage.js) ----
const noParents = async (c, next) => {
  if (c.get('user').role === 'parent') return c.json({ error: 'Parents can view videos but not upload them.' }, 403);
  await next();
};

r.post('/uploads', noParents, async (c) => {
  const { filename, mime, size } = await body(c);
  if (!/^video\//.test(mime || '')) return c.json({ error: 'Choose a video file (MP4, MOV, WebM).' }, 400);
  if (!(size > 0) || size > MAX_MB(c.env) * 1024 * 1024) return c.json({ error: `File is larger than ${MAX_MB(c.env)} MB.` }, 413);
  const key = newVideoKey(filename);
  const mpu = await c.env.VIDEOS.createMultipartUpload(key, { httpMetadata: { contentType: mime } });
  return c.json({ key, uploadId: mpu.uploadId, partSize: PART_SIZE });
});

r.put('/uploads/:uploadId/:part', noParents, async (c) => {
  const key = c.req.query('key'), part = Number(c.req.param('part'));
  if (!validKey(key) || !(part >= 1 && part <= 10000)) return c.json({ error: 'Bad upload.' }, 400);
  const mpu = c.env.VIDEOS.resumeMultipartUpload(key, c.req.param('uploadId'));
  const uploaded = await mpu.uploadPart(part, c.req.raw.body);
  return c.json({ partNumber: uploaded.partNumber, etag: uploaded.etag });
});

r.delete('/uploads/:uploadId', noParents, async (c) => {
  const key = c.req.query('key');
  if (!validKey(key)) return c.json({ error: 'Bad upload.' }, 400);
  await c.env.VIDEOS.resumeMultipartUpload(key, c.req.param('uploadId')).abort().catch(() => {});
  return c.json({ ok: true });
});

r.post('/', noParents, async (c) => {
  const u = c.get('user'), db = c.env.DB, b = await body(c);
  if (!b.upload && !b.external_url) return c.json({ error: 'Choose a video file (MP4, MOV, WebM) or paste a link.' }, 400);
  if (!b.title?.trim()) return c.json({ error: 'Title is required.' }, 400);
  if (b.external_url && !/^https:\/\//.test(b.external_url)) return c.json({ error: 'Links must start with https://' }, 400);
  let storageKey = null, thumbKey = null, size = null, mime = null;
  if (b.upload) {
    const { key, uploadId, parts } = b.upload;
    if (!validKey(key) || !Array.isArray(parts) || !parts.length) return c.json({ error: 'Upload is incomplete.' }, 400);
    const obj = await c.env.VIDEOS.resumeMultipartUpload(key, uploadId).complete(parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })));
    storageKey = key; size = obj.size; mime = obj.httpMetadata?.contentType || 'video/mp4';
    // Thumbnail made in the browser (base64 JPEG), so no video processing runs on the server.
    if (typeof b.thumbnail === 'string' && /^[A-Za-z0-9+/=]+$/.test(b.thumbnail) && b.thumbnail.length < 2_000_000) {
      thumbKey = key.replace(/\.[^.]+$/, '') + '.jpg';
      await c.env.VIDEOS.put(thumbKey, Uint8Array.from(atob(b.thumbnail), (ch) => ch.charCodeAt(0)), { httpMetadata: { contentType: 'image/jpeg' } });
    }
  }
  // Wrestlers can only upload their own matches
  const wrestlerId = u.role === 'wrestler' ? u.wrestler_id : b.wrestler_id ? Number(b.wrestler_id) : null;
  const duration = Number(b.duration_seconds) > 0 ? Number(b.duration_seconds) : null;
  const { id } = await run(db, `INSERT INTO videos (title, description, wrestler_id, match_id, opponent, competition, match_date, season, visibility, storage_key, mime_type, size_bytes, duration_seconds, thumbnail_key, external_url, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    b.title.trim(), b.description || null, wrestlerId, b.match_id || null, b.opponent || null, b.competition || null, b.match_date || null,
    b.season || currentSeason(b.match_date ? new Date(b.match_date) : new Date()), ['team', 'coaches', 'private'].includes(b.visibility) ? b.visibility : 'team',
    storageKey, mime, size, duration, thumbKey, b.external_url || null, u.id);
  await logActivity(db, u.id, 'uploaded video', b.title.trim(), `/videos/${id}`);
  if (!isCoach(u)) {
    const coaches = (await all(db, "SELECT id FROM users WHERE role = 'coach' AND active = 1")).map((x) => x.id);
    await notify(c.env, coaches, 'video', `${u.name} uploaded "${b.title.trim()}"`, `/videos/${id}`);
  }
  return c.json({ id }, 201);
});

/** Loads the video if this user may see it; otherwise null (callers answer 404, which hides existence). */
async function load(c) {
  const u = c.get('user'), db = c.env.DB;
  const v = await get(db, `${BASE} WHERE v.id = ?`, c.req.param('id'));
  if (!v) return null;
  const shared = isCoach(u) ? new Set() : new Set((await all(db, 'SELECT video_id FROM video_shares WHERE user_id = ? AND video_id = ?', u.id, v.id)).map((x) => x.video_id));
  return canView(u, v, shared) ? v : null;
}
const notFound = (c) => c.json({ error: 'Video not found.' }, 404);

r.get('/:id', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const u = c.get('user'), db = c.env.DB;
  const [notes, analyses, fav, shares, match] = await Promise.all([
    all(db, `SELECT n.*, u.name author_name, u.role author_role FROM video_notes n LEFT JOIN users u ON u.id = n.author_id WHERE video_id = ? ${isCoach(u) ? '' : 'AND coaches_only = 0'} ORDER BY t_seconds`, v.id),
    all(db, 'SELECT id, provider, model, status, result_json, error, frames_used, created_at, completed_at FROM analyses WHERE video_id = ? ORDER BY id DESC', v.id),
    get(db, 'SELECT 1 x FROM video_favorites WHERE user_id = ? AND video_id = ?', u.id, v.id),
    all(db, 'SELECT u.id, u.name, u.role FROM video_shares s JOIN users u ON u.id = s.user_id WHERE s.video_id = ?', v.id),
    v.match_id ? get(db, 'SELECT * FROM matches WHERE id = ?', v.match_id) : null,
  ]);
  return c.json({
    ...v, notes, favorite: Boolean(fav), shares, match, canEdit: canEdit(u, v),
    analyses: analyses.map((a) => ({ ...a, result: a.result_json ? JSON.parse(a.result_json) : null, result_json: undefined })),
    ai: aiStatus(c.env),
  });
});

r.get('/:id/stream', async (c) => {
  const v = await load(c); if (!v?.storage_key) return notFound(c);
  return streamObject(c.env, c.req.raw, v.storage_key, v.mime_type);
});

r.get('/:id/thumbnail', async (c) => {
  const v = await load(c); if (!v?.thumbnail_key) return notFound(c);
  return streamObject(c.env, c.req.raw, v.thumbnail_key, 'image/jpeg');
});

r.patch('/:id', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  if (!canEdit(c.get('user'), v)) return c.json({ error: 'Only coaches or the uploader can edit this video.' }, 403);
  const b = await body(c);
  const sets = ['title', 'description', 'wrestler_id', 'match_id', 'opponent', 'competition', 'match_date', 'season', 'visibility'].filter((f) => f in b);
  if (b.visibility && !['team', 'coaches', 'private'].includes(b.visibility)) return c.json({ error: 'Bad visibility.' }, 400);
  if (sets.length) await run(c.env.DB, `UPDATE videos SET ${sets.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...sets.map((f) => (b[f] === '' ? null : b[f])), v.id);
  return c.json({ ok: true });
});

r.delete('/:id', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  if (!canEdit(c.get('user'), v)) return c.json({ error: 'Only coaches or the uploader can delete this video.' }, 403);
  const keys = [v.storage_key, v.thumbnail_key].filter(Boolean);
  if (keys.length) await c.env.VIDEOS.delete(keys);
  await run(c.env.DB, 'DELETE FROM videos WHERE id = ?', v.id);
  return c.json({ ok: true });
});

r.post('/:id/favorite', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const uid = c.get('user').id;
  if ((await body(c)).favorite) await run(c.env.DB, 'INSERT OR IGNORE INTO video_favorites VALUES (?, ?)', uid, v.id);
  else await run(c.env.DB, 'DELETE FROM video_favorites WHERE user_id = ? AND video_id = ?', uid, v.id);
  return c.json({ ok: true });
});

r.post('/:id/share', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const u = c.get('user'), db = c.env.DB;
  if (u.role === 'parent') return c.json({ error: 'Not allowed.' }, 403);
  const ids = ((await body(c)).user_ids || []).map(Number);
  const allowed = (await all(db, `SELECT id FROM users WHERE active = 1 AND role IN ('coach','wrestler') AND id IN (${ph(ids)})`, ...ids)).map((x) => x.id);
  await batch(db, allowed.map((x) => stmt(db, 'INSERT OR IGNORE INTO video_shares (video_id, user_id, shared_by) VALUES (?, ?, ?)', v.id, x, u.id)));
  await notify(c.env, allowed, 'video', `${u.name} shared "${v.title}" with you`, `/videos/${v.id}`);
  return c.json({ shared: allowed.length });
});

// ---- Timestamped notes ----
r.post('/:id/notes', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const u = c.get('user');
  if (u.role === 'parent') return c.json({ error: 'Parents can read notes but not add them.' }, 403);
  const { t_seconds, body: text, tag = 'note', coaches_only = false } = await body(c);
  if (!(t_seconds >= 0) || !text?.trim()) return c.json({ error: 'A timestamp and note text are required.' }, 400);
  const { id } = await run(c.env.DB, 'INSERT INTO video_notes (video_id, author_id, t_seconds, tag, body, coaches_only) VALUES (?, ?, ?, ?, ?, ?)',
    v.id, u.id, t_seconds, NOTE_TAGS.includes(tag) ? tag : 'note', text.trim(), isCoach(u) && coaches_only ? 1 : 0);
  if (isCoach(u) && v.uploaded_by && v.uploaded_by !== u.id) await notify(c.env, [v.uploaded_by], 'video', `Coach ${u.name} commented on "${v.title}"`, `/videos/${v.id}?t=${Math.floor(t_seconds)}`);
  return c.json({ id }, 201);
});

r.delete('/:id/notes/:nid', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const u = c.get('user');
  const n = await get(c.env.DB, 'SELECT * FROM video_notes WHERE id = ? AND video_id = ?', c.req.param('nid'), v.id);
  if (!n) return c.json({ error: 'Not found' }, 404);
  if (!isCoach(u) && n.author_id !== u.id) return c.json({ error: 'Not allowed.' }, 403);
  await run(c.env.DB, 'DELETE FROM video_notes WHERE id = ?', n.id);
  return c.json({ ok: true });
});

// ---- AI analysis (runs while the browser waits; typically 30-90 seconds) ----
r.post('/:id/analyze', async (c) => {
  const v = await load(c); if (!v) return notFound(c);
  const u = c.get('user');
  if (!canEdit(u, v) && u.wrestler_id !== v.wrestler_id) return c.json({ error: 'Not allowed.' }, 403);
  const b = await body(c);
  try {
    const id = await runAnalysis(c.env, v.id, u.id, { hint: b.hint || null, frames: b.frames, duration: b.duration });
    return c.json({ id });
  } catch (e) {
    return c.json({ error: e.message, ai: aiStatus(c.env) }, e.status || 500);
  }
});

export default r;
