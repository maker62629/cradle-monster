/**
 * Cradle Monster on Cloudflare Workers.
 *  - /api/*  -> this Worker (Hono), with D1 (database) and R2 (video) bindings
 *  - else    -> the built React app from Workers static assets (single-page-app fallback)
 *  - cron    -> event reminders every 15 minutes
 */
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { loadUser } from './lib/auth.js';
import { localNow } from './lib/db.js';
import { sendReminders } from './lib/notify.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import wrestlerRoutes from './routes/wrestlers.js';
import eventRoutes, { icsFeed } from './routes/events.js';
import announcementRoutes from './routes/announcements.js';
import messageRoutes from './routes/messages.js';
import videoRoutes from './routes/videos.js';
import miscRoutes from './routes/dashboard.js';

const app = new Hono();

app.use('*', secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
    mediaSrc: ["'self'", 'blob:', 'https:'],
    styleSrc: ["'self'", "'unsafe-inline'"],
    connectSrc: ["'self'"],
    frameSrc: ['https://www.youtube.com', 'https://player.vimeo.com', 'https://www.youtube-nocookie.com'],
  },
  crossOriginEmbedderPolicy: false,
}));

// CSRF defence for cookie auth: state-changing API calls must come from our own pages.
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('X-Requested-With') !== 'cradle-monster') {
    return c.json({ error: 'Bad request origin.' }, 403);
  }
  await next();
});

app.get('/api/health', (c) => c.json({ ok: true, runtime: 'cloudflare-workers' }));
app.get('/api/calendar/:file', icsFeed);
app.use('/api/*', loadUser);
app.route('/api/auth', authRoutes);
app.route('/api/users', userRoutes);
app.route('/api/wrestlers', wrestlerRoutes);
app.route('/api/events', eventRoutes);
app.route('/api/announcements', announcementRoutes);
app.route('/api/messages', messageRoutes);
app.route('/api/videos', videoRoutes);
app.route('/api', miscRoutes);
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));
// Anything else is the React app (assets are served before the Worker runs; this is a fallback).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.expose ? err.message : 'Something went wrong.' }, err.status || 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sendReminders(env, localNow));
  },
};
