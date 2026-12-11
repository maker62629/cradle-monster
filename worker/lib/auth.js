/**
 * Auth on Workers using only Web Crypto:
 *  - Passwords: PBKDF2-SHA256, 100,000 iterations, 16-byte salt (stored as "pbkdf2$iter$salt$hash").
 *  - Sessions: HS256 JWT in an httpOnly, Secure, SameSite=Lax cookie (14 days).
 */
import { sign, verify } from 'hono/jwt';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { all, get } from './db.js';

const COOKIE = 'cm_session';
const ITER = 100000;
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(password, salt, ITER))}`;
}

export async function checkPassword(password, stored) {
  const [alg, iter, salt, hash] = String(stored).split('$');
  if (alg !== 'pbkdf2') return false;
  const got = new Uint8Array(await derive(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must include a letter and a number.';
  return null;
}

export function tempPassword() {
  const b = crypto.getRandomValues(new Uint8Array(4));
  return `Hawk-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}9`;
}

function secret(env) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET is missing or too short. Set it with: wrangler secret put JWT_SECRET');
  return env.JWT_SECRET;
}

export async function issueSession(c, user) {
  const token = await sign({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + 14 * 86400 }, secret(c.env), 'HS256');
  setCookie(c, COOKIE, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: 14 * 86400 });
}

export const clearSession = (c) => deleteCookie(c, COOKIE, { path: '/' });

/** Middleware: sets c.get('user') to the signed-in user or null. */
export async function loadUser(c, next) {
  c.set('user', null);
  const token = getCookie(c, COOKIE);
  if (token) {
    try {
      const payload = await verify(token, secret(c.env), 'HS256');
      const user = await get(c.env.DB, 'SELECT id, email, name, role, phone, wrestler_id, email_notifications, active, must_change_password FROM users WHERE id = ?', payload.sub);
      if (user?.active) {
        user.children = user.role === 'parent' ? (await all(c.env.DB, 'SELECT wrestler_id FROM parent_links WHERE parent_user_id = ?', user.id)).map((r) => r.wrestler_id) : [];
        c.set('user', user);
      }
    } catch {
      /* invalid or expired: signed out */
    }
  }
  await next();
}

export async function requireAuth(c, next) {
  if (!c.get('user')) return c.json({ error: 'Please sign in.' }, 401);
  await next();
}

export const requireRole = (...roles) => async (c, next) => {
  const u = c.get('user');
  if (!u) return c.json({ error: 'Please sign in.' }, 401);
  if (!roles.includes(u.role)) return c.json({ error: 'You do not have permission to do that.' }, 403);
  await next();
};

export const isCoach = (u) => u?.role === 'coach';

export function canViewWrestler(u, id) {
  if (u.role === 'coach') return true;
  if (u.role === 'wrestler') return u.wrestler_id === Number(id);
  return u.children.includes(Number(id));
}

export function audiencesFor(u) {
  if (u.role === 'coach') return ['all', 'wrestlers', 'parents', 'coaches'];
  if (u.role === 'wrestler') return ['all', 'wrestlers'];
  return ['all', 'parents'];
}

/** Simple fixed-window login rate limit stored in D1 settings-like table (per email + IP). */
export async function loginAllowed(db, key) {
  const now = Math.floor(Date.now() / 60000 / 15); // 15-minute window
  const k = `rl:${now}:${key}`;
  const row = await get(db, 'SELECT value FROM settings WHERE key = ?', k);
  const n = Number(row?.value || 0) + 1;
  await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(n)).run();
  return n <= 20;
}
