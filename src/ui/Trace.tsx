import { useEffect, useRef } from 'react';
import type { MotionSample } from '../core/phone';
import type { EstimateResult } from '../core/estimate';
import { useThemeTick } from '../state/useSim';

interface Props {
  samples: () => readonly MotionSample[];
  estimate: EstimateResult;
  /** Changes whenever there is something new to draw. */
  tick: unknown;
  height?: number;
  seconds?: number;
}

/** Rotation rate as the browser hands it over, with every swing that was counted. */
export function Trace({ samples, estimate, tick, height = 92, seconds = 6 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeTick();
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = c.clientWidth;
    const h = height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const col = (n: string): string => css.getPropertyValue(n).trim();
    g.clearRect(0, 0, w, h);
    const s = samples();
    const end = s.length ? s[s.length - 1].t : 0;
    const X = (t: number): number => w - 4 - ((end - t) / seconds) * (w - 8);
    const swings = estimate.state === 'reading' ? estimate.reading.swings : estimate.state === 'waiting' ? estimate.swings : [];
    const ang = estimate.state === 'reading' ? (estimate.reading.axis * Math.PI) / 180 : null;
    let ux = ang === null ? Math.SQRT1_2 : Math.cos(ang);
    let uy = ang === null ? Math.SQRT1_2 : Math.sin(ang);
    if (ang === null) {
      let xy = 0;
      for (const q of s) xy += q.rx * q.ry;
      if (xy < 0) uy = -uy;
    }
    if (ux < 0) {
      ux = -ux;
      uy = -uy;
    }
    let peak = 3;
    const from = s.findIndex((q) => q.t >= end - seconds);
    for (let i = Math.max(0, from); i < s.length; i++) peak = Math.max(peak, Math.abs(s[i].rx * ux + s[i].ry * uy));
    const Y = (v: number): number => h / 2 - (v / peak) * (h / 2 - 6);
    for (const q of swings) {
      const a = Math.max(0, X(q.t0));
      const b = X(q.t1);
      if (b < 0) continue;
      g.fillStyle = q.deg > 0 ? col('--accent-primary') : col('--status-rock');
      g.globalAlpha = 0.13;
      g.fillRect(a, 0, b - a, h);
      g.globalAlpha = 1;
    }
    g.strokeStyle = col('--border-subtle');
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, Math.round(h / 2) + 0.5);
    g.lineTo(w, Math.round(h / 2) + 0.5);
    g.stroke();
    g.strokeStyle = col('--text-primary');
    g.lineWidth = 1.4;
    g.lineJoin = 'round';
    g.beginPath();
    let pen = false;
    for (let i = Math.max(0, from); i < s.length; i++) {
      const x = X(s[i].t);
      const y = Y(s[i].rx * ux + s[i].ry * uy);
      if (pen) g.lineTo(x, y);
      else g.moveTo(x, y);
      pen = true;
    }
    g.stroke();
  }, [tick, estimate, theme, height, seconds, samples]);
  return <canvas ref={ref} className="trace" style={{ height }} role="img" aria-label="Rotation rate over the last seconds" />;
}
