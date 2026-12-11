import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader, METHODS, Stat, useApi } from '../components/ui.jsx';
import { BarChart, Donut } from '../components/Charts.jsx';

const METHOD_COLORS = { FALL: '#ff6b00', TF: '#ffc23d', MD: '#4da3ff', DEC: '#8a8a96', FOR: '#2fd17a', DQ: '#c77dff', INJ: '#ff4d5e' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Stats() {
  const [season, setSeason] = useState('');
  const q = useApi(`/stats/team${season ? `?season=${season}` : ''}`);
  return (
    <Loader q={q}>
      {(d) => {
        const t = d.team;
        const y = Number(d.season.slice(0, 4));
        const seasons = [`${y}-${String((y + 1) % 100).padStart(2, '0')}`, `${y - 1}-${String(y % 100).padStart(2, '0')}`, `${y - 2}-${String((y - 1) % 100).padStart(2, '0')}`];
        return (
          <>
            <div className="page-head">
              <div><div className="kicker">Performance</div><h1>Team Stats</h1><p>Individual match results across the roster for the {d.season} season.</p></div>
              <select value={d.season} onChange={(e) => setSeason(e.target.value)} aria-label="Season">{seasons.map((s) => <option key={s}>{s}</option>)}</select>
            </div>
            <div className="grid g4" style={{ marginBottom: 18 }}>
              <Stat hero label="Individual record" value={`${t.wins}-${t.losses}`} delta={`${t.winPct}% wins · ${t.matches} matches`} icon="trophy" />
              <Stat label="Bonus-point wins" value={`${t.bonusRate}%`} delta={`${t.pins} pins · ${t.techFalls} tech falls · ${t.majors} majors`} icon="flame" />
              <Stat label="Takedowns" value={`${t.takedowns}-${t.takedownsAgainst}`} delta={`${t.tdPerMatch} per match`} icon="target" />
              <Stat label="Dual-style team points" value={t.teamPoints} delta="6 pin/forfeit · 5 TF · 4 MD · 3 DEC" icon="chart" />
            </div>
            <div className="grid g2" style={{ marginBottom: 18 }}>
              <div className="card">
                <div className="card-head"><h2>Wins and losses by month</h2></div>
                <BarChart data={d.byMonth.map((m) => ({ label: MONTHS[Number(m.month.slice(5)) - 1], a: m.wins, b: m.losses }))} />
              </div>
              <div className="card">
                <div className="card-head"><h2>How we win</h2></div>
                <div className="row wrap" style={{ gap: 24 }}>
                  <Donut parts={Object.entries(d.byMethod).map(([k, v]) => ({ label: METHODS[k], value: v, color: METHOD_COLORS[k] }))} />
                  <div className="stack" style={{ flex: 1, minWidth: 160 }}>
                    {Object.entries(d.byMethod).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                      <div key={k} className="row small"><span className="dot" style={{ background: METHOD_COLORS[k] }} />{METHODS[k]}<span className="spacer" /><b className="mono">{v}</b></div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="grid g3">
              {[['wins', 'Most wins', (r) => `${r.wins}-${r.losses}`], ['pins', 'Most pins', (r) => r.pins], ['takedowns', 'Most takedowns', (r) => r.takedowns]].map(([k, label, fmt]) => (
                <div key={k} className="card">
                  <div className="card-head"><h2>{label}</h2></div>
                  {d.leaders[k].map((r, i) => (
                    <Link key={r.id} to={`/wrestlers/${r.id}`} className="list-item">
                      <span className="display" style={{ fontSize: 22, width: 22, color: i === 0 ? 'var(--orange)' : 'var(--text-3)', fontStyle: 'italic' }}>{i + 1}</span>
                      <div style={{ flex: 1 }}><div className="title" style={{ fontWeight: 650 }}>{r.first_name} {r.last_name}</div><div className="tiny faint">{r.weight_class} lbs · {r.matches} matches</div></div>
                      <b className="mono">{fmt(r)}</b>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </>
        );
      }}
    </Loader>
  );
}
