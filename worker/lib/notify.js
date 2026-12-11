/**
 * Notifications: always stored in-app; also emailed when RESEND_API_KEY is set and the user has email on.
 * Without an email key, emails are written to the Worker log so the flow can be tested for free.
 */
import { all, batch, ph, run, stmt } from './db.js';

export async function notify(env, userIds, type, title, link = null, { email = false, emailBody = null } = {}) {
  const ids = [...new Set(userIds)].filter(Boolean);
  await batch(env.DB, ids.map((id) => stmt(env.DB, 'INSERT INTO notifications (user_id, type, title, link) VALUES (?, ?, ?, ?)', id, type, title, link)));
  if (email && ids.length) {
    const rows = await all(env.DB, `SELECT email FROM users WHERE active = 1 AND email_notifications = 1 AND id IN (${ph(ids)})`, ...ids);
    try {
      await sendEmail(env, rows.map((r) => r.email), title, emailBody || title, link);
    } catch (e) {
      console.error('email failed:', e.message);
    }
  }
}

export const emailStatus = (env) => ({ provider: env.RESEND_API_KEY ? 'resend' : 'console-log', configured: Boolean(env.RESEND_API_KEY) });

export async function sendEmail(env, to, subject, text, link) {
  if (!to.length) return;
  const url = link ? `${env.APP_URL || ''}${link}` : null;
  const body = url ? `${text}\n\nOpen in Cradle Monster: ${url}` : text;
  if (!env.RESEND_API_KEY) {
    console.log(`[email:dev] to=${to.length} recipient(s) subject="${subject}"`);
    return;
  }
  // Individually-addressed messages so families never see each other's addresses.
  for (let i = 0; i < to.length; i += 50) {
    const msgs = to.slice(i, i + 50).map((addr) => ({ from: env.EMAIL_FROM, to: [addr], subject, text: body }));
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(msgs),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  }
}

const AUDIENCE_ROLES = { all: ['coach', 'wrestler', 'parent'], wrestlers: ['coach', 'wrestler'], parents: ['coach', 'parent'], coaches: ['coach'] };

export async function audienceUserIds(db, audience) {
  const roles = AUDIENCE_ROLES[audience] || AUDIENCE_ROLES.all;
  return (await all(db, `SELECT id FROM users WHERE active = 1 AND role IN (${ph(roles)})`, ...roles)).map((r) => r.id);
}

/** Cron job (every 15 minutes): notify each event's audience ~24h before it starts, once. */
export async function sendReminders(env, localNow) {
  const tz = env.TZ || 'America/Chicago';
  const now = localNow(tz), later = localNow(tz, 24 * 3600 * 1000);
  const due = await all(env.DB, `SELECT e.* FROM events e WHERE e.starts_at BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM reminders_sent r WHERE r.event_id = e.id AND r.kind = '24h')`, now, later);
  for (const e of due) {
    await run(env.DB, "INSERT OR IGNORE INTO reminders_sent (event_id, kind) VALUES (?, '24h')", e.id);
    if (e.type === 'practice') continue; // daily practices would be noise
    await notify(env, await audienceUserIds(env.DB, e.audience), 'reminder', `Tomorrow: ${e.title}`, `/calendar?date=${e.starts_at.slice(0, 10)}`, {
      email: true,
      emailBody: `Reminder: ${e.title}\nWhen: ${e.starts_at}${e.location ? `\nWhere: ${e.location}` : ''}`,
    });
  }
  // Housekeeping: drop old login rate-limit counters.
  await run(env.DB, "DELETE FROM settings WHERE key LIKE 'rl:%' AND key < ?", `rl:${Math.floor(Date.now() / 60000 / 15)}:`);
  return due.length;
}
