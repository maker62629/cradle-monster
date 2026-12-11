import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { EVENT_TYPES, Empty, Modal, fmtDate, fmtTime, parseLocal, useApi, useToast } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const p2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = (d) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -d.getDay());
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Calendar() {
  const { user } = useAuth();
  const coach = user.role === 'coach';
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(window.innerWidth < 700 ? 'day' : 'month');
  const [cursor, setCursor] = useState(() => (params.get('date') ? new Date(`${params.get('date')}T12:00`) : new Date()));
  const [hidePractice, setHidePractice] = useState(false);
  const [open, setOpen] = useState(null); // event being viewed
  const [editing, setEditing] = useState(params.get('new') === '1' ? {} : null);
  const [feed, setFeed] = useState(false);
  useEffect(() => { if (params.get('new') || params.get('date')) { if (params.get('date')) setView('day'); setParams({}, { replace: true }); } }, [params, setParams]);

  const range = useMemo(() => {
    if (view === 'month') {
      const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const start = startOfWeek(first);
      return { start, end: addDays(start, 42) };
    }
    if (view === 'week') { const s = startOfWeek(cursor); return { start: s, end: addDays(s, 7) }; }
    const s = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    return { start: s, end: addDays(s, 1) };
  }, [view, cursor]);

  const q = useApi(`/events?from=${ymd(range.start)}&to=${ymd(range.end)}`);
  const events = (q.data || []).filter((e) => !hidePractice || e.type !== 'practice');
  const byDay = useMemo(() => {
    const m = {};
    for (const e of events) (m[e.starts_at.slice(0, 10)] ||= []).push(e);
    return m;
  }, [events]);

  const step = (dir) => {
    if (view === 'month') setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
    else setCursor(addDays(cursor, dir * (view === 'week' ? 7 : 1)));
  };
  const title = view === 'month'
    ? cursor.toLocaleDateString([], { month: 'long', year: 'numeric' })
    : view === 'week' ? `Week of ${range.start.toLocaleDateString([], { month: 'short', day: 'numeric' })}` : cursor.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Schedule</div><h1>{title}</h1></div>
        <div className="row wrap">
          <div className="row" style={{ gap: 4 }}>
            <button className="btn icon" onClick={() => step(-1)} aria-label="Previous"><Icon name="chevL" /></button>
            <button className="btn" onClick={() => setCursor(new Date())}>Today</button>
            <button className="btn icon" onClick={() => step(1)} aria-label="Next"><Icon name="chevR" /></button>
          </div>
          <div className="tabs">{['month', 'week', 'day'].map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)} style={{ textTransform: 'capitalize' }}>{v}</button>)}</div>
          <button className="btn" onClick={() => setFeed(true)}><Icon name="link" size={16} />Subscribe</button>
          {coach && <button className="btn primary" onClick={() => setEditing({ starts_at: `${ymd(cursor)} 15:30` })}><Icon name="plus" size={16} />Add event</button>}
        </div>
      </div>

      <div className="row wrap" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <div className="legend">{Object.entries(EVENT_TYPES).map(([k, t]) => <span key={k} className="row" style={{ gap: 6 }}><span className="dot" style={{ background: t.color }} />{t.label}</span>)}</div>
        <label className="check small"><input type="checkbox" checked={hidePractice} onChange={(e) => setHidePractice(e.target.checked)} />Hide practices</label>
      </div>

      {view === 'month' && <Month range={range} cursor={cursor} byDay={byDay} onDay={(d) => { setCursor(d); setView('day'); }} onEvent={setOpen} />}
      {view === 'week' && <Week range={range} byDay={byDay} onEvent={setOpen} />}
      {view === 'day' && <Day day={cursor} events={byDay[ymd(cursor)] || []} onEvent={setOpen} />}

      {open && <EventView e={open} coach={coach} onClose={() => setOpen(null)} onEdit={() => { setEditing(open); setOpen(null); }} onDeleted={() => { setOpen(null); q.reload(); }} />}
      {editing && <EventForm initial={editing} onClose={() => setEditing(null)} onSaved={q.reload} />}
      {feed && <FeedModal onClose={() => setFeed(false)} coach={coach} />}
    </>
  );
}

function Month({ range, cursor, byDay, onDay, onEvent }) {
  const today = ymd(new Date());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(range.start, i));
  return (
    <div className="cal">
      {DOW.map((d) => <div key={d} className="dow">{d}</div>)}
      {cells.map((d) => {
        const k = ymd(d);
        const evs = byDay[k] || [];
        return (
          <div key={k} className={`cell ${d.getMonth() !== cursor.getMonth() ? 'other' : ''} ${k === today ? 'today' : ''}`} onClick={() => onDay(d)}>
            <div className="num">{d.getDate()}</div>
            {evs.slice(0, 3).map((e) => (
              <div key={e.id} className="ev" style={{ borderColor: EVENT_TYPES[e.type].color }} onClick={(x) => { x.stopPropagation(); onEvent(e); }} title={e.title}>
                {!e.all_day && <span className="faint">{fmtTime(e.starts_at).replace(':00', '')} </span>}{e.title}
              </div>
            ))}
            {evs.length > 3 && <div className="tiny faint">+{evs.length - 3} more</div>}
          </div>
        );
      })}
    </div>
  );
}

const H0 = 6, H1 = 22, ROW = 44;
function Week({ range, byDay, onEvent }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(range.start, i));
  const today = ymd(new Date());
  return (
    <div className="table-wrap">
      <div className="week" style={{ minWidth: 720 }}>
        <div className="hcol"><div className="head" />{Array.from({ length: H1 - H0 }, (_, i) => <div key={i} className="hour">{((H0 + i - 1) % 12) + 1}{H0 + i < 12 ? 'a' : 'p'}</div>)}</div>
        {days.map((d) => {
          const evs = byDay[ymd(d)] || [];
          return (
            <div key={ymd(d)} className="daycol">
              <div className="head"><div className="tiny faint">{DOW[d.getDay()]}</div><div style={{ fontWeight: 800, color: ymd(d) === today ? 'var(--orange)' : undefined }}>{d.getDate()}</div></div>
              <div style={{ position: 'relative' }}>
                {Array.from({ length: H1 - H0 }, (_, i) => <div key={i} className="slot" />)}
                {evs.map((e) => {
                  const s = parseLocal(e.starts_at);
                  const en = e.ends_at ? parseLocal(e.ends_at) : new Date(s.getTime() + 3600e3);
                  const top = e.all_day ? 0 : Math.max(0, (s.getHours() + s.getMinutes() / 60 - H0) * ROW);
                  const h = e.all_day ? 22 : Math.max(22, ((en - s) / 3600e3) * ROW);
                  return (
                    <div key={e.id} className="block" style={{ top, height: h, borderColor: EVENT_TYPES[e.type].color, background: `${EVENT_TYPES[e.type].color}26` }} onClick={() => onEvent(e)}>
                      <b>{e.title}</b>{!e.all_day && <div className="tiny">{fmtTime(e.starts_at)}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Day({ day, events, onEvent }) {
  return (
    <div className="card">
      <h2 style={{ marginBottom: 10 }}>{day.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
      {events.length === 0 ? <Empty icon="calendar" title="Nothing scheduled" /> : events.map((e) => (
        <div key={e.id} className="list-item" style={{ cursor: 'pointer', alignItems: 'flex-start' }} onClick={() => onEvent(e)}>
          <div style={{ width: 4, alignSelf: 'stretch', borderRadius: 4, background: EVENT_TYPES[e.type].color }} />
          <div style={{ minWidth: 90 }} className="small"><b>{e.all_day ? 'All day' : fmtTime(e.starts_at)}</b>{e.ends_at && !e.all_day && <div className="faint">to {fmtTime(e.ends_at)}</div>}</div>
          <div style={{ flex: 1 }}>
            <div className="title" style={{ fontWeight: 700 }}>{e.title}</div>
            <div className="small muted">{EVENT_TYPES[e.type].label}{e.location ? ` · ${e.location}` : ''}</div>
            {e.description && <div className="small" style={{ marginTop: 4 }}>{e.description}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function EventView({ e, coach, onClose, onEdit, onDeleted }) {
  const [att, setAtt] = useState(false);
  const del = async () => { if (confirm(`Delete "${e.title}"?`)) { await api.del(`/events/${e.id}`); onDeleted(); } };
  return (
    <Modal title={e.title} onClose={onClose} footer={coach && <>
      <button className="btn ghost danger" onClick={del}><Icon name="trash" size={16} />Delete</button>
      <div className="spacer" />
      {['practice', 'match', 'tournament', 'meeting'].includes(e.type) && <button className="btn" onClick={() => setAtt(true)}><Icon name="clipboard" size={16} />Attendance</button>}
      <button className="btn primary" onClick={onEdit}><Icon name="edit" size={16} />Edit</button>
    </>}>
      <div className="stack">
        <div className="row"><span className="dot" style={{ background: EVENT_TYPES[e.type].color }} /><b>{EVENT_TYPES[e.type].label}</b>{e.audience !== 'all' && <span className="badge">{e.audience} only</span>}</div>
        <div className="row"><Icon name="clock" size={16} className="faint" />{fmtDate(e.starts_at, { weekday: 'long', month: 'long', day: 'numeric' })}{!e.all_day && ` · ${fmtTime(e.starts_at)}${e.ends_at ? ` – ${fmtTime(e.ends_at)}` : ''}`}</div>
        {e.location && <div className="row"><Icon name="pin" size={16} className="faint" />{e.location}</div>}
        {e.description && <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{e.description}</p>}
      </div>
      {att && <Attendance e={e} onClose={() => setAtt(false)} />}
    </Modal>
  );
}

function Attendance({ e, onClose }) {
  const q = useApi(`/events/${e.id}/attendance`);
  const [st, setSt] = useState({});
  const toast = useToast();
  useEffect(() => { if (q.data) setSt(Object.fromEntries(q.data.map((r) => [r.wrestler_id, r.status || '']))); }, [q.data]);
  const save = async () => { await api.put(`/events/${e.id}/attendance`, { statuses: st }); toast('Attendance saved'); onClose(); };
  const OPTS = ['present', 'late', 'excused', 'absent'];
  return (
    <Modal title={`Attendance · ${e.title}`} onClose={onClose} wide footer={<><button className="btn" onClick={() => setSt(Object.fromEntries(Object.keys(st).map((k) => [k, 'present'])))}>Mark all present</button><div className="spacer" /><button className="btn primary" onClick={save}>Save</button></>}>
      {(q.data || []).map((r) => (
        <div key={r.wrestler_id} className="list-item small">
          <b className="orange mono" style={{ width: 34 }}>{r.weight_class}</b>
          <div style={{ flex: 1 }}>{r.first_name} {r.last_name}</div>
          <div className="tabs">{OPTS.map((o) => <button key={o} className={st[r.wrestler_id] === o ? 'on' : ''} onClick={() => setSt({ ...st, [r.wrestler_id]: st[r.wrestler_id] === o ? '' : o })} style={{ textTransform: 'capitalize', padding: '4px 9px' }}>{o}</button>)}</div>
        </div>
      ))}
    </Modal>
  );
}

function EventForm({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [f, setF] = useState({
    title: '', type: 'practice', location: '', description: '', audience: 'all', all_day: false, repeat_weeks: 0, notify: false, ...initial,
    starts_at: (initial.starts_at || `${ymd(new Date())} 15:30`).replace(' ', 'T'),
    ends_at: (initial.ends_at || '').replace(' ', 'T'),
  });
  const [err, setErr] = useState(null);
  const toast = useToast();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    try {
      const body = { ...f, ends_at: f.ends_at || null, repeat_weeks: Number(f.repeat_weeks) };
      if (isEdit) await api.patch(`/events/${initial.id}`, body); else await api.post('/events', body);
      toast(isEdit ? 'Event updated' : 'Event added'); onSaved(); onClose();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={isEdit ? 'Edit event' : 'New event'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form">
        {err && <div className="error-box">{err}</div>}
        <label className="field">Title<input value={f.title} onChange={set('title')} autoFocus placeholder="Dual vs Cedar Ridge" /></label>
        <div className="two">
          <label className="field">Type<select value={f.type} onChange={set('type')}>{Object.entries(EVENT_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select></label>
          <label className="field">Who sees it<select value={f.audience} onChange={set('audience')}><option value="all">Everyone</option><option value="wrestlers">Wrestlers + coaches</option><option value="parents">Parents + coaches</option><option value="coaches">Coaches only</option></select></label>
        </div>
        <label className="check"><input type="checkbox" checked={!!f.all_day} onChange={set('all_day')} />All day</label>
        <div className="two">
          <label className="field">Starts<input type={f.all_day ? 'date' : 'datetime-local'} value={f.all_day ? f.starts_at.slice(0, 10) : f.starts_at} onChange={(e) => setF({ ...f, starts_at: f.all_day ? `${e.target.value}T00:00` : e.target.value })} /></label>
          {!f.all_day && <label className="field">Ends<input type="datetime-local" value={f.ends_at} onChange={set('ends_at')} /></label>}
        </div>
        <label className="field">Location<input value={f.location || ''} onChange={set('location')} /></label>
        <label className="field">Details<textarea value={f.description || ''} onChange={set('description')} /></label>
        {!isEdit && (
          <div className="two">
            <label className="field">Repeat weekly for<select value={f.repeat_weeks} onChange={set('repeat_weeks')}>{[0, 1, 2, 3, 4, 6, 8, 10, 12, 16].map((n) => <option key={n} value={n}>{n === 0 ? 'Does not repeat' : `${n} more weeks`}</option>)}</select></label>
            <label className="check" style={{ alignSelf: 'end', paddingBottom: 10 }}><input type="checkbox" checked={f.notify} onChange={set('notify')} />Notify the team now</label>
          </div>
        )}
      </div>
    </Modal>
  );
}

function FeedModal({ onClose, coach }) {
  const q = useApi('/events/feed-url');
  const toast = useToast();
  const [path, setPath] = useState(null);
  const url = q.data ? `${window.location.origin}${path || q.data.path}` : '';
  return (
    <Modal title="Subscribe on your phone" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Add the team calendar to Google Calendar, Apple Calendar or Outlook. It updates on its own.</p>
      <div className="row"><input readOnly value={url} style={{ flex: 1 }} onFocus={(e) => e.target.select()} /><button className="btn" onClick={() => { navigator.clipboard.writeText(url); toast('Link copied'); }}>Copy</button></div>
      <ul className="small muted">
        <li><b>iPhone:</b> Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar.</li>
        <li><b>Google Calendar:</b> Other calendars → + → From URL.</li>
        <li><b>Outlook:</b> Add calendar → Subscribe from web.</li>
      </ul>
      <div className="tiny faint">Coaches-only events are never included. Anyone with this link can see the schedule.</div>
      {coach && <button className="btn sm" style={{ marginTop: 12 }} onClick={async () => { const r = await api.post('/events/feed-url/rotate'); setPath(r.path); toast('New link created. The old link stops working.'); }}>Reset link</button>}
    </Modal>
  );
}
