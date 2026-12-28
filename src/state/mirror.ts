import { Floor } from '../core/floor';
import type { FloorBelief } from '../core/belief';
import type { TableSpec } from '../core/table';
import type { MotionSample } from '../core/phone';
import type { EstimateResult } from '../core/estimate';
import { stopsFor } from '../core/rocking';
import { TableSim } from './sim';

let serial = 0;

/** A floor nobody has seen: the shape that best explains the readings so far. */
class LearnedFloor extends Floor {
  constructor(private readonly f: (x: number, y: number) => number) {
    super('slab', 1_000_000 + ++serial);
  }
  override h(x: number, y: number): number {
    return this.f(x, y);
  }
}

/** The simplest floor that makes a table rock by w millimetres: a pure saddle. */
const saddle =
  (w: number, s: TableSpec, a: number) =>
  (x: number, y: number): number => {
    const u = x * Math.cos(a) + y * Math.sin(a);
    const v = -x * Math.sin(a) + y * Math.cos(a);
    return (-w / (s.footW * s.footD)) * u * v;
  };

/** The table on screen follows a phone on a real table. */
export class MirrorSim extends TableSim {
  private queue: MotionSample[] = [];
  private pos = 0.5;
  private full = 0.3;
  private known = false;
  private guess = 0;

  constructor() {
    super('cafe', 'slab', 1);
    this.floor = new LearnedFloor(() => 0);
    this.rocker.move(stopsFor(this.h, this.spec, this.pose));
  }

  /** New readings: redraw the floor they imply. */
  learn(spec: TableSpec, belief: FloorBelief | null, turned: number): void {
    this.spec = spec;
    this.pose = { x: 0, y: 0, a: turned };
    this.known = !!belief;
    if (belief) this.floor = new LearnedFloor((x, y) => belief.height(x, y));
    this.guess = 0;
    this.refit();
  }

  turnTo(a: number): void {
    if (Math.abs(a - this.pose.a) < 1e-4) return;
    this.pose = { x: 0, y: 0, a };
    this.refit();
  }

  feel(list: readonly MotionSample[], e: EstimateResult): void {
    this.queue.push(...list);
    if (this.queue.length > 120) this.queue.splice(0, this.queue.length - 120);
    if (e.state === 'reading') this.full = Math.max(0.03, e.reading.angle);
    else if (e.state === 'waiting' && e.swings.length) this.full = Math.max(0.03, ...e.swings.map((s) => Math.abs(s.deg)));
    if (!this.known || Math.abs(this.gap) < 0.1) {
      let xy = 0;
      for (const s of list) xy += s.rx * s.ry;
      const w = e.state === 'reading' ? e.reading.w : Math.abs(xy) > 0.5 ? (xy < 0 ? 2 : -2) : this.guess;
      if (Math.abs(w - this.guess) > 0.15) {
        this.guess = w;
        this.floor = new LearnedFloor(saddle(w, this.spec, this.pose.a));
        this.refit();
      }
    }
    this.tell();
  }

  private refit(): void {
    this.rocker.move(stopsFor(this.h, this.spec, this.pose));
    this.sync();
    this.tell();
  }

  override update(dt: number): boolean {
    this.time += dt;
    const k = this.rocker.stops;
    const c = Math.cos(this.pose.a);
    const s = Math.sin(this.pose.a);
    // The rocking axis seen from the phone.
    const nx = k.nx * c + k.ny * s;
    const ny = -k.nx * s + k.ny * c;
    let n = Math.max(1, Math.round(dt * 60));
    if (this.queue.length > 24) n = Math.ceil(this.queue.length / 6);
    let moved = 0;
    for (let i = 0; i < n && this.queue.length; i++) {
      const q = this.queue.shift() as MotionSample;
      const rate = q.rx * ny - q.ry * nx;
      if (Math.abs(rate) < 0.25) continue;
      // The stops of the real table keep this in range, and the clamp throws away drift.
      const next = Math.min(1, Math.max(0, this.pos + rate / 60 / this.full));
      const hit = (next === 0 || next === 1) && next !== this.pos;
      if (hit && Math.abs(rate) > 1) this.onKnock?.({ foot: next === 0 ? k.q1 : k.q2, speed: Math.min(0.12, Math.abs(rate) * 0.012) });
      moved += Math.abs(next - this.pos);
      this.pos = next;
    }
    this.rocker.s = k.s1 + (k.s2 - k.s1) * this.pos;
    this.rocker.v = 0;
    this.glass.step(dt, moved * 0.05, moved * 0.05);
    return this.queue.length > 0 || !this.glass.calm;
  }
}
