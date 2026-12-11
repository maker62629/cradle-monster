import { Hono } from 'hono';
import { all, batch, get, logActivity, run, stmt } from '../lib/db.js';
import { hashPassword, requireRole, tempPassword } from '../lib/auth.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireRole('coach'));

r.get('/', async (c) => c.json(await all(c.env.DB, `SELECT u.id, u.email, u.name, u.role, u.phone, u.active, u.wrestler_id, u.last_login_at, u.created_at,
    (SELECT group_concat(w.first_name || ' ' || w.last_name, ', ') FROM parent_links p JOIN wrestlers w ON w.id = p.wrestler_id WHERE p.parent_user_id = u.id) AS children,
    (SELECT group_concat(p.wrestler_id) FROM parent_links p WHERE p.parent_user_id = u.id) AS child_ids,
    (SELECT w.first_name || ' ' || w.last_name FROM wrestlers w WHERE w.id = u.wrestler_id) AS wrestler_name
   FROM users u ORDER BY u.role, u.name`)));

r.post('/', async (c) => {
  const { email, name, role, phone, wrestler_id, child_ids = [] } = await body(c);
  if (!email || !name || !['coach', 'wrestler', 'parent'].includes(role)) return c.json({ error: 'Name, email and role are required.' }, 400);
  if (await get(c.env.DB, 'SELECT 1 FROM users WHERE email = ?', email.trim())) return c.json({ error: 'An account with that email already exists.' }, 409);
  const pw = tempPassword();
  const { id } = await run(c.env.DB, 'INSERT INTO users (email, password_hash, name, role, phone, wrestler_id, must_change_password) VALUES (?, ?, ?, ?, ?, ?, 1)',
    email.trim(), await hashPassword(pw), name.trim(), role, phone || null, role === 'wrestler' ? wrestler_id || null : null);
  if (role === 'parent') await batch(c.env.DB, child_ids.map((w) => stmt(c.env.DB, 'INSERT OR IGNORE INTO parent_links VALUES (?, ?)', id, w)));
  await logActivity(c.env.DB, c.get('user').id, 'added account for', name, '/admin/users');
  // The temporary password is shown once to the coach to hand over; it must be changed at first sign-in.
  return c.json({ id, temporaryPassword: pw }, 201);
});

r.patch('/:id', async (c) => {
  const { name, role, phone, active, wrestler_id, child_ids } = await body(c);
  const id = Number(c.req.param('id'));
  if (id === c.get('user').id && (active === false || (role && role !== 'coach'))) return c.json({ error: "You can't remove your own coach access." }, 400);
  const db = c.env.DB;
  await batch(db, [
    stmt(db, 'UPDATE users SET name = COALESCE(?, name), role = COALESCE(?, role), phone = COALESCE(?, phone), active = COALESCE(?, active), wrestler_id = ? WHERE id = ?',
      name || null, role || null, phone ?? null, active === undefined ? null : active ? 1 : 0, wrestler_id ?? null, id),
    ...(Array.isArray(child_ids)
      ? [stmt(db, 'DELETE FROM parent_links WHERE parent_user_id = ?', id), ...child_ids.map((w) => stmt(db, 'INSERT OR IGNORE INTO parent_links VALUES (?, ?)', id, w))]
      : []),
  ]);
  return c.json({ ok: true });
});

r.post('/:id/reset-password', async (c) => {
  const pw = tempPassword();
  await run(c.env.DB, 'UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', await hashPassword(pw), c.req.param('id'));
  return c.json({ temporaryPassword: pw });
});

r.delete('/:id', async (c) => {
  if (Number(c.req.param('id')) === c.get('user').id) return c.json({ error: "You can't delete your own account." }, 400);
  await run(c.env.DB, 'DELETE FROM users WHERE id = ?', c.req.param('id'));
  return c.json({ ok: true });
});

export default r;
