/**
 * Loads the sample Grafton data into D1 and the sample videos into R2.
 *
 *   node scripts/seed-d1.mjs            # local (wrangler dev)
 *   node scripts/seed-d1.mjs --remote   # your Cloudflare account (only for a demo deployment!)
 *
 * It runs scripts/sample-data/seed.js to build the data in a temporary SQLite file, then converts it
 * into SQL for D1, re-hashing the demo passwords with PBKDF2 (the format the Worker uses).
 * The temporary folder is left in the OS temp directory, which the OS clears.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const remote = process.argv.includes('--remote');
const where = remote ? '--remote' : '--local';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-seed-'));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// On Windows, npx is a .cmd file and needs a shell; quote arguments that contain spaces.
const win = process.platform === 'win32';
const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args].map((a) => (win && /\s/.test(a) ? `"${a}"` : a)), { cwd: root, stdio: 'inherit', shell: win });

console.log('Building sample data...');
execFileSync('node', ['scripts/sample-data/seed.js', '--reset'], { cwd: root, stdio: 'inherit', env: { ...process.env, DATA_DIR: tmp } });
const db = new DatabaseSync(path.join(tmp, 'cradle-monster.db'), { readOnly: true });

const ITER = 100000;
async function pbkdf2(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return `pbkdf2$${ITER}$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;
}
const demoHash = await pbkdf2(process.env.DEMO_PASSWORD || 'Hawks2026');

const ORDER = ['wrestlers', 'users', 'parent_links', 'matches', 'events', 'announcements', 'announcement_reads', 'conversations', 'conversation_members',
  'messages', 'videos', 'video_favorites', 'video_shares', 'video_notes', 'analyses', 'coach_notes', 'skill_ratings', 'goals', 'attendance',
  'weigh_ins', 'notifications', 'activity', 'reminders_sent', 'settings'];
const lit = (v) => (v === null ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

const out = ['PRAGMA defer_foreign_keys = true;'];
for (const t of [...ORDER].reverse()) out.push(`DELETE FROM ${t};`);
for (const t of ORDER) {
  for (const row of db.prepare(`SELECT * FROM ${t}`).all()) {
    if (t === 'users') row.password_hash = demoHash;
    if (t === 'settings' && row.key === 'ics_token') continue;
    const cols = Object.keys(row);
    out.push(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map((c) => lit(row[c])).join(',')});`);
  }
}
const sqlFile = path.join(tmp, 'seed.sql');
fs.writeFileSync(sqlFile, out.join('\n'));
console.log(`Writing ${out.length} statements to D1 (${where})...`);
wrangler('d1', 'migrations', 'apply', 'DB', where);
wrangler('d1', 'execute', 'DB', where, '--file', sqlFile);

console.log('Uploading sample videos to R2...');
for (const v of db.prepare('SELECT storage_key, thumbnail_key, mime_type FROM videos WHERE storage_key IS NOT NULL').all()) {
  for (const [key, type] of [[v.storage_key, v.mime_type], [v.thumbnail_key, 'image/jpeg']]) {
    if (!key) continue;
    const file = path.join(tmp, 'uploads', key);
    if (fs.existsSync(file)) wrangler('r2', 'object', 'put', `cradle-monster-videos/${key}`, '--file', file, '--content-type', type, where);
  }
}
db.close();
console.log(`Done. Demo sign-ins: coach@ / wrestler@ / parent@demo.cradlemonster.app (password ${process.env.DEMO_PASSWORD ? 'from DEMO_PASSWORD' : 'Hawks2026'})`);
