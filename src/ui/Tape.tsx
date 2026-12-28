import { useEffect, useMemo, useRef } from 'react';
import { FloorBelief } from '../core/belief';
import { STILL_MM, wobble } from '../core/wobble';
import type { TableSim } from '../state/sim';
import { useTelemetry, useThemeTick } from '../state/useSim';
import { usePrefs } from '../state/prefs';
import { degrees, gapText } from '../core/units';

const SPAN = 62;

/**
 * A tuning tape. The needle stands still and the table's turn runs under it.
 * Above the middle line one pair of legs has the gap, below it the other pair.
 * Where the curve meets the line, the table stands.
 */
export function Tape({ sim, hidden, showCurve = true }: { sim: TableSim; hidden?: boolean; showCurve?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const t = useTelemetry(sim);
  const theme = useThemeTick();
  const units = usePrefs((s) => s.units);
  const drag = useRef<{ x: number; t: number } | null>(null);
  const scale = useRef(4);

  // The floor under one table only changes when the table slides or the floor does.
  const x = t.pose.x;
  const y = t.pose.y;
  const curve = useMemo(() => {
    const n = 720;
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = wobble(sim.h, sim.spec, { x, y, a: (i / n) * Math.PI * 2 });
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, t.kind, t.floor, t.seed, x.toFixed(3), y.toFixed(3)]);

  const belief = useMemo(() => {
    if (!t.readings.length) return null;
    const b = new FloorBelief(sim.observations());
    const n = 241;
    const from = degrees(t.readings[t.readings.length - 1].pose.a) - 150;
    const mean = new Float32Array(n);
    const sd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = b.predict(sim.spec, { x, y, a: ((from + (i * 300) / (n - 1)) * Math.PI) / 180 });
      mean[i] = p.mean;
      sd[i] = p.sd;
    }
    return { from, mean, sd, n };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.readings, x.toFixed(3), y.toFixed(3)]);

  useEffect(() => {
    let raf = 0;
    const draw = (): void => {
      const c = canvas.current;
      const host = box.current;
      if (!c || !host) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const g = c.getContext('2d');
      if (!g) return;
      const css = getComputedStyle(document.documentElement);
      const col = (n: string): string => css.getPropertyValue(n).trim();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const at = degrees(sim.pose.a);
      const px = w / (2 * SPAN);
      const X = (deg: number): number => w / 2 - (deg - at) * px;
      const top = 8;
      const foot = 26;
      const mid = top + (h - foot - top) / 2;
      const val = (deg: number): number => {
        const u = (((deg % 360) + 360) % 360) * 2;
        const i = Math.floor(u) % 720;
        return curve[i] + (curve[(i + 1) % 720] - curve[i]) * (u - Math.floor(u));
      };
      let peak = 1.5;
      if (showCurve && !hidden) for (let d = -SPAN; d <= SPAN; d += 2) peak = Math.max(peak, Math.abs(val(at + d)));
      for (const r of sim.readings) peak = Math.max(peak, Math.abs(r.w) * 1.05);
      peak = Math.min(peak, 30);
      scale.current += (peak * 1.12 - scale.current) * 0.18;
      const half = (h - foot - top) / 2;
      const Y = (mm: number): number => mid - (mm / scale.current) * half;

      const blue = col('--accent-primary');
      const red = col('--status-rock');
      const ink = col('--text-primary');
      const soft = col('--text-secondary');
      const line = col('--border-subtle');

      // Still zones.
      if (showCurve && !hidden) {
        g.fillStyle = blue;
        g.globalAlpha = 0.16;
        let start: number | null = null;
        for (let d = -SPAN; d <= SPAN + 0.5; d += 0.5) {
          const ok = d <= SPAN && Math.abs(val(at + d)) < STILL_MM;
          if (ok && start === null) start = d;
          if (!ok && start !== null) {
            const a = X(at + start);
            const b = X(at + d - 0.5);
            const wide = Math.max(4, a - b);
            g.fillRect((a + b) / 2 - wide / 2, top, wide, h - foot - top);
            start = null;
          }
        }
        g.globalAlpha = 1;
      }

      g.strokeStyle = line;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, Math.round(mid) + 0.5);
      g.lineTo(w, Math.round(mid) + 0.5);
      g.stroke();

      // What the readings say.
      if (belief) {
        const pts: [number, number, number][] = [];
        for (let i = 0; i < belief.n; i++) {
          const deg = belief.from + (i * 300) / (belief.n - 1);
          const xx = X(deg);
          if (xx < -20 || xx > w + 20) continue;
          pts.push([xx, belief.mean[i], belief.sd[i]]);
        }
        if (pts.length > 1) {
          g.fillStyle = col('--plot-band');
          g.beginPath();
          pts.forEach(([xx, m, s], i) => (i ? g.lineTo(xx, Y(m + s)) : g.moveTo(xx, Y(m + s))));
          for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], Y(pts[i][1] - pts[i][2]));
          g.fill();
          g.strokeStyle = blue;
          g.lineWidth = 1.5;
          g.setLineDash([5, 4]);
          g.beginPath();
          pts.forEach(([xx, m], i) => (i ? g.lineTo(xx, Y(m)) : g.moveTo(xx, Y(m))));
          g.stroke();
          g.setLineDash([]);
        }
      }

      if (showCurve && !hidden) {
        g.strokeStyle = ink;
        g.lineWidth = 2.25;
        g.lineJoin = 'round';
        g.beginPath();
        for (let i = 0; i <= w; i += 2) {
          const yy = Y(val(at + (w / 2 - i) / px));
          if (i) g.lineTo(i, yy);
          else g.moveTo(i, yy);
        }
        g.stroke();
      }

      for (const r of sim.readings) {
        if (Math.hypot(r.pose.x - sim.pose.x, r.pose.y - sim.pose.y) > 0.03) continue;
        const xx = X(degrees(r.pose.a));
        if (xx < -10 || xx > w + 10) continue;
        const ok = Math.abs(r.w) < STILL_MM;
        g.strokeStyle = ok ? blue : red;
        g.fillStyle = ok ? blue : red;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(xx, Y(r.w - 2 * r.se));
        g.lineTo(xx, Y(r.w + 2 * r.se));
        g.stroke();
        g.beginPath();
        g.arc(xx, Y(r.w), 4.5, 0, Math.PI * 2);
        g.fill();
      }

      // Ruler.
      g.fillStyle = soft;
      g.strokeStyle = soft;
      g.font = '600 11px "Public Sans Variable", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      const lo = Math.ceil((at - SPAN) / 5) * 5;
      g.beginPath();
      for (let d = lo; d <= at + SPAN; d += 5) {
        const xx = Math.round(X(d)) + 0.5;
        g.moveTo(xx, h - foot + 2);
        g.lineTo(xx, h - foot + (d % 15 === 0 ? 9 : 5));
      }
      g.lineWidth = 1;
      g.stroke();
      for (let d = Math.ceil(lo / 15) * 15; d <= at + SPAN; d += 15) {
        const lab = ((Math.round(d) % 360) + 360) % 360;
        const xx = X(d);
        if (xx > 16 && xx < w - 16) g.fillText(`${lab}°`, xx, h - 5);
      }

      // Needle.
      // With the floor covered the needle must not give the answer away.
      const now = hidden ? ink : sim.gap < STILL_MM ? blue : red;
      g.strokeStyle = now;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(w / 2, top);
      g.lineTo(w / 2, h - foot + 10);
      g.stroke();
      g.fillStyle = now;
      g.beginPath();
      g.moveTo(w / 2 - 6, top - 2);
      g.lineTo(w / 2 + 6, top - 2);
      g.lineTo(w / 2, top + 7);
      g.fill();
      if (!hidden && showCurve) {
        g.beginPath();
        g.arc(w / 2, Y(sim.pose === t.pose ? val(at) : val(at)), 4, 0, Math.PI * 2);
        g.fillStyle = col('--bg-elevated');
        g.fill();
        g.stroke();
      }
      if (Math.abs(peak * 1.12 - scale.current) > 0.03) raf = requestAnimationFrame(draw);
    };
    draw();
    const off = sim.subscribe(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    });
    const ro = new ResizeObserver(draw);
    if (box.current) ro.observe(box.current);
    return () => {
      off();
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, curve, belief, theme, hidden, showCurve]);

  const deg = Math.round(degrees(t.pose.a));
  return (
    <div
      ref={box}
      className="tape"
      role="slider"
      tabIndex={0}
      aria-label="Turn of the table"
      aria-valuemin={-360}
      aria-valuemax={360}
      aria-valuenow={Math.max(-360, Math.min(360, deg))}
      aria-valuetext={hidden ? `${deg} degrees` : `${deg} degrees. ${t.still ? 'The table is still' : `Gap ${gapText(t.gap, units)} ${units}, leg ${t.lifted ?? ''}`}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, t: performance.now() };
        sim.dragStart();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !box.current) return;
        const now = performance.now();
        const px = box.current.clientWidth / (2 * SPAN);
        sim.dragTurn((((e.clientX - d.x) / px) * Math.PI) / 180, Math.max(0.001, (now - d.t) / 1000));
        drag.current = { x: e.clientX, t: now };
        sim.tell();
      }}
      onPointerUp={() => {
        drag.current = null;
        sim.dragEnd();
        sim.tell();
      }}
      onPointerCancel={() => {
        drag.current = null;
        sim.dragEnd();
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') sim.turnBy((step * Math.PI) / 180);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') sim.turnBy((-step * Math.PI) / 180);
        else return;
        e.preventDefault();
        e.stopPropagation();
        sim.tell();
      }}
    >
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
