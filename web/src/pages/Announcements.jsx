import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar, Empty, Loader, Modal, ago, parseUtc, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const PRI = { normal: ['', 'Normal'], important: ['orange', 'Important'], urgent: ['red', 'Urgent'] };
const AUD = { all: 'Everyone', wrestlers: 'Wrestlers', parents: 'Parents', coaches: 'Coaches' };

export default function Announcements() {
  const { user } = useAuth();
  const coach = user.role === 'coach';
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [composing, setComposing] = useState(params.get('new') === '1');
  useEffect(() => { if (params.get('new')) setParams({}, { replace: true }); }, [params, setParams]);
  const q = useApi(`/announcements${search ? `?q=${encodeURIComponent(search)}` : ''}`);

  // mark visible announcements as read
  useEffect(() => { (q.data || []).filter((a) => !a.is_read).forEach((a) => api.post(`/announcements/${a.id}/read`).catch(() => {})); }, [q.data]);

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Communication</div><h1>Announcements</h1><p>Team-wide news and important updates. History is kept for the season.</p></div>
        <div className="row wrap">
          <input placeholder="Search announcements" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 220 }} />
          {coach && <button className="btn primary" onClick={() => setComposing(true)}><Icon name="megaphone" size={16} />New announcement</button>}
        </div>
      </div>
      <Loader q={q}>
        {(list) => list.length === 0 ? <div className="card"><Empty icon="megaphone" title="No announcements" /></div> : (
          <div className="stack" style={{ gap: 14 }}>
            {list.map((a) => (
              <article key={a.id} className="card" style={{ borderLeft: a.priority !== 'normal' ? `4px solid var(--${a.priority === 'urgent' ? 'red' : 'orange'})` : undefined }}>
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <Avatar name={a.author_name || '?'} orange />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <h3 style={{ fontSize: 18 }}>{a.title}</h3>
                      {a.pinned ? <span className="badge orange">Pinned</span> : null}
                      {a.priority !== 'normal' && <span className={`badge ${PRI[a.priority][0]}`}>{PRI[a.priority][1]}</span>}
                      {!a.is_read && <span className="badge blue">New</span>}
                    </div>
                    <div className="small faint">{a.author_name} · <span title={parseUtc(a.created_at).toLocaleString()}>{ago(a.created_at)}</span> · To {AUD[a.audience]}</div>
                    <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0 0' }}>{a.body}</p>
                    {coach && (
                      <div className="row wrap small faint" style={{ marginTop: 10 }}>
                        <span><Icon name="check" size={14} /> Read by {a.read_count}</span>
                        {a.parentsquare_status && <span className="badge">ParentSquare: {a.parentsquare_status}</span>}
                        <div className="spacer" />
                        <button className="btn ghost sm" onClick={async () => { await api.patch(`/announcements/${a.id}`, { pinned: !a.pinned }); q.reload(); }}>{a.pinned ? 'Unpin' : 'Pin'}</button>
                        <button className="btn ghost sm danger" onClick={async () => { if (confirm('Delete this announcement?')) { await api.del(`/announcements/${a.id}`); q.reload(); } }}>Delete</button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Loader>
      {composing && <Compose onClose={() => setComposing(false)} onSent={q.reload} />}
    </>
  );
}

function Compose({ onClose, onSent }) {
  const [f, setF] = useState({ title: '', body: '', priority: 'normal', audience: 'all', pinned: false, email: true, parentsquare: false });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/announcements', f);
      toast(`Sent to ${r.recipients} people${r.parentsquare ? ` · ParentSquare: ${r.parentsquare}` : ''}`);
      onSent(); onClose();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="New announcement" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={send} disabled={busy}><Icon name="send" size={16} />{busy ? 'Sending…' : 'Send'}</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <label className="field">Title<input value={f.title} onChange={set('title')} autoFocus /></label>
        <label className="field">Message<textarea rows={6} value={f.body} onChange={set('body')} /></label>
        <div className="two">
          <label className="field">Send to<select value={f.audience} onChange={set('audience')}>{Object.entries(AUD).map(([k, l]) => <option key={k} value={k}>{l}{k === 'all' ? '' : ' (+ coaches)'}</option>)}</select></label>
          <label className="field">Priority<select value={f.priority} onChange={set('priority')}><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></label>
        </div>
        <div className="row wrap" style={{ gap: 18 }}>
          <label className="check"><input type="checkbox" checked={f.email} onChange={set('email')} />Also email it</label>
          <label className="check"><input type="checkbox" checked={f.pinned} onChange={set('pinned')} />Pin to top</label>
          <label className="check"><input type="checkbox" checked={f.parentsquare} onChange={set('parentsquare')} />Send to ParentSquare</label>
        </div>
        {f.parentsquare && <div className="info-box small">ParentSquare has no public API. If an admin set up forwarding (Integrations page), this goes by email to a staff member who posts it in ParentSquare. Otherwise nothing is sent there.</div>}
        <div className="tiny faint">Important and urgent announcements are always emailed to people who have email notifications on.</div>
      </div>
    </Modal>
  );
}
