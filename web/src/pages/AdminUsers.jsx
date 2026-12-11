import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Avatar, Loader, Modal, ago, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function AdminUsers() {
  const q = useApi('/users');
  const roster = useApi('/wrestlers?all=1');
  const { user: me } = useAuth();
  const [role, setRole] = useState('all');
  const [editing, setEditing] = useState(null);
  const [temp, setTemp] = useState(null);
  const toast = useToast();

  const reset = async (u) => {
    if (!confirm(`Reset ${u.name}'s password? They'll get a temporary one.`)) return;
    const r = await api.post(`/users/${u.id}/reset-password`);
    setTemp({ name: u.name, email: u.email, pw: r.temporaryPassword });
  };
  const toggle = async (u) => { try { await api.patch(`/users/${u.id}`, { active: !u.active }); q.reload(); } catch (e) { toast(e.message); } };

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Admin</div><h1>Accounts</h1><p>Add coaches, wrestlers and parents, link families, and reset passwords.</p></div>
        <div className="row">
          <div className="tabs">{['all', 'coach', 'wrestler', 'parent'].map((r) => <button key={r} className={role === r ? 'on' : ''} onClick={() => setRole(r)} style={{ textTransform: 'capitalize' }}>{r === 'all' ? 'All' : `${r}s`}</button>)}</div>
          <button className="btn primary" onClick={() => setEditing({})}><Icon name="plus" size={16} />Add account</button>
        </div>
      </div>
      <Loader q={q}>
        {(users) => (
          <div className="card flush">
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Name</th><th>Role</th><th className="hide-mobile">Linked to</th><th className="hide-mobile">Last sign-in</th><th></th></tr></thead>
                <tbody>
                  {users.filter((u) => role === 'all' || u.role === role).map((u) => (
                    <tr key={u.id} style={{ opacity: u.active ? 1 : 0.5 }}>
                      <td><div className="row"><Avatar name={u.name} orange={u.role === 'coach'} /><div><b>{u.name}</b><div className="tiny faint">{u.email}</div></div></div></td>
                      <td><span className={`badge ${u.role === 'coach' ? 'orange' : u.role === 'wrestler' ? 'blue' : ''}`}>{u.role}</span>{!u.active && <span className="badge red" style={{ marginLeft: 4 }}>Disabled</span>}</td>
                      <td className="hide-mobile small">{u.wrestler_name || u.children || <span className="faint">—</span>}</td>
                      <td className="hide-mobile small faint">{u.last_login_at ? ago(u.last_login_at) : 'Never'}</td>
                      <td className="num nowrap">
                        <button className="btn ghost sm" onClick={() => setEditing(u)}>Edit</button>
                        <button className="btn ghost sm" onClick={() => reset(u)}>Reset password</button>
                        {u.id !== me.id && <button className="btn ghost sm" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Loader>
      {editing && <UserForm initial={editing} roster={roster.data || []} onClose={() => setEditing(null)} onSaved={(r) => { q.reload(); if (r?.temporaryPassword) setTemp(r); }} />}
      {temp && (
        <Modal title="Temporary password" onClose={() => setTemp(null)} footer={<button className="btn primary" onClick={() => setTemp(null)}>Done</button>}>
          <p style={{ marginTop: 0 }}>Give these to <b>{temp.name}</b>. They'll be asked to set their own password after signing in. This is the only time it's shown.</p>
          <div className="card" style={{ background: 'var(--bg-2)' }}>
            <div className="small faint">Email</div><div className="mono">{temp.email}</div>
            <div className="small faint" style={{ marginTop: 8 }}>Temporary password</div><div className="mono" style={{ fontSize: 20, fontWeight: 800 }}>{temp.pw}</div>
          </div>
        </Modal>
      )}
    </>
  );
}

function UserForm({ initial, roster, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [f, setF] = useState({ name: initial.name || '', email: initial.email || '', phone: initial.phone || '', role: initial.role || 'parent', wrestler_id: initial.wrestler_id || '', child_ids: initial.child_ids ? String(initial.child_ids).split(',').map(Number) : [] });
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      const body = { ...f, wrestler_id: f.wrestler_id ? Number(f.wrestler_id) : null };
      const r = isEdit ? await api.patch(`/users/${initial.id}`, body) : await api.post('/users', body);
      onSaved(isEdit ? null : { name: f.name, email: f.email, pw: r.temporaryPassword, temporaryPassword: r.temporaryPassword });
      onClose();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={isEdit ? `Edit ${initial.name}` : 'Add account'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{isEdit ? 'Save' : 'Create account'}</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <div className="two">
          <label className="field">Full name<input value={f.name} onChange={set('name')} autoFocus /></label>
          <label className="field">Role<select value={f.role} onChange={set('role')}><option value="coach">Coach / admin</option><option value="wrestler">Wrestler</option><option value="parent">Parent / guardian</option></select></label>
        </div>
        <div className="two">
          <label className="field">Email<input type="email" value={f.email} onChange={set('email')} disabled={isEdit} /></label>
          <label className="field">Phone (optional)<input value={f.phone} onChange={set('phone')} /></label>
        </div>
        {f.role === 'wrestler' && (
          <label className="field">Which wrestler profile is this?<select value={f.wrestler_id} onChange={set('wrestler_id')}><option value="">Choose…</option>{roster.map((w) => <option key={w.id} value={w.id}>{w.first_name} {w.last_name} ({w.weight_class})</option>)}</select></label>
        )}
        {f.role === 'parent' && (
          <div className="field"><span>Their wrestler(s)</span>
            <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10, padding: 6 }}>
              {roster.map((w) => (
                <label key={w.id} className="check" style={{ display: 'flex', padding: 4 }}>
                  <input type="checkbox" checked={f.child_ids.includes(w.id)} onChange={() => setF({ ...f, child_ids: f.child_ids.includes(w.id) ? f.child_ids.filter((x) => x !== w.id) : [...f.child_ids, w.id] })} />
                  {w.first_name} {w.last_name} <span className="faint">({w.weight_class})</span>
                </label>
              ))}
            </div>
          </div>
        )}
        {!isEdit && <div className="tiny faint">A temporary password is created and shown once so you can hand it over. Email invites turn on when an email service is connected.</div>}
      </div>
    </Modal>
  );
}
