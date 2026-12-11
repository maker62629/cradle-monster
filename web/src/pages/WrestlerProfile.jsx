import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar, Empty, Loader, METHODS, Modal, Stat, ago, fmtDate, useApi, useToast } from '../components/ui.jsx';
import { LineChart } from '../components/Charts.jsx';
import { WrestlerForm } from './Roster.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function WrestlerProfile() {
  const { id } = useParams();
  const [season, setSeason] = useState('');
  const q = useApi(`/wrestlers/${id}${season ? `?season=${season}` : ''}`);
  return <Loader q={q}>{(w) => <Profile w={w} reload={q.reload} season={season || w.season} setSeason={setSeason} />}</Loader>;
}

function Profile({ w, reload, season, setSeason }) {
  const { user } = useAuth();
  const coach = user.role === 'coach';
  const canGoal = user.role !== 'parent';
  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [addMatch, setAddMatch] = useState(false);
  const [rating, setRating] = useState(false);
  const s = w.stats;
  const seasonMatches = w.matches.filter((m) => m.season === season);
  const name = `${w.first_name} ${w.last_name}`;

  return (
    <>
      <div className="hero-banner" style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <img className="hawk" src="/hawk-white.svg" alt="" />
        <Avatar name={name} size="lg" />
        <div style={{ flex: 1, minWidth: 220, position: 'relative' }}>
          <div className="kicker">{w.level} · Grade {w.grade ?? '—'}{w.active ? '' : ' · Inactive'}</div>
          <h1>{name}</h1>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <span className="badge orange" style={{ fontSize: 13 }}>{w.weight_class} lbs</span>
            <span className="badge" style={{ fontSize: 13 }}>{s.wins}-{s.losses} in {season}</span>
            <span className="badge" style={{ fontSize: 13 }}>Career {w.career.wins}-{w.career.losses}</span>
            {s.streak && <span className={`badge ${s.streak.startsWith('W') ? 'green' : 'red'}`} style={{ fontSize: 13 }}>Streak {s.streak}</span>}
          </div>
          {w.bio && <p className="muted" style={{ margin: '10px 0 0', maxWidth: 640 }}>{w.bio}</p>}
        </div>
        <div className="row wrap" style={{ position: 'relative' }}>
          <select value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Season">{[...new Set([season, ...w.seasons])].map((x) => <option key={x}>{x}</option>)}</select>
          {coach && <button className="btn" onClick={() => setEditing(true)}><Icon name="edit" size={16} />Edit</button>}
          {coach && <button className="btn primary" onClick={() => setAddMatch(true)}><Icon name="plus" size={16} />Record match</button>}
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 18 }}>
        {[['overview', 'Overview'], ['matches', `Matches (${seasonMatches.length})`], ['development', 'Development'], ['video', `Video (${w.videos.length})`], ['notes', `Coach notes (${w.notes.length})`]].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="grid g4" style={{ marginBottom: 18 }}>
            <Stat hero label="Record" value={`${s.wins}-${s.losses}`} delta={`${s.winPct}% win rate`} icon="trophy" />
            <Stat label="Pins / Tech falls" value={`${s.pins} / ${s.techFalls}`} delta={`${s.bonusRate}% bonus-point wins`} icon="flame" />
            <Stat label="Takedowns" value={`${s.takedowns}`} delta={`${s.tdPerMatch} per match · ${s.takedownsAgainst} given up`} icon="target" />
            <Stat label="Points" value={`${s.pointsFor}-${s.pointsAgainst}`} delta={`${s.escapes} escapes · ${s.reversals} reversals · ${s.nearFalls} near falls`} icon="activity" />
          </div>
          <div className="grid g2">
            <div className="card">
              <div className="card-head"><h2>Recent matches</h2><button className="btn ghost sm" onClick={() => setTab('matches')}>All →</button></div>
              {seasonMatches.length === 0 ? <Empty title="No matches this season" /> : <MatchList matches={seasonMatches.slice(0, 6)} />}
            </div>
            <div className="card">
              <div className="card-head"><h2>Goals</h2></div>
              <Goals w={w} reload={reload} canEdit={canGoal} />
            </div>
          </div>
        </>
      )}

      {tab === 'matches' && (
        <div className="card flush">
          {seasonMatches.length === 0 ? <Empty title="No matches recorded this season" /> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Date</th><th>Event</th><th>Opponent</th><th></th><th>Result</th><th className="num">TD</th><th className="num">E</th><th className="num">R</th><th className="num">NF</th>{coach && <th></th>}</tr></thead>
                <tbody>
                  {seasonMatches.map((m) => (
                    <tr key={m.id}>
                      <td className="nowrap">{fmtDate(m.match_date, { month: 'short', day: 'numeric' })}</td>
                      <td>{m.event_name}</td>
                      <td>{m.opponent_name}<div className="tiny faint">{m.opponent_school}</div></td>
                      <td><span className={`wl ${m.result}`}>{m.result}</span></td>
                      <td className="nowrap">{m.method === 'FALL' ? `Fall ${m.fall_time || ''}` : `${METHODS[m.method]} ${m.score_for}-${m.score_against}`}</td>
                      <td className="num">{m.takedowns}</td><td className="num">{m.escapes}</td><td className="num">{m.reversals}</td><td className="num">{m.near_falls}</td>
                      {coach && <td><button className="btn ghost sm danger" onClick={async () => { if (confirm('Delete this match?')) { await api.del(`/wrestlers/${w.id}/matches/${m.id}`); reload(); } }} aria-label="Delete match"><Icon name="trash" size={15} /></button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'development' && (
        <div className="grid g2">
          <div className="card">
            <div className="card-head"><h2>Skill ratings</h2>{coach && <button className="btn sm" onClick={() => setRating(true)}>Update ratings</button>}</div>
            <SkillBars w={w} />
          </div>
          <div className="stack" style={{ gap: 18 }}>
            <div className="card">
              <div className="card-head"><h2>Weight tracking</h2>{canGoal && <WeighIn w={w} reload={reload} />}</div>
              <LineChart points={[...w.weighIns].reverse().map((x) => ({ x: fmtDate(x.weighed_on, { month: 'numeric', day: 'numeric' }), y: x.weight }))} target={w.weight_class} yLabel="Weight (lbs)" />
              <div className="tiny faint" style={{ marginTop: 6 }}>Dashed line = weight class. Weight management decisions should involve the athletic trainer and family.</div>
            </div>
            <div className="card"><div className="card-head"><h2>Goals</h2></div><Goals w={w} reload={reload} canEdit={canGoal} /></div>
          </div>
        </div>
      )}

      {tab === 'video' && (
        <div className="card">
          <div className="card-head"><h2>Video library</h2><Link className="more" to={`/videos?wrestler_id=${w.id}`}>Open in library →</Link></div>
          {w.videos.length === 0 ? <Empty icon="video" title="No videos yet" /> : (
            <div className="video-grid">
              {w.videos.map((v) => (
                <Link key={v.id} to={`/videos/${v.id}`} className="video-card">
                  <div className="thumb" style={v.has_thumb ? { backgroundImage: `url(/api/videos/${v.id}/thumbnail)` } : undefined}><div className="play"><Icon name="play" fill /></div></div>
                  <div className="body"><div className="title">{v.title}</div><div className="tiny faint">{v.competition} · {v.match_date ? fmtDate(v.match_date) : ''}</div></div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'notes' && <CoachNotes w={w} reload={reload} coach={coach} />}

      {coach && w.parents.length > 0 && tab === 'overview' && (
        <div className="card" style={{ marginTop: 18 }}>
          <div className="card-head"><h2>Family contacts</h2><span className="badge">Coaches only</span></div>
          {w.parents.map((p) => <div key={p.id} className="list-item small"><Avatar name={p.name} /><div style={{ flex: 1 }}><b>{p.name}</b><div className="faint">{p.email}{p.phone ? ` · ${p.phone}` : ''}</div></div></div>)}
        </div>
      )}

      {editing && <WrestlerForm initial={w} onClose={() => setEditing(false)} onSaved={reload} />}
      {addMatch && <MatchForm w={w} onClose={() => setAddMatch(false)} onSaved={reload} />}
      {rating && <RatingForm w={w} onClose={() => setRating(false)} onSaved={reload} />}
    </>
  );
}

function MatchList({ matches }) {
  return matches.map((m) => (
    <div key={m.id} className="list-item small">
      <span className={`wl ${m.result}`}>{m.result}</span>
      <div style={{ flex: 1, minWidth: 0 }}>vs {m.opponent_name} <span className="faint">({m.opponent_school})</span><div className="tiny faint">{m.event_name} · {fmtDate(m.match_date)}</div></div>
      <span className="badge">{m.method === 'FALL' ? `Fall ${m.fall_time || ''}` : `${m.method} ${m.score_for}-${m.score_against}`}</span>
    </div>
  ));
}

function SkillBars({ w }) {
  const first = {};
  for (const r of w.ratingHistory) if (!(r.skill in first)) first[r.skill] = r.rating;
  return (
    <div className="stack" style={{ gap: 14 }}>
      {w.skills.map((s) => {
        const change = s.rating != null && first[s.skill] != null ? s.rating - first[s.skill] : 0;
        return (
          <div key={s.skill}>
            <div className="row small" style={{ marginBottom: 5 }}>
              <span style={{ fontWeight: 650 }}>{s.skill}</span><span className="spacer" />
              {change > 0 && <span className="badge green">+{change} since first rating</span>}
              <b className="mono">{s.rating ?? '—'}/5</b>
            </div>
            <div className="bar"><span style={{ width: `${((s.rating || 0) / 5) * 100}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

function Goals({ w, reload, canEdit }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const add = async (e) => { e.preventDefault(); if (!title.trim()) return; await api.post(`/wrestlers/${w.id}/goals`, { title, target_date: date || null }); setTitle(''); setDate(''); reload(); };
  return (
    <>
      {w.goals.length === 0 && <div className="small faint">No goals yet.</div>}
      {w.goals.map((g) => (
        <div key={g.id} className="list-item small">
          <input type="checkbox" checked={!!g.done} disabled={!canEdit} onChange={async (e) => { await api.patch(`/wrestlers/${w.id}/goals/${g.id}`, { done: e.target.checked }); reload(); }} aria-label="Done" />
          <div style={{ flex: 1, textDecoration: g.done ? 'line-through' : 'none', color: g.done ? 'var(--text-3)' : undefined }}>{g.title}</div>
          {g.target_date && <span className="tiny faint">by {fmtDate(g.target_date, { month: 'short', day: 'numeric' })}</span>}
          {canEdit && <button className="btn ghost sm" onClick={async () => { await api.del(`/wrestlers/${w.id}/goals/${g.id}`); reload(); }} aria-label="Remove goal"><Icon name="x" size={14} /></button>}
        </div>
      ))}
      {canEdit && (
        <form className="row wrap" onSubmit={add} style={{ marginTop: 12 }}>
          <input placeholder="Add a goal…" value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Target date" />
          <button className="btn sm">Add</button>
        </form>
      )}
    </>
  );
}

function WeighIn({ w, reload }) {
  const [v, setV] = useState('');
  const toast = useToast();
  return (
    <form className="row" onSubmit={async (e) => { e.preventDefault(); try { await api.post(`/wrestlers/${w.id}/weigh-ins`, { weight: Number(v) }); setV(''); reload(); } catch (err) { toast(err.message); } }}>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="lbs" inputMode="decimal" style={{ width: 80 }} aria-label="Weight in pounds" />
      <button className="btn sm">Log</button>
    </form>
  );
}

function CoachNotes({ w, reload, coach }) {
  const [body, setBody] = useState('');
  const [vis, setVis] = useState('coaches');
  const LABEL = { coaches: 'Coaches only', wrestler: 'Wrestler + coaches', family: 'Wrestler, family + coaches' };
  return (
    <div className="card">
      {coach && (
        <form className="form" style={{ marginBottom: 16 }} onSubmit={async (e) => { e.preventDefault(); await api.post(`/wrestlers/${w.id}/notes`, { body, visibility: vis }); setBody(''); reload(); }}>
          <textarea placeholder={`Note about ${w.first_name}…`} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="row"><select value={vis} onChange={(e) => setVis(e.target.value)}>{Object.entries(LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><div className="spacer" /><button className="btn primary" disabled={!body.trim()}>Add note</button></div>
        </form>
      )}
      {w.notes.length === 0 ? <Empty title="No notes yet" /> : w.notes.map((n) => (
        <div key={n.id} className="list-item" style={{ alignItems: 'flex-start' }}>
          <Avatar name={n.author || '?'} />
          <div style={{ flex: 1 }}>
            <div className="row small"><b>{n.author}</b><span className="faint">{ago(n.created_at)}</span>{coach && <span className="badge">{LABEL[n.visibility]}</span>}</div>
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{n.body}</div>
          </div>
          {coach && <button className="btn ghost sm" onClick={async () => { await api.del(`/wrestlers/${w.id}/notes/${n.id}`); reload(); }} aria-label="Delete note"><Icon name="trash" size={15} /></button>}
        </div>
      ))}
    </div>
  );
}

function MatchForm({ w, onClose, onSaved }) {
  const [f, setF] = useState({ match_date: new Date().toISOString().slice(0, 10), event_name: '', opponent_name: '', opponent_school: '', result: 'W', method: 'DEC', score_for: 0, score_against: 0, fall_time: '', takedowns: 0, takedowns_against: 0, escapes: 0, reversals: 0, near_falls: 0, weight_class: w.weight_class });
  const [err, setErr] = useState(null);
  const toast = useToast();
  const set = (k, num) => (e) => setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });
  const save = async () => {
    try { await api.post(`/wrestlers/${w.id}/matches`, f); toast('Match recorded'); onSaved(); onClose(); } catch (e) { setErr(e.message); }
  };
  const num = (k, label) => <label className="field">{label}<input type="number" min="0" value={f[k]} onChange={set(k, true)} /></label>;
  return (
    <Modal title={`Record match · ${w.first_name} ${w.last_name}`} onClose={onClose} wide footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save match</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <div className="three">
          <label className="field">Date<input type="date" value={f.match_date} onChange={set('match_date')} /></label>
          <label className="field">Event<input value={f.event_name} onChange={set('event_name')} placeholder="Hawk Invitational" /></label>
          <label className="field">Weight<input type="number" value={f.weight_class} onChange={set('weight_class', true)} /></label>
        </div>
        <div className="two">
          <label className="field">Opponent<input value={f.opponent_name} onChange={set('opponent_name')} /></label>
          <label className="field">Opponent school<input value={f.opponent_school} onChange={set('opponent_school')} /></label>
        </div>
        <div className="three">
          <label className="field">Result<select value={f.result} onChange={set('result')}><option value="W">Win</option><option value="L">Loss</option></select></label>
          <label className="field">Method<select value={f.method} onChange={set('method')}>{Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.method === 'FALL' ? <label className="field">Fall time<input value={f.fall_time} onChange={set('fall_time')} placeholder="3:42" /></label> : <div className="two">{num('score_for', 'Our score')}{num('score_against', 'Their score')}</div>}
        </div>
        <div className="three">{num('takedowns', 'Takedowns')}{num('takedowns_against', 'TDs given up')}{num('escapes', 'Escapes')}</div>
        <div className="two">{num('reversals', 'Reversals')}{num('near_falls', 'Near falls')}</div>
      </div>
    </Modal>
  );
}

function RatingForm({ w, onClose, onSaved }) {
  const [r, setR] = useState(Object.fromEntries(w.skills.map((s) => [s.skill, s.rating || 3])));
  return (
    <Modal title="Update skill ratings" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { await api.post(`/wrestlers/${w.id}/skills`, { ratings: r }); onSaved(); onClose(); }}>Save ratings</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>1 = beginner, 3 = solid varsity, 5 = state-level. Each save is kept, so progress shows over time.</p>
      <div className="stack" style={{ gap: 14 }}>
        {w.skills.map((s) => (
          <label key={s.skill} className="field">
            <span className="row">{s.skill}<span className="spacer" /><b className="orange">{r[s.skill]}</b></span>
            <input type="range" min="1" max="5" value={r[s.skill]} onChange={(e) => setR({ ...r, [s.skill]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
    </Modal>
  );
}
