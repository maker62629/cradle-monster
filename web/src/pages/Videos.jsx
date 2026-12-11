import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Empty, Loader, Modal, fmtBytes, fmtDate, fmtSecs, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { probeFile } from '../media.js';
import { useAuth } from '../auth.jsx';

export default function Videos() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState({ q: '', wrestler_id: params.get('wrestler_id') || '', season: '', competition: '', favorites: false, sort: 'date' });
  const [uploading, setUploading] = useState(params.get('upload') === '1');
  useEffect(() => { if (params.get('upload') || params.get('wrestler_id')) setParams({}, { replace: true }); }, [params, setParams]);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k, String(v)])).toString();
  const q = useApi(`/videos?${qs}`);
  const roster = useApi('/wrestlers');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const canUpload = user.role !== 'parent';

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Film room</div><h1>Video Library</h1><p>Match film organized by wrestler, season and competition.</p></div>
        {canUpload && <button className="btn primary" onClick={() => setUploading(true)}><Icon name="upload" size={16} />Upload video</button>}
      </div>
      <div className="card" style={{ marginBottom: 18, padding: 14 }}>
        <div className="row wrap">
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <input placeholder="Search title, opponent, event…" value={f.q} onChange={set('q')} style={{ width: '100%' }} />
          </div>
          {user.role === 'coach' && (
            <select value={f.wrestler_id} onChange={set('wrestler_id')} aria-label="Wrestler">
              <option value="">All wrestlers</option>
              {(roster.data || []).map((w) => <option key={w.id} value={w.id}>{w.first_name} {w.last_name} ({w.weight_class})</option>)}
            </select>
          )}
          <select value={f.season} onChange={set('season')} aria-label="Season"><option value="">All seasons</option>{(q.data?.facets.seasons || []).map((s) => <option key={s}>{s}</option>)}</select>
          <select value={f.competition} onChange={set('competition')} aria-label="Competition"><option value="">All competitions</option>{(q.data?.facets.competitions || []).map((s) => <option key={s}>{s}</option>)}</select>
          <select value={f.sort} onChange={set('sort')} aria-label="Sort"><option value="date">Match date</option><option value="uploaded">Recently uploaded</option></select>
          <label className="check"><input type="checkbox" checked={f.favorites} onChange={set('favorites')} /><Icon name="star" size={15} />Favorites</label>
        </div>
      </div>
      <Loader q={q}>
        {({ videos }) => videos.length === 0 ? <div className="card"><Empty icon="video" title="No videos found">{canUpload ? 'Upload match film to start building the library.' : 'Videos your coaches share will show up here.'}</Empty></div> : (
          <div className="video-grid">
            {videos.map((v) => (
              <Link key={v.id} to={`/videos/${v.id}`} className="video-card">
                <div className="thumb" style={v.thumbnail_key ? { backgroundImage: `url(/api/videos/${v.id}/thumbnail)` } : undefined}>
                  {!v.thumbnail_key && <Icon name={v.external_url ? 'link' : 'video'} size={34} className="faint" />}
                  <div className="play"><Icon name="play" fill /></div>
                  {v.favorite && <Icon name="star" fill className="fav" />}
                  {v.duration_seconds && <span className="dur">{fmtSecs(v.duration_seconds)}</span>}
                </div>
                <div className="body">
                  <div className="title">{v.title}</div>
                  <div className="small muted">{v.wrestler_name || 'Team'}{v.opponent ? ` vs ${v.opponent}` : ''}</div>
                  <div className="row wrap tiny faint" style={{ gap: 6 }}>
                    <span>{v.competition || 'No event'}{v.match_date ? ` · ${fmtDate(v.match_date, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</span>
                    <span className="spacer" />
                    {v.note_count > 0 && <span className="badge">{v.note_count} notes</span>}
                    {v.analysis_status === 'complete' && <span className="badge blue"><Icon name="sparkles" size={12} />AI</span>}
                    {v.visibility !== 'team' && <span className="badge">{v.visibility === 'coaches' ? 'Coaches' : 'Private'}</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Loader>
      {uploading && <Upload roster={roster.data || []} onClose={() => setUploading(false)} onDone={q.reload} />}
    </>
  );
}

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

function Upload({ roster, onClose, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('file');
  const [f, setF] = useState({ title: '', wrestler_id: user.role === 'wrestler' ? user.wrestler_id : '', opponent: '', competition: '', match_date: new Date().toISOString().slice(0, 10), visibility: 'team', description: '', external_url: '' });
  const [progress, setProgress] = useState(null);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    setErr(null);
    if (mode === 'file' && !file) return setErr('Choose a video file.');
    if (mode === 'link' && !/^https:\/\//.test(f.external_url)) return setErr('Paste a full https:// link (YouTube, Hudl, Vimeo, Google Drive…).');
    const payload = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v != null));
    try {
      if (mode === 'file') {
        delete payload.external_url;
        setProgress(0);
        const { duration, thumbnail } = await probeFile(file);
        if (duration) payload.duration_seconds = duration;
        if (thumbnail) payload.thumbnail = await blobToBase64(thumbnail);
        payload.upload = await api.uploadVideo(file, setProgress);
      }
      const r = await api.post('/videos', payload);
      toast('Video uploaded');
      onDone(); onClose(); nav(`/videos/${r.id}`);
    } catch (e) { setErr(e.message); setProgress(null); }
  };

  return (
    <Modal title="Upload video" onClose={progress === null ? onClose : () => {}} wide footer={<><button className="btn ghost" onClick={onClose} disabled={progress !== null}>Cancel</button><button className="btn primary" onClick={submit} disabled={progress !== null}>{progress !== null ? `Uploading ${Math.round(progress * 100)}%` : 'Upload'}</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <div className="tabs"><button className={mode === 'file' ? 'on' : ''} onClick={() => setMode('file')}>Upload a file</button><button className={mode === 'link' ? 'on' : ''} onClick={() => setMode('link')}>Link (YouTube, Hudl…)</button></div>
        {mode === 'file' ? (
          <label className="card" style={{ borderStyle: 'dashed', textAlign: 'center', cursor: 'pointer', padding: 26 }}>
            <input type="file" accept="video/*" style={{ display: 'none' }} onChange={(e) => { const x = e.target.files[0]; setFile(x); if (x && !f.title) setF({ ...f, title: x.name.replace(/\.[^.]+$/, '') }); }} />
            <Icon name="upload" size={30} className="orange" style={{ margin: '0 auto 8px' }} />
            {file ? <div><b>{file.name}</b><div className="small faint">{fmtBytes(file.size)}</div></div> : <div><b>Choose a video</b><div className="small faint">MP4 or MOV from a phone or camera</div></div>}
          </label>
        ) : (
          <label className="field">Video link<input value={f.external_url} onChange={set('external_url')} placeholder="https://www.youtube.com/watch?v=…" /></label>
        )}
        {progress !== null && <div className="bar"><span style={{ width: `${progress * 100}%` }} /></div>}
        <label className="field">Title<input value={f.title} onChange={set('title')} placeholder="Halvorsen vs Kerr – Mill Creek Dual" /></label>
        <div className="two">
          {user.role === 'coach' ? (
            <label className="field">Wrestler<select value={f.wrestler_id} onChange={set('wrestler_id')}><option value="">Team / no specific wrestler</option>{roster.map((w) => <option key={w.id} value={w.id}>{w.first_name} {w.last_name} ({w.weight_class})</option>)}</select></label>
          ) : <label className="field">Wrestler<input disabled value={user.name} /></label>}
          <label className="field">Opponent<input value={f.opponent} onChange={set('opponent')} placeholder="Name (School)" /></label>
        </div>
        <div className="three">
          <label className="field">Competition<input value={f.competition} onChange={set('competition')} placeholder="Hawk Invitational" /></label>
          <label className="field">Match date<input type="date" value={f.match_date} onChange={set('match_date')} /></label>
          <label className="field">Who can see it<select value={f.visibility} onChange={set('visibility')}><option value="team">Team (+ that wrestler's family)</option><option value="coaches">Coaches only</option><option value="private">Only me + coaches</option></select></label>
        </div>
      </div>
    </Modal>
  );
}
