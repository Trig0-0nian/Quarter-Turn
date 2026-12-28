import { createRng, hashSeed } from './rng';
import { Rocker, stopsFor, type Stops } from './rocking';
import { Glass } from './slosh';
import { FOOT_IDS, TABLES, type Pose, type TableKind, type TableSpec } from './table';
import type { HeightFn } from './wobble';

/** One elbow on one table. */
export interface Lean {
  /** Minutes past the hour. */
  at: number;
  table: string;
  /** Where, as a share of half the table top, −1 to 1 each way in the floor frame. */
  u: number;
  v: number;
  /** Newtons. */
  force: number;
  /** Seconds. */
  hold: number;
}

export interface Hour {
  knocks: number;
  spills: number;
  /** One entry per lean, in the same order. */
  each: { knocks: number; spill: boolean }[];
}

/** A table as it stands: enough to rock it. */
export interface Standing {
  id: string;
  kind: TableKind;
  stops: Stops;
}

/** The same guests every time for the same seed, so before and after are a fair match. */
export function guests(tables: readonly { id: string }[], seed: number, perTable = 24): Lean[] {
  const out: Lean[] = [];
  for (const t of tables) {
    const r = createRng(hashSeed('guests', seed, t.id));
    for (let i = 0; i < perTable; i++) {
      const edge = r.range(0, Math.PI * 2);
      const far = r.range(0.72, 0.95);
      const m = Math.max(Math.abs(Math.cos(edge)), Math.abs(Math.sin(edge)));
      out.push({ at: ((i + r.next()) / perTable) * 60, table: t.id, u: (Math.cos(edge) / m) * far, v: (Math.sin(edge) / m) * far, force: r.range(35, 120), hold: r.range(0.25, 0.9) });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** How hard an elbow presses at time t: on in a tenth of a second, off a little faster. */
export function press(l: Pick<Lean, 'force' | 'hold'>, t: number): number {
  if (t < 0 || t > l.hold) return 0;
  return l.force * Math.min(1, t / 0.1, (l.hold - t) / 0.07);
}

/** A cup of coffee, filled to 6 mm from the rim. */
export const cup = (): Glass => new Glass(0.036, 0.06, 0.006);

export const LEAN_TAIL = 0.7;
/** Quieter than this and nobody looks up, metres per second. */
export const LOUD = 0.012;

/** Run every lean through the same physics the picture uses. */
export function serve(tables: readonly Standing[], leans: readonly Lean[]): Hour {
  const at = new Map(tables.map((t) => [t.id, { spec: TABLES[t.kind], rocker: new Rocker(TABLES[t.kind], t.stops), glass: cup() }]));
  const each: Hour['each'] = [];
  let knocks = 0;
  let spills = 0;
  for (const l of leans) {
    const t = at.get(l.table);
    if (!t) {
      each.push({ knocks: 0, spill: false });
      continue;
    }
    const r = leanOn(t.spec, t.rocker, t.glass, l);
    each.push(r);
    knocks += r.knocks;
    if (r.spill) spills++;
  }
  return { knocks, spills, each };
}

function leanOn(spec: TableSpec, rocker: Rocker, glass: Glass, l: Lean): { knocks: number; spill: boolean } {
  glass.refill();
  glass.settle();
  // A table with nothing under its legs to rock on cannot move, so there is nothing to work out.
  if ((rocker.stops.s2 - rocker.stops.s1) * rocker.stops.arm < 2e-5) return { knocks: 0, spill: false };
  let knocks = 0;
  let spill = false;
  const dt = 1 / 240;
  const dx = (l.u * spec.topW) / 2;
  const dy = (l.v * spec.topD) / 2;
  for (let t = 0; t < l.hold + LEAN_TAIL; t += dt) {
    const f = press(l, t);
    rocker.step(dt, f ? rocker.torqueAt(f, dx, dy) : 0, (k) => {
      if (k.speed > LOUD) knocks++;
    });
    const lean = rocker.v * spec.height;
    if (glass.step(dt, lean * rocker.stops.nx, lean * rocker.stops.ny)) spill = true;
  }
  return { knocks, spill };
}

/** The plainest floor that gives a table a wobble of w millimetres. For rooms whose real floor nobody knows. */
export function saddleFloor(w: number, s: Pick<TableSpec, 'footW' | 'footD'>, p: Pose): HeightFn {
  const c = Math.cos(p.a);
  const n = Math.sin(p.a);
  const k = -w / (s.footW * s.footD);
  return (x, y) => {
    const dx = x - p.x;
    const dy = y - p.y;
    return k * (dx * c + dy * n) * (-dx * n + dy * c);
  };
}

/** A table on a floor, with whatever has been pushed under one leg. */
export function standing(id: string, kind: TableKind, pose: Pose, h: HeightFn, shim: { foot: string; mm: number } | null): Standing {
  const lift = [0, 0, 0, 0];
  if (shim) lift[FOOT_IDS.indexOf(shim.foot as (typeof FOOT_IDS)[number])] = shim.mm;
  return { id, kind, stops: stopsFor(h, TABLES[kind], pose, lift) };
}
