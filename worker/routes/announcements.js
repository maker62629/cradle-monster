import { Hono } from 'hono';
import { all, logActivity, ph, run } from '../lib/db.js';
import { audiencesFor, isCoach, requireAuth, requireRole } from '../lib/auth.js';
import { audienceUserIds, notify } from '../lib/notify.js';
import { pushAnnouncement } from '../lib/parentsquare.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireAuth);

r.get('/', async (c) => {
  const u = c.get('user'), aud = audiencesFor(u), qs = c.req.query('q');
  const limit = Math.min(Number(c.req.query('limit')) || 100, 200);
  const rows = await all(c.env.DB, `SELECT a.*, u.name author_name, (ar.user_id IS NOT NULL) is_read,
      (SELECT COUNT(*) FROM announcement_reads x WHERE x.announcement_id = a.id) read_count
     FROM announcements a LEFT JOIN users u ON u.id = a.author_id
     LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ?
     WHERE a.audience IN (${ph(aud)}) ${qs ? 'AND (a.title LIKE ? OR a.body LIKE ?)' : ''}
     ORDER BY a.pinned DESC, a.created_at DESC LIMIT ?`, u.id, ...aud, ...(qs ? [`%${qs}%`, `%${qs}%`] : []), limit);
  if (!isCoach(u)) rows.forEach((x) => delete x.read_count);
  return c.json(rows);
});

r.post('/', requireRole('coach'), async (c) => {
  const { title, body: text, priority = 'normal', audience = 'all', pinned = false, email = true, parentsquare = false } = await body(c);
  if (!title?.trim() || !text?.trim()) return c.json({ error: 'Title and message are required.' }, 400);
  const db = c.env.DB, uid = c.get('user').id;
  const { id } = await run(db, 'INSERT INTO announcements (title, body, priority, audience, pinned, author_id) VALUES (?, ?, ?, ?, ?, ?)', title.trim(), text.trim(), priority, audience, pinned ? 1 : 0, uid);
  await run(db, 'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)', id, uid);
  const recipients = (await audienceUserIds(db, audience)).filter((x) => x !== uid);
  await notify(c.env, recipients, 'announcement', `${priority === 'urgent' ? 'URGENT: ' : ''}${title.trim()}`, '/announcements', {
    email: email || priority !== 'normal', emailBody: `${title.trim()}\n\n${text.trim()}`,
  });
  let ps = null;
  if (parentsquare) {
    try { ps = await pushAnnouncement(c.env, { title, body: text }); } catch (e) { ps = `error: ${e.message}`; }
    await run(db, 'UPDATE announcements SET parentsquare_status = ? WHERE id = ?', ps, id);
  }
  await logActivity(db, uid, 'posted announcement', title.trim(), '/announcements');
  return c.json({ id, recipients: recipients.length, parentsquare: ps }, 201);
});

r.post('/:id/read', async (c) => {
  await run(c.env.DB, 'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)', c.req.param('id'), c.get('user').id);
  return c.json({ ok: true });
});

r.patch('/:id', requireRole('coach'), async (c) => {
  const { title, body: text, pinned, priority } = await body(c);
  await run(c.env.DB, 'UPDATE announcements SET title = COALESCE(?, title), body = COALESCE(?, body), pinned = COALESCE(?, pinned), priority = COALESCE(?, priority) WHERE id = ?',
    title || null, text || null, pinned === undefined ? null : pinned ? 1 : 0, priority || null, c.req.param('id'));
  return c.json({ ok: true });
});

r.delete('/:id', requireRole('coach'), async (c) => {
  await run(c.env.DB, 'DELETE FROM announcements WHERE id = ?', c.req.param('id'));
  return c.json({ ok: true });
});

export default r;
