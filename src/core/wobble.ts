import type { FootId, Pose, TableSpec } from './table';
import { searchSpan, worldFeet } from './table';

export type HeightFn = (x: number, y: number) => number;

/** A gap smaller than this is about three sheets of paper. The app calls it still. */
export const STILL_MM = 0.3;

/**
 * The one number a table can feel.
 *
 *   w = (hA + hC) − (hB + hD)
 *
 * w > 0: the table pivots on A–C and one of B, D is in the air.
 * w < 0: it pivots on B–D and one of A, C is in the air.
 * |w| is the gap under that foot.
 */
export function wobble(h: HeightFn, s: Pick<TableSpec, 'footW' | 'footD'>, p: Pose): number {
  const f = worldFeet(s, p);
  return h(f[0].x, f[0].y) + h(f[2].x, f[2].y) - h(f[1].x, f[1].y) - h(f[3].x, f[3].y);
}

export const pivotOf = (w: number): readonly [FootId, FootId] => (w >= 0 ? ['A', 'C'] : ['B', 'D']);
export const looseOf = (w: number): readonly [FootId, FootId] => (w >= 0 ? ['B', 'D'] : ['A', 'C']);

export interface CurvePoint {
  a: number;
  w: number;
}

export function wobbleCurve(h: HeightFn, s: TableSpec, x: number, y: number, from: number, to: number, n: number): CurvePoint[] {
  const out: CurvePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push({ a, w: wobble(h, s, { x, y, a }) });
  }
  return out;
}

/** Brent's method on a bracket with a sign change. */
export function brent(f: (x: number) => number, lo: number, hi: number, tol = 1e-7): number {
  let a = lo;
  let b = hi;
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) throw new Error('brent needs a sign change');
  if (Math.abs(fa) < Math.abs(fb)) {
    [a, b] = [b, a];
    [fa, fb] = [fb, fa];
  }
  let c = a;
  let fc = fa;
  let d = b - a;
  let bisected = true;
  for (let i = 0; i < 80 && fb !== 0 && Math.abs(b - a) > tol; i++) {
    let s: number;
    if (fa !== fc && fb !== fc) {
      s = (a * fb * fc) / ((fa - fb) * (fa - fc)) + (b * fa * fc) / ((fb - fa) * (fb - fc)) + (c * fa * fb) / ((fc - fa) * (fc - fb));
    } else {
      s = b - (fb * (b - a)) / (fb - fa);
    }
    const mid = (3 * a + b) / 4;
    const outside = !((s > Math.min(mid, b) && s < Math.max(mid, b)));
    const slow = bisected ? Math.abs(s - b) >= Math.abs(b - c) / 2 : Math.abs(s - b) >= Math.abs(c - d) / 2;
    if (outside || slow) {
      s = (a + b) / 2;
      bisected = true;
    } else bisected = false;
    const fs = f(s);
    d = c;
    c = b;
    fc = fb;
    if (fa * fs < 0) {
      b = s;
      fb = fs;
    } else {
      a = s;
      fa = fs;
    }
    if (Math.abs(fa) < Math.abs(fb)) {
      [a, b] = [b, a];
      [fa, fb] = [fb, fa];
    }
  }
  return b;
}

export interface StillSpot {
  /** Angle where the wobble crosses zero. */
  a: number;
  /** What is left there. Near zero on a smooth floor, large where the zero sits on a step. */
  left: number;
}

/** Every zero of the wobble on [from, to], each polished by Brent's method. */
export function stillSpots(h: HeightFn, s: TableSpec, x: number, y: number, from: number, to: number, n = 180, reach = 0.006): StillSpot[] {
  const f = (a: number): number => wobble(h, s, { x, y, a });
  const pts = wobbleCurve(h, s, x, y, from, to, n);
  const out: StillSpot[] = [];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    if (p.w === 0) out.push({ a: p.a, left: 0 });
    else if (p.w * q.w < 0) {
      const a = brent(f, p.a, q.a);
      // A foot covers some floor. Look a third of a degree to each side: on a step the wobble jumps there.
      const e = reach;
      out.push({ a, left: Math.min(Math.abs(f(a - e)), Math.abs(f(a + e))) });
    }
  }
  return out;
}

/** The nearest real still spot to the present angle, looking both ways, or null when only steps cross zero. */
export function nearestStill(h: HeightFn, s: TableSpec, p: Pose, reach?: number): StillSpot | null {
  const span = searchSpan(s);
  const all = stillSpots(h, s, p.x, p.y, p.a - span, p.a + span, 360, reach).filter((z) => z.left < STILL_MM);
  let best: StillSpot | null = null;
  for (const z of all) if (!best || Math.abs(z.a - p.a) < Math.abs(best.a - p.a)) best = z;
  return best;
}
