/** Temporary SQLite database used only to build the sample data (see scripts/seed-d1.mjs). */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(here, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'cradle-monster.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Same schema the Worker uses (single source of truth: migrations/).
db.exec(fs.readFileSync(path.join(here, '..', '..', 'migrations', '0001_init.sql'), 'utf8'));

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function logActivity(userId, verb, subject, link = null) {
  db.prepare('INSERT INTO activity (user_id, verb, subject, link) VALUES (?, ?, ?, ?)').run(userId, verb, subject, link);
}

export const tx = (fn) => db.transaction(fn);
