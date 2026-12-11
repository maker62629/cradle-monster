import { useState } from 'react';
import { Avatar, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Account() {
  const { user, refresh, logout } = useAuth();
  const toast = useToast();
  const [p, setP] = useState({ current: '', next: '', confirm: '' });
  const [err, setErr] = useState(null);
  const [prof, setProf] = useState({ name: user.name, phone: user.phone || '', email_notifications: !!user.email_notifications });

  const changePw = async (e) => {
    e.preventDefault(); setErr(null);
    if (p.next !== p.confirm) return setErr('New passwords do not match.');
    try { await api.post('/auth/password', { current: p.current, next: p.next }); setP({ current: '', next: '', confirm: '' }); toast('Password updated'); refresh(); } catch (e2) { setErr(e2.message); }
  };
  const saveProfile = async (e) => { e.preventDefault(); await api.patch('/auth/me', prof); toast('Saved'); refresh(); };

  return (
    <>
      <div className="page-head"><div><div className="kicker">You</div><h1>Account</h1></div><button className="btn" onClick={logout}>Sign out</button></div>
      <div className="grid g2">
        <form className="card form" onSubmit={saveProfile}>
          <div className="row"><Avatar name={user.name} size="lg" /><div><h2>{user.name}</h2><div className="muted small">{user.email} · <span style={{ textTransform: 'capitalize' }}>{user.role}</span></div></div></div>
          <label className="field">Display name<input value={prof.name} onChange={(e) => setProf({ ...prof, name: e.target.value })} /></label>
          <label className="field">Phone<input value={prof.phone} onChange={(e) => setProf({ ...prof, phone: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={prof.email_notifications} onChange={(e) => setProf({ ...prof, email_notifications: e.target.checked })} />Email me announcements and event reminders</label>
          <div><button className="btn primary">Save</button></div>
        </form>
        <form className="card form" onSubmit={changePw}>
          <h2>Change password</h2>
          {user.must_change_password ? <div className="info-box small">You're using a temporary password from your coach. Choose your own now.</div> : null}
          {err && <div className="error-box">{err}</div>}
          <label className="field">Current password<input type="password" autoComplete="current-password" value={p.current} onChange={(e) => setP({ ...p, current: e.target.value })} /></label>
          <label className="field">New password<input type="password" autoComplete="new-password" value={p.next} onChange={(e) => setP({ ...p, next: e.target.value })} /></label>
          <label className="field">Confirm new password<input type="password" autoComplete="new-password" value={p.confirm} onChange={(e) => setP({ ...p, confirm: e.target.value })} /></label>
          <div className="tiny faint">At least 8 characters with a letter and a number.</div>
          <div><button className="btn primary">Update password</button></div>
        </form>
      </div>
    </>
  );
}
