import type { HeightFn } from './wobble';
import type { Pose, TableSpec } from './table';
import { worldFeet } from './table';

/**
 * A table on two feet is an upside-down pendulum with a stop on each side.
 *
 * It pivots on the diagonal whose floor heights add up to more. The slope s
 * across that diagonal is free to move between two stops, s1 (first loose foot
 * down) and s2 (second loose foot down):
 *
 *     s'' = λ² s − c s' + push / I ,   λ² = m g H / I
 *
 * The plus sign is what makes the table fall onto one side or the other.
 */
export interface Stops {
  /** 0: pivots on A–C. 1: pivots on B–D. */
  pivot: 0 | 1;
  /** Index of the loose foot that is down at s1, and at s2. */
  q1: number;
  q2: number;
  s1: number;
  s2: number;
  /** Height of the plane at the table centre, millimetres. */
  mid: number;
  /** Slope along the pivot diagonal, mm per metre. */
  t: number;
  /** Unit vector across the pivot, table frame rotated to floor frame. */
  nx: number;
  ny: number;
  /** Unit vector along the pivot. */
  ux: number;
  uy: number;
  arm: number;
}

export interface Knock {
  foot: number;
  /** Speed of the foot at contact, metres per second. */
  speed: number;
}

/** `lift` is extra height under each foot in millimetres: a shim, or a screw foot wound out. */
export function stopsFor(h: HeightFn, s: TableSpec, p: Pose, lift?: readonly number[]): Stops {
  const f = worldFeet(s, p);
  const z = f.map((v, i) => h(v.x, v.y) + (lift?.[i] ?? 0));
  const w = z[0] + z[2] - z[1] - z[3];
  const pivot: 0 | 1 = w >= 0 ? 0 : 1;
  const p1 = pivot === 0 ? 0 : 1;
  const p2 = p1 + 2;
  const q1 = pivot === 0 ? 1 : 2;
  const q2 = (q1 + 2) % 4;
  const len = Math.hypot(f[p1].x - f[p2].x, f[p1].y - f[p2].y);
  const ux = (f[p1].x - f[p2].x) / len;
  const uy = (f[p1].y - f[p2].y) / len;
  let nx = -uy;
  let ny = ux;
  const rx = f[q1].x - p.x;
  const ry = f[q1].y - p.y;
  let arm = rx * nx + ry * ny;
  if (arm < 0) {
    arm = -arm;
    nx = -nx;
    ny = -ny;
  }
  const along = rx * ux + ry * uy;
  const mid = (z[p1] + z[p2]) / 2;
  const t = (z[p1] - z[p2]) / len;
  const s1 = (z[q1] - mid - t * along) / arm / 1000;
  const s2 = (mid - t * along - z[q2]) / arm / 1000;
  return { pivot, q1, q2, s1: Math.min(s1, s2), s2: Math.max(s1, s2), mid, t, nx, ny, ux, uy, arm };
}

const G = 9.81;
const STEP = 1 / 4000;
/** Softer contacts than this are neither heard nor felt, metres per second. */
const KNOCK = 0.003;

export class Rocker {
  stops: Stops;
  /** Slope across the pivot, radians. */
  s: number;
  /** Its rate, radians per second. */
  v = 0;
  private carry = 0;
  private readonly inertia: number;
  private readonly lambda2: number;
  private readonly damping = 1.1;
  private readonly bounce = 0.28;

  constructor(spec: TableSpec, stops: Stops) {
    this.stops = stops;
    this.inertia = spec.mass * (spec.com * spec.com + (spec.topW * spec.topW + spec.height * spec.height) / 14);
    this.lambda2 = (spec.mass * G * spec.com) / this.inertia;
    this.s = this.restSide(stops);
  }

  private restSide(k: Stops): number {
    if (k.s1 >= 0) return k.s2;
    if (k.s2 <= 0) return k.s1;
    return Math.abs(k.s2) > Math.abs(k.s1) ? k.s2 : k.s1;
  }

  /** The table was slid or turned. Keep the same foot down if it still can be. */
  move(next: Stops): void {
    const old = this.stops;
    const atFirst = Math.abs(this.s - old.s1) <= Math.abs(this.s - old.s2);
    this.stops = next;
    if (next.pivot === old.pivot) {
      const inside = this.s > old.s1 + 1e-9 && this.s < old.s2 - 1e-9;
      this.s = inside ? Math.min(next.s2, Math.max(next.s1, this.s)) : atFirst ? next.s1 : next.s2;
    } else {
      this.s = this.restSide(next);
      this.v = 0;
    }
    // A side that gravity cannot hold falls away on its own through step().
  }

  /**
   * Advance by dt seconds. `push` is a torque in N·m about the pivot,
   * positive when it presses the second loose foot down.
   */
  step(dt: number, push: number, onKnock?: (k: Knock) => void): void {
    this.carry = Math.min(this.carry + dt, 0.1);
    const { s1, s2, arm, q1, q2 } = this.stops;
    while (this.carry >= STEP) {
      this.carry -= STEP;
      const acc = this.lambda2 * this.s - this.damping * this.v + push / this.inertia;
      const before = this.s;
      this.v += acc * STEP;
      this.s += this.v * STEP;
      if (this.s <= s1) {
        this.s = s1;
        if (this.v < 0) {
          const speed = -this.v * arm;
          if (before > s1 && speed > KNOCK) onKnock?.({ foot: q1, speed });
          this.v = speed > 0.004 ? -this.v * this.bounce : 0;
        }
      } else if (this.s >= s2) {
        this.s = s2;
        if (this.v > 0) {
          const speed = this.v * arm;
          if (before < s2 && speed > KNOCK) onKnock?.({ foot: q2, speed });
          this.v = speed > 0.004 ? -this.v * this.bounce : 0;
        }
      }
    }
  }

  get resting(): boolean {
    return Math.abs(this.v) < 1e-5 && (this.s <= this.stops.s1 + 1e-9 || this.s >= this.stops.s2 - 1e-9);
  }

  /** Angular velocity vector in the floor frame, radians per second. */
  omega(): { x: number; y: number } {
    return { x: this.v * this.stops.ny, y: -this.v * this.stops.nx };
  }

  /** Height of the plane through the feet, millimetres, at a floor offset from the table centre. */
  plane(dx: number, dy: number): number {
    const k = this.stops;
    return k.mid + k.t * (dx * k.ux + dy * k.uy) + this.s * 1000 * (dx * k.nx + dy * k.ny);
  }

  /** Torque about the pivot from pressing straight down with `force` newtons at a floor offset. */
  torqueAt(force: number, dx: number, dy: number): number {
    return -force * (dx * this.stops.nx + dy * this.stops.ny);
  }

  /** Index of the foot in the air at this moment, or null when the gap is negligible. */
  get lifted(): number | null {
    const k = this.stops;
    if ((k.s2 - k.s1) * k.arm * 1000 < 0.02) return null;
    return this.s - k.s1 < k.s2 - this.s ? k.q2 : k.q1;
  }
}
