/** Small dependency-free SVG charts. */
export function LineChart({ points, height = 160, yLabel, target }) {
  if (points.length < 2) return <div className="small faint">Not enough data yet.</div>;
  const W = 600, H = height, pad = { l: 36, r: 12, t: 12, b: 24 };
  const ys = points.map((p) => p.y).concat(target ?? []);
  const min = Math.floor(Math.min(...ys) - 1), max = Math.ceil(Math.max(...ys) + 1);
  const X = (i) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(p.y)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" style={{ width: '100%', height: 'auto' }} role="img" aria-label={yLabel}>
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}><line x1={pad.l} x2={W - pad.r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={pad.l - 6} y={Y(v) + 4} textAnchor="end">{Math.round(v)}</text></g>
      ))}
      {target != null && <><line x1={pad.l} x2={W - pad.r} y1={Y(target)} y2={Y(target)} stroke="var(--orange)" strokeDasharray="5 4" /><text x={W - pad.r} y={Y(target) - 5} textAnchor="end" style={{ fill: 'var(--orange)' }}>{target}</text></>}
      <path d={`${d}L${X(points.length - 1)} ${H - pad.b}L${X(0)} ${H - pad.b}Z`} fill="rgba(255,107,0,.08)" />
      <path d={d} fill="none" stroke="var(--orange)" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => <circle key={i} cx={X(i)} cy={Y(p.y)} r="3.5" fill="var(--bg)" stroke="var(--orange)" strokeWidth="2"><title>{`${p.x}: ${p.y}`}</title></circle>)}
      {points.map((p, i) => (i === 0 || i === points.length - 1 || points.length < 8) && <text key={`l${i}`} x={X(i)} y={H - 6} textAnchor="middle">{p.x}</text>)}
    </svg>
  );
}

export function BarChart({ data, height = 180 }) {
  // data: [{ label, a, b }] -> stacked wins (a, green) and losses (b, red)
  if (!data.length) return <div className="small faint">No data yet.</div>;
  const W = 600, H = height, pad = { l: 28, r: 8, t: 10, b: 24 };
  const max = Math.max(...data.map((d) => d.a + d.b), 1);
  const bw = (W - pad.l - pad.r) / data.length;
  const Y = (v) => (v / max) * (H - pad.t - pad.b);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" style={{ width: '100%', height: 'auto' }} role="img" aria-label="Wins and losses">
      {[0, Math.round(max / 2), max].map((v) => <g key={v}><line x1={pad.l} x2={W - pad.r} y1={H - pad.b - Y(v)} y2={H - pad.b - Y(v)} stroke="var(--line)" /><text x={pad.l - 6} y={H - pad.b - Y(v) + 4} textAnchor="end">{v}</text></g>)}
      {data.map((d, i) => {
        const x = pad.l + i * bw + bw * 0.2, w = bw * 0.6;
        return (
          <g key={d.label}>
            <rect x={x} y={H - pad.b - Y(d.a)} width={w} height={Y(d.a)} rx="3" fill="var(--green)"><title>{`${d.label}: ${d.a} W`}</title></rect>
            <rect x={x} y={H - pad.b - Y(d.a) - Y(d.b)} width={w} height={Y(d.b)} rx="3" fill="var(--red)" opacity=".75"><title>{`${d.label}: ${d.b} L`}</title></rect>
            <text x={x + w / 2} y={H - 6} textAnchor="middle">{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function Donut({ parts, size = 150 }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 52, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg viewBox="0 0 150 150" width={size} height={size} role="img" aria-label="Breakdown">
      <circle cx="75" cy="75" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="18" />
      {parts.map((p) => {
        const len = (p.value / total) * c;
        const el = <circle key={p.label} cx="75" cy="75" r={r} fill="none" stroke={p.color} strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 75 75)"><title>{`${p.label}: ${p.value}`}</title></circle>;
        off += len;
        return el;
      })}
      <text x="75" y="72" textAnchor="middle" style={{ fill: 'var(--text)', fontSize: 26, fontWeight: 900 }}>{total}</text>
      <text x="75" y="92" textAnchor="middle" style={{ fill: 'var(--text-3)', fontSize: 11 }}>wins</text>
    </svg>
  );
}
