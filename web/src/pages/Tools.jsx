import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { useApi, useToast, METHODS } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Tools() {
  const { user } = useAuth();
  const [tab, setTab] = useState(user.role === 'coach' ? 'scorer' : 'timer');
  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Coaching tools</div><h1>Mat-side Tools</h1><p>Score a match live, run practice rounds, and print the lineup.</p></div>
        <div className="tabs">
          {user.role === 'coach' && <button className={tab === 'scorer' ? 'on' : ''} onClick={() => setTab('scorer')}>Live scorer</button>}
          <button className={tab === 'timer' ? 'on' : ''} onClick={() => setTab('timer')}>Practice timer</button>
          {user.role === 'coach' && <button className={tab === 'lineup' ? 'on' : ''} onClick={() => setTab('lineup')}>Lineup / depth chart</button>}
        </div>
      </div>
      {tab === 'scorer' && <Scorer />}
      {tab === 'timer' && <Timer />}
      {tab === 'lineup' && <Lineup />}
    </>
  );
}

// ---------- Live scorer: tap events during a match, then save it to the wrestler's record ----------
const ACTIONS = [
  { k: 'takedowns', label: 'Takedown', pts: 3 },
  { k: 'escapes', label: 'Escape', pts: 1 },
  { k: 'reversals', label: 'Reversal', pts: 2 },
  { k: 'nf2', label: 'Near fall 2', pts: 2, nf: true },
  { k: 'nf3', label: 'Near fall 3', pts: 3, nf: true },
  { k: 'nf4', label: 'Near fall 4', pts: 4, nf: true },
  { k: 'penalty', label: 'Penalty pt', pts: 1 },
];

function Scorer() {
  const roster = useApi('/wrestlers');
  const toast = useToast();
  const [wid, setWid] = useState('');
  const [opp, setOpp] = useState({ name: '', school: '', event: '' });
  const [log, setLog] = useState([]); // {side:'us'|'them', a}
  const [method, setMethod] = useState('');
  const [fallTime, setFallTime] = useState('');
  const score = (side) => log.filter((l) => l.side === side).reduce((s, l) => s + l.a.pts, 0);
  const count = (side, k) => log.filter((l) => l.side === side && (k === 'near_falls' ? l.a.nf : l.a.k === k)).length;
  const us = score('us'), them = score('them');
  const diff = Math.abs(us - them);
  const autoMethod = us >= them + 15 ? 'TF' : diff >= 8 ? 'MD' : 'DEC';

  const save = async () => {
    if (!wid || !opp.name) return toast('Pick our wrestler and enter the opponent.');
    const m = method || autoMethod;
    const result = m === 'FALL' || m === 'FOR' || m === 'DQ' || m === 'INJ' ? (window.confirm('Did our wrestler win?') ? 'W' : 'L') : us > them ? 'W' : 'L';
    if (!['FALL', 'FOR', 'DQ', 'INJ'].includes(m) && us === them) return toast('Score is tied. Keep scoring or pick a result method.');
    await api.post(`/wrestlers/${wid}/matches`, {
      match_date: new Date().toISOString().slice(0, 10), event_name: opp.event, opponent_name: opp.name, opponent_school: opp.school,
      result, method: m, score_for: us, score_against: them, fall_time: m === 'FALL' ? fallTime : null,
      takedowns: count('us', 'takedowns'), takedowns_against: count('them', 'takedowns'), escapes: count('us', 'escapes'), reversals: count('us', 'reversals'), near_falls: count('us', 'near_falls'),
    });
    toast('Match saved to the wrestler’s record');
    setLog([]); setMethod(''); setFallTime(''); setOpp({ ...opp, name: '', school: '' });
  };

  return (
    <div className="grid g-main">
      <div className="card">
        <div className="form" style={{ marginBottom: 16 }}>
          <div className="three">
            <label className="field">Our wrestler<select value={wid} onChange={(e) => setWid(e.target.value)}><option value="">Choose…</option>{(roster.data || []).map((w) => <option key={w.id} value={w.id}>{w.weight_class} · {w.first_name} {w.last_name}</option>)}</select></label>
            <label className="field">Opponent<input value={opp.name} onChange={(e) => setOpp({ ...opp, name: e.target.value })} /></label>
            <label className="field">School<input value={opp.school} onChange={(e) => setOpp({ ...opp, school: e.target.value })} /></label>
          </div>
        </div>
        <div className="grid g2">
          {['us', 'them'].map((side) => (
            <div key={side} style={{ background: 'var(--bg-2)', border: `1px solid ${side === 'us' ? 'var(--orange)' : 'var(--line)'}`, borderRadius: 14, padding: 16 }}>
              <div className="row"><b className={side === 'us' ? 'orange' : 'muted'}>{side === 'us' ? 'GRAFTON' : 'OPPONENT'}</b><span className="spacer" /><span className="display mono" style={{ fontSize: 56, fontStyle: 'italic' }}>{side === 'us' ? us : them}</span></div>
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                {ACTIONS.map((a) => <button key={a.k} className={`btn ${side === 'us' ? 'primary' : ''}`} style={{ padding: '14px 8px' }} onClick={() => setLog([...log, { side, a }])}>{a.label} <span style={{ opacity: 0.7 }}>+{a.pts}</span></button>)}
              </div>
            </div>
          ))}
        </div>
        <div className="row wrap" style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => setLog(log.slice(0, -1))} disabled={!log.length}>Undo last</button>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center' }}>Result<select value={method} onChange={(e) => setMethod(e.target.value)}><option value="">By score ({METHODS[autoMethod]})</option>{['FALL', 'FOR', 'DQ', 'INJ', 'TF', 'MD', 'DEC'].map((k) => <option key={k} value={k}>{METHODS[k]}</option>)}</select></label>
          {method === 'FALL' && <input placeholder="Fall time 3:42" value={fallTime} onChange={(e) => setFallTime(e.target.value)} style={{ width: 120 }} />}
          <span className="spacer" />
          <button className="btn primary" onClick={save}><Icon name="check" size={16} />Save match</button>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Scoring log</h2></div>
        {log.length === 0 ? <div className="small faint">Tap a scoring button to start.</div> : [...log].reverse().map((l, i) => (
          <div key={i} className="list-item small"><span className={l.side === 'us' ? 'orange' : 'muted'} style={{ fontWeight: 800, width: 70 }}>{l.side === 'us' ? 'Grafton' : 'Opponent'}</span>{l.a.label}<span className="spacer" />+{l.a.pts}</div>
        ))}
      </div>
    </div>
  );
}

// ---------- Practice timer: periods / intervals with work-rest rounds ----------
const PRESETS = [
  { name: 'HS match (3 × 2:00)', work: 120, rest: 30, rounds: 3 },
  { name: 'Live goes (6 × 1:00)', work: 60, rest: 30, rounds: 6 },
  { name: 'Shot clock (10 × 0:20)', work: 20, rest: 10, rounds: 10 },
  { name: 'Conditioning (8 × 0:30)', work: 30, rest: 15, rounds: 8 },
];

function beep(freq = 880, ms = 250) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.2;
    o.start(); setTimeout(() => { o.stop(); ctx.close(); }, ms);
  } catch { /* audio blocked */ }
}

function Timer() {
  const [cfg, setCfg] = useState(PRESETS[0]);
  const [state, setState] = useState({ round: 1, phase: 'work', left: PRESETS[0].work, running: false });
  const tick = useRef();
  useEffect(() => setState({ round: 1, phase: 'work', left: cfg.work, running: false }), [cfg]);
  useEffect(() => {
    if (!state.running) return;
    tick.current = setInterval(() => {
      setState((s) => {
        if (s.left > 1) { if (s.left <= 4) beep(660, 120); return { ...s, left: s.left - 1 }; }
        beep(s.phase === 'work' ? 440 : 990, 500);
        if (s.phase === 'work' && s.round < cfg.rounds) return { ...s, phase: 'rest', left: cfg.rest };
        if (s.phase === 'rest') return { ...s, phase: 'work', round: s.round + 1, left: cfg.work };
        return { ...s, left: 0, running: false, phase: 'done' };
      });
    }, 1000);
    return () => clearInterval(tick.current);
  }, [state.running, cfg]);
  const mm = `${Math.floor(state.left / 60)}:${String(state.left % 60).padStart(2, '0')}`;
  const color = state.phase === 'work' ? 'var(--orange)' : state.phase === 'rest' ? 'var(--blue)' : 'var(--green)';
  return (
    <div className="grid g-main">
      <div className="card" style={{ textAlign: 'center', padding: 30 }}>
        <div className="kicker" style={{ color }}>{state.phase === 'done' ? 'Done' : `${state.phase === 'work' ? 'Wrestle' : 'Rest'} · Round ${state.round} of ${cfg.rounds}`}</div>
        <div className="display mono" style={{ fontSize: 'clamp(90px, 18vw, 190px)', fontStyle: 'italic', color, lineHeight: 1 }}>{mm}</div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
          <button className="btn primary" style={{ minWidth: 120 }} onClick={() => setState({ ...state, running: !state.running, ...(state.phase === 'done' ? { round: 1, phase: 'work', left: cfg.work } : {}) })}>{state.running ? 'Pause' : state.phase === 'done' ? 'Restart' : 'Start'}</button>
          <button className="btn" onClick={() => setState({ round: 1, phase: 'work', left: cfg.work, running: false })}>Reset</button>
        </div>
      </div>
      <div className="card form">
        <h2>Setup</h2>
        <div className="stack">{PRESETS.map((p) => <button key={p.name} className={`btn ${cfg.name === p.name ? 'primary' : ''}`} onClick={() => setCfg(p)}>{p.name}</button>)}</div>
        <div className="three">
          <label className="field">Work (sec)<input type="number" min="5" value={cfg.work} onChange={(e) => setCfg({ ...cfg, name: 'Custom', work: Number(e.target.value) })} /></label>
          <label className="field">Rest (sec)<input type="number" min="0" value={cfg.rest} onChange={(e) => setCfg({ ...cfg, name: 'Custom', rest: Number(e.target.value) })} /></label>
          <label className="field">Rounds<input type="number" min="1" value={cfg.rounds} onChange={(e) => setCfg({ ...cfg, name: 'Custom', rounds: Number(e.target.value) })} /></label>
        </div>
      </div>
    </div>
  );
}

// ---------- Lineup / depth chart (printable) ----------
function Lineup() {
  const q = useApi('/wrestlers');
  const byWeight = {};
  for (const w of q.data || []) (byWeight[w.weight_class] ||= []).push(w);
  Object.values(byWeight).forEach((l) => l.sort((a, b) => (a.level === b.level ? b.wins - a.wins : a.level === 'Varsity' ? -1 : 1)));
  return (
    <div className="card">
      <div className="card-head"><h2>Depth chart</h2><button className="btn sm" onClick={() => window.print()}><Icon name="clipboard" size={15} />Print</button></div>
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>Weight</th><th>Starter</th><th>Backup</th><th>Others</th></tr></thead>
          <tbody>
            {Object.keys(byWeight).sort((a, b) => a - b).map((wt) => {
              const [a, b, ...rest] = byWeight[wt];
              const cell = (w) => w ? <span><b>{w.first_name} {w.last_name}</b> <span className="faint small">({w.wins}-{w.losses})</span></span> : <span className="faint">Open</span>;
              return <tr key={wt}><td><b className="orange">{wt}</b></td><td>{cell(a)}</td><td>{cell(b)}</td><td className="small">{rest.map((w) => `${w.first_name} ${w.last_name}`).join(', ') || '—'}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
