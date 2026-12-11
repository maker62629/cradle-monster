import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { Avatar, ago } from './ui.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const NAV = [
  { to: '/', icon: 'home', label: 'Dashboard', end: true },
  { to: '/calendar', icon: 'calendar', label: 'Calendar' },
  { to: '/announcements', icon: 'megaphone', label: 'Announcements' },
  { to: '/messages', icon: 'chat', label: 'Messages', badge: 'messages' },
  { section: 'Team' },
  { to: '/roster', icon: 'users', label: 'Roster' },
  { to: '/videos', icon: 'video', label: 'Video Library' },
  { to: '/stats', icon: 'chart', label: 'Team Stats' },
  { to: '/tools', icon: 'clock', label: 'Mat-side Tools' },
  { section: 'Admin', coach: true },
  { to: '/admin/users', icon: 'shield', label: 'Accounts', coach: true },
  { to: '/admin/integrations', icon: 'plug', label: 'Integrations', coach: true },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState({ messages: 0, notifications: 0 });
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  useEffect(() => {
    let alive = true;
    const poll = () =>
      Promise.all([api.get('/notifications'), api.get('/messages')]).then(([n, m]) => {
        if (alive) setCounts({ notifications: n.unread, messages: m.reduce((a, c) => a + c.unread, 0), items: n.items });
      }).catch(() => {});
    poll();
    const t = setInterval(poll, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [loc.pathname]);

  const myProfile = user.role === 'wrestler' && user.wrestler_id ? `/wrestlers/${user.wrestler_id}` : null;
  const items = NAV.filter((n) => !n.coach || user.role === 'coach');

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Link to="/" className="brand">
          <img src="/hawk-orange.svg" alt="" />
          <div>
            <div className="name">Cradle<span>Monster</span></div>
            <div className="sub">Grafton Wrestling</div>
          </div>
        </Link>
        <nav className="nav">
          {items.map((n, i) =>
            n.section ? (
              <div className="section" key={i}>{n.section}</div>
            ) : (
              <NavLink key={n.to} to={n.to} end={n.end}>
                <Icon name={n.icon} />
                {n.label}
                {n.badge && counts[n.badge] > 0 && <span className="count">{counts[n.badge]}</span>}
              </NavLink>
            ),
          )}
          {myProfile && <NavLink to={myProfile}><Icon name="user" />My Profile</NavLink>}
          {user.role === 'parent' && user.childrenDetail.map((c) => (
            <NavLink key={c.id} to={`/wrestlers/${c.id}`}><Icon name="user" />{c.first_name}'s Profile</NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link to="/account" className="me">
            <Avatar name={user.name} orange={user.role === 'coach'} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
              <div className="tiny faint" style={{ textTransform: 'capitalize' }}>{user.role}</div>
            </div>
            <button className="btn ghost icon" title="Sign out" onClick={(e) => { e.preventDefault(); logout(); }}><Icon name="logout" /></button>
          </Link>
        </div>
      </aside>
      <div className={`backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
          <GlobalSearch />
          <div className="spacer" />
          {user.role === 'coach' && <Link to="/videos?upload=1" className="btn sm hide-mobile"><Icon name="upload" size={16} />Upload</Link>}
          {user.role === 'coach' && <Link to="/announcements?new=1" className="btn sm primary hide-mobile"><Icon name="megaphone" size={16} />Announce</Link>}
          <Notifications count={counts.notifications} items={counts.items || []} />
        </header>
        <main className="content">
          {user.must_change_password ? <div className="info-box" style={{ marginBottom: 16 }}>You're using a temporary password. <Link to="/account" className="orange">Set your own password</Link>.</div> : null}
          <Outlet />
        </main>
      </div>

      <nav className="mobile-nav">
        {[['/', 'home', 'Home'], ['/calendar', 'calendar', 'Calendar'], ['/videos', 'video', 'Video'], ['/messages', 'chat', 'Messages'], ['/announcements', 'megaphone', 'News']].map(([to, icon, label]) => (
          <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} size={20} />{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}

function Notifications({ count, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  const nav = useNavigate();
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const go = (n) => { api.post('/notifications/read', { id: n.id }); setOpen(false); if (n.link) nav(n.link); };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Notifications">
        <Icon name="bell" size={20} />
        {count > 0 && <span className="pip">{count > 9 ? '9+' : count}</span>}
      </button>
      {open && (
        <div className="dropdown">
          <div className="row" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
            <h3>Notifications</h3><div className="spacer" />
            {count > 0 && <button className="btn ghost sm" onClick={() => api.post('/notifications/read').then(() => setOpen(false))}>Mark all read</button>}
          </div>
          {items.length === 0 && <div className="empty small">You're all caught up.</div>}
          {items.map((n) => (
            <div key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => go(n)} style={{ cursor: 'pointer' }}>
              <Icon name={{ announcement: 'megaphone', message: 'chat', video: 'video', analysis: 'sparkles', reminder: 'clock', event: 'calendar' }[n.type] || 'bell'} className="orange" />
              <div style={{ minWidth: 0 }}>
                <div className="small" style={{ fontWeight: n.read ? 500 : 700 }}>{n.title}</div>
                <div className="tiny faint">{ago(n.created_at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const loc = useLocation();
  useEffect(() => { setQ(''); setRes(null); }, [loc.pathname]);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    const t = setTimeout(() => api.get(`/search?q=${encodeURIComponent(q)}`).then(setRes).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q]);
  const groups = res && [
    ['Wrestlers', res.wrestlers.map((w) => [`/wrestlers/${w.id}`, `${w.first_name} ${w.last_name} · ${w.weight_class}`])],
    ['Videos', res.videos.map((v) => [`/videos/${v.id}`, v.title])],
    ['Events', res.events.map((e) => [`/calendar?date=${e.starts_at.slice(0, 10)}`, e.title])],
    ['Announcements', res.announcements.map((a) => ['/announcements', a.title])],
  ].filter(([, l]) => l.length);
  return (
    <div className="search">
      <Icon name="search" />
      <input placeholder="Search wrestlers, videos, events…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
      {groups && (
        <div className="search-results">
          {groups.length === 0 && <div className="small faint" style={{ padding: 10 }}>No matches.</div>}
          {groups.map(([g, l]) => (
            <div key={g}>
              <div className="grp">{g}</div>
              {l.map(([to, label], i) => <Link key={i} to={to}>{label}</Link>)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
