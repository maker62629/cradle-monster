/**
 * ParentSquare bridge.
 *
 * Verified Dec 2026: ParentSquare does not publish a public developer API. Its integrations page lists
 * SIS/SSO partners and a partner network you join by contacting them. There is no supported way for a
 * third-party app to post into ParentSquare automatically today.
 *
 * Modes (PARENTSQUARE_MODE):
 *  - off:      nothing is sent anywhere.
 *  - forward:  announcements flagged "Send to ParentSquare" are emailed to a staff member
 *              (PARENTSQUARE_FORWARD_EMAIL) who posts them in ParentSquare. Works today; needs a person.
 *  - api:      placeholder for a future partner API. Needs credentials and written permission from
 *              ParentSquare and the district; not implemented because no documented API exists.
 *
 * Families can also subscribe to the team calendar's iCalendar (.ics) feed.
 */
import { sendEmail } from './notify.js';

export function parentSquareStatus(env) {
  const mode = env.PARENTSQUARE_MODE || 'off';
  return {
    mode,
    publicApi: false,
    configured: mode === 'forward' ? Boolean(env.PARENTSQUARE_FORWARD_EMAIL) : false,
    forwardTo: mode === 'forward' ? env.PARENTSQUARE_FORWARD_EMAIL || null : null,
    notes:
      'ParentSquare has no public API (checked Dec 2026). "forward" mode emails announcements to a staff member who posts them. ' +
      'Automatic posting needs a partner agreement with ParentSquare plus district approval.',
  };
}

export async function pushAnnouncement(env, a) {
  const s = parentSquareStatus(env);
  if (s.mode === 'forward' && s.configured) {
    await sendEmail(env, [s.forwardTo], `[Post to ParentSquare] ${a.title}`, `Please post this Grafton Wrestling announcement in ParentSquare:\n\n${a.title}\n\n${a.body}`, null);
    return 'forwarded';
  }
  if (s.mode === 'api') return 'api-not-available';
  return 'not-configured';
}
