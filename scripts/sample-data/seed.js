/**
 * Sample data so the app can be tried before real team info is entered. All people are fictional.
 *   npm run seed            -> wipes the database and loads sample data
 * Demo sign-ins (password for all: Hawks2026):
 *   coach@demo.cradlemonster.app, wrestler@demo.cradlemonster.app, parent@demo.cradlemonster.app
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve the data dir without opening the database, so --reset can delete it first.
const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

if (process.argv.includes('--reset')) {
  for (const f of ['cradle-monster.db', 'cradle-monster.db-wal', 'cradle-monster.db-shm']) fs.rmSync(path.join(DATA_DIR, f), { force: true });
  fs.rmSync(path.join(DATA_DIR, 'uploads'), { recursive: true, force: true });
}

const { db } = await import('./db.js');
const { hashPassword } = await import('./auth.js');
const { currentSeason } = await import('./stats.js');
const { storage } = await import('./storage.js');
const { ffmpegAvailable, makeThumbnail, probeDuration } = await import('./media.js');
const { execFileSync } = await import('node:child_process');
const os = await import('node:os');

const PW = hashPassword('Hawks2026');
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (a) => a[Math.floor(rand() * a.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const p2 = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

const today = new Date();
const season = currentSeason(today);
const seasonStartYear = Number(season.slice(0, 4));
const lastSeason = `${seasonStartYear - 1}-${p2(seasonStartYear % 100)}`;

const FIRST = ['Mason', 'Eli', 'Carter', 'Owen', 'Logan', 'Ty', 'Gavin', 'Brody', 'Cole', 'Luke', 'Wyatt', 'Jace', 'Nolan', 'Reid', 'Caleb', 'Sam', 'Drew', 'Isaac', 'Grant', 'Mia', 'Ava', 'Kaylee', 'Bennett', 'Hudson'];
const LAST = ['Halvorsen', 'Brecker', 'Duval', 'Kowalski', 'Marsh', 'Ostrander', 'Pruitt', 'Lindqvist', 'Ramos', 'Sutter', 'Tate', 'Vogel', 'Whitlock', 'Yates', 'Ziegler', 'Abbott', 'Fenwick', 'Garza', 'Hollis', 'Iverson', 'Jessup', 'Kerr', 'Lund', 'Mercer'];
const WEIGHTS = [106, 113, 120, 126, 132, 138, 144, 150, 157, 165, 175, 190, 215, 285];
const SCHOOLS = ['Cedar Ridge', 'Port Wexford', 'North Linden', 'St. Albion', 'Kettle Falls', 'Mill Creek', 'Union Grove Central', 'Brookhaven', 'East Harlow', 'Pine Bluff'];
const EVENTS_COMP = ['Cedar Ridge Dual', 'Hawk Invitational', 'Conference Duals', 'Kettle Falls Classic', 'Holiday Tournament', 'Port Wexford Quad', 'Senior Night Dual'];

db.transaction(() => {
  // ---- Coaches ----
  const coach = db.prepare("INSERT INTO users (email, password_hash, name, role, phone) VALUES (?, ?, ?, 'coach', ?)").run('coach@demo.cradlemonster.app', PW, 'Coach Dan Reiter', '555-0100').lastInsertRowid;
  const asst = db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'coach')").run('assistant@demo.cradlemonster.app', PW, 'Coach Lena Ortiz').lastInsertRowid;

  // ---- Wrestlers ----
  const wIns = db.prepare('INSERT INTO wrestlers (first_name, last_name, weight_class, grade, level, bio) VALUES (?, ?, ?, ?, ?, ?)');
  const wrestlers = [];
  for (let i = 0; i < 24; i++) {
    const wc = WEIGHTS[i % WEIGHTS.length];
    const level = i < 14 ? 'Varsity' : 'JV';
    const grade = int(9, 12);
    const id = wIns.run(FIRST[i], LAST[i], wc, grade, level, i === 0 ? 'Two-time conference qualifier. Loves the high crotch and a tight wrist ride.' : null).lastInsertRowid;
    wrestlers.push({ id, wc, level, first: FIRST[i], last: LAST[i], skill: level === 'Varsity' ? 0.55 + rand() * 0.35 : 0.3 + rand() * 0.35 });
  }

  // ---- Wrestler + parent accounts (demo) ----
  const star = wrestlers[0];
  const wUser = db.prepare("INSERT INTO users (email, password_hash, name, role, wrestler_id) VALUES (?, ?, ?, 'wrestler', ?)");
  wUser.run('wrestler@demo.cradlemonster.app', PW, `${star.first} ${star.last}`, star.id);
  for (const w of wrestlers.slice(1, 10)) wUser.run(`${w.first.toLowerCase()}.${w.last.toLowerCase()}@demo.cradlemonster.app`, PW, `${w.first} ${w.last}`, w.id);
  const pUser = db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'parent')");
  const link = db.prepare('INSERT INTO parent_links VALUES (?, ?)');
  const parent = pUser.run('parent@demo.cradlemonster.app', PW, `Karen ${star.last}`).lastInsertRowid;
  link.run(parent, star.id);
  link.run(parent, wrestlers[15].id); // a sibling on JV
  for (const w of wrestlers.slice(1, 8)) link.run(pUser.run(`parent.${w.last.toLowerCase()}@demo.cradlemonster.app`, PW, `${pick(['Jen', 'Mike', 'Tara', 'Rob', 'Amy', 'Chris'])} ${w.last}`).lastInsertRowid, w.id);

  // ---- Matches (last season + this season so far) ----
  const mIns = db.prepare(`INSERT INTO matches (wrestler_id, match_date, season, event_name, opponent_name, opponent_school, weight_class, result, method,
    score_for, score_against, fall_time, takedowns, takedowns_against, escapes, reversals, near_falls) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  function playMatch(w, date, s, event) {
    const win = rand() < w.skill;
    const r = rand();
    let method = win ? (r < 0.3 ? 'FALL' : r < 0.42 ? 'TF' : r < 0.6 ? 'MD' : 'DEC') : (r < 0.25 ? 'FALL' : r < 0.35 ? 'MD' : 'DEC');
    const td = win ? int(1, 5) : int(0, 2);
    const tda = win ? int(0, 2) : int(1, 4);
    const esc = int(0, 2), rev = int(0, 1), nf = method === 'FALL' && win ? int(0, 1) : int(0, 1);
    let sf = td * 3 + esc + rev * 2 + nf * 3;
    let sa = tda * 3 + int(0, 2);
    if (win && sf <= sa) sf = sa + int(1, 4);
    if (!win && sa <= sf) sa = sf + int(1, 4);
    if (method === 'MD' && Math.abs(sf - sa) < 8) (win ? (sf = sa + 9) : (sa = sf + 9));
    if (method === 'TF') { sf = 15 + int(0, 3); sa = int(0, 4); }
    if (method === 'DEC') { if (win) sf = sa + int(1, 6); else sa = sf + int(1, 6); }
    mIns.run(w.id, day(date), s, event, `${pick(FIRST)} ${pick(LAST)}`, pick(SCHOOLS), w.wc, win ? 'W' : 'L', method, sf, sa,
      method === 'FALL' ? `${int(0, 5)}:${p2(int(0, 59))}` : null, td, tda, esc, rev, nf);
  }
  const compDates = (start, n, stepDays) => Array.from({ length: n }, (_, i) => addDays(start, i * stepDays));
  const lastStart = new Date(seasonStartYear - 1, 10, 22);
  for (const d of compDates(lastStart, 14, 7)) for (const w of wrestlers) if (rand() < 0.85) playMatch(w, d, lastSeason, pick(EVENTS_COMP));
  const thisStart = new Date(seasonStartYear, 10, 21);
  for (const d of compDates(thisStart, 6, 4).filter((d) => d < today)) {
    const ev = pick(EVENTS_COMP);
    for (const w of wrestlers) for (let k = 0; k < (ev.includes('Invitational') || ev.includes('Tournament') ? 3 : 1); k++) if (rand() < 0.9) playMatch(w, d, season, ev);
  }

  // ---- Calendar ----
  const eIns = db.prepare('INSERT INTO events (title, type, starts_at, ends_at, all_day, location, description, audience, created_by) VALUES (?,?,?,?,?,?,?,?,?)');
  const startOfWeek = addDays(today, -today.getDay() - 14);
  for (let i = 0; i < 70; i++) {
    const d = addDays(startOfWeek, i);
    if (d.getDay() >= 1 && d.getDay() <= 5) eIns.run('Practice', 'practice', `${day(d)} 15:30`, `${day(d)} 17:30`, 0, 'Grafton HS Wrestling Room', d.getDay() === 5 ? 'Live wrestling + conditioning' : 'Technique, drilling, live goes', 'all', coach);
  }
  const future = [
    [3, 'Dual vs Cedar Ridge', 'match', '18:00', '20:30', 'Grafton HS Main Gym', 'Weigh-ins 5:00 PM. Varsity and JV.'],
    [8, 'Hawk Invitational', 'tournament', '08:00', '18:00', 'Grafton HS', 'Home tournament, 16 teams. Volunteers needed at the concession stand.'],
    [12, 'Parent & Wrestler Meeting', 'meeting', '18:30', '19:30', 'Library', 'Season expectations, travel, and weight management plan.'],
    [15, 'Kettle Falls Classic', 'tournament', '07:30', '17:00', 'Kettle Falls HS', 'Bus leaves 6:15 AM.'],
    [19, 'Mat-a-thon Fundraiser', 'fundraiser', '09:00', '13:00', 'Grafton HS Wrestling Room', 'Pledge drive. Collect pledges by the 18th.'],
    [24, 'Conference Duals', 'match', '10:00', '16:00', 'Port Wexford HS', null],
    [30, 'Senior Night Dual vs North Linden', 'special', '18:00', '21:00', 'Grafton HS Main Gym', 'Seniors and families recognized before the dual.'],
  ];
  for (const [n, title, type, s, e, loc, desc] of future) { const d = addDays(today, n); eIns.run(title, type, `${day(d)} ${s}`, `${day(d)} ${e}`, 0, loc, desc, 'all', coach); }
  eIns.run('Physical & eligibility forms due', 'deadline', `${day(addDays(today, 5))} 00:00`, null, 1, null, 'Turn in to the athletic office. No forms, no mat time.', 'all', coach);
  eIns.run('Coaches seeding meeting', 'meeting', `${day(addDays(today, 6))} 19:00`, `${day(addDays(today, 6))} 20:00`, 0, 'Coaches office', null, 'coaches', coach);
  eIns.run('Dual vs Mill Creek', 'match', `${day(addDays(today, -4))} 18:00`, `${day(addDays(today, -4))} 20:30`, 0, 'Mill Creek HS', null, 'all', coach);

  // ---- Announcements ----
  const aIns = db.prepare("INSERT INTO announcements (title, body, priority, audience, pinned, author_id, created_at) VALUES (?,?,?,?,?,?, datetime('now', ?))");
  aIns.run('Welcome to Cradle Monster', 'This is our new home for schedules, announcements, match video and stats. Bookmark it on your phone. Questions? Message a coach from the Messages tab.', 'normal', 'all', 1, coach, '-20 days');
  aIns.run('Hawk Invitational volunteers needed', 'We need 12 parent volunteers for the concession stand and score tables. Sign up with Coach Ortiz by Friday.', 'important', 'parents', 0, asst, '-2 days');
  aIns.run('Skin checks Thursday', 'Trainer will do skin checks before practice Thursday. Anyone with a skin condition must have a doctor’s form before competing.', 'important', 'wrestlers', 0, coach, '-1 days');
  aIns.run('Weather: practice moved to 4:00', 'Buses are delayed by the storm. Practice today starts at 4:00 PM instead of 3:30.', 'urgent', 'all', 0, coach, '-3 hours');
  aIns.run('Film study Monday', 'Upload your Cedar Ridge match video before Monday. We will review takedown defense as a team.', 'normal', 'wrestlers', 0, coach, '-6 days');

  // ---- Coach notes, skills, goals, weigh-ins ----
  const SK = ['Stance & motion', 'Shots / takedowns', 'Defense / sprawl', 'Top / rides', 'Bottom / escapes', 'Pinning combos', 'Conditioning', 'Mat awareness'];
  const sIns = db.prepare("INSERT INTO skill_ratings (wrestler_id, skill, rating, rated_by, rated_at) VALUES (?,?,?,?, datetime('now', ?))");
  for (const w of wrestlers) {
    for (const s of SK) {
      const base = Math.max(1, Math.min(4, Math.round(w.skill * 5) - 1 + int(-1, 0)));
      sIns.run(w.id, s, base, coach, '-60 days');
      sIns.run(w.id, s, Math.min(5, base + int(0, 1)), coach, '-25 days');
      sIns.run(w.id, s, Math.min(5, base + int(0, 2)), coach, '-2 days');
    }
  }
  const nIns = db.prepare("INSERT INTO coach_notes (wrestler_id, author_id, body, visibility, created_at) VALUES (?,?,?,?, datetime('now', ?))");
  nIns.run(star.id, coach, 'Great hand fighting this week. Keep elbows in on the bottom so he can’t get the half.', 'wrestler', '-3 days');
  nIns.run(star.id, coach, 'Watch his weight trend before the Invitational. Talked to family about meals.', 'coaches', '-5 days');
  nIns.run(star.id, asst, 'Leading the warm-ups like a captain. Proud of him.', 'family', '-9 days');
  const gIns = db.prepare('INSERT INTO goals (wrestler_id, title, target_date, done, created_by) VALUES (?,?,?,?,?)');
  gIns.run(star.id, 'Finish 3 shots per period', day(addDays(today, 20)), 0, coach);
  gIns.run(star.id, 'Escape from bottom in under 30 seconds', day(addDays(today, 40)), 0, coach);
  gIns.run(star.id, 'Place top 3 at Hawk Invitational', day(addDays(today, 8)), 0, coach);
  gIns.run(star.id, 'Make weight every week without cutting', null, 1, coach);
  const wiIns = db.prepare('INSERT INTO weigh_ins (wrestler_id, weighed_on, weight) VALUES (?,?,?)');
  for (let i = 6; i >= 0; i--) wiIns.run(star.id, day(addDays(today, -i * 4)), star.wc + 3.4 - (6 - i) * 0.5);

  // ---- Messages ----
  const cIns = db.prepare('INSERT INTO conversations (title, is_group, created_by) VALUES (?,?,?)');
  const cmIns = db.prepare("INSERT INTO conversation_members (conversation_id, user_id, last_read_at) VALUES (?,?, datetime('now','-1 days'))");
  const msgIns = db.prepare("INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (?,?,?, datetime('now', ?))");
  const wrestlerUser = db.prepare("SELECT id FROM users WHERE email = 'wrestler@demo.cradlemonster.app'").get().id;
  const c1 = cIns.run(null, 0, wrestlerUser).lastInsertRowid;
  cmIns.run(c1, coach); cmIns.run(c1, wrestlerUser);
  msgIns.run(c1, wrestlerUser, 'Coach, I uploaded my Mill Creek match. Can you look at the second period scramble?', '-2 days');
  msgIns.run(c1, coach, 'Watched it. Left you notes at 1:12 and 1:40. Your head position is the issue. We’ll drill it Monday.', '-1 days');
  msgIns.run(c1, wrestlerUser, 'Thanks coach!', '-30 minutes');
  const c2 = cIns.run('Lightweights 106–126', 1, coach).lastInsertRowid;
  cmIns.run(c2, coach); cmIns.run(c2, asst);
  for (const u of db.prepare("SELECT u.id FROM users u JOIN wrestlers w ON w.id = u.wrestler_id WHERE w.weight_class <= 126").all()) cmIns.run(c2, u.id);
  msgIns.run(c2, asst, 'Lightweights: extra stance & motion session Wednesday 7 AM. Optional but recommended.', '-5 hours');
  const c3 = cIns.run(null, 0, parent).lastInsertRowid;
  cmIns.run(c3, coach); cmIns.run(c3, parent);
  msgIns.run(c3, parent, 'Hi Coach, will the bus be back by 6 on Saturday?', '-1 days');
  msgIns.run(c3, coach, 'Should be back around 5:30. I’ll post an update from the road.', '-20 hours');

  // ---- Activity ----
  const actIns = db.prepare("INSERT INTO activity (user_id, verb, subject, link, created_at) VALUES (?,?,?,?, datetime('now', ?))");
  actIns.run(coach, 'posted announcement', 'Weather: practice moved to 4:00', '/announcements', '-3 hours');
  actIns.run(asst, 'posted announcement', 'Hawk Invitational volunteers needed', '/announcements', '-2 days');
  actIns.run(coach, 'scheduled', 'Hawk Invitational', '/calendar', '-4 days');
})();

// ---- Sample videos (generated test pattern clips, so playback, notes and the library can be tried) ----
if (await ffmpegAvailable()) {
  const store = await storage();
  const coach = db.prepare("SELECT id FROM users WHERE email = 'coach@demo.cradlemonster.app'").get().id;
  const wrestlerUser = db.prepare("SELECT id, wrestler_id FROM users WHERE email = 'wrestler@demo.cradlemonster.app'").get();
  const others = db.prepare('SELECT id, first_name, last_name FROM wrestlers ORDER BY id LIMIT 6').all();
  const samples = [
    { title: `${others[0].first_name} ${others[0].last_name} vs Mill Creek`, w: others[0].id, opp: 'Ryan Kerr (Mill Creek)', comp: 'Mill Creek Dual', days: -4, by: wrestlerUser.id, color: 'orange' },
    { title: `${others[1].first_name} ${others[1].last_name} vs Cedar Ridge`, w: others[1].id, opp: 'Tom Hale (Cedar Ridge)', comp: 'Cedar Ridge Dual', days: -9, by: coach, color: 'blue' },
    { title: 'Team film: takedown defense breakdown', w: null, opp: null, comp: 'Practice', days: -6, by: coach, color: 'green' },
    { title: `${others[3].first_name} ${others[3].last_name} – Holiday Tournament semis`, w: others[3].id, opp: 'Luis Garza (Pine Bluff)', comp: 'Holiday Tournament', days: -15, by: coach, color: 'red' },
  ];
  const vIns = db.prepare(`INSERT INTO videos (title, description, wrestler_id, opponent, competition, match_date, season, visibility, storage_key, mime_type, size_bytes, duration_seconds, thumbnail_key, uploaded_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now', ?))`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-seed-'));
  for (const [i, s] of samples.entries()) {
    const file = path.join(tmp, `sample${i}.mp4`);
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=24:duration=45`, '-f', 'lavfi', '-i', 'sine=frequency=220:duration=45',
      '-vf', `drawbox=x=0:y=0:w=iw:h=40:color=${s.color}@0.8:t=fill`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file], { stdio: 'ignore' });
    const key = `videos/sample/sample-${i}.mp4`;
    const thumbKey = `videos/sample/sample-${i}.jpg`;
    await makeThumbnail(file, `${file}.jpg`, 2);
    await store.put(thumbKey, `${file}.jpg`, 'image/jpeg');
    const size = fs.statSync(file).size;
    const dur = await probeDuration(file);
    await store.put(key, file, 'video/mp4');
    const d = addDays(today, s.days);
    const vid = vIns.run(s.title, 'Sample clip (test pattern) so you can try playback and timestamped notes.', s.w, s.opp, s.comp, day(d), season, 'team', key, 'video/mp4', size, dur, thumbKey, s.by, `${s.days} days`).lastInsertRowid;
    if (i === 0) {
      const n = db.prepare('INSERT INTO video_notes (video_id, author_id, t_seconds, tag, body) VALUES (?,?,?,?,?)');
      n.run(vid, coach, 8, 'strength', 'Great level change on the single. Finish was clean.');
      n.run(vid, coach, 19, 'mistake', 'Head drops here and he gets the front headlock. Keep your head up and hips under you.');
      n.run(vid, coach, 27, 'opportunity', 'He’s flat on the mat. You could have run the half nelson for back points.');
      n.run(vid, wrestlerUser.id, 33, 'note', 'I felt gassed here. Need more conditioning.');
      db.prepare('INSERT INTO video_favorites VALUES (?,?)').run(wrestlerUser.id, vid);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

const counts = Object.fromEntries(['users', 'wrestlers', 'matches', 'events', 'announcements', 'videos'].map((t) => [t, db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
console.log('Seeded sample data:', counts);
console.log('Demo password for every account: Hawks2026  (coach@ / wrestler@ / parent@demo.cradlemonster.app)');
