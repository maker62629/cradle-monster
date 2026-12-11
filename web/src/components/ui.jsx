import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../api.js';

// ---------- data hook ----------
export function useApi(url, deps = []) {
  const [state, set] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!url) return;
    const n = ++seq.current;
    set((s) => ({ ...s, loading: true }));
    api.get(url).then(
      (data) => n === seq.current && set({ data, error: null, loading: false }),
      (error) => n === seq.current && set({ data: null, error, loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

// ---------- toast ----------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null);
  const t = useRef();
  const show = useCallback((m) => { setMsg(m); clearTimeout(t.current); t.current = setTimeout(() => setMsg(null), 4200); }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- primitives ----------
export function Spinner() { return <div className="spinner" aria-label="Loading" />; }

export function Loader({ q, children }) {
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <div className="error-box">{q.error.message}</div>;
  return children(q.data);
}

export function Empty({ icon = 'clipboard', title, children }) {
  return (
    <div className="empty">
      <Icon name={icon} size={38} />
      <div style={{ fontWeight: 700, color: 'var(--text-2)' }}>{title}</div>
      {children && <div className="small" style={{ marginTop: 4 }}>{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Avatar({ name = '?', size, orange }) {
  const initials = name.replace(/^Coach\s+/, '').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return <div className={`avatar ${size || ''} ${orange ? 'orange' : ''}`}>{initials}</div>;
}

export function Stat({ label, value, delta, icon, hero }) {
  return (
    <div className={`card stat ${hero ? 'hero' : ''}`}>
      {icon && <div className="icon"><Icon name={icon} /></div>}
      <div className="label">{label}</div>
      <div className="value mono">{value}</div>
      {delta && <div className="delta">{delta}</div>}
    </div>
  );
}

export function WLBar({ wins, losses }) {
  const t = wins + losses || 1;
  return <div className="wl-bar"><div className="w" style={{ width: `${(wins / t) * 100}%` }} /><div className="l" style={{ width: `${(losses / t) * 100}%` }} /></div>;
}

// ---------- formatting ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Server stores local times as 'YYYY-MM-DD HH:MM' and UTC timestamps as 'YYYY-MM-DD HH:MM:SS'. */
export const parseLocal = (s) => new Date(s.replace(' ', 'T'));
export const parseUtc = (s) => new Date(s.replace(' ', 'T') + 'Z');
export function fmtTime(s) {
  const d = parseLocal(s);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
export function fmtDate(s, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return (s.length <= 10 ? new Date(`${s}T12:00`) : parseLocal(s)).toLocaleDateString([], opts);
}
export function ago(utc) {
  const sec = (Date.now() - parseUtc(utc).getTime()) / 1000;
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}d ago`;
  return parseUtc(utc).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
export function DateChip({ s }) {
  const d = s.length <= 10 ? new Date(`${s}T12:00`) : parseLocal(s);
  return <div className="date-chip"><div className="m">{MONTHS[d.getMonth()]}</div><div className="d">{d.getDate()}</div></div>;
}
export const fmtSecs = (t) => {
  t = Math.max(0, Math.floor(t || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
export const fmtBytes = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.round((b || 0) / 1e3)} KB`);

export const EVENT_TYPES = {
  practice: { label: 'Practice', color: '#8a8a96' },
  match: { label: 'Match / Dual', color: '#ff6b00' },
  tournament: { label: 'Tournament', color: '#ffc23d' },
  meeting: { label: 'Team meeting', color: '#4da3ff' },
  fundraiser: { label: 'Fundraiser', color: '#2fd17a' },
  special: { label: 'Special event', color: '#c77dff' },
  deadline: { label: 'Deadline', color: '#ff4d5e' },
};

export const METHODS = { DEC: 'Decision', MD: 'Major decision', TF: 'Tech fall', FALL: 'Fall (pin)', FOR: 'Forfeit', DQ: 'Disqualification', INJ: 'Injury default' };

export const TAGS = {
  note: { label: 'Note', color: '#b4b4bd' },
  takedown: { label: 'Takedown', color: '#2fd17a' },
  escape: { label: 'Escape', color: '#4da3ff' },
  reversal: { label: 'Reversal', color: '#c77dff' },
  near_fall: { label: 'Near fall', color: '#ffc23d' },
  pin: { label: 'Pin', color: '#ff6b00' },
  mistake: { label: 'Mistake', color: '#ff4d5e' },
  opportunity: { label: 'Missed opportunity', color: '#ff9f43' },
  strength: { label: 'Strength', color: '#38e1c4' },
  other: { label: 'Other', color: '#8a8a96' },
};
