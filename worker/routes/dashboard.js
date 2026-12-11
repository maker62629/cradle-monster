import { Hono } from 'hono';
import { all, get, localNow, ph, run } from '../lib/db.js';
import { audiencesFor, isCoach, requireAuth, requireRole } from '../lib/auth.js';
import { currentSeason, summarize, teamStats } from '../lib/stats.js';
import { aiStatus } from '../lib/ai/index.js';
import { storageStatus } from '../lib/storage.js';
import { emailStatus } from '../lib/notify.js';
import { parentSquareStatus } from '../lib/parentsquare.js';
import { canView, sharedWith } from './videos.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireAuth);

r.get('/dashboard', async (c) => {
  const u = c.get('user'), db = c.env.DB;
  const season = currentSeason();
  const aud = audiencesFor(u), p = ph(aud);
  const today = localNow(c.env.TZ || 'America/Chicago').slice(0, 10);
  const [upcoming, nextCompetitions, announcements, recent, shared, unread] = await Promise.all([
    all(db, `SELECT * FROM events WHERE starts_at >= ? AND audience IN (${p}) ORDER BY starts_at LIMIT 8`, today, ...aud),
    all(db, `SELECT * FROM events WHERE type IN ('match','tournament') AND starts_at >= ? AND audience IN (${p}) ORDER BY starts_at LIMIT 3`, today, ...aud),
    all(db, `SELECT a.id, a.title, a.body, a.priority, a.pinned, a.created_at, u.name author_name, (ar.user_id IS NOT NULL) is_read FROM announcements a
       LEFT JOIN users u ON u.id = a.author_id LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ?
       WHERE a.audience IN (${p}) ORDER BY a.pinned DESC, a.created_at DESC LIMIT 4`, u.id, ...aud),
    all(db, `SELECT v.*, w.first_name || ' ' || w.last_name wrestler_name FROM videos v LEFT JOIN wrestlers w ON w.id = v.wrestler_id ORDER BY v.created_at DESC LIMIT 30`),
    sharedWith(db, u.id),
    get(db, `SELECT COUNT(*) n FROM messages x JOIN conversation_members cm ON cm.conversation_id = x.conversation_id AND cm.user_id = ?
       WHERE x.sender_id != ? AND (cm.last_read_at IS NULL OR x.created_at > cm.last_read_at)`, u.id, u.id),
  ]);
  const out = { role: u.role, season, upcoming, nextCompetitions, announcements, recentVideos: recent.filter((v) => canView(u, v, shared)).slice(0, 6), unreadMessages: unread.n };

  if (isCoach(u)) {
    const [t, counts, byWeight, performers, activity] = await Promise.all([
      teamStats(db, season),
      get(db, `SELECT (SELECT COUNT(*) FROM wrestlers WHERE active = 1) wrestlers, (SELECT COUNT(*) FROM users WHERE role = 'parent' AND active = 1) parents,
        (SELECT COUNT(*) FROM videos) videos, (SELECT COUNT(*) FROM videos WHERE created_at >= datetime('now','-7 days')) videosThisWeek`),
      all(db, `SELECT w.weight_class, COUNT(DISTINCT w.id) wrestlers, COALESCE(SUM(m.result='W'),0) wins, COALESCE(SUM(m.result='L'),0) losses
         FROM wrestlers w LEFT JOIN matches m ON m.wrestler_id = w.id AND m.season = ? WHERE w.active = 1 GROUP BY w.weight_class ORDER BY w.weight_class`, season),
      all(db, `SELECT w.id, w.first_name, w.last_name, w.weight_class, SUM(m.result='W') wins, SUM(m.result='L') losses, SUM(m.result='W' AND m.method='FALL') pins
         FROM wrestlers w JOIN matches m ON m.wrestler_id = w.id AND m.season = ? WHERE w.active = 1 GROUP BY w.id ORDER BY wins DESC, losses ASC LIMIT 6`, season),
      all(db, 'SELECT a.*, u.name user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 12'),
    ]);
    Object.assign(out, { team: t.team, leaders: t.leaders, counts, byWeight, performers, activity });
  } else {
    const ids = u.role === 'wrestler' ? (u.wrestler_id ? [u.wrestler_id] : []) : u.children;
    out.wrestlers = await Promise.all(ids.map(async (id) => {
      const [w, matches, goals] = await Promise.all([
        get(db, 'SELECT id, first_name, last_name, weight_class, grade FROM wrestlers WHERE id = ?', id),
        all(db, 'SELECT * FROM matches WHERE wrestler_id = ? AND season = ? ORDER BY match_date DESC, id DESC', id, season),
        all(db, 'SELECT * FROM goals WHERE wrestler_id = ? AND done = 0 ORDER BY target_date LIMIT 4', id),
      ]);
      return { ...w, stats: summarize(matches), lastMatches: matches.slice(0, 5), goals };
    }));
  }
  return c.json(out);
});

r.get('/stats/team', requireRole('coach', 'wrestler', 'parent'), async (c) => c.json(await teamStats(c.env.DB, c.req.query('season') || currentSeason())));

r.get('/notifications', async (c) => {
  const uid = c.get('user').id;
  const [items, unread] = await Promise.all([
    all(c.env.DB, 'SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40', uid),
    get(c.env.DB, 'SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0', uid),
  ]);
  return c.json({ items, unread: unread.n });
});

r.post('/notifications/read', async (c) => {
  const { id } = await body(c), uid = c.get('user').id;
  if (id) await run(c.env.DB, 'UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', id, uid);
  else await run(c.env.DB, 'UPDATE notifications SET read = 1 WHERE user_id = ?', uid);
  return c.json({ ok: true });
});

r.get('/search', async (c) => {
  const u = c.get('user'), db = c.env.DB;
  const q = `%${String(c.req.query('q') || '').trim()}%`;
  if (q.length < 4) return c.json({ wrestlers: [], videos: [], events: [], announcements: [] });
  const aud = audiencesFor(u), p = ph(aud);
  const [wrestlers, vids, shared, events, announcements] = await Promise.all([
    all(db, "SELECT id, first_name, last_name, weight_class FROM wrestlers WHERE active = 1 AND (first_name || ' ' || last_name) LIKE ? LIMIT 6", q),
    all(db, 'SELECT * FROM videos WHERE title LIKE ? OR opponent LIKE ? OR competition LIKE ? ORDER BY created_at DESC LIMIT 20', q, q, q),
    sharedWith(db, u.id),
    all(db, `SELECT id, title, starts_at FROM events WHERE title LIKE ? AND audience IN (${p}) ORDER BY starts_at DESC LIMIT 6`, q, ...aud),
    all(db, `SELECT id, title FROM announcements WHERE (title LIKE ? OR body LIKE ?) AND audience IN (${p}) ORDER BY created_at DESC LIMIT 6`, q, q, ...aud),
  ]);
  return c.json({ wrestlers, videos: vids.filter((v) => canView(u, v, shared)).slice(0, 6).map(({ id, title }) => ({ id, title })), events, announcements });
});

r.get('/integrations', requireRole('coach'), (c) => c.json({ ai: aiStatus(c.env), storage: storageStatus(c.env), email: emailStatus(c.env), parentsquare: parentSquareStatus(c.env) }));

export default r;
