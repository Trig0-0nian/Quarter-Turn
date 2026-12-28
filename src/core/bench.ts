import { Floor, type FloorKind } from './floor';
import { createRng, hashSeed } from './rng';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from './phone';
import { estimateGyro, estimateTilt } from './estimate';
import { nextTurn, observe } from './planner';
import type { Observation } from './belief';
import { TABLES, type Pose, type TableKind } from './table';
import { STILL_MM, wobble } from './wobble';

export interface BenchSettings {
  seed: number;
  floors: number;
  table: TableKind;
}

/** Turning by hand is not exact. One sigma: centre drift in metres, angle in radians. */
const HAND_DRIFT = 0.008;
const HAND_ANGLE = 0.017;

export interface GaugeTrial {
  gap: number;
  gyro: number;
  tilt: number;
  side: boolean;
}

/** One table on one floor, rocked once, read two ways. Null when the table does not rock. */
export function gaugeTrial(seed: number, table: TableKind, kind: FloorKind): GaugeTrial | null {
  const floor = new Floor(kind, seed);
  const h = (x: number, y: number): number => floor.h(x, y);
  const spec = TABLES[table];
  const pose: Pose = { x: 0, y: 0, a: 0 };
  const w = wobble(h, spec, pose);
  if (Math.abs(w) < STILL_MM) return null;
  const rng = createRng(hashSeed('gauge', seed, table));
  const sensor = new PhoneSensor(BROWSER_PHONE, rng, (rng.gauss() * 4 * Math.PI) / 180);
  const run = recordRocking(h, spec, pose, sensor, rng, 8);
  const est = estimateGyro(run.samples, spec);
  const read = est.state === 'reading' ? est.reading.gap : est.state === 'still' ? 0 : NaN;
  return {
    gap: Math.abs(w),
    gyro: read,
    tilt: estimateTilt(run.samples, spec),
    side: est.state !== 'reading' || Math.sign(est.reading.w) === Math.sign(w),
  };
}

export interface TurnTrial {
  kind: FloorKind;
  /** Turns needed until the table stood still, or null after five. */
  turns: number | null;
  /** Total turning, degrees. */
  total: number;
  /** Gap before and after, millimetres. */
  before: number;
  after: number;
}

/** The whole loop: rock, read, turn, rock again. The planner sees only what the phone read. */
export function turnTrial(seed: number, table: TableKind, kind: FloorKind): TurnTrial | null {
  const floor = new Floor(kind, seed);
  const h = (x: number, y: number): number => floor.h(x, y);
  const spec = TABLES[table];
  const rng = createRng(hashSeed('turn', seed, table, kind));
  const sensor = new PhoneSensor(BROWSER_PHONE, rng, (rng.gauss() * 4 * Math.PI) / 180);
  let real: Pose = { x: 0, y: 0, a: 0 };
  let told: Pose = { x: 0, y: 0, a: 0 };
  const before = Math.abs(wobble(h, spec, real));
  if (before < STILL_MM) return null;
  const seen: Observation[] = [];
  let total = 0;
  for (let n = 0; n <= 5; n++) {
    const w = wobble(h, spec, real);
    if (Math.abs(w) < STILL_MM) return { kind, turns: n, total, before, after: Math.abs(w) };
    if (n === 5) return { kind, turns: null, total, before, after: Math.abs(w) };
    const est = estimateGyro(recordRocking(h, spec, real, sensor, rng, 8).samples, spec);
    if (est.state === 'reading') seen.push(observe(spec, told, est.reading.w, est.reading.se));
    else seen.push(observe(spec, told, 0, 0.3));
    const advice = nextTurn(spec, told, seen);
    total += Math.abs((advice.turn * 180) / Math.PI);
    told = { ...told, a: told.a + advice.turn };
    real = {
      x: real.x + rng.gauss() * HAND_DRIFT,
      y: real.y + rng.gauss() * HAND_DRIFT,
      a: real.a + advice.turn + rng.gauss() * HAND_ANGLE,
    };
  }
  return null;
}

export interface BenchResult {
  settings: BenchSettings;
  gauge: GaugeTrial[];
  turns: TurnTrial[];
  ms: number;
}

export const quantile = (v: readonly number[], p: number): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};

const GAUGE_KINDS: readonly FloorKind[] = ['terrace', 'slab', 'boards', 'cellar'];
export const TURN_KINDS: readonly FloorKind[] = ['terrace', 'slab', 'cellar', 'lawn', 'boards', 'tiles'];

export function* runBench(s: BenchSettings): Generator<{ done: number; total: number }, BenchResult> {
  const t0 = performance.now();
  const gauge: GaugeTrial[] = [];
  const turns: TurnTrial[] = [];
  const total = s.floors * 2;
  for (let i = 0; i < s.floors; i++) {
    const g = gaugeTrial(hashSeed(s.seed, 'g', i), s.table, GAUGE_KINDS[i % GAUGE_KINDS.length]);
    if (g) gauge.push(g);
    if (i % 10 === 9) yield { done: i + 1, total };
  }
  for (let i = 0; i < s.floors; i++) {
    const t = turnTrial(hashSeed(s.seed, 't', i), s.table, TURN_KINDS[i % TURN_KINDS.length]);
    if (t) turns.push(t);
    if (i % 5 === 4) yield { done: s.floors + i + 1, total };
  }
  return { settings: s, gauge, turns, ms: performance.now() - t0 };
}

export interface BenchSummary {
  n: number;
  gyroMedian: number;
  gyro95: number;
  tiltMedian: number;
  tilt95: number;
  sideRight: number;
  /** Share standing still after 0 to 5 turns, per floor kind. */
  still: Record<FloorKind, { n: number; after: number[] }>;
}

export function summarise(r: BenchResult): BenchSummary {
  const ok = r.gauge.filter((g) => Number.isFinite(g.gyro));
  const ge = ok.map((g) => Math.abs(g.gyro - g.gap));
  const te = ok.map((g) => Math.abs(g.tilt - g.gap));
  const still = {} as BenchSummary['still'];
  for (const k of TURN_KINDS) {
    const rows = r.turns.filter((t) => t.kind === k);
    still[k] = { n: rows.length, after: [1, 2, 3, 4, 5].map((n) => (rows.length ? rows.filter((t) => t.turns !== null && t.turns <= n).length / rows.length : 0)) };
  }
  return {
    n: ok.length,
    gyroMedian: quantile(ge, 0.5),
    gyro95: quantile(ge, 0.95),
    tiltMedian: quantile(te, 0.5),
    tilt95: quantile(te, 0.95),
    sideRight: ok.filter((g) => g.side).length / Math.max(1, ok.length),
    still,
  };
}
