import { Hono } from 'hono';
import { all, batch, get, getSetting, logActivity, ph, run, setSetting, stmt } from '../lib/db.js';
import { audiencesFor, requireAuth, requireRole } from '../lib/auth.js';
import { audienceUserIds, notify } from '../lib/notify.js';
import { body } from '../lib/http.js';

const r = new Hono();
const TYPES = ['practice', 'match', 'tournament', 'meeting', 'fundraiser', 'special', 'deadline'];
const AUDIENCES = ['all', 'wrestlers', 'parents', 'coaches'];
const norm = (s) => (s ? String(s).replace('T', ' ').slice(0, 16) : null);
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function calendarToken(db) {
  let t = await getSetting(db, 'ics_token');
  if (!t) { t = randomHex(16); await setSetting(db, 'ics_token', t); }
  return t;
}

/** Public iCalendar feed for phone calendars, protected by an unguessable token coaches can rotate. */
export async function icsFeed(c) {
  const token = c.req.param('file').replace(/\.ics$/, '');
  if (token !== (await calendarToken(c.env.DB))) return c.body(null, 404);
  const events = await all(c.env.DB, "SELECT * FROM events WHERE audience IN ('all','wrestlers','parents') AND starts_at >= date('now','-60 days') ORDER BY starts_at");
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const dt = (s) => s.replace(/[-: ]/g, '').slice(0, 12) + '00';
  const tz = c.env.TZ || 'America/Chicago';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cradle Monster//Grafton Wrestling//EN', 'X-WR-CALNAME:Grafton Wrestling', `X-WR-TIMEZONE:${tz}`, 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:cm-event-${e.id}@cradlemonster`, `DTSTAMP:${dt(e.created_at)}Z`);
    if (e.all_day) lines.push(`DTSTART;VALUE=DATE:${e.starts_at.slice(0, 10).replace(/-/g, '')}`);
    else {
      lines.push(`DTSTART;TZID=${tz}:${dt(e.starts_at)}`);
      if (e.ends_at) lines.push(`DTEND;TZID=${tz}:${dt(e.ends_at)}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`, `CATEGORIES:${e.type}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return c.body(lines.join('\r\n'), 200, { 'Content-Type': 'text/calendar; charset=utf-8' });
}

r.use('*', requireAuth);

r.get('/', async (c) => {
  const aud = audiencesFor(c.get('user'));
  const type = c.req.query('type');
  return c.json(await all(c.env.DB,
    `SELECT * FROM events WHERE starts_at >= ? AND starts_at < ? AND audience IN (${ph(aud)}) ${type ? 'AND type = ?' : ''} ORDER BY starts_at`,
    c.req.query('from') || '0000', c.req.query('to') || '9999', ...aud, ...(type ? [type] : [])));
});

r.get('/feed-url', async (c) => c.json({ path: `/api/calendar/${await calendarToken(c.env.DB)}.ics` }));

r.post('/feed-url/rotate', requireRole('coach'), async (c) => {
  await setSetting(c.env.DB, 'ics_token', randomHex(16));
  return c.json({ path: `/api/calendar/${await calendarToken(c.env.DB)}.ics` });
});

function validate(b) {
  if (!b.title?.trim()) return 'Title is required.';
  if (!TYPES.includes(b.type)) return 'Pick an event type.';
  if (b.audience && !AUDIENCES.includes(b.audience)) return 'Pick an audience.';
  if (!b.starts_at) return 'Start time is required.';
  if (b.ends_at && norm(b.ends_at) < norm(b.starts_at)) return 'End must be after start.';
  return null;
}

// Wall-clock arithmetic on "YYYY-MM-DD HH:MM" strings (treated as UTC so no DST shifts sneak in).
function addWeeks(s, weeks) {
  if (!s) return null;
  const d = new Date(`${norm(s).replace(' ', 'T')}:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * weeks);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

r.post('/', requireRole('coach'), async (c) => {
  const b = await body(c);
  const problem = validate(b);
  if (problem) return c.json({ error: problem }, 400);
  const db = c.env.DB, uid = c.get('user').id;
  const repeat = Math.min(Number(b.repeat_weeks) || 0, 26); // optional weekly repeat, e.g. practices
  const results = await batch(db, Array.from({ length: repeat + 1 }, (_, i) => stmt(db,
    'INSERT INTO events (title, type, starts_at, ends_at, all_day, location, description, audience, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    b.title.trim(), b.type, addWeeks(b.starts_at, i), addWeeks(b.ends_at, i), b.all_day ? 1 : 0, b.location || null, b.description || null, b.audience || 'all', uid)));
  const day = norm(b.starts_at).slice(0, 10);
  await logActivity(db, uid, 'scheduled', b.title.trim(), `/calendar?date=${day}`);
  if (b.notify) {
    await notify(c.env, (await audienceUserIds(db, b.audience || 'all')).filter((id) => id !== uid), 'event', `New event: ${b.title.trim()}`, `/calendar?date=${day}`, {
      email: true, emailBody: `${b.title}\nWhen: ${norm(b.starts_at)}${b.location ? `\nWhere: ${b.location}` : ''}${b.description ? `\n\n${b.description}` : ''}`,
    });
  }
  return c.json({ ids: results.map((x) => x.meta.last_row_id) }, 201);
});

r.patch('/:id', requireRole('coach'), async (c) => {
  const db = c.env.DB;
  const cur = await get(db, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!cur) return c.json({ error: 'Not found' }, 404);
  const b = { ...cur, ...(await body(c)) };
  const problem = validate(b);
  if (problem) return c.json({ error: problem }, 400);
  await batch(db, [
    stmt(db, 'UPDATE events SET title=?, type=?, starts_at=?, ends_at=?, all_day=?, location=?, description=?, audience=? WHERE id=?',
      b.title.trim(), b.type, norm(b.starts_at), norm(b.ends_at), b.all_day ? 1 : 0, b.location || null, b.description || null, b.audience, cur.id),
    stmt(db, 'DELETE FROM reminders_sent WHERE event_id = ?', cur.id),
  ]);
  return c.json({ ok: true });
});

r.delete('/:id', requireRole('coach'), async (c) => {
  await run(c.env.DB, 'DELETE FROM events WHERE id = ?', c.req.param('id'));
  return c.json({ ok: true });
});

// ---- Attendance (coaches) ----
r.get('/:id/attendance', requireRole('coach'), async (c) => c.json(await all(c.env.DB,
  `SELECT w.id wrestler_id, w.first_name, w.last_name, w.weight_class, a.status FROM wrestlers w
   LEFT JOIN attendance a ON a.wrestler_id = w.id AND a.event_id = ? WHERE w.active = 1 ORDER BY w.weight_class, w.last_name`, c.req.param('id'))));

r.put('/:id/attendance', requireRole('coach'), async (c) => {
  const { statuses = {} } = await body(c);
  const db = c.env.DB, eid = c.req.param('id');
  await batch(db, Object.entries(statuses).map(([wid, status]) => status
    ? stmt(db, 'INSERT INTO attendance (event_id, wrestler_id, status) VALUES (?, ?, ?) ON CONFLICT(event_id, wrestler_id) DO UPDATE SET status = excluded.status', eid, wid, status)
    : stmt(db, 'DELETE FROM attendance WHERE event_id = ? AND wrestler_id = ?', eid, wid)));
  return c.json({ ok: true });
});

export default r;
