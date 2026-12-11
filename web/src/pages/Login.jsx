import { useState } from 'react';
import { useAuth } from '../auth.jsx';

const SHOW_DEMO = import.meta.env.VITE_SHOW_DEMO !== 'false';
const DEMO = [
  ['Coach', 'coach@demo.cradlemonster.app', 'Full team management'],
  ['Wrestler', 'wrestler@demo.cradlemonster.app', 'Personal stats, video, schedule'],
  ['Parent', 'parent@demo.cradlemonster.app', 'Two kids on the team'],
];

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e, creds) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try { await login(creds?.[0] ?? email, creds?.[1] ?? password); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="login">
      <div className="art">
        <img className="hawk" src="/hawk-orange.svg" alt="" />
        <div className="row" style={{ position: 'relative' }}>
          <img src="/badge.svg" alt="Grafton Wrestling" style={{ width: 54, borderRadius: '50%' }} />
          <div className="kicker" style={{ margin: 0 }}>Grafton Wrestling</div>
        </div>
        <div style={{ position: 'relative' }}>
          <h1>Cradle<span>Monster</span></h1>
          <p className="muted" style={{ maxWidth: 420, fontSize: 17, marginTop: 14 }}>
            Schedules, film, stats and team communication for coaches, wrestlers and families. All in one place.
          </p>
        </div>
      </div>
      <div className="panel">
        <div className="box">
          <h2 style={{ fontSize: 28, fontStyle: 'italic' }}>Sign in</h2>
          <p className="muted" style={{ marginTop: 6 }}>Use the account your coach set up for you.</p>
          <form className="form" onSubmit={submit} style={{ marginTop: 22 }}>
            {error && <div className="error-box">{error}</div>}
            <label className="field">Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
            <label className="field">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
            <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <p className="small faint" style={{ margin: 0 }}>Forgot your password? Ask a coach to reset it from the Accounts page.</p>
          </form>
          {SHOW_DEMO && (
            <div style={{ marginTop: 28 }}>
              <div className="kicker">Try the demo</div>
              <div className="stack demo-accounts">
                {DEMO.map(([role, mail, desc]) => (
                  <button key={role} className="btn block" style={{ justifyContent: 'flex-start' }} disabled={busy} onClick={() => submit(null, [mail, 'Hawks2026'])}>
                    <span style={{ fontWeight: 800, minWidth: 70 }}>{role}</span><span className="small faint">{desc}</span>
                  </button>
                ))}
              </div>
              <p className="tiny faint" style={{ marginTop: 8 }}>Sample data only. All names are fictional.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
