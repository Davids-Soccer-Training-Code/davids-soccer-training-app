import type { Direction } from "@/lib/program/rules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const X0 = 29;
const X1 = 225;
const GRID_Y = [22, 59, 95, 132];
const Y_TOP = 22;
const Y_BOTTOM = 132;

function fmtDate(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1] ?? ""} ${d || 0}`;
}

function fmtNum(n: number, span: number) {
  const v = span >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  return String(v);
}

export function TestChart({
  points,
  unit,
  target,
  chartId,
}: {
  points: { date: string; score: number }[];
  unit: string;
  direction: Direction;
  target: number | null;
  chartId: string;
}) {
  if (points.length === 0) return null;

  const values = points.map((p) => p.score);
  if (target != null) values.push(target);
  let lo: number;
  let hi: number;
  if (unit === "%") {
    lo = 0;
    const maxV = Math.max(...values);
    hi = maxV > 100 ? maxV * 1.1 : 100;
  } else {
    lo = Math.min(...values);
    hi = Math.max(...values);
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
    lo -= pad;
    hi += pad;
    if (values.every((v) => v >= 0) && lo < 0) lo = 0;
  }
  const span = hi - lo || 1;
  const yOf = (v: number) => Y_BOTTOM - ((v - lo) / span) * (Y_BOTTOM - Y_TOP);

  const n = points.length;
  const xs = points.map((_, i) => (n === 1 ? (X0 + X1) / 2 : X0 + ((X1 - X0) * i) / (n - 1)));
  const ys = points.map((p) => yOf(p.score));
  const line = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(" ");
  const area = `${line} L${xs[n - 1].toFixed(1)} ${Y_BOTTOM} L${xs[0].toFixed(1)} ${Y_BOTTOM} Z`;
  const step = Math.ceil(n / 6);

  const footIdx = n > 3 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);
  const gradId = `${chartId}-fill`;

  return (
    <>
      <div className="chart-viz">
        <svg viewBox="0 0 252 153" role="img" aria-label="Test results over time">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#a8e2c2" stopOpacity="0.7" />
              <stop offset="1" stopColor="#eaf8ef" stopOpacity="0.15" />
            </linearGradient>
          </defs>
          {GRID_Y.map((y, i) => {
            const v = hi - ((hi - lo) * i) / (GRID_Y.length - 1);
            return (
              <g key={y}>
                <line x1="28" x2="247" y1={y} y2={y} className="chart-grid-line" strokeDasharray="3 4" />
                <text x="23" y={y + 3} fontSize="9" className="chart-label" textAnchor="end">
                  {fmtNum(v, span)}
                </text>
              </g>
            );
          })}
          {n > 1 ? <path d={area} fill={`url(#${gradId})`} /> : null}
          {target != null ? (
            <line
              x1="28"
              x2="247"
              y1={yOf(target)}
              y2={yOf(target)}
              stroke="#bc781c"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
          ) : null}
          {n > 1 ? <path d={line} fill="none" stroke="#008b62" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" /> : null}
          {points.map((p, i) => (
            <g key={`${p.date}-${i}`}>
              <circle cx={xs[i]} cy={ys[i]} r="4" fill="#008b62" className="chart-point" strokeWidth="1.8" />
              {i % step === 0 ? (
                <text x={xs[i]} y={ys[i] - 9} fontSize="9" fontWeight="650" className="chart-value" textAnchor="middle">
                  {fmtNum(p.score, span)}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
      </div>
      <div className="chart-foot">
        {footIdx.map((i) => (
          <span key={i}>{fmtDate(points[i].date)}</span>
        ))}
      </div>
    </>
  );
}
