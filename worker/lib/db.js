/** Thin helpers over Cloudflare D1 (SQLite). D1 rejects `undefined`, so every bound value is normalized. */
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args.map(norm));
export const all = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results;
export const get = async (db, sql, ...args) => (await stmt(db, sql, ...args).first()) ?? null;
export const run = async (db, sql, ...args) => {
  const r = await stmt(db, sql, ...args).run();
  return { id: r.meta.last_row_id, changes: r.meta.changes };
};
/** Runs statements atomically (D1 batches are transactions). */
export const batch = (db, stmts) => (stmts.length ? db.batch(stmts) : Promise.resolve([]));
export const ph = (arr) => arr.map(() => '?').join(',') || 'NULL';

export async function getSetting(db, key) {
  return (await get(db, 'SELECT value FROM settings WHERE key = ?', key))?.value ?? null;
}
export async function setSetting(db, key, value) {
  await run(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}
export async function logActivity(db, userId, verb, subject, link = null) {
  await run(db, 'INSERT INTO activity (user_id, verb, subject, link) VALUES (?, ?, ?, ?)', userId, verb, subject, link);
}

/** "Local" wall-clock time for the team's time zone, formatted like stored event times (YYYY-MM-DD HH:MM). */
export function localNow(tz, offsetMs = 0) {
  const d = new Date(Date.now() + offsetMs);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
