# Cradle Monster

The team platform for **Grafton Wrestling**: roster and wrestler profiles, match stats, team calendar, announcements, messaging, a match-film library with timestamped coaching notes, mat-side tools, and an optional AI match breakdown.

It runs entirely on **Cloudflare**: one Worker serves the website and the API, **D1** holds the data, and **R2** holds the video.

## What's in it

| Area | What it does |
|---|---|
| Accounts and roles | Coach (admin), Wrestler and Parent. Coaches create accounts and hand out a one-time temporary password. Parents are linked to their own children. |
| Dashboard | Coaches see the team record, top performers, lineup by weight, upcoming events, recent film and team activity. Wrestlers and parents see their own wrestler's record, recent matches and goals. |
| Wrestler profiles | Season and career stats, match history, skill ratings over time, goals, weigh-ins, film, and coach notes with three visibility levels (coaches only / wrestler / family). |
| Calendar | Month, week and day views, repeating practices, attendance, reminders 24 hours before matches and events, and a private iCalendar feed families can add to their phone. |
| Announcements | Audiences (everyone / wrestlers / parents / coaches), urgent priority, pinning, read counts, email, and an optional ParentSquare hand-off. |
| Messages | Direct and group conversations. Safeguarding rule: wrestlers and parents can only message coaches, and any conversation with a wrestler must include a coach. |
| Video library | Uploads of any size (sent in 50 MB pieces), YouTube/Hudl links, search and filters, favorites, sharing, frame-by-frame player, slow motion, and timestamped notes and tags on the timeline. |
| AI breakdown | Optional. The coach's browser pulls about 24 still frames from the match and sends them to Claude, which returns key moments with timestamps, strengths, weaknesses and drills. Results are drafts for a coach to review. **It is switched off and says so until an Anthropic API key is added.** |
| Mat-side tools | Live scorer that saves straight to a wrestler's record, practice timer with presets, printable depth chart. |

## Why this stack

- **Cloudflare Workers + D1 + R2**: one bill, almost no server to manage, and R2 does not charge for video downloads (egress), which is usually the biggest cost for a video app. The free and $5 plans cover a high school team.
- **Hono** (the Worker's web framework): small and fast, and made for Workers.
- **React + Vite**: a standard, well-known frontend. No CSS framework; the theme is in `web/src/styles.css`.
- **Video work happens in the browser** (thumbnails, length, AI frames), so the server never has to process video.

## Folder layout

```
worker/            Cloudflare Worker (API)
  index.js         routes, security headers, cron reminders
  routes/          auth, users, wrestlers, events, announcements, messages, videos, dashboard
  lib/             db helpers, auth (PBKDF2 + JWT), stats, notifications/email, R2 storage, ParentSquare, ai/
migrations/        D1 database schema
web/               React app (pages, components, styles, logos in web/public)
scripts/           sample-data seeding for D1 + R2
test/              unit tests (npm test)
wrangler.jsonc     Cloudflare configuration
```

## Run it on your computer

Needs Node 22.5 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars        # then put a long random value in JWT_SECRET (openssl rand -hex 32)
npm run build                          # build the website once
npm run seed                           # load the fictional sample team into a local D1 + R2
npm run dev                            # Worker on :8787, live-reloading site on http://localhost:5173
```

Sample sign-ins (password `Hawks2026` for all): `coach@demo.cradlemonster.app`, `wrestler@demo.cradlemonster.app`, `parent@demo.cradlemonster.app`. All people in the sample data are made up.

`npm test` runs the unit tests.

## Put it on Cloudflare

1. Create a free Cloudflare account and sign in: `npx wrangler login`
2. Create the database and copy the printed `database_id` into `wrangler.jsonc`:
   `npx wrangler d1 create cradle-monster`
3. Create the video bucket (R2 must be enabled once in the dashboard):
   `npx wrangler r2 bucket create cradle-monster-videos`
4. Set the session secret: `npx wrangler secret put JWT_SECRET` (paste a long random value)
5. Create the tables: `npm run db:migrate:remote`
6. Deploy: `npm run deploy`
7. Set `APP_URL` in `wrangler.jsonc` to the address Cloudflare gives you (or your own domain) and deploy again.
8. Create the first coach account. The quickest way is to load the sample data once (`npm run seed:remote`), sign in as the demo coach, add the real coaches under **Accounts**, then deactivate the demo accounts. Do not leave demo accounts active on a live site.

## Turning on the optional parts

| Feature | What you need | How |
|---|---|---|
| AI match breakdowns | An Anthropic API key (console.anthropic.com), billed per use | `npx wrangler secret put ANTHROPIC_API_KEY`. Model is set by `AI_MODEL` in `wrangler.jsonc` (default `claude-opus-5-5`); `AI_FRAMES` sets frames per breakdown. |
| Email (announcements, reminders) | A Resend account and a verified sending domain | `npx wrangler secret put RESEND_API_KEY`, set `EMAIL_FROM`. Without it, emails are only written to the Worker log and in-app notifications still work. |
| ParentSquare | See below | Set `PARENTSQUARE_MODE` and `PARENTSQUARE_FORWARD_EMAIL`. |
| Reminders | Nothing | Cron Trigger every 15 minutes, set in `wrangler.jsonc`. |

### ParentSquare (checked December 2026)

ParentSquare does **not** publish a public API. Its integrations are with student-information and sign-in systems through a partner program. So Cradle Monster cannot post into ParentSquare automatically. What it does instead:

- `PARENTSQUARE_MODE=forward`: announcements marked "Send to ParentSquare" are emailed to a school staff member (`PARENTSQUARE_FORWARD_EMAIL`) who posts them. Needs email turned on.
- Families can subscribe to the team calendar feed from the Calendar page.
- `api` mode is a placeholder. Real automatic posting would need a partner agreement with ParentSquare, district approval, and credentials ParentSquare issues.

## Permissions at a glance

| | Coach | Wrestler | Parent |
|---|---|---|---|
| Roster names, weights, records | ✓ | ✓ | ✓ |
| Full wrestler profile | all | own | own children |
| Coach notes | all | "wrestler" and "family" notes | "family" notes |
| Upload video | ✓ | own matches | ✗ |
| See team video | ✓ | ✓ | only their child's |
| Notes on video | add, coaches-only option | add | read |
| Calendar / announcements | create, edit | read | read |
| Messages | anyone | coaches | coaches |
| Accounts, integrations | ✓ | ✗ | ✗ |

## Security notes

- Passwords are hashed with PBKDF2-SHA256 (100,000 rounds). Sessions are signed cookies (httpOnly, Secure, SameSite=Lax), 14 days.
- Every state-changing API call must carry the `X-Requested-With: cradle-monster` header (blocks cross-site form posts).
- Sign-in is rate limited (20 tries per 15 minutes per address and email).
- Video files are only reachable through the API, which checks permissions on every request.
- Secrets live in Cloudflare secrets or `.dev.vars`, never in the repository.
