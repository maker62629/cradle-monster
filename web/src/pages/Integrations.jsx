import Icon from '../components/Icon.jsx';
import { Loader, useApi } from '../components/ui.jsx';

function Item({ icon, title, ok, status, children }) {
  return (
    <div className="card">
      <div className="card-head">
        <div className="row"><Icon name={icon} className="orange" /><h2>{title}</h2></div>
        <span className={`badge ${ok ? 'green' : 'yellow'}`}>{status}</span>
      </div>
      <div className="small muted stack" style={{ gap: 8 }}>{children}</div>
    </div>
  );
}

export default function Integrations() {
  const q = useApi('/integrations');
  return (
    <>
      <div className="page-head">
        <div><div className="kicker">Admin</div><h1>Integrations</h1><p>Outside services Cradle Monster can use. Each one is optional and set up by whoever runs the server, using environment settings. Secret keys are never shown in the browser.</p></div>
      </div>
      <Loader q={q}>
        {(d) => (
          <div className="grid g2">
            <Item icon="sparkles" title="AI video analysis" ok={d.ai.enabled} status={d.ai.enabled ? `On · ${d.ai.model}` : 'Off'}>
              <p style={{ margin: 0 }}>Breaks down match film into key moments, strengths, weaknesses and drills. Uses Claude (Anthropic) to look at still frames taken from the video in the coach's browser.</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>{d.ai.requirements.map((r) => <li key={r.item}>{r.met ? '✓' : '✗'} {r.item}</li>)}</ul>
              <p style={{ margin: 0 }}><b>To turn on:</b> create an API key in the Anthropic Console and set <code>ANTHROPIC_API_KEY</code> on the server. Optional: <code>AI_MODEL</code> (default claude-opus-5-5) and <code>AI_FRAMES</code> (default 24). Billed per use by Anthropic.</p>
              <p style={{ margin: 0 }}><b>Limits:</b> the AI sees snapshots, not continuous video, so fast scrambles between frames can be missed. Results are labeled as drafts.</p>
            </Item>
            <Item icon="video" title="Video storage" ok={d.storage.configured} status={d.storage.driver === 'r2' ? 'Cloudflare R2' : 'Server disk'}>
              <p style={{ margin: 0 }}>Currently: <b>{d.storage.driver === 'r2' ? 'Cloudflare R2' : 'files on the server'}</b>.</p>
              <p style={{ margin: 0 }}><b>Recommended for a full season:</b> Cloudflare R2, which has no charge when people watch (no egress fees). Set <code>STORAGE_DRIVER=r2</code> plus the R2 account ID, access keys and bucket name.</p>
            </Item>
            <Item icon="bell" title="Email notifications" ok={d.email.configured} status={d.email.configured ? 'On · Resend' : 'Off (logged only)'}>
              <p style={{ margin: 0 }}>In-app notifications always work. Email copies of announcements and event reminders need an email provider.</p>
              <p style={{ margin: 0 }}><b>To turn on:</b> create a Resend account, verify the sending domain, and set <code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code>.</p>
            </Item>
            <Item icon="megaphone" title="ParentSquare" ok={d.parentsquare.configured} status={d.parentsquare.mode === 'forward' && d.parentsquare.configured ? 'Forwarding by email' : 'Not connected'}>
              <p style={{ margin: 0 }}><b>What we checked (Dec 2026):</b> ParentSquare does not publish a public API. Its integrations are with student information systems (PowerSchool, Clever, ClassLink and others) and a partner network you join by contacting them.</p>
              <p style={{ margin: 0 }}><b>Works today:</b> set <code>PARENTSQUARE_MODE=forward</code> and <code>PARENTSQUARE_FORWARD_EMAIL</code> to a school staff member. Announcements marked "Send to ParentSquare" are emailed to them to post. Needs email turned on.</p>
              <p style={{ margin: 0 }}><b>For automatic posting:</b> the district would need to ask ParentSquare for partner or API access and give written permission. The app has a module ready for it once credentials and documentation exist.</p>
              <p style={{ margin: 0 }}><b>Also available:</b> the team calendar feed (Calendar → Subscribe) can be shared anywhere a calendar link is accepted.</p>
            </Item>
          </div>
        )}
      </Loader>
    </>
  );
}
