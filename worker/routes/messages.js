/**
 * Direct and group messaging.
 * Safeguarding rule (common in school athletics): every conversation that includes a wrestler must also
 * include a coach, and wrestlers/parents can only start conversations with coaches. Coaches can message anyone.
 */
import { Hono } from 'hono';
import { all, batch, get, ph, run, stmt } from '../lib/db.js';
import { isCoach, requireAuth } from '../lib/auth.js';
import { notify } from '../lib/notify.js';
import { body } from '../lib/http.js';

const r = new Hono();
r.use('*', requireAuth);

const isMember = (db, cid, uid) => get(db, 'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?', cid, uid);

r.get('/contacts', async (c) => {
  const u = c.get('user');
  return c.json(isCoach(u)
    ? await all(c.env.DB, 'SELECT id, name, role FROM users WHERE active = 1 AND id != ? ORDER BY role, name', u.id)
    : await all(c.env.DB, "SELECT id, name, role FROM users WHERE active = 1 AND role = 'coach' ORDER BY name"));
});

r.get('/', async (c) => {
  const id = c.get('user').id;
  return c.json(await all(c.env.DB, `SELECT c.id, c.title, c.is_group,
      (SELECT group_concat(u.name, ', ') FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = c.id AND m.user_id != ?) others,
      (SELECT body FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) last_body,
      (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) last_at,
      (SELECT COUNT(*) FROM messages x WHERE x.conversation_id = c.id AND x.sender_id != ? AND (cm.last_read_at IS NULL OR x.created_at > cm.last_read_at)) unread
     FROM conversations c JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
     ORDER BY COALESCE(last_at, c.created_at) DESC`, id, id, id));
});

async function send(env, cid, user, text) {
  const db = env.DB;
  await batch(db, [
    stmt(db, 'INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)', cid, user.id, text.trim()),
    stmt(db, "UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?", cid, user.id),
  ]);
  const others = (await all(db, 'SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?', cid, user.id)).map((x) => x.user_id);
  await notify(env, others, 'message', `New message from ${user.name}`, `/messages/${cid}`);
}

r.post('/', async (c) => {
  const { member_ids = [], title, body: text } = await body(c);
  const u = c.get('user'), db = c.env.DB;
  const ids = [...new Set(member_ids.map(Number))].filter((i) => i !== u.id);
  if (!ids.length || !text?.trim()) return c.json({ error: 'Pick at least one person and write a message.' }, 400);
  const people = await all(db, `SELECT id, role FROM users WHERE active = 1 AND id IN (${ph(ids)})`, ...ids);
  if (people.length !== ids.length) return c.json({ error: 'Unknown recipient.' }, 400);
  if (!isCoach(u) && people.some((p) => p.role !== 'coach')) return c.json({ error: 'You can message coaches. Coaches can start group chats.' }, 403);
  const everyone = [...people, { id: u.id, role: u.role }];
  if (everyone.some((p) => p.role === 'wrestler') && !everyone.some((p) => p.role === 'coach')) return c.json({ error: 'Conversations with wrestlers must include a coach.' }, 403);

  if (ids.length === 1 && !title) { // reuse an existing 1:1 thread
    const existing = await get(db, `SELECT c.id FROM conversations c WHERE c.is_group = 0 AND (SELECT COUNT(*) FROM conversation_members m WHERE m.conversation_id = c.id) = 2
      AND EXISTS (SELECT 1 FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id = ?) AND EXISTS (SELECT 1 FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id = ?)`, u.id, ids[0]);
    if (existing) {
      await send(c.env, existing.id, u, text);
      return c.json({ id: existing.id }, 201);
    }
  }
  const { id: cid } = await run(db, 'INSERT INTO conversations (title, is_group, created_by) VALUES (?, ?, ?)', title || null, ids.length > 1 ? 1 : 0, u.id);
  await batch(db, everyone.map((p) => stmt(db, 'INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', cid, p.id)));
  await send(c.env, cid, u, text);
  return c.json({ id: cid }, 201);
});

r.get('/:id', async (c) => {
  const db = c.env.DB, cid = c.req.param('id'), uid = c.get('user').id;
  if (!(await isMember(db, cid, uid))) return c.json({ error: 'Conversation not found.' }, 404);
  const [conv, members, messages] = await Promise.all([
    get(db, 'SELECT * FROM conversations WHERE id = ?', cid),
    all(db, 'SELECT u.id, u.name, u.role FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ?', cid),
    all(db, 'SELECT m.*, u.name sender_name, u.role sender_role FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE conversation_id = ? ORDER BY m.id', cid),
  ]);
  await run(db, "UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?", cid, uid);
  return c.json({ ...conv, members, messages });
});

r.post('/:id', async (c) => {
  const cid = Number(c.req.param('id')), u = c.get('user');
  if (!(await isMember(c.env.DB, cid, u.id))) return c.json({ error: 'Conversation not found.' }, 404);
  const { body: text } = await body(c);
  if (!text?.trim()) return c.json({ error: 'Message is empty.' }, 400);
  await send(c.env, cid, u, text);
  return c.json({ ok: true }, 201);
});

export default r;
