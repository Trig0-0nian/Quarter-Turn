import type { FootId, TableSpec } from './table';
import { rockArm } from './table';
import { STILL_MM, looseOf, pivotOf } from './wobble';
import type { MotionSample } from './phone';

export interface Swing {
  t0: number;
  t1: number;
  /** Net turn between two rests, degrees, about the shared axis. */
  deg: number;
}

export interface Reading {
  /** Signed wobble in millimetres. The sign says which diagonal it pivots on. */
  w: number;
  gap: number;
  /** One standard error, millimetres. */
  se: number;
  pivot: readonly [FootId, FootId];
  loose: readonly [FootId, FootId];
  /** The loose foot that was in the air when the rocking stopped. */
  lifted: FootId;
  /** Full rocking angle, degrees. */
  angle: number;
  swings: Swing[];
  /** Direction of the rocking axis on the phone, degrees from its right side. */
  axis: number;
  /** How far the phone looks turned from square with the table, degrees. */
  skew: number;
}

export type EstimateResult =
  | { state: 'reading'; reading: Reading }
  | { state: 'still'; gapBelow: number }
  | { state: 'waiting'; swings: Swing[]; need: number };

export const MIN_SWINGS = 4;
const DEG = 180 / Math.PI;

const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
const median = (v: number[]): number => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Browsers have disagreed about which of alpha, beta and gamma is which axis.
 * A table cannot spin while it rocks, so the quiet channel must be the vertical one.
 */
export function detectAxisOrder(samples: readonly { a: number; b: number; g: number }[]): 'xyz' | 'zxy' {
  let ea = 0;
  let eg = 0;
  for (const s of samples) {
    ea += s.a * s.a;
    eg += s.g * s.g;
  }
  return ea < eg * 0.5 ? 'zxy' : 'xyz';
}

/**
 * From a few seconds of rotation rate to a gap in millimetres.
 *
 * 1. Take the rest level as zero. This removes the gyro's offset.
 * 2. Find the one axis all swings share.
 * 3. Integrate the rate from rest to rest. Bounces cancel, because the table
 *    comes back to the same stop.
 * 4. Average up-swings and down-swings separately, then together. Whatever
 *    offset is left has opposite effects on the two and drops out.
 * 5. gap = angle × lever.
 *
 * `patience` is how many seconds of pressing without a swing count as proof
 * that the table stands still.
 */
export function estimateGyro(samples: readonly MotionSample[], spec: TableSpec, patience = 4): EstimateResult {
  if (samples.length < 20) return { state: 'waiting', swings: [], need: MIN_SWINGS };
  const mag = samples.map((s) => Math.hypot(s.rx, s.ry));
  const sorted = [...mag].sort((a, b) => a - b);
  const quietLevel = Math.max(0.2, sorted[Math.floor(sorted.length * 0.35)]);
  const quiet = samples.filter((_, i) => mag[i] <= quietLevel + 1e-9);
  const bx = mean(quiet.map((s) => s.rx));
  const by = mean(quiet.map((s) => s.ry));

  let cxx = 0;
  let cxy = 0;
  let cyy = 0;
  for (const s of samples) {
    const x = s.rx - bx;
    const y = s.ry - by;
    const e = x * x + y * y;
    if (e < 0.36) continue;
    cxx += x * x;
    cxy += x * y;
    cyy += y * y;
  }
  const phi = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(phi);
  const uy = Math.sin(phi);
  const p = samples.map((s) => (s.rx - bx) * ux + (s.ry - by) * uy);
  const peak = Math.max(...p.map(Math.abs));
  const arm = rockArm(spec);

  // A rest is quiet time. It has to outlast the top of a bounce, where the table also stops for a moment.
  const thr = Math.max(0.28, peak * 0.07);
  const step = (samples[samples.length - 1].t - samples[0].t) / (samples.length - 1);
  const findRests = (seconds: number): { from: number; to: number }[] => {
    const need = Math.max(3, Math.round(seconds / step));
    const out: { from: number; to: number }[] = [];
    let run = 0;
    for (let i = 0; i <= p.length; i++) {
      if (i < p.length && Math.abs(p[i]) < thr) run++;
      else {
        if (run >= need) out.push({ from: i - run, to: i - 1 });
        run = 0;
      }
    }
    return out;
  };
  let rests = findRests(0.085);
  if (rests.length <= MIN_SWINGS) rests = findRests(0.05);
  const raw: Swing[] = [];
  const vec: { x: number; y: number }[] = [];
  for (let r = 1; r < rests.length; r++) {
    // Middle of one rest to the middle of the next, so the slow start of a swing is not thrown away.
    const i0 = Math.ceil((rests[r - 1].from + rests[r - 1].to) / 2);
    const i1 = Math.floor((rests[r].from + rests[r].to) / 2);
    let sx = 0;
    let sy = 0;
    for (let i = i0 + 1; i <= i1; i++) {
      const dt = Math.min(0.1, Math.max(0, samples[i].t - samples[i - 1].t));
      sx += ((samples[i].rx + samples[i - 1].rx) / 2 - bx) * dt;
      sy += ((samples[i].ry + samples[i - 1].ry) / 2 - by) * dt;
    }
    raw.push({ t0: samples[i0].t, t1: samples[i1].t, deg: sx * ux + sy * uy });
    vec.push({ x: sx, y: sy });
  }
  const top = Math.max(0, ...raw.map((s) => Math.abs(s.deg)));
  const keep = raw.map((s) => Math.abs(s.deg) > top * 0.5 && Math.abs(s.deg) > 0.012);
  const swings = raw.filter((_, i) => keep[i]);

  if (swings.length < MIN_SWINGS) {
    const seconds = samples[samples.length - 1].t - samples[0].t;
    const largest = ((top / DEG) * arm) * 1000;
    if (seconds > patience && largest < STILL_MM) return { state: 'still', gapBelow: STILL_MM };
    return { state: 'waiting', swings, need: MIN_SWINGS };
  }

  const mid = median(swings.map((s) => Math.abs(s.deg)));
  const good = swings.filter((s) => Math.abs(Math.abs(s.deg) - mid) < Math.max(0.035, mid * 0.3));
  const up = good.filter((s) => s.deg > 0).map((s) => s.deg);
  const down = good.filter((s) => s.deg < 0).map((s) => -s.deg);
  const angle = up.length && down.length ? (mean(up) + mean(down)) / 2 : mean([...up, ...down]);
  const n = good.length;
  // The knock falls somewhere between two samples, so one swing cannot be known better than this.
  const floor = (peak * 1.28 * step) / Math.sqrt(12);
  let ss = 0;
  for (const s of good) ss += (Math.abs(s.deg) - angle) ** 2;
  const spread = Math.max(floor * 0.9, Math.sqrt(ss / Math.max(1, n - 1)));
  const seDeg = Math.hypot((spread * 1.12) / Math.sqrt(n), angle * 0.012, 0.0035);

  // The axis again, from whole swings this time, which are far cleaner than single samples.
  let ax = 0;
  let ay = 0;
  vec.forEach((v, i) => {
    if (!keep[i]) return;
    const s = raw[i].deg > 0 ? 1 : -1;
    ax += v.x * s;
    ay += v.y * s;
  });
  let axis = Math.atan2(ay, ax);
  if (axis > Math.PI / 2) axis -= Math.PI;
  if (axis <= -Math.PI / 2) axis += Math.PI;
  // On the table, A–C runs from far left to near right (slope −) and B–D from near left to far right (slope +).
  const diag = Math.atan2(spec.footD, spec.footW);
  const toAC = Math.min(Math.abs(axis + diag), Math.abs(Math.abs(axis + diag) - Math.PI));
  const toBD = Math.min(Math.abs(axis - diag), Math.abs(Math.abs(axis - diag) - Math.PI));
  const w = (toAC <= toBD ? 1 : -1) * ((angle / DEG) * arm * 1000);
  const gap = Math.abs(w);

  // Which loose foot went up last: the vertical speed of a foot is (ω × r)z.
  const last = raw.map((s, i) => ({ s, i })).filter((q) => keep[q.i]).at(-1);
  const loose = looseOf(w);
  const v = last ? vec[last.i] : { x: 0, y: 0 };
  const half = { A: [-1, 1], B: [1, 1], C: [1, -1], D: [-1, -1] } as const;
  const lift = (id: FootId): number => v.x * half[id][1] * spec.footD - v.y * half[id][0] * spec.footW;
  const lifted = lift(loose[0]) > lift(loose[1]) ? loose[0] : loose[1];

  const reading: Reading = {
    w,
    gap,
    se: (seDeg / DEG) * arm * 1000,
    pivot: pivotOf(w),
    loose,
    lifted,
    angle,
    swings,
    axis: axis * DEG,
    skew: Math.min(toAC, toBD) * DEG,
  };
  if (gap < STILL_MM) return { state: 'still', gapBelow: STILL_MM };
  return { state: 'reading', reading };
}

/**
 * The obvious method, kept as a baseline: average gravity while the table rests
 * on one side, average it on the other, compare the two tilts. In a browser it
 * mostly measures the rounding.
 */
export function estimateTilt(samples: readonly MotionSample[], spec: TableSpec): number {
  const mag = samples.map((s) => Math.hypot(s.rx, s.ry));
  const groups: { x: number; y: number; n: number }[] = [];
  let cur = { x: 0, y: 0, n: 0 };
  for (let i = 0; i < samples.length; i++) {
    if (mag[i] < 0.35) {
      cur.x += samples[i].ax;
      cur.y += samples[i].ay;
      cur.n++;
    } else if (cur.n) {
      if (cur.n >= 4) groups.push(cur);
      cur = { x: 0, y: 0, n: 0 };
    }
  }
  if (cur.n >= 4) groups.push(cur);
  const diffs: number[] = [];
  for (let i = 1; i < groups.length; i++) {
    const a = groups[i - 1];
    const b = groups[i];
    diffs.push(Math.hypot(a.x / a.n - b.x / b.n, a.y / a.n - b.y / b.n) / 9.81);
  }
  return median(diffs) * rockArm(spec) * 1000;
}
