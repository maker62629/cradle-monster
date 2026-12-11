import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar, Empty, Loader, Modal, TAGS, ago, fmtDate, fmtSecs, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { captureFrames } from '../media.js';
import { useAuth } from '../auth.jsx';

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];

function youtubeEmbed(url) {
  const m = url.match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export default function VideoDetail() {
  const { id } = useParams();
  const q = useApi(`/videos/${id}`);
  return <Loader q={q}>{(v) => <Detail v={v} reload={q.reload} />}</Loader>;
}

function Detail({ v, reload }) {
  const { user } = useAuth();
  const coach = user.role === 'coach';
  const toast = useToast();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const ref = useRef();
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(v.duration_seconds || 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [filter, setFilter] = useState('all');
  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const embed = v.external_url ? youtubeEmbed(v.external_url) : null;

  const seek = useCallback((s) => { if (ref.current) { ref.current.currentTime = Math.max(0, s); setT(ref.current.currentTime); } }, []);
  useEffect(() => { const s = Number(params.get('t')); if (s && ref.current) ref.current.addEventListener('loadedmetadata', () => seek(s), { once: true }); }, [params, seek]);
  useEffect(() => {
    const k = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || !ref.current) return;
      if (e.key === ' ') { e.preventDefault(); ref.current.paused ? ref.current.play() : ref.current.pause(); }
      if (e.key === 'ArrowLeft') seek(ref.current.currentTime - (e.shiftKey ? 1 / 30 : 5));
      if (e.key === 'ArrowRight') seek(ref.current.currentTime + (e.shiftKey ? 1 / 30 : 5));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [seek]);

  const notes = v.notes.filter((n) => filter === 'all' || (filter === 'ai' ? n.source === 'ai' : n.tag === filter));
  const fav = async () => { await api.post(`/videos/${v.id}/favorite`, { favorite: !v.favorite }); reload(); };
  const del = async () => { if (confirm('Delete this video and all its notes? This cannot be undone.')) { await api.del(`/videos/${v.id}`); toast('Video deleted'); nav('/videos'); } };

  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <Link to="/videos" className="kicker" style={{ display: 'inline-block' }}>← Video Library</Link>
          <h1 style={{ fontSize: 28 }}>{v.title}</h1>
          <p>
            {v.wrestler_id ? <Link to={`/wrestlers/${v.wrestler_id}`} className="orange">{v.wrestler_name}</Link> : 'Team video'}
            {v.opponent && ` vs ${v.opponent}`}{v.competition && ` · ${v.competition}`}{v.match_date && ` · ${fmtDate(v.match_date, { month: 'long', day: 'numeric', year: 'numeric' })}`}
          </p>
        </div>
        <div className="row wrap">
          <button className="btn" onClick={fav}><Icon name="star" size={16} fill={v.favorite} className={v.favorite ? 'orange' : ''} />{v.favorite ? 'Saved' : 'Save'}</button>
          {user.role !== 'parent' && <button className="btn" onClick={() => setSharing(true)}><Icon name="share" size={16} />Share</button>}
          {v.canEdit && <button className="btn" onClick={() => setEditing(true)}><Icon name="edit" size={16} />Edit</button>}
          {v.canEdit && <button className="btn ghost danger" onClick={del} aria-label="Delete video"><Icon name="trash" size={16} /></button>}
        </div>
      </div>

      <div className="grid g-main">
        <div className="stack" style={{ gap: 18 }}>
          <div className="player-wrap">
            {v.storage_key ? (
              <video ref={ref} src={`/api/videos/${v.id}/stream`} playsInline preload="metadata" onClick={() => (ref.current.paused ? ref.current.play() : ref.current.pause())}
                onTimeUpdate={(e) => setT(e.target.currentTime)} onLoadedMetadata={(e) => setDur(e.target.duration)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            ) : embed ? (
              <iframe src={embed} title={v.title} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
            ) : (
              <div style={{ aspectRatio: '16/9', display: 'grid', placeItems: 'center', padding: 20, textAlign: 'center' }}>
                <div><Icon name="link" size={36} className="orange" style={{ margin: '0 auto 10px' }} /><a href={v.external_url} target="_blank" rel="noreferrer" className="btn primary">Open video in a new tab</a><div className="small faint" style={{ marginTop: 8 }}>Linked videos play on their own site. Add notes with a manual timestamp.</div></div>
              </div>
            )}
            {v.storage_key && (
              <>
                <div className="controls">
                  <button className="btn sm icon" onClick={() => (playing ? ref.current.pause() : ref.current.play())} aria-label={playing ? 'Pause' : 'Play'}><Icon name={playing ? 'pause' : 'play'} size={16} fill /></button>
                  <button className="btn sm" onClick={() => seek(t - 5)} title="Back 5s (←)"><Icon name="back" size={14} />5s</button>
                  <button className="btn sm" onClick={() => seek(t - 1 / 30)} title="Previous frame (Shift+←)">‹ Frame</button>
                  <button className="btn sm" onClick={() => seek(t + 1 / 30)} title="Next frame (Shift+→)">Frame ›</button>
                  <button className="btn sm" onClick={() => seek(t + 5)} title="Forward 5s (→)">5s<Icon name="fwd" size={14} /></button>
                  <span className="mono small" style={{ marginLeft: 6 }}>{fmtSecs(t)} / {fmtSecs(dur)}</span>
                  <span className="spacer" />
                  <div className="tabs">{SPEEDS.map((s) => <button key={s} className={speed === s ? 'on' : ''} onClick={() => { ref.current.playbackRate = s; setSpeed(s); }} style={{ padding: '3px 8px' }}>{s}×</button>)}</div>
                </div>
                <Timeline t={t} dur={dur} notes={v.notes} onSeek={seek} />
              </>
            )}
          </div>

          <AnalysisPanel v={v} reload={reload} onSeek={seek} canRun={v.canEdit || user.wrestler_id === v.wrestler_id} />

          {v.description && <div className="card"><h3 style={{ marginBottom: 6 }}>About this video</h3><p className="muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{v.description}</p></div>}
        </div>

        <div className="stack" style={{ gap: 18 }}>
          {user.role !== 'parent' && <AddNote v={v} t={v.storage_key ? t : null} coach={coach} onAdded={reload} />}
          <div className="card">
            <div className="card-head">
              <h2>Notes &amp; tags ({v.notes.length})</h2>
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter notes" style={{ padding: '5px 8px' }}>
                <option value="all">All</option><option value="ai">AI only</option>
                {Object.entries(TAGS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
              </select>
            </div>
            {notes.length === 0 ? <Empty title="No notes yet">{user.role !== 'parent' ? 'Pause on a moment and add a note.' : ''}</Empty> : notes.map((n) => (
              <div key={n.id} className={`note-item ${n.source === 'ai' ? 'ai' : ''}`} onClick={() => seek(n.t_seconds)}>
                <span className="ts">{fmtSecs(n.t_seconds)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className="badge" style={{ background: `${TAGS[n.tag]?.color || '#888'}22`, color: TAGS[n.tag]?.color }}>{TAGS[n.tag]?.label || n.tag}</span>
                    <span className="tiny faint">{n.source === 'ai' ? 'AI draft' : n.author_name}{n.coaches_only ? ' · coaches only' : ''}</span>
                  </div>
                  <div className="small" style={{ marginTop: 3 }}>{n.body}</div>
                </div>
                {(coach || n.author_id === user.id) && (
                  <button className="btn ghost sm" onClick={async (e) => { e.stopPropagation(); await api.del(`/videos/${v.id}/notes/${n.id}`); reload(); }} aria-label="Delete note"><Icon name="x" size={14} /></button>
                )}
              </div>
            ))}
          </div>
          <div className="card small muted">
            <div className="row"><Avatar name={v.uploader_name || '?'} /><div>Uploaded by <b style={{ color: 'var(--text)' }}>{v.uploader_name}</b><div className="tiny faint">{ago(v.created_at)}{v.shares.length ? ` · shared with ${v.shares.map((s) => s.name).join(', ')}` : ''}</div></div></div>
            <div className="tiny faint" style={{ marginTop: 10 }}>Keyboard: Space play/pause · ← → 5 seconds · Shift + ← → one frame</div>
          </div>
        </div>
      </div>
      {sharing && <ShareModal v={v} onClose={() => setSharing(false)} onDone={reload} />}
      {editing && <EditVideo v={v} onClose={() => setEditing(false)} onDone={reload} />}
    </>
  );
}

function Timeline({ t, dur, notes, onSeek }) {
  const ref = useRef();
  if (!dur) return null;
  const click = (e) => { const r = ref.current.getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * dur); };
  return (
    <div className="timeline" ref={ref} onClick={click} role="slider" aria-label="Video position" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={t}>
      <div className="track" />
      <div className="progress" style={{ width: `${(t / dur) * 100}%` }} />
      {notes.map((n) => (
        <div key={n.id} className="marker" title={`${fmtSecs(n.t_seconds)} ${TAGS[n.tag]?.label || n.tag}: ${n.body}`} style={{ left: `${(n.t_seconds / dur) * 100}%`, background: TAGS[n.tag]?.color || '#888' }} onClick={(e) => { e.stopPropagation(); onSeek(n.t_seconds); }} />
      ))}
    </div>
  );
}

function AddNote({ v, t, coach, onAdded }) {
  const [body, setBody] = useState('');
  const [tag, setTag] = useState('note');
  const [manual, setManual] = useState('0:00');
  const [coachesOnly, setCoachesOnly] = useState(false);
  const toast = useToast();
  const at = t ?? (() => { const [m, s] = manual.split(':').map(Number); return (m || 0) * 60 + (s || 0); })();
  const add = async (e) => {
    e.preventDefault();
    try { await api.post(`/videos/${v.id}/notes`, { t_seconds: at, body, tag, coaches_only: coachesOnly }); setBody(''); onAdded(); } catch (err) { toast(err.message); }
  };
  return (
    <form className="card form" onSubmit={add}>
      <div className="row"><h2 style={{ fontSize: 17 }}>Add note at</h2>{t !== null ? <span className="ts" style={{ fontSize: 17 }}>{fmtSecs(at)}</span> : <input value={manual} onChange={(e) => setManual(e.target.value)} style={{ width: 70 }} aria-label="Timestamp m:ss" />}</div>
      <div className="row wrap" style={{ gap: 6 }}>
        {Object.entries(TAGS).filter(([k]) => k !== 'other').map(([k, x]) => (
          <button type="button" key={k} className="badge" onClick={() => setTag(k)} style={{ cursor: 'pointer', border: `1px solid ${tag === k ? x.color : 'transparent'}`, background: tag === k ? `${x.color}26` : undefined, color: tag === k ? x.color : undefined }}>{x.label}</button>
        ))}
      </div>
      <textarea placeholder={coach ? 'What should they see here?' : 'Question or note for your coach…'} value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 70 }} />
      <div className="row">
        {coach && <label className="check small"><input type="checkbox" checked={coachesOnly} onChange={(e) => setCoachesOnly(e.target.checked)} />Coaches only</label>}
        <span className="spacer" /><button className="btn primary sm" disabled={!body.trim()}>Add note</button>
      </div>
    </form>
  );
}

function AnalysisPanel({ v, reload, onSeek, canRun }) {
  const latest = v.analyses[0];
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const running = latest && ['queued', 'running'].includes(latest.status);
  useEffect(() => { if (!running) return; const t = setInterval(reload, 4000); return () => clearInterval(t); }, [running, reload]);

  const run = async () => {
    setErr(null);
    try {
      setBusy('Capturing frames from the video…');
      const { frames, duration } = await captureFrames(`/api/videos/${v.id}/stream`, v.ai.frames, (p) => setBusy(`Capturing frames… ${Math.round(p * 100)}%`));
      setBusy('AI is reviewing the match (about a minute)…');
      await api.post(`/videos/${v.id}/analyze`, { hint, frames, duration });
      reload();
    } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };

  return (
    <div className="card">
      <div className="card-head">
        <div className="row"><Icon name="sparkles" className="orange" /><h2>AI match breakdown</h2></div>
        {v.ai.enabled ? <span className="badge green">Connected · {v.ai.model}</span> : <span className="badge yellow">Not connected</span>}
      </div>

      {!v.ai.enabled && (
        <div className="info-box small">
          <b>AI analysis needs an outside AI service and is switched off.</b> Nothing below is generated until it's connected. An admin adds an Anthropic API key on the server (see Integrations). Each breakdown then costs a few cents to about a quarter, depending on the model.
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>{v.ai.requirements.map((r) => <li key={r.item}>{r.met ? '✓' : '✗'} {r.item}</li>)}</ul>
        </div>
      )}

      {v.ai.enabled && !v.storage_key && <div className="small faint">AI breakdowns work on uploaded videos, not links.</div>}

      {v.ai.enabled && v.storage_key && canRun && !running && (
        <div className="form" style={{ marginBottom: latest ? 16 : 0 }}>
          <label className="field">How to spot our wrestler (helps accuracy)<input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Orange singlet, starts on the left" /></label>
          <div className="row"><span className="tiny faint">Sends {v.ai.frames} still frames to {v.ai.providerLabel}. Results are drafts for a coach to review.</span><span className="spacer" />
            <button className="btn primary" onClick={run} disabled={!!busy}><Icon name="sparkles" size={16} />{busy || (latest ? 'Run again' : 'Run AI breakdown')}</button></div>
          {err && <div className="error-box">{err}</div>}
        </div>
      )}

      {running && <div className="row small"><div className="spinner" style={{ margin: 0, width: 18, height: 18, borderWidth: 2 }} />Analyzing… this usually takes under a minute.</div>}
      {latest?.status === 'failed' && <div className="error-box small">Last analysis failed: {latest.error}</div>}
      {latest?.status === 'complete' && latest.result && <AnalysisResult a={latest} onSeek={onSeek} />}
      {!latest && v.ai.enabled && !canRun && <div className="small faint">No breakdown yet.</div>}
    </div>
  );
}

function AnalysisResult({ a, onSeek }) {
  const r = a.result;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="tiny faint">AI draft · {a.model} · {a.frames_used} frames · {ago(a.completed_at)}. Review before sharing.</div>
      <p style={{ margin: 0 }}>{r.summary}</p>
      <div className="grid g2">
        <div><h3 className="green" style={{ marginBottom: 6 }}>Strengths</h3><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{r.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
        <div><h3 className="red" style={{ marginBottom: 6 }}>Work on</h3><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{r.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Key moments</h3>
        {r.events.map((e, i) => (
          <div key={i} className="note-item ai" onClick={() => onSeek(e.t_seconds)}>
            <span className="ts">{fmtSecs(e.t_seconds)}</span>
            <div style={{ flex: 1 }}><span className="badge" style={{ color: TAGS[e.type]?.color }}>{TAGS[e.type]?.label || e.type}</span> <span className="tiny faint">{e.who} · {e.confidence} confidence</span><div className="small">{e.description}</div></div>
          </div>
        ))}
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Coaching recommendations</h3>
        {r.recommendations.map((x, i) => (
          <div key={i} className="list-item small" style={{ alignItems: 'flex-start' }}>
            <Icon name="target" size={16} className="orange" />
            <div><b>{x.title}</b><div className="muted">{x.detail}</div><div className="tiny" style={{ marginTop: 3 }}><span className="orange">Drill:</span> {x.drill}</div></div>
          </div>
        ))}
      </div>
      <div className="tiny faint">{r.visibility_note}</div>
    </div>
  );
}

function ShareModal({ v, onClose, onDone }) {
  const q = useApi('/messages/contacts');
  const [sel, setSel] = useState([]);
  const toast = useToast();
  const people = (q.data || []).filter((p) => p.role !== 'parent');
  return (
    <Modal title="Share video" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!sel.length} onClick={async () => { const r = await api.post(`/videos/${v.id}/share`, { user_ids: sel }); toast(`Shared with ${r.shared}`); onDone(); onClose(); }}>Share</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>They'll get a notification and can watch it even if the video is private.</p>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {people.map((p) => (
          <label key={p.id} className="row" style={{ padding: '7px 4px', cursor: 'pointer' }}>
            <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel(sel.includes(p.id) ? sel.filter((x) => x !== p.id) : [...sel, p.id])} />
            <span style={{ flex: 1 }}>{p.name}</span><span className="badge">{p.role}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

function EditVideo({ v, onClose, onDone }) {
  const roster = useApi('/wrestlers');
  const { user } = useAuth();
  const [f, setF] = useState({ title: v.title, description: v.description || '', wrestler_id: v.wrestler_id || '', opponent: v.opponent || '', competition: v.competition || '', match_date: v.match_date || '', season: v.season || '', visibility: v.visibility });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Edit video details" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { await api.patch(`/videos/${v.id}`, f); onDone(); onClose(); }}>Save</button></>}>
      <div className="form">
        <label className="field">Title<input value={f.title} onChange={set('title')} /></label>
        <div className="two">
          {user.role === 'coach' && <label className="field">Wrestler<select value={f.wrestler_id} onChange={set('wrestler_id')}><option value="">Team</option>{(roster.data || []).map((w) => <option key={w.id} value={w.id}>{w.first_name} {w.last_name}</option>)}</select></label>}
          <label className="field">Opponent<input value={f.opponent} onChange={set('opponent')} /></label>
        </div>
        <div className="three">
          <label className="field">Competition<input value={f.competition} onChange={set('competition')} /></label>
          <label className="field">Match date<input type="date" value={f.match_date} onChange={set('match_date')} /></label>
          <label className="field">Season<input value={f.season} onChange={set('season')} placeholder="2026-27" /></label>
        </div>
        <label className="field">Who can see it<select value={f.visibility} onChange={set('visibility')}><option value="team">Team (+ that wrestler's family)</option><option value="coaches">Coaches only</option><option value="private">Only uploader + coaches</option></select></label>
        <label className="field">Description<textarea value={f.description} onChange={set('description')} /></label>
      </div>
    </Modal>
  );
}
