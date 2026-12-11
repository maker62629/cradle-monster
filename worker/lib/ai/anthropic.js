/**
 * Claude vision provider (runs inside the Worker; the SDK uses fetch).
 *
 * Claude analyzes still images, not video, so the coach's browser samples evenly spaced frames and posts
 * them with their timestamps. Good for positions, setups and clear scoring sequences; it can miss fast
 * exchanges between frames. The prompt tells the model to say "unclear" instead of guessing, and the UI
 * shows every AI result as a draft for the coach to confirm.
 *
 * Requires: ANTHROPIC_API_KEY secret (wrangler secret put ANTHROPIC_API_KEY).
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { AnalysisSchema } from './schema.js';

const SYSTEM = `You are an experienced high school folkstyle wrestling coach reviewing match footage for one of your own wrestlers.
You receive still frames sampled from a match video, each labeled with its timestamp in seconds.
Folkstyle scoring: takedown 3, escape 1, reversal 2, near fall 2-4, penalty points; a pin (fall) ends the match.
Rules:
- Only report what the frames actually show. Fast exchanges can happen between frames; if a score is likely but not visible, use type "opportunity" or confidence "low", and say why.
- If you cannot tell which wrestler is ours, set who to "unclear" rather than guessing.
- Write for a teenage athlete: specific, encouraging, and direct. Recommendations should name a concrete drill.
- Never invent a final score or result.`;

export const anthropicConfigured = (env) => Boolean(env.ANTHROPIC_API_KEY);

export async function analyzeWithClaude(env, { frames, video, hint }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const model = env.AI_MODEL || 'claude-opus-5-5';

  const content = [];
  for (const f of frames) {
    content.push({ type: 'text', text: `Frame at t=${f.t}s` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.data } });
  }
  content.push({
    type: 'text',
    text: [
      `Match: ${video.title}`,
      video.wrestler_name ? `Our wrestler: ${video.wrestler_name}` : null,
      hint ? `How to identify our wrestler: ${hint}` : 'Our wrestler was not described; mark "unclear" where needed.',
      video.opponent ? `Opponent: ${video.opponent}` : null,
      video.duration_seconds ? `Video length: ${Math.round(video.duration_seconds)}s` : null,
      'Break this match down: key moments with timestamps, strengths, weaknesses, and 3-5 coaching recommendations with drills.',
    ].filter(Boolean).join('\n'),
  });

  const response = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: betaZodOutputFormat(AnalysisSchema) },
    system: SYSTEM,
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') {
    throw new Error(`The AI declined to analyze this video${response.stop_details?.explanation ? `: ${response.stop_details.explanation}` : '.'}`);
  }
  if (response.stop_reason === 'max_tokens') throw new Error('The AI response was cut off. Try fewer frames.');
  if (!response.parsed_output) throw new Error('The AI response could not be parsed.');
  return { model: response.model, result: response.parsed_output, usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
}
