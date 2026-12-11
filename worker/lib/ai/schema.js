import { z } from 'zod';

/** Shape every analysis provider must return. Keeping this fixed lets new providers plug in without UI changes. */
export const EVENT_TYPES = ['takedown', 'escape', 'reversal', 'near_fall', 'pin', 'mistake', 'opportunity', 'strength', 'other'];

export const AnalysisSchema = z.object({
  summary: z.string().describe('2-4 sentence plain-language overview of the match for a high school wrestler.'),
  visibility_note: z
    .string()
    .describe('What limited the analysis: camera angle, occlusion, gaps between sampled frames, uncertainty identifying our wrestler.'),
  events: z
    .array(
      z.object({
        t_seconds: z.number().describe('Timestamp in seconds, taken from the frame label nearest the moment.'),
        type: z.enum(EVENT_TYPES),
        who: z.enum(['ours', 'opponent', 'unclear']),
        description: z.string(),
        confidence: z.enum(['low', 'medium', 'high']),
      }),
    )
    .describe('Key moments. Only include moments visibly supported by the frames.'),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  recommendations: z.array(z.object({ title: z.string(), detail: z.string(), drill: z.string() })),
});
