import { Hono } from 'hono';
import { all, batch, get, logActivity, ph, run, stmt } from '../lib/db.js';
import { canViewWrestler, isCoach, requireAuth, requireRole } from '../lib/auth.js';
import { currentSeason, summarize } from '../lib/stats.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireAuth);
const coachOnly = requireRole('coach');

export const SKILLS = ['Stance & motion', 'Shots / takedowns', 'Defense / sprawl', 'Top / rides', 'Bottom / escapes', 'Pinning combos', 'Conditioning', 'Mat awareness'];

/** Returns the wrestler id if the user may view it, otherwise null (and the caller returns 403). */
const allowed = (c) => {
  const id = Number(c.req.param('id'));
  return canViewWrestler(c.get('user'), id) ? id : null;
};
const forbidden = (c) => c.json({ error: 'You can only view your own wrestler profile.' }, 403);

r.get('/', async (c) => {
  const u = c.get('user');
  const season = c.req.query('season') || currentSeason();
  const rows = await all(c.env.DB, `SELECT w.*, COALESCE(SUM(m.result='W'),0) wins, COALESCE(SUM(m.result='L'),0) losses, COALESCE(SUM(m.result='W' AND m.method='FALL'),0) pins
     FROM wrestlers w LEFT JOIN matches m ON m.wrestler_id = w.id AND m.season = ?
     WHERE w.active = 1 OR ? = 1 GROUP BY w.id ORDER BY w.weight_class, w.last_name`, season, isCoach(u) && c.req.query('all') ? 1 : 0);
  return c.json(rows.map((w) => ({ ...w, canView: canViewWrestler(u, w.id) })));
});

r.get('/:id', async (c) => {
  const id = allowed(c); if (!id) return forbidden(c);
  const u = c.get('user'), db = c.env.DB;
  const w = await get(db, 'SELECT * FROM wrestlers WHERE id = ?', id);
  if (!w) return c.json({ error: 'Not found' }, 404);
  const season = c.req.query('season') || currentSeason();
  const vis = isCoach(u) ? ['coaches', 'wrestler', 'family'] : u.role === 'wrestler' ? ['wrestler', 'family'] : ['family'];
  const [matches, notes, ratings, goals, weighIns, videos, parents] = await Promise.all([
    all(db, 'SELECT * FROM matches WHERE wrestler_id = ? ORDER BY match_date DESC, id DESC', id),
    all(db, `SELECT n.*, u.name author FROM coach_notes n LEFT JOIN users u ON u.id = n.author_id WHERE n.wrestler_id = ? AND n.visibility IN (${ph(vis)}) ORDER BY n.created_at DESC`, id, ...vis),
    all(db, 'SELECT skill, rating, rated_at FROM skill_ratings WHERE wrestler_id = ? ORDER BY rated_at', id),
    all(db, 'SELECT * FROM goals WHERE wrestler_id = ? ORDER BY done, target_date', id),
    all(db, 'SELECT * FROM weigh_ins WHERE wrestler_id = ? ORDER BY weighed_on DESC LIMIT 20', id),
    all(db, `SELECT id, title, opponent, competition, match_date, thumbnail_key IS NOT NULL has_thumb FROM videos WHERE wrestler_id = ? ${isCoach(u) ? '' : "AND visibility != 'coaches'"} ORDER BY match_date DESC LIMIT 12`, id),
    isCoach(u) ? all(db, 'SELECT u.id, u.name, u.email, u.phone FROM parent_links p JOIN users u ON u.id = p.parent_user_id WHERE p.wrestler_id = ?', id) : [],
  ]);
  const seasons = [...new Set(matches.map((m) => m.season))];
  const latest = {};
  for (const x of ratings) latest[x.skill] = x.rating;
  return c.json({
    ...w, season, seasons: seasons.length ? seasons : [season],
    stats: summarize(matches.filter((m) => m.season === season)), career: summarize(matches),
    matches, notes, skills: SKILLS.map((s) => ({ skill: s, rating: latest[s] ?? null })), ratingHistory: ratings,
    goals, weighIns, videos, parents,
  });
});

r.post('/', coachOnly, async (c) => {
  const { first_name, last_name, weight_class, grade, level, bio } = await body(c);
  if (!first_name || !last_name) return c.json({ error: 'First and last name are required.' }, 400);
  const { id } = await run(c.env.DB, 'INSERT INTO wrestlers (first_name, last_name, weight_class, grade, level, bio) VALUES (?, ?, ?, ?, ?, ?)',
    first_name.trim(), last_name.trim(), weight_class || null, grade || null, level || 'Varsity', bio || null);
  await logActivity(c.env.DB, c.get('user').id, 'added wrestler', `${first_name} ${last_name}`, `/wrestlers/${id}`);
  return c.json({ id }, 201);
});

r.patch('/:id', coachOnly, async (c) => {
  const b = await body(c);
  const sets = ['first_name', 'last_name', 'weight_class', 'grade', 'level', 'bio', 'active'].filter((f) => f in b);
  if (sets.length) await run(c.env.DB, `UPDATE wrestlers SET ${sets.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...sets.map((f) => b[f]), c.req.param('id'));
  return c.json({ ok: true });
});

r.delete('/:id', coachOnly, async (c) => {
  const w = await get(c.env.DB, 'SELECT first_name, last_name FROM wrestlers WHERE id = ?', c.req.param('id'));
  await run(c.env.DB, 'DELETE FROM wrestlers WHERE id = ?', c.req.param('id'));
  if (w) await logActivity(c.env.DB, c.get('user').id, 'removed wrestler', `${w.first_name} ${w.last_name}`);
  return c.json({ ok: true });
});

// ---- Matches ----
const MATCH_FIELDS = ['match_date', 'season', 'event_name', 'opponent_name', 'opponent_school', 'weight_class', 'result', 'method', 'score_for', 'score_against', 'fall_time', 'takedowns', 'takedowns_against', 'escapes', 'reversals', 'near_falls', 'notes'];
const COUNTS = new Set(['score_for', 'score_against', 'takedowns', 'takedowns_against', 'escapes', 'reversals', 'near_falls']);

r.post('/:id/matches', coachOnly, async (c) => {
  const raw = await body(c);
  const b = { season: currentSeason(new Date(raw.match_date || Date.now())), ...raw };
  if (!b.match_date || !b.opponent_name || !['W', 'L'].includes(b.result) || !b.method) return c.json({ error: 'Date, opponent, result and method are required.' }, 400);
  const wid = c.req.param('id');
  const { id } = await run(c.env.DB, `INSERT INTO matches (wrestler_id, ${MATCH_FIELDS.join(', ')}) VALUES (?, ${MATCH_FIELDS.map(() => '?').join(', ')})`,
    wid, ...MATCH_FIELDS.map((f) => b[f] ?? (COUNTS.has(f) ? 0 : null)));
  const w = await get(c.env.DB, 'SELECT first_name, last_name FROM wrestlers WHERE id = ?', wid);
  await logActivity(c.env.DB, c.get('user').id, `recorded a ${b.result === 'W' ? 'win' : 'loss'} for`, `${w.first_name} ${w.last_name} vs ${b.opponent_name}`, `/wrestlers/${wid}`);
  return c.json({ id }, 201);
});

r.patch('/:id/matches/:mid', coachOnly, async (c) => {
  const b = await body(c);
  const sets = MATCH_FIELDS.filter((f) => f in b);
  if (sets.length) await run(c.env.DB, `UPDATE matches SET ${sets.map((f) => `${f} = ?`).join(', ')} WHERE id = ? AND wrestler_id = ?`, ...sets.map((f) => b[f]), c.req.param('mid'), c.req.param('id'));
  return c.json({ ok: true });
});

r.delete('/:id/matches/:mid', coachOnly, async (c) => {
  await run(c.env.DB, 'DELETE FROM matches WHERE id = ? AND wrestler_id = ?', c.req.param('mid'), c.req.param('id'));
  return c.json({ ok: true });
});

// ---- Coach notes / development ----
r.post('/:id/notes', coachOnly, async (c) => {
  const { body: text, visibility = 'coaches' } = await body(c);
  if (!text?.trim()) return c.json({ error: 'Note is empty.' }, 400);
  if (!['coaches', 'wrestler', 'family'].includes(visibility)) return c.json({ error: 'Bad visibility.' }, 400);
  await run(c.env.DB, 'INSERT INTO coach_notes (wrestler_id, author_id, body, visibility) VALUES (?, ?, ?, ?)', c.req.param('id'), c.get('user').id, text.trim(), visibility);
  return c.json({ ok: true }, 201);
});

r.delete('/:id/notes/:nid', coachOnly, async (c) => {
  await run(c.env.DB, 'DELETE FROM coach_notes WHERE id = ? AND wrestler_id = ?', c.req.param('nid'), c.req.param('id'));
  return c.json({ ok: true });
});

r.post('/:id/skills', coachOnly, async (c) => {
  const { ratings = {} } = await body(c);
  const db = c.env.DB, id = c.req.param('id'), uid = c.get('user').id;
  await batch(db, Object.entries(ratings).filter(([s, v]) => SKILLS.includes(s) && v >= 1 && v <= 5)
    .map(([s, v]) => stmt(db, 'INSERT INTO skill_ratings (wrestler_id, skill, rating, rated_by) VALUES (?, ?, ?, ?)', id, s, v, uid)));
  return c.json({ ok: true });
});

// Goals and weigh-ins: coaches and the wrestler themself (not parents).
const selfOrCoach = async (c, next) => {
  const id = allowed(c); if (!id) return forbidden(c);
  if (c.get('user').role === 'parent') return c.json({ error: 'Only coaches and the wrestler can do that.' }, 403);
  c.set('wid', id);
  await next();
};

r.post('/:id/goals', selfOrCoach, async (c) => {
  const { title, target_date } = await body(c);
  if (!title?.trim()) return c.json({ error: 'Goal is empty.' }, 400);
  await run(c.env.DB, 'INSERT INTO goals (wrestler_id, title, target_date, created_by) VALUES (?, ?, ?, ?)', c.get('wid'), title.trim(), target_date || null, c.get('user').id);
  return c.json({ ok: true }, 201);
});

r.patch('/:id/goals/:gid', selfOrCoach, async (c) => {
  const { done } = await body(c);
  await run(c.env.DB, 'UPDATE goals SET done = ? WHERE id = ? AND wrestler_id = ?', done ? 1 : 0, c.req.param('gid'), c.get('wid'));
  return c.json({ ok: true });
});

r.delete('/:id/goals/:gid', selfOrCoach, async (c) => {
  await run(c.env.DB, 'DELETE FROM goals WHERE id = ? AND wrestler_id = ?', c.req.param('gid'), c.get('wid'));
  return c.json({ ok: true });
});

r.post('/:id/weigh-ins', selfOrCoach, async (c) => {
  const { weight, weighed_on } = await body(c);
  if (!(weight > 50 && weight < 400)) return c.json({ error: 'Enter a weight in pounds.' }, 400);
  await run(c.env.DB, 'INSERT INTO weigh_ins (wrestler_id, weighed_on, weight) VALUES (?, ?, ?)', c.get('wid'), weighed_on || new Date().toISOString().slice(0, 10), weight);
  return c.json({ ok: true }, 201);
});

export default r;
