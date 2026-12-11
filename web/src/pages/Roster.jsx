import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar, Empty, Loader, Modal, WLBar, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export const WEIGHTS = [106, 113, 120, 126, 132, 138, 144, 150, 157, 165, 175, 190, 215, 285];

export default function Roster() {
  const { user } = useAuth();
  const coach = user.role === 'coach';
  const [params, setParams] = useSearchParams();
  const [showAll, setShowAll] = useState(false);
  const q = useApi(`/wrestlers${showAll ? '?all=1' : ''}`);
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState('All');
  const [adding, setAdding] = useState(params.get('new') === '1');
  useEffect(() => { if (params.get('new')) setParams({}, { replace: true }); }, [params, setParams]);

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Team</div><h1>Roster</h1><p>{q.data ? `${q.data.filter((w) => w.active).length} active wrestlers` : ' '}</p></div>
        <div className="row wrap">
          <input placeholder="Filter by name or weight" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 220 }} />
          <div className="tabs">{['All', 'Varsity', 'JV'].map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>
          {coach && <label className="check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />Show inactive</label>}
          {coach && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add wrestler</button>}
        </div>
      </div>
      <Loader q={q}>{(rows) => <RosterTable rows={rows} filter={filter} level={level} />}</Loader>
      {adding && <WrestlerForm onClose={() => setAdding(false)} onSaved={q.reload} />}
    </>
  );
}

function RosterTable({ rows, filter, level }) {
  const list = useMemo(() => {
    const f = filter.toLowerCase();
    return rows.filter((w) => (level === 'All' || w.level === level) && (!f || `${w.first_name} ${w.last_name} ${w.weight_class}`.toLowerCase().includes(f)));
  }, [rows, filter, level]);
  if (!list.length) return <div className="card"><Empty icon="users" title="No wrestlers match" /></div>;
  return (
    <div className="card flush">
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>Wrestler</th><th className="num">Weight</th><th className="num hide-mobile">Grade</th><th className="hide-mobile">Level</th><th className="num">Record</th><th className="num hide-mobile">Pins</th><th className="hide-mobile" style={{ width: '18%' }}></th></tr></thead>
          <tbody>
            {list.map((w) => (
              <tr key={w.id} style={{ opacity: w.active ? 1 : 0.5 }}>
                <td>
                  {w.canView ? (
                    <Link to={`/wrestlers/${w.id}`} className="row"><Avatar name={`${w.first_name} ${w.last_name}`} /><b>{w.first_name} {w.last_name}</b></Link>
                  ) : (
                    <span className="row"><Avatar name={`${w.first_name} ${w.last_name}`} />{w.first_name} {w.last_name}</span>
                  )}
                </td>
                <td className="num"><b className="orange">{w.weight_class ?? '—'}</b></td>
                <td className="num hide-mobile">{w.grade ?? '—'}</td>
                <td className="hide-mobile"><span className={`badge ${w.level === 'Varsity' ? 'orange' : ''}`}>{w.level}</span></td>
                <td className="num"><b>{w.wins}-{w.losses}</b></td>
                <td className="num hide-mobile">{w.pins}</td>
                <td className="hide-mobile"><WLBar wins={w.wins} losses={w.losses} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function WrestlerForm({ initial, onClose, onSaved }) {
  const [f, setF] = useState(initial || { first_name: '', last_name: '', weight_class: 106, grade: 9, level: 'Varsity', bio: '' });
  const [err, setErr] = useState(null);
  const toast = useToast();
  const nav = useNavigate();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      const body = { ...f, weight_class: Number(f.weight_class) || null, grade: Number(f.grade) || null };
      if (initial) await api.patch(`/wrestlers/${initial.id}`, body);
      else { const r = await api.post('/wrestlers', body); nav(`/wrestlers/${r.id}`); }
      toast(initial ? 'Profile updated' : 'Wrestler added');
      onSaved?.(); onClose();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={initial ? 'Edit wrestler' : 'Add wrestler'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <div className="two">
          <label className="field">First name<input value={f.first_name} onChange={set('first_name')} autoFocus /></label>
          <label className="field">Last name<input value={f.last_name} onChange={set('last_name')} /></label>
        </div>
        <div className="three">
          <label className="field">Weight class<select value={f.weight_class ?? ''} onChange={set('weight_class')}>{WEIGHTS.map((w) => <option key={w}>{w}</option>)}</select></label>
          <label className="field">Grade<select value={f.grade ?? ''} onChange={set('grade')}>{[9, 10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></label>
          <label className="field">Level<select value={f.level} onChange={set('level')}><option>Varsity</option><option>JV</option></select></label>
        </div>
        <label className="field">Bio / notes (visible to the team)<textarea value={f.bio || ''} onChange={set('bio')} /></label>
      </div>
    </Modal>
  );
}
