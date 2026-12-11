import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { DateChip, EVENT_TYPES, Empty, Loader, Stat, WLBar, ago, fmtDate, fmtTime, useApi, METHODS } from '../components/ui.jsx';
import { useAuth } from '../auth.jsx';

export default function Dashboard() {
  const q = useApi('/dashboard');
  const { user } = useAuth();
  return <Loader q={q}>{(d) => (d.role === 'coach' ? <CoachDash d={d} user={user} /> : <FamilyDash d={d} user={user} />)}</Loader>;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Hero({ user, d, children }) {
  const next = d.nextCompetitions[0];
  return (
    <div className="hero-banner">
      <img className="hawk" src="/hawk-white.png" alt="" />
      <div className="kicker">{d.season} season</div>
      <h1>{greeting()}, {user.name.replace(/^Coach\s+/, '').split(' ')[0]}</h1>
      <p className="muted" style={{ margin: '8px 0 0', maxWidth: 620 }}>
        {next ? <>Next up: <b style={{ color: 'var(--text)' }}>{next.title}</b> · {fmtDate(next.starts_at)} at {fmtTime(next.starts_at)}{next.location ? ` · ${next.location}` : ''}</> : 'No competitions on the calendar yet.'}
      </p>
      {children}
    </div>
  );
}

function CoachDash({ d, user }) {
  const t = d.team;
  return (
    <>
      <Hero user={user} d={d}>
        <div className="row wrap" style={{ marginTop: 18, position: 'relative' }}>
          <Link to="/announcements?new=1" className="btn primary"><Icon name="megaphone" size={16} />New announcement</Link>
          <Link to="/calendar?new=1" className="btn"><Icon name="calendar" size={16} />Add event</Link>
          <Link to="/videos?upload=1" className="btn"><Icon name="upload" size={16} />Upload video</Link>
          <Link to="/roster?new=1" className="btn"><Icon name="plus" size={16} />Add wrestler</Link>
          <Link to="/messages" className="btn"><Icon name="chat" size={16} />Messages{d.unreadMessages ? ` (${d.unreadMessages})` : ''}</Link>
        </div>
      </Hero>

      <div className="grid g4" style={{ marginBottom: 18 }}>
        <Stat hero label="Team record" value={`${t.wins}-${t.losses}`} delta={`${t.winPct}% individual win rate`} icon="trophy" />
        <Stat label="Active wrestlers" value={d.counts.wrestlers} delta={`${d.counts.parents} parent accounts`} icon="users" />
        <Stat label="Pins this season" value={t.pins} delta={`${t.bonusRate}% of wins with bonus points`} icon="flame" />
        <Stat label="Match videos" value={d.counts.videos} delta={`${d.counts.videosThisWeek} uploaded this week`} icon="video" />
      </div>

      <div className="grid g-main">
        <div className="stack" style={{ gap: 18 }}>
          <div className="card">
            <div className="card-head"><h2>Top performers</h2><Link className="more" to="/stats">Team stats →</Link></div>
            {d.performers.length === 0 ? <Empty title="No matches recorded yet" /> : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Wrestler</th><th className="num">Wt</th><th className="num">Record</th><th className="num">Pins</th><th style={{ width: '30%' }} className="hide-mobile">W/L</th></tr></thead>
                  <tbody>
                    {d.performers.map((p) => (
                      <tr key={p.id}>
                        <td><Link to={`/wrestlers/${p.id}`} style={{ fontWeight: 650 }}>{p.first_name} {p.last_name}</Link></td>
                        <td className="num">{p.weight_class}</td>
                        <td className="num"><b>{p.wins}-{p.losses}</b></td>
                        <td className="num">{p.pins}</td>
                        <td className="hide-mobile"><WLBar wins={p.wins} losses={p.losses} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h2>Lineup by weight</h2><Link className="more" to="/roster">Roster →</Link></div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 10 }}>
              {d.byWeight.map((w) => (
                <div key={w.weight_class} style={{ background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: 10, padding: 10 }}>
                  <div className="display orange" style={{ fontSize: 22, fontStyle: 'italic' }}>{w.weight_class}</div>
                  <div className="tiny faint">{w.wrestlers} wrestler{w.wrestlers === 1 ? '' : 's'}</div>
                  <div className="small mono" style={{ fontWeight: 700, margin: '4px 0' }}>{w.wins}-{w.losses}</div>
                  <WLBar wins={w.wins} losses={w.losses} />
                </div>
              ))}
            </div>
          </div>

          <RecentVideos videos={d.recentVideos} />
        </div>

        <div className="stack" style={{ gap: 18 }}>
          <Upcoming events={d.upcoming} />
          <AnnouncementsCard items={d.announcements} />
          <div className="card">
            <div className="card-head"><h2>Team activity</h2></div>
            {d.activity.length === 0 ? <Empty title="Nothing yet" /> : d.activity.map((a) => (
              <div key={a.id} className="list-item small">
                <Icon name="activity" size={16} className="orange" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <b>{a.user_name || 'System'}</b> <span className="muted">{a.verb}</span> {a.link ? <Link to={a.link} style={{ fontWeight: 600 }}>{a.subject}</Link> : a.subject}
                </div>
                <span className="tiny faint nowrap">{ago(a.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function FamilyDash({ d, user }) {
  return (
    <>
      <Hero user={user} d={d} />
      {d.wrestlers.length === 0 && <div className="info-box" style={{ marginBottom: 18 }}>Your account isn't linked to a wrestler yet. Ask a coach to link it.</div>}
      {d.wrestlers.map((w) => (
        <div key={w.id} className="card" style={{ marginBottom: 18 }}>
          <div className="card-head">
            <div>
              <div className="kicker" style={{ marginBottom: 2 }}>{w.weight_class} lbs · Grade {w.grade}</div>
              <h2 style={{ fontSize: 24, fontStyle: 'italic' }}>{w.first_name} {w.last_name}</h2>
            </div>
            <Link className="btn sm" to={`/wrestlers/${w.id}`}>Full profile</Link>
          </div>
          <div className="grid g4">
            <Stat hero label="Record" value={`${w.stats.wins}-${w.stats.losses}`} delta={w.stats.streak ? `Streak: ${w.stats.streak}` : 'No matches yet'} />
            <Stat label="Pins" value={w.stats.pins} delta={`${w.stats.bonusRate}% bonus-point wins`} />
            <Stat label="Takedowns" value={w.stats.takedowns} delta={`${w.stats.tdPerMatch} per match`} />
            <Stat label="Win rate" value={`${w.stats.winPct}%`} delta={`${w.stats.matches} matches`} />
          </div>
          <div className="grid g2" style={{ marginTop: 18 }}>
            <div>
              <h3 style={{ marginBottom: 8 }}>Recent matches</h3>
              {w.lastMatches.length === 0 ? <div className="small faint">No matches yet.</div> : w.lastMatches.map((m) => (
                <div key={m.id} className="list-item small">
                  <span className={`wl ${m.result}`}>{m.result}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>vs {m.opponent_name} <span className="faint">({m.opponent_school})</span><div className="tiny faint">{m.event_name} · {fmtDate(m.match_date)}</div></div>
                  <span className="badge">{m.method === 'FALL' ? `Fall ${m.fall_time || ''}` : `${METHODS[m.method]} ${m.score_for}-${m.score_against}`}</span>
                </div>
              ))}
            </div>
            <div>
              <h3 style={{ marginBottom: 8 }}>Current goals</h3>
              {w.goals.length === 0 ? <div className="small faint">No open goals.</div> : w.goals.map((g) => (
                <div key={g.id} className="list-item small"><Icon name="target" size={16} className="orange" /><div style={{ flex: 1 }}>{g.title}</div>{g.target_date && <span className="tiny faint">by {fmtDate(g.target_date, { month: 'short', day: 'numeric' })}</span>}</div>
              ))}
            </div>
          </div>
        </div>
      ))}
      <div className="grid g-main">
        <div className="stack" style={{ gap: 18 }}>
          <AnnouncementsCard items={d.announcements} />
          <RecentVideos videos={d.recentVideos} />
        </div>
        <Upcoming events={d.upcoming} />
      </div>
    </>
  );
}

function Upcoming({ events }) {
  return (
    <div className="card">
      <div className="card-head"><h2>Upcoming</h2><Link className="more" to="/calendar">Calendar →</Link></div>
      {events.length === 0 ? <Empty icon="calendar" title="Nothing scheduled" /> : events.map((e) => (
        <Link key={e.id} to={`/calendar?date=${e.starts_at.slice(0, 10)}`} className="list-item">
          <DateChip s={e.starts_at} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="title" style={{ fontWeight: 650 }}>{e.title}</div>
            <div className="small muted">{e.all_day ? 'All day' : fmtTime(e.starts_at)}{e.location ? ` · ${e.location}` : ''}</div>
          </div>
          <span className="dot" style={{ background: EVENT_TYPES[e.type].color }} title={EVENT_TYPES[e.type].label} />
        </Link>
      ))}
    </div>
  );
}

function AnnouncementsCard({ items }) {
  return (
    <div className="card">
      <div className="card-head"><h2>Announcements</h2><Link className="more" to="/announcements">All →</Link></div>
      {items.length === 0 ? <Empty icon="megaphone" title="No announcements" /> : items.map((a) => (
        <Link key={a.id} to="/announcements" className="list-item" style={{ alignItems: 'flex-start' }}>
          <Icon name={a.priority === 'urgent' ? 'alert' : 'megaphone'} className={a.priority === 'normal' ? 'faint' : a.priority === 'urgent' ? 'red' : 'orange'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="title" style={{ fontWeight: a.is_read ? 600 : 800 }}>{a.title}</span>
              {!a.is_read && <span className="dot" style={{ background: 'var(--orange)' }} />}
            </div>
            <div className="small muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.body}</div>
            <div className="tiny faint">{a.author_name} · {ago(a.created_at)}</div>
          </div>
        </Link>
      ))}
    </div>
  );
}

function RecentVideos({ videos }) {
  return (
    <div className="card">
      <div className="card-head"><h2>Recent film</h2><Link className="more" to="/videos">Library →</Link></div>
      {videos.length === 0 ? <Empty icon="video" title="No videos yet" /> : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
          {videos.map((v) => (
            <Link key={v.id} to={`/videos/${v.id}`} className="video-card">
              <div className="thumb" style={v.thumbnail_key ? { backgroundImage: `url(/api/videos/${v.id}/thumbnail)` } : undefined}><div className="play"><Icon name="play" fill /></div></div>
              <div className="body"><div className="title small">{v.title}</div><div className="tiny faint">{v.competition || 'Video'} · {ago(v.created_at)}</div></div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
