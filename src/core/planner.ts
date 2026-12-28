import { chanceWithin, expectedAbs, FloorBelief, type FloorPrior, type Observation } from './belief';
import type { Pose, TableSpec } from './table';
import { searchSpan, worldFeet } from './table';
import { STILL_MM } from './wobble';

export const observe = (spec: TableSpec, pose: Pose, w: number, se: number): Observation => ({ feet: worldFeet(spec, pose), w, se });

export interface TurnAdvice {
  /** Turn from the present angle, radians, anticlockwise positive. */
  turn: number;
  /** Expected leftover gap there, mm. */
  expect: number;
  /** Chance the table is still there. */
  chance: number;
}

/**
 * Where to turn next. One reading cannot say which way the floor bends, so the
 * first turn is partly a question. Two readings pin down the saddle under the
 * table, and the second turn is usually the last.
 */
export function nextTurn(spec: TableSpec, pose: Pose, seen: readonly Observation[], prior?: FloorPrior): TurnAdvice {
  const belief = new FloorBelief(seen, prior);
  const span = Math.min(searchSpan(spec), Math.PI / 2);
  const last = Math.max(STILL_MM, Math.abs(seen[seen.length - 1]?.w ?? 1));
  let best: TurnAdvice = { turn: 0, expect: Infinity, chance: 0 };
  let bestCost = Infinity;
  const steps = 180;
  for (let i = -steps; i <= steps; i++) {
    const turn = (span * i) / steps;
    // It rocks here, so "stay" is never the answer.
    if (Math.abs(turn) < 0.017) continue;
    const p = belief.predict(spec, { ...pose, a: pose.a + turn });
    const expect = expectedAbs(p.mean, p.sd);
    const chance = chanceWithin(STILL_MM, p.mean, p.sd);
    // Aim for the best chance of standing still. Between equal chances take the smaller leftover, then the shorter turn.
    const cost = 1 - chance + (0.5 * expect) / last + 0.0012 * Math.abs((turn * 180) / Math.PI);
    if (cost < bestCost) {
      bestCost = cost;
      best = { turn, expect, chance };
    }
  }
  return best;
}

export interface PlacedTable {
  id: string;
  spec: TableSpec;
  pose: Pose;
}

export interface RoomLimits {
  /** Room size, metres, centred on the origin. */
  width: number;
  depth: number;
  /** Free space to keep between tables and to walls, metres. */
  clearance: number;
  /** Longest slide in any direction, metres. */
  maxSlide: number;
  /** Largest turn, radians. Zero keeps every table square to the room. */
  maxTurn: number;
}

export interface Move {
  id: string;
  from: Pose;
  to: Pose;
  slide: number;
  turn: number;
  expect: number;
  chance: number;
}

const reach = (s: TableSpec): number => Math.hypot(s.topW, s.topD) / 2;

/** Rectangle against rectangle, by separating axes, with a margin. */
export function overlaps(a: PlacedTable, b: PlacedTable, margin: number): boolean {
  const dx = b.pose.x - a.pose.x;
  const dy = b.pose.y - a.pose.y;
  const far = Math.hypot(dx, dy);
  if (far > reach(a.spec) + reach(b.spec) + margin) return false;
  if (a.spec.round && b.spec.round) return far < a.spec.topW / 2 + b.spec.topW / 2 + margin;
  const axes = [a.pose.a, a.pose.a + Math.PI / 2, b.pose.a, b.pose.a + Math.PI / 2];
  const ext = (t: PlacedTable, ang: number): number => {
    if (t.spec.round) return t.spec.topW / 2;
    const r = ang - t.pose.a;
    return (Math.abs(Math.cos(r)) * t.spec.topW + Math.abs(Math.sin(r)) * t.spec.topD) / 2;
  };
  for (const ang of axes) {
    const d = Math.abs(dx * Math.cos(ang) + dy * Math.sin(ang));
    if (d > ext(a, ang) + ext(b, ang) + margin) return false;
  }
  return true;
}

export function insideRoom(t: PlacedTable, room: RoomLimits): boolean {
  const c = Math.abs(Math.cos(t.pose.a));
  const s = Math.abs(Math.sin(t.pose.a));
  const ex = t.spec.round ? t.spec.topW / 2 : (c * t.spec.topW + s * t.spec.topD) / 2;
  const ey = t.spec.round ? t.spec.topD / 2 : (s * t.spec.topW + c * t.spec.topD) / 2;
  return Math.abs(t.pose.x) + ex <= room.width / 2 && Math.abs(t.pose.y) + ey <= room.depth / 2;
}

/**
 * Small moves that should steady every table that rocks.
 * It only knows the readings. It is never shown the floor.
 */
export function planRoom(tables: readonly PlacedTable[], rocking: ReadonlySet<string>, seen: readonly Observation[], room: RoomLimits, prior?: FloorPrior): Move[] {
  const belief = new FloorBelief(seen, prior);
  const placed = tables.map((t) => ({ ...t }));
  const moves: Move[] = [];
  const order = placed.filter((t) => rocking.has(t.id));
  for (const t of order) {
    const from = t.pose;
    const others = placed.filter((o) => o.id !== t.id && Math.hypot(o.pose.x - from.x, o.pose.y - from.y) < reach(o.spec) + reach(t.spec) + room.clearance + room.maxSlide * 1.5);
    const now = Math.max(STILL_MM, Math.abs(belief.predict(t.spec, from).mean));
    let bestCost = Infinity;
    let best: Move | null = null;
    const slides = 6;
    const turns = room.maxTurn > 0 ? 4 : 0;
    for (let k = -turns; k <= turns; k++) {
      const a = from.a + (turns ? (room.maxTurn * k) / turns : 0);
      for (let i = -slides; i <= slides; i++) {
        for (let j = -slides; j <= slides; j++) {
          const dx = (room.maxSlide * i) / slides;
          const dy = (room.maxSlide * j) / slides;
          const slide = Math.hypot(dx, dy);
          if (slide > room.maxSlide + 1e-9 || (!i && !j && !k)) continue;
          const to: Pose = { x: from.x + dx, y: from.y + dy, a };
          const q = belief.predict(t.spec, to);
          const expect = expectedAbs(q.mean, q.sd);
          const turnDeg = Math.abs(((a - from.a) * 180) / Math.PI);
          const chance = chanceWithin(STILL_MM, q.mean, q.sd);
          const cost = 1 - chance + (0.5 * expect) / now + slide * 0.35 + turnDeg * 0.004;
          if (cost >= bestCost) continue;
          const trial = { ...t, pose: to };
          if (!insideRoom(trial, room) || others.some((o) => overlaps(trial, o, room.clearance))) continue;
          bestCost = cost;
          best = { id: t.id, from, to, slide, turn: a - from.a, expect, chance };
        }
      }
    }
    if (best) {
      moves.push(best);
      t.pose = best.to;
    }
  }
  return moves;
}
