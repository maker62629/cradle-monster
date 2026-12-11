import { db } from './db.js';

export function currentSeason(d = new Date()) {
  // Wrestling season spans Nov-Mar: Nov 2026 - Mar 2027 is "2026-27".
  const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

const BONUS = new Set(['MD', 'TF', 'FALL', 'FOR', 'DQ', 'INJ']);
const TEAM_POINTS = { DEC: 3, MD: 4, TF: 5, FALL: 6, FOR: 6, DQ: 6, INJ: 6 };

export function summarize(matches) {
  const s = {
    matches: matches.length, wins: 0, losses: 0, pins: 0, techFalls: 0, majors: 0, decisions: 0, bonusRate: 0,
    pointsFor: 0, pointsAgainst: 0, takedowns: 0, takedownsAgainst: 0, escapes: 0, reversals: 0, nearFalls: 0,
    teamPoints: 0, winPct: 0, streak: '',
  };
  for (const m of matches) {
    if (m.result === 'W') {
      s.wins++;
      if (m.method === 'FALL') s.pins++;
      if (m.method === 'TF') s.techFalls++;
      if (m.method === 'MD') s.majors++;
      if (m.method === 'DEC') s.decisions++;
      s.teamPoints += TEAM_POINTS[m.method] || 0;
    } else s.losses++;
    s.pointsFor += m.score_for; s.pointsAgainst += m.score_against;
    s.takedowns += m.takedowns; s.takedownsAgainst += m.takedowns_against;
    s.escapes += m.escapes; s.reversals += m.reversals; s.nearFalls += m.near_falls;
  }
  s.winPct = s.matches ? Math.round((s.wins / s.matches) * 1000) / 10 : 0;
  const bonusWins = matches.filter((m) => m.result === 'W' && BONUS.has(m.method)).length;
  s.bonusRate = s.wins ? Math.round((bonusWins / s.wins) * 1000) / 10 : 0;
  // current streak, newest first
  const sorted = [...matches].sort((a, b) => b.match_date.localeCompare(a.match_date) || b.id - a.id);
  if (sorted.length) {
    const r = sorted[0].result; let n = 0;
    for (const m of sorted) { if (m.result === r) n++; else break; }
    s.streak = `${r}${n}`;
  }
  s.tdPerMatch = s.matches ? Math.round((s.takedowns / s.matches) * 10) / 10 : 0;
  return s;
}

export function wrestlerStats(wrestlerId, season = null) {
  const rows = season
    ? db.prepare('SELECT * FROM matches WHERE wrestler_id = ? AND season = ? ORDER BY match_date').all(wrestlerId, season)
    : db.prepare('SELECT * FROM matches WHERE wrestler_id = ? ORDER BY match_date').all(wrestlerId);
  return summarize(rows);
}

export function teamStats(season) {
  const rows = db
    .prepare('SELECT m.* FROM matches m JOIN wrestlers w ON w.id = m.wrestler_id WHERE w.active = 1 AND m.season = ?')
    .all(season);
  const team = summarize(rows);
  const byMethod = {};
  for (const m of rows.filter((r) => r.result === 'W')) byMethod[m.method] = (byMethod[m.method] || 0) + 1;
  const byMonth = {};
  for (const m of rows) {
    const k = m.match_date.slice(0, 7);
    byMonth[k] ||= { month: k, wins: 0, losses: 0 };
    byMonth[k][m.result === 'W' ? 'wins' : 'losses']++;
  }
  const leaders = db
    .prepare(
      `SELECT w.id, w.first_name, w.last_name, w.weight_class,
        SUM(m.result='W') wins, SUM(m.result='L') losses, SUM(m.result='W' AND m.method='FALL') pins,
        SUM(m.takedowns) takedowns, COUNT(m.id) matches
       FROM wrestlers w JOIN matches m ON m.wrestler_id = w.id AND m.season = ?
       WHERE w.active = 1 GROUP BY w.id`,
    )
    .all(season);
  return {
    season, team, byMethod,
    byMonth: Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month)),
    leaders: {
      wins: [...leaders].sort((a, b) => b.wins - a.wins).slice(0, 5),
      pins: [...leaders].sort((a, b) => b.pins - a.pins).slice(0, 5),
      takedowns: [...leaders].sort((a, b) => b.takedowns - a.takedowns).slice(0, 5),
    },
  };
}
