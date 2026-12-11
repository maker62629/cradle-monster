import { Hono } from 'hono';
import { all, get, ph, run } from '../lib/db.js';
import { checkPassword, clearSession, hashPassword, issueSession, loginAllowed, requireAuth, validatePassword } from '../lib/auth.js';
import { body } from '../lib/http.js';

const r = new Hono();

r.post('/login', async (c) => {
  const { email, password } = await body(c);
  const ip = c.req.header('cf-connecting-ip') || 'local';
  if (!(await loginAllowed(c.env.DB, `${ip}:${String(email || '').toLowerCase()}`))) {
    return c.json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, 429);
  }
  const user = await get(c.env.DB, 'SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!user || !user.active || !(await checkPassword(String(password || ''), user.password_hash))) {
    return c.json({ error: 'Email or password is incorrect.' }, 401);
  }
  await run(c.env.DB, "UPDATE users SET last_login_at = datetime('now') WHERE id = ?", user.id);
  await issueSession(c, user);
  return c.json({ ok: true });
});

r.post('/logout', (c) => {
  clearSession(c);
  return c.json({ ok: true });
});

r.get('/me', requireAuth, async (c) => {
  const u = c.get('user');
  const wrestler = u.wrestler_id ? await get(c.env.DB, 'SELECT id, first_name, last_name, weight_class FROM wrestlers WHERE id = ?', u.wrestler_id) : null;
  const childrenDetail = u.children.length
    ? await all(c.env.DB, `SELECT id, first_name, last_name, weight_class FROM wrestlers WHERE id IN (${ph(u.children)})`, ...u.children)
    : [];
  return c.json({ ...u, wrestler, childrenDetail });
});

r.post('/password', requireAuth, async (c) => {
  const { current, next } = await body(c);
  const u = c.get('user');
  const row = await get(c.env.DB, 'SELECT password_hash FROM users WHERE id = ?', u.id);
  if (!(await checkPassword(String(current || ''), row.password_hash))) return c.json({ error: 'Current password is incorrect.' }, 400);
  const problem = validatePassword(next);
  if (problem) return c.json({ error: problem }, 400);
  await run(c.env.DB, 'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', await hashPassword(next), u.id);
  return c.json({ ok: true });
});

r.patch('/me', requireAuth, async (c) => {
  const { name, phone, email_notifications } = await body(c);
  await run(c.env.DB, 'UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), email_notifications = COALESCE(?, email_notifications) WHERE id = ?',
    name?.trim() || null, phone ?? null, email_notifications === undefined ? null : email_notifications ? 1 : 0, c.get('user').id);
  return c.json({ ok: true });
});

export default r;
