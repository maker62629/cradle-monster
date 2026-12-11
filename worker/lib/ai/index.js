/**
 * AI analysis orchestrator. Providers are pluggable: add a module exporting configured(env) and
 * analyze(env, input), then register it below. If nothing is configured the feature reports
 * "not configured" and never fabricates results.
 *
 * On Workers the analysis runs inside the request (awaiting the API does not use CPU time), and the
 * browser waits for it. Typical run: 30-90 seconds.
 */
import { get, logActivity, run, stmt, batch } from '../db.js';
import { notify } from '../notify.js';
import { analyzeWithClaude, anthropicConfigured } from './anthropic.js';

const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic) vision', configured: anthropicConfigured, analyze: analyzeWithClaude },
};

export function aiStatus(env) {
  const active = Object.entries(PROVIDERS).find(([, p]) => p.configured(env));
  return {
    enabled: Boolean(active),
    provider: active?.[0] || null,
    providerLabel: active?.[1].label || null,
    model: active ? env.AI_MODEL || 'claude-opus-5-5' : null,
    frames: Math.max(6, Math.min(40, Number(env.AI_FRAMES || 24))),
    requirements: [{ item: 'Anthropic API key (ANTHROPIC_API_KEY secret) on the server', met: anthropicConfigured(env) }],
  };
}

const fail = (status, message) => Object.assign(new Error(message), { status });

export async function runAnalysis(env, videoId, userId, { hint, frames, duration }) {
  const status = aiStatus(env);
  if (!status.enabled) throw fail(409, 'AI analysis is not configured. An admin needs to add an Anthropic API key on the server.');
  if (!Array.isArray(frames) || frames.length < 3 || frames.length > 60) throw fail(400, 'Expected 3-60 frames captured from the video.');
  const clean = frames.map((f) => ({ t: Number(f.t), data: String(f.data) }))
    .filter((f) => Number.isFinite(f.t) && /^[A-Za-z0-9+/=]+$/.test(f.data) && f.data.length < 1_500_000);
  if (clean.length !== frames.length) throw fail(400, 'Some frames were not valid JPEG data.');

  const { id } = await run(env.DB, "INSERT INTO analyses (video_id, provider, model, status, requested_by) VALUES (?, ?, ?, 'running', ?)", videoId, status.provider, status.model, userId);
  const video = await get(env.DB, `SELECT v.*, w.first_name || ' ' || w.last_name AS wrestler_name FROM videos v LEFT JOIN wrestlers w ON w.id = v.wrestler_id WHERE v.id = ?`, videoId);
  try {
    const out = await PROVIDERS[status.provider].analyze(env, { frames: clean, video: { ...video, duration_seconds: Number(duration) || video.duration_seconds }, hint });
    await batch(env.DB, [
      stmt(env.DB, `UPDATE analyses SET status='complete', model=?, result_json=?, frames_used=?, input_tokens=?, output_tokens=?, completed_at=datetime('now') WHERE id=?`,
        out.model, JSON.stringify(out.result), clean.length, out.usage.input, out.usage.output, id),
      // AI-found moments go onto the video timeline as notes the coach can keep or delete.
      ...out.result.events.map((e) => stmt(env.DB, "INSERT INTO video_notes (video_id, author_id, t_seconds, tag, body, source) VALUES (?, NULL, ?, ?, ?, 'ai')",
        videoId, e.t_seconds, e.type, `[${e.confidence} confidence · ${e.who}] ${e.description}`)),
    ]);
    await logActivity(env.DB, userId, 'completed AI analysis of', video.title, `/videos/${videoId}`);
    await notify(env, [userId], 'analysis', `AI breakdown ready: ${video.title}`, `/videos/${videoId}`);
  } catch (e) {
    await run(env.DB, "UPDATE analyses SET status='failed', error=?, completed_at=datetime('now') WHERE id=?", String(e.message || e), id);
  }
  return id;
}
