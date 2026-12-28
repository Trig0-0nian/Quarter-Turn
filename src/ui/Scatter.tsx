import { useMemo, useRef, useState } from 'react';

export interface Dot {
  x: number;
  y: number;
}

/** True gap across, measured gap up, one dot a table. A perfect gauge puts every dot on the line. */
export function Scatter({ title, dots, max, note }: { title: string; dots: readonly Dot[]; max: number; note: string }) {
  const [hit, setHit] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const W = 420;
  const H = 330;
  const L = 44;
  const B = 40;
  const T = 10;
  const R = 10;
  const X = (v: number): number => L + (Math.min(v, max) / max) * (W - L - R);
  const Y = (v: number): number => H - B - (Math.min(v, max) / max) * (H - B - T);
  const ticks = useMemo(() => Array.from({ length: Math.floor(max / 2) + 1 }, (_, i) => i * 2), [max]);
  const h = hit === null ? null : dots[hit];
  return (
    <figure className="plot">
      <figcaption>
        <strong>{title}</strong>
        <span className="num">{note}</span>
      </figcaption>
      <div className="plot-box">
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}. ${note}`}
          onPointerMove={(e) => {
            const r = svg.current?.getBoundingClientRect();
            if (!r) return;
            const px = ((e.clientX - r.left) / r.width) * W;
            const py = ((e.clientY - r.top) / r.height) * H;
            let best = -1;
            let d = 400;
            dots.forEach((q, i) => {
              const v = (X(q.x) - px) ** 2 + (Y(q.y) - py) ** 2;
              if (v < d) {
                d = v;
                best = i;
              }
            });
            setHit(best >= 0 ? best : null);
          }}
          onPointerLeave={() => setHit(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="var(--border-subtle)" strokeWidth="1" />
              <text x={L - 8} y={Y(t) + 4} textAnchor="end" fontSize="12" fill="var(--text-secondary)">
                {t}
              </text>
              <text x={X(t)} y={H - B + 17} textAnchor="middle" fontSize="12" fill="var(--text-secondary)">
                {t}
              </text>
            </g>
          ))}
          <line x1={X(0)} y1={Y(0)} x2={X(max)} y2={Y(max)} stroke="var(--text-secondary)" strokeWidth="1.5" />
          {dots.map((d, i) => (
            <circle key={i} cx={X(d.x)} cy={Y(d.y)} r="3.4" fill="var(--accent-primary)" fillOpacity="0.45" />
          ))}
          {h ? <circle cx={X(h.x)} cy={Y(h.y)} r="6" fill="var(--accent-primary)" stroke="var(--bg-elevated)" strokeWidth="2" /> : null}
          <text x={(W + L) / 2} y={H - 5} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--text-secondary)">
            True gap, mm
          </text>
        </svg>
        {h ? (
          <div className="tip num" style={{ left: `${(X(h.x) / W) * 100}%`, top: `${(Y(h.y) / H) * 100}%` }}>
            <strong>{h.y.toFixed(2)} mm</strong> read
            <br />
            {h.x.toFixed(2)} mm true
          </div>
        ) : null}
      </div>
    </figure>
  );
}
