import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar, Empty, Modal, ago, parseUtc, useApi } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Messages() {
  const { id } = useParams();
  const list = useApi('/messages', [id]);
  const [composing, setComposing] = useState(false);
  const { user } = useAuth();

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Communication</div><h1>Messages</h1><p>{user.role === 'coach' ? 'Message wrestlers, parents and coaches, or start a group.' : 'Message your coaches.'} Conversations with wrestlers always include a coach.</p></div>
        <button className="btn primary" onClick={() => setComposing(true)}><Icon name="plus" size={16} />New message</button>
      </div>
      <div className={`card flush chat ${id ? 'has-thread' : ''}`}>
        <div className="threads">
          {list.data?.length === 0 && <Empty icon="chat" title="No conversations yet" />}
          {(list.data || []).map((c) => (
            <Link key={c.id} to={`/messages/${c.id}`} className={`thread ${String(c.id) === id ? 'on' : ''}`}>
              <Avatar name={c.title || c.others || '?'} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row"><b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title || c.others}</b><span className="spacer" />{c.last_at && <span className="tiny faint nowrap">{ago(c.last_at)}</span>}</div>
                <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: c.unread ? 700 : 400, color: c.unread ? 'var(--text)' : undefined }}>{c.last_body}</div>
              </div>
              {c.unread > 0 && <span className="badge orange">{c.unread}</span>}
            </Link>
          ))}
        </div>
        <div className="pane">{id ? <Thread id={id} onSent={list.reload} /> : <Empty icon="chat" title="Pick a conversation" />}</div>
      </div>
      {composing && <NewMessage onClose={() => setComposing(false)} />}
    </>
  );
}

function Thread({ id, onSent }) {
  const { user } = useAuth();
  const q = useApi(`/messages/${id}`);
  const [body, setBody] = useState('');
  const end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [q.data]);
  useEffect(() => { const t = setInterval(q.reload, 15000); return () => clearInterval(t); }, [q.reload]);
  const send = async (e) => {
    e?.preventDefault();
    if (!body.trim()) return;
    await api.post(`/messages/${id}`, { body });
    setBody(''); q.reload(); onSent();
  };
  if (q.error) return <div className="error-box" style={{ margin: 16 }}>{q.error.message}</div>;
  if (!q.data) return null;
  const c = q.data;
  return (
    <>
      <div className="row" style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
        <Link to="/messages" className="btn ghost icon menu-btn" aria-label="Back"><Icon name="chevL" /></Link>
        <div style={{ minWidth: 0 }}>
          <b>{c.title || c.members.filter((m) => m.id !== user.id).map((m) => m.name).join(', ')}</b>
          <div className="tiny faint">{c.members.map((m) => `${m.name} (${m.role})`).join(' · ')}</div>
        </div>
      </div>
      <div className="msgs">
        {c.messages.map((m, i) => {
          const mine = m.sender_id === user.id;
          const showName = !mine && (i === 0 || c.messages[i - 1].sender_id !== m.sender_id);
          return (
            <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
              {showName && <div className="tiny faint" style={{ margin: '0 4px 2px' }}>{m.sender_name}</div>}
              <div className={`bubble ${mine ? 'mine' : 'theirs'}`} title={parseUtc(m.created_at).toLocaleString()}>{m.body}</div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="btn primary" disabled={!body.trim()} aria-label="Send"><Icon name="send" size={16} /></button>
      </form>
    </>
  );
}

function NewMessage({ onClose }) {
  const q = useApi('/messages/contacts');
  const [sel, setSel] = useState([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState(null);
  const nav = useNavigate();
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const send = async () => {
    try { const r = await api.post('/messages', { member_ids: sel, title: sel.length > 1 ? title || null : null, body }); onClose(); nav(`/messages/${r.id}`); } catch (e) { setErr(e.message); }
  };
  const people = (q.data || []).filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Modal title="New message" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!sel.length || !body.trim()} onClick={send}>Send</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <input placeholder="Search people" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
          {people.map((p) => (
            <label key={p.id} className="row" style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)', cursor: 'pointer' }}>
              <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
              <span style={{ flex: 1 }}>{p.name}</span><span className="badge">{p.role}</span>
            </label>
          ))}
        </div>
        {sel.length > 1 && <label className="field">Group name (optional)<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Upper weights" /></label>}
        <label className="field">Message<textarea value={body} onChange={(e) => setBody(e.target.value)} /></label>
      </div>
    </Modal>
  );
}
